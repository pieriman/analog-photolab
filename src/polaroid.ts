/* =========================================================
   POLAROID.TS — ANALOG LAB v5.0
   - 3D Gyroscope Tilt & Sheen + Shake-to-Develop reale
   - Pinch & rotazione a 2 dita sugli sticker + hit-box ruotata
   - Chiusura pulita ImageBitmap & ObjectURL (zero VRAM leak)
   - Dimensioni reali JPEG (SOF) per PDF WhatsApp sempre validi
   - Throttling full-res mentre digiti dedica + update stellina in-place
   - Zero flash sintetico sopra flash hardware reale
   ========================================================= */

import type {
  PlacedSticker,
  PolaroidFont,
  PolaroidFrameStyle,
  PolaroidShot,
  PolaroidStock,
  ViewId
} from "./types";
import {
  ANALOG_SVG_STICKERS,
  POLAROID_FONTS,
  POLAROID_FRAMES,
  POLAROID_INK_COLORS,
  POLAROID_STOCKS,
  STICKER_CATEGORIES,
  createDefaultFrameDefects
} from "./catalog";
import {
  deletePolaroidShot,
  getAllPolaroidShots,
  savePolaroidShot
} from "./storage";
import {
  captureFrameWithSyncedFlash,
  drawCroppedToCanvas,
  getActiveFlashCapability,
  getCameraRestartPromise,
  getCameraSessionSeq,
  getFacingMode,
  getMediaStream,
  isRestartingCamera,
  openBestCameraStream,
  stopCamera,
  syncThirdsUI,
  toggleFacingMode,
  toggleThirdsVisible
} from "./camera";
import { MAX_TEX, renderFilmPipeline } from "./webgl/engine";
import { playLockedShutterTick, playPolaroidEjectSound, vibrateLight } from "./audio";
import { hideBusy, showBusy, showConfirm, showToast, updateBusy } from "./ui";
import {
  attachBlobToImage,
  blendDoubleExposure,
  canvasToBlob,
  closeBitmapIfNeeded,
  createMxGhostObjectUrl,
  downloadImagesBatch,
  downloadSingleBlob,
  loadFastThumbnailSource,
  loadImageFromSource,
  readJpegDimensions,
  waitPaint,
  withTimeout
} from "./utils";
import { iconSvg, setButtonIcon, setStarButtonState } from "./icons";

export interface PolaroidHost {
  switchView: (viewId: ViewId) => void;
  ensureBackGuard: () => void;
  refreshHomeStatus: () => void;
  refreshStorageSummary: () => Promise<void>;
}

const TWEMOJI_VERSION = "15.1.0";

let host: PolaroidHost = {
  switchView: () => {},
  ensureBackGuard: () => {},
  refreshHomeStatus: () => {},
  refreshStorageSummary: async () => {}
};

let selectedPolaroidStockId = localStorage.getItem("analog_photolab_pol_stock") || "color-600";
let selectedPolaroidFrameId = localStorage.getItem("analog_photolab_pol_frame") || "classic-white";
let polaroidLdEV = 0.0;
let polaroidFlashEnabled = false;
let polaroidCapturing = false;
let polMxMode = false;
let polMxFirstCanvas: HTMLCanvasElement | null = null;
let polMxFirstFlashFired = false;
let polMxGhostUrl: string | null = null;
let polaroidGalleryOrigin: ViewId = "view-polaroid";
let activePolaroidDetailId: string | null = null;

function updatePolaroidMxUI(): void {
  const btn = document.getElementById("polaroidMxBtn");
  const pending = !!polMxFirstCanvas;
  if (btn) {
    btn.classList.toggle("active", polMxMode && !pending);
    btn.classList.toggle("armed-second", pending);
    btn.setAttribute("aria-pressed", polMxMode ? "true" : "false");
    btn.textContent = pending ? "MX 1/2" : "MX";
  }
  const ghost = document.getElementById("polaroidDoubleExpGhost") as HTMLImageElement | null;
  if (ghost) ghost.classList.toggle("visible", pending && !!polMxGhostUrl);
}

function clearPolaroidMxState(resetToggle = false): void {
  if (polMxGhostUrl) {
    URL.revokeObjectURL(polMxGhostUrl);
    polMxGhostUrl = null;
  }
  const ghost = document.getElementById("polaroidDoubleExpGhost") as HTMLImageElement | null;
  if (ghost) {
    ghost.classList.remove("visible");
    ghost.removeAttribute("src");
  }
  if (polMxFirstCanvas) {
    polMxFirstCanvas.width = 0;
    polMxFirstCanvas.height = 0;
    polMxFirstCanvas = null;
  }
  polMxFirstFlashFired = false;
  if (resetToggle) polMxMode = false;
  updatePolaroidMxUI();
}

async function handlePolaroidMxCapture(
  capCanvas: HTMLCanvasElement,
  hardwareFlashFired: boolean,
  isFromGallery = false
): Promise<boolean> {
  if (!polMxMode) return false;

  if (!polMxFirstCanvas) {
    polMxFirstCanvas = capCanvas;
    polMxFirstFlashFired = hardwareFlashFired;
    const url = await createMxGhostObjectUrl(capCanvas, 720);
    if (polMxGhostUrl) URL.revokeObjectURL(polMxGhostUrl);
    polMxGhostUrl = url;
    const ghost = document.getElementById("polaroidDoubleExpGhost") as HTMLImageElement | null;
    if (ghost && polMxGhostUrl) {
      ghost.src = polMxGhostUrl;
      ghost.classList.add("visible");
    }
    updatePolaroidMxUI();
    showToast(
      isFromGallery
        ? "Polaroid MX 1/2 acquisito: carica o scatta la 2ª esposizione!"
        : "Polaroid MX 1/2 acquisito: scatta la 2ª esposizione!",
      { tone: "info" }
    );
    return true;
  }

  const blended = blendDoubleExposure(polMxFirstCanvas, capCanvas, 0.9);
  const anyFlash = polMxFirstFlashFired || hardwareFlashFired;
  capCanvas.width = 0;
  capCanvas.height = 0;
  clearPolaroidMxState(true);
  playPolaroidEjectSound(anyFlash);
  await waitPaint();
  captureAndDevelopPolaroidInstant(blended, anyFlash);
  return true;
}

let polaroidGalleryShotIds: string[] = [];
let polaroidMultiMode = false;
const polaroidSelectedIds = new Set<string>();

let activePolaroidShot: PolaroidShot | null = null;
let activeDetailInnerImg: HTMLImageElement | null = null;
let activeDetailPreviewImg: HTMLCanvasElement | HTMLImageElement | null = null;
let polDetailDirty = false;
let activeStickerCatId = "analog";
let defaultStickerWhiteBorder = true;
let selectedStickerId: string | null = null;

const stickerSpriteCache = new Map<string, HTMLCanvasElement>();
const twemojiImgCache = new Map<string, Promise<HTMLImageElement | null>>();
const analogSvgImgCache = new Map<string, Promise<HTMLImageElement | null>>();
const loadedFontsCache = new Set<string>();
const paperGrainTileCache = new Map<string, HTMLCanvasElement>();

let polEditSaveTimer: ReturnType<typeof setTimeout> | undefined;
let detailRenderPromise: Promise<void> | null = null;
let queuedDetailPreview = false;
let detailPreviewRafPending = false;
let detailDevTicker: ReturnType<typeof setInterval> | null = null;
let galleryDevTicker: ReturnType<typeof setInterval> | null = null;

let livePolAnimId: number | null = null;
let livePolActiveShot: PolaroidShot | null = null;
let livePolForceFinish: (() => Promise<void>) | null = null;
let livePolBoostCallback: ((addMs: number) => void) | null = null;
let livePolMotionCleanup: (() => void) | null = null;
let polSaveQueue: Promise<PolaroidShot | null> = Promise.resolve(null);

/* --- Exports per navigazione/back button in main.ts --- */
export function isPolaroidCapturing(): boolean {
  return polaroidCapturing;
}

export function isPolaroidMultiMode(): boolean {
  return polaroidMultiMode;
}

export function getPolaroidGalleryOrigin(): ViewId {
  return polaroidGalleryOrigin;
}

export function waitPolaroidSaveQueue(): Promise<void> {
  return Promise.race([polSaveQueue.then(() => undefined, () => undefined), new Promise<void>((r) => setTimeout(r, 1200))]);
}

function getPolaroidStock(id = selectedPolaroidStockId): PolaroidStock {
  return POLAROID_STOCKS.find((s) => s.id === id) ?? POLAROID_STOCKS[0];
}

function getPolaroidFrameStyle(id = selectedPolaroidFrameId): PolaroidFrameStyle {
  return POLAROID_FRAMES.find((f) => f.id === id) ?? POLAROID_FRAMES[0];
}

function getPolaroidFont(id = "caveat"): PolaroidFont {
  return POLAROID_FONTS.find((f) => f.id === id) ?? POLAROID_FONTS[0];
}

function ensureShotDefaults(shot: PolaroidShot): PolaroidShot {
  if (!shot.fontId || !POLAROID_FONTS.some((f) => f.id === shot.fontId)) shot.fontId = "caveat";
  if (!Array.isArray(shot.stickers)) shot.stickers = [];
  if (shot.inkColor === undefined) shot.inkColor = null;
  if (typeof shot.caption !== "string") shot.caption = "";
  if (shot.devCompleted === undefined) {
    shot.devCompleted = true;
    shot.devDurationMs = (getPolaroidStock(shot.stockId).devSeconds || 120) * 1000;
    shot.devStartedAt = shot.createdAt || Date.now();
    shot.devBoostMs = 0;
  }
  return shot;
}

function getShotDevProgress(shot: PolaroidShot): number {
  ensureShotDefaults(shot);
  if (shot.devCompleted) return 1.0;
  const dur = shot.devDurationMs || 120_000;
  const elapsed = Math.max(0, Date.now() - (shot.devStartedAt || shot.createdAt || Date.now()));
  const boost = Math.min(dur * 0.55, shot.devBoostMs || 0);
  const p = Math.min(1.0, (elapsed + boost) / dur);
  if (p >= 1.0) shot.devCompleted = true;
  return p;
}

function formatDevRemainingStr(shot: PolaroidShot): string {
  const p = getShotDevProgress(shot);
  if (p >= 1.0) return "0:00";
  const dur = shot.devDurationMs || 120_000;
  const remSec = Math.max(1, Math.ceil(((1.0 - p) * dur) / 1000));
  return `${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, "0")}`;
}

function applyWaveBoostToShot(shot: PolaroidShot, amountMs: number): boolean {
  ensureShotDefaults(shot);
  if (shot.devCompleted) return false;
  const dur = shot.devDurationMs || 120_000;
  shot.devBoostMs = Math.min(dur * 0.55, (shot.devBoostMs || 0) + amountMs);
  return true;
}

function buildFastPreviewSource(imgOrCanvas: HTMLImageElement | HTMLCanvasElement, maxDim = 880): HTMLCanvasElement | HTMLImageElement {
  const w = imgOrCanvas instanceof HTMLImageElement ? imgOrCanvas.naturalWidth : imgOrCanvas.width;
  const h = imgOrCanvas instanceof HTMLImageElement ? imgOrCanvas.naturalHeight : imgOrCanvas.height;
  if (!w || !h || (w <= maxDim && h <= maxDim)) return imgOrCanvas;
  const sc = Math.min(maxDim / w, maxDim / h);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * sc));
  c.height = Math.max(1, Math.round(h * sc));
  c.getContext("2d")!.drawImage(imgOrCanvas, 0, 0, c.width, c.height);
  return c;
}

function getPaperGrainTile(frameId: string): HTMLCanvasElement {
  const existing = paperGrainTileCache.get(frameId);
  if (existing) return existing;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const gctx = c.getContext("2d")!;
  gctx.fillStyle = frameId === "matte-ivory" ? "rgba(120, 95, 50, 0.028)" : "rgba(0,0,0,0.014)";
  for (let i = 0; i < 120; i++) {
    const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
    gctx.fillRect(Math.floor(rx * 128), Math.floor(ry * 128), 2, 2);
  }
  paperGrainTileCache.set(frameId, c);
  return c;
}

