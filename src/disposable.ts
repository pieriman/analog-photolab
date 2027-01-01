/* =========================================================
   DISPOSABLE.TS — USA & GETTA v5.0
   - Store frame separati & rendering non distruttivo (zero developedBlob duplicato!)
   - Fix race condition vintageDetailDirty su navigazione rapida
   - Rotella con pitch crescente + shake visivo su scatto bloccato
   - Barra progresso export batch ZIP & zero alert/confirm nativi
   - Layout griglia .frame-meta-row senza sovrapposizioni
   ========================================================= */

import type {
  ViewId,
  VintageDateMode,
  VintageDecade,
  VintageDecadeId,
  VintageEdit,
  VintageFrameRecord,
  VintageRollHydrated
} from "./types";
import { VINTAGE_DECADES } from "./catalog";
import {
  deleteVintageFrame,
  deleteVintageRollFull,
  getAllVintageRollsHydrated,
  saveVintageFrame,
  saveVintageRollMeta
} from "./storage";
import {
  applyHyperfocal1mConstraint,
  captureFrameWithSyncedFlash,
  getActiveFlashCapability,
  getCameraRestartPromise,
  getCameraSessionSeq,
  getFacingMode,
  getMediaStream,
  isRestartingCamera,
  openBestCameraStream,
  stopCamera,
  syncThirdsUI,
  syncViewfinderAspectFromVideo,
  toggleFacingMode,
  toggleThirdsVisible
} from "./camera";
import { MAX_TEX, render } from "./webgl/engine";
import {
  getAudioCtx,
  playFilmRewindSound,
  playFlashCapacitorWhine,
  playLockedShutterTick,
  playPlasticWheelClick,
  playPlasticWheelLock,
  playVintageShutterSound,
  vibrateLight,
  vibratePattern
} from "./audio";
import {
  hideBusy,
  makeAccessibleButton,
  shakeElement,
  showBusy,
  showConfirm,
  showToast,
  updateBusy
} from "./ui";
import {
  attachBlobToImage,
  canvasToBlob,
  downloadImagesBatch,
  loadImageFromSource,
  waitPaint,
  withTimeout
} from "./utils";
import { iconSvg, setButtonIcon, setStarButtonState } from "./icons";

export interface DisposableHost {
  switchView: (viewId: ViewId) => void;
  ensureBackGuard: () => void;
  refreshHomeStatus: () => void;
  refreshStorageSummary: () => Promise<void>;
}

let host: DisposableHost = {
  switchView: () => {},
  ensureBackGuard: () => {},
  refreshHomeStatus: () => {},
  refreshStorageSummary: async () => {}
};

const SEVEN_SEG_MAP: Record<string, number[]> = {
  "0": [1, 1, 1, 1, 1, 1, 0],
  "1": [0, 1, 1, 0, 0, 0, 0],
  "2": [1, 1, 0, 1, 1, 0, 1],
  "3": [1, 1, 1, 1, 0, 0, 1],
  "4": [0, 1, 1, 0, 0, 1, 1],
  "5": [1, 0, 1, 1, 0, 1, 1],
  "6": [1, 0, 1, 1, 1, 1, 1],
  "7": [1, 1, 1, 0, 0, 0, 0],
  "8": [1, 1, 1, 1, 1, 1, 1],
  "9": [1, 1, 1, 1, 0, 1, 1]
};

const DOT_MATRIX_5X7: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"]
};

let vintageStampFontsLoaded = false;
async function ensureVintageStampFontsLoaded(): Promise<void> {
  if (vintageStampFontsLoaded || !document.fonts?.load) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 32px "Special Elite"'),
        document.fonts.load('italic 700 32px "Playfair Display"'),
        document.fonts.load('800 32px "Montserrat"'),
        document.fonts.load('400 32px "Righteous"'),
        document.fonts.load('700 32px "Orbitron"'),
        document.fonts.load('400 32px "VT323"'),
        document.fonts.load('400 32px "Share Tech Mono"')
      ]),
      new Promise<void>((r) => setTimeout(r, 1100))
    ]);
    vintageStampFontsLoaded = true;
  } catch { /* ignore */ }
}

function drawQuartzDateStamp(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, text: string, glowColor = "#ff621f"): void {
  const minSide = Math.min(canvasW, canvasH);
  const digitH = Math.max(18, Math.round(minSide * 0.032));
  const digitW = digitH * 0.52;
  const thick = Math.max(2.0, digitH * 0.13);
  const gap = digitH * 0.28;
  const spaceGap = digitH * 0.42;
  const aposW = digitH * 0.22;

  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === " ") totalW += spaceGap;
    else if (ch === "'") totalW += aposW + gap * 0.4;
    else totalW += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
  }

  const startX = canvasW - Math.round(canvasW * 0.045) - totalW;
  const startY = canvasH - Math.round(canvasH * 0.038) - digitH;

  const drawHBar = (x: number, y: number, w: number, t: number) => {
    const hw = t * 0.48;
    ctx.beginPath();
    ctx.moveTo(x + hw, y);
    ctx.lineTo(x + w - hw, y);
    ctx.lineTo(x + w, y + hw);
    ctx.lineTo(x + w - hw, y + t);
    ctx.lineTo(x + hw, y + t);
    ctx.lineTo(x, y + hw);
    ctx.closePath();
    ctx.fill();
  };
  const drawVBar = (x: number, y: number, h: number, t: number) => {
    const hw = t * 0.48;
    ctx.beginPath();
    ctx.moveTo(x + hw, y);
    ctx.lineTo(x + t, y + hw);
    ctx.lineTo(x + t, y + h - hw);
    ctx.lineTo(x + hw, y + h);
    ctx.lineTo(x, y + h - hw);
    ctx.lineTo(x, y + hw);
    ctx.closePath();
    ctx.fill();
  };

  const renderPass = (fillStyle: string, shadowCol: string, shadowBlur: number) => {
    ctx.save();
    ctx.translate(startX, startY);
    ctx.transform(1, 0, -0.1, 1, 0, 0);
    ctx.fillStyle = fillStyle;
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = shadowBlur;
    let cx = 0;
    const halfH = digitH * 0.5;
    const segGap = thick * 0.16;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === " ") { cx += spaceGap; continue; }
      if (ch === "'") {
        ctx.fillRect(cx + aposW * 0.25, 0, thick * 0.9, digitH * 0.26);
        cx += aposW + gap * 0.4;
        continue;
      }
      const segs = SEVEN_SEG_MAP[ch];
      if (segs) {
        const hLen = digitW - thick * 0.5;
        const vLen = halfH - thick * 0.55;
        if (segs[0]) drawHBar(cx + thick * 0.25, 0, hLen, thick);
        if (segs[1]) drawVBar(cx + digitW - thick, thick * 0.25 + segGap, vLen - segGap, thick);
        if (segs[2]) drawVBar(cx + digitW - thick, halfH + segGap, vLen - segGap, thick);
        if (segs[3]) drawHBar(cx + thick * 0.25, digitH - thick, hLen, thick);
        if (segs[4]) drawVBar(cx, halfH + segGap, vLen - segGap, thick);
        if (segs[5]) drawVBar(cx, thick * 0.25 + segGap, vLen - segGap, thick);
        if (segs[6]) drawHBar(cx + thick * 0.25, halfH - thick * 0.5, hLen, thick);
      }
      cx += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
    }
    ctx.restore();
  };

  renderPass(glowColor, glowColor, Math.round(digitH * 0.65));
  renderPass("rgba(255, 218, 158, 0.92)", glowColor, Math.round(digitH * 0.14));
}

function drawCompactLcdDateStamp(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, text: string, glowColor = "#ff5514"): void {
  const minSide = Math.min(canvasW, canvasH);
  const digitH = Math.max(16, Math.round(minSide * 0.029));
  const digitW = digitH * 0.48;
  const thick = Math.max(1.5, digitH * 0.088);
  const gap = digitH * 0.34;
  const spaceGap = digitH * 0.48;
  const aposW = digitH * 0.2;

  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === " ") totalW += spaceGap;
    else if (ch === "'") totalW += aposW + gap * 0.35;
    else totalW += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
  }

  const startX = canvasW - Math.round(canvasW * 0.044) - totalW;
  const startY = canvasH - Math.round(canvasH * 0.038) - digitH;

  const renderPass = (fillStyle: string, shadowCol: string, shadowBlur: number) => {
    ctx.save();
    ctx.translate(startX, startY);
    ctx.fillStyle = fillStyle;
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = shadowBlur;
    let cx = 0;
    const halfH = digitH * 0.5;
    const g = thick * 0.6;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === " ") { cx += spaceGap; continue; }
      if (ch === "'") {
        ctx.fillRect(cx + aposW * 0.3, 0, thick * 1.1, digitH * 0.23);
        cx += aposW + gap * 0.35;
        continue;
      }
      const segs = SEVEN_SEG_MAP[ch];
      if (segs) {
        const hLen = digitW - thick * 1.4;
        const vLen = halfH - thick * 1.1;
        if (segs[0]) ctx.fillRect(cx + thick * 0.7, 0, hLen, thick);
        if (segs[1]) ctx.fillRect(cx + digitW - thick, g, thick, vLen);
        if (segs[2]) ctx.fillRect(cx + digitW - thick, halfH + g * 0.5, thick, vLen);
        if (segs[3]) ctx.fillRect(cx + thick * 0.7, digitH - thick, hLen, thick);
        if (segs[4]) ctx.fillRect(cx, halfH + g * 0.5, thick, vLen);
        if (segs[5]) ctx.fillRect(cx, g, thick, vLen);
        if (segs[6]) ctx.fillRect(cx + thick * 0.7, halfH - thick * 0.5, hLen, thick);
      }
      cx += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
    }
    ctx.restore();
  };

  renderPass(glowColor, glowColor, Math.round(digitH * 0.52));
  renderPass("rgba(255, 224, 175, 0.90)", glowColor, Math.round(digitH * 0.12));
}

function drawDotMatrixDateStamp(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, text: string, glowColor = "#ff6a22"): void {
  const minSide = Math.min(canvasW, canvasH);
  const digitH = Math.max(16, Math.round(minSide * 0.030));
  const dotPitch = digitH / 7;
  const dotR = Math.max(0.95, dotPitch * 0.42);
  const charGap = dotPitch * 1.9;
  const spaceGap = dotPitch * 2.8;

  const glyphWidth = (ch: string): number => {
    if (ch === " ") return spaceGap;
    if (ch === "'") return dotPitch * 2.4;
    if (ch === ".") return dotPitch * 2.4;
    return dotPitch * 5;
  };

  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    totalW += glyphWidth(text[i]);
    if (i < text.length - 1 && text[i] !== " " && text[i + 1] !== " ") totalW += charGap;
  }

  const startX = canvasW - Math.round(canvasW * 0.044) - totalW;
  const startY = canvasH - Math.round(canvasH * 0.038) - digitH;

  const renderDots = (fillStyle: string, shadowCol: string, shadowBlur: number, rMul = 1.0) => {
    ctx.save();
    ctx.translate(startX, startY);
    ctx.fillStyle = fillStyle;
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = shadowBlur;
    let cx = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === " ") { cx += spaceGap; continue; }
      const grid = DOT_MATRIX_5X7[ch];
      if (grid) {
        const colOffset = ch === "'" || ch === "." ? -dotPitch * 1.0 : 0;
        for (let r = 0; r < 7; r++) {
          const row = grid[r];
          for (let c = 0; c < 5; c++) {
            if (row[c] === "1") {
              ctx.beginPath();
              ctx.arc(cx + colOffset + (c + 0.5) * dotPitch, (r + 0.5) * dotPitch, dotR * rMul, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
      cx += glyphWidth(ch) + (i < text.length - 1 && text[i + 1] !== " " ? charGap : 0);
    }
    ctx.restore();
  };

  renderDots(glowColor, glowColor, Math.round(digitH * 0.48), 1.05);
  renderDots("rgba(255, 224, 168, 0.92)", glowColor, Math.round(digitH * 0.12), 0.72);
}

function drawY2kQuartzDateStamp(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, text: string, glowColor = "#ffcb3d"): void {
  const minSide = Math.min(canvasW, canvasH);
  const digitH = Math.max(17, Math.round(minSide * 0.029));
  const digitW = digitH * 0.44;
  const thick = Math.max(1.35, digitH * 0.078);
  const gap = digitH * 0.36;
  const spaceGap = digitH * 0.52;
  const aposW = digitH * 0.22;

  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === " ") totalW += spaceGap;
    else if (ch === "'") totalW += aposW + gap * 0.3;
    else totalW += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
  }

  const startX = canvasW - Math.round(canvasW * 0.044) - totalW;
  const startY = canvasH - Math.round(canvasH * 0.036) - digitH;

  const renderPass = (fillStyle: string, shadowCol: string, shadowBlur: number) => {
    ctx.save();
    ctx.translate(startX, startY);
    ctx.fillStyle = fillStyle;
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = shadowBlur;
    let cx = 0;
    const halfH = digitH * 0.5;
    const g = thick * 0.65;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === " ") { cx += spaceGap; continue; }
      if (ch === "'") {
        ctx.fillRect(cx + aposW * 0.32, 0, thick * 1.05, digitH * 0.24);
        cx += aposW + gap * 0.3;
        continue;
      }
      const segs = SEVEN_SEG_MAP[ch];
      if (segs) {
        const hLen = digitW - thick * 1.5;
        const vLen = halfH - thick * 1.15;
        if (segs[0]) ctx.fillRect(cx + thick * 0.75, 0, hLen, thick);
        if (segs[1]) ctx.fillRect(cx + digitW - thick, g, thick, vLen);
        if (segs[2]) ctx.fillRect(cx + digitW - thick, halfH + g * 0.45, thick, vLen);
        if (segs[3]) ctx.fillRect(cx + thick * 0.75, digitH - thick, hLen, thick);
        if (segs[4]) ctx.fillRect(cx, halfH + g * 0.45, thick, vLen);
        if (segs[5]) ctx.fillRect(cx, g, thick, vLen);
        if (segs[6]) ctx.fillRect(cx + thick * 0.75, halfH - thick * 0.5, hLen, thick);
      }
      cx += digitW + (i < text.length - 1 && text[i + 1] !== " " ? gap : 0);
    }
    ctx.restore();
  };

  renderPass("#ff7a18", "#ff6200", Math.round(digitH * 0.72));
  renderPass(glowColor, "#ff9924", Math.round(digitH * 0.32));
  renderPass("rgba(255, 245, 198, 0.96)", glowColor, Math.round(digitH * 0.08));
}

function drawSpacedTextRight(ctx: CanvasRenderingContext2D, text: string, rightX: number, baseY: number, trackingPx: number): void {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * trackingPx;
  let cx = rightX - totalW;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, baseY);
    cx += widths[i] + trackingPx;
  }
}

