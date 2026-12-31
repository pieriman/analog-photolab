/* =========================================================
   WEBGL/ENGINE.TS — ANALOG LAB v5.0
   Motore multi-pass GPU:
   - WebGL2 Half-Float (RGBA16F) automatico con fallback sicuro a WebGL1
   - Fallback Canvas 2D se WebGL non è disponibile (mai foto nere!)
   - Cache completa uniform + attrib + riutilizzo Float32Array (zero GC churn)
   - Zero flash sintetico sopra flash hardware reale
   - Fisica Ingranditore reale opzionale (timer/diaframma + CMY esponenziale)
   ========================================================= */

import type {
  ColorGrade,
  FilmStock,
  FrameDefects,
  OpticsConfig,
  PrintState,
  RenderParams
} from "../types";
import {
  BW_OPTICAL_FILTERS,
  ENLARGER_APERTURES,
  PAPER_STOCKS,
  ensureFrameDefects
} from "../catalog";
import { BLUR_FS_SRC, BRIGHT_FS_SRC, MAIN_FS_SRC, VS_SRC } from "./shaders";

export type TexSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export interface FilmPipelineFrameInput {
  exposureEV?: number;
  aperture?: number;
  lightingShift?: number;
  hardwareFlashFired?: boolean;
  isPolaroid?: boolean;
  optics?: OpticsConfig;
  grade?: ColorGrade | null;
  defects?: FrameDefects;
  defectSeed?: number;
}

const outCanvas = document.createElement("canvas");
const gl2 = outCanvas.getContext("webgl2", {
  preserveDrawingBuffer: true,
  alpha: false,
  antialias: false
}) as WebGL2RenderingContext | null;
const gl1 = gl2
  ? null
  : ((outCanvas.getContext("webgl", { preserveDrawingBuffer: true, alpha: false, antialias: false }) ||
      outCanvas.getContext("experimental-webgl", { preserveDrawingBuffer: true, alpha: false })) as WebGLRenderingContext | null);
const gl: WebGLRenderingContext | WebGL2RenderingContext | null = gl2 || gl1;

const RAW_MAX_TEX = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 2048;
export const MAX_TEX = Math.min(4096, RAW_MAX_TEX);

let isHalfFloatHDR = false;
if (gl2) {
  const ext = gl2.getExtension("EXT_color_buffer_half_float") || gl2.getExtension("EXT_color_buffer_float");
  isHalfFloatHDR = !!ext;
}

let progBright: WebGLProgram | null = null;
let progBlur: WebGLProgram | null = null;
let progMain: WebGLProgram | null = null;
let srcTex: WebGLTexture | null = null;
let quadPosBuf: WebGLBuffer | null = null;
let quadUvBuf: WebGLBuffer | null = null;
let fboA: WebGLFramebuffer | null = null;
let fboB: WebGLFramebuffer | null = null;
let texA: WebGLTexture | null = null;
let texB: WebGLTexture | null = null;
let curFboW = 0;
let curFboH = 0;

let uCache = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
let aCache = new WeakMap<WebGLProgram, Map<string, number>>();

// Buffer riutilizzati per azzerare le allocazioni a ogni drag slider
const f3Wb = new Float32Array(3);
const f3ShTint = new Float32Array(3);
const f3HiTint = new Float32Array(3);
const f3Bw = new Float32Array(3);
const f3ShLift = new Float32Array(3);
const f3MidGain = new Float32Array(3);
const f3HiGain = new Float32Array(3);
const f3PaperBase = new Float32Array(3);
const f3PaperSh = new Float32Array(3);
const f3PaperHi = new Float32Array(3);
const f9Matrix = new Float32Array(9);

function setVec3(buf: Float32Array, arr: readonly [number, number, number]): Float32Array {
  buf[0] = arr[0];
  buf[1] = arr[1];
  buf[2] = arr[2];
  return buf;
}