function drawDevelopingPhotoRegion(
  ctx: CanvasRenderingContext2D,
  imgSource: CanvasImageSource | null,
  x: number,
  y: number,
  w: number,
  h: number,
  progress: number,
  isBW = false,
  srcDrawParams: { dx: number; dy: number; dw: number; dh: number } | null = null
): void {
  const p = Math.max(0, Math.min(1, progress));
  if (p >= 0.999 && imgSource) {
    if (srcDrawParams) ctx.drawImage(imgSource, srcDrawParams.dx, srcDrawParams.dy, srcDrawParams.dw, srcDrawParams.dh);
    else ctx.drawImage(imgSource, x, y, w, h);
    return;
  }

  const baseR = Math.round(18 + p * 195);
  const baseG = Math.round(44 + p * 188);
  const baseB = Math.round(48 + p * 180);
  ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
  ctx.fillRect(x, y, w, h);

  if (p > 0.08 && imgSource) {
    const imgAlpha = Math.pow(Math.min(1, (p - 0.08) / 0.84), 1.45);
    ctx.save();
    ctx.globalAlpha = imgAlpha;
    if (srcDrawParams) ctx.drawImage(imgSource, srcDrawParams.dx, srcDrawParams.dy, srcDrawParams.dw, srcDrawParams.dh);
    else ctx.drawImage(imgSource, x, y, w, h);

    if (isBW) {
      // Mantiene coerente il tono d'argento leggermente neutro durante lo sviluppo (PHYS-09)
      ctx.globalCompositeOperation = "color";
      ctx.globalAlpha = 0.88 * (1 - p);
      ctx.fillStyle = "#8a8780";
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  const chemTintA = Math.max(0, 0.36 * (1 - p));
  if (chemTintA > 0.01) {
    ctx.fillStyle = `rgba(38, 86, 80, ${chemTintA.toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  }

  const veilAlpha = Math.max(0, 0.82 * Math.pow(1 - p, 1.55));
  if (veilAlpha > 0.01) {
    const grad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, w * 0.1, x + w * 0.5, y + h * 0.5, w * 0.78);
    grad.addColorStop(0, `rgba(212, 234, 228, ${(veilAlpha * 0.8).toFixed(3)})`);
    grad.addColorStop(1, `rgba(176, 210, 206, ${veilAlpha.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
  }

  if (p < 0.35) {
    const streakA = (0.35 - p) * 0.28;
    ctx.fillStyle = `rgba(14, 34, 38, ${streakA.toFixed(3)})`;
    ctx.fillRect(x, y + h * 0.18, w, Math.max(2, h * 0.01));
    ctx.fillRect(x, y + h * 0.72, w, Math.max(2, h * 0.008));
  }
}

function computePolaroidSheetGeometry(
  srcImgW: number,
  srcImgH: number,
  stock: PolaroidStock,
  maxSideOverride: number | null = null
) {
  const imgFracW = 1 - 2 * stock.padSideFrac;
  let totalW = Math.round(srcImgW / imgFracW);
  let totalH = Math.round(totalW / stock.totalRatio);

  const MAX_SIDE = maxSideOverride || 3600;
  const MAX_AREA = maxSideOverride ? maxSideOverride * maxSideOverride : 11_000_000;
  if (totalH > MAX_SIDE) {
    totalH = MAX_SIDE;
    totalW = Math.round(totalH * stock.totalRatio);
  }
  if (totalW * totalH > MAX_AREA) {
    const s = Math.sqrt(MAX_AREA / (totalW * totalH));
    totalW = Math.floor(totalW * s);
    totalH = Math.floor(totalH * s);
  }

  const padSide = Math.round(totalW * stock.padSideFrac);
  const padTop = padSide;
  const imgW = totalW - padSide * 2;
  const imgH = Math.round(imgW / stock.imgRatio);
  void srcImgH;
  return { totalW, totalH, imgW, imgH, padSide, padTop };
}

/* --- Sticker & Twemoji (senza cache permanente degli errori offline!) --- */
function emojiToTwemojiCode(emoji: string): string {
  const cps = Array.from(emoji).map((c) => (c.codePointAt(0) ?? 0).toString(16));
  const hasZwj = cps.includes("200d");
  return (hasZwj ? cps : cps.filter((cp) => cp !== "fe0f")).join("-");
}

function loadTwemojiImage(emoji: string): Promise<HTMLImageElement | null> {
  const cached = twemojiImgCache.get(emoji);
  if (cached) return cached;
  const code = emojiToTwemojiCode(emoji);
  const url = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${TWEMOJI_VERSION}/assets/svg/${code}.svg`;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => {
      twemojiImgCache.delete(emoji);
      resolve(null);
    }, 2200);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => {
      clearTimeout(timer);
      // Cancella la cache così se l'utente torna online potrà scaricare lo sticker (BUG-17)
      twemojiImgCache.delete(emoji);
      resolve(null);
    };
    img.src = url;
  });
  twemojiImgCache.set(emoji, p);
  return p;
}

function loadAnalogSvgImage(svgId: string): Promise<HTMLImageElement | null> {
  const cached = analogSvgImgCache.get(svgId);
  if (cached) return cached;
  const item = ANALOG_SVG_STICKERS.find((s) => s.id === svgId);
  if (!item) return Promise.resolve(null);
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const blob = new Blob([item.svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
  analogSvgImgCache.set(svgId, p);
  return p;
}

async function getStickerSpriteCanvas(sticker: PlacedSticker): Promise<HTMLCanvasElement> {
  const key = `${sticker.type}:${sticker.value}:${sticker.whiteBorder ? "B1" : "B0"}`;
  const cached = stickerSpriteCache.get(key);
  if (cached) return cached;

  const SIZE = 256;
  const PAD = 30;
  const innerSize = SIZE - PAD * 2;

  const iconCanvas = document.createElement("canvas");
  iconCanvas.width = SIZE;
  iconCanvas.height = SIZE;
  const iCtx = iconCanvas.getContext("2d")!;

  const loadedImg = sticker.type === "analog"
    ? await loadAnalogSvgImage(sticker.value)
    : await loadTwemojiImage(sticker.value);

  if (loadedImg) {
    const iw = loadedImg.naturalWidth || loadedImg.width || innerSize;
    const ih = loadedImg.naturalHeight || loadedImg.height || innerSize;
    const sc = Math.min(innerSize / iw, innerSize / ih);
    const dw = iw * sc;
    const dh = ih * sc;
    iCtx.drawImage(loadedImg, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
  } else if (sticker.type === "emoji") {
    iCtx.font = `${Math.round(innerSize * 0.82)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    iCtx.textAlign = "center";
    iCtx.textBaseline = "middle";
    iCtx.fillText(sticker.value, SIZE / 2, SIZE / 2 + 4);
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = SIZE;
  outCanvas.height = SIZE;
  const oCtx = outCanvas.getContext("2d")!;

  if (sticker.whiteBorder) {
    const borderMask = document.createElement("canvas");
    borderMask.width = SIZE;
    borderMask.height = SIZE;
    const bCtx = borderMask.getContext("2d")!;
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      bCtx.drawImage(iconCanvas, Math.cos(ang) * 16, Math.sin(ang) * 16);
      bCtx.drawImage(iconCanvas, Math.cos(ang) * 8, Math.sin(ang) * 8);
    }
    bCtx.drawImage(iconCanvas, 0, 0);
    bCtx.globalCompositeOperation = "source-in";
    bCtx.fillStyle = "#fcfbf7";
    bCtx.fillRect(0, 0, SIZE, SIZE);

    oCtx.save();
    oCtx.shadowColor = "rgba(0,0,0,0.18)";
    oCtx.shadowBlur = 3;
    oCtx.drawImage(borderMask, 0, 0);
    oCtx.restore();
  }

  oCtx.drawImage(iconCanvas, 0, 0);

  if (sticker.type !== "analog" || !sticker.value.startsWith("washi-")) {
    const gloss = oCtx.createLinearGradient(0, 0, SIZE, SIZE);
    gloss.addColorStop(0.0, "rgba(255,255,255,0.22)");
    gloss.addColorStop(0.38, "rgba(255,255,255,0.03)");
    gloss.addColorStop(0.55, "rgba(255,255,255,0.0)");
    gloss.addColorStop(1.0, "rgba(0,0,0,0.08)");
    oCtx.save();
    oCtx.globalCompositeOperation = "source-atop";
    oCtx.fillStyle = gloss;
    oCtx.fillRect(0, 0, SIZE, SIZE);
    oCtx.restore();
  }

  // Evita di salvare sprite di emoji degrade (offline) così si ricarica appena online
  if (sticker.type === "analog" || loadedImg) {
    stickerSpriteCache.set(key, outCanvas);
  }
  return outCanvas;
}

async function ensureFontLoadedForCanvas(fontObj: PolaroidFont): Promise<void> {
  if (loadedFontsCache.has(fontObj.id)) return;
  if (!document.fonts || typeof document.fonts.load !== "function") return;
  try {
    await Promise.race([
      document.fonts.load(`${fontObj.weight} 48px "${fontObj.family}"`),
      new Promise<void>((r) => setTimeout(r, 900))
    ]);
    loadedFontsCache.add(fontObj.id);
  } catch { /* ignore */ }
}

interface SheetRenderOpts {
  caption?: string;
  fontId?: string;
  inkColor?: string | null;
  stickers?: PlacedSticker[];
  maxSideOverride?: number | null;
  selectedStickerIdForUi?: string | null;
  devProgress?: number;
}

async function renderPolaroidSheetCanvas(
  innerImgOrCanvas: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  stock: PolaroidStock,
  frameStyle: PolaroidFrameStyle,
  opts: SheetRenderOpts = {}
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const {
    caption = "",
    fontId = "caveat",
    inkColor = null,
    stickers = [],
    maxSideOverride = null,
    selectedStickerIdForUi = null,
    devProgress = 1.0
  } = opts;

  const srcW = innerImgOrCanvas instanceof HTMLImageElement ? innerImgOrCanvas.naturalWidth : innerImgOrCanvas.width;
  const srcH = innerImgOrCanvas instanceof HTMLImageElement ? innerImgOrCanvas.naturalHeight : innerImgOrCanvas.height;
  const geo = computePolaroidSheetGeometry(srcW, srcH, stock, maxSideOverride);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = geo.totalW;
  outCanvas.height = geo.totalH;
  const ctx = outCanvas.getContext("2d")!;

  ctx.fillStyle = frameStyle.bg;
  ctx.fillRect(0, 0, geo.totalW, geo.totalH);

  if (frameStyle.id === "matte-ivory" || frameStyle.id === "classic-white") {
    const pat = ctx.createPattern(getPaperGrainTile(frameStyle.id), "repeat");
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, geo.totalW, geo.totalH);
    }
  } else if (frameStyle.id === "gold-frame") {
    const gGrad = ctx.createLinearGradient(0, 0, geo.totalW, geo.totalH);
    gGrad.addColorStop(0, "rgba(255,255,255,0.18)");
    gGrad.addColorStop(0.5, "rgba(0,0,0,0.04)");
    gGrad.addColorStop(1, "rgba(255,245,200,0.20)");
    ctx.fillStyle = gGrad;
    ctx.fillRect(0, 0, geo.totalW, geo.totalH);
  }

  const { padSide: x, padTop: y, imgW: w, imgH: h } = geo;

  ctx.save();
  if (stock.format === "round") {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  const scale = Math.max(w / Math.max(1, srcW), h / Math.max(1, srcH));
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = x + (w - drawW) / 2;
  const dy = y + (h - drawH) / 2;

  drawDevelopingPhotoRegion(ctx, innerImgOrCanvas, x, y, w, h, devProgress, stock.film.mode === "bw", {
    dx, dy, dw: drawW, dh: drawH
  });

  const bleedAmt = stock.optics.edgeBleed ?? 0.12;
  const edgeShade = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.38, x + w / 2, y + h / 2, w * 0.75);
  edgeShade.addColorStop(0, "rgba(0,0,0,0)");
  edgeShade.addColorStop(1, `rgba(18, 28, 26, ${bleedAmt.toFixed(2)})`);
  ctx.fillStyle = edgeShade;
  ctx.fillRect(x, y, w, h);

  if (!stock.surface.includes("Satinata")) {
    const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
    sheen.addColorStop(0, "rgba(255,255,255,0.045)");
    sheen.addColorStop(0.35, "rgba(255,255,255,0.0)");
    sheen.addColorStop(1, "rgba(0,0,0,0.035)");
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = frameStyle.innerBorder;
  ctx.lineWidth = Math.max(2, Math.round(geo.totalW * 0.0025));
  if (stock.format === "round") {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();

  if (caption && caption.trim()) {
    const fontObj = getPolaroidFont(fontId);
    const chinTop = y + h;
    const chinH = geo.totalH - chinTop;
    const baseFontSize = geo.totalW * 0.056 * (fontObj.sizeMul || 1.0);
    await ensureFontLoadedForCanvas(fontObj);

    ctx.save();
    ctx.fillStyle = inkColor || frameStyle.text;
    ctx.font = `${fontObj.weight} ${Math.round(baseFontSize)}px ${fontObj.css}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(caption.trim(), geo.totalW / 2, chinTop + chinH * 0.48, geo.imgW * 0.96);
    ctx.restore();
  }

  for (const st of stickers) {
    const sprite = await getStickerSpriteCanvas(st);
    const stSize = geo.totalW * 0.22 * (st.scale || 1.0);
    const sx = st.x * geo.totalW;
    const sy = st.y * geo.totalH;
    const rot = ((st.rotation || 0) * Math.PI) / 180;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    ctx.shadowColor = "rgba(0, 0, 0, 0.34)";
    ctx.shadowBlur = Math.max(3, geo.totalW * 0.011);
    ctx.shadowOffsetX = Math.max(1, geo.totalW * 0.003);
    ctx.shadowOffsetY = Math.max(2, geo.totalW * 0.006);
    ctx.drawImage(sprite, -stSize / 2, -stSize / 2, stSize, stSize);
    ctx.restore();

    if (selectedStickerIdForUi && st.id === selectedStickerIdForUi) {
      const isWashi = st.type === "analog" && st.value.startsWith("washi-");
      const boxW = isWashi ? stSize * 0.88 : stSize * 0.82;
      const boxH = isWashi ? stSize * 0.38 : stSize * 0.82;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.strokeStyle = "#e63946";
      ctx.lineWidth = Math.max(2, geo.totalW * 0.004);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
      ctx.restore();
    }
  }

  return { canvas: outCanvas, width: geo.totalW, height: geo.totalH };
}

async function renderPolaroidFinalSheetBlob(
  innerImgOrCanvas: HTMLImageElement | HTMLCanvasElement,
  stock: PolaroidStock,
  frameStyle: PolaroidFrameStyle,
  opts: SheetRenderOpts
): Promise<{ blob: Blob | null; width: number; height: number }> {
  const res = await renderPolaroidSheetCanvas(innerImgOrCanvas, stock, frameStyle, { ...opts, devProgress: 1.0 });
  const outBlob = await canvasToBlob(res.canvas, "image/jpeg", 0.95);
  res.canvas.width = 0;
  res.canvas.height = 0;
  return { blob: outBlob, width: res.width, height: res.height };
}

async function buildSingleImagePdfBlob(jpegBlob: Blob, fallbackW: number, fallbackH: number): Promise<Blob> {
  // Legge width/height reali dallo stream JPEG SOF per evitare PDF corrotti (BUG-16)
  const { width: imgW, height: imgH } = await readJpegDimensions(jpegBlob, fallbackW, fallbackH);
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const ptW = +Math.max(100, (imgW * 72) / 300).toFixed(2);
  const ptH = +Math.max(100, (imgH * 72) / 300).toFixed(2);
  const enc = new TextEncoder();

  const chunks: BlobPart[] = [];
  let byteLen = 0;
  const offsets = [0];

  const pushBytes = (u8: Uint8Array) => { chunks.push(u8 as BlobPart); byteLen += u8.length; };
  const pushStr = (s: string) => pushBytes(enc.encode(s));

  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  offsets.push(byteLen);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  offsets.push(byteLen);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  offsets.push(byteLen);
  pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  offsets.push(byteLen);
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const contentStream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

  const xrefStart = byteLen;
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  pushStr(xref);

  return new Blob(chunks, { type: "application/pdf" });
}

/* --- Giroscopio 3D & Shake-to-Develop reale --- */
function attachPolaroidMotionEffects(cardFrame: HTMLElement): () => void {
  const onOrient = (e: DeviceOrientationEvent) => {
    const beta = Math.max(-25, Math.min(25, (e.beta ?? 35) - 35));
    const gamma = Math.max(-25, Math.min(25, e.gamma ?? 0));
    cardFrame.style.setProperty("--tilt-x", `${(-beta * 0.32).toFixed(2)}deg`);
    cardFrame.style.setProperty("--tilt-y", `${(gamma * 0.36).toFixed(2)}deg`);
    cardFrame.style.setProperty("--sheen-x", `${(50 + gamma * 1.9).toFixed(1)}%`);
    cardFrame.style.setProperty("--sheen-y", `${(35 + beta * 1.6).toFixed(1)}%`);
  };

  let lastShakeAt = 0;
  const onMotion = (e: DeviceMotionEvent) => {
    const acc = e.accelerationIncludingGravity;
    if (!acc) return;
    const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
    const now = performance.now();
    if (mag > 18 && now - lastShakeAt > 180) {
      lastShakeAt = now;
      vibrateLight(8);
      if (livePolBoostCallback) livePolBoostCallback(1200);
    }
  };

  window.addEventListener("deviceorientation", onOrient);
  window.addEventListener("devicemotion", onMotion);

  return () => {
    window.removeEventListener("deviceorientation", onOrient);
    window.removeEventListener("devicemotion", onMotion);
    cardFrame.style.setProperty("--tilt-x", "0deg");
    cardFrame.style.setProperty("--tilt-y", "0deg");
  };
}

function stopLivePolMotion(): void {
  if (livePolMotionCleanup) {
    livePolMotionCleanup();
    livePolMotionCleanup = null;
  }
}

export async function refreshPolaroidGalleryBadge(): Promise<void> {
  const shots = await getAllPolaroidShots();
  polaroidGalleryShotIds = shots.map((s) => s.id);
  const pocketBadge = document.getElementById("polaroidPocketBadge");
  const counterDigit = document.getElementById("polaroidCounterDigit");
  const pocketThumb = document.getElementById("polaroidPocketThumb") as HTMLImageElement | null;
  const emptyIco = document.getElementById("polaroidPocketEmptyIco");

  if (pocketBadge) pocketBadge.textContent = String(shots.length);
  if (counterDigit) counterDigit.textContent = String(shots.length).padStart(2, "0");

  const latest = shots[0];
  const srcObj = latest ? latest.thumbBlob || latest.sheetBlob : null;
  const canShow = srcObj instanceof Blob && (!latest || getShotDevProgress(latest) >= 0.35);

  if (pocketThumb && emptyIco) {
    if (canShow && srcObj) {
      attachBlobToImage(pocketThumb, srcObj);
      pocketThumb.style.display = "block";
      emptyIco.style.display = "none";
    } else {
      pocketThumb.style.display = "none";
      emptyIco.style.display = "block";
    }
  }

  // Anteprima mini-Polaroid reale anche sulla Home Shelf!
  const homeMini = document.getElementById("homePolaroidMiniShot");
  const homeMiniImg = document.getElementById("homePolaroidMiniImg") as HTMLImageElement | null;
  if (homeMini && homeMiniImg) {
    if (canShow && srcObj) {
      attachBlobToImage(homeMiniImg, srcObj);
      homeMini.classList.add("visible");
    } else {
      homeMini.classList.remove("visible");
    }
  }

  host.refreshHomeStatus();
}

function updatePolaroidUI(): void {
  const stock = getPolaroidStock();
  const frameStyle = getPolaroidFrameStyle();

  const specBadge = document.getElementById("polaroidSpecBadge");
  if (specBadge) specBadge.textContent = `${stock.mmLabel} • ${frameStyle.name}`;

  const vf = document.getElementById("polaroidVfFrame");
  if (vf) {
    vf.style.aspectRatio = String(stock.imgRatio);
    vf.classList.toggle("is-round", stock.format === "round");
  }

  const vfTag = document.getElementById("polaroidVfStockTag");
  if (vfTag) vfTag.textContent = stock.tag;

  const ldVal = document.getElementById("polaroidLdVal");
  if (ldVal) {
    const dir = polaroidLdEV < 0 ? "D " : (polaroidLdEV > 0 ? "L +" : "");
    ldVal.textContent = `${dir}${polaroidLdEV.toFixed(1)}`;
  }

  const flashBtn = document.getElementById("polaroidFlashBtn") as HTMLButtonElement | null;
  if (flashBtn) {
    const fCap = getActiveFlashCapability();
    const hasStream = !!getMediaStream();
    if (!fCap.available && polaroidFlashEnabled) polaroidFlashEnabled = false;
    flashBtn.classList.toggle("active", polaroidFlashEnabled && fCap.available);
    flashBtn.disabled = !fCap.available && hasStream;
    flashBtn.innerHTML = `${iconSvg("flash", "al-icon-xs")}<span>${hasStream && !fCap.available
      ? "N/D"
      : (!polaroidFlashEnabled ? "OFF" : fCap.label)}</span>`;
  }

  const stockStrip = document.getElementById("polaroidStockStrip");
  if (stockStrip) {
    stockStrip.innerHTML = "";
    POLAROID_STOCKS.forEach((s) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pol-stock-card" + (s.id === stock.id ? " active" : "");

      const icon = document.createElement("div");
      icon.className = "pol-stock-mini-icon";
      const win = document.createElement("div");
      win.className = `pol-stock-mini-win${s.format === "round" ? " round" : ""}`;
      win.style.background = s.previewGrad;
      icon.appendChild(win);

      const textWrap = document.createElement("div");
      textWrap.style.minWidth = "0";
      const st = document.createElement("strong");
      st.textContent = s.name;
      const sm = document.createElement("small");
      sm.textContent = s.desc;
      textWrap.append(st, sm);

      chip.append(icon, textWrap);
      chip.addEventListener("click", () => {
        selectedPolaroidStockId = s.id;
        localStorage.setItem("analog_photolab_pol_stock", s.id);
        updatePolaroidUI();
      });
      stockStrip.appendChild(chip);
    });
  }

  const frameStrip = document.getElementById("polaroidFrameStrip");
  if (frameStrip) {
    frameStrip.innerHTML = "";
    POLAROID_FRAMES.forEach((fr) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pol-frame-card" + (fr.id === frameStyle.id ? " active" : "");
      const sw = document.createElement("div");
      sw.className = "pol-frame-swatch";
      sw.style.background = fr.bg;
      const swIn = document.createElement("div");
      swIn.className = "pol-frame-swatch-in";
      sw.appendChild(swIn);
      const sp = document.createElement("span");
      sp.textContent = fr.name;
      btn.append(sw, sp);
      btn.addEventListener("click", () => {
        selectedPolaroidFrameId = fr.id;
        localStorage.setItem("analog_photolab_pol_frame", fr.id);
        updatePolaroidUI();
      });
      frameStrip.appendChild(btn);
    });
  }
}

async function startPolaroidCameraStream(): Promise<void> {
  const localSession = getCameraSessionSeq() + 1;
  await stopCamera();
  const realSession = getCameraSessionSeq();
  void localSession;
  const video = document.getElementById("polaroidVideo") as HTMLVideoElement | null;
  const fallback = document.getElementById("polaroidFallbackMsg");

  try {
    const stream = await openBestCameraStream(getFacingMode(), realSession);
    if (!stream || realSession !== getCameraSessionSeq()) return;
    if (video) {
      video.srcObject = stream;
      video.style.display = "block";
      await withTimeout(video.play().catch(() => undefined), 1200, undefined);
    }
    if (realSession !== getCameraSessionSeq()) return;
    if (fallback) fallback.style.display = "none";
    updatePolaroidUI();
  } catch {
    if (realSession === getCameraSessionSeq()) {
      if (video) video.style.display = "none";
      if (fallback) fallback.style.display = "flex";
      updatePolaroidUI();
    }
  }
}

export function stopGalleryDevTicker(): void {
  if (galleryDevTicker !== null) {
    clearInterval(galleryDevTicker);
    galleryDevTicker = null;
  }
}

export function enterPolaroidMode(): void {
  stopGalleryDevTicker();
  stopLivePolMotion();
  polaroidCapturing = false;
  syncThirdsUI();
  document.getElementById("polaroidDevTray")?.classList.remove("open");
  updatePolaroidUI();
  refreshPolaroidGalleryBadge().catch(() => {});
  host.switchView("view-polaroid");
  startPolaroidCameraStream().catch(() => {});
}

function buildPolaroidFastPreview(sourceCanvas: HTMLCanvasElement, stock: PolaroidStock): HTMLCanvasElement {
  const pCanvas = document.createElement("canvas");
  const w = 340;
  const h = Math.round(w / stock.imgRatio);
  pCanvas.width = w;
  pCanvas.height = h;
  const pCtx = pCanvas.getContext("2d")!;
  pCtx.drawImage(sourceCanvas, 0, 0, w, h);

  if (stock.film.mode === "bw") {
    const imgData = pCtx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722);
      d[i] = lum;
      d[i + 1] = lum;
      d[i + 2] = lum;
    }
    pCtx.putImageData(imgData, 0, 0);
  }
  return pCanvas;
}

function startLivePolaroidDevelopment(
  previewCanvas: HTMLCanvasElement,
  stock: PolaroidStock,
  frameStyle: PolaroidFrameStyle,
  pendingShotPromise: Promise<PolaroidShot | null>,
  devStartedAtMs: number
): void {
  if (livePolAnimId !== null) cancelAnimationFrame(livePolAnimId);
  stopLivePolMotion();
  livePolActiveShot = null;
  let activePreview: HTMLCanvasElement | ImageBitmap | HTMLImageElement = previewCanvas;
  let devFinished = false;
  const devDurationMs = (stock.devSeconds || 120) * 1000;
  let localBoostMs = 0;

  const tray = document.getElementById("polaroidDevTray")!;
  const card = document.getElementById("polaroidEjectCard")!;
  const cardFrame = document.getElementById("polaroidEjectFrame")!;
  const canvas = document.getElementById("polaroidLiveCanvas") as HTMLCanvasElement;
  const chin = document.getElementById("polaroidEjectChin")!;
  const statusTxt = document.getElementById("polaroidDevStatusTxt")!;
  const skipBtn = document.getElementById("polaroidSkipDevBtn")!;
  const openBtn = document.getElementById("polaroidOpenEjectedBtn")!;
  const waBtn = document.getElementById("polaroidEjectWhatsappBtn");
  const closeTrayBtn = document.getElementById("polaroidCloseTrayBtn");

  cardFrame.style.background = frameStyle.bg;
  chin.style.color = frameStyle.text;
  chin.textContent = "Sviluppo accelerato...";
  skipBtn.style.display = "inline-flex";
  openBtn.style.display = "none";
  if (waBtn) waBtn.style.display = "none";
  if (closeTrayBtn) {
    closeTrayBtn.style.display = "inline-flex";
    closeTrayBtn.innerHTML = `<span>Salva in Galleria</span>${iconSvg("close", "al-icon-xs")}`;
  }

  canvas.width = 340;
  canvas.height = Math.round(340 / stock.imgRatio);
  canvas.style.aspectRatio = String(stock.imgRatio);
  canvas.style.borderRadius = stock.format === "round" ? "50%" : "0px";

  tray.classList.add("open");
  card.classList.remove("ejected");
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add("ejected")));
  host.ensureBackGuard();

  livePolBoostCallback = (addMs: number) => {
    if (devFinished) return;
    localBoostMs = Math.min(devDurationMs * 0.55, localBoostMs + addMs);
    if (livePolActiveShot) livePolActiveShot.devBoostMs = localBoostMs;
  };
  livePolMotionCleanup = attachPolaroidMotionEffects(cardFrame);

  pendingShotPromise.then(async (savedShot) => {
    if (!savedShot) return;
    savedShot.devBoostMs = Math.max(savedShot.devBoostMs || 0, localBoostMs);
    if (devFinished) savedShot.devCompleted = true;
    await savePolaroidShot(savedShot);
    livePolActiveShot = savedShot;
    openBtn.style.display = "inline-flex";
    if (savedShot.innerBlob) {
      try {
        const developedImg = await loadFastThumbnailSource(savedShot.innerBlob, 360);
        if (!tray.classList.contains("open")) {
          closeBitmapIfNeeded(developedImg);
          return;
        }
        // Chiudi eventuale bitmap precedente (BUG-15)
        if (activePreview !== previewCanvas) closeBitmapIfNeeded(activePreview);
        activePreview = developedImg;
        if (devFinished) {
          drawDevelopingPhotoRegion(canvas.getContext("2d")!, activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
          statusTxt.textContent = `Pronta • ${savedShot.width}×${savedShot.height}px`;
          if (waBtn) waBtn.style.display = "inline-flex";
          if (closeTrayBtn) closeTrayBtn.innerHTML = `<span>Scatta ancora</span>${iconSvg("close", "al-icon-xs")}`;
        }
      } catch { /* ignore */ }
    }
  });

  const ctx = canvas.getContext("2d")!;
  let lastWaveX: number | null = null;
  let lastVibrateAt = 0;
  let lastDrawAt = 0;

  card.onpointermove = (e: PointerEvent) => {
    if (devFinished) return;
    const x = e.clientX;
    if (lastWaveX !== null && Math.abs(x - lastWaveX) > 10) {
      livePolBoostCallback?.(Math.min(165, Math.abs(x - lastWaveX) * 2.6));
      const now = performance.now();
      if (now - lastVibrateAt > 140) {
        vibrateLight(6);
        lastVibrateAt = now;
      }
    }
    lastWaveX = x;
  };
  card.onpointerup = () => { lastWaveX = null; };
  card.onpointercancel = () => { lastWaveX = null; };

  const finishNow = async () => {
    if (livePolAnimId !== null) cancelAnimationFrame(livePolAnimId);
    livePolAnimId = null;
    devFinished = true;
    drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
    chin.textContent = stock.name;
    skipBtn.style.display = "none";
    if (closeTrayBtn) closeTrayBtn.innerHTML = `<span>Scatta ancora</span>${iconSvg("close", "al-icon-xs")}`;

    if (!livePolActiveShot) {
      statusTxt.textContent = "Finalizzazione HD...";
      await pendingShotPromise;
    }
    if (livePolActiveShot) {
      livePolActiveShot.devCompleted = true;
      await savePolaroidShot(livePolActiveShot);
      refreshPolaroidGalleryBadge().catch(() => {});
    }
    drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
    const s = livePolActiveShot;
    statusTxt.textContent = s ? `Pronta • ${s.width}×${s.height}px` : "Pronta";
    openBtn.style.display = s ? "inline-flex" : "none";
    if (waBtn) waBtn.style.display = s ? "inline-flex" : "none";
  };

  livePolForceFinish = finishNow;

  const tick = (now: number) => {
    if (!tray.classList.contains("open")) {
      if (livePolActiveShot) {
        livePolActiveShot.devBoostMs = Math.max(livePolActiveShot.devBoostMs || 0, localBoostMs);
        savePolaroidShot(livePolActiveShot).catch(() => {});
      }
      if (activePreview !== previewCanvas) closeBitmapIfNeeded(activePreview);
      stopLivePolMotion();
      livePolAnimId = null;
      return;
    }

    if (now - lastDrawAt < 90) {
      livePolAnimId = requestAnimationFrame(tick);
      return;
    }
    lastDrawAt = now;

    const elapsed = Math.max(0, Date.now() - devStartedAtMs);
    const p = Math.min(1.0, (elapsed + Math.min(devDurationMs * 0.55, localBoostMs)) / devDurationMs);
    drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, p, stock.film.mode === "bw");

    const remSec = Math.max(1, Math.ceil(((1 - p) * devDurationMs) / 1000));
    statusTxt.textContent = `👋 Sventola o scuoti • ${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, "0")} (${Math.round(p * 100)}%)`;

    if (p < 1) livePolAnimId = requestAnimationFrame(tick);
    else finishNow();
  };
  livePolAnimId = requestAnimationFrame(tick);
}

async function processPolaroidInQueue(
  croppedCanvas: HTMLCanvasElement,
  stock: PolaroidStock,
  frameStyle: PolaroidFrameStyle,
  ldEV: number,
  hardwareFlashFired: boolean,
  devStartedAtMs: number
): Promise<PolaroidShot> {
  const fullTargetDim = Math.min(MAX_TEX, 3072, Math.max(croppedCanvas.width, croppedCanvas.height));
  const renderedCanvas = renderFilmPipeline(
    croppedCanvas,
    stock.film,
    {
      exposureEV: ldEV - 0.08,
      aperture: 4.0,
      isPolaroid: true,
      hardwareFlashFired,
      defectSeed: Math.random(),
      defects: createDefaultFrameDefects(Math.random()),
      grade: stock.colorGrade,
      optics: {
        ca: stock.optics.ca,
        barrel: stock.optics.barrel,
        softness: stock.optics.softness,
        fadeBlack: stock.optics.fadeBlack
      }
    },
    0,
    null,
    false,
    fullTargetDim,
    0
  );
  croppedCanvas.width = 0;
  croppedCanvas.height = 0;

  const innerCanvas = document.createElement("canvas");
  innerCanvas.width = renderedCanvas.width;
  innerCanvas.height = renderedCanvas.height;
  innerCanvas.getContext("2d")!.drawImage(renderedCanvas, 0, 0);

  const innerBlob = await canvasToBlob(innerCanvas, "image/jpeg", 0.94);
  const sheetResult = await renderPolaroidFinalSheetBlob(innerCanvas, stock, frameStyle, {
    caption: "",
    fontId: "caveat",
    inkColor: null,
    stickers: []
  });
  innerCanvas.width = 0;
  innerCanvas.height = 0;

  let thumbBlob: Blob | null = null;
  if (sheetResult.blob) {
    const sheetImg = await loadFastThumbnailSource(sheetResult.blob, 360);
    const tCanvas = document.createElement("canvas");
    tCanvas.width = 360;
    tCanvas.height = Math.round(360 / stock.totalRatio);
    tCanvas.getContext("2d")!.drawImage(sheetImg, 0, 0, tCanvas.width, tCanvas.height);
    closeBitmapIfNeeded(sheetImg);
    thumbBlob = await canvasToBlob(tCanvas, "image/jpeg", 0.82);
    tCanvas.width = 0;
    tCanvas.height = 0;
  }

  const shot: PolaroidShot = {
    id: `pol-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    createdAt: devStartedAtMs,
    devStartedAt: devStartedAtMs,
    devDurationMs: (stock.devSeconds || 120) * 1000,
    devBoostMs: 0,
    devCompleted: false,
    stockId: stock.id,
    frameId: frameStyle.id,
    caption: "",
    fontId: "caveat",
    inkColor: null,
    stickers: [],
    flash: hardwareFlashFired,
    starred: false,
    savedLocally: false,
    width: sheetResult.width,
    height: sheetResult.height,
    innerBlob,
    sheetBlob: sheetResult.blob,
    thumbBlob
  };

  await savePolaroidShot(shot);
  refreshPolaroidGalleryBadge().catch(() => {});
  return shot;
}

function captureAndDevelopPolaroidInstant(croppedCanvas: HTMLCanvasElement, hardwareFlashFired: boolean): void {
  const stock = getPolaroidStock();
  const frameStyle = getPolaroidFrameStyle();
  const ldSnapshot = polaroidLdEV;
  const devStartedAtMs = Date.now();
  const previewCanvas = buildPolaroidFastPreview(croppedCanvas, stock);

  const bgJob = polSaveQueue.then(async () => {
    await new Promise((r) => setTimeout(r, 450));
    return processPolaroidInQueue(croppedCanvas, stock, frameStyle, ldSnapshot, hardwareFlashFired, devStartedAtMs);
  });
  polSaveQueue = bgJob.catch(() => null);

  startLivePolaroidDevelopment(previewCanvas, stock, frameStyle, bgJob, devStartedAtMs);
}

/* --- Galleria & Multi-selezione --- */
function syncPolaroidMultiCellsInPlace(): void {
  const grid = document.getElementById("polaroidGalleryGrid");
  if (!grid) return;
  grid.querySelectorAll<HTMLElement>(".contact-frame[data-shot-id]").forEach((cell) => {
    const sid = cell.dataset.shotId!;
    const isSel = polaroidMultiMode && polaroidSelectedIds.has(sid);
    cell.classList.toggle("multi-selected", isSel);
    const starBtn = cell.querySelector<HTMLElement>(".frame-star-btn");
    if (starBtn) starBtn.style.display = polaroidMultiMode ? "none" : "flex";
    const chk = cell.querySelector<HTMLElement>(".frame-check-badge");
    if (chk) {
      chk.style.display = polaroidMultiMode ? "flex" : "none";
      chk.textContent = isSel ? "✓" : "";
    }
  });

  const stdBar = document.getElementById("polaroidGalleryToolbar");
  const multiBar = document.getElementById("polaroidMultiToolbar");
  if (stdBar) stdBar.style.display = polaroidMultiMode ? "none" : "flex";
  if (multiBar) multiBar.style.display = polaroidMultiMode ? "flex" : "none";

  const countEl = document.getElementById("polaroidMultiCount");
  const saveBtn = document.getElementById("polaroidMultiSaveBtn") as HTMLButtonElement | null;
  const delBtn = document.getElementById("polaroidMultiDeleteBtn") as HTMLButtonElement | null;
  const allBtn = document.getElementById("polaroidMultiSelectAllBtn");
  const cnt = polaroidSelectedIds.size;

  if (countEl) countEl.textContent = cnt === 1 ? "1 selezionata" : `${cnt} selezionate`;
  if (saveBtn) saveBtn.disabled = cnt === 0;
  if (delBtn) delBtn.disabled = cnt === 0;
  if (allBtn) allBtn.textContent = polaroidGalleryShotIds.length > 0 && cnt === polaroidGalleryShotIds.length ? "Nessuna" : "Tutte";
}

export function enterPolaroidMultiMode(initialId: string | null = null): void {
  polaroidMultiMode = true;
  if (initialId) polaroidSelectedIds.add(initialId);
  syncPolaroidMultiCellsInPlace();
  host.ensureBackGuard();
}

export function exitPolaroidMultiMode(): void {
  polaroidMultiMode = false;
  polaroidSelectedIds.clear();
  syncPolaroidMultiCellsInPlace();
}

function togglePolaroidMultiSelection(shotId: string): void {
  if (polaroidSelectedIds.has(shotId)) polaroidSelectedIds.delete(shotId);
  else polaroidSelectedIds.add(shotId);
  syncPolaroidMultiCellsInPlace();
}

async function updatePolaroidSelectionUI(): Promise<void> {
  const shots = await getAllPolaroidShots();
  const starCount = shots.filter((s) => s.starred).length;
  const selBtn = document.getElementById("polaroidSaveSelectedBtn");
  const allBtn = document.getElementById("polaroidSelectAllBtn");
  const trashBtn = document.getElementById("polaroidGalleryTrashBtn") as HTMLButtonElement | null;
  if (selBtn) selBtn.textContent = `Salva Selezionate (${starCount})`;
  if (allBtn) {
    const allStarred = shots.length > 0 && starCount === shots.length;
    setButtonIcon(allBtn, allStarred ? "star" : "starFilled", allStarred ? "Deseleziona" : "Tutte");
  }
  if (trashBtn) trashBtn.disabled = shots.length === 0;
}

export async function openPolaroidGallery(origin: ViewId | null = null): Promise<void> {
  stopGalleryDevTicker();
  if (origin) polaroidGalleryOrigin = origin;
  const backBtn = document.getElementById("polaroidGalleryBackCamBtn");
  if (backBtn) setButtonIcon(backBtn, "arrowLeft", polaroidGalleryOrigin === "view-home" ? "Home" : "Camera");

  await waitPolaroidSaveQueue();
  const shots = await getAllPolaroidShots();
  polaroidGalleryShotIds = shots.map((s) => s.id);

  const existingSet = new Set(polaroidGalleryShotIds);
  Array.from(polaroidSelectedIds).forEach((id) => {
    if (!existingSet.has(id)) polaroidSelectedIds.delete(id);
  });
  if (shots.length === 0) polaroidMultiMode = false;

  const grid = document.getElementById("polaroidGalleryGrid");
  const empty = document.getElementById("polaroidGalleryEmpty");
  if (!grid || !empty) return;
  grid.innerHTML = "";

  interface DevCellItem {
    shot: PolaroidShot;
    stock: PolaroidStock;
    frameStyle: PolaroidFrameStyle;
    miniCanvas: HTMLCanvasElement;
    devBadge: HTMLElement;
    innerImgPromise: Promise<ImageBitmap | HTMLImageElement | null>;
  }
  const developingCells: DevCellItem[] = [];

  if (shots.length === 0) {
    empty.style.display = "block";
  } else {
    empty.style.display = "none";
    for (const shot of shots) {
      ensureShotDefaults(shot);
      const p = getShotDevProgress(shot);
      const stock = getPolaroidStock(shot.stockId);
      const frameStyle = getPolaroidFrameStyle(shot.frameId);
      const cell = document.createElement("div");
      cell.className = "contact-frame" + (shot.starred ? " starred" : "");
      cell.dataset.shotId = shot.id;

      if (p < 1.0 && (shot.innerBlob || shot.sheetBlob)) {
        const miniCanvas = document.createElement("canvas");
        miniCanvas.className = "pol-gal-dev-canvas";
        miniCanvas.style.aspectRatio = String(stock.totalRatio);
        cell.appendChild(miniCanvas);

        const devBadge = document.createElement("span");
        devBadge.className = "pol-gal-dev-badge";
        devBadge.textContent = `⏳ ${Math.round(p * 100)}%`;
        cell.appendChild(devBadge);

        const srcBlob = shot.innerBlob || shot.sheetBlob!;
        developingCells.push({
          shot,
          stock,
          frameStyle,
          miniCanvas,
          devBadge,
          innerImgPromise: loadFastThumbnailSource(srcBlob, 260).catch(() => null)
        });
      } else {
        if (!shot.devCompleted) {
          shot.devCompleted = true;
          savePolaroidShot(shot).catch(() => {});
        }
        const img = document.createElement("img");
        img.style.aspectRatio = String(stock.totalRatio);
        img.draggable = false;
        const srcObj = shot.thumbBlob || shot.sheetBlob;
        if (srcObj instanceof Blob) attachBlobToImage(img, srcObj);
        cell.appendChild(img);
      }

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "frame-star-btn" + (shot.starred ? " active" : "");
      setStarButtonState(starBtn, shot.starred);
      starBtn.setAttribute("aria-label", shot.starred ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti");
      starBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        shot.starred = !shot.starred;
        await savePolaroidShot(shot);
        // Aggiornamento in-place senza ricostruire l'intera griglia! (BUG-12c)
        cell.classList.toggle("starred", shot.starred);
        starBtn.classList.toggle("active", shot.starred);
        setStarButtonState(starBtn, shot.starred);
        updatePolaroidSelectionUI().catch(() => {});
      });
      cell.appendChild(starBtn);

      const checkBadge = document.createElement("span");
      checkBadge.className = "frame-check-badge";
      checkBadge.style.display = "none";
      cell.appendChild(checkBadge);

      if (shot.savedLocally && p >= 1.0) {
        const badge = document.createElement("span");
        badge.className = "frame-saved-badge";
        badge.textContent = "✓ Salvata";
        cell.appendChild(badge);
      }

      const metaRow = document.createElement("div");
      metaRow.className = "frame-meta-row";
      const numSpan = document.createElement("span");
      numSpan.className = "frame-num";
      numSpan.innerHTML = `${stock.tag}${shot.flash ? ` ${iconSvg("flash", "al-icon-xs")}` : ""}`;
      metaRow.appendChild(numSpan);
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
          if (!polaroidMultiMode) enterPolaroidMultiMode(shot.id);
          else togglePolaroidMultiSelection(shot.id);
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
        if (polaroidMultiMode) togglePolaroidMultiSelection(shot.id);
        else openPolaroidDetail(shot.id).catch(() => {});
      });

      grid.appendChild(cell);
    }
  }

  syncPolaroidMultiCellsInPlace();

  if (developingCells.length > 0) {
    let isGalTicking = false;
    const cleanupBitmaps = async () => {
      for (const item of developingCells) {
        const img = await item.innerImgPromise;
        closeBitmapIfNeeded(img);
      }
    };
    const renderDevelopingCells = async () => {
      if (isGalTicking) return;
      const galView = document.getElementById("view-polaroid-gallery");
      if (!galView || !galView.classList.contains("active")) {
        stopGalleryDevTicker();
        cleanupBitmaps().catch(() => {});
        return;
      }
      isGalTicking = true;
      try {
        let anyStill = false;
        for (const item of developingCells) {
          const prog = getShotDevProgress(item.shot);
          const img = await item.innerImgPromise;
          if (!img) continue;
          const sheetRes = await renderPolaroidSheetCanvas(img, item.stock, item.frameStyle, {
            caption: item.shot.caption || "",
            fontId: item.shot.fontId,
            inkColor: item.shot.inkColor,
            stickers: item.shot.stickers,
            maxSideOverride: 280,
            devProgress: prog
          });
          item.miniCanvas.width = sheetRes.canvas.width;
          item.miniCanvas.height = sheetRes.canvas.height;
          item.miniCanvas.getContext("2d")!.drawImage(sheetRes.canvas, 0, 0);
          sheetRes.canvas.width = 0;
          sheetRes.canvas.height = 0;

          if (prog >= 1.0) {
            item.devBadge.style.display = "none";
            if (!item.shot.devCompleted) {
              item.shot.devCompleted = true;
              await savePolaroidShot(item.shot);
              refreshPolaroidGalleryBadge().catch(() => {});
            }
          } else {
            anyStill = true;
            item.devBadge.textContent = `⏳ ${Math.round(prog * 100)}%`;
          }
        }
        if (!anyStill) {
          stopGalleryDevTicker();
          cleanupBitmaps().catch(() => {});
        }
      } finally {
        isGalTicking = false;
      }
    };
    await renderDevelopingCells();
    if (developingCells.some((it) => getShotDevProgress(it.shot) < 1.0)) {
      galleryDevTicker = setInterval(() => { renderDevelopingCells().catch(() => {}); }, 1200);
    }
  }

  await updatePolaroidSelectionUI();
  host.switchView("view-polaroid-gallery");
}