function drawEraDateStamp(ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number, text: string, decade: VintageDecade): void {
  if (!text) return;
  const glowColor = decade.stampColor || "#ff5514";
  if (decade.stampStyle === "quartz") { drawQuartzDateStamp(ctx, canvasW, canvasH, text, glowColor); return; }
  if (decade.stampStyle === "dot-matrix") { drawDotMatrixDateStamp(ctx, canvasW, canvasH, text, glowColor); return; }
  if (decade.stampStyle === "y2k-quartz") { drawY2kQuartzDateStamp(ctx, canvasW, canvasH, text, glowColor); return; }
  if (decade.stampStyle === "compact-lcd") { drawCompactLcdDateStamp(ctx, canvasW, canvasH, text, glowColor); return; }

  const minSide = Math.min(canvasW, canvasH);
  const fontSize = Math.max(18, Math.round(minSide * 0.03));
  const padX = Math.round(canvasW * 0.045);
  const padY = Math.round(canvasH * 0.038);

  ctx.save();
  ctx.textBaseline = "bottom";

  if (decade.stampStyle === "archival-stamp") {
    const fSz = Math.round(fontSize * 0.9);
    ctx.font = `400 ${fSz}px "Special Elite", "Courier New", monospace`;
    const tw = ctx.measureText(text).width;
    const boxPadX = Math.round(fSz * 0.36);
    const boxPadY = Math.round(fSz * 0.22);
    const bw = tw + boxPadX * 2;
    const bh = fSz + boxPadY * 1.5;
    ctx.translate(canvasW - padX - tw - boxPadX + bw / 2, canvasH - padY - fSz - boxPadY + bh / 2);
    ctx.rotate(-0.028);
    ctx.fillStyle = "rgba(18, 14, 10, 0.44)";
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    ctx.strokeStyle = glowColor;
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = Math.max(1.5, fSz * 0.07);
    ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = glowColor;
    ctx.fillText(text, 0, 1);
  } else if (decade.stampStyle === "kodachrome-serif") {
    ctx.font = `italic 700 ${Math.round(fontSize * 1.05)}px "Playfair Display", Georgia, serif`;
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(18, 10, 4, 0.72)";
    ctx.fillText(text, canvasW - padX + 2, canvasH - padY + 2);
    ctx.fillStyle = glowColor;
    ctx.globalAlpha = 0.94;
    ctx.fillText(text, canvasW - padX, canvasH - padY);
  } else if (decade.stampStyle === "mod-geometric") {
    const fSz = Math.round(fontSize * 0.88);
    ctx.font = `800 ${fSz}px "Montserrat", "Futura", sans-serif`;
    ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
    ctx.shadowBlur = Math.round(fSz * 0.28);
    ctx.fillStyle = glowColor;
    drawSpacedTextRight(ctx, text, canvasW - padX, canvasH - padY, fSz * 0.22);
  } else if (decade.stampStyle === "retro-groovy") {
    const fSz = Math.round(fontSize * 1.06);
    ctx.font = `400 ${fSz}px "Righteous", "Trebuchet MS", sans-serif`;
    ctx.textAlign = "right";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2.5, fSz * 0.14);
    ctx.strokeStyle = "rgba(42, 22, 8, 0.88)";
    ctx.strokeText(text, canvasW - padX, canvasH - padY);
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = Math.round(fSz * 0.36);
    ctx.fillStyle = glowColor;
    ctx.fillText(text, canvasW - padX, canvasH - padY);
  }

  ctx.restore();
}

/* --- Stato modulo --- */
const storedDec = localStorage.getItem("analog_photolab_vintage_decade") as VintageDecadeId | null;
let selectedVintageDecadeId: VintageDecadeId = VINTAGE_DECADES.some((d) => d.id === storedDec) ? storedDec! : "1990s";
let selectedVintageExposures = 12;
let vintageRandomEnabled = false;
let vintageDateMode: VintageDateMode = "era";
let vintageFlashState: "off" | "charging" | "ready" = "off";
let vintageFlashChargeTimer: ReturnType<typeof setTimeout> | undefined;

let vintageHyperfocalHwLocked = false;
let vintageNearFocusSim = false;
let vintageMeasuredSceneEV100 = 11.5;
let vintageComputedOffsetEV = 0.0;
let vintageMeterTimer: ReturnType<typeof setInterval> | undefined;
const vintageMeterCanvas = document.createElement("canvas");
vintageMeterCanvas.width = 32;
vintageMeterCanvas.height = 24;
const vintageMeterCtx = vintageMeterCanvas.getContext("2d", { willReadFrequently: true });

const storedSimMode = localStorage.getItem("analog_photolab_vintage_sim_mode");
let vintageSimMode: "basic" | "full" = storedSimMode === "full" ? "full" : "basic";
let vintageVfExpanded = false;

let vintageWheelArmed = false;
let vintageWheelProgress = 0;
let vintageWheelLastNotch = 0;
let vintageWheelVisualOffset = 0;
let vintageWheelAngleDeg = 0;

let vintageCapturing = false;
let vintageDeveloping = false;
let vintagePendingCount = 0;
let vintageSaveQueue: Promise<unknown> = Promise.resolve();

let currentVintageRoll: VintageRollHydrated | null = null;
let activeVintageDetailIdx = 0;
let activeVintageRawImg: HTMLImageElement | null = null;
let activeVintagePreviewImg: HTMLCanvasElement | HTMLImageElement | null = null;
let vintageDetailShowOriginal = false;
let vintageDetailDirty = false;
let vintageEditSaveTimer: ReturnType<typeof setTimeout> | undefined;

let vintagePreviewRafPending = false;
let vintagePreviewPromise: Promise<void> | null = null;
let queuedVintagePreview = false;
let vintageInteractivePreview = false;

let vintageMultiMode = false;
const vintageSelectedIndices = new Set<number>();

/* --- Exports per main.ts --- */
export function isVintageCapturing(): boolean { return vintageCapturing; }
export function isVintageDeveloping(): boolean { return vintageDeveloping; }
export function isVintageMultiMode(): boolean { return vintageMultiMode; }
export function clearCurrentVintageRollIfMatches(idsToClear: Set<string>): void {
  if (currentVintageRoll && idsToClear.has(currentVintageRoll.id)) currentVintageRoll = null;
}
export function clearCurrentVintageRoll(): void { currentVintageRoll = null; }
export function waitVintageSaveQueue(): Promise<void> {
  return Promise.race([vintageSaveQueue.then(() => undefined, () => undefined), new Promise<void>((r) => setTimeout(r, 1200))]);
}

function getActiveVintageDecade(id: string = selectedVintageDecadeId): VintageDecade {
  return VINTAGE_DECADES.find((d) => d.id === id) ?? VINTAGE_DECADES[VINTAGE_DECADES.length - 1];
}

function getVintageDateParts() {
  const now = new Date();
  return {
    mm: String(now.getMonth() + 1).padStart(2, "0"),
    dd: String(now.getDate()).padStart(2, "0"),
    todayYY: "'" + String(now.getFullYear()).slice(-2)
  };
}

function formatDateForDecade(yy: string, mm: string, dd: string, decade: VintageDecade): string {
  switch (decade.stampStyle) {
    case "archival-stamp": return `[${yy}.${mm}.${dd}]`;
    case "kodachrome-serif": return `${yy}·${mm}·${dd}`;
    case "mod-geometric": return `${yy}/${mm}/${dd}`;
    case "retro-groovy": return `${yy}-${mm}-${dd}`;
    case "dot-matrix": return `${yy.replace(/^'/, "")}.${mm}.${dd}`;
    case "y2k-quartz": return `${yy} ${mm} ${dd}`;
    default: return `${yy} ${mm} ${dd}`;
  }
}

function getVintageDateStampString(decade: VintageDecade): string {
  if (vintageDateMode === "off") return "";
  const { mm, dd, todayYY } = getVintageDateParts();
  return formatDateForDecade(vintageDateMode === "today" ? todayYY : decade.yearStamp, mm, dd, decade);
}

function resolveFrameStampString(frame: VintageFrameRecord, decade: VintageDecade): string {
  if (frame.dateMMDD) {
    const [mm, dd] = frame.dateMMDD.split(" ");
    const yy = frame.dateModeAtShot === "today" && frame.todayYY ? frame.todayYY : decade.yearStamp;
    return formatDateForDecade(yy, mm || "01", dd || "01", decade);
  }
  if (frame.stamp) return frame.stamp;
  const { mm, dd } = getVintageDateParts();
  return formatDateForDecade(decade.yearStamp, mm, dd, decade);
}

function buildVintageFastPreviewSource(img: HTMLImageElement, maxDim = 1200): HTMLCanvasElement | HTMLImageElement {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h || (w <= maxDim && h <= maxDim)) return img;
  const sc = Math.min(maxDim / w, maxDim / h);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * sc));
  c.height = Math.max(1, Math.round(h * sc));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function toMeta(roll: VintageRollHydrated) {
  return {
    id: roll.id,
    createdAt: roll.createdAt,
    decadeId: roll.decadeId,
    capacity: roll.capacity,
    status: roll.status,
    mixedEras: roll.mixedEras,
    frameIds: roll.frames.map((f) => f.id)
  };
}

export async function enterDisposableSection(): Promise<void> {
  await waitVintageSaveQueue();
  const vRolls = await getAllVintageRollsHydrated();
  const activeShooting = vRolls.find((r) => r.status === "shooting");
  if (activeShooting) {
    currentVintageRoll = activeShooting;
    enterVintageCameraMode();
    return;
  }
  renderVintageHomeGrid();
  await refreshVintageArchiveList();
  host.switchView("view-disposable-load");
}

function renderVintageHomeGrid(): void {
  const grid = document.getElementById("vintageDecadeGrid");
  if (!grid) return;
  grid.innerHTML = "";
  VINTAGE_DECADES.forEach((d) => {
    const card = document.createElement("div");
    card.className = "film-option" + (d.id === selectedVintageDecadeId ? " selected" : "") + (d.id === "1999" ? " featured-decade" : "");
    card.style.setProperty("--brand-color", d.color);

    const strip = document.createElement("div");
    strip.className = "film-canister-strip";
    const pill = document.createElement("span");
    pill.className = "film-canister-pill";
    pill.style.background = d.color;
    pill.style.color = d.textColor;
    pill.textContent = d.tag;
    const modeEl = document.createElement("span");
    modeEl.className = "film-canister-iso";
    modeEl.textContent = d.emulsion.isBW ? "B&W" : "COLOR";
    strip.append(pill, modeEl);

    const title = document.createElement("strong");
    title.textContent = d.name;
    const sub = document.createElement("small");
    sub.textContent = d.subtitle;
    card.append(strip, title, sub);

    makeAccessibleButton(card, () => {
      selectedVintageDecadeId = d.id;
      localStorage.setItem("analog_photolab_vintage_decade", d.id);
      renderVintageHomeGrid();
    });
    grid.appendChild(card);
  });

  const active = getActiveVintageDecade();
  const badge = document.getElementById("selectedVintageEraBadge");
  if (badge) {
    badge.textContent = active.tag;
    badge.style.backgroundColor = active.color;
    badge.style.color = active.textColor;
  }
}

export async function refreshVintageArchiveList(): Promise<void> {
  const rolls = await getAllVintageRollsHydrated();
  const developed = rolls.filter((r) => r.status === "developed");
  const list = document.getElementById("vintageArchiveList");
  const emptyMsg = document.getElementById("vintageArchiveEmptyMsg");
  const countEl = document.getElementById("vintageArchiveCount");
  if (!list || !emptyMsg || !countEl) return;

  countEl.textContent = `${developed.length} ${developed.length === 1 ? "rullino" : "rullini"}`;
  list.innerHTML = "";
  if (developed.length === 0) {
    emptyMsg.style.display = "block";
    return;
  }
  emptyMsg.style.display = "none";

  developed.forEach((vRoll) => {
    const dec = getActiveVintageDecade(vRoll.decadeId);
    const item = document.createElement("div");
    item.className = "archive-item";
    item.style.borderLeft = `4px solid ${dec.color}`;
    const dateStr = new Date(vRoll.createdAt).toLocaleDateString("it-IT", { day: "2-digit", month: "short" });
    const savedCount = vRoll.frames.filter((f) => f.savedLocally).length;
    const starCount = vRoll.frames.filter((f) => f.starred).length;

    const info = document.createElement("div");
    const st = document.createElement("strong");
    st.textContent = `${dec.name} (${dec.tag})${vRoll.mixedEras ? " • Misto" : ""}`;
    const sm = document.createElement("small");
    sm.textContent = `${vRoll.frames.length} pose • ★ ${starCount} • ✓ ${savedCount} • ${dateStr}`;
    info.append(st, sm);

    const cta = document.createElement("span");
    cta.style.cssText = "color:#e63946; font-size:12px; font-weight:800;";
    cta.textContent = "Apri →";
    item.append(info, cta);

    makeAccessibleButton(item, () => {
      currentVintageRoll = vRoll;
      vintageMultiMode = false;
      vintageSelectedIndices.clear();
      openVintageLabRoll().catch(() => {});
    });
    list.appendChild(item);
  });
}

function getEffectiveVintageCount(): number {
  return currentVintageRoll ? currentVintageRoll.frames.length + vintagePendingCount : 0;
}

function setVintageWheelArmedState(armed: boolean): void {
  vintageWheelArmed = armed;
  if (armed) vintageWheelProgress = 100;
  else {
    vintageWheelProgress = 0;
    vintageWheelLastNotch = 0;
  }
  syncVintageWheelUI();
}

function syncVintageWheelUI(): void {
  const housing = document.getElementById("vintageWheelControl");
  const fill = document.getElementById("vintageWheelProgressFill");
  const hint = document.getElementById("vintageWheelHint");
  const shutterBtn = document.getElementById("vintageShutterBtn");
  const shutterLbl = document.getElementById("vintageShutterLabel");
  const dot = document.getElementById("vintageCockDot");
  const extDot = document.getElementById("vintageBasicCockDot");
  const badge = document.getElementById("vintageCockBadge");
  if (!housing || !fill || !hint || !shutterBtn || !shutterLbl || !dot || !badge) return;

  const isFull = !!currentVintageRoll && getEffectiveVintageCount() >= currentVintageRoll.capacity;
  const eraId = currentVintageRoll?.decadeId ?? selectedVintageDecadeId;
  const mechHint = getWheelMechanismMeta(eraId).hint;
  fill.style.width = `${Math.min(100, Math.round(vintageWheelProgress))}%`;
  updateWheelMechanismVisual(eraId);

  if (isFull) {
    housing.classList.remove("needs-wind", "armed");
    shutterBtn.classList.add("locked");
    dot.classList.remove("armed");
    extDot?.classList.remove("armed");
    badge.classList.remove("armed");
    badge.textContent = "RULLINO FINITO • SVILUPPA";
    shutterLbl.textContent = "FINE";
    hint.textContent = "FINE RULLINO";
    return;
  }
  if (vintageWheelArmed) {
    housing.classList.remove("needs-wind");
    housing.classList.add("armed");
    shutterBtn.classList.remove("locked");
    dot.classList.add("armed");
    extDot?.classList.add("armed");
    badge.classList.add("armed");
    badge.textContent = "OTTURATORE PRONTO";
    shutterLbl.textContent = "SCATTA";
    hint.textContent = "CARICA OK";
  } else {
    housing.classList.remove("armed");
    housing.classList.add("needs-wind");
    shutterBtn.classList.add("locked");
    dot.classList.remove("armed");
    extDot?.classList.remove("armed");
    badge.classList.remove("armed");
    badge.textContent = `${mechHint} PER CARICARE`;
    shutterLbl.textContent = "BLOCCATO";
    hint.textContent = vintageWheelProgress > 0 ? `CARICA... ${Math.round(vintageWheelProgress)}%` : mechHint;
  }
}