function setMat3(buf: Float32Array, arr: readonly number[]): Float32Array {
  for (let i = 0; i < 9; i++) buf[i] = arr[i] ?? (i % 4 === 0 ? 1 : 0);
  return buf;
}

function uLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
  if (!gl) return null;
  let map = uCache.get(prog);
  if (!map) {
    map = new Map();
    uCache.set(prog, map);
  }
  if (map.has(name)) return map.get(name)!;
  const loc = gl.getUniformLocation(prog, name);
  map.set(name, loc);
  return loc;
}

function aLoc(prog: WebGLProgram, name: string): number {
  if (!gl) return -1;
  let map = aCache.get(prog);
  if (!map) {
    map = new Map();
    aCache.set(prog, map);
  }
  if (map.has(name)) return map.get(name)!;
  const loc = gl.getAttribLocation(prog, name);
  map.set(name, loc);
  return loc;
}

function compile(type: number, src: string): WebGLShader | null {
  if (!gl) return null;
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error("WebGL shader error:", gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function buildProgram(fsSrc: string): WebGLProgram | null {
  if (!gl) return null;
  const vs = compile(gl.VERTEX_SHADER, VS_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error("WebGL link error:", gl.getProgramInfoLog(p));
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

function createTex(w: number, h: number, useHalfFloat: boolean): WebGLTexture | null {
  if (!gl) return null;
  const t = gl.createTexture();
  if (!t) return null;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (w > 0 && h > 0) {
    if (useHalfFloat && gl2) {
      gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA16F, w, h, 0, gl2.RGBA, gl2.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }
  return t;
}

function resetGLResources(): void {
  progBright = null;
  progBlur = null;
  progMain = null;
  srcTex = null;
  quadPosBuf = null;
  quadUvBuf = null;
  fboA = null;
  fboB = null;
  texA = null;
  texB = null;
  curFboW = 0;
  curFboH = 0;
  uCache = new WeakMap();
  aCache = new WeakMap();
}

outCanvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  resetGLResources();
});

outCanvas.addEventListener("webglcontextrestored", () => {
  init();
});

function init(): boolean {
  if (!gl || gl.isContextLost()) return false;
  if (progMain) return true;
  progBright = buildProgram(BRIGHT_FS_SRC);
  progBlur = buildProgram(BLUR_FS_SRC);
  progMain = buildProgram(MAIN_FS_SRC);
  if (!progBright || !progBlur || !progMain) return false;

  quadPosBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

  quadUvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadUvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);

  srcTex = createTex(0, 0, false);
  return true;
}

function ensureFBOs(w: number, h: number): void {
  if (!gl) return;
  if (curFboW === w && curFboH === h && fboA && fboB) return;
  if (texA) gl.deleteTexture(texA);
  if (texB) gl.deleteTexture(texB);
  if (fboA) gl.deleteFramebuffer(fboA);
  if (fboB) gl.deleteFramebuffer(fboB);

  const allocate = (useHF: boolean): boolean => {
    texA = createTex(w, h, useHF);
    fboA = gl!.createFramebuffer();
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fboA);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texA, 0);
    const okA = gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) === gl!.FRAMEBUFFER_COMPLETE;

    texB = createTex(w, h, useHF);
    fboB = gl!.createFramebuffer();
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fboB);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texB, 0);
    const okB = gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) === gl!.FRAMEBUFFER_COMPLETE;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    return okA && okB;
  };

  if (isHalfFloatHDR && !allocate(true)) {
    isHalfFloatHDR = false;
    if (texA) gl.deleteTexture(texA);
    if (texB) gl.deleteTexture(texB);
    if (fboA) gl.deleteFramebuffer(fboA);
    if (fboB) gl.deleteFramebuffer(fboB);
    allocate(false);
  } else if (!isHalfFloatHDR) {
    allocate(false);
  }

  curFboW = w;
  curFboH = h;
}