function layoutPolaroidDetailCanvas(canvas: HTMLCanvasElement | null): void {
  const stage = document.getElementById("polaroidDetailStage");
  if (!stage || !canvas || !canvas.width || !canvas.height) return;
  const availW = Math.max(80, stage.clientWidth - 24);
  const availH = Math.max(80, stage.clientHeight - 24);
  const aspect = canvas.width / canvas.height;
  let dw = availW;
  let dh = dw / aspect;
  if (dh > availH) {
    dh = availH;
    dw = dh * aspect;
  }
  canvas.style.width = `${Math.round(dw)}px`;
  canvas.style.height = `${Math.round(dh)}px`;
}

function updateDetailDevBannerUI(shot: PolaroidShot): void {
  const banner = document.getElementById("polaroidDetailDevBanner");
  const txt = document.getElementById("polaroidDetailDevText");
  if (!banner || !txt) return;
  const p = getShotDevProgress(shot);
  if (p >= 1.0) {
    banner.style.display = "none";
    if (!shot.devCompleted) {
      shot.devCompleted = true;
      savePolaroidShot(shot).catch(() => {});
    }
  } else {
    banner.style.display = "flex";
    txt.textContent = `🧪 Sviluppo... ${formatDevRemainingStr(shot)} (${Math.round(p * 100)}%) • sventola col dito!`;
  }
}