function updateVintageFlashButtonUI(): void {
  const btn = document.getElementById("vintageFlashChargeBtn") as HTMLButtonElement | null;
  const lbl = document.getElementById("vintageFlashLabel");
  if (!btn || !lbl) return;
  const fCap = getActiveFlashCapability();
  if (getMediaStream() && !fCap.available) {
    if (vintageFlashChargeTimer !== undefined) clearTimeout(vintageFlashChargeTimer);
    vintageFlashState = "off";
    btn.classList.remove("charging", "ready");
    btn.disabled = true;
    lbl.innerHTML = `${iconSvg("flash", "al-icon-xs")}<span>FLASH N/D</span>`;
    return;
  }
  btn.disabled = false;
  btn.classList.remove("charging", "ready");
  if (vintageFlashState === "charging") {
    btn.classList.add("charging");
    lbl.textContent = "CARICA FLASH...";
  } else if (vintageFlashState === "ready") {
    btn.classList.add("ready");
    lbl.innerHTML = `${iconSvg("flash", "al-icon-xs")}<span>${fCap.label} PRONTO</span>`;
  } else {
    lbl.innerHTML = `${iconSvg("flash", "al-icon-xs")}<span>CARICA FLASH</span>`;
  }
}

function updateVintageFocusUI(): void {
  const badge = document.getElementById("vintageFocusBadge");
  const video = document.getElementById("vintageVideo");
  if (badge) {
    badge.classList.toggle("near-warn", vintageNearFocusSim);
    badge.classList.toggle("hw-locked", !vintageNearFocusSim && vintageHyperfocalHwLocked);
    badge.textContent = vintageNearFocusSim
      ? "⚠️ <1m FUORI FUOCO"
      : vintageHyperfocalHwLocked
        ? "📏 1m–∞ (FISSO HW)"
        : "📏 1m–∞ (TOCCA <1m)";
    badge.title = "Simula l'ottica a fuoco fisso delle usa e getta (~1m–∞). Tocca per simulare un soggetto a meno di 1 metro.";
  }
  if (video) video.style.filter = vintageNearFocusSim ? "blur(3.2px)" : "none";
}

function triggerVintageFlashCharge(): void {
  const fCap = getActiveFlashCapability();
  if (getMediaStream() && !fCap.available) {
    vintageFlashState = "off";
    updateVintageFlashButtonUI();
    showToast("Flash hardware non disponibile su questa lente posteriore.", { tone: "warn" });
    return;
  }
  if (vintageFlashChargeTimer !== undefined) clearTimeout(vintageFlashChargeTimer);
  if (vintageFlashState === "off") {
    vintageFlashState = "charging";
    updateVintageFlashButtonUI();
    playFlashCapacitorWhine();
    vintageFlashChargeTimer = setTimeout(() => {
      if (vintageFlashState === "charging") {
        vintageFlashState = "ready";
        updateVintageFlashButtonUI();
      }
    }, 780);
  } else {
    vintageFlashState = "off";
    updateVintageFlashButtonUI();
  }
}

function escapeHtmlAttr(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

interface WheelMechanismMeta {
  mech: string;
  hint: string;
  rotary: boolean;
  html: string;
}

function getWheelMechanismMeta(eraId: VintageDecadeId): WheelMechanismMeta {
  switch (eraId) {
    case "1940s":
      return {
        mech: "cardboard-slot",
        hint: "TIRA LINGUETTA",
        rotary: false,
        html: `
          <svg viewBox="0 0 112 44" class="wheel-svg wheel-svg-40s" aria-hidden="true">
            <rect x="2" y="4" width="108" height="36" rx="18" fill="#a87d41" stroke="#3c162e" stroke-width="2.5"/>
            <rect x="10" y="13" width="92" height="18" rx="9" fill="#2d1322" stroke="#f3d79e" stroke-width="1.2"/>
            <g class="wheel-track-strip">
              <path d="M22 22 L30 16 V28 Z M38 22 L46 16 V28 Z M54 22 L62 16 V28 Z M70 22 L78 16 V28 Z M86 22 L94 16 V28 Z" fill="#f3d79e" opacity="0.88"/>
            </g>
            <rect class="wheel-slider-thumb" x="14" y="9" width="22" height="26" rx="6" fill="#d63626" stroke="#f3d79e" stroke-width="1.8"/>
            <line class="wheel-slider-grip" x1="22" y1="14" x2="22" y2="30" stroke="#fff8e8" stroke-width="1.6" stroke-linecap="round"/>
            <line class="wheel-slider-grip" x1="28" y1="14" x2="28" y2="30" stroke="#fff8e8" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        `
      };
    case "1950s":
      return {
        mech: "bakelite-knob",
        hint: "RUOTA MANOPOLA",
        rotary: true,
        html: `
          <svg viewBox="0 0 72 72" class="wheel-svg wheel-svg-50s" aria-hidden="true">
            <circle cx="36" cy="36" r="33" fill="#241712" stroke="#d9c6af" stroke-width="2.2"/>
            <g class="wheel-rotor">
              <circle cx="36" cy="36" r="27" fill="#b49a7f" stroke="#3a2820" stroke-width="2"/>
              <circle cx="36" cy="36" r="27" fill="none" stroke="#f2e4d3" stroke-width="6" stroke-dasharray="4 4.48"/>
              <circle cx="36" cy="36" r="18" fill="#9c8065" stroke="#47332a" stroke-width="1.5"/>
              <path d="M36 14 V26" stroke="#fff7ec" stroke-width="3.2" stroke-linecap="round"/>
              <circle cx="36" cy="36" r="5" fill="#32221b"/>
            </g>
          </svg>
        `
      };
    case "1960s":
      return {
        mech: "ratchet-lever",
        hint: "AZIONA LEVA",
        rotary: true,
        html: `
          <svg viewBox="0 0 112 52" class="wheel-svg wheel-svg-60s" aria-hidden="true">
            <rect x="3" y="10" width="106" height="32" rx="16" fill="#181a1f" stroke="#d1d5db" stroke-width="2"/>
            <g class="wheel-rotor">
              <circle cx="32" cy="26" r="15" fill="#d1d5db" stroke="#111317" stroke-width="2"/>
              <circle cx="32" cy="26" r="15" fill="none" stroke="#4b5563" stroke-width="4" stroke-dasharray="3.2 4.65"/>
              <rect x="29" y="20" width="60" height="12" rx="6" fill="url(#metalGrad60)" stroke="#111317" stroke-width="1.8"/>
              <circle cx="84" cy="26" r="7.5" fill="#c81e1e" stroke="#f9fafb" stroke-width="1.6"/>
              <circle cx="32" cy="26" r="5" fill="#111317"/>
            </g>
            <defs>
              <linearGradient id="metalGrad60" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#f3f4f6"/>
                <stop offset="55%" stop-color="#cbd5e1"/>
                <stop offset="100%" stop-color="#6b7280"/>
              </linearGradient>
            </defs>
          </svg>
        `
      };
    case "1970s":
      return {
        mech: "pocket-slide",
        hint: "SCORRI 110",
        rotary: false,
        html: `
          <svg viewBox="0 0 118 36" class="wheel-svg wheel-svg-70s" aria-hidden="true">
            <rect x="2" y="4" width="114" height="28" rx="6" fill="#0d0e11" stroke="#c9c2b0" stroke-width="2"/>
            <rect x="10" y="11" width="98" height="14" rx="3" fill="#27272a" stroke="#52525b" stroke-width="1"/>
            <g class="wheel-track-strip">
              <path d="M18 18 L24 13 M18 18 L24 23 M34 18 L40 13 M34 18 L40 23 M50 18 L56 13 M50 18 L56 23 M66 18 L72 13 M66 18 L72 23 M82 18 L88 13 M82 18 L88 23 M98 18 L104 13 M98 18 L104 23" stroke="#e4e4e7" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>
            </g>
            <rect class="wheel-slider-thumb" x="12" y="6" width="30" height="24" rx="4" fill="#d8d2c2" stroke="#18181b" stroke-width="1.8"/>
            <line class="wheel-slider-grip" x1="21" y1="10" x2="21" y2="26" stroke="#18181b" stroke-width="2"/>
            <line class="wheel-slider-grip" x1="27" y1="10" x2="27" y2="26" stroke="#dc2626" stroke-width="2"/>
            <line class="wheel-slider-grip" x1="33" y1="10" x2="33" y2="26" stroke="#18181b" stroke-width="2"/>
          </svg>
        `
      };
    case "1990s":
      return {
        mech: "kodak-wheel",
        hint: "GIRA ROTELLA",
        rotary: false,
        html: `
          <svg viewBox="0 0 116 42" class="wheel-svg wheel-svg-90s" aria-hidden="true">
            <rect x="2" y="3" width="112" height="36" rx="10" fill="#18181b" stroke="#f6b800" stroke-width="3"/>
            <clipPath id="clip90"><rect x="9" y="8" width="98" height="26" rx="5"/></clipPath>
            <g clip-path="url(#clip90)">
              <rect x="9" y="8" width="98" height="26" fill="#232329"/>
              <g class="wheel-track-strip">
                <rect x="-40" y="8" width="196" height="26" fill="url(#teeth90)"/>
              </g>
            </g>
            <rect x="55" y="7" width="6" height="28" rx="2" fill="#d92b2b" stroke="#ffffff" stroke-width="1"/>
            <defs>
              <pattern id="teeth90" width="12" height="26" patternUnits="userSpaceOnUse">
                <rect x="0" y="0" width="6" height="26" fill="#0d0d10"/>
                <rect x="6" y="0" width="4" height="26" fill="#4b4b55"/>
                <rect x="10" y="0" width="2" height="26" fill="#f6b800" opacity="0.45"/>
              </pattern>
            </defs>
          </svg>
        `
      };
    case "1999":
      return {
        mech: "y2k-ratchet",
        hint: "CARICA Y2K",
        rotary: false,
        html: `
          <svg viewBox="0 0 118 44" class="wheel-svg wheel-svg-99" aria-hidden="true">
            <rect x="2" y="3" width="114" height="38" rx="19" fill="#0d7a3f" stroke="#eef0f9" stroke-width="2.6"/>
            <clipPath id="clip99"><rect x="11" y="9" width="96" height="26" rx="13"/></clipPath>
            <g clip-path="url(#clip99)">
              <rect x="11" y="9" width="96" height="26" fill="#1e293b"/>
              <g class="wheel-track-strip">
                <rect x="-40" y="9" width="196" height="26" fill="url(#teeth99)"/>
              </g>
            </g>
            <circle cx="59" cy="22" r="5" fill="#facc15" stroke="#0b1120" stroke-width="1.6"/>
            <defs>
              <pattern id="teeth99" width="10" height="26" patternUnits="userSpaceOnUse">
                <rect x="0" y="0" width="4.5" height="26" fill="#cbd5e1"/>
                <rect x="4.5" y="0" width="3" height="26" fill="#475569"/>
                <rect x="7.5" y="0" width="2.5" height="26" fill="#94a3b8"/>
              </pattern>
            </defs>
          </svg>
        `
      };
    case "1980s":
    default:
      return {
        mech: "fuji-gear",
        hint: "GIRA ROTELLA",
        rotary: false,
        html: `
          <svg viewBox="0 0 112 40" class="wheel-svg wheel-svg-80s" aria-hidden="true">
            <rect x="2" y="3" width="108" height="34" rx="7" fill="#0e0f12" stroke="#ec3b2b" stroke-width="2.2"/>
            <clipPath id="clip80"><rect x="8" y="8" width="96" height="24" rx="4"/></clipPath>
            <g clip-path="url(#clip80)">
              <rect x="8" y="8" width="96" height="24" fill="#18181b"/>
              <g class="wheel-track-strip">
                <rect x="-40" y="8" width="192" height="24" fill="url(#teeth80)"/>
              </g>
            </g>
            <rect x="54" y="6" width="4" height="28" rx="1.5" fill="#ff7e47"/>
            <defs>
              <pattern id="teeth80" width="9" height="24" patternUnits="userSpaceOnUse">
                <rect x="0" y="0" width="4" height="24" fill="#050507"/>
                <rect x="4" y="0" width="3.5" height="24" fill="#3f3f46"/>
                <rect x="7.5" y="0" width="1.5" height="24" fill="#1f1f23"/>
              </pattern>
            </defs>
          </svg>
        `
      };
  }
}

let renderedWheelEraId: VintageDecadeId | null = null;

function renderWheelMechanism(d: VintageDecade): void {
  const housing = document.getElementById("vintageWheelControl");
  const disc = document.getElementById("vintageWheelDisc");
  if (!housing || !disc) return;
  const meta = getWheelMechanismMeta(d.id);
  housing.setAttribute("data-mech", meta.mech);
  if (renderedWheelEraId !== d.id) {
    renderedWheelEraId = d.id;
    disc.innerHTML = meta.html;
    updateWheelMechanismVisual(d.id);
  }
}

function updateWheelMechanismVisual(eraId: VintageDecadeId): void {
  const disc = document.getElementById("vintageWheelDisc");
  if (!disc) return;
  const pct = Math.max(0, Math.min(100, vintageWheelProgress)) / 100;

  if (eraId === "1950s") {
    const rotor = disc.querySelector<SVGGElement>(".wheel-rotor");
    if (rotor) rotor.setAttribute("transform", `rotate(${Math.round(vintageWheelAngleDeg)} 36 36)`);
    return;
  }
  if (eraId === "1960s") {
    const rotor = disc.querySelector<SVGGElement>(".wheel-rotor");
    const swing = vintageWheelArmed ? 28 : Math.round(pct * 28 - 10);
    if (rotor) rotor.setAttribute("transform", `rotate(${swing} 32 26)`);
    return;
  }
  if (eraId === "1940s" || eraId === "1970s") {
    const maxShift = eraId === "1940s" ? 62 : 64;
    const tx = Math.round(pct * maxShift);
    const thumb = disc.querySelector<SVGElement>(".wheel-slider-thumb");
    if (thumb) thumb.setAttribute("transform", `translate(${tx}, 0)`);
    disc.querySelectorAll<SVGElement>(".wheel-slider-grip").forEach((g) => {
      g.setAttribute("transform", `translate(${tx}, 0)`);
    });
    return;
  }
  const track = disc.querySelector<SVGGElement>(".wheel-track-strip");
  if (track) {
    track.setAttribute("transform", `translate(${Math.round(vintageWheelVisualOffset)}, 0)`);
  }
}

function computeCameraEffectiveEV100(d: VintageDecade, flashOn: boolean): number {
  const ap = d.aperture || 11;
  const shutter = (flashOn && d.flashShutterSec) ? d.flashShutterSec : (d.shutterSec || 1 / 100);
  const iso = d.iso || 100;
  return Math.log2((ap * ap) / shutter) - Math.log2(iso / 100);
}

function updateVintageExposureMeterUI(): void {
  const d = getActiveVintageDecade(currentVintageRoll?.decadeId ?? selectedVintageDecadeId);
  const flashOn = vintageFlashState === "ready";
  const camEV100 = computeCameraEffectiveEV100(d, flashOn);
  const rawDelta = vintageMeasuredSceneEV100 - camEV100;
  // La pellicola negativa ha ampia latitudine: comprimiamo il delta per simulare il comportamento
  // reale tra ISO 25 (serve luce!) e ISO 800 (regge interni) senza rendere tutto nero sugli smartphone AE.
  const flashFill = flashOn ? 2.4 : 0.0;
  const baseEV = d.evBase || 0.0;
  const meterDelta = Math.max(-1.15, Math.min(0.30, (rawDelta + flashFill) * 0.14));
  vintageComputedOffsetEV = Math.max(-1.35, Math.min(0.35, +(baseEV + meterDelta).toFixed(2)));

  const vfEra = document.getElementById("vintageVfEraLabel");
  if (vfEra) {
    const lensStr = d.lensLabel || "";
    const shutStr = flashOn && d.flashShutterSec ? `1/${Math.round(1 / d.flashShutterSec)}s` : (d.shutterLabel || "");
    const isoStr = `ISO ${d.iso || 100}`;
    const warn = rawDelta < -3.0 && !flashOn ? " • POCA LUCE" : rawDelta > 3.2 ? " • +LUCE" : "";
    vfEra.textContent = `${lensStr} • ${shutStr} • ${isoStr}${warn}`;
  }
}

function sampleVintageSceneLight(): void {
  const view = document.getElementById("view-vintage-camera");
  if (!view || !view.classList.contains("active")) return;
  const video = document.getElementById("vintageVideo") as HTMLVideoElement | null;
  if (!video || !vintageMeterCtx || video.readyState < 2 || video.videoWidth === 0) return;
  try {
    vintageMeterCtx.drawImage(video, 0, 0, 32, 24);
    const data = vintageMeterCtx.getImageData(0, 0, 32, 24).data;
    let sumLin = 0;
    const count = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumLin += Math.pow(lum, 2.2);
    }
    const avgLin = Math.max(0.004, sumLin / Math.max(1, count));
    // Allineato alla scala Sunny-16 di film35mm.ts (avgLin=0.18 -> ~11.2 EV100 giorno/interni luminosi)
    vintageMeasuredSceneEV100 = 11.2 + Math.log2(avgLin / 0.18) * 1.9;
    updateVintageExposureMeterUI();
  } catch { /* ignore */ }
}