function bindQuadAttribs(prog: WebGLProgram): void {
  if (!gl) return;
  const pL = aLoc(prog, "a_pos");
  gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
  gl.enableVertexAttribArray(pL);
  gl.vertexAttribPointer(pL, 2, gl.FLOAT, false, 0, 0);

  const uL = aLoc(prog, "a_uv");
  gl.bindBuffer(gl.ARRAY_BUFFER, quadUvBuf);
  gl.enableVertexAttribArray(uL);
  gl.vertexAttribPointer(uL, 2, gl.FLOAT, false, 0, 0);
}

function renderFallback2D(srcImg: TexSource, srcW: number, srcH: number, maxDim?: number | null): HTMLCanvasElement {
  const c = document.createElement("canvas");
  const target = maxDim || Math.max(srcW, srcH);
  const sc = Math.min(1, target / Math.max(1, srcW, srcH));
  c.width = Math.max(1, Math.round(srcW * sc));
  c.height = Math.max(1, Math.round(srcH * sc));
  c.getContext("2d")?.drawImage(srcImg, 0, 0, c.width, c.height);
  return c;
}

function computeAutoCropScale(baseW: number, baseH: number, rotDeg: number): number {
  const norm = ((rotDeg % 90) + 90) % 90;
  const off = norm > 45 ? 90 - norm : norm;
  if (off < 0.25) return 1.0;
  const rad = (off * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return Math.max((baseW * c + baseH * s) / Math.max(1, baseW), (baseW * s + baseH * c) / Math.max(1, baseH));
}

export function isHDRHalfFloatActive(): boolean {
  return isHalfFloatHDR;
}

export function getEngineBackendLabel(): string {
  if (!gl) return "Fallback 2D";
  return gl2
    ? (isHalfFloatHDR ? "WebGL2 HDR (16-bit)" : "WebGL2 (8-bit)")
    : "WebGL1 (8-bit)";
}

export function render(srcImg: TexSource, p: RenderParams): HTMLCanvasElement {
  let srcW = srcImg instanceof HTMLImageElement ? srcImg.naturalWidth : srcImg.width;
  let srcH = srcImg instanceof HTMLImageElement ? srcImg.naturalHeight : srcImg.height;
  if (!srcW || !srcH) return outCanvas;
  if (!gl || !init() || !progBright || !progBlur || !progMain || !srcTex) {
    return renderFallback2D(srcImg, srcW, srcH, p.maxDim);
  }

  let uploadSrc: TexSource = srcImg;
  let preCanvas: HTMLCanvasElement | null = null;
  if (srcW > MAX_TEX || srcH > MAX_TEX) {
    const sc = Math.min(MAX_TEX / srcW, MAX_TEX / srcH);
    const nw = Math.round(srcW * sc);
    const nh = Math.round(srcH * sc);
    preCanvas = document.createElement("canvas");
    preCanvas.width = nw;
    preCanvas.height = nh;
    preCanvas.getContext("2d")!.drawImage(srcImg, 0, 0, nw, nh);
    uploadSrc = preCanvas;
    srcW = nw;
    srcH = nh;
  }

  const rotDeg = p.rotation || 0;
  const rotRad = (rotDeg * Math.PI) / 180.0;
  const isQuarter = Math.abs(Math.sin(rotRad)) > Math.abs(Math.cos(rotRad));
  const rotSrcW = isQuarter ? srcH : srcW;
  const rotSrcH = isQuarter ? srcW : srcH;

  const targetMax = Math.min(MAX_TEX, p.maxDim || Math.max(rotSrcW, rotSrcH));
  let outW = rotSrcW;
  let outH = rotSrcH;
  if (outW > targetMax || outH > targetMax) {
    const r = Math.min(targetMax / outW, targetMax / outH);
    outW = Math.round(outW * r);
    outH = Math.round(outH * r);
  }

  const dimScale = outW / rotSrcW;
  const effSrcW = srcW * dimScale;
  const effSrcH = srcH * dimScale;
  const autoScale = p.autoCropRotate ? computeAutoCropScale(rotSrcW, rotSrcH, rotDeg) : 1.0;

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSrc);
  if (preCanvas) {
    preCanvas.width = 0;
    preCanvas.height = 0;
  }

  const fboScale = Math.min(1.0, 480 / Math.max(outW, outH));
  const fboW = Math.max(64, Math.round(outW * fboScale));
  const fboH = Math.max(64, Math.round(outH * fboScale));
  ensureFBOs(fboW, fboH);

  const hdrScale = isHalfFloatHDR ? 1.0 : 0.5;
  const hdrInvScale = isHalfFloatHDR ? 1.0 : 2.0;
  const wbGainArr = p.wbGain ?? [1, 1, 1];
  const needOptPass = !p.showOriginal && ((p.halation || 0) > 0.005 || (p.bloom || 0) > 0.005);

  if (needOptPass) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.viewport(0, 0, fboW, fboH);
    gl.useProgram(progBright);
    bindQuadAttribs(progBright);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(uLoc(progBright, "u_image"), 0);
    gl.uniform2f(uLoc(progBright, "u_effSrcRes"), effSrcW, effSrcH);
    gl.uniform2f(uLoc(progBright, "u_outRes"), outW, outH);
    gl.uniform1f(uLoc(progBright, "u_zoom"), p.zoom || 1.0);
    gl.uniform1f(uLoc(progBright, "u_rotRad"), rotRad);
    gl.uniform1f(uLoc(progBright, "u_autoScale"), autoScale);
    gl.uniform2f(uLoc(progBright, "u_pan"), p.panX || 0.0, p.panY || 0.0);
    gl.uniform1f(uLoc(progBright, "u_barrelDistort"), p.barrel || 0.0);
    gl.uniform1f(uLoc(progBright, "u_exposure"), p.exposure || 0.0);
    gl.uniform3fv(uLoc(progBright, "u_wbGain"), setVec3(f3Wb, wbGainArr));
    gl.uniform1f(uLoc(progBright, "u_lensVignette"), p.vignette || 0.0);
    gl.uniform1f(uLoc(progBright, "u_flashFalloff"), p.flashFalloff || 0.0);
    gl.uniform1i(uLoc(progBright, "u_paperEnabled"), p.paperEnabled ? 1 : 0);
    gl.uniform1f(uLoc(progBright, "u_edgeBurn"), p.edgeBurn || 0.0);
    gl.uniform1i(uLoc(progBright, "u_testStrip"), p.testStrip ? 1 : 0);
    gl.uniform1f(uLoc(progBright, "u_hdrScale"), hdrScale);
    gl.uniform1f(uLoc(progBright, "u_halThreshold"), p.halThreshold ?? 0.85);
    gl.uniform1f(uLoc(progBright, "u_halation"), p.halation || 0.0);
    gl.uniform1f(uLoc(progBright, "u_bloom"), p.bloom || 0.0);
    gl.uniform1f(uLoc(progBright, "u_bloomWarmth"), p.bloomWarmth ?? 0.35);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.useProgram(progBlur);
    bindQuadAttribs(progBlur);
    gl.uniform1i(uLoc(progBlur, "u_tex"), 0);

    for (let pass = 0; pass < 2; pass++) {
      const radMul = pass === 0 ? 1.35 : 2.15;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform2f(uLoc(progBlur, "u_step"), radMul / fboW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform2f(uLoc(progBlur, "u_step"), 0.0, radMul / fboH);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.viewport(0, 0, fboW, fboH);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (outCanvas.width !== outW) outCanvas.width = outW;
  if (outCanvas.height !== outH) outCanvas.height = outH;
  gl.viewport(0, 0, outW, outH);
  gl.useProgram(progMain);
  bindQuadAttribs(progMain);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.uniform1i(uLoc(progMain, "u_image"), 0);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, texA);
  gl.uniform1i(uLoc(progMain, "u_optTex"), 1);

  gl.uniform2f(uLoc(progMain, "u_effSrcRes"), effSrcW, effSrcH);
  gl.uniform2f(uLoc(progMain, "u_outRes"), outW, outH);
  gl.uniform1f(uLoc(progMain, "u_zoom"), p.zoom || 1.0);
  gl.uniform1f(uLoc(progMain, "u_rotRad"), rotRad);
  gl.uniform1f(uLoc(progMain, "u_autoScale"), autoScale);
  gl.uniform2f(uLoc(progMain, "u_pan"), p.panX || 0.0, p.panY || 0.0);
  gl.uniform1i(uLoc(progMain, "u_showOriginal"), p.showOriginal ? 1 : 0);
  gl.uniform1f(uLoc(progMain, "u_hdrInvScale"), hdrInvScale);

  gl.uniform1f(uLoc(progMain, "u_barrelDistort"), p.barrel || 0.0);
  gl.uniform1f(uLoc(progMain, "u_chromaticAberration"), p.ca || 0.0);
  gl.uniform1f(uLoc(progMain, "u_lensSoftness"), p.softness || 0.0);
  gl.uniform1f(uLoc(progMain, "u_focusSoftness"), p.focusSoftness || 0.0);
  gl.uniform1f(uLoc(progMain, "u_lensVignette"), p.vignette || 0.0);
  gl.uniform1f(uLoc(progMain, "u_flashFalloff"), p.flashFalloff || 0.0);

  gl.uniform1f(uLoc(progMain, "u_exposure"), p.exposure || 0.0);
  gl.uniform3fv(uLoc(progMain, "u_wbGain"), setVec3(f3Wb, wbGainArr));
  gl.uniform1f(uLoc(progMain, "u_toe"), p.toe ?? 0.015);
  gl.uniform1f(uLoc(progMain, "u_fadeBlack"), p.fadeBlack || 0.0);
  gl.uniform1f(uLoc(progMain, "u_shoulder"), p.shoulder ?? 0.4);
  gl.uniform1f(uLoc(progMain, "u_contrast"), p.contrast ?? 0.35);

  gl.uniform1i(uLoc(progMain, "u_isBW"), p.isBW ? 1 : 0);
  gl.uniform1i(uLoc(progMain, "u_orthoBW"), p.orthoBW ? 1 : 0);
  gl.uniformMatrix3fv(uLoc(progMain, "u_colorMatrix"), false, setMat3(f9Matrix, p.matrix ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]));
  gl.uniform1f(uLoc(progMain, "u_saturation"), p.saturation ?? 1.0);
  gl.uniform1f(uLoc(progMain, "u_vibrance"), p.vibrance || 0.0);
  gl.uniform3fv(uLoc(progMain, "u_shadowTint"), setVec3(f3ShTint, p.shadowTint ?? [1, 1, 1]));
  gl.uniform3fv(uLoc(progMain, "u_highlightTint"), setVec3(f3HiTint, p.highlightTint ?? [1, 1, 1]));
  gl.uniform3fv(uLoc(progMain, "u_bwWeights"), setVec3(f3Bw, p.bwWeights ?? [0.34, 0.56, 0.1]));
  gl.uniform3fv(uLoc(progMain, "u_shadowLift"), setVec3(f3ShLift, p.shadowLift ?? [0, 0, 0]));
  gl.uniform3fv(uLoc(progMain, "u_midGain"), setVec3(f3MidGain, p.midGain ?? [1, 1, 1]));
  gl.uniform3fv(uLoc(progMain, "u_highGain"), setVec3(f3HiGain, p.highGain ?? [1, 1, 1]));
  gl.uniform1i(uLoc(progMain, "u_isPolaroid"), p.isPolaroid ? 1 : 0);

  gl.uniform1i(uLoc(progMain, "u_paperEnabled"), p.paperEnabled ? 1 : 0);
  gl.uniform1i(uLoc(progMain, "u_paperIsBW"), p.paperIsBW ? 1 : 0);
  gl.uniform1i(uLoc(progMain, "u_paperIsPositiveDirect"), p.paperIsPositiveDirect ? 1 : 0);
  gl.uniform1f(uLoc(progMain, "u_bwGrade"), p.bwGrade ?? 2.5);
  gl.uniform1f(uLoc(progMain, "u_paperDmax"), p.paperDmax ?? 0.95);
  gl.uniform3fv(uLoc(progMain, "u_paperBaseTint"), setVec3(f3PaperBase, p.paperBaseTint ?? [1, 1, 1]));
  gl.uniform3fv(uLoc(progMain, "u_paperShadowTint"), setVec3(f3PaperSh, p.paperShadowTint ?? [1, 1, 1]));
  gl.uniform3fv(uLoc(progMain, "u_paperHighTint"), setVec3(f3PaperHi, p.paperHighTint ?? [1, 1, 1]));
  gl.uniform1f(uLoc(progMain, "u_paperTexture"), p.paperTexture || 0.0);
  gl.uniform1f(uLoc(progMain, "u_paperSheen"), p.paperSheen || 0.0);
  gl.uniform1f(uLoc(progMain, "u_edgeBurn"), p.edgeBurn || 0.0);
  gl.uniform1f(uLoc(progMain, "u_tonerType"), p.tonerType || 0.0);
  gl.uniform1f(uLoc(progMain, "u_tonerAmount"), p.tonerAmount || 0.0);
  gl.uniform1i(uLoc(progMain, "u_testStrip"), p.testStrip ? 1 : 0);

  gl.uniform1i(uLoc(progMain, "u_negativeMode"), p.negativeMode || 0);
  gl.uniform1i(uLoc(progMain, "u_leakMode"), p.leakMode || 0);
  gl.uniform1f(uLoc(progMain, "u_defectSeed"), p.defectSeed ?? 0.42);
  gl.uniform1f(uLoc(progMain, "u_lightLeakAmount"), p.lightLeak || 0.0);
  gl.uniform1f(uLoc(progMain, "u_chemStainAmount"), p.chemStain || 0.0);
  gl.uniform1f(uLoc(progMain, "u_agedPaperAmount"), p.agedPaper || 0.0);
  gl.uniform1f(uLoc(progMain, "u_scratchesAmount"), p.scratches || 0.0);

  gl.uniform1f(uLoc(progMain, "u_grain"), p.grain || 0.0);
  gl.uniform1f(uLoc(progMain, "u_grainSize"), p.grainSize ?? 1.0);

  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 6);

  return outCanvas;
}