async function runCoalescedDetailPreviewRender(): Promise<void> {
  if ((!activeDetailPreviewImg && !activeDetailInnerImg) || !activePolaroidShot) return;
  if (detailRenderPromise) {
    queuedDetailPreview = true;
    return detailRenderPromise;
  }

  detailRenderPromise = (async () => {
    try {
      do {
        queuedDetailPreview = false;
        const shot = activePolaroidShot;
        const srcImg = activeDetailPreviewImg || activeDetailInnerImg;
        if (!shot || !srcImg) break;
        ensureShotDefaults(shot);
        const stock = getPolaroidStock(shot.stockId);
        const frameStyle = getPolaroidFrameStyle(shot.frameId);
        updateDetailDevBannerUI(shot);

        const res = await renderPolaroidSheetCanvas(srcImg, stock, frameStyle, {
          caption: shot.caption || "",
          fontId: shot.fontId,
          inkColor: shot.inkColor,
          stickers: shot.stickers,
          maxSideOverride: 880,
          selectedStickerIdForUi: selectedStickerId,
          devProgress: getShotDevProgress(shot)
        });

        if (!activePolaroidShot || activePolaroidShot.id !== shot.id) {
          res.canvas.width = 0;
          res.canvas.height = 0;
          break;
        }

        const detailCanvas = document.getElementById("polaroidDetailCanvas") as HTMLCanvasElement | null;
        if (detailCanvas && res.canvas.width > 0) {
          detailCanvas.width = res.canvas.width;
          detailCanvas.height = res.canvas.height;
          detailCanvas.getContext("2d")!.drawImage(res.canvas, 0, 0);
          layoutPolaroidDetailCanvas(detailCanvas);
        }
        res.canvas.width = 0;
        res.canvas.height = 0;
      } while (queuedDetailPreview);
    } finally {
      detailRenderPromise = null;
    }
  })();

  return detailRenderPromise;
}