function startVintageMeterLoop(): void {
  stopVintageMeterLoop();
  vintageMeterTimer = setInterval(sampleVintageSceneLight, 800);
}

function stopVintageMeterLoop(): void {
  if (vintageMeterTimer !== undefined) {
    clearInterval(vintageMeterTimer);
    vintageMeterTimer = undefined;
  }
}

function applyVintageLensZoomToVideo(d: VintageDecade): void {
  const video = document.getElementById("vintageVideo");
  if (video) {
    video.style.setProperty("--lens-zoom", String(d.fovZoom ?? 1.0));
  }
}

function renderBasicCameraDecal(d: VintageDecade): void {
  const el = document.getElementById("vintageBasicDecal");
  if (!el) return;
  const spec = escapeHtmlAttr(d.bodySpecLine || "");
  const instr = escapeHtmlAttr(d.bodyInstructions || "");
  const film = escapeHtmlAttr(d.filmStock || d.subtitle);
  const lensTag = escapeHtmlAttr(`${d.lensLabel || ""} • ${d.shutterLabel || ""} • ISO ${d.iso || 100}`);

  switch (d.id) {
    case "1940s":
      el.innerHTML = `
        <div class="cam-decal decal-1940s">
          <div class="decal-40s-top">${spec}</div>
          <div class="decal-40s-band">
            <span class="decal-40s-wordmark">Photo-Pac</span>
          </div>
          <div class="decal-40s-lower">
            <div class="decal-40s-halftone">
              <span class="decal-40s-script">Camera</span>
            </div>
            <div class="decal-40s-info">
              <strong>8 EXPOSURES</strong>
              <span>PRINTED 3¼×4½&quot;</span>
              <small>${lensTag}</small>
            </div>
          </div>
          <div class="decal-40s-footer">SNAP AND MAIL • ${film}</div>
        </div>
      `;
      break;
    case "1950s":
      el.innerHTML = `
        <div class="cam-decal decal-1950s">
          <div class="decal-50s-plate">
            <div class="decal-50s-kodak">Kodak</div>
            <div class="decal-50s-ring">
              <svg viewBox="0 0 120 120" class="decal-50s-dial-svg" aria-hidden="true">
                <circle cx="60" cy="60" r="52" fill="none" stroke="#b91c1c" stroke-width="1.6" stroke-dasharray="3 4" />
                <circle cx="60" cy="60" r="41" fill="#1e1815" stroke="#c8c2b6" stroke-width="3" />
                <circle cx="60" cy="60" r="24" fill="#0f0c0b" stroke="#635850" stroke-width="2" />
                <circle cx="60" cy="60" r="10" fill="#2c3e50" />
                <circle cx="55" cy="55" r="3.5" fill="rgba(255,255,255,0.45)" />
              </svg>
            </div>
            <div class="decal-50s-titles">
              <strong>BROWNIE <em>Holiday</em></strong>
              <span>${spec}</span>
              <small>${instr}</small>
            </div>
          </div>
        </div>
      `;
      break;
    case "1960s":
      el.innerHTML = `
        <div class="cam-decal decal-1960s">
          <div class="decal-60s-top-strip">
            <span class="decal-60s-grid" aria-hidden="true"></span>
            <div class="decal-60s-nameplate">
              <span class="decal-60s-inst">INSTAMATIC</span>
              <span class="decal-60s-100">100</span>
            </div>
          </div>
          <div class="decal-60s-front">
            <div class="decal-60s-kodak">Kodak</div>
            <svg viewBox="0 0 110 110" class="decal-60s-lens-svg" aria-hidden="true">
              <circle cx="55" cy="55" r="48" fill="#d4d6d9" stroke="#22252a" stroke-width="4" stroke-dasharray="5 3" />
              <circle cx="55" cy="55" r="36" fill="#1b1e23" stroke="#9ca3af" stroke-width="2.5" />
              <circle cx="55" cy="55" r="16" fill="#090b0f" />
              <circle cx="50" cy="50" r="4" fill="rgba(255,255,255,0.45)" />
            </svg>
            <div class="decal-60s-copy">
              <strong>${lensTag}</strong>
              <span>${instr}</span>
            </div>
          </div>
        </div>
      `;
      break;
    case "1970s":
      el.innerHTML = `
        <div class="cam-decal decal-1970s">
          <div class="decal-70s-plate">
            <div class="decal-70s-magicube" title="Magicube socket">
              <span class="decal-70s-socket-x"></span>
            </div>
            <div class="decal-70s-titles">
              <strong>pocket <em>INSTAMATIC</em> 20</strong>
              <span>${spec}</span>
            </div>
          </div>
          <div class="decal-70s-bottom">
            <span class="decal-70s-kodak">Kodak</span>
            <span class="decal-70s-instr">${instr}</span>
          </div>
        </div>
      `;
      break;
    case "1980s":
      el.innerHTML = `
        <div class="cam-decal decal-1980s">
          <div class="decal-80s-green">
            <span class="decal-80s-fujilogo">FUJI</span>
            <span class="decal-80s-brand">FUJICOLOR</span>
          </div>
          <div class="decal-80s-red-stripe"></div>
          <div class="decal-80s-gold">
            <div class="decal-80s-title">
              <span>SUPER<br/>HR</span>
              <strong>100</strong>
            </div>
            <div class="decal-80s-foot">
              <strong>${lensTag}</strong>
              <span>${instr}</span>
            </div>
          </div>
        </div>
      `;
      break;
    case "1990s":
      el.innerHTML = `
        <div class="cam-decal decal-1990s">
          <div class="decal-90s-yellow-top">
            <span class="decal-90s-kodak">Kodak</span>
            <span class="decal-90s-sub">${lensTag}</span>
          </div>
          <div class="decal-90s-white-band">
            <svg viewBox="0 0 360 72" class="decal-90s-skyline" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 72 V44 H16 V28 H28 V40 H44 V14 H58 V46 H74 V26 H92 V42 H112 V10 H126 V38 H148 V22 H164 V44 H186 V18 H202 V36 H224 V8 H238 V42 H256 V24 H276 V40 H298 V16 H312 V38 H332 V26 H348 V44 H360 V72 Z" fill="#18223d" opacity="0.22" />
              <path d="M0 72 V54 H22 V42 H40 V52 H68 V34 H84 V50 H108 V38 H134 V56 H172 V32 H190 V52 H214 V40 H246 V54 H284 V36 H308 V50 H336 V40 H360 V72 Z" fill="#d92b2b" opacity="0.88" />
            </svg>
            <div class="decal-90s-wordmark">Stretch <span>35</span></div>
          </div>
          <div class="decal-90s-yellow-bot">
            <strong>${spec}</strong>
            <span>${instr}</span>
          </div>
        </div>
      `;
      break;
    case "1999":
    default:
      el.innerHTML = `
        <div class="cam-decal decal-1999">
          <svg viewBox="0 0 420 260" class="decal-99-rainbow" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <path d="M 380 250 A 210 210 0 0 0 70 10" fill="none" stroke="#facc15" stroke-width="18" opacity="0.92" />
            <path d="M 392 250 A 226 226 0 0 0 60 -8" fill="none" stroke="#f97316" stroke-width="16" opacity="0.9" />
            <path d="M 404 250 A 242 242 0 0 0 50 -24" fill="none" stroke="#ef4444" stroke-width="15" opacity="0.88" />
            <path d="M 416 250 A 258 258 0 0 0 40 -40" fill="none" stroke="#16a34a" stroke-width="16" opacity="0.86" />
          </svg>
          <div class="decal-99-fuji-panel">
            <div class="decal-99-fujilogo">FUJIFILM</div>
            <div class="decal-99-model">SuperEye <span>800</span></div>
            <div class="decal-99-switch-note">
              <span class="decal-99-bolt">${lensTag}</span>
              <span>1m–∞ • FLASH</span>
            </div>
          </div>
          <div class="decal-99-footer">
            <strong>${escapeHtmlAttr(d.cameraModel || "Fujifilm SuperEye 800")} • ${escapeHtmlAttr(d.lensLabel || "32mm f/10")}</strong>
            <span>${instr}</span>
          </div>
        </div>
      `;
      break;
  }
}

function syncVintageSimModeUI(): void {
  const view = document.getElementById("view-vintage-camera");
  const vfFrame = document.getElementById("vintageVfFrame");
  const scrim = document.getElementById("vintageVfScrim");
  const modeLabel = document.getElementById("vintageSimModeLabel");
  const caption = document.getElementById("vintageBasicVfCaption");
  if (!view) return;
  view.setAttribute("data-sim-mode", vintageSimMode);
  document.body.classList.toggle("vintage-basic-active", view.classList.contains("active") && vintageSimMode === "basic");
  if (vintageSimMode !== "basic") vintageVfExpanded = false;
  vfFrame?.classList.toggle("vf-expanded", vintageSimMode === "basic" && vintageVfExpanded);
  scrim?.classList.toggle("open", vintageSimMode === "basic" && vintageVfExpanded);
  if (modeLabel) modeLabel.textContent = "Basic";
  if (caption) {
    caption.textContent = vintageVfExpanded ? "TOCCA × PER RIDURRE" : "TOCCA IL MIRINO";
  }
}

function setVintageSimMode(mode: "basic" | "full"): void {
  vintageSimMode = mode;
  vintageVfExpanded = false;
  localStorage.setItem("analog_photolab_vintage_sim_mode", mode);
  syncVintageSimModeUI();
  updateVintageCameraHUD();
}

function updateVintageCameraHUD(): void {
  if (!currentVintageRoll) return;
  const d = getActiveVintageDecade(currentVintageRoll.decadeId);
  document.getElementById("view-vintage-camera")?.setAttribute("data-era", d.id);

  const modelTitle = document.getElementById("vintageCameraModelTitle");
  if (modelTitle) modelTitle.textContent = d.cameraModel || d.name;
  const filmSub = document.getElementById("vintageCameraFilmSub");
  if (filmSub) filmSub.textContent = d.filmStock || d.subtitle;

  const topBadge = document.getElementById("vintageTopEraBadge");
  if (topBadge) {
    topBadge.textContent = d.tag;
    topBadge.style.backgroundColor = d.color;
    topBadge.style.color = d.textColor;
    topBadge.style.borderColor = "transparent";
  }
  const vfEra = document.getElementById("vintageVfEraLabel");
  if (vfEra) vfEra.textContent = d.vfSpec || d.tag;

  const taken = Math.min(currentVintageRoll.capacity, getEffectiveVintageCount());
  const remaining = Math.max(0, currentVintageRoll.capacity - taken);
  const counter = document.getElementById("vintageCounter");
  if (counter) {
    counter.textContent = `${String(taken).padStart(2, "0")} / ${String(currentVintageRoll.capacity).padStart(2, "0")}`;
  }
  const extCounter = document.getElementById("vintageBasicCounter");
  if (extCounter) {
    extCounter.textContent = `${String(taken).padStart(2, "0")}/${String(currentVintageRoll.capacity).padStart(2, "0")}`;
  }
  const extRem = document.getElementById("vintageBasicRemaining");
  if (extRem) {
    extRem.textContent = `${String(remaining).padStart(2, "0")} RIM`;
  }

  const stamp = getVintageDateStampString(d);
  const datePrev = document.getElementById("vintageDatePreview");
  if (datePrev) {
    datePrev.textContent = stamp;
    datePrev.style.display = stamp ? "block" : "none";
    datePrev.style.color = d.stampColor;
  }

  const randBtn = document.getElementById("vintageRandomBtn");
  if (randBtn) {
    randBtn.classList.toggle("active", vintageRandomEnabled);
    randBtn.textContent = vintageRandomEnabled ? "Difetti: ON" : "Difetti: OFF";
  }
  const dateBtn = document.getElementById("vintageDateBtn");
  if (dateBtn) {
    dateBtn.classList.toggle("active", vintageDateMode !== "off");
    dateBtn.textContent = vintageDateMode === "era" ? `Data: ${d.yearStamp}` : vintageDateMode === "today" ? "Data: Oggi" : "Data: OFF";
  }

  applyVintageLensZoomToVideo(d);
  renderBasicCameraDecal(d);
  renderWheelMechanism(d);
  syncVintageSimModeUI();
  updateVintageFlashButtonUI();
  updateVintageFocusUI();
  updateVintageExposureMeterUI();
  syncVintageWheelUI();

  const strip = document.getElementById("vintageQuickDecadeStrip");
  if (strip) {
    strip.innerHTML = "";
    VINTAGE_DECADES.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vintage-era-btn" + (item.id === d.id ? " active" : "");
      btn.textContent = item.tag;
      btn.addEventListener("click", async () => {
        if (!currentVintageRoll) return;
        if (currentVintageRoll.frames.length > 0 && currentVintageRoll.decadeId !== item.id) {
          currentVintageRoll.mixedEras = true;
        }
        currentVintageRoll.decadeId = item.id;
        selectedVintageDecadeId = item.id;
        localStorage.setItem("analog_photolab_vintage_decade", item.id);
        await saveVintageRollMeta(toMeta(currentVintageRoll));
        updateVintageCameraHUD();
      });
      strip.appendChild(btn);
    });
  }

  const isFull = getEffectiveVintageCount() >= currentVintageRoll.capacity;
  if (vintageSimMode === "basic" && (isFull || vintageDeveloping) && !vintageVfExpanded) {
    vintageVfExpanded = true;
    syncVintageSimModeUI();
  }
  document.getElementById("vintageRewindBtn")?.classList.toggle("pulse-finish", isFull);
  document.getElementById("vintageFinishedOverlay")?.classList.toggle("open", isFull && !vintageDeveloping);
}