export function renderToCanvas(
  targetCanvas: HTMLCanvasElement,
  srcImg: TexSource,
  params: RenderParams
): HTMLCanvasElement {
  const res = render(srcImg, params);
  targetCanvas.width = res.width;
  targetCanvas.height = res.height;
  targetCanvas.getContext("2d")!.drawImage(res, 0, 0);
  return targetCanvas;
}

export function renderFilmPipeline(
  srcImg: TexSource,
  film: FilmStock,
  frameData: FilmPipelineFrameInput,
  pushStops = 0,
  printOpts: PrintState | null = null,
  showOrig = false,
  customMaxDim: number | null = null,
  negativeMode: 0 | 1 | 2 = 0,
  targetCanvas: HTMLCanvasElement | null = null
): HTMLCanvasElement {
  const isBW = film.mode === "bw";
  const isSlide = film.mode === "slide";
  const ap = frameData.aperture || 4.0;
  const optics = frameData.optics || {};
  const usePaper = !!printOpts && negativeMode === 0;

  const enlargerApIdx = usePaper && typeof printOpts.enlargerApIdx === "number" ? printOpts.enlargerApIdx : 3;
  const enlargerN = ENLARGER_APERTURES[enlargerApIdx] || 8.0;
  // Se l'utente attiva "Fisica Camera Oscura Reale", su negativo +luce (più tempo o apertura maggiore) SCURISCE la carta!
  const expDir = usePaper && printOpts.darkroomPhysics ? (isSlide ? 1.0 : -1.0) : 1.0;
  const enlargerEvShift = usePaper ? 2.0 * Math.log2(8.0 / enlargerN) * expDir : 0.0;
  const enlargerEdgeVig = usePaper && enlargerApIdx <= 1 ? (2 - enlargerApIdx) * 0.12 : 0.0;
  const enlargerSoft = usePaper ? (enlargerApIdx === 0 ? 0.28 : (enlargerApIdx === 5 ? 0.12 : 0.0)) : 0.0;

  const lensVignette = (ap <= 2.0 ? 0.34 : (ap <= 2.8 ? 0.18 : 0.05)) + enlargerEdgeVig;
  const lensSoftness = (ap <= 1.8 ? 0.72 : (ap <= 2.8 ? 0.28 : 0.0)) + (optics.softness || 0) + enlargerSoft;

  const paper = usePaper
    ? PAPER_STOCKS.find((pk) => pk.id === printOpts.paperId) ?? PAPER_STOCKS[0]
    : null;

  const timerEV = usePaper ? Math.log2(printOpts.time / 12.0) * expDir : 0.0;
  const dirSign = isSlide ? -1.0 : 1.0;
  const cyanShift = usePaper && paper && !paper.isBW ? (printOpts.cyan || 0) * 0.012 * dirSign : 0.0;
  const magShift = usePaper && paper && !paper.isBW ? (printOpts.mag || 0) * 0.012 * dirSign : 0.0;
  const yelShift = usePaper && paper && !paper.isBW ? (printOpts.yel || 0) * 0.012 * dirSign : 0.0;

  const frameDef = ensureFrameDefects(frameData);
  const activeDef = printOpts?.defects ? printOpts.defects : frameDef;

  const lightingShift = frameData.lightingShift || 0.0;
  const effectiveTemp = (film.temp || 0) + lightingShift;

  // Gain log/esponenziali per filtrazione C/M/Y percettivamente simmetrica (PHYS-02)
  const rGain = Math.max(0.25, (1.0 + effectiveTemp * 0.75 + (film.tint || 0) * 0.35) * Math.pow(2, cyanShift * 0.85 - magShift * 0.28 - yelShift * 0.28));
  const gGain = Math.max(0.25, (1.0 - (film.tint || 0) * 0.55) * Math.pow(2, -cyanShift * 0.28 + magShift * 0.85 - yelShift * 0.28));
  const bGain = Math.max(0.25, (1.0 - effectiveTemp * 0.75 + (film.tint || 0) * 0.35) * Math.pow(2, -cyanShift * 0.28 - magShift * 0.28 + yelShift * 0.92));

  const baseContrast = isSlide ? film.contrast + 0.08 : film.contrast;
  const effectiveContrast = Math.min(0.95, Math.max(0.05, baseContrast + pushStops * 0.11 + (usePaper && paper ? paper.contrastOffset : 0)));
  const effectiveSat = (isSlide ? film.saturation * 1.04 : film.saturation) * (usePaper && paper ? paper.satMult : 1.0);
  const effectiveToe = Math.max(0.0, (isSlide ? film.toe * 0.5 : film.toe) - pushStops * 0.003);
  const grainScale = printOpts ? printOpts.grainScale || 1.0 : 1.0;
  const effectiveGrain = film.grain * grainScale * (pushStops > 0 ? 1 + pushStops * 0.32 : 1 + pushStops * 0.15);
  const effectiveGrainSize = film.grainSize * (pushStops > 0 ? 1 + pushStops * 0.1 : 1.0);

  const bwFilterObj = usePaper
    ? BW_OPTICAL_FILTERS.find((bf) => bf.id === printOpts.bwFilter) ?? BW_OPTICAL_FILTERS[0]
    : BW_OPTICAL_FILTERS[0];

  // Zero flash sintetico se il flash hardware reale/LED/schermo ha già illuminato la foto! (PHYS-05)
  const effectiveFlashFalloff = frameData.hardwareFlashFired ? 0.0 : optics.flashFalloff || 0.0;

  const grade = frameData.grade;
  const params: RenderParams = {
    maxDim: customMaxDim,
    zoom: printOpts ? printOpts.zoom || 1.0 : 1.0,
    rotation: printOpts ? printOpts.rotation || 0 : 0,
    autoCropRotate: printOpts ? !!printOpts.autoCropRotate : false,
    panX: printOpts ? printOpts.panX || 0 : 0,
    panY: printOpts ? printOpts.panY || 0 : 0,
    showOriginal: !!showOrig,

    barrel: optics.barrel || 0.0,
    ca: optics.ca || 0.0,
    softness: lensSoftness,
    focusSoftness: optics.focusSoftness || 0.0,
    vignette: lensVignette,
    flashFalloff: effectiveFlashFalloff,

    exposure: (frameData.exposureEV || 0) + pushStops * 0.55 + timerEV + enlargerEvShift,
    wbGain: [rGain, gGain, bGain],
    toe: effectiveToe,
    fadeBlack: optics.fadeBlack || 0.0,
    shoulder: isSlide ? film.shoulder * 0.65 : film.shoulder,
    contrast: effectiveContrast,

    isBW,
    orthoBW: !!optics.orthoBW,
    matrix: film.matrix,
    saturation: effectiveSat,
    vibrance: 0.0,
    shadowTint: [1.0 + (film.shadowTemp || 0) * 0.45, 1.0 + Math.abs(film.shadowTemp || 0) * 0.08, 1.0 - (film.shadowTemp || 0) * 0.45],
    highlightTint: [1.0 + (film.highTemp || 0) * 0.45, 1.0 + (film.highTemp || 0) * 0.12, 1.0 - (film.highTemp || 0) * 0.45],
    bwWeights: bwFilterObj.weights,
    shadowLift: grade ? grade.shadowLift : [0, 0, 0],
    midGain: grade ? grade.midGain : [1, 1, 1],
    highGain: grade ? grade.highGain : [1, 1, 1],
    isPolaroid: !!frameData.isPolaroid,

    halation: film.halation || 0.0,
    halThreshold: film.halThreshold ?? 0.86,
    bloom: film.bloom || 0.0,
    bloomWarmth: 0.35,

    paperEnabled: usePaper,
    paperIsBW: usePaper && paper ? !!paper.isBW : false,
    paperIsPositiveDirect: usePaper && paper ? !!paper.isPositiveDirect : false,
    bwGrade: usePaper ? printOpts.grade ?? 2.5 : 2.5,
    paperDmax: usePaper && paper ? paper.dmax : 1.0,
    paperBaseTint: usePaper && paper ? paper.baseTint : [1, 1, 1],
    paperShadowTint: usePaper && paper ? paper.shadowTint : [1, 1, 1],
    paperHighTint: usePaper && paper ? paper.highTint : [1, 1, 1],
    paperTexture: usePaper && paper ? paper.texture * (printOpts.paperTexScale ?? 1.0) : 0.0,
    paperSheen: usePaper && paper ? paper.sheen : 0.0,
    edgeBurn: usePaper ? printOpts.burn || 0.0 : 0.0,
    tonerType: usePaper ? printOpts.tonerType || 0 : 0,
    tonerAmount: usePaper ? printOpts.tonerAmount || 0 : 0,
    testStrip: usePaper ? !!printOpts.testStrip : false,

    negativeMode,
    leakMode: 0,
    defectSeed: typeof activeDef.seed === "number" ? activeDef.seed : 0.42,
    lightLeak: activeDef.lightLeak.active ? activeDef.lightLeak.intensity : 0.0,
    chemStain: activeDef.chemStain.active ? activeDef.chemStain.intensity : 0.0,
    agedPaper: activeDef.agedPaper.active ? activeDef.agedPaper.intensity : 0.0,
    scratches: activeDef.scratches.active ? activeDef.scratches.intensity : 0.0,

    grain: effectiveGrain,
    grainSize: effectiveGrainSize
  };

  return targetCanvas ? renderToCanvas(targetCanvas, srcImg, params) : render(srcImg, params);
}