function schedulePolaroidPreviewRender(): void {
  if (detailPreviewRafPending) return;
  detailPreviewRafPending = true;
  requestAnimationFrame(() => {
    detailPreviewRafPending = false;
    runCoalescedDetailPreviewRender().catch(() => {});
  });
}

async function commitPolaroidEditsToFullRes(
  shot: PolaroidShot,
  explicitInnerImg: HTMLImageElement | null = null
): Promise<PolaroidShot> {
  if (!shot.innerBlob) return shot;
  ensureShotDefaults(shot);
  const innerImg =
    explicitInnerImg ||
    (activePolaroidShot && activePolaroidShot.id === shot.id && activeDetailInnerImg ? activeDetailInnerImg : null) ||
    (await loadImageFromSource(shot.innerBlob));
  const stock = getPolaroidStock(shot.stockId);
  const frameStyle = getPolaroidFrameStyle(shot.frameId);

  const sheetRes = await renderPolaroidFinalSheetBlob(innerImg, stock, frameStyle, {
    caption: shot.caption || "",
    fontId: shot.fontId,
    inkColor: shot.inkColor,
    stickers: shot.stickers
  });
  shot.sheetBlob = sheetRes.blob;
  shot.width = sheetRes.width;
  shot.height = sheetRes.height;

  if (shot.sheetBlob) {
    const sheetImg = await loadFastThumbnailSource(shot.sheetBlob, 360);
    const tCanvas = document.createElement("canvas");
    tCanvas.width = 360;
    tCanvas.height = Math.round(360 / stock.totalRatio);
    tCanvas.getContext("2d")!.drawImage(sheetImg, 0, 0, tCanvas.width, tCanvas.height);
    closeBitmapIfNeeded(sheetImg);
    shot.thumbBlob = await canvasToBlob(tCanvas, "image/jpeg", 0.82);
    tCanvas.width = 0;
    tCanvas.height = 0;
  }

  await savePolaroidShot(shot);
  await host.refreshStorageSummary();
  return shot;
}

function schedulePolaroidEditSave(shot: PolaroidShot, delayMs = 450): void {
  polDetailDirty = true;
  if (polEditSaveTimer !== undefined) clearTimeout(polEditSaveTimer);
  polEditSaveTimer = setTimeout(() => {
    commitPolaroidEditsToFullRes(shot)
      .then(() => {
        if (activePolaroidShot && activePolaroidShot.id === shot.id) polDetailDirty = false;
      })
      .catch(() => {});
  }, delayMs);
}

function syncPolaroidDetailNavArrows(): void {
  const prevBtn = document.getElementById("polaroidPrevBtn") as HTMLButtonElement | null;
  const nextBtn = document.getElementById("polaroidNextBtn") as HTMLButtonElement | null;
  if (!prevBtn || !nextBtn || !activePolaroidDetailId) return;
  const idx = polaroidGalleryShotIds.indexOf(activePolaroidDetailId);
  prevBtn.disabled = idx <= 0;
  nextBtn.disabled = idx < 0 || idx >= polaroidGalleryShotIds.length - 1;
}