async function startVintageCameraStream(): Promise<void> {
  await stopCamera();
  const realSession = getCameraSessionSeq();
  const video = document.getElementById("vintageVideo") as HTMLVideoElement | null;
  const fallback = document.getElementById("vintageFallbackMsg");
  const targetFacing = getFacingMode();

  vintageHyperfocalHwLocked = false;
  vintageNearFocusSim = targetFacing === "user";
  updateVintageFocusUI();

  try {
    const stream = await openBestCameraStream(targetFacing, realSession);
    if (!stream || realSession !== getCameraSessionSeq()) return;
    if (video) {
      video.srcObject = stream;
      video.style.display = "block";
      video.onloadedmetadata = () => syncViewfinderAspectFromVideo("vintageVideo", "vintageVfFrame");
      video.onresize = () => syncViewfinderAspectFromVideo("vintageVideo", "vintageVfFrame");
      await withTimeout(video.play().catch(() => undefined), 1200, undefined);
      syncViewfinderAspectFromVideo("vintageVideo", "vintageVfFrame");
    }
    if (realSession !== getCameraSessionSeq()) return;
    if (fallback) fallback.style.display = "none";

    const track = stream.getVideoTracks()[0] ?? null;
    if (track && targetFacing === "environment") {
      const focusRes = await applyHyperfocal1mConstraint(track);
      if (realSession !== getCameraSessionSeq()) return;
      vintageHyperfocalHwLocked = focusRes.applied;
    }
    updateVintageFlashButtonUI();
    updateVintageFocusUI();
  } catch {
    if (realSession === getCameraSessionSeq()) {
      if (video) video.style.display = "none";
      if (fallback) fallback.style.display = "flex";
      updateVintageFlashButtonUI();
    }
  }
}

export function enterVintageCameraMode(): void {
  vintageDeveloping = false;
  vintageCapturing = false;
  vintagePendingCount = 0;
  setVintageWheelArmedState(false);
  document.getElementById("vintageFinishedOverlay")?.classList.remove("open");
  document.getElementById("vintageDevAnimOverlay")?.classList.remove("open");
  syncThirdsUI();
  updateVintageCameraHUD();
  host.switchView("view-vintage-camera");
  startVintageCameraStream().catch(() => {});
  startVintageMeterLoop();
}

function enqueueVintageLatentFrame(
  sourceCanvas: HTMLCanvasElement,
  hardwareFlashFired: boolean,
  measuredEvOverride: number | null = null
): Promise<void> {
  if (!currentVintageRoll || getEffectiveVintageCount() >= currentVintageRoll.capacity) {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    return Promise.resolve();
  }

  const rollRef = currentVintageRoll;
  const decadeId = rollRef.decadeId;
  const decadeObj = getActiveVintageDecade(decadeId);
  const dateModeAtShot = vintageDateMode;
  const randomAtShot = vintageRandomEnabled;
  const nearFocusAtShot = vintageNearFocusSim ? 0.58 : 0.0;
  const shotExposureEV = typeof measuredEvOverride === "number"
    ? +(decadeObj.evBase + measuredEvOverride).toFixed(2)
    : decadeObj.evBase;
  const shotSeed = Math.random();
  const { mm, dd, todayYY } = getVintageDateParts();
  const stamp = getVintageDateStampString(decadeObj);

  vintagePendingCount++;
  setVintageWheelArmedState(false);
  if (hardwareFlashFired && vintageFlashState === "ready") {
    vintageFlashState = "charging";
    updateVintageFlashButtonUI();
    if (vintageFlashChargeTimer !== undefined) clearTimeout(vintageFlashChargeTimer);
    vintageFlashChargeTimer = setTimeout(() => {
      if (vintageFlashState === "charging") {
        vintageFlashState = "ready";
        updateVintageFlashButtonUI();
      }
    }, 650);
  }
  updateVintageCameraHUD();

  const job = vintageSaveQueue.then(async () => {
    await new Promise((r) => setTimeout(r, 60));
    try {
      const rawBlob = await canvasToBlob(sourceCanvas, "image/jpeg", 0.9);
      sourceCanvas.width = 0;
      sourceCanvas.height = 0;

      const frameNumber = rollRef.frames.length + 1;
      const frameRec: VintageFrameRecord = {
        id: `${rollRef.id}-vf${frameNumber}-${Date.now().toString(36)}`,
        rollId: rollRef.id,
        number: frameNumber,
        decadeId,
        flash: hardwareFlashFired,
        hardwareFlashFired,
        randomAtShot,
        nearFocusSoftness: nearFocusAtShot,
        exposureEV: shotExposureEV,
        shotSeed,
        starred: false,
        savedLocally: false,
        rawBlob,
        thumbBlob: null,
        stamp,
        dateModeAtShot,
        dateMMDD: `${mm} ${dd}`,
        todayYY,
        vintageEdit: null
      };
      rollRef.frames.push(frameRec);
      rollRef.frameIds = rollRef.frames.map((f) => f.id);
      await saveVintageFrame(frameRec);
      await saveVintageRollMeta(toMeta(rollRef));
    } finally {
      vintagePendingCount = Math.max(0, vintagePendingCount - 1);
      if (currentVintageRoll === rollRef) updateVintageCameraHUD();
    }
  });

  vintageSaveQueue = job.catch(() => {});
  return job;
}

function buildInitialVintageEdit(
  decade: VintageDecade,
  applyRandom: boolean,
  showStamp = true,
  forceVisibleRandom = false,
  seedOverride: number | null = null,
  focusSoftness = 0.0,
  evOverride: number | null = null
): VintageEdit {
  const ag = decade.aging;
  const rollVal = (prob: number) =>
    applyRandom && prob > 0 && Math.random() < prob ? +(0.28 + Math.random() * 0.48).toFixed(2) : 0;

  let lightLeak = rollVal(ag.leakProb);
  let chemStain = rollVal(ag.chemProb);
  let agedPaper = rollVal(ag.agedProb);
  let scratches = rollVal(ag.scratchProb);

  if (applyRandom && forceVisibleRandom) {
    const eligible: Array<"lightLeak" | "chemStain" | "agedPaper" | "scratches"> = [];
    if (ag.leakProb > 0) eligible.push("lightLeak");
    if (ag.chemProb > 0) eligible.push("chemStain");
    if (ag.agedProb > 0) eligible.push("agedPaper");
    if (ag.scratchProb > 0) eligible.push("scratches");
    if (eligible.length > 0 && lightLeak === 0 && chemStain === 0 && agedPaper === 0 && scratches === 0) {
      const pick = eligible[Math.floor(Math.random() * eligible.length)];
      const val = +(0.38 + Math.random() * 0.42).toFixed(2);
      if (pick === "lightLeak") lightLeak = val;
      else if (pick === "chemStain") chemStain = val;
      else if (pick === "agedPaper") agedPaper = val;
      else scratches = val;
    }
  }

  const optJitter = applyRandom && forceVisibleRandom ? (Math.random() - 0.5) * 0.1 : 0;

  return {
    enabled: true,
    decadeId: decade.id,
    showStamp,
    rotation: 0,
    seed: typeof seedOverride === "number" ? seedOverride : Math.random(),
    focusSoftness: +Math.max(0, Math.min(1, focusSoftness || 0)).toFixed(2),
    lightLeak,
    chemStain,
    agedPaper,
    scratches,
    bloom: +Math.max(0, Math.min(1, decade.optics.bloom + optJitter)).toFixed(2),
    ca: +Math.max(0, Math.min(1, decade.optics.ca + optJitter)).toFixed(2),
    vignette: +Math.max(0, Math.min(1, decade.optics.vignette + optJitter)).toFixed(2),
    ev: typeof evOverride === "number" ? +evOverride.toFixed(2) : (decade.evBase || 0.0)
  };
}

function ensureFrameVintageEdit(frame: VintageFrameRecord): VintageEdit {
  if (!frame.vintageEdit) {
    const dec = getActiveVintageDecade(frame.decadeId || currentVintageRoll?.decadeId);
    const showStamp = frame.dateModeAtShot ? frame.dateModeAtShot !== "off" : !!frame.stamp;
    frame.vintageEdit = buildInitialVintageEdit(
      dec,
      false,
      showStamp,
      false,
      frame.shotSeed,
      frame.nearFocusSoftness || 0.0,
      typeof frame.exposureEV === "number" ? frame.exposureEV : null
    );
  }
  const edit = frame.vintageEdit;
  const dec = getActiveVintageDecade(edit.decadeId || frame.decadeId);
  if (!VINTAGE_DECADES.some((d) => d.id === edit.decadeId)) edit.decadeId = dec.id;
  if (typeof edit.rotation !== "number") edit.rotation = 0;
  if (typeof edit.focusSoftness !== "number") edit.focusSoftness = frame.nearFocusSoftness || 0;
  return edit;
}

async function renderVintageShotWithEdit(
  srcImg: HTMLImageElement | HTMLCanvasElement,
  frame: VintageFrameRecord,
  maxDimOverride: number | null = null
): Promise<HTMLCanvasElement> {
  const edit = ensureFrameVintageEdit(frame);
  const decade = getActiveVintageDecade(edit.decadeId || frame.decadeId);
  const em = decade.emulsion;
  const lg = decade.labGrade;
  const op = decade.optics;

  if (edit.enabled && edit.showStamp) await ensureVintageStampFontsLoaded();

  const rGain = Math.max(0.25, 1.0 + em.temp * 0.75 + em.tint * 0.35);
  const gGain = Math.max(0.25, 1.0 - em.tint * 0.55);
  const bGain = Math.max(0.25, 1.0 - em.temp * 0.75 + em.tint * 0.35);

  const rendered = render(srcImg, {
    maxDim: maxDimOverride || MAX_TEX,
    rotation: edit.rotation || 0,
    showOriginal: !edit.enabled,

    barrel: edit.enabled ? op.barrel : 0.0,
    ca: edit.enabled ? edit.ca : 0.0,
    softness: edit.enabled ? op.softness : 0.0,
    focusSoftness: edit.enabled ? edit.focusSoftness : 0.0,
    vignette: edit.enabled ? edit.vignette : 0.0,
    // Zero flash sintetico sopra il flash reale (PHYS-05)
    flashFalloff: 0.0,

    exposure: edit.enabled ? edit.ev : 0.0,
    wbGain: [rGain, gGain, bGain],
    toe: em.toe,
    fadeBlack: 0.0,
    shoulder: em.shoulder,
    contrast: em.contrast,
    isBW: em.isBW,
    orthoBW: em.orthoBW,
    matrix: em.matrix,
    saturation: em.saturation,
    vibrance: decade.id === "1999" ? 0.05 : 0.08,
    shadowTint: [1, 1, 1],
    highlightTint: [1, 1, 1],
    shadowLift: lg.shadowLift,
    midGain: lg.midGain,
    highGain: lg.highGain,
    isPolaroid: false,

    halation: edit.enabled ? em.halation : 0.0,
    halThreshold: em.halThreshold,
    bloom: edit.enabled ? edit.bloom : 0.0,
    bloomWarmth: decade.id === "1999" ? 0.12 : 0.45,

    paperEnabled: false,
    negativeMode: 0,
    leakMode: decade.leakMode ?? 1,
    defectSeed: edit.seed,
    lightLeak: edit.enabled ? edit.lightLeak : 0.0,
    chemStain: edit.enabled ? edit.chemStain : 0.0,
    agedPaper: edit.enabled ? edit.agedPaper : 0.0,
    scratches: edit.enabled ? edit.scratches : 0.0,

    grain: edit.enabled ? em.grain : 0.0,
    grainSize: em.grainSize
  });

  const outCanvas = document.createElement("canvas");
  outCanvas.width = rendered.width;
  outCanvas.height = rendered.height;
  const oCtx = outCanvas.getContext("2d")!;
  oCtx.drawImage(rendered, 0, 0);

  if (edit.enabled && edit.showStamp) {
    drawEraDateStamp(oCtx, outCanvas.width, outCanvas.height, resolveFrameStampString(frame, decade), decade);
  }
  return outCanvas;
}

async function executeVintageDevelopSequence(): Promise<void> {
  if (vintageDeveloping || !currentVintageRoll) return;
  vintageDeveloping = true;
  getAudioCtx();
  document.getElementById("vintageFinishedOverlay")?.classList.remove("open");
  const overlay = document.getElementById("vintageDevAnimOverlay");
  const fill = document.getElementById("vintageDevProgressFill");
  const sub = document.getElementById("vintageDevAnimSub");
  const counterEl = document.getElementById("vintageCounter");
  if (fill) fill.style.width = "5%";
  if (sub) sub.textContent = "Riavvolgimento e preparazione sviluppo...";
  overlay?.classList.add("open");

  await waitVintageSaveQueue();
  if (!currentVintageRoll.frames.length) {
    overlay?.classList.remove("open");
    vintageDeveloping = false;
    return;
  }

  const minDurationMs = 1100;
  playFilmRewindSound(1.1);
  vibratePattern([32, 34, 28, 34, 34, 34, 28, 34, 36, 32, 32, 32, 36, 32, 26, 40, 26, 46, 70]);
  const startTime = performance.now();
  const total = currentVintageRoll.frames.length;
  const totStr = String(currentVintageRoll.capacity).padStart(2, "0");

  for (let i = 0; i < total; i++) {
    await waitPaint();
    const frame = currentVintageRoll.frames[i];
    if (!frame.rawBlob) continue;
    const decade = getActiveVintageDecade(frame.decadeId || currentVintageRoll.decadeId);
    const showStamp = frame.dateModeAtShot ? frame.dateModeAtShot !== "off" : !!frame.stamp;
    frame.vintageEdit = buildInitialVintageEdit(
      decade,
      frame.randomAtShot,
      showStamp,
      false,
      frame.shotSeed,
      frame.nearFocusSoftness || 0.0,
      typeof frame.exposureEV === "number" ? frame.exposureEV : null
    );

    // Sviluppo non distruttivo: generiamo SOLO la miniatura leggera (veloce e -60% spazio!)
    const srcImg = await loadImageFromSource(frame.rawBlob);
    const thumbCanvas = await renderVintageShotWithEdit(srcImg, frame, 420);
    frame.thumbBlob = await canvasToBlob(thumbCanvas, "image/jpeg", 0.82);
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    await saveVintageFrame(frame);

    const elapsed = performance.now() - startTime;
    const p = Math.min(0.96, Math.max(((i + 1) / total) * 0.88, elapsed / minDurationMs));
    if (fill) fill.style.width = `${Math.round(p * 100)}%`;
    if (sub) sub.textContent = `Sviluppo posa ${i + 1} di ${total}...`;
    if (counterEl) counterEl.textContent = `${String(Math.max(0, total - i - 1)).padStart(2, "0")} / ${totStr}`;
  }

  const remaining = minDurationMs - (performance.now() - startTime);
  if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));

  if (fill) fill.style.width = "100%";
  if (counterEl) counterEl.textContent = `00 / ${totStr}`;
  currentVintageRoll.status = "developed";
  await saveVintageRollMeta(toMeta(currentVintageRoll));
  refreshVintageArchiveList().catch(() => {});
  host.refreshStorageSummary().catch(() => {});
  host.refreshHomeStatus();

  overlay?.classList.remove("open");
  vintageDeveloping = false;
  vintageMultiMode = false;
  vintageSelectedIndices.clear();
  await openVintageLabRoll();
}

/* --- Galleria & Multi-selezione --- */
function syncVintageMultiCellsInPlace(): void {
  const grid = document.getElementById("vintageLabGrid");
  if (!grid) return;
  grid.querySelectorAll<HTMLElement>(".contact-frame[data-frame-idx]").forEach((cell) => {
    const fIdx = parseInt(cell.dataset.frameIdx || "0", 10);
    const isSel = vintageMultiMode && vintageSelectedIndices.has(fIdx);
    cell.classList.toggle("multi-selected", isSel);
    const starBtn = cell.querySelector<HTMLElement>(".frame-star-btn");
    if (starBtn) starBtn.style.display = vintageMultiMode ? "none" : "flex";
    const chk = cell.querySelector<HTMLElement>(".frame-check-badge");
    if (chk) {
      chk.style.display = vintageMultiMode ? "flex" : "none";
      chk.textContent = isSel ? "✓" : "";
    }
  });

  const stdBar = document.getElementById("vintageToolbar");
  const multiBar = document.getElementById("vintageMultiToolbar");
  if (stdBar) stdBar.style.display = vintageMultiMode ? "none" : "flex";
  if (multiBar) multiBar.style.display = vintageMultiMode ? "flex" : "none";

  const countEl = document.getElementById("vintageMultiCount");
  const saveBtn = document.getElementById("vintageMultiSaveBtn") as HTMLButtonElement | null;
  const delBtn = document.getElementById("vintageMultiDeleteBtn") as HTMLButtonElement | null;
  const allBtn = document.getElementById("vintageMultiSelectAllBtn");
  const cnt = vintageSelectedIndices.size;
  const total = currentVintageRoll ? currentVintageRoll.frames.length : 0;

  if (countEl) countEl.textContent = cnt === 1 ? "1 selezionata" : `${cnt} selezionate`;
  if (saveBtn) saveBtn.disabled = cnt === 0;
  if (delBtn) delBtn.disabled = cnt === 0;
  if (allBtn) allBtn.textContent = total > 0 && cnt === total ? "Nessuna" : "Tutte";
}

function enterVintageMultiMode(initialIdx: number | null = null): void {
  vintageMultiMode = true;
  if (typeof initialIdx === "number") vintageSelectedIndices.add(initialIdx);
  syncVintageMultiCellsInPlace();
  host.ensureBackGuard();
}

export function exitVintageMultiMode(): void {
  vintageMultiMode = false;
  vintageSelectedIndices.clear();
  syncVintageMultiCellsInPlace();
}

function toggleVintageMultiSelection(idx: number): void {
  if (vintageSelectedIndices.has(idx)) vintageSelectedIndices.delete(idx);
  else vintageSelectedIndices.add(idx);
  syncVintageMultiCellsInPlace();
}

function updateVintageSelectionUI(): void {
  if (!currentVintageRoll) return;
  const starCount = currentVintageRoll.frames.filter((f) => f.starred).length;
  const selBtn = document.getElementById("vintageSaveSelectedBtn");
  const allBtn = document.getElementById("vintageSelectAllBtn");
  const trashBtn = document.getElementById("vintageLabTrashBtn") as HTMLButtonElement | null;
  if (selBtn) selBtn.textContent = `Salva Selezionate (${starCount})`;
  if (allBtn) {
    const allStarred = currentVintageRoll.frames.length > 0 && starCount === currentVintageRoll.frames.length;
    setButtonIcon(allBtn, allStarred ? "star" : "starFilled", allStarred ? "Deseleziona" : "Tutte");
  }
  if (trashBtn) trashBtn.disabled = currentVintageRoll.frames.length === 0;
}

async function openVintageLabRoll(): Promise<void> {
  if (!currentVintageRoll) return;
  const dec = getActiveVintageDecade(currentVintageRoll.decadeId);
  const titleEl = document.getElementById("vintageLabTitle");
  const subEl = document.getElementById("vintageLabSubtitle");
  if (titleEl) titleEl.textContent = `${dec.name} (${dec.tag})`;
  if (subEl) subEl.textContent = `${currentVintageRoll.frames.length} foto • Tieni premuto per selezionare`;

  if (currentVintageRoll.frames.length === 0) {
    vintageMultiMode = false;
    vintageSelectedIndices.clear();
  }

  const grid = document.getElementById("vintageLabGrid");
  const empty = document.getElementById("vintageLabEmpty");
  if (!grid || !empty) return;
  grid.innerHTML = "";

  if (currentVintageRoll.frames.length === 0) {
    empty.style.display = "block";
  } else {
    empty.style.display = "none";
    currentVintageRoll.frames.forEach((frame, idx) => {
      const cell = document.createElement("div");
      cell.className = "contact-frame" + (frame.starred ? " starred" : "");
      cell.dataset.frameIdx = String(idx);

      const img = document.createElement("img");
      img.style.objectFit = "contain";
      img.style.backgroundColor = "#f4efe6";
      img.draggable = false;
      const srcObj = frame.thumbBlob || frame.rawBlob;
      if (srcObj instanceof Blob) attachBlobToImage(img, srcObj);

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "frame-star-btn" + (frame.starred ? " active" : "");
      setStarButtonState(starBtn, frame.starred);
      starBtn.setAttribute("aria-label", frame.starred ? "Rimuovi stella" : "Metti stella");
      starBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        frame.starred = !frame.starred;
        await saveVintageFrame(frame);
        cell.classList.toggle("starred", frame.starred);
        starBtn.classList.toggle("active", frame.starred);
        setStarButtonState(starBtn, frame.starred);
        updateVintageSelectionUI();
      });

      const checkBadge = document.createElement("span");
      checkBadge.className = "frame-check-badge";
      checkBadge.style.display = "none";
      cell.append(img, starBtn, checkBadge);

      if (frame.savedLocally) {
        const badge = document.createElement("span");
        badge.className = "frame-saved-badge";
        badge.textContent = "✓ Salvata";
        cell.appendChild(badge);
      }

      // Riga metadata flex sotto la foto: ZERO sovrapposizione con il datario! (UX-02)
      const metaRow = document.createElement("div");
      metaRow.className = "frame-meta-row";
      const numSpan = document.createElement("span");
      numSpan.className = "frame-num";
      numSpan.innerHTML = `${String(frame.number).padStart(2, "0")}${frame.flash ? ` ${iconSvg("flash", "al-icon-xs")}` : ""}`;
      const edit = ensureFrameVintageEdit(frame);
      const editDec = getActiveVintageDecade(edit.decadeId || frame.decadeId);
      const tagEl = document.createElement("em");
      tagEl.className = "defect-dot";
      tagEl.textContent = edit.enabled ? (edit.showStamp ? resolveFrameStampString(frame, editDec) : editDec.tag) : "ORIG";
      metaRow.append(numSpan, tagEl);
      cell.appendChild(metaRow);

      let lpTimer: ReturnType<typeof setTimeout> | undefined;
      let lpTriggered = false;
      let startX = 0;
      let startY = 0;
      cell.addEventListener("pointerdown", (e) => {
        if ((e.target as HTMLElement).closest(".frame-star-btn")) return;
        lpTriggered = false;
        startX = e.clientX;
        startY = e.clientY;
        if (lpTimer !== undefined) clearTimeout(lpTimer);
        lpTimer = setTimeout(() => {
          lpTriggered = true;
          vibrateLight(14);
          if (!vintageMultiMode) enterVintageMultiMode(idx);
          else toggleVintageMultiSelection(idx);
        }, 420);
      });
      cell.addEventListener("pointermove", (e) => {
        if (lpTimer !== undefined && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          clearTimeout(lpTimer);
          lpTimer = undefined;
        }
      });
      const clearLp = () => {
        if (lpTimer !== undefined) clearTimeout(lpTimer);
        lpTimer = undefined;
      };
      cell.addEventListener("pointerup", clearLp);
      cell.addEventListener("pointercancel", clearLp);
      cell.addEventListener("contextmenu", (e) => e.preventDefault());
      cell.addEventListener("click", () => {
        if (lpTriggered) { lpTriggered = false; return; }
        if (vintageMultiMode) toggleVintageMultiSelection(idx);
        else openVintageShotDetail(idx).catch(() => {});
      });
      grid.appendChild(cell);
    });
  }

  syncVintageMultiCellsInPlace();
  updateVintageSelectionUI();
  host.switchView("view-vintage-lab");
}

function layoutVintageDetailCanvas(detailCanvas: HTMLCanvasElement | null): void {
  const stage = document.getElementById("vintageDetailStage");
  if (!stage || !detailCanvas || !detailCanvas.width || !detailCanvas.height) return;
  const availW = Math.max(80, stage.clientWidth - 24);
  const availH = Math.max(80, stage.clientHeight - 24);
  const aspect = detailCanvas.width / detailCanvas.height;
  let dispW = availW;
  let dispH = dispW / aspect;
  if (dispH > availH) {
    dispH = availH;
    dispW = dispH * aspect;
  }
  detailCanvas.style.width = `${Math.round(dispW)}px`;
  detailCanvas.style.height = `${Math.round(dispH)}px`;
}