function syncPolaroidEditorControlsUI(): void {
  const shot = activePolaroidShot;
  if (!shot) return;
  ensureShotDefaults(shot);

  const stock = getPolaroidStock(shot.stockId);
  const frameStyle = getPolaroidFrameStyle(shot.frameId);
  const posIdx = polaroidGalleryShotIds.indexOf(shot.id);
  const posStr = posIdx >= 0 ? ` (${posIdx + 1}/${polaroidGalleryShotIds.length})` : "";
  const titleEl = document.getElementById("polaroidDetailTitle");
  const metaEl = document.getElementById("polaroidDetailMeta");
  if (titleEl) titleEl.textContent = `${stock.name}${posStr}`;
  if (metaEl) metaEl.textContent = `${frameStyle.name} • ${shot.width && shot.height ? `${shot.width}×${shot.height} px` : "HD"}`;

  syncPolaroidDetailNavArrows();

  const starBtn = document.getElementById("polaroidDetailStarBtn");
  if (starBtn) {
    setStarButtonState(starBtn, shot.starred);
    starBtn.style.backgroundColor = shot.starred ? "#f4b400" : "";
    starBtn.style.color = shot.starred ? "#14120e" : "";
  }

  const captionInput = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
  if (captionInput && document.activeElement !== captionInput) captionInput.value = shot.caption || "";

  const fStrip = document.getElementById("polaroidFontStrip");
  if (fStrip) {
    fStrip.innerHTML = "";
    POLAROID_FONTS.forEach((f) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pol-font-pill" + (shot.fontId === f.id ? " active" : "");
      const sample = document.createElement("span");
      sample.className = "font-sample";
      sample.style.fontFamily = f.css;
      sample.style.fontWeight = f.weight;
      sample.textContent = f.name;
      const sm = document.createElement("small");
      sm.textContent = f.label;
      btn.append(sample, sm);
      btn.addEventListener("click", () => {
        if (!activePolaroidShot) return;
        const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
        if (inp) activePolaroidShot.caption = inp.value || "";
        activePolaroidShot.fontId = f.id;
        syncPolaroidEditorControlsUI();
        schedulePolaroidPreviewRender();
        schedulePolaroidEditSave(activePolaroidShot);
      });
      fStrip.appendChild(btn);
    });
  }

  const iRow = document.getElementById("polaroidInkSwatches");
  if (iRow) {
    iRow.innerHTML = "";
    POLAROID_INK_COLORS.forEach((ink) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.title = ink.name;
      dot.setAttribute("aria-label", `Inchiostro ${ink.name}`);
      dot.className = "pol-ink-dot" + (shot.inkColor === ink.hex ? " active" : "");
      if (ink.hex === null) dot.style.background = `linear-gradient(135deg, ${frameStyle.text} 50%, #e0a13c 50%)`;
      else dot.style.backgroundColor = ink.hex;
      dot.addEventListener("click", () => {
        if (!activePolaroidShot) return;
        const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
        if (inp) activePolaroidShot.caption = inp.value || "";
        activePolaroidShot.inkColor = ink.hex;
        syncPolaroidEditorControlsUI();
        schedulePolaroidPreviewRender();
        schedulePolaroidEditSave(activePolaroidShot);
      });
      iRow.appendChild(dot);
    });
  }

  const sBar = document.getElementById("polaroidSelectedStickerBar");
  const activeSt = shot.stickers.find((s) => s.id === selectedStickerId);
  if (sBar) {
    sBar.style.display = activeSt ? "flex" : "none";
    if (activeSt) {
      const bBtn = document.getElementById("polStickerBorderToggleBtn");
      if (bBtn) {
        bBtn.textContent = activeSt.whiteBorder ? "Bordo Bianco: ON" : "Bordo Bianco: OFF";
        bBtn.classList.toggle("active", !!activeSt.whiteBorder);
      }
    }
  }

  const defBBtn = document.getElementById("polaroidDefaultBorderToggle");
  if (defBBtn) {
    defBBtn.textContent = defaultStickerWhiteBorder ? "Bordo Bianco: ON" : "Bordo Bianco: OFF";
    defBBtn.classList.toggle("active", defaultStickerWhiteBorder);
  }

  const catStrip = document.getElementById("polaroidStickerCatStrip");
  if (catStrip) {
    catStrip.innerHTML = "";
    STICKER_CATEGORIES.forEach((cat) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pol-cat-pill" + (activeStickerCatId === cat.id ? " active" : "");
      b.textContent = cat.name;
      b.addEventListener("click", () => {
        activeStickerCatId = cat.id;
        syncPolaroidEditorControlsUI();
      });
      catStrip.appendChild(b);
    });
  }

  const sGrid = document.getElementById("polaroidStickerGrid");
  if (sGrid) {
    sGrid.innerHTML = "";
    const cat = STICKER_CATEGORIES.find((c) => c.id === activeStickerCatId) ?? STICKER_CATEGORIES[0];
    if (cat.type === "analog") {
      ANALOG_SVG_STICKERS.forEach((st) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pol-sticker-btn";
        b.title = st.label;
        b.innerHTML = st.svg;
        b.addEventListener("click", () => {
          addStickerToActiveShot("analog", st.id, st.defaultBorder ? defaultStickerWhiteBorder : false);
        });
        sGrid.appendChild(b);
      });
    } else if (cat.emojis) {
      cat.emojis.forEach((em) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pol-sticker-btn";
        const code = emojiToTwemojiCode(em);
        const img = document.createElement("img");
        img.alt = em;
        img.src = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${TWEMOJI_VERSION}/assets/svg/${code}.svg`;
        img.onerror = () => {
          b.textContent = "";
          const sp = document.createElement("span");
          sp.textContent = em;
          b.appendChild(sp);
        };
        b.appendChild(img);
        b.addEventListener("click", () => addStickerToActiveShot("emoji", em, defaultStickerWhiteBorder));
        sGrid.appendChild(b);
      });
    }
  }
}

function addStickerToActiveShot(type: "analog" | "emoji", value: string, whiteBorder: boolean): void {
  if (!activePolaroidShot) return;
  ensureShotDefaults(activePolaroidShot);
  const isWashi = type === "analog" && value.startsWith("washi-");
  const newSt: PlacedSticker = {
    id: `st-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    type,
    value,
    whiteBorder,
    x: isWashi ? 0.5 : 0.3 + Math.random() * 0.4,
    y: isWashi ? 0.08 : 0.26 + Math.random() * 0.42,
    scale: isWashi ? 1.25 : 1.0,
    rotation: Math.round((Math.random() - 0.5) * 16)
  };
  activePolaroidShot.stickers.push(newSt);
  selectedStickerId = newSt.id;
  syncPolaroidEditorControlsUI();
  schedulePolaroidPreviewRender();
  schedulePolaroidEditSave(activePolaroidShot);
}

function stopDetailDevTicker(): void {
  if (detailDevTicker !== null) {
    clearInterval(detailDevTicker);
    detailDevTicker = null;
  }
}

async function openPolaroidDetail(shotId: string): Promise<void> {
  stopGalleryDevTicker();
  stopDetailDevTicker();
  stopLivePolMotion();
  if (livePolAnimId !== null) {
    cancelAnimationFrame(livePolAnimId);
    livePolAnimId = null;
  }

  const shots = await getAllPolaroidShots();
  polaroidGalleryShotIds = shots.map((s) => s.id);
  const shot = shots.find((s) => s.id === shotId);
  if (!shot) return;
  ensureShotDefaults(shot);
  activePolaroidShot = shot;
  activePolaroidDetailId = shot.id;
  polDetailDirty = false;
  selectedStickerId = null;

  const srcBlob = shot.innerBlob || shot.sheetBlob;
  activeDetailInnerImg = srcBlob ? await loadImageFromSource(srcBlob) : null;
  activeDetailPreviewImg = activeDetailInnerImg ? buildFastPreviewSource(activeDetailInnerImg, 880) : null;

  const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
  if (inp) inp.value = shot.caption || "";

  document.getElementById("polaroidDevTray")?.classList.remove("open");

  syncPolaroidEditorControlsUI();
  document.getElementById("polaroidDetailModal")?.classList.add("open");
  host.ensureBackGuard();
  await runCoalescedDetailPreviewRender();

  if (getShotDevProgress(shot) < 1.0) {
    detailDevTicker = setInterval(async () => {
      if (!activePolaroidShot || activePolaroidShot.id !== shot.id) {
        stopDetailDevTicker();
        return;
      }
      const p = getShotDevProgress(activePolaroidShot);
      schedulePolaroidPreviewRender();
      if (p >= 1.0) {
        stopDetailDevTicker();
        activePolaroidShot.devCompleted = true;
        await savePolaroidShot(activePolaroidShot);
        refreshPolaroidGalleryBadge().catch(() => {});
      }
    }, 450);
  }
}

async function navigatePolaroidDetail(delta: number): Promise<void> {
  if (!activePolaroidDetailId || !polaroidGalleryShotIds.length) return;
  const idx = polaroidGalleryShotIds.indexOf(activePolaroidDetailId);
  const nextIdx = idx + delta;
  if (idx < 0 || nextIdx < 0 || nextIdx >= polaroidGalleryShotIds.length) return;

  if (polEditSaveTimer !== undefined) clearTimeout(polEditSaveTimer);
  if (polDetailDirty && activePolaroidShot) {
    const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
    if (inp) activePolaroidShot.caption = inp.value || "";
    await commitPolaroidEditsToFullRes(activePolaroidShot, activeDetailInnerImg);
    polDetailDirty = false;
  }
  await openPolaroidDetail(polaroidGalleryShotIds[nextIdx]);
}

export async function closePolaroidDetailModal(): Promise<void> {
  if (polEditSaveTimer !== undefined) clearTimeout(polEditSaveTimer);
  stopDetailDevTicker();
  queuedDetailPreview = false;

  const shotToCommit = activePolaroidShot;
  const innerToCommit = activeDetailInnerImg;
  const shouldCommit = polDetailDirty && !!shotToCommit;
  if (shotToCommit) {
    const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
    if (inp) shotToCommit.caption = inp.value || "";
  }

  selectedStickerId = null;
  activePolaroidShot = null;
  activePolaroidDetailId = null;
  activeDetailInnerImg = null;
  activeDetailPreviewImg = null;
  polDetailDirty = false;
  document.getElementById("polaroidDetailModal")?.classList.remove("open");

  if (shouldCommit && shotToCommit) {
    await commitPolaroidEditsToFullRes(shotToCommit, innerToCommit);
  } else if (shotToCommit) {
    await savePolaroidShot(shotToCommit);
  }

  await refreshPolaroidGalleryBadge();
  if (document.getElementById("view-polaroid-gallery")?.classList.contains("active")) {
    await openPolaroidGallery();
  }
}

/* --- Condivisione WhatsApp --- */
let pendingShareShotId: string | null = null;
let pendingShareReadyShot: PolaroidShot | null = null;
let pendingSharePdfBlob: Blob | null = null;
let pendingSharePrepPromise: Promise<PolaroidShot | null> | null = null;

function setShareModalBusy(busy: boolean, statusText?: string): void {
  const modal = document.getElementById("polaroidShareModal");
  if (!modal) return;
  const subEl = modal.querySelector(".pol-share-sub");
  if (subEl && statusText) subEl.textContent = statusText;
  ["polaroidShareAsPhotoBtn", "polaroidShareAsDocBtn", "polaroidShareSaveJpgBtn"].forEach((id) => {
    const b = document.getElementById(id) as HTMLButtonElement | null;
    if (b) b.disabled = busy;
  });
}

function openPolaroidShareModal(shotId: string): void {
  pendingShareShotId = shotId;
  pendingShareReadyShot = null;
  pendingSharePdfBlob = null;

  document.getElementById("polaroidShareModal")?.classList.add("open");
  host.ensureBackGuard();
  setShareModalBusy(false, "Scegli come inviare la Polaroid (con dedica e sticker inclusi):");

  const fastShot =
    activePolaroidShot && activePolaroidShot.id === shotId
      ? activePolaroidShot
      : livePolActiveShot && livePolActiveShot.id === shotId
        ? livePolActiveShot
        : null;

  const needsRebuild =
    !fastShot ||
    !fastShot.sheetBlob ||
    !fastShot.devCompleted ||
    (activePolaroidShot?.id === shotId && polDetailDirty);

  if (!needsRebuild && fastShot?.sheetBlob) {
    pendingShareReadyShot = fastShot;
    pendingSharePrepPromise = buildSingleImagePdfBlob(fastShot.sheetBlob, fastShot.width || 1800, fastShot.height || 2186)
      .then((pdf) => {
        if (pendingShareShotId === shotId) pendingSharePdfBlob = pdf;
        return fastShot;
      })
      .catch(() => fastShot);
    return;
  }

  setShareModalBusy(false, "⏳ Preparazione file HD in corso...");
  pendingSharePrepPromise = (async () => {
    const shot = fastShot || (await getAllPolaroidShots()).find((s) => s.id === shotId) || null;
    if (!shot) return null;
    if (!shot.devCompleted || !shot.sheetBlob || (activePolaroidShot?.id === shot.id && polDetailDirty)) {
      shot.devCompleted = true;
      await commitPolaroidEditsToFullRes(shot);
      if (activePolaroidShot?.id === shot.id) polDetailDirty = false;
    }
    if (pendingShareShotId !== shotId) return shot;
    pendingShareReadyShot = shot;
    if (shot.sheetBlob) {
      pendingSharePdfBlob = await buildSingleImagePdfBlob(shot.sheetBlob, shot.width || 1800, shot.height || 2186);
    }
    if (pendingShareShotId === shotId) setShareModalBusy(false, "✓ Pronto! Scegli come inviare la Polaroid:");
    return shot;
  })().catch(() => null);
}

export function closePolaroidShareModal(): void {
  setShareModalBusy(false, "Scegli come inviare la Polaroid (con dedica e sticker inclusi):");
  document.getElementById("polaroidShareModal")?.classList.remove("open");
  pendingShareShotId = null;
}

async function sharePolaroidWithMode(mode: "photo-jpg" | "doc-pdf" | "save-jpg"): Promise<void> {
  setShareModalBusy(
    true,
    mode === "doc-pdf"
      ? "⏳ Generazione PDF e apertura WhatsApp..."
      : mode === "save-jpg"
        ? "⏳ Salvataggio JPG..."
        : "⏳ Invio su WhatsApp..."
  );

  let shot = pendingShareReadyShot;
  let pdfBlob = pendingSharePdfBlob;
  if (!shot || !shot.sheetBlob || (mode === "doc-pdf" && !pdfBlob)) {
    if (pendingSharePrepPromise) {
      shot = await pendingSharePrepPromise;
      pdfBlob = pendingSharePdfBlob;
    }
  }
  if (!shot?.sheetBlob) {
    setShareModalBusy(false, "Impossibile preparare l'immagine.");
    showToast("Impossibile preparare la Polaroid.", { tone: "error" });
    return;
  }

  const stock = getPolaroidStock(shot.stockId);
  const baseName = `polaroid-${stock.id}-${Date.now().toString().slice(-4)}`;

  if (mode === "save-jpg") {
    downloadSingleBlob(shot.sheetBlob, `${baseName}.jpg`);
    shot.savedLocally = true;
    closePolaroidShareModal();
    savePolaroidShot(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => {});
    showToast("Polaroid salvata in JPG!", { tone: "ok" });
    return;
  }

  const fileToShare = mode === "doc-pdf"
    ? new File([pdfBlob || (await buildSingleImagePdfBlob(shot.sheetBlob, shot.width || 1800, shot.height || 2186))], `${baseName}-HD.pdf`, { type: "application/pdf" })
    : new File([shot.sheetBlob], `${baseName}.jpg`, { type: "image/jpeg" });

  try {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [fileToShare] })) {
      await nav.share({ files: [fileToShare] });
      closePolaroidShareModal();
      shot.savedLocally = true;
      savePolaroidShot(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => {});
      return;
    }
  } catch (err) {
    const eName = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
    if (eName === "AbortError") {
      closePolaroidShareModal();
      return;
    }
    if (eName === "NotAllowedError") {
      setShareModalBusy(false, "✓ File HD pronto! Tocca di nuovo per aprire WhatsApp.");
      return;
    }
  }

  closePolaroidShareModal();
  downloadSingleBlob(fileToShare, fileToShare.name);
  shot.savedLocally = true;
  savePolaroidShot(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => {});
  const waText = encodeURIComponent(shot.caption ? `📸 ${shot.caption}` : "📸 Guarda questa Polaroid!");
  const openWa = await showConfirm(
    "File scaricato sul dispositivo",
    "Vuoi aprire subito WhatsApp per allegare il file appena scaricato?",
    { confirmText: "Apri WhatsApp", cancelText: "Chiudi" }
  );
  if (openWa) window.open(`https://wa.me/?text=${waText}`, "_blank", "noopener,noreferrer");
}