function syncVintageEditorUI(frame: VintageFrameRecord): void {
  const edit = ensureFrameVintageEdit(frame);
  const dec = getActiveVintageDecade(edit.decadeId || frame.decadeId);
  const rot = ((edit.rotation || 0) % 360 + 360) % 360;
  const total = currentVintageRoll ? currentVintageRoll.frames.length : 1;

  const titleEl = document.getElementById("vintageDetailTitle");
  const metaEl = document.getElementById("vintageDetailMeta");
  if (titleEl) titleEl.textContent = `${dec.name} • #${String(frame.number).padStart(2, "0")} (${activeVintageDetailIdx + 1}/${total})`;
  if (metaEl) metaEl.textContent = `${edit.enabled ? dec.tag : "ORIG. PULITA"}${rot ? ` • ${rot}°` : ""}${frame.savedLocally ? " • ✓ Salvata" : ""}`;

  const prevBtn = document.getElementById("vintagePrevBtn") as HTMLButtonElement | null;
  const nextBtn = document.getElementById("vintageNextBtn") as HTMLButtonElement | null;
  if (prevBtn) prevBtn.disabled = activeVintageDetailIdx <= 0;
  if (nextBtn) nextBtn.disabled = !currentVintageRoll || activeVintageDetailIdx >= currentVintageRoll.frames.length - 1;

  const starBtn = document.getElementById("vintageDetailStarBtn");
  if (starBtn) {
    setStarButtonState(starBtn, frame.starred);
    starBtn.style.backgroundColor = frame.starred ? "#f4b400" : "";
    starBtn.style.color = frame.starred ? "#14120e" : "";
  }

  const effBtn = document.getElementById("vEditEffectsToggle");
  if (effBtn) {
    setButtonIcon(effBtn, "film", edit.enabled ? "Pellicola: ON" : "Pellicola: OFF");
    effBtn.classList.toggle("active", edit.enabled);
  }
  const dateBtn = document.getElementById("vEditDateToggle");
  if (dateBtn) {
    dateBtn.textContent = edit.showStamp ? "📅 Data: ON" : "📅 Data: OFF";
    dateBtn.classList.toggle("active", edit.showStamp);
  }

  const strip = document.getElementById("vEditDecadeStrip");
  if (strip) {
    strip.innerHTML = "";
    VINTAGE_DECADES.forEach((item) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "vintage-era-btn" + (item.id === dec.id ? " active" : "");
      b.textContent = item.tag;
      b.addEventListener("click", () => {
        edit.decadeId = item.id;
        edit.enabled = true;
        edit.bloom = item.optics.bloom;
        edit.ca = item.optics.ca;
        edit.vignette = item.optics.vignette;
        edit.ev = item.evBase;
        vintageDetailDirty = true;
        syncVintageEditorUI(frame);
        scheduleVintagePreviewRender(false);
        scheduleSaveVintageEditedFrame(frame);
      });
      strip.appendChild(b);
    });
  }

  const setS = (id: string, vid: string, val: number, fmt: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    const vEl = document.getElementById(vid);
    if (el) el.value = String(val);
    if (vEl) vEl.textContent = fmt(val);
  };
  setS("vEditFocusSlider", "vEditFocusVal", edit.focusSoftness || 0, (v) => `${Math.round(v * 100)}%`);
  setS("vEditLeakSlider", "vEditLeakVal", edit.lightLeak, (v) => `${Math.round(v * 100)}%`);
  setS("vEditBloomSlider", "vEditBloomVal", edit.bloom, (v) => `${Math.round(v * 100)}%`);
  setS("vEditCaSlider", "vEditCaVal", edit.ca, (v) => `${Math.round(v * 100)}%`);
  setS("vEditVigSlider", "vEditVigVal", edit.vignette, (v) => `${Math.round(v * 100)}%`);
  setS("vEditChemSlider", "vEditChemVal", edit.chemStain, (v) => `${Math.round(v * 100)}%`);
  setS("vEditAgedSlider", "vEditAgedVal", edit.agedPaper, (v) => `${Math.round(v * 100)}%`);
  setS("vEditScratchSlider", "vEditScratchVal", edit.scratches, (v) => `${Math.round(v * 100)}%`);
  setS("vEditEvSlider", "vEditEvVal", edit.ev, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`);
}

async function runCoalescedVintagePreviewRender(): Promise<void> {
  if ((!activeVintagePreviewImg && !activeVintageRawImg) || !currentVintageRoll) return;
  if (vintagePreviewPromise) {
    queuedVintagePreview = true;
    return vintagePreviewPromise;
  }
  vintagePreviewPromise = (async () => {
    try {
      do {
        queuedVintagePreview = false;
        const frame = currentVintageRoll?.frames[activeVintageDetailIdx];
        const srcImg = activeVintagePreviewImg || activeVintageRawImg;
        if (!frame || !srcImg) break;
        const detailCanvas = document.getElementById("vintageDetailCanvas") as HTMLCanvasElement | null;
        if (!detailCanvas) break;

        if (vintageDetailShowOriginal) {
          const edit = ensureFrameVintageEdit(frame);
          const rot = ((edit.rotation || 0) % 360 + 360) % 360;
          const isQ = rot === 90 || rot === 270;
          const w = srcImg instanceof HTMLImageElement ? srcImg.naturalWidth : srcImg.width;
          const h = srcImg instanceof HTMLImageElement ? srcImg.naturalHeight : srcImg.height;
          const scale = Math.min(1, 1200 / Math.max(w, h));
          const dw = Math.round((isQ ? h : w) * scale);
          const dh = Math.round((isQ ? w : h) * scale);
          detailCanvas.width = dw;
          detailCanvas.height = dh;
          const dCtx = detailCanvas.getContext("2d")!;
          dCtx.save();
          dCtx.translate(dw / 2, dh / 2);
          dCtx.rotate((rot * Math.PI) / 180);
          dCtx.drawImage(srcImg, -(isQ ? dh : dw) / 2, -(isQ ? dw : dh) / 2, isQ ? dh : dw, isQ ? dw : dh);
          dCtx.restore();
          layoutVintageDetailCanvas(detailCanvas);
        } else {
          const targetDim = vintageInteractivePreview ? 840 : 1200;
          const rendered = await renderVintageShotWithEdit(srcImg, frame, targetDim);
          if (!currentVintageRoll) { rendered.width = 0; rendered.height = 0; break; }
          detailCanvas.width = rendered.width;
          detailCanvas.height = rendered.height;
          detailCanvas.getContext("2d")!.drawImage(rendered, 0, 0);
          rendered.width = 0;
          rendered.height = 0;
          layoutVintageDetailCanvas(detailCanvas);
        }
      } while (queuedVintagePreview);
    } finally {
      vintagePreviewPromise = null;
    }
  })();
  return vintagePreviewPromise;
}

function scheduleVintagePreviewRender(isInteractive = false): void {
  vintageInteractivePreview = isInteractive;
  if (vintagePreviewRafPending) return;
  vintagePreviewRafPending = true;
  requestAnimationFrame(() => {
    vintagePreviewRafPending = false;
    runCoalescedVintagePreviewRender().catch(() => {});
  });
}

async function commitVintageFrameThumb(
  frame: VintageFrameRecord,
  explicitRawImg: HTMLImageElement | null = null
): Promise<void> {
  const rawImg = explicitRawImg || activeVintageRawImg;
  if (!rawImg || !currentVintageRoll) return;
  const tCanvas = await renderVintageShotWithEdit(rawImg, frame, 420);
  frame.thumbBlob = await canvasToBlob(tCanvas, "image/jpeg", 0.82);
  tCanvas.width = 0;
  tCanvas.height = 0;
  await saveVintageFrame(frame);

  // Fix race condition (BUG-14): azzera dirty solo se siamo ancora su questa stessa foto!
  if (currentVintageRoll?.frames[activeVintageDetailIdx]?.id === frame.id) {
    vintageDetailDirty = false;
  }
}

function scheduleSaveVintageEditedFrame(frame: VintageFrameRecord): void {
  vintageDetailDirty = true;
  if (vintageEditSaveTimer !== undefined) clearTimeout(vintageEditSaveTimer);
  vintageEditSaveTimer = setTimeout(() => {
    commitVintageFrameThumb(frame).catch(() => {});
  }, 420);
}

async function openVintageShotDetail(idx: number): Promise<void> {
  if (!currentVintageRoll?.frames[idx]) return;
  activeVintageDetailIdx = idx;
  vintageDetailDirty = false;
  const frame = currentVintageRoll.frames[idx];
  ensureFrameVintageEdit(frame);
  if (!frame.rawBlob) return;

  activeVintageRawImg = await loadImageFromSource(frame.rawBlob);
  activeVintagePreviewImg = buildVintageFastPreviewSource(activeVintageRawImg, 1200);
  vintageDetailShowOriginal = false;
  vintageInteractivePreview = false;

  syncVintageEditorUI(frame);
  document.getElementById("vintageDetailModal")?.classList.add("open");
  host.ensureBackGuard();
  await runCoalescedVintagePreviewRender();
}

async function navigateVintageDetail(delta: number): Promise<void> {
  if (!currentVintageRoll) return;
  const nextIdx = activeVintageDetailIdx + delta;
  if (nextIdx < 0 || nextIdx >= currentVintageRoll.frames.length) return;
  if (vintageEditSaveTimer !== undefined) clearTimeout(vintageEditSaveTimer);
  if (vintageDetailDirty && activeVintageRawImg) {
    const curFrame = currentVintageRoll.frames[activeVintageDetailIdx];
    if (curFrame) await commitVintageFrameThumb(curFrame, activeVintageRawImg);
  }
  await openVintageShotDetail(nextIdx);
}

export async function closeVintageDetailModal(): Promise<void> {
  if (vintageEditSaveTimer !== undefined) clearTimeout(vintageEditSaveTimer);
  queuedVintagePreview = false;

  const frameToCommit = currentVintageRoll?.frames[activeVintageDetailIdx] ?? null;
  const rawToCommit = activeVintageRawImg;
  const shouldCommit = vintageDetailDirty && !!frameToCommit && !!rawToCommit;

  activeVintageRawImg = null;
  activeVintagePreviewImg = null;
  vintageDetailDirty = false;
  document.getElementById("vintageDetailModal")?.classList.remove("open");

  if (shouldCommit && frameToCommit) {
    await commitVintageFrameThumb(frameToCommit, rawToCommit);
  }
  await openVintageLabRoll();
}

async function exportVintageFrames(framesToExport: VintageFrameRecord[], labelSlug: string): Promise<void> {
  if (!currentVintageRoll || !framesToExport.length) {
    showToast("Metti prima la stellina ★ su almeno una foto.", { tone: "warn" });
    return;
  }
  showBusy("Esportazione Usa & Getta HD", "Rendering piena risoluzione...", 5);
  try {
    const items: Array<{ name: string; blob: Blob }> = [];
    for (let i = 0; i < framesToExport.length; i++) {
      const fr = framesToExport[i];
      if (!fr.rawBlob) continue;
      updateBusy(`Rendering ${i + 1}/${framesToExport.length}...`, Math.round(((i + 1) / framesToExport.length) * 65));
      await waitPaint();
      const img = await loadImageFromSource(fr.rawBlob);
      const c = await renderVintageShotWithEdit(img, fr, null);
      const blob = await canvasToBlob(c, "image/jpeg", 0.95);
      c.width = 0;
      c.height = 0;
      if (blob) {
        items.push({ name: `usa-getta-${currentVintageRoll.decadeId}-f${String(fr.number).padStart(2, "0")}.jpg`, blob });
        fr.savedLocally = true;
        await saveVintageFrame(fr);
      }
    }
    await downloadImagesBatch(items, `analog-photolab-${labelSlug}.zip`, (cur, tot) => {
      updateBusy(`Creazione ZIP ${cur}/${tot}...`, 65 + Math.round((cur / tot) * 35));
    });
    await refreshVintageArchiveList();
    await host.refreshStorageSummary();
    await openVintageLabRoll();
    showToast(`${items.length} foto Usa & Getta esportate!`, { tone: "ok" });
  } finally {
    hideBusy();
  }
}

export function initDisposableModule(callbacks: DisposableHost): void {
  host = callbacks;
  renderVintageHomeGrid();

  const vOn = (id: string, ev: string, fn: EventListener) => {
    document.getElementById(id)?.addEventListener(ev, fn);
  };

  const rotateActiveVintageShot = (deltaDeg: number) => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    const edit = ensureFrameVintageEdit(fr);
    edit.rotation = (((edit.rotation || 0) + deltaDeg) % 360 + 360) % 360;
    syncVintageEditorUI(fr);
    scheduleVintagePreviewRender(false);
    scheduleSaveVintageEditedFrame(fr);
  };

  vOn("backHomeFromDisposableBtn", "click", () => {
    host.refreshHomeStatus();
    host.switchView("view-home");
  });

  document.querySelectorAll<HTMLElement>("#vintageExpCountRow .exp-pill").forEach((pill) => {
    makeAccessibleButton(pill, () => {
      document.querySelectorAll("#vintageExpCountRow .exp-pill").forEach((p) => p.classList.remove("selected"));
      pill.classList.add("selected");
      selectedVintageExposures = parseInt(pill.dataset.count || "12", 10);
    });
  });

  vOn("startVintageCamBtn", "click", async () => {
    getAudioCtx();
    currentVintageRoll = {
      id: `vroll-${Date.now()}`,
      createdAt: Date.now(),
      decadeId: selectedVintageDecadeId,
      capacity: selectedVintageExposures,
      status: "shooting",
      frameIds: [],
      frames: []
    };
    await saveVintageRollMeta(toMeta(currentVintageRoll));
    host.refreshHomeStatus();
    enterVintageCameraMode();
  });

  vOn("vintageExitBtn", "click", async () => {
    if (vintageDeveloping) return;
    stopVintageMeterLoop();
    await stopCamera();
    vintageCapturing = false;
    await waitVintageSaveQueue();
    refreshVintageArchiveList().catch(() => {});
    host.refreshStorageSummary().catch(() => {});
    host.refreshHomeStatus();
    host.switchView("view-home");
  });

  vOn("vintageRewindBtn", "click", async () => {
    if (vintageDeveloping || vintageCapturing || !currentVintageRoll) return;
    const count = getEffectiveVintageCount();
    if (count === 0) {
      const ok = await showConfirm("Rullino vuoto", "Nessuna foto scattata. Estrarre ed eliminare il rullino Usa & Getta vuoto?", {
        confirmText: "Estrai",
        danger: true
      });
      if (ok) {
        stopVintageMeterLoop();
        await waitVintageSaveQueue();
        await deleteVintageRollFull(currentVintageRoll.id);
        currentVintageRoll = null;
        await stopCamera();
        refreshVintageArchiveList().catch(() => {});
        host.refreshHomeStatus();
        host.switchView("view-disposable-load");
      }
      return;
    }
    if (count >= currentVintageRoll.capacity) {
      await executeVintageDevelopSequence();
      return;
    }
    const ok = await showConfirm("Sviluppa rullino", `Riavvolgere e sviluppare ora il rullino con ${count} foto?`, {
      confirmText: "Sviluppa"
    });
    if (ok) await executeVintageDevelopSequence();
  });

  vOn("vintageFinishRewindBtn", "click", () => { executeVintageDevelopSequence().catch(() => {}); });
  vOn("vintageSimModeBtn", "click", () => {
    setVintageSimMode(vintageSimMode === "basic" ? "full" : "basic");
  });
  vOn("vintageBasicModeBtn", "click", () => setVintageSimMode("full"));
  vOn("vintageBasicHomeBtn", "click", () => {
    document.getElementById("vintageExitBtn")?.click();
  });
  vOn("vintageVfCollapseBtn", "click", (e) => {
    e.stopPropagation();
    vintageVfExpanded = false;
    syncVintageSimModeUI();
  });
  vOn("vintageVfScrim", "click", (e) => {
    e.stopPropagation();
    vintageVfExpanded = false;
    syncVintageSimModeUI();
  });
  const vfFrameEl = document.getElementById("vintageVfFrame");
  if (vfFrameEl) {
    vfFrameEl.addEventListener("click", (e) => {
      if (vintageSimMode !== "basic") return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest("button, .vf-modal-overlay")) return;
      vintageVfExpanded = !vintageVfExpanded;
      syncVintageSimModeUI();
    });
    vfFrameEl.addEventListener("keydown", (e) => {
      if (vintageSimMode !== "basic") return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        vintageVfExpanded = !vintageVfExpanded;
        syncVintageSimModeUI();
      } else if (e.key === "Escape" && vintageVfExpanded) {
        vintageVfExpanded = false;
        syncVintageSimModeUI();
      }
    });
  }
  vOn("vintageThirdsToggleBtn", "click", (e) => {
    e.stopPropagation();
    toggleThirdsVisible();
  });
  vOn("vintageFocusBadge", "click", (e) => {
    e.stopPropagation();
    vintageNearFocusSim = !vintageNearFocusSim;
    updateVintageFocusUI();
  });
  vOn("vintageRandomBtn", "click", () => {
    vintageRandomEnabled = !vintageRandomEnabled;
    updateVintageCameraHUD();
  });
  vOn("vintageDateBtn", "click", () => {
    vintageDateMode = vintageDateMode === "era" ? "today" : vintageDateMode === "today" ? "off" : "era";
    updateVintageCameraHUD();
  });
  vOn("vintageFlashChargeBtn", "click", () => {
    getAudioCtx();
    triggerVintageFlashCharge();
  });
  vOn("vintageSwitchCamBtn", "click", () => {
    if (vintageCapturing || isRestartingCamera()) return;
    toggleFacingMode();
    startVintageCameraStream().catch(() => {});
  });

  const wheelHousing = document.getElementById("vintageWheelControl");
  const wheelDrag = { active: false, lastX: 0, lastY: 0 };

  const advanceWheelByDelta = (delta: number) => {
    if (vintageDeveloping || vintageWheelArmed) return;
    if (currentVintageRoll && getEffectiveVintageCount() >= currentVintageRoll.capacity) return;

    const eraId = currentVintageRoll?.decadeId ?? selectedVintageDecadeId;
    vintageWheelProgress = Math.min(100, vintageWheelProgress + delta);
    vintageWheelVisualOffset = (vintageWheelVisualOffset + delta * 0.55) % 24;
    vintageWheelAngleDeg = (vintageWheelAngleDeg + delta * 1.9) % 360;
    updateWheelMechanismVisual(eraId);

    const currentNotch = Math.floor(vintageWheelProgress / 16);
    if (currentNotch > vintageWheelLastNotch) {
      vintageWheelLastNotch = currentNotch;
      playPlasticWheelClick(currentNotch, vintageWheelProgress, eraId);
      const notchMs = eraId === "1950s" ? 14 : eraId === "1940s" ? 11 : eraId === "1970s" ? 7 : 9;
      vibrateLight(notchMs);
    }
    if (vintageWheelProgress >= 100) {
      playPlasticWheelLock(eraId);
      vibratePattern([18, 22, 12]);
      setVintageWheelArmedState(true);
    } else {
      syncVintageWheelUI();
    }
  };

  if (wheelHousing) {
    wheelHousing.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      getAudioCtx();
      wheelDrag.active = true;
      wheelDrag.lastX = e.clientX;
      wheelDrag.lastY = e.clientY;
      try { wheelHousing.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    wheelHousing.addEventListener("pointermove", (e) => {
      if (!wheelDrag.active) return;
      const dist = Math.hypot(e.clientX - wheelDrag.lastX, e.clientY - wheelDrag.lastY);
      wheelDrag.lastX = e.clientX;
      wheelDrag.lastY = e.clientY;
      if (dist > 1) advanceWheelByDelta(dist * 1.15);
    });
    const stopWheel = () => { wheelDrag.active = false; };
    wheelHousing.addEventListener("pointerup", stopWheel);
    wheelHousing.addEventListener("pointercancel", stopWheel);
  }

  vOn("vintageShutterBtn", "click", async () => {
    if (vintageCapturing || vintageDeveloping) return;
    if (!currentVintageRoll || getEffectiveVintageCount() >= currentVintageRoll.capacity) {
      playLockedShutterTick();
      shakeElement(document.getElementById("vintageShutterBtn"));
      return;
    }
    if (!vintageWheelArmed) {
      playLockedShutterTick();
      shakeElement(document.getElementById("vintageShutterBtn"));
      shakeElement(document.getElementById("vintageWheelControl"));
      return;
    }
    if (isRestartingCamera()) await withTimeout(getCameraRestartPromise(), 1500, undefined);
    const video = document.getElementById("vintageVideo") as HTMLVideoElement | null;
    if (!getMediaStream() || !video || video.readyState < 2 || video.videoWidth === 0) {
      showToast("Fotocamera non pronta: usa '📷 Carica' per esporre una foto.", { tone: "warn" });
      return;
    }

    const activeDec = getActiveVintageDecade(currentVintageRoll.decadeId);
    const useFlash = vintageFlashState === "ready" && getActiveFlashCapability().available;
    const targetRatio = video.videoWidth > video.videoHeight ? 4 / 3 : 3 / 4;
    const shotEvOffset = vintageComputedOffsetEV;
    vintageCapturing = true;
    const curtain = document.getElementById("vintageCurtain");

    try {
      const { canvas: capCanvas, hardwareFlashFired } = await captureFrameWithSyncedFlash(video, targetRatio, {
        useFlash,
        maxLongSide: 2400,
        fovZoom: activeDec.fovZoom ?? 1.0,
        curtainEl: curtain,
        curtainMinMs: 110,
        restartStreamFn: startVintageCameraStream,
        onShutterFire: () => playVintageShutterSound(activeDec.id, useFlash)
      });
      if (!capCanvas) return;
      setVintageWheelArmedState(false);
      await enqueueVintageLatentFrame(capCanvas, hardwareFlashFired, shotEvOffset);
    } finally {
      vintageCapturing = false;
    }
  });

  vOn("vintageGalleryInput", "change", async (e) => {
    const input = e.target as HTMLInputElement;
    if (vintageDeveloping || !currentVintageRoll) { input.value = ""; return; }
    const files = Array.from(input.files || []);
    input.value = "";
    for (const file of files) {
      if (getEffectiveVintageCount() >= currentVintageRoll.capacity) {
        showToast(`Rullino pieno (${currentVintageRoll.capacity} pose)! Premi Sviluppa.`, { tone: "warn" });
        break;
      }
      try {
        const img = await loadImageFromSource(file);
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext("2d")!.drawImage(img, 0, 0);
        const activeDec = getActiveVintageDecade(currentVintageRoll.decadeId);
        playVintageShutterSound(activeDec.id, false);
        // Foto caricata da galleria: mantiene inquadratura originale ed esposizione base calibrata
        await enqueueVintageLatentFrame(c, false, null);
      } catch {
        showToast("Impossibile leggere una delle immagini.", { tone: "error" });
      }
    }
  });

  vOn("vintageLabBackBtn", "click", async () => {
    exitVintageMultiMode();
    currentVintageRoll = null;
    await refreshVintageArchiveList();
    await host.refreshStorageSummary();
    host.refreshHomeStatus();
    host.switchView("view-disposable-load");
  });
  vOn("vintageLabHomeBtn", "click", () => {
    exitVintageMultiMode();
    currentVintageRoll = null;
    refreshVintageArchiveList().catch(() => {});
    host.refreshStorageSummary().catch(() => {});
    host.refreshHomeStatus();
    host.switchView("view-home");
  });

  vOn("vintageLabTrashBtn", "click", () => { if (currentVintageRoll?.frames.length) enterVintageMultiMode(); });
  vOn("vintageMultiCancelBtn", "click", exitVintageMultiMode);
  vOn("vintageMultiSelectAllBtn", "click", () => {
    if (!currentVintageRoll) return;
    if (vintageSelectedIndices.size === currentVintageRoll.frames.length) vintageSelectedIndices.clear();
    else currentVintageRoll.frames.forEach((_, idx) => vintageSelectedIndices.add(idx));
    syncVintageMultiCellsInPlace();
  });
  vOn("vintageMultiSaveBtn", "click", async () => {
    if (!currentVintageRoll || !vintageSelectedIndices.size) return;
    const chosen = currentVintageRoll.frames.filter((_, idx) => vintageSelectedIndices.has(idx));
    exitVintageMultiMode();
    await exportVintageFrames(chosen, `${currentVintageRoll.decadeId}-selezionate`);
  });
  vOn("vintageMultiDeleteBtn", "click", async () => {
    if (!currentVintageRoll || !vintageSelectedIndices.size) return;
    const ok = await showConfirm("Elimina foto", `Eliminare definitivamente ${vintageSelectedIndices.size} foto da questo rullino?`, {
      confirmText: "Elimina",
      danger: true
    });
    if (!ok) return;
    const toDelete = currentVintageRoll.frames.filter((_, idx) => vintageSelectedIndices.has(idx));
    for (const f of toDelete) await deleteVintageFrame(f.id);
    currentVintageRoll.frames = currentVintageRoll.frames.filter((_, idx) => !vintageSelectedIndices.has(idx));
    currentVintageRoll.frameIds = currentVintageRoll.frames.map((f) => f.id);
    await saveVintageRollMeta(toMeta(currentVintageRoll));
    exitVintageMultiMode();
    await refreshVintageArchiveList();
    await host.refreshStorageSummary();
    host.refreshHomeStatus();
    await openVintageLabRoll();
  });

  vOn("vintageSelectAllBtn", "click", async () => {
    if (!currentVintageRoll) return;
    const allStarred = currentVintageRoll.frames.every((f) => f.starred);
    for (const f of currentVintageRoll.frames) {
      f.starred = !allStarred;
      await saveVintageFrame(f);
    }
    await openVintageLabRoll();
  });
  vOn("vintageSaveSelectedBtn", "click", async () => {
    if (!currentVintageRoll) return;
    await exportVintageFrames(currentVintageRoll.frames.filter((f) => f.starred), `${currentVintageRoll.decadeId}-scelte`);
  });
  vOn("vintageSaveAllBtn", "click", async () => {
    if (!currentVintageRoll) return;
    await exportVintageFrames(currentVintageRoll.frames, `${currentVintageRoll.decadeId}-tutte`);
  });

  vOn("vintageDetailCloseBtn", "click", () => { closeVintageDetailModal().catch(() => {}); });
  vOn("vintagePrevBtn", "click", () => { navigateVintageDetail(-1).catch(() => {}); });
  vOn("vintageNextBtn", "click", () => { navigateVintageDetail(1).catch(() => {}); });
  vOn("vEditRotateCWBtn", "click", () => rotateActiveVintageShot(90));
  vOn("vEditRotateCCWBtn", "click", () => rotateActiveVintageShot(-90));

  vOn("vintageDetailStarBtn", "click", async () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    fr.starred = !fr.starred;
    await saveVintageFrame(fr);
    syncVintageEditorUI(fr);
  });

  vOn("vintageDeleteShotBtn", "click", async () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!currentVintageRoll || !fr) return;
    const ok = await showConfirm("Elimina foto", "Eliminare questa foto dal rullino Usa & Getta?", {
      confirmText: "Elimina",
      danger: true
    });
    if (!ok) return;
    if (vintageEditSaveTimer !== undefined) clearTimeout(vintageEditSaveTimer);
    await deleteVintageFrame(fr.id);
    currentVintageRoll.frames.splice(activeVintageDetailIdx, 1);
    currentVintageRoll.frameIds = currentVintageRoll.frames.map((f) => f.id);
    await saveVintageRollMeta(toMeta(currentVintageRoll));
    await refreshVintageArchiveList();
    await host.refreshStorageSummary();
    host.refreshHomeStatus();

    if (currentVintageRoll.frames.length > 0) {
      await openVintageShotDetail(Math.min(activeVintageDetailIdx, currentVintageRoll.frames.length - 1));
    } else {
      activeVintageRawImg = null;
      activeVintagePreviewImg = null;
      vintageDetailDirty = false;
      document.getElementById("vintageDetailModal")?.classList.remove("open");
      await openVintageLabRoll();
    }
  });

  vOn("vintageDetailSaveBtn", "click", async () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!currentVintageRoll || !fr) return;
    if (activeVintageRawImg) await commitVintageFrameThumb(fr);
    await exportVintageFrames([fr], currentVintageRoll.decadeId);
    syncVintageEditorUI(fr);
  });

  vOn("vEditEffectsToggle", "click", () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    const edit = ensureFrameVintageEdit(fr);
    edit.enabled = !edit.enabled;
    syncVintageEditorUI(fr);
    scheduleVintagePreviewRender(false);
    scheduleSaveVintageEditedFrame(fr);
  });
  vOn("vEditDateToggle", "click", () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    const edit = ensureFrameVintageEdit(fr);
    edit.showStamp = !edit.showStamp;
    syncVintageEditorUI(fr);
    scheduleVintagePreviewRender(false);
    scheduleSaveVintageEditedFrame(fr);
  });
  vOn("vEditRerollBtn", "click", () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    const prev = ensureFrameVintageEdit(fr);
    const dec = getActiveVintageDecade(prev.decadeId);
    fr.vintageEdit = buildInitialVintageEdit(dec, true, prev.showStamp, true, Math.random(), prev.focusSoftness);
    fr.vintageEdit.rotation = prev.rotation;
    syncVintageEditorUI(fr);
    scheduleVintagePreviewRender(false);
    scheduleSaveVintageEditedFrame(fr);
  });
  vOn("vEditResetBtn", "click", () => {
    const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
    if (!fr) return;
    const prev = ensureFrameVintageEdit(fr);
    const dec = getActiveVintageDecade(prev.decadeId);
    fr.vintageEdit = buildInitialVintageEdit(dec, false, prev.showStamp, false, prev.seed, 0);
    fr.vintageEdit.rotation = prev.rotation;
    syncVintageEditorUI(fr);
    scheduleVintagePreviewRender(false);
    scheduleSaveVintageEditedFrame(fr);
  });

  const sliderMap: Array<[string, "focusSoftness" | "lightLeak" | "bloom" | "ca" | "vignette" | "chemStain" | "agedPaper" | "scratches" | "ev"]> = [
    ["vEditFocusSlider", "focusSoftness"],
    ["vEditLeakSlider", "lightLeak"],
    ["vEditBloomSlider", "bloom"],
    ["vEditCaSlider", "ca"],
    ["vEditVigSlider", "vignette"],
    ["vEditChemSlider", "chemStain"],
    ["vEditAgedSlider", "agedPaper"],
    ["vEditScratchSlider", "scratches"],
    ["vEditEvSlider", "ev"]
  ];
  sliderMap.forEach(([id, prop]) => {
    vOn(id, "input", (e) => {
      const fr = currentVintageRoll?.frames[activeVintageDetailIdx];
      if (!fr) return;
      const edit = ensureFrameVintageEdit(fr);
      edit[prop] = parseFloat((e.target as HTMLInputElement).value);
      edit.enabled = true;
      syncVintageEditorUI(fr);
      scheduleVintagePreviewRender(true);
      scheduleSaveVintageEditedFrame(fr);
    });
    vOn(id, "change", () => scheduleVintagePreviewRender(false));
  });

  const vStage = document.getElementById("vintageDetailStage");
  const vStageState = { active: false, moved: false, startX: 0, startY: 0, holdTimer: undefined as ReturnType<typeof setTimeout> | undefined };
  if (vStage) {
    vStage.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      vStageState.active = true;
      vStageState.moved = false;
      vStageState.startX = e.clientX;
      vStageState.startY = e.clientY;
      if (vStageState.holdTimer !== undefined) clearTimeout(vStageState.holdTimer);
      vStageState.holdTimer = setTimeout(() => {
        if (vStageState.active && !vStageState.moved && currentVintageRoll) {
          vintageDetailShowOriginal = true;
          scheduleVintagePreviewRender(false);
        }
      }, 220);
    });
    vStage.addEventListener("pointermove", (e) => {
      if (!vStageState.active) return;
      if (Math.hypot(e.clientX - vStageState.startX, e.clientY - vStageState.startY) > 10) {
        vStageState.moved = true;
        if (vStageState.holdTimer !== undefined) clearTimeout(vStageState.holdTimer);
        if (vintageDetailShowOriginal) {
          vintageDetailShowOriginal = false;
          scheduleVintagePreviewRender(false);
        }
      }
    });
  }
  const endVStage = (e: PointerEvent) => {
    if (!vStageState.active) return;
    vStageState.active = false;
    if (vStageState.holdTimer !== undefined) clearTimeout(vStageState.holdTimer);
    if (vintageDetailShowOriginal) {
      vintageDetailShowOriginal = false;
      scheduleVintagePreviewRender(false);
      return;
    }
    if (vStageState.moved) {
      const dx = e.clientX - vStageState.startX;
      const dy = e.clientY - vStageState.startY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        navigateVintageDetail(dx < 0 ? 1 : -1).catch(() => {});
      }
    }
  };
  window.addEventListener("pointerup", endVStage);
  window.addEventListener("pointercancel", () => {
    vStageState.active = false;
    if (vStageState.holdTimer !== undefined) clearTimeout(vStageState.holdTimer);
    if (vintageDetailShowOriginal) {
      vintageDetailShowOriginal = false;
      scheduleVintagePreviewRender(false);
    }
  });

  window.addEventListener("resize", () => {
    if (document.getElementById("vintageDetailModal")?.classList.contains("open")) {
      layoutVintageDetailCanvas(document.getElementById("vintageDetailCanvas") as HTMLCanvasElement | null);
    }
  });
}