async function exportPolaroidBatch(shotsToExport: PolaroidShot[], zipName: string): Promise<void> {
  if (!shotsToExport.length) {
    showToast("Metti prima la stellina ★ su almeno una Polaroid.", { tone: "warn" });
    return;
  }
  showBusy("Esportazione Polaroid HD", "Preparazione immagini...", 5);
  try {
    const items: Array<{ name: string; blob: Blob }> = [];
    for (let i = 0; i < shotsToExport.length; i++) {
      const s = shotsToExport[i];
      const stock = getPolaroidStock(s.stockId);
      if (s.sheetBlob) {
        items.push({ name: `polaroid-${stock.id}-${String(i + 1).padStart(2, "0")}.jpg`, blob: s.sheetBlob });
        s.savedLocally = true;
        await savePolaroidShot(s);
      }
      updateBusy(`Raccolta ${i + 1}/${shotsToExport.length}...`, Math.round(((i + 1) / shotsToExport.length) * 50));
    }
    await downloadImagesBatch(items, zipName, (cur, tot) => {
      updateBusy(`Creazione ZIP ${cur}/${tot}...`, 50 + Math.round((cur / tot) * 50));
    });
    await refreshPolaroidGalleryBadge();
    await host.refreshStorageSummary();
    if (document.getElementById("view-polaroid-gallery")?.classList.contains("active")) {
      await openPolaroidGallery();
    }
    showToast(`${items.length} Polaroid esportate!`, { tone: "ok" });
  } finally {
    hideBusy();
  }
}

/* --- Hit-test ruotato & Pinch-to-Zoom/Rotate sticker (UX-06) --- */
function hitTestSticker(shot: PolaroidShot, nx: number, ny: number, canvasAspect: number): PlacedSticker | null {
  for (let i = shot.stickers.length - 1; i >= 0; i--) {
    const st = shot.stickers[i];
    const dx = (nx - st.x) * canvasAspect;
    const dy = ny - st.y;
    const rad = -((st.rotation || 0) * Math.PI) / 180;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    const isWashi = st.type === "analog" && st.value.startsWith("washi-");
    const sizeNorm = 0.22 * (st.scale || 1.0) * canvasAspect;
    const halfW = isWashi ? sizeNorm * 0.52 : sizeNorm * 0.46;
    const halfH = isWashi ? sizeNorm * 0.24 : sizeNorm * 0.46;
    if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) return st;
  }
  return null;
}

export function initPolaroidModule(callbacks: PolaroidHost): void {
  host = callbacks;
  updatePolaroidUI();

  const pOn = (id: string, ev: string, fn: EventListener) => {
    document.getElementById(id)?.addEventListener(ev, fn);
  };

  pOn("polaroidExitBtn", "click", async () => {
    clearPolaroidMxState(true);
    await stopCamera();
    stopGalleryDevTicker();
    stopLivePolMotion();
    if (livePolAnimId !== null) {
      cancelAnimationFrame(livePolAnimId);
      livePolAnimId = null;
    }
    if (livePolActiveShot) await savePolaroidShot(livePolActiveShot);
    polaroidCapturing = false;
    await waitPolaroidSaveQueue();
    host.refreshHomeStatus();
    await host.refreshStorageSummary();
    host.switchView("view-home");
  });

  pOn("polaroidMxBtn", "click", () => {
    if (polaroidCapturing) return;
    if (!polMxMode) {
      polMxMode = true;
      playLockedShutterTick();
      updatePolaroidMxUI();
      showToast("Polaroid MX attivo: la carta uscirà al 2° scatto.", { tone: "info" });
      return;
    }
    const hadPending = !!polMxFirstCanvas;
    clearPolaroidMxState(true);
    playLockedShutterTick();
    if (hadPending) showToast("Prima esposizione MX scartata.", { tone: "info" });
  });

  pOn("polaroidOpenGalleryBtn", "click", async () => {
    if (polaroidCapturing) return;
    await stopCamera();
    stopLivePolMotion();
    if (livePolActiveShot) savePolaroidShot(livePolActiveShot).catch(() => {});
    polaroidMultiMode = false;
    polaroidSelectedIds.clear();
    await openPolaroidGallery("view-polaroid");
  });

  pOn("polaroidGalleryBackCamBtn", "click", () => {
    stopGalleryDevTicker();
    exitPolaroidMultiMode();
    if (polaroidGalleryOrigin === "view-home") {
      host.refreshHomeStatus();
      host.refreshStorageSummary().catch(() => {});
      host.switchView("view-home");
    } else {
      enterPolaroidMode();
    }
  });

  pOn("polaroidGalleryHomeBtn", "click", () => {
    stopGalleryDevTicker();
    exitPolaroidMultiMode();
    host.refreshHomeStatus();
    host.refreshStorageSummary().catch(() => {});
    host.switchView("view-home");
  });

  pOn("polaroidGalleryTrashBtn", "click", () => {
    if (polaroidGalleryShotIds.length) enterPolaroidMultiMode();
  });
  pOn("polaroidMultiCancelBtn", "click", exitPolaroidMultiMode);
  pOn("polaroidMultiSelectAllBtn", "click", () => {
    if (polaroidSelectedIds.size === polaroidGalleryShotIds.length) polaroidSelectedIds.clear();
    else polaroidGalleryShotIds.forEach((id) => polaroidSelectedIds.add(id));
    syncPolaroidMultiCellsInPlace();
  });

  pOn("polaroidMultiSaveBtn", "click", async () => {
    if (!polaroidSelectedIds.size) return;
    const shots = await getAllPolaroidShots();
    const chosen = shots.filter((s) => polaroidSelectedIds.has(s.id));
    exitPolaroidMultiMode();
    await exportPolaroidBatch(chosen, "polaroid-selezionate.zip");
  });

  pOn("polaroidMultiDeleteBtn", "click", async () => {
    const cnt = polaroidSelectedIds.size;
    if (!cnt) return;
    const ok = await showConfirm("Elimina Polaroid", `Eliminare definitivamente ${cnt} Polaroid dalla memoria?`, {
      confirmText: "Elimina",
      danger: true
    });
    if (!ok) return;
    for (const id of Array.from(polaroidSelectedIds)) await deletePolaroidShot(id);
    exitPolaroidMultiMode();
    await refreshPolaroidGalleryBadge();
    await host.refreshStorageSummary();
    await openPolaroidGallery();
  });

  pOn("polaroidThirdsToggleBtn", "click", () => toggleThirdsVisible());
  pOn("polaroidLdMinus", "click", () => {
    polaroidLdEV = Math.max(-1.5, +(polaroidLdEV - 0.5).toFixed(1));
    updatePolaroidUI();
  });
  pOn("polaroidLdPlus", "click", () => {
    polaroidLdEV = Math.min(1.5, +(polaroidLdEV + 0.5).toFixed(1));
    updatePolaroidUI();
  });

  pOn("polaroidFlashBtn", "click", () => {
    const fCap = getActiveFlashCapability();
    if (getMediaStream() && !fCap.available) {
      polaroidFlashEnabled = false;
      updatePolaroidUI();
      showToast("Flash hardware non disponibile su questa lente posteriore.", { tone: "warn" });
      return;
    }
    polaroidFlashEnabled = !polaroidFlashEnabled;
    updatePolaroidUI();
  });

  pOn("polaroidSwitchCamBtn", "click", () => {
    if (polaroidCapturing || isRestartingCamera()) return;
    toggleFacingMode();
    startPolaroidCameraStream().catch(() => {});
  });

  pOn("polaroidPackBtn", "click", () => {
    updatePolaroidUI();
    document.getElementById("polaroidPackModal")?.classList.add("open");
    host.ensureBackGuard();
  });
  pOn("polaroidPackCloseBtn", "click", () => document.getElementById("polaroidPackModal")?.classList.remove("open"));
  pOn("polaroidPackModal", "click", (e) => {
    if ((e.target as HTMLElement)?.id === "polaroidPackModal") {
      document.getElementById("polaroidPackModal")?.classList.remove("open");
    }
  });

  pOn("polaroidCloseTrayBtn", "click", async () => {
    if (livePolAnimId !== null) cancelAnimationFrame(livePolAnimId);
    livePolAnimId = null;
    stopLivePolMotion();
    if (livePolActiveShot) await savePolaroidShot(livePolActiveShot);
    document.getElementById("polaroidDevTray")?.classList.remove("open");
    refreshPolaroidGalleryBadge().catch(() => {});
  });
  pOn("polaroidSkipDevBtn", "click", () => { livePolForceFinish?.(); });
  pOn("polaroidOpenEjectedBtn", "click", async () => {
    if (livePolActiveShot) {
      await savePolaroidShot(livePolActiveShot);
      await openPolaroidDetail(livePolActiveShot.id);
    }
  });
  pOn("polaroidEjectWhatsappBtn", "click", () => {
    if (livePolActiveShot) openPolaroidShareModal(livePolActiveShot.id);
  });

  pOn("polaroidDetailCompleteDevBtn", "click", async () => {
    if (!activePolaroidShot) return;
    activePolaroidShot.devCompleted = true;
    polDetailDirty = true;
    stopDetailDevTicker();
    const banner = document.getElementById("polaroidDetailDevBanner");
    if (banner) banner.style.display = "none";
    queuedDetailPreview = true;
    await runCoalescedDetailPreviewRender();
    await savePolaroidShot(activePolaroidShot);
    refreshPolaroidGalleryBadge().catch(() => {});
  });

  pOn("polaroidShutterBtn", "click", async () => {
    if (polaroidCapturing) return;
    if (isRestartingCamera()) await withTimeout(getCameraRestartPromise(), 1500, undefined);

    const video = document.getElementById("polaroidVideo") as HTMLVideoElement | null;
    if (!getMediaStream() || !video || video.readyState < 2 || video.videoWidth === 0) {
      showToast("Fotocamera non pronta: tocca 'Modelli' per caricare una foto.", { tone: "warn" });
      return;
    }

    // Richiesta permessi giroscopio/motion su iOS 13+ al gesto dell'utente
    const DM = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DM?.requestPermission === "function") {
      DM.requestPermission().catch(() => {});
    }
    const DO = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DO?.requestPermission === "function") {
      DO.requestPermission().catch(() => {});
    }

    polaroidCapturing = true;
    const useFlash = polaroidFlashEnabled && getActiveFlashCapability().available;
    const curtain = document.getElementById("polaroidCurtain");

    try {
      const stock = getPolaroidStock();
      const isMxFirstShot = polMxMode && !polMxFirstCanvas;
      const isMxSecondShot = polMxMode && !!polMxFirstCanvas;
      const { canvas: capCanvas, hardwareFlashFired } = await captureFrameWithSyncedFlash(video, stock.imgRatio, {
        useFlash,
        maxLongSide: 2400,
        curtainEl: curtain,
        curtainMinMs: 110,
        restartStreamFn: startPolaroidCameraStream,
        onShutterFire: () => {
          if (isMxFirstShot) playLockedShutterTick();
          else if (!isMxSecondShot) playPolaroidEjectSound(useFlash);
        }
      });
      if (!capCanvas) return;
      if (await handlePolaroidMxCapture(capCanvas, hardwareFlashFired, false)) return;
      await waitPaint();
      captureAndDevelopPolaroidInstant(capCanvas, hardwareFlashFired);
    } finally {
      polaroidCapturing = false;
    }
  });

  pOn("polaroidGalleryInput", "change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const img = await loadImageFromSource(file);
      document.getElementById("polaroidPackModal")?.classList.remove("open");
      const stock = getPolaroidStock();
      const c = drawCroppedToCanvas(img, img.naturalWidth, img.naturalHeight, stock.imgRatio, false, 3072);
      if (await handlePolaroidMxCapture(c, false, true)) return;
      playPolaroidEjectSound(false);
      captureAndDevelopPolaroidInstant(c, false);
    } catch {
      showToast("Impossibile caricare l'immagine selezionata.", { tone: "error" });
    }
  });

  pOn("polaroidSelectAllBtn", "click", async () => {
    const shots = await getAllPolaroidShots();
    if (!shots.length) return;
    const allStarred = shots.every((s) => s.starred);
    for (const s of shots) {
      s.starred = !allStarred;
      await savePolaroidShot(s);
    }
    await openPolaroidGallery();
  });
  pOn("polaroidSaveSelectedBtn", "click", async () => {
    const shots = await getAllPolaroidShots();
    await exportPolaroidBatch(shots.filter((s) => s.starred), "polaroid-scelte.zip");
  });
  pOn("polaroidSaveAllBtn", "click", async () => {
    await exportPolaroidBatch(await getAllPolaroidShots(), "polaroid-tutte.zip");
  });

  pOn("polaroidDetailCloseBtn", "click", () => { closePolaroidDetailModal().catch(() => {}); });
  pOn("polaroidPrevBtn", "click", () => { navigatePolaroidDetail(-1).catch(() => {}); });
  pOn("polaroidNextBtn", "click", () => { navigatePolaroidDetail(1).catch(() => {}); });

  pOn("polaroidDetailWhatsappBtn", "click", () => {
    if (!activePolaroidDetailId) return;
    if (activePolaroidShot) {
      const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
      if (inp && inp.value !== activePolaroidShot.caption) {
        activePolaroidShot.caption = inp.value || "";
        polDetailDirty = true;
      }
    }
    openPolaroidShareModal(activePolaroidDetailId);
  });

  pOn("polaroidShareCloseBtn", "click", closePolaroidShareModal);
  pOn("polaroidShareModal", "click", (e) => {
    if ((e.target as HTMLElement)?.id === "polaroidShareModal") closePolaroidShareModal();
  });
  pOn("polaroidShareAsPhotoBtn", "click", () => { sharePolaroidWithMode("photo-jpg").catch(() => {}); });
  pOn("polaroidShareAsDocBtn", "click", () => { sharePolaroidWithMode("doc-pdf").catch(() => {}); });
  pOn("polaroidShareSaveJpgBtn", "click", () => { sharePolaroidWithMode("save-jpg").catch(() => {}); });

  document.querySelectorAll<HTMLElement>(".pol-editor-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".pol-editor-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".pol-editor-body").forEach((b) => b.classList.remove("active"));
      tab.classList.add("active");
      const targetId = tab.dataset.polTab;
      if (targetId) document.getElementById(targetId)?.classList.add("active");
    });
  });

  pOn("polaroidDetailStarBtn", "click", async () => {
    if (!activePolaroidShot) return;
    activePolaroidShot.starred = !activePolaroidShot.starred;
    await savePolaroidShot(activePolaroidShot);
    syncPolaroidEditorControlsUI();
  });

  pOn("polaroidCaptionInput", "input", (e) => {
    if (!activePolaroidShot) return;
    activePolaroidShot.caption = (e.target as HTMLInputElement).value || "";
    schedulePolaroidPreviewRender();
    // Throttling più ampio (1200ms) mentre l'utente digita una frase (BUG-17b)
    schedulePolaroidEditSave(activePolaroidShot, 1200);
  });

  pOn("polaroidApplyCaptionBtn", "click", async () => {
    if (!activePolaroidShot) return;
    const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
    if (inp) {
      activePolaroidShot.caption = inp.value || "";
      inp.blur();
    }
    await commitPolaroidEditsToFullRes(activePolaroidShot);
    polDetailDirty = false;
    await runCoalescedDetailPreviewRender();
    syncPolaroidEditorControlsUI();
    showToast("Dedica salvata!", { tone: "ok", durationMs: 1800 });
  });

  pOn("polaroidDefaultBorderToggle", "click", () => {
    defaultStickerWhiteBorder = !defaultStickerWhiteBorder;
    syncPolaroidEditorControlsUI();
  });

  pOn("polaroidAddCustomEmojiBtn", "click", () => {
    const inp = document.getElementById("polaroidCustomEmojiInput") as HTMLInputElement | null;
    const val = (inp?.value || "").trim();
    if (!val) return;
    addStickerToActiveShot("emoji", Array.from(val).slice(0, 4).join(""), defaultStickerWhiteBorder);
    if (inp) inp.value = "";
  });

  const mutateSelectedSticker = (fn: (st: PlacedSticker, shot: PolaroidShot) => void) => {
    if (!activePolaroidShot || !selectedStickerId) return;
    ensureShotDefaults(activePolaroidShot);
    const st = activePolaroidShot.stickers.find((s) => s.id === selectedStickerId);
    if (!st) return;
    fn(st, activePolaroidShot);
    syncPolaroidEditorControlsUI();
    schedulePolaroidPreviewRender();
    schedulePolaroidEditSave(activePolaroidShot);
  };

  pOn("polStickerBorderToggleBtn", "click", () => mutateSelectedSticker((st) => { st.whiteBorder = !st.whiteBorder; }));
  pOn("polStickerSmallerBtn", "click", () => mutateSelectedSticker((st) => { st.scale = Math.max(0.35, +(st.scale - 0.15).toFixed(2)); }));
  pOn("polStickerBiggerBtn", "click", () => mutateSelectedSticker((st) => { st.scale = Math.min(2.6, +(st.scale + 0.15).toFixed(2)); }));
  pOn("polStickerRotLeftBtn", "click", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) - 12; }));
  pOn("polStickerRotRightBtn", "click", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) + 12; }));
  pOn("polStickerDeleteBtn", "click", () => mutateSelectedSticker((_, shot) => {
    shot.stickers = shot.stickers.filter((s) => s.id !== selectedStickerId);
    selectedStickerId = null;
  }));

  /* --- Interazione Canvas: Drag + Pinch/Rotate 2 dita su sticker + Swipe + Wave --- */
  const dCanvas = document.getElementById("polaroidDetailCanvas") as HTMLCanvasElement | null;
  const dStage = document.getElementById("polaroidDetailStage");
  const activePtrs = new Map<number, { x: number; y: number }>();
  let stickerDrag = { active: false, stickerId: null as string | null, offsetX: 0, offsetY: 0 };
  let stickerPinch = { active: false, startDist: 0, startAngle: 0, startScale: 1, startRot: 0 };
  let detailWaveLastX: number | null = null;
  let detailLastVib = 0;
  let detailSwipe = { active: false, startX: 0, startY: 0 };

  if (dStage) {
    dStage.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button") || e.target === dCanvas) return;
      detailSwipe = { active: true, startX: e.clientX, startY: e.clientY };
    });
    dStage.addEventListener("pointerup", (e) => {
      if (!detailSwipe.active) return;
      detailSwipe.active = false;
      const dx = e.clientX - detailSwipe.startX;
      const dy = e.clientY - detailSwipe.startY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        navigatePolaroidDetail(dx < 0 ? 1 : -1).catch(() => {});
      }
    });
    dStage.addEventListener("pointercancel", () => { detailSwipe.active = false; });
  }

  if (dCanvas) {
    dCanvas.addEventListener("pointerdown", (e) => {
      if (!activePolaroidShot) return;
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePtrs.size === 2 && selectedStickerId) {
        const st = activePolaroidShot.stickers.find((s) => s.id === selectedStickerId);
        const pts = Array.from(activePtrs.values());
        if (st && pts.length === 2) {
          stickerDrag.active = false;
          stickerPinch = {
            active: true,
            startDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
            startAngle: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x),
            startScale: st.scale || 1,
            startRot: st.rotation || 0
          };
          e.preventDefault();
          return;
        }
      }

      ensureShotDefaults(activePolaroidShot);
      detailWaveLastX = e.clientX;
      detailSwipe = { active: false, startX: e.clientX, startY: e.clientY };

      const rect = dCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
      const hit = hitTestSticker(activePolaroidShot, nx, ny, rect.width / Math.max(1, rect.height));

      if (hit) {
        e.preventDefault();
        selectedStickerId = hit.id;
        stickerDrag = { active: true, stickerId: hit.id, offsetX: nx - hit.x, offsetY: ny - hit.y };
        try { dCanvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        syncPolaroidEditorControlsUI();
        schedulePolaroidPreviewRender();
      } else {
        const hadSelected = !!selectedStickerId;
        selectedStickerId = null;
        stickerDrag.active = false;
        if (activePolaroidShot.devCompleted) detailSwipe = { active: true, startX: e.clientX, startY: e.clientY };
        if (hadSelected) {
          syncPolaroidEditorControlsUI();
          schedulePolaroidPreviewRender();
        }
      }
    });

    dCanvas.addEventListener("pointermove", (e) => {
      if (!activePolaroidShot) return;
      if (activePtrs.has(e.pointerId)) activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (stickerPinch.active && activePtrs.size === 2 && selectedStickerId) {
        const st = activePolaroidShot.stickers.find((s) => s.id === selectedStickerId);
        const pts = Array.from(activePtrs.values());
        if (st && stickerPinch.startDist > 10) {
          e.preventDefault();
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const ang = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
          st.scale = Math.max(0.35, Math.min(2.6, +(stickerPinch.startScale * (dist / stickerPinch.startDist)).toFixed(2)));
          st.rotation = Math.round(stickerPinch.startRot + ((ang - stickerPinch.startAngle) * 180) / Math.PI);
          schedulePolaroidPreviewRender();
        }
        return;
      }

      if (stickerDrag.active && stickerDrag.stickerId) {
        const st = activePolaroidShot.stickers.find((s) => s.id === stickerDrag.stickerId);
        if (!st) return;
        e.preventDefault();
        const rect = dCanvas.getBoundingClientRect();
        st.x = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width - stickerDrag.offsetX));
        st.y = Math.max(0.04, Math.min(0.96, (e.clientY - rect.top) / rect.height - stickerDrag.offsetY));
        schedulePolaroidPreviewRender();
        return;
      }

      if (!activePolaroidShot.devCompleted && detailWaveLastX !== null) {
        const dx = Math.abs(e.clientX - detailWaveLastX);
        if (dx > 10) {
          applyWaveBoostToShot(activePolaroidShot, Math.min(165, dx * 2.6));
          const now = performance.now();
          if (now - detailLastVib > 140) {
            vibrateLight(6);
            detailLastVib = now;
          }
          schedulePolaroidPreviewRender();
        }
        detailWaveLastX = e.clientX;
      }
    });

    const endPtr = (e: PointerEvent) => {
      activePtrs.delete(e.pointerId);
      detailWaveLastX = null;
      if (stickerPinch.active && activePtrs.size < 2) {
        stickerPinch.active = false;
        if (activePolaroidShot) schedulePolaroidEditSave(activePolaroidShot);
        return;
      }
      if (stickerDrag.active) {
        stickerDrag.active = false;
        if (activePolaroidShot) schedulePolaroidEditSave(activePolaroidShot);
        return;
      }
      if (activePolaroidShot && !activePolaroidShot.devCompleted) {
        savePolaroidShot(activePolaroidShot).catch(() => {});
        return;
      }
      if (detailSwipe.active) {
        detailSwipe.active = false;
        const dx = e.clientX - detailSwipe.startX;
        const dy = e.clientY - detailSwipe.startY;
        if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          navigatePolaroidDetail(dx < 0 ? 1 : -1).catch(() => {});
        }
      }
    };
    dCanvas.addEventListener("pointerup", endPtr);
    dCanvas.addEventListener("pointercancel", (e) => {
      activePtrs.delete(e.pointerId);
      detailWaveLastX = null;
      detailSwipe.active = false;
      stickerPinch.active = false;
      if (stickerDrag.active) {
        stickerDrag.active = false;
        if (activePolaroidShot) schedulePolaroidEditSave(activePolaroidShot);
      }
    });
  }

  pOn("polaroidDetailSaveBtn", "click", async () => {
    if (!activePolaroidShot) return;
    activePolaroidShot.devCompleted = true;
    stopDetailDevTicker();
    const inp = document.getElementById("polaroidCaptionInput") as HTMLInputElement | null;
    if (inp) activePolaroidShot.caption = inp.value || "";
    await commitPolaroidEditsToFullRes(activePolaroidShot);
    polDetailDirty = false;
    await exportPolaroidBatch([activePolaroidShot], "polaroid-hd.zip");
    syncPolaroidEditorControlsUI();
  });

  pOn("polaroidDeleteShotBtn", "click", async () => {
    if (!activePolaroidDetailId) return;
    const ok = await showConfirm("Elimina Polaroid", "Eliminare definitivamente questa Polaroid dalla memoria?", {
      confirmText: "Elimina",
      danger: true
    });
    if (!ok) return;
    const idToDel = activePolaroidDetailId;
    const oldIdx = polaroidGalleryShotIds.indexOf(idToDel);
    stopDetailDevTicker();
    await deletePolaroidShot(idToDel);
    await refreshPolaroidGalleryBadge();
    await host.refreshStorageSummary();

    if (polaroidGalleryShotIds.length > 0) {
      await openPolaroidDetail(polaroidGalleryShotIds[Math.min(oldIdx, polaroidGalleryShotIds.length - 1)]);
      return;
    }
    activePolaroidShot = null;
    activePolaroidDetailId = null;
    selectedStickerId = null;
    activeDetailInnerImg = null;
    activeDetailPreviewImg = null;
    polDetailDirty = false;
    document.getElementById("polaroidDetailModal")?.classList.remove("open");
    if (document.getElementById("view-polaroid-gallery")?.classList.contains("active")) {
      await openPolaroidGallery();
    }
  });

  window.addEventListener("resize", () => {
    if (document.getElementById("polaroidDetailModal")?.classList.contains("open")) {
      layoutPolaroidDetailCanvas(document.getElementById("polaroidDetailCanvas") as HTMLCanvasElement | null);
    }
  });
}
