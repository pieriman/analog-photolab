/* =========================================================
   PRO-SIMULATOR.TS — GRANA Reflex 35mm Full Frame (36×24 mm)
   - LIVE CAMERA: solo camera posteriore, esposimetro lineare sRGB,
     ghièra XL zigrinata, AF/MF + Focus Peaking, scatto digitale pulito
     (zero filtri film, zero salvataggio su IndexedDB).
   - DIDATTICA: modello ottico lente sottile 35mm FF (CoC = 0.030 mm),
     14–600 mm, 10 preset luce, filtri ND/CPL/UV, WB, profilo Log/Std,
     schema laterale SVG trascinabile e mirino live SVG/CSS.
   - Zero librerie esterne, 100% offline.
   ========================================================= */

import type { ViewId } from "./types";
import {
  playDarkroomTick,
  playShutterSound,
  syncMuteButtons,
  vibrateLight
} from "./audio";
import {
  applyHyperfocal1mConstraint,
  getCameraSessionSeq,
  getFacingMode,
  getMediaStream,
  openBestCameraStream,
  setFacingMode,
  stopCamera,
  syncViewfinderAspectFromVideo
} from "./camera";
import { showToast } from "./ui";
import { canvasToBlob, capDimsForSafeCanvas, downloadSingleBlob, onId, withTimeout } from "./utils";

export interface ProSimHost {
  switchView: (viewId: ViewId) => void;
  ensureBackGuard: () => void;
  refreshHomeStatus: () => void;
}

type ProMode = "M" | "A" | "S" | "P";
type FocusMode = "AF" | "MF";
type ProTab = "live" | "didactic";
type ActiveDial = "aperture" | "shutter" | "iso" | "ev" | "focus";
type UnitSystem = "metric" | "imperial";
type SubjectType = "person" | "desk" | "house";
type PictureProfile = "standard" | "log";
type WbMode = "auto" | "fixed";

interface LightingPreset {
  id: string;
  label: string;
  ev: number;
  kelvin: number;
  skyTop: string;
  skyBottom: string;
  ground: string;
  disco?: boolean;
  nightLights?: boolean;
}

interface NdFilterDef {
  id: string;
  label: string;
  stops: number;
}

interface SharedExposureState {
  mode: ProMode;
  apertureIdx: number;
  shutterIdx: number;
  isoIdx: number;
  evCompIdx: number;
  focusMode: FocusMode;
  focusDistanceM: number;
}

interface DidacticState {
  focalMm: number;
  variableApertureZoom: boolean;
  subjectDistanceM: number;
  bgDistanceM: number;
  cameraOffsetM: number;
  cameraHeightM: number;
  subjectType: SubjectType;
  macroMode: boolean;
  units: UnitSystem;
  lightingId: string;
  lightIntensityOffset: number;
  lightKelvin: number;
  profile: PictureProfile;
  wbMode: WbMode;
  wbKelvin: number;
  ndFilterId: string;
  vndStops: number;
  cplEnabled: boolean;
  uvEnabled: boolean;
  showMotionSubject: boolean;
  panX: number;
  panY: number;
}

const SENSOR_WIDTH_MM = 36;
const SENSOR_HEIGHT_MM = 24;
const COC_MM = 0.030;
const DIFFRACTION_LIMIT_N = COC_MM / 0.001342; // ≈ f/22.35

const APERTURES: readonly number[] = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];

const SHUTTERS: readonly number[] = [
  1 / 8000, 1 / 4000, 1 / 2000, 1 / 1000, 1 / 500, 1 / 250, 1 / 125,
  1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 15, 30
];

const ISOS: readonly number[] = [
  50, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200
];

const EV_STEPS: readonly number[] = [
  -3.0, -2.7, -2.3, -2.0, -1.7, -1.3, -1.0, -0.7, -0.3,
  0.0,
  0.3, 0.7, 1.0, 1.3, 1.7, 2.0, 2.3, 2.7, 3.0
];

const FOCUS_STOPS_M: readonly number[] = [
  0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.2, 1.5, 1.8, 2.2,
  2.8, 3.5, 4.5, 6.0, 8.0, 10.0, 14.0, 20.0, Infinity
];

const FOCAL_PRESETS: readonly number[] = [14, 24, 28, 35, 50, 70, 85, 100, 135, 200, 300, 400, 600];

const LIGHTING_PRESETS: readonly LightingPreset[] = [
  { id: "estate-noon", label: "Estate – sole mezzogiorno", ev: 15, kelvin: 5500, skyTop: "#1f5fb8", skyBottom: "#9ccaf5", ground: "#6f8e56" },
  { id: "primavera", label: "Primavera", ev: 14, kelvin: 5600, skyTop: "#2f75c9", skyBottom: "#bcdcf7", ground: "#679c59" },
  { id: "autunno", label: "Autunno", ev: 13, kelvin: 5100, skyTop: "#54779f", skyBottom: "#d7c3a8", ground: "#9e6b3f" },
  { id: "inverno-neve", label: "Inverno – neve", ev: 15.5, kelvin: 6800, skyTop: "#4f729c", skyBottom: "#d9e6f3", ground: "#e8eef5" },
  { id: "nuvoloso", label: "Nuvoloso", ev: 12, kelvin: 6500, skyTop: "#6f7782", skyBottom: "#bcc3cc", ground: "#5c6d56" },
  { id: "golden-hour", label: "Golden hour (Ora d'oro)", ev: 10, kelvin: 3500, skyTop: "#3f4b78", skyBottom: "#f2a75c", ground: "#6b5539" },
  { id: "blue-hour", label: "Blue hour (Ora blu)", ev: 7, kelvin: 9000, skyTop: "#101e4a", skyBottom: "#2f4f8e", ground: "#1f293c" },
  { id: "notte-lucine", label: "Notte – lucine", ev: 4, kelvin: 2900, skyTop: "#090c1a", skyBottom: "#171d35", ground: "#151722", nightLights: true },
  { id: "sala-matrimonio", label: "Sala matrimonio", ev: 6, kelvin: 3200, skyTop: "#2b201c", skyBottom: "#574031", ground: "#3b2c25", nightLights: true },
  { id: "sala-disco", label: "Sala – festa / discoteca", ev: 5, kelvin: 4200, skyTop: "#140923", skyBottom: "#30124d", ground: "#181028", disco: true, nightLights: true }
];

const ND_FILTERS: readonly NdFilterDef[] = [
  { id: "none", label: "Nessuno", stops: 0 },
  { id: "nd2", label: "ND2 (1 stop)", stops: 1 },
  { id: "nd4", label: "ND4 (2 stop)", stops: 2 },
  { id: "nd8", label: "ND8 (3 stop)", stops: 3 },
  { id: "nd16", label: "ND16 (4 stop)", stops: 4 },
  { id: "nd32", label: "ND32 (5 stop)", stops: 5 },
  { id: "nd64", label: "ND64 (6 stop)", stops: 6 },
  { id: "nd128", label: "ND128 (7 stop)", stops: 7 },
  { id: "nd256", label: "ND256 (8 stop)", stops: 8 },
  { id: "nd400", label: "ND400 (8.6 stop)", stops: 8.6 },
  { id: "nd500", label: "ND500 (9 stop)", stops: 9 },
  { id: "nd1000", label: "ND1000 (10 stop)", stops: 10 },
  { id: "nd2000", label: "ND2000 (11 stop)", stops: 11 },
  { id: "nd4000", label: "ND4000 (12 stop)", stops: 12 },
  { id: "nd32000", label: "ND32000 (15 stop)", stops: 15 },
  { id: "nd64000", label: "ND64000 (16 stop)", stops: 16 },
  { id: "vnd", label: "Variable ND (1–8)", stops: 1 }
];

const SUBJECT_HEIGHTS_M: Record<SubjectType, number> = {
  person: 1.72,
  desk: 1.28,
  house: 5.0
};

const SUBJECT_LABELS: Record<SubjectType, string> = {
  person: "Persona (1.7 m)",
  desk: "Persona alla scrivania",
  house: "Casa (~5 m)"
};

const WB_FIXED_REF_KELVIN = 5500;

let hostRef: ProSimHost | null = null;
let initialized = false;
let activeTab: ProTab = "live";
let activeDial: ActiveDial = "aperture";
let savedFacingMode: "environment" | "user" | null = null;
let isOpeningStream = false;
let isCapturing = false;
let peakingEnabled = false;
let histogramVisible = true;
let peakingFlashTimer: ReturnType<typeof setTimeout> | null = null;
let meterRafTimer: number | null = null;
let liveSceneEv = 9.5;
let lastCapturedBlob: Blob | null = null;
let lastCapturedUrl: string | null = null;
let lastCapturedName = "grana-pro.jpg";
let meterCanvas: HTMLCanvasElement | null = null;
let meterCtx: CanvasRenderingContext2D | null = null;
let peakingCanvas: HTMLCanvasElement | null = null;
let peakingCtx: CanvasRenderingContext2D | null = null;
let dialRotationDeg = 0;
let hyperfocalLocked = false;

// Shared state between Live Camera and Didattica
const shared: SharedExposureState = {
  mode: "A",
  apertureIdx: 2, // f/2.8
  shutterIdx: 6,  // 1/125s
  isoIdx: 3,      // ISO 400
  evCompIdx: 9,   // 0.0 EV
  focusMode: "AF",
  focusDistanceM: 2.2
};

// Didattica state
const didactic: DidacticState = {
  focalMm: 50,
  variableApertureZoom: false,
  subjectDistanceM: 2.2,
  bgDistanceM: 4.5,
  cameraOffsetM: 0,
  cameraHeightM: 1.5,
  subjectType: "person",
  macroMode: false,
  units: "metric",
  lightingId: "primavera",
  lightIntensityOffset: 0,
  lightKelvin: 5600,
  profile: "standard",
  wbMode: "auto",
  wbKelvin: 5500,
  ndFilterId: "none",
  vndStops: 3,
  cplEnabled: false,
  uvEnabled: false,
  showMotionSubject: false,
  panX: 0,
  panY: 0
};

// Semplice helper formattazione
function formatShutter(sec: number): string {
  if (sec >= 1) return Number.isInteger(sec) ? `${sec}"` : `${sec.toFixed(1)}"`;
  const denom = Math.round(1 / sec);
  return `1/${denom}`;
}

function formatAperture(n: number): string {
  return Number.isInteger(n) ? `f/${n}` : `f/${n.toFixed(1)}`;
}

function formatEv(ev: number): string {
  const s = ev > 0 ? "+" : "";
  return `${s}${ev.toFixed(1)}`;
}

function formatDist(meters: number, units: UnitSystem = didactic.units): string {
  if (!Number.isFinite(meters) || meters > 100) return "∞";
  if (units === "imperial") {
    const inches = meters * 39.3701;
    if (inches < 24) return `${Math.round(inches)} in`;
    const ft = meters * 3.28084;
    return ft < 10 ? `${ft.toFixed(1)} ft` : `${Math.round(ft)} ft`;
  }
  if (meters < 1) return `${Math.round(meters * 100)} cm`;
  return meters < 10 ? `${meters.toFixed(2)} m` : `${meters.toFixed(1)} m`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getLightingPreset(id: string): LightingPreset {
  return LIGHTING_PRESETS.find((p) => p.id === id) ?? LIGHTING_PRESETS[0];
}

function getNdStops(): number {
  const f = ND_FILTERS.find((n) => n.id === didactic.ndFilterId);
  if (!f) return 0;
  return f.id === "vnd" ? didactic.vndStops : f.stops;
}

function getMaxZoomApertureN(focalMm: number): number {
  if (!didactic.variableApertureZoom || focalMm <= 50) return 1.4;
  // Chiude gradualmente l'apertura max da f/2.8 (oltre 50mm) fino a f/6.3 a 600mm
  const t = clamp((focalMm - 50) / (600 - 50), 0, 1);
  return 2.8 * Math.pow(6.3 / 2.8, t);
}

function enforceVariableZoomAperture(): void {
  if (!didactic.variableApertureZoom) return;
  const minN = getMaxZoomApertureN(didactic.focalMm);
  if (APERTURES[shared.apertureIdx] < minN - 0.05) {
    const validIdx = APERTURES.findIndex((n) => n >= minN - 0.05);
    if (validIdx >= 0) shared.apertureIdx = validIdx;
  }
}

function getCameraEv(): number {
  const n = APERTURES[shared.apertureIdx];
  const t = SHUTTERS[shared.shutterIdx];
  const iso = ISOS[shared.isoIdx];
  return Math.log2((n * n) / t) - Math.log2(iso / 100);
}

function findNearestIdx(arr: readonly number[], target: number, minIdx = 0): number {
  let best = Math.max(minIdx, 0);
  let bestDiff = Infinity;
  for (let i = Math.max(minIdx, 0); i < arr.length; i++) {
    const d = Math.abs(Math.log2(arr[i]) - Math.log2(target));
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

function getEffectiveSceneEv(forDidactic: boolean): number {
  if (!forDidactic) return liveSceneEv;
  const preset = getLightingPreset(didactic.lightingId);
  const nd = getNdStops();
  const cpl = didactic.cplEnabled ? 1.5 : 0;
  return preset.ev + didactic.lightIntensityOffset - nd - cpl;
}

/** Calcola parametri liberi in A / S / P rispettando evComp (ignorato in M) */
function solveExposureTriangle(sceneEv: number, respectVariableZoom: boolean): void {
  if (shared.mode === "M") return;
  const minApertureIdx = respectVariableZoom
    ? Math.max(0, APERTURES.findIndex((n) => n >= getMaxZoomApertureN(didactic.focalMm) - 0.05))
    : 0;
  const evComp = EV_STEPS[shared.evCompIdx];
  // Con evComp > 0 vogliamo foto più chiara → EV camera più basso
  const targetCamEv = sceneEv - evComp;

  if (shared.mode === "A") {
    const n = APERTURES[shared.apertureIdx];
    const iso = ISOS[shared.isoIdx];
    const idealShutter = (n * n) / (Math.pow(2, targetCamEv) * (iso / 100));
    shared.shutterIdx = findNearestIdx(SHUTTERS, idealShutter);
  } else if (shared.mode === "S") {
    const t = SHUTTERS[shared.shutterIdx];
    const iso = ISOS[shared.isoIdx];
    const idealN = Math.sqrt(Math.pow(2, targetCamEv) * t * (iso / 100));
    shared.apertureIdx = findNearestIdx(APERTURES, idealN, minApertureIdx);
  } else if (shared.mode === "P") {
    // Program shift bilanciato: parte da f/4–f/5.6 e cerca un tempo anti-mosso
    const iso = ISOS[shared.isoIdx];
    let n = Math.max(respectVariableZoom ? getMaxZoomApertureN(didactic.focalMm) : 2.8, 4);
    if (sceneEv < 8) n = respectVariableZoom ? Math.max(2.8, getMaxZoomApertureN(didactic.focalMm)) : 2.0;
    else if (sceneEv > 13.5) n = 8;
    const apIdx = findNearestIdx(APERTURES, n, minApertureIdx);
    const chosenN = APERTURES[apIdx];
    const idealT = (chosenN * chosenN) / (Math.pow(2, targetCamEv) * (iso / 100));
    shared.apertureIdx = apIdx;
    shared.shutterIdx = findNearestIdx(SHUTTERS, idealT);
  }
}

function getBrightnessEvDelta(forDidactic: boolean): number {
  return getEffectiveSceneEv(forDidactic) - getCameraEv();
}

function getRecommendedMinShutter(focalMm: number): { sec: number; label: string } {
  // Regola del reciproco 1/f arrotondata alla velocità standard più sicura
  const exact = 1 / Math.max(10, focalMm);
  const fastIdx = [...SHUTTERS].findIndex((s) => s >= exact * 0.96);
  const sec = fastIdx > 0 ? SHUTTERS[fastIdx - 1] : SHUTTERS[0];
  return { sec: exact, label: formatShutter(sec) };
}

interface DofResult {
  hyperfocalM: number;
  nearM: number;
  farM: number;
  totalDofM: number;
  diffractionWarning: boolean;
  blurBg2mPx: number;
  blurBg45mPx: number;
  vFovDeg: number;
  hFovDeg: number;
}

function computeDof35mm(
  focalMm: number,
  n: number,
  focusM: number,
  lightsDistFromCamM?: number,
  bgDistFromCamM?: number
): DofResult {
  const f = focalMm;
  // Distanza iperfocale esatta 35mm Full Frame (CoC = 0.030 mm)
  const hMm = (f * f) / (n * COC_MM) + f;
  const sMm = !Number.isFinite(focusM) ? 1e7 : Math.max(f + 10, focusM * 1000);
  // Formula ottica lente sottile esatta: a s = H -> Near = H/2 esatto e Far -> Infinity senza discontinuità
  const nearMm = (sMm * (hMm - f)) / (hMm + sMm - 2 * f);
  const farMm = sMm >= hMm - 0.5 ? Infinity : (sMm * (hMm - f)) / (hMm - sMm);
  const totalDofMm = !Number.isFinite(farMm) ? Infinity : Math.max(0, farMm - nearMm);

  const blurMmAt = (zM: number): number => {
    const zMm = Math.max(f + 10, zM * 1000);
    return (Math.abs(sMm - zMm) / zMm) * ((f * f) / (n * Math.max(1, sMm - f)));
  };

  // Scala il circolo di confusione in pixel su un mirino ~380px di larghezza
  const scaleToPx = (cocMm: number): number => clamp((cocMm / SENSOR_WIDTH_MM) * 380 * 0.72, 0, 22);
  const refFocusM = Number.isFinite(focusM) ? focusM : 30;
  const zLights = lightsDistFromCamM ?? (refFocusM + 2.0);
  const zBg = bgDistFromCamM ?? (refFocusM + 4.5);

  const vFovDeg = (2 * Math.atan(SENSOR_HEIGHT_MM / (2 * f)) * 180) / Math.PI;
  const hFovDeg = (2 * Math.atan(SENSOR_WIDTH_MM / (2 * f)) * 180) / Math.PI;

  return {
    hyperfocalM: hMm / 1000,
    nearM: nearMm / 1000,
    farM: Number.isFinite(farMm) ? farMm / 1000 : Infinity,
    totalDofM: Number.isFinite(totalDofMm) ? totalDofMm / 1000 : Infinity,
    diffractionWarning: n >= DIFFRACTION_LIMIT_N - 0.5,
    blurBg2mPx: scaleToPx(blurMmAt(zLights)),
    blurBg45mPx: scaleToPx(blurMmAt(zBg)),
    vFovDeg,
    hFovDeg
  };
}

function kelvinToTintFilter(lightK: number, wbK: number): { r: number; g: number; b: number } {
  // Differenza tra punto di bianco della camera (wbK) e colore reale della luce (lightK).
  // Luce calda (3000K) con camera fissa a 5500K -> delta > 0 -> dominante ambra/arancione.
  // Luce fredda (8500K) con camera fissa a 5500K -> delta < 0 -> dominante blu.
  const delta = clamp((wbK - lightK) / 3600, -1, 1);
  if (delta >= 0) {
    return {
      r: clamp(1 + delta * 0.14, 1, 1.14),
      g: clamp(1 - delta * 0.20, 0.78, 1),
      b: clamp(1 - delta * 0.56, 0.42, 1)
    };
  }
  const cool = -delta;
  return {
    r: clamp(1 - cool * 0.46, 0.52, 1),
    g: clamp(1 - cool * 0.18, 0.80, 1),
    b: clamp(1 + cool * 0.18, 1, 1.18)
  };
}

function getEffectiveWbKelvin(): number {
  return didactic.wbMode === "auto" ? didactic.lightKelvin : WB_FIXED_REF_KELVIN;
}

function tickFeedback(): void {
  playDarkroomTick("aperture");
  vibrateLight(8);
}

function isProSimOpen(): boolean {
  return !!document.getElementById("view-pro-simulator")?.classList.contains("active");
}

export function isProSimCapturing(): boolean {
  return isCapturing;
}

/* =========================================================
   METERING LINEARE sRGB + HISTOGRAM + FOCUS PEAKING
   ========================================================= */
function startMeterLoop(): void {
  stopMeterLoop();
  const tick = () => {
    if (!isProSimOpen() || activeTab !== "live") return;
    sampleLiveExposureAndDraw();
    meterRafTimer = window.setTimeout(tick, 220);
  };
  meterRafTimer = window.setTimeout(tick, 180);
}

function stopMeterLoop(): void {
  if (meterRafTimer !== null) {
    clearTimeout(meterRafTimer);
    meterRafTimer = null;
  }
}

function sampleLiveExposureAndDraw(): void {
  const video = document.getElementById("proSimVideo") as HTMLVideoElement | null;
  if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;

  if (!meterCanvas) {
    meterCanvas = document.createElement("canvas");
    meterCanvas.width = 64;
    meterCanvas.height = 48;
    meterCtx = meterCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!meterCtx) return;

  meterCtx.drawImage(video, 0, 0, 64, 48);
  const img = meterCtx.getImageData(0, 0, 64, 48).data;
  const bins = new Uint16Array(32);
  let sumLin = 0;
  const count = 64 * 48;

  for (let i = 0; i < img.length; i += 4) {
    // Linearizzazione sRGB PRIMA della media (zero bias di 3 stop!)
    const rLin = Math.pow(img[i] / 255, 2.2);
    const gLin = Math.pow(img[i + 1] / 255, 2.2);
    const bLin = Math.pow(img[i + 2] / 255, 2.2);
    const yLin = 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
    sumLin += yLin;
    const bin = Math.min(31, Math.floor((0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) / 8));
    bins[bin]++;
  }

  const avgLin = Math.max(0.001, sumLin / count);
  // Stima EV scena attorno al grigio medio 18% (riferimento EV 10 per interni/luce morbida)
  const measuredEv = 10 + Math.log2(avgLin / 0.18);
  liveSceneEv = liveSceneEv * 0.72 + clamp(measuredEv, 2, 16) * 0.28;

  if (shared.mode !== "M") {
    solveExposureTriangle(liveSceneEv, false);
    renderLiveControlsUI();
  }
  renderLiveViewfinderEffects();
  if (histogramVisible) drawMiniHistogram(bins);
  if (peakingEnabled && shared.focusMode === "MF") drawFocusPeaking(video);
}

function drawMiniHistogram(bins: Uint16Array): void {
  const cvs = document.getElementById("proSimHistogram") as HTMLCanvasElement | null;
  if (!cvs) return;
  const ctx = cvs.getContext("2d");
  if (!ctx) return;
  const w = cvs.width;
  const h = cvs.height;
  ctx.clearRect(0, 0, w, h);

  let maxVal = 1;
  for (let i = 0; i < bins.length; i++) if (bins[i] > maxVal) maxVal = bins[i];

  const evShiftPx = clamp(getBrightnessEvDelta(false) * 4.5, -14, 14);
  ctx.fillStyle = "rgba(243, 236, 224, 0.78)";
  const barW = w / bins.length;
  for (let i = 0; i < bins.length; i++) {
    const x = i * barW + evShiftPx;
    if (x < -barW || x > w) continue;
    const bh = Math.max(1, (bins[i] / maxVal) * (h - 4));
    ctx.fillRect(x, h - bh - 1, Math.max(1, barW - 0.5), bh);
  }
  // Evidenzia alte luci bruciate se EV > +1.5
  if (getBrightnessEvDelta(false) > 1.5) {
    ctx.fillStyle = "rgba(216, 31, 121, 0.9)";
    ctx.fillRect(w - 3, 0, 3, h);
  }
}

function drawFocusPeaking(video: HTMLVideoElement): void {
  const overlay = document.getElementById("proSimPeakingCanvas") as HTMLCanvasElement | null;
  if (!overlay) return;
  const ctx = overlay.getContext("2d");
  if (!ctx) return;

  const w = 160;
  const h = 120;
  if (overlay.width !== w || overlay.height !== h) {
    overlay.width = w;
    overlay.height = h;
  }
  if (!peakingCanvas) {
    peakingCanvas = document.createElement("canvas");
    peakingCanvas.width = w;
    peakingCanvas.height = h;
    peakingCtx = peakingCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!peakingCtx) return;

  peakingCtx.drawImage(video, 0, 0, w, h);
  const src = peakingCtx.getImageData(0, 0, w, h).data;
  const out = ctx.createImageData(w, h);
  const dst = out.data;

  // Soglia ridotta quando il fuoco manuale è vicino alla zona 1–3m per feedback chiaro
  const focusScore = Number.isFinite(shared.focusDistanceM)
    ? 1 - clamp(Math.abs(Math.log2(Math.max(0.15, shared.focusDistanceM) / 2.2)) / 3.5, 0, 0.85)
    : 0.7;
  const threshold = 48 - focusScore * 20;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const lum = (o: number) => src[o] * 0.3 + src[o + 1] * 0.59 + src[o + 2] * 0.11;
      const gx = lum(idx + 4) - lum(idx - 4);
      const gy = lum(idx + w * 4) - lum(idx - w * 4);
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag > threshold) {
        dst[idx] = 216;     // magenta GRANA ad alto contrasto
        dst[idx + 1] = 31;
        dst[idx + 2] = 121;
        dst[idx + 3] = Math.min(220, Math.round((mag - threshold) * 3.8));
      }
    }
  }
  ctx.putImageData(out, 0, 0);
}

/* =========================================================
   CAMERA HARDWARE (SOLA POSTERIORE!)
   ========================================================= */
async function startLiveRearCamera(): Promise<void> {
  if (isOpeningStream || !isProSimOpen() || activeTab !== "live") return;
  isOpeningStream = true;
  const fallback = document.getElementById("proSimFallbackMsg");
  const video = document.getElementById("proSimVideo") as HTMLVideoElement | null;
  try {
    if (savedFacingMode === null) savedFacingMode = getFacingMode();
    // Forziamo environment senza mai offrire tasto selfie
    setFacingMode("environment");
    await stopCamera();
    const seq = getCameraSessionSeq();
    const stream = await openBestCameraStream("environment", seq);
    if (!stream || !isProSimOpen() || activeTab !== "live") {
      if (stream && (!isProSimOpen() || activeTab !== "live")) {
        await stopCamera();
      }
      if (fallback) fallback.style.display = "flex";
      return;
    }
    if (video) {
      video.srcObject = stream;
      video.onloadedmetadata = () => {
        syncViewfinderAspectFromVideo("proSimVideo", "proSimVfFrame");
      };
      await withTimeout(video.play().catch(() => undefined), 1500, undefined);
      syncViewfinderAspectFromVideo("proSimVideo", "proSimVfFrame");
    }
    if (fallback) fallback.style.display = "none";
    startMeterLoop();
  } catch {
    if (fallback) fallback.style.display = "flex";
  } finally {
    isOpeningStream = false;
  }
}

async function applyLiveFocusHardware(): Promise<void> {
  const stream = getMediaStream();
  const track = stream?.getVideoTracks()[0] ?? null;
  if (!track || track.readyState === "ended") return;

  if (shared.focusMode === "AF") {
    try {
      await withTimeout(
        track.applyConstraints({ focusMode: "continuous" } as MediaTrackConstraintSet),
        350,
        undefined
      );
    } catch { /* ignore */ }
    return;
  }

  // MF: proviamo vincolo manuale diretto se il driver lo espone, altrimenti fallback applyHyperfocal1mConstraint
  try {
    const caps = typeof track.getCapabilities === "function"
      ? (track.getCapabilities() as MediaTrackCapabilities & {
          focusMode?: string[];
          focusDistance?: { min?: number; max?: number };
        })
      : null;
    const fd = caps?.focusDistance;
    if (caps?.focusMode?.includes("manual") && fd && typeof fd.max === "number") {
      const min = fd.min ?? 0;
      const maxFd = fd.max;
      const looksLikeDiopters = min === 0 && maxFd <= 20;
      const distM = Number.isFinite(shared.focusDistanceM) ? shared.focusDistanceM : 20;
      const raw = looksLikeDiopters ? (distM >= 18 ? 0 : 1 / Math.max(0.15, distM)) : distM;
      const clamped = clamp(raw, min, maxFd);
      await withTimeout(
        track.applyConstraints({ focusMode: "manual", focusDistance: clamped } as MediaTrackConstraintSet),
        380,
        undefined
      );
      return;
    }
  } catch { /* fallback below */ }
  await applyHyperfocal1mConstraint(track).catch(() => {});
}

/* =========================================================
   RENDERING UI — LIVE CAMERA
   ========================================================= */
function renderLiveViewfinderEffects(): void {
  const video = document.getElementById("proSimVideo") as HTMLVideoElement | null;
  const noiseLayer = document.getElementById("proSimNoiseOverlay");
  const peakingEl = document.getElementById("proSimPeakingCanvas");
  const meterNeedle = document.getElementById("proSimMeterNeedle");
  const meterText = document.getElementById("proSimMeterEvVal");
  const shakeWarn = document.getElementById("proSimShakeWarn");

  const evDelta = getBrightnessEvDelta(false);
  // Esposizione percettiva fluida sul mirino live
  const brightness = clamp(Math.pow(2, evDelta * 0.62), 0.16, 2.85);
  const contrast = evDelta > 1.8 ? 1.06 : 1.0;

  let mfBlurPx = 0;
  if (shared.focusMode === "MF" && Number.isFinite(shared.focusDistanceM)) {
    // Blur leggero realistico quando fuori da ~1.5–4m (o estremo macro)
    const offset = Math.abs(Math.log2(Math.max(0.15, shared.focusDistanceM) / 2.2));
    if (shared.focusDistanceM < 0.7) mfBlurPx = clamp((0.7 - shared.focusDistanceM) * 4.5, 0, 2.8);
    else mfBlurPx = clamp((offset - 1.1) * 0.65, 0, 1.4);
  }

  if (video) {
    video.style.filter = `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(2)}) blur(${mfBlurPx.toFixed(2)}px)`;
  }

  const iso = ISOS[shared.isoIdx];
  if (noiseLayer) {
    const noiseOp = iso >= 800 ? clamp((Math.log2(iso / 400) / 7) * 0.34, 0, 0.36) : 0;
    noiseLayer.style.opacity = noiseOp.toFixed(3);
  }
  if (peakingEl) {
    peakingEl.style.opacity = peakingEnabled && shared.focusMode === "MF" ? "1" : "0";
  }

  const barEv = clamp(evDelta, -3, 3);
  if (meterNeedle) {
    const pct = ((barEv + 3) / 6) * 100;
    meterNeedle.style.left = `${pct.toFixed(1)}%`;
  }
  if (meterText) {
    meterText.textContent = `${formatEv(evDelta)} EV`;
    meterText.classList.toggle("warn", Math.abs(evDelta) >= 1.5);
  }
  if (shakeWarn) {
    const sec = SHUTTERS[shared.shutterIdx];
    shakeWarn.classList.toggle("visible", sec >= 1 / 30);
    shakeWarn.textContent = sec >= 1 / 15 ? "⚠ Mosso forte" : "⚠ Rischio mosso";
  }
}

function getActiveDialLabelAndValue(): { label: string; value: string; hint: string } {
  switch (activeDial) {
    case "aperture":
      return {
        label: "DIAFRAMMA",
        value: formatAperture(APERTURES[shared.apertureIdx]),
        hint: shared.mode === "S" ? "Auto in S (passa a M o A)" : "Controlla luce e sfondo sfocato"
      };
    case "shutter":
      return {
        label: "OTTURATORE",
        value: formatShutter(SHUTTERS[shared.shutterIdx]) + "s",
        hint: shared.mode === "A" ? "Auto in A (passa a M o S)" : "Controlla congelamento e mosso"
      };
    case "iso":
      return {
        label: "ISO",
        value: `ISO ${ISOS[shared.isoIdx]}`,
        hint: ISOS[shared.isoIdx] >= 3200 ? "Rumore digitale elevato" : "Sensibilità del sensore 35mm FF"
      };
    case "ev":
      return {
        label: "COMP. EV",
        value: `${formatEv(EV_STEPS[shared.evCompIdx])} EV`,
        hint: shared.mode === "M" ? "Ignorato in Manuale (M)" : "Sposta l'esposizione automatica"
      };
    case "focus":
      return {
        label: "FUOCO",
        value: shared.focusMode === "AF" ? "AF" : formatDist(shared.focusDistanceM, "metric"),
        hint: shared.focusMode === "AF" ? "Autofocus attivo (passa a MF)" : "Ruota per distanza manuale"
      };
  }
}

function renderLiveControlsUI(): void {
  // Mode pills
  document.querySelectorAll<HTMLElement>("[data-pro-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pro-mode") === shared.mode);
  });

  // AF/MF switch
  document.querySelectorAll<HTMLElement>("[data-pro-focus-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pro-focus-mode") === shared.focusMode);
  });

  const valAp = document.getElementById("proValAperture");
  const valSh = document.getElementById("proValShutter");
  const valIso = document.getElementById("proValIso");
  const valAuxLbl = document.getElementById("proLblAux");
  const valAux = document.getElementById("proValAux");

  if (valAp) valAp.textContent = formatAperture(APERTURES[shared.apertureIdx]);
  if (valSh) valSh.textContent = `${formatShutter(SHUTTERS[shared.shutterIdx])}s`;
  if (valIso) valIso.textContent = String(ISOS[shared.isoIdx]);
  if (valAuxLbl && valAux) {
    if (shared.focusMode === "MF") {
      valAuxLbl.textContent = "FUOCO MF";
      valAux.textContent = formatDist(shared.focusDistanceM, "metric");
    } else if (shared.mode === "M") {
      valAuxLbl.textContent = "FUOCO";
      valAux.textContent = "AF";
    } else {
      valAuxLbl.textContent = "EV";
      valAux.textContent = formatEv(EV_STEPS[shared.evCompIdx]);
    }
  }

  // Selected readout card
  document.querySelectorAll<HTMLElement>("[data-pro-dial]").forEach((btn) => {
    const k = btn.getAttribute("data-pro-dial");
    const isAuxMatch = k === "aux" && (activeDial === "ev" || activeDial === "focus");
    btn.classList.toggle("active", k === activeDial || isAuxMatch);
  });

  // XL thumb dial readout
  const info = getActiveDialLabelAndValue();
  const dLbl = document.getElementById("proDialActiveLabel");
  const dVal = document.getElementById("proDialActiveValue");
  const dHint = document.getElementById("proDialActiveHint");
  if (dLbl) dLbl.textContent = info.label;
  if (dVal) dVal.textContent = info.value;
  if (dHint) dHint.textContent = info.hint;

  // Toggle pills
  const peakBtn = document.getElementById("proPeakingBtn");
  if (peakBtn) {
    peakBtn.classList.toggle("active", peakingEnabled);
    peakBtn.textContent = peakingEnabled ? "Peaking ON" : "Peaking OFF";
  }
  const histBtn = document.getElementById("proHistToggleBtn");
  const histWrap = document.getElementById("proSimHistogram");
  if (histBtn) histBtn.classList.toggle("active", histogramVisible);
  if (histWrap) histWrap.style.display = histogramVisible ? "block" : "none";

  // Desktop/Landscape inline parameter readouts
  const deskAp = document.getElementById("proDeskApVal");
  const deskSh = document.getElementById("proDeskShVal");
  const deskIso = document.getElementById("proDeskIsoVal");
  const deskEv = document.getElementById("proDeskEvVal");
  if (deskAp) deskAp.textContent = formatAperture(APERTURES[shared.apertureIdx]);
  if (deskSh) deskSh.textContent = `${formatShutter(SHUTTERS[shared.shutterIdx])}s`;
  if (deskIso) deskIso.textContent = String(ISOS[shared.isoIdx]);
  if (deskEv) deskEv.textContent = formatEv(EV_STEPS[shared.evCompIdx]);

  renderLiveViewfinderEffects();
}

function stepParameter(target: ActiveDial, dir: 1 | -1): void {
  let changed = false;
  if (target === "aperture") {
    const next = clamp(shared.apertureIdx + dir, 0, APERTURES.length - 1);
    if (next !== shared.apertureIdx) {
      shared.apertureIdx = next;
      if (shared.mode === "S") shared.mode = "M";
      changed = true;
    }
  } else if (target === "shutter") {
    const next = clamp(shared.shutterIdx + dir, 0, SHUTTERS.length - 1);
    if (next !== shared.shutterIdx) {
      shared.shutterIdx = next;
      if (shared.mode === "A") shared.mode = "M";
      changed = true;
    }
  } else if (target === "iso") {
    const next = clamp(shared.isoIdx + dir, 0, ISOS.length - 1);
    if (next !== shared.isoIdx) {
      shared.isoIdx = next;
      changed = true;
    }
  } else if (target === "ev") {
    const next = clamp(shared.evCompIdx + dir, 0, EV_STEPS.length - 1);
    if (next !== shared.evCompIdx) {
      shared.evCompIdx = next;
      changed = true;
    }
  } else if (target === "focus") {
    hyperfocalLocked = false;
    if (shared.focusMode === "AF") shared.focusMode = "MF";
    const curIdx = findNearestFocusStop(shared.focusDistanceM);
    const nextIdx = clamp(curIdx + dir, 0, FOCUS_STOPS_M.length - 1);
    if (nextIdx !== curIdx) {
      shared.focusDistanceM = FOCUS_STOPS_M[nextIdx];
      changed = true;
      applyLiveFocusHardware().catch(() => {});
      // Accende brevemente focus peaking visivo quando l'utente muove la ghiera MF
      if (!peakingEnabled && peakingFlashTimer === null) {
        const peakingEl = document.getElementById("proSimPeakingCanvas");
        const video = document.getElementById("proSimVideo") as HTMLVideoElement | null;
        if (peakingEl && video && video.videoWidth) {
          drawFocusPeaking(video);
          peakingEl.style.opacity = "0.75";
          peakingFlashTimer = setTimeout(() => {
            peakingFlashTimer = null;
            if (!peakingEnabled && peakingEl) peakingEl.style.opacity = "0";
          }, 900);
        }
      }
    }
  }

  if (changed) {
    tickFeedback();
    dialRotationDeg += dir * 18;
    const knurl = document.getElementById("proDialRingKnurl");
    if (knurl) knurl.style.transform = `rotate(${dialRotationDeg}deg)`;
    if (activeTab === "live" && shared.mode !== "M") solveExposureTriangle(liveSceneEv, false);
    if (activeTab === "didactic") {
      enforceVariableZoomAperture();
      solveExposureTriangle(getEffectiveSceneEv(true), true);
      renderDidacticAll();
    }
    renderLiveControlsUI();
  }
}

function findNearestFocusStop(m: number): number {
  if (!Number.isFinite(m)) return FOCUS_STOPS_M.length - 1;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < FOCUS_STOPS_M.length - 1; i++) {
    const d = Math.abs(Math.log2(FOCUS_STOPS_M[i]) - Math.log2(Math.max(0.15, m)));
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

/* =========================================================
   SCATTO DIGITALE PULITO (ZERO FILTRI FILM, ZERO INDEXEDDB)
   ========================================================= */
async function captureProSimPhoto(): Promise<void> {
  if (isCapturing) return;
  const video = document.getElementById("proSimVideo") as HTMLVideoElement | null;
  if (!video || !video.videoWidth || !video.videoHeight) {
    showToast("Fotocamera non pronta. Concedi il permesso alla camera posteriore.", { tone: "info" });
    return;
  }

  isCapturing = true;
  const shutterBtn = document.getElementById("proShutterBtn") as HTMLButtonElement | null;
  if (shutterBtn) shutterBtn.disabled = true;

  const curtain = document.getElementById("proSimShutterCurtain");
  if (curtain) {
    curtain.classList.add("fire");
    setTimeout(() => curtain.classList.remove("fire"), 140);
  }
  playShutterSound(SHUTTERS[shared.shutterIdx], false);
  vibrateLight(14);

  try {
    const safe = capDimsForSafeCanvas(video.videoWidth, video.videoHeight, 4096, 15_200_000);
    const canvas = document.createElement("canvas");
    canvas.width = safe.width;
    canvas.height = safe.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas non disponibile");

    // 1. Disegno base (eventuale blur MF se molto vicino/fuori scala)
    let blurPx = 0;
    if (shared.focusMode === "MF" && Number.isFinite(shared.focusDistanceM)) {
      if (shared.focusDistanceM < 0.7) blurPx = clamp((0.7 - shared.focusDistanceM) * 7, 0, 5);
      else {
        const off = Math.abs(Math.log2(Math.max(0.15, shared.focusDistanceM) / 2.2));
        blurPx = clamp((off - 1.1) * 1.1, 0, 2.2);
      }
    }
    if (blurPx > 0.25) {
      try { ctx.filter = `blur(${blurPx.toFixed(2)}px)`; } catch { /* ignore */ }
    }
    ctx.drawImage(video, 0, 0, safe.width, safe.height);
    try { ctx.filter = "none"; } catch { /* ignore */ }

    // 2. Eventuale micro-mosso direzionale se shutter >= 1/15s
    const sec = SHUTTERS[shared.shutterIdx];
    if (sec >= 1 / 15) {
      const copies = Math.min(5, Math.max(2, Math.round(Math.log2(sec * 30) + 1)));
      const shiftMax = clamp(Math.log2(sec * 20) * (safe.width / 220), 2, safe.width * 0.018);
      const copyCanvas = document.createElement("canvas");
      copyCanvas.width = safe.width;
      copyCanvas.height = safe.height;
      copyCanvas.getContext("2d")?.drawImage(canvas, 0, 0);
      ctx.globalAlpha = 0.26;
      for (let i = 1; i <= copies; i++) {
        const dx = (i / copies) * shiftMax;
        const dy = dx * 0.25;
        ctx.drawImage(copyCanvas, dx, dy);
      }
      ctx.globalAlpha = 1;
      copyCanvas.width = 0;
      copyCanvas.height = 0;
    }

    // 3. EV exposure gain in spazio lineare + rumore digitale ISO (luma + chroma)
    const evDelta = clamp(getBrightnessEvDelta(false), -3.5, 3.5);
    const iso = ISOS[shared.isoIdx];
    const applyGain = Math.abs(evDelta) > 0.08;
    const applyNoise = iso >= 800;

    if (applyGain || applyNoise) {
      const gain = Math.pow(2, evDelta * 0.85);
      // Lookup table sRGB -> lineare -> gain -> sRGB (velocissimo anche su 12 MP!)
      const lut = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) {
        const lin = Math.pow(v / 255, 2.2) * gain;
        // Soft shoulder per evitare clipping secco sulle alte luci digitali
        const rolled = lin > 0.82 ? 0.82 + (1 - 0.82) * Math.tanh((lin - 0.82) / 0.6) : lin;
        lut[v] = Math.round(Math.pow(clamp(rolled, 0, 1), 1 / 2.2) * 255);
      }

      const lumaAmp = applyNoise ? clamp((Math.log2(iso / 400) / 7) * 26, 0, 28) : 0;
      const chromaAmp = lumaAmp * 0.55;
      const imgData = ctx.getImageData(0, 0, safe.width, safe.height);
      const d = imgData.data;
      let seed = (Date.now() & 0xffffff) || 123456;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 0xffffffff) - 0.5;
      };

      for (let i = 0; i < d.length; i += 4) {
        let r = lut[d[i]];
        let g = lut[d[i + 1]];
        let b = lut[d[i + 2]];
        if (applyNoise) {
          const nL = rand() * lumaAmp;
          r += nL + rand() * chromaAmp;
          g += nL + rand() * chromaAmp * 0.5;
          b += nL + rand() * chromaAmp;
        }
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const blob = await canvasToBlob(canvas, "image/jpeg", 0.93);
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error("Esportazione JPG fallita");

    if (lastCapturedUrl) URL.revokeObjectURL(lastCapturedUrl);
    lastCapturedBlob = blob;
    lastCapturedUrl = URL.createObjectURL(blob);
    lastCapturedName = `GRANA-PRO-${APERTURES[shared.apertureIdx]}-${formatShutter(sec).replace("/", "-")}-ISO${iso}.jpg`;

    const imgEl = document.getElementById("proPreviewImg") as HTMLImageElement | null;
    const metaEl = document.getElementById("proPreviewMeta");
    const modal = document.getElementById("proPreviewModal");
    if (imgEl) imgEl.src = lastCapturedUrl;
    if (metaEl) {
      metaEl.textContent = `${shared.mode} · ${formatAperture(APERTURES[shared.apertureIdx])} · ${formatShutter(sec)}s · ISO ${iso} · ${shared.focusMode === "AF" ? "AF" : `MF ${formatDist(shared.focusDistanceM, "metric")}`}`;
    }
    modal?.classList.add("open");
    hostRef?.ensureBackGuard();
  } catch {
    showToast("Errore durante lo scatto digitale.", { tone: "error" });
  } finally {
    isCapturing = false;
    if (shutterBtn) shutterBtn.disabled = false;
  }
}

function closeProPreviewModal(): void {
  document.getElementById("proPreviewModal")?.classList.remove("open");
}

async function shareOrSaveProShot(): Promise<void> {
  if (!lastCapturedBlob) return;
  try {
    const file = new File([lastCapturedBlob], lastCapturedName, { type: "image/jpeg" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "GRANA Pro Simulator" });
      return;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
  }
  downloadSingleBlob(lastCapturedBlob, lastCapturedName);
  showToast("JPG scaricato!", { tone: "ok" });
}

/* =========================================================
   DIDATTICA — RENDERING SVG/CSS INTERATTIVO
   ========================================================= */
function populateDidacticStaticControls(): void {
  const lensRow = document.getElementById("proDidFocalPresets");
  if (lensRow && lensRow.children.length === 0) {
    FOCAL_PRESETS.forEach((mm) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pro-chip";
      btn.dataset.focal = String(mm);
      btn.textContent = `${mm}`;
      btn.addEventListener("click", () => {
        setDidacticFocal(mm);
      });
      lensRow.appendChild(btn);
    });
  }

  const lightSel = document.getElementById("proDidLightSelect") as HTMLSelectElement | null;
  if (lightSel && lightSel.options.length === 0) {
    LIGHTING_PRESETS.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = `${p.label} (EV ${p.ev})`;
      lightSel.appendChild(opt);
    });
  }

  const ndSel = document.getElementById("proDidNdSelect") as HTMLSelectElement | null;
  if (ndSel && ndSel.options.length === 0) {
    ND_FILTERS.forEach((n) => {
      const opt = document.createElement("option");
      opt.value = n.id;
      opt.textContent = n.label;
      ndSel.appendChild(opt);
    });
  }

  const subjSel = document.getElementById("proDidSubjectSelect") as HTMLSelectElement | null;
  if (subjSel && subjSel.options.length === 0) {
    (Object.keys(SUBJECT_LABELS) as SubjectType[]).forEach((k) => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = SUBJECT_LABELS[k];
      subjSel.appendChild(opt);
    });
  }

  // Esposizione sincronizzata dentro Didattica (chip rapidi f/, shutter, ISO)
  const apRow = document.getElementById("proDidApRow");
  if (apRow && apRow.children.length === 0) {
    APERTURES.forEach((n, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pro-chip";
      btn.dataset.didAp = String(idx);
      btn.textContent = formatAperture(n);
      btn.addEventListener("click", () => {
        if (didactic.variableApertureZoom && n < getMaxZoomApertureN(didactic.focalMm) - 0.05) {
          showToast(`Con zoom f/ variabile a ${didactic.focalMm}mm l'apertura max è ${formatAperture(getMaxZoomApertureN(didactic.focalMm))}`, { tone: "info", durationMs: 2200 });
          return;
        }
        shared.apertureIdx = idx;
        if (shared.mode === "S") shared.mode = "M";
        tickFeedback();
        solveExposureTriangle(getEffectiveSceneEv(true), true);
        renderDidacticAll();
        renderLiveControlsUI();
      });
      apRow.appendChild(btn);
    });
  }

  const isoSel = document.getElementById("proDidIsoSelect") as HTMLSelectElement | null;
  if (isoSel && isoSel.options.length === 0) {
    ISOS.forEach((v, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = `ISO ${v}`;
      isoSel.appendChild(opt);
    });
  }

  const shSel = document.getElementById("proDidShutterSelect") as HTMLSelectElement | null;
  if (shSel && shSel.options.length === 0) {
    SHUTTERS.forEach((s, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = `${formatShutter(s)}s`;
      shSel.appendChild(opt);
    });
  }
}

function setDidacticFocal(mm: number): void {
  didactic.focalMm = clamp(Math.round(mm), 14, 600);
  enforceVariableZoomAperture();
  solveExposureTriangle(getEffectiveSceneEv(true), true);
  tickFeedback();
  renderDidacticAll();
  renderLiveControlsUI();
}

function buildSubjectSvg(type: SubjectType, isMacro: boolean): string {
  if (isMacro) {
    // Fiore/orologio macro dettagliato
    return `
      <g transform="translate(0, 0)">
        <rect x="-10" y="6" width="20" height="46" rx="4" fill="#3a6b48"/>
        <ellipse cx="-16" cy="24" rx="14" ry="7" transform="rotate(-24 -16 24)" fill="#4c8c5c"/>
        <circle cx="0" cy="-14" r="24" fill="#d81f79"/>
        <circle cx="-22" cy="-2" r="14" fill="#e6539b"/>
        <circle cx="22" cy="-2" r="14" fill="#e6539b"/>
        <circle cx="-15" cy="-32" r="14" fill="#c9186f"/>
        <circle cx="15" cy="-32" r="14" fill="#c9186f"/>
        <circle cx="0" cy="-14" r="11" fill="#f5c842"/>
        <circle cx="-3" cy="-17" r="2.5" fill="#9c6c0b"/>
        <circle cx="4" cy="-12" r="2" fill="#9c6c0b"/>
      </g>`;
  }
  if (type === "desk") {
    return `
      <g>
        <rect x="-48" y="22" width="96" height="8" rx="2" fill="#7c563a"/>
        <rect x="-42" y="30" width="8" height="44" fill="#593c28"/>
        <rect x="34" y="30" width="8" height="44" fill="#593c28"/>
        <rect x="-26" y="4" width="32" height="20" rx="2" fill="#1e2438" stroke="#9aa3b8" stroke-width="1.5"/>
        <circle cx="14" cy="-24" r="12" fill="#e5b89a"/>
        <path d="M14 -37 C6 -37 1 -30 2 -21 L26 -21 C27 -30 22 -37 14 -37 Z" fill="#2d2638"/>
        <path d="M-4 22 C-2 -6 4 -11 14 -11 C24 -11 30 -6 32 22 Z" fill="#1e3b9b"/>
      </g>`;
  }
  if (type === "house") {
    // Casa alta ~5m con tetto a falde, camino, finestra e porta
    return `
      <g>
        <rect x="26" y="-82" width="14" height="32" fill="#8d493a" stroke="#5a2e25" stroke-width="1.2"/>
        <rect x="-54" y="-34" width="108" height="90" fill="#f3e7d3" stroke="#9e896f" stroke-width="1.8"/>
        <polygon points="-64,-34 0,-86 64,-34" fill="#b84a39" stroke="#6f2c22" stroke-width="1.8"/>
        <rect x="-12" y="16" width="24" height="40" rx="2" fill="#6f432b" stroke="#422618" stroke-width="1.5"/>
        <circle cx="7" cy="37" r="2.2" fill="#f0c869"/>
        <rect x="-42" y="-14" width="22" height="22" rx="1.5" fill="#7aa7c7" stroke="#5a4534" stroke-width="1.6"/>
        <line x1="-31" y1="-14" x2="-31" y2="8" stroke="#5a4534" stroke-width="1.2"/>
        <line x1="-42" y1="-3" x2="-20" y2="-3" stroke="#5a4534" stroke-width="1.2"/>
        <rect x="20" y="-14" width="22" height="22" rx="1.5" fill="#7aa7c7" stroke="#5a4534" stroke-width="1.6"/>
        <line x1="31" y1="-14" x2="31" y2="8" stroke="#5a4534" stroke-width="1.2"/>
        <line x1="20" y1="-3" x2="42" y2="-3" stroke="#5a4534" stroke-width="1.2"/>
        <circle cx="0" cy="-54" r="9" fill="#9bc2df" stroke="#5a4534" stroke-width="1.5"/>
      </g>`;
  }
  // Persona intera
  return `
    <g>
      <circle cx="0" cy="-58" r="13" fill="#e5b89a"/>
      <path d="M-13 -61 C-12 -74 12 -74 13 -61 C8 -66 -8 -66 -13 -61 Z" fill="#2c2235"/>
      <rect x="-16" y="-42" width="32" height="48" rx="10" fill="#1e3b9b"/>
      <rect x="-24" y="-36" width="9" height="36" rx="4.5" fill="#172d78"/>
      <rect x="15" y="-36" width="9" height="36" rx="4.5" fill="#172d78"/>
      <rect x="-13" y="4" width="11" height="48" rx="4" fill="#1d2236"/>
      <rect x="2" y="4" width="11" height="48" rx="4" fill="#1d2236"/>
      <path d="M-13 -42 L0 -30 L13 -42" fill="#fbf7ef" opacity="0.85"/>
      <rect x="-15" y="49" width="15" height="7" rx="3" fill="#d81f79"/>
      <rect x="2" y="49" width="15" height="7" rx="3" fill="#d81f79"/>
    </g>`;
}

function renderDidacticAll(): void {
  const n = APERTURES[shared.apertureIdx];
  const sec = SHUTTERS[shared.shutterIdx];
  const iso = ISOS[shared.isoIdx];
  const evComp = EV_STEPS[shared.evCompIdx];
  const preset = getLightingPreset(didactic.lightingId);

  // Se è attivo il blocco Iperfocale (H), aggiorna automaticamente Fuoco al nuovo H quando cambi zoom o f/!
  const currentHM = ((didactic.focalMm * didactic.focalMm) / (n * COC_MM) + didactic.focalMm) / 1000;
  if (hyperfocalLocked && shared.focusMode === "MF") {
    shared.focusDistanceM = currentHM;
  }

  const focusM = shared.focusMode === "AF" ? didactic.subjectDistanceM : shared.focusDistanceM;
  const lightsDistFromCamM = didactic.subjectDistanceM + Math.max(0.4, didactic.bgDistanceM * 0.45);
  const bgDistFromCamM = didactic.subjectDistanceM + didactic.bgDistanceM;
  const dof = computeDof35mm(didactic.focalMm, n, focusM, lightsDistFromCamM, bgDistFromCamM);
  const rec = getRecommendedMinShutter(didactic.focalMm);
  const isTeleShake = sec > rec.sec * 1.04;
  const evDelta = getBrightnessEvDelta(true);
  const minZoomN = getMaxZoomApertureN(didactic.focalMm);

  const afBtn = document.getElementById("proDidFocusAfBtn");
  const hypBtn = document.getElementById("proDidHyperfocalBtn");
  if (afBtn) afBtn.classList.toggle("active", shared.focusMode === "AF");
  if (hypBtn) hypBtn.classList.toggle("active", hyperfocalLocked && shared.focusMode === "MF");

  const diagStatus = document.getElementById("proDidDiagramStatus");
  if (diagStatus) {
    if (hyperfocalLocked && shared.focusMode === "MF") {
      diagStatus.textContent = `Agganciato a Iperfocale (${formatDist(dof.hyperfocalM)}) · Nitido da ${formatDist(dof.nearM)} (metà Iperf.) a ∞`;
      diagStatus.style.color = "#6f2088";
    } else if (shared.focusMode === "AF") {
      diagStatus.textContent = `Fuoco su Soggetto (${formatDist(focusM)}) · Nitido: ${formatDist(dof.nearM)} → ${formatDist(dof.farM)} · Iperfocale: ${formatDist(dof.hyperfocalM)}`;
      diagStatus.style.color = "#1e3b9b";
    } else {
      diagStatus.textContent = `Fuoco manuale (${formatDist(focusM)}) · Nitido: ${formatDist(dof.nearM)} → ${formatDist(dof.farM)} · Iperfocale: ${formatDist(dof.hyperfocalM)}`;
      diagStatus.style.color = "#5a586e";
    }
  }

  // Sync controlli base
  const focalSlider = document.getElementById("proDidFocalSlider") as HTMLInputElement | null;
  const focalVal = document.getElementById("proDidFocalVal");
  if (focalSlider) focalSlider.value = String(didactic.focalMm);
  if (focalVal) focalVal.textContent = `${didactic.focalMm} mm`;

  document.querySelectorAll<HTMLElement>("[data-focal]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.focal) === didactic.focalMm);
  });

  const varZoomChk = document.getElementById("proDidVarZoomToggle") as HTMLInputElement | null;
  const varZoomNote = document.getElementById("proDidVarZoomNote");
  if (varZoomChk) varZoomChk.checked = didactic.variableApertureZoom;
  if (varZoomNote) {
    varZoomNote.textContent = didactic.variableApertureZoom
      ? `Apertura max attuale a ${didactic.focalMm}mm: ${formatAperture(minZoomN)} — A pari f/ la luce fisica è uguale; cambiano tempo anti-mosso (1/f) e apertura max dello zoom.`
      : "A pari f/ la luce fisica è uguale; cambiano tempo anti-mosso (1/f) e apertura max dello zoom.";
  }

  document.querySelectorAll<HTMLElement>("[data-did-ap]").forEach((btn) => {
    const idx = Number(btn.dataset.didAp);
    const isActive = idx === shared.apertureIdx;
    const isLocked = didactic.variableApertureZoom && APERTURES[idx] < minZoomN - 0.05;
    btn.classList.toggle("active", isActive);
    btn.classList.toggle("disabled", isLocked);
  });

  const isoSel = document.getElementById("proDidIsoSelect") as HTMLSelectElement | null;
  const shSel = document.getElementById("proDidShutterSelect") as HTMLSelectElement | null;
  const evSlider = document.getElementById("proDidEvSlider") as HTMLInputElement | null;
  const evVal = document.getElementById("proDidEvVal");
  if (isoSel) isoSel.value = String(shared.isoIdx);
  if (shSel) shSel.value = String(shared.shutterIdx);
  if (evSlider) {
    evSlider.value = String(shared.evCompIdx);
    evSlider.disabled = shared.mode === "M";
  }
  if (evVal) evVal.textContent = shared.mode === "M" ? "M" : `${formatEv(evComp)} EV`;

  // Distance, Background & Camera Offset
  const distSlider = document.getElementById("proDidDistSlider") as HTMLInputElement | null;
  const distVal = document.getElementById("proDidDistVal");
  if (distSlider) {
    distSlider.min = didactic.macroMode ? "0.15" : "0.3";
    distSlider.max = didactic.macroMode ? "1.2" : "35";
    distSlider.step = didactic.macroMode ? "0.02" : "0.1";
    didactic.subjectDistanceM = clamp(didactic.subjectDistanceM, Number(distSlider.min), Number(distSlider.max));
    distSlider.value = String(didactic.subjectDistanceM);
  }
  if (distVal) distVal.textContent = formatDist(didactic.subjectDistanceM);

  const bgSlider = document.getElementById("proDidBgDistSlider") as HTMLInputElement | null;
  const bgVal = document.getElementById("proDidBgDistVal");
  if (bgSlider) {
    bgSlider.min = didactic.macroMode ? "0.2" : "0.8";
    bgSlider.max = didactic.macroMode ? "6" : "30";
    bgSlider.step = didactic.macroMode ? "0.1" : "0.2";
    didactic.bgDistanceM = clamp(didactic.bgDistanceM, Number(bgSlider.min), Number(bgSlider.max));
    bgSlider.value = String(didactic.bgDistanceM);
  }
  if (bgVal) bgVal.textContent = formatDist(didactic.bgDistanceM);

  const camMoveSlider = document.getElementById("proDidCamMoveSlider") as HTMLInputElement | null;
  const camMoveVal = document.getElementById("proDidCamMoveVal");
  if (camMoveSlider) camMoveSlider.value = String(didactic.cameraOffsetM);
  if (camMoveVal) {
    const sign = didactic.cameraOffsetM > 0 ? "+" : "";
    camMoveVal.textContent = `${sign}${didactic.cameraOffsetM.toFixed(1)} m`;
  }

  const totalDistNote = document.getElementById("proDidTotalDistNote");
  if (totalDistNote) {
    totalDistNote.textContent = `Camera → Soggetto: ${formatDist(didactic.subjectDistanceM)} · Camera → Sfondo: ${formatDist(didactic.subjectDistanceM + didactic.bgDistanceM)}`;
  }

  const heightSlider = document.getElementById("proDidHeightSlider") as HTMLInputElement | null;
  const heightVal = document.getElementById("proDidHeightVal");
  if (heightSlider) heightSlider.value = String(didactic.cameraHeightM);
  if (heightVal) heightVal.textContent = formatDist(didactic.cameraHeightM);

  const subjSel = document.getElementById("proDidSubjectSelect") as HTMLSelectElement | null;
  if (subjSel) subjSel.value = didactic.subjectType;
  const macroChk = document.getElementById("proDidMacroToggle") as HTMLInputElement | null;
  if (macroChk) macroChk.checked = didactic.macroMode;

  document.querySelectorAll<HTMLElement>("[data-pro-units]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pro-units") === didactic.units);
  });

  // Lighting & Filters
  const lightSel = document.getElementById("proDidLightSelect") as HTMLSelectElement | null;
  if (lightSel) lightSel.value = didactic.lightingId;
  const intSlider = document.getElementById("proDidLightIntSlider") as HTMLInputElement | null;
  const intVal = document.getElementById("proDidLightIntVal");
  if (intSlider) intSlider.value = String(didactic.lightIntensityOffset);
  if (intVal) intVal.textContent = `${formatEv(didactic.lightIntensityOffset)} EV`;

  const kSlider = document.getElementById("proDidLightKSlider") as HTMLInputElement | null;
  const kVal = document.getElementById("proDidLightKVal");
  if (kSlider) kSlider.value = String(didactic.lightKelvin);
  if (kVal) kVal.textContent = `${didactic.lightKelvin} K`;

  const wbAutoYes = document.getElementById("proDidWbAutoYesBtn");
  const wbAutoNo = document.getElementById("proDidWbAutoNoBtn");
  const wbNote = document.getElementById("proDidWbStatusNote");
  const isWbAuto = didactic.wbMode === "auto";
  if (wbAutoYes) wbAutoYes.classList.toggle("active", isWbAuto);
  if (wbAutoNo) wbAutoNo.classList.toggle("active", !isWbAuto);
  if (wbNote) {
    if (isWbAuto) {
      wbNote.textContent = `WB Auto SÌ: si autoregola su ${didactic.lightKelvin} K e riporta bianchi e colori neutri. Metti NO per vedere l’effetto del calore della luce.`;
      wbNote.style.color = "#1e3b9b";
    } else {
      const diff = WB_FIXED_REF_KELVIN - didactic.lightKelvin;
      const cast = Math.abs(diff) <= 350
        ? "luce quasi neutra (vicino a 5500 K)"
        : diff > 0
          ? "dominante calda (giallo-arancione)"
          : "dominante fredda (azzurro-blu)";
      wbNote.textContent = `WB Auto NO (fisso 5500 K): con luce a ${didactic.lightKelvin} K vedi ${cast}.`;
      wbNote.style.color = diff > 350 ? "#a64500" : diff < -350 ? "#1e3b9b" : "#5a586e";
    }
  }

  document.querySelectorAll<HTMLElement>("[data-pro-profile]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pro-profile") === didactic.profile);
  });

  const ndSel = document.getElementById("proDidNdSelect") as HTMLSelectElement | null;
  const vndWrap = document.getElementById("proDidVndWrap");
  const vndSlider = document.getElementById("proDidVndSlider") as HTMLInputElement | null;
  const vndVal = document.getElementById("proDidVndVal");
  if (ndSel) ndSel.value = didactic.ndFilterId;
  if (vndWrap) vndWrap.style.display = didactic.ndFilterId === "vnd" ? "flex" : "none";
  if (vndSlider) vndSlider.value = String(didactic.vndStops);
  if (vndVal) vndVal.textContent = `${didactic.vndStops.toFixed(1)} stop`;

  const cplChk = document.getElementById("proDidCplToggle") as HTMLInputElement | null;
  const uvChk = document.getElementById("proDidUvToggle") as HTMLInputElement | null;
  const motionChk = document.getElementById("proDidMotionToggle") as HTMLInputElement | null;
  if (cplChk) cplChk.checked = didactic.cplEnabled;
  if (uvChk) uvChk.checked = didactic.uvEnabled;
  if (motionChk) motionChk.checked = didactic.showMotionSubject;

  // 4 Readout cards
  const rNear = document.getElementById("proReadNear");
  const rFar = document.getElementById("proReadFar");
  const rDof = document.getElementById("proReadDof");
  const rHyp = document.getElementById("proReadHyp");
  const rRec = document.getElementById("proReadReciprocal");
  const rDiff = document.getElementById("proDiffBadge");
  const rShake = document.getElementById("proTeleShakeBadge");
  const rEvInfo = document.getElementById("proDidEvSummary");

  if (rNear) rNear.textContent = formatDist(dof.nearM);
  if (rFar) rFar.textContent = formatDist(dof.farM);
  if (rDof) rDof.textContent = formatDist(dof.totalDofM);
  if (rHyp) rHyp.textContent = formatDist(dof.hyperfocalM);
  if (rRec) rRec.textContent = `${didactic.focalMm}mm → min ${rec.label}`;
  if (rDiff) rDiff.style.display = dof.diffractionWarning ? "inline-flex" : "none";
  if (rShake) {
    rShake.style.display = isTeleShake ? "inline-flex" : "none";
    rShake.textContent = `⚠ Mosso teleobiettivo (${formatShutter(sec)}s > ${rec.label})`;
  }
  if (rEvInfo) {
    const effEv = getEffectiveSceneEv(true);
    rEvInfo.textContent = `Luce scena: EV ${effEv.toFixed(1)} · Camera: EV ${getCameraEv().toFixed(1)} · Risultato: ${formatEv(evDelta)} EV`;
  }

  // Render Live Monitor SVG Scene
  renderDidacticScene(dof, preset, evDelta, isTeleShake, iso, sec, n, focusM);
  // Render Side-View SVG Diagram
  renderDidacticSideDiagram(dof, focusM);
}

function renderDidacticScene(
  dof: DofResult,
  preset: LightingPreset,
  evDelta: number,
  isTeleShake: boolean,
  iso: number,
  sec: number,
  n: number,
  focusM: number
): void {
  const stage = document.getElementById("proDidSceneSvg");
  const frame = document.getElementById("proDidSceneFrame");
  const hud = document.getElementById("proDidHudStrip");
  const discoLayer = document.getElementById("proDidDiscoLayer");
  const noiseLayer = document.getElementById("proDidNoiseLayer");

  if (!stage || !frame) return;

  const brightness = clamp(Math.pow(2, evDelta * 0.65), 0.14, 2.75);
  const tint = kelvinToTintFilter(didactic.lightKelvin, getEffectiveWbKelvin());
  const isLog = didactic.profile === "log";
  const cplBoost = didactic.cplEnabled ? 1.14 : 1.0;
  const uvReduceBlue = didactic.uvEnabled ? 0.94 : 1.0;

  // Combinazione ottica: EV + profilo + CPL + WB
  const sat = (isLog ? 0.68 : 1.06) * (didactic.cplEnabled ? 1.15 : 1.0);
  const con = (isLog ? 0.78 : 1.04) * cplBoost;
  frame.style.filter = `brightness(${brightness.toFixed(3)}) contrast(${con.toFixed(2)}) saturate(${sat.toFixed(2)})`;

  // Esposimetro superiore nell'anteprima Didattica
  const meterNeedle = document.getElementById("proDidMeterNeedle");
  const meterVal = document.getElementById("proDidMeterVal");
  if (meterNeedle) {
    const pct = ((clamp(evDelta, -3, 3) + 3) / 6) * 100;
    meterNeedle.style.left = `${pct.toFixed(1)}%`;
    meterNeedle.style.background = Math.abs(evDelta) <= 0.35
      ? "#72e59a"
      : evDelta < 0
        ? "#6da3ff"
        : "#ff66ae";
  }
  if (meterVal) {
    if (Math.abs(evDelta) <= 0.35) {
      meterVal.textContent = `${formatEv(evDelta)} EV · OK`;
      meterVal.className = "pro-did-meter-val ok";
    } else if (evDelta < 0) {
      meterVal.textContent = `${formatEv(evDelta)} EV · Scuro`;
      meterVal.className = "pro-did-meter-val under";
    } else {
      meterVal.textContent = `${formatEv(evDelta)} EV · Chiaro`;
      meterVal.className = "pro-did-meter-val over";
    }
  }

  // Disattiva vecchio overlay CSS debole: ora la tinta passa da feColorMatrix fisico dentro l'SVG
  const tintEl = document.getElementById("proDidWbTint");
  if (tintEl) tintEl.style.background = "transparent";

  const wbR = clamp(tint.r, 0.45, 1.2).toFixed(3);
  const wbG = clamp(tint.g, 0.45, 1.2).toFixed(3);
  const wbB = clamp(tint.b * uvReduceBlue, 0.40, 1.25).toFixed(3);

  // ISO noise
  if (noiseLayer) {
    const op = iso >= 800 ? clamp((Math.log2(iso / 400) / 7) * 0.38, 0, 0.4) : 0;
    noiseLayer.style.opacity = op.toFixed(3);
  }
  if (discoLayer) {
    discoLayer.style.display = preset.disco ? "block" : "none";
  }

  // Scala soggetto e sfondo con prospettiva reale (camera->soggetto vs camera->sfondo)
  const realH = didactic.macroMode ? 0.25 : SUBJECT_HEIGHTS_M[didactic.subjectType];
  const distM = Math.max(0.15, didactic.subjectDistanceM);
  const bgAbsM = distM + Math.max(0.2, didactic.bgDistanceM);
  const lightsAbsM = distM + Math.max(0.15, didactic.bgDistanceM * 0.45);
  const tanHalfV = Math.tan((dof.vFovDeg * Math.PI) / 360);

  const frameHeightAtSubjectM = 2 * distM * tanHalfV;
  const subjectSvgPxH = (realH / Math.max(0.08, frameHeightAtSubjectM)) * 220;
  const baseRefH = didactic.subjectType === "house" ? 142 : 120;
  const subjBaseScale = clamp(subjectSvgPxH / baseRefH, 0.14, 3.0);

  // Etichetta ufficiale di inquadratura (Piani per persona, Campi/Totale per casa)
  const shotCoverage = subjectSvgPxH / 220;
  const shotLabelEl = document.getElementById("proDidShotLabel");
  if (shotLabelEl) {
    shotLabelEl.textContent = classifyShotType(didactic.subjectType, didactic.macroMode, shotCoverage);
  }

  // Alberi reali alti ~7m: avvicinare o allontanare lo sfondo cambia scala prospettica reale!
  const frameHeightAtBgM = 2 * bgAbsM * tanHalfV;
  const bgTreeSvgPxH = (7.2 / Math.max(0.2, frameHeightAtBgM)) * 220;
  const bgTreeScale = clamp(bgTreeSvgPxH / 78, 0.28, 4.2);

  // Lucine intermedie tra soggetto e alberi
  const frameHeightAtLightsM = 2 * lightsAbsM * tanHalfV;
  const lightsScale = clamp((2.6 / Math.max(0.2, frameHeightAtLightsM)) * 2.2, 0.38, 2.8);

  const lightBokehBlur = dof.blurBg2mPx;
  const treeBlur = dof.blurBg45mPx;

  // Altezza camera sposta la linea dell'orizzonte
  const horizonY = clamp(128 + (didactic.cameraHeightM - 1.5) * 44, 72, 184);

  // Sfocatura soggetto se in MF e distante dal soggetto reale
  const focusErr = shared.focusMode === "MF"
    ? Math.abs(Math.log2(Math.max(0.15, focusM) / Math.max(0.15, distM)))
    : 0;
  const subjBlur = shared.focusMode === "MF" ? clamp(focusErr * (2.6 + (didactic.focalMm / 120) / Math.sqrt(n)), 0, 8) : 0;

  // Motion blur soggetto & teleobiettivo
  const motionBlur = isTeleShake ? clamp(Math.log2(sec * didactic.focalMm) * 1.4, 0.6, 5.5) : 0;
  const runnerBlur = didactic.showMotionSubject ? clamp(Math.log2(Math.max(1, sec * 250)) * 1.2, 0, 6.5) : 0;

  // Posizione camera trascinabile
  const panX = clamp(didactic.panX, -90, 90);
  const panY = clamp(didactic.panY, -45, 45);

  // Colori cielo/terra influenzati dal CPL
  const skyTop = didactic.cplEnabled && preset.ev >= 11 ? "#123b82" : preset.skyTop;
  const groundCol = isLog ? "#6f736f" : preset.ground;
  const lightsOpacity = preset.nightLights ? 0.96 : 0.42;

  const bokehRadius = clamp(4 + lightBokehBlur * 0.95, 3.5, 19);

  stage.innerHTML = `
    <defs>
      <linearGradient id="proSkyGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${skyTop}"/>
        <stop offset="100%" stop-color="${preset.skyBottom}"/>
      </linearGradient>
      <filter id="proWbFilter" color-interpolation-filters="sRGB">
        <feColorMatrix type="matrix" values="${wbR} 0 0 0 0  0 ${wbG} 0 0 0  0 0 ${wbB} 0 0  0 0 0 1 0"/>
      </filter>
      <filter id="proBlurTree" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="${treeBlur.toFixed(2)}"/>
      </filter>
      <filter id="proBlurLights" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="${(lightBokehBlur * 0.72).toFixed(2)}"/>
      </filter>
      <filter id="proBlurSubj" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="${subjBlur.toFixed(2)}"/>
      </filter>
      <filter id="proShakeBlur" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="${motionBlur.toFixed(2)} ${(motionBlur * 0.18).toFixed(2)}"/>
      </filter>
      <filter id="proRunnerBlur" x="-30%" y="-20%" width="160%" height="140%">
        <feGaussianBlur stdDeviation="${runnerBlur.toFixed(2)} 0"/>
      </filter>
    </defs>

    <g filter="url(#proWbFilter)">
      <g ${isTeleShake ? 'filter="url(#proShakeBlur)"' : ""}>
        <!-- Cielo e suolo -->
        <rect x="0" y="0" width="360" height="220" fill="url(#proSkyGrad)"/>
        <rect x="0" y="${horizonY}" width="360" height="${220 - horizonY}" fill="${groundCol}"/>

        <!-- Montagne/alberi sullo sfondo -->
        <g transform="translate(${180 + panX * 0.35}, ${horizonY + panY * 0.25}) scale(${bgTreeScale.toFixed(2)})" filter="url(#proBlurTree)">
          <rect x="-122" y="-34" width="12" height="36" fill="#4f3728"/>
          <circle cx="-116" cy="-54" r="24" fill="#2e5c3e"/>
          <circle cx="-102" cy="-42" r="16" fill="#3b734e"/>

          <rect x="-56" y="-28" width="10" height="30" fill="#4a3325"/>
          <polygon points="-51,-72 -73,-24 -29,-24" fill="#274f38"/>

          <rect x="46" y="-34" width="12" height="36" fill="#4f3728"/>
          <circle cx="52" cy="-56" r="25" fill="#2b553b"/>
          <circle cx="67" cy="-43" r="17" fill="#3c754f"/>

          <rect x="110" y="-28" width="10" height="30" fill="#4a3325"/>
          <polygon points="115,-68 95,-24 135,-24" fill="#244a35"/>
        </g>

        <!-- Lucine bokeh (tra soggetto e sfondo) -->
        <g transform="translate(${180 + panX * 0.6}, ${horizonY - 38 + panY * 0.5}) scale(${lightsScale.toFixed(2)})" filter="url(#proBlurLights)" opacity="${lightsOpacity}">
          <path d="M-190,-18 Q0,20 190,-18" fill="none" stroke="rgba(255,245,220,0.35)" stroke-width="1"/>
          <circle cx="-120" cy="-2" r="${bokehRadius}" fill="#ffcf6e" opacity="0.88"/>
          <circle cx="-72" cy="6" r="${bokehRadius * 0.92}" fill="#ff9e6b" opacity="0.86"/>
          <circle cx="-26" cy="10" r="${bokehRadius}" fill="#fff0b8" opacity="0.9"/>
          <circle cx="26" cy="10" r="${bokehRadius * 0.95}" fill="#ff6ec4" opacity="0.84"/>
          <circle cx="76" cy="5" r="${bokehRadius}" fill="#8ad8ff" opacity="0.86"/>
          <circle cx="122" cy="-3" r="${bokehRadius * 0.9}" fill="#ffcf6e" opacity="0.88"/>
        </g>

        <!-- Elemento in movimento -->
        ${didactic.showMotionSubject ? `
          <g transform="translate(0, ${horizonY + 26 + panY * 0.7})" filter="url(#proRunnerBlur)">
            <g class="pro-runner-anim">
              <circle cx="0" cy="-12" r="9" fill="#d81f79" stroke="#fbf7ef" stroke-width="1.5"/>
              <path d="M-6 -12 Q0 -18 6 -12 Q0 -6 -6 -12" fill="none" stroke="#fbf7ef" stroke-width="1.2"/>
            </g>
          </g>` : ""}

        <!-- Soggetto principale -->
        <g transform="translate(${180 + panX}, ${horizonY + 34 + panY}) scale(${subjBaseScale.toFixed(2)})" filter="url(#proBlurSubj)">
          ${buildSubjectSvg(didactic.subjectType, didactic.macroMode)}
        </g>

        <!-- Cartellino di riferimento colori (Scala Colori / Bianchi) -->
        <g transform="translate(8, 150)">
          <rect x="0" y="0" width="98" height="39" rx="4" fill="#1b1c22" stroke="#fbf7ef" stroke-width="1" opacity="0.92"/>
          <text x="49" y="8" text-anchor="middle" font-size="6.1" font-weight="800" fill="#f3ece0" letter-spacing="0.3">BIANCO &amp; COLORI</text>
          <!-- Riga neutri: Bianco, Grigio, Nero -->
          <rect x="4" y="11" width="28" height="10" rx="1.5" fill="#ffffff" stroke="#666" stroke-width="0.4"/>
          <rect x="35" y="11" width="28" height="10" rx="1.5" fill="#9a9a9a" stroke="#666" stroke-width="0.4"/>
          <rect x="66" y="11" width="28" height="10" rx="1.5" fill="#181818" stroke="#666" stroke-width="0.4"/>
          <!-- Riga 6 colori saturi -->
          <rect x="4" y="24" width="14" height="11" rx="1.5" fill="#d93838"/>
          <rect x="19.2" y="24" width="14" height="11" rx="1.5" fill="#f2c929"/>
          <rect x="34.4" y="24" width="14" height="11" rx="1.5" fill="#2ea85d"/>
          <rect x="49.6" y="24" width="14" height="11" rx="1.5" fill="#28a9c8"/>
          <rect x="64.8" y="24" width="14" height="11" rx="1.5" fill="#2c60cc"/>
          <rect x="80" y="24" width="14" height="11" rx="1.5" fill="#d81f79"/>
        </g>
      </g>
    </g>
  `;

  if (hud) {
    const fStr = formatAperture(n);
    const sStr = `${formatShutter(sec)}s`;
    const evStr = shared.mode === "M" ? `M ${formatEv(evDelta)}` : formatEv(EV_STEPS[shared.evCompIdx]);
    hud.textContent = `${sStr} · ${fStr} · ISO ${iso} · ${didactic.focalMm}mm · ${shared.focusMode} ${formatDist(focusM)} · ${evStr} EV`;
  }
}

function renderDidacticSideDiagram(dof: DofResult, focusM: number): void {
  const svg = document.getElementById("proDidSideDiagram");
  if (!svg) return;

  const w = 360;
  const h = 164;
  const camX = 32;
  const groundY = 136;
  const bgAbsM = didactic.subjectDistanceM + didactic.bgDistanceM;
  const maxDistM = didactic.macroMode
    ? Math.max(1.8, bgAbsM * 1.15)
    : Math.max(didactic.subjectType === "house" ? 36 : 22, bgAbsM * 1.12);
  const usableW = w - camX - 24;

  const xOfM = (m: number): number => {
    if (!Number.isFinite(m)) return w - 12;
    return camX + clamp((m / maxDistM) * usableW, 0, usableW);
  };

  const camY = groundY - clamp((didactic.cameraHeightM / 2.4) * 86, 14, 82);
  const subjX = xOfM(didactic.subjectDistanceM);
  const bgX = xOfM(bgAbsM);
  const nearX = xOfM(dof.nearM);
  const farX = xOfM(dof.farM);
  const hypX = xOfM(dof.hyperfocalM);
  const focusX = xOfM(focusM);

  // Cono verticale FoV
  const halfAngle = Math.min(0.62, (dof.vFovDeg * Math.PI) / 360);
  const endX = w - 12;
  const dx = endX - camX;
  const coneTopY = clamp(camY - Math.tan(halfAngle) * dx, 6, groundY);
  const coneBotY = clamp(camY + Math.tan(halfAngle) * dx, 10, groundY);

  const stepTick = didactic.macroMode ? 0.5 : maxDistM > 40 ? 10 : maxDistM > 26 ? 8 : 5;
  const ticks: number[] = [];
  for (let t = stepTick; t < maxDistM - stepTick * 0.2; t += stepTick) ticks.push(Number(t.toFixed(1)));

  const halo = `style="paint-order:stroke;stroke:#fbf7ef;stroke-width:3px;stroke-linejoin:round;"`;

  const subjIcon = didactic.subjectType === "house"
    ? `<rect x="${subjX - 16}" y="${groundY - 46}" width="32" height="46" fill="transparent"/>
       <rect x="${subjX - 11}" y="${groundY - 26}" width="22" height="26" fill="#d81f79" rx="1"/>
       <polygon points="${subjX - 14},${groundY - 26} ${subjX},${groundY - 40} ${subjX + 14},${groundY - 26}" fill="#b01661"/>
       <rect x="${subjX - 3}" y="${groundY - 12}" width="6" height="12" fill="#fbf7ef"/>
       <text x="${clamp(subjX, 42, w - 26)}" y="${groundY - 45}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#d81f79" ${halo}>Sogg.</text>`
    : `<rect x="${subjX - 14}" y="${groundY - 56}" width="28" height="56" fill="transparent"/>
       <circle cx="${subjX}" cy="${groundY - 40}" r="6" fill="#d81f79"/>
       <rect x="${subjX - 5}" y="${groundY - 33}" width="10" height="21" rx="3" fill="#d81f79"/>
       <line x1="${subjX - 3}" y1="${groundY - 12}" x2="${subjX - 3}" y2="${groundY}" stroke="#d81f79" stroke-width="3"/>
       <line x1="${subjX + 3}" y1="${groundY - 12}" x2="${subjX + 3}" y2="${groundY}" stroke="#d81f79" stroke-width="3"/>
       <text x="${clamp(subjX, 42, w - 26)}" y="${groundY - 50}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#d81f79" ${halo}>Sogg.</text>`;

  svg.dataset.maxDistM = String(maxDistM);
  const isInf = !Number.isFinite(dof.farM);
  const lockedHyp = hyperfocalLocked && shared.focusMode === "MF";
  const nearLabel = lockedHyp ? `½ Iperf.` : formatDist(dof.nearM);

  svg.innerHTML = `
    <!-- Sfondo griglia carta -->
    <rect x="0" y="0" width="${w}" height="${h}" rx="10" fill="#fbf7ef"/>
    <line x1="12" y1="${groundY}" x2="${w - 10}" y2="${groundY}" stroke="#1e3b9b" stroke-opacity="0.35" stroke-width="1.5"/>

    <!-- Cono campo visivo -->
    <polygon points="${camX},${camY} ${endX},${coneTopY} ${endX},${coneBotY}" fill="rgba(30,59,155,0.09)" stroke="rgba(30,59,155,0.35)" stroke-dasharray="4 3" stroke-width="1"/>

    <!-- Zona nitida (Inizio -> Fine) -->
    <rect x="${nearX}" y="17" width="${Math.max(3, farX - nearX)}" height="${groundY - 17}" fill="rgba(111,32,136,0.14)" stroke="#6f2088" stroke-width="1.2"/>
    <text x="${Math.min(w - 52, Math.max(nearX + 42, (nearX + farX) / 2))}" y="28" text-anchor="middle" font-size="8.3" font-weight="800" fill="#6f2088">${isInf ? "NITIDO → ∞" : "ZONA NITIDA"}</text>
    <text x="${clamp(nearX, 42, w - 34)}" y="13" text-anchor="middle" font-size="7.3" font-weight="800" fill="#6f2088">${nearLabel}</text>

    <!-- Linea Iperfocale (sempre visibile anche oltre il bordo destro!) -->
    ${dof.hyperfocalM <= maxDistM ? `
      <line x1="${hypX}" y1="40" x2="${hypX}" y2="${groundY}" stroke="#1e3b9b" stroke-width="1.4" stroke-dasharray="2 2"/>
      <text x="${clamp(hypX, 42, w - 26)}" y="39" text-anchor="middle" font-size="8" font-weight="900" fill="#1e3b9b" ${halo}>Iperf.</text>
    ` : `
      <rect x="${w - 80}" y="31" width="68" height="14" rx="4" fill="#1e3b9b"/>
      <text x="${w - 46}" y="41" text-anchor="middle" font-size="7.2" font-weight="800" fill="#fbf7ef">Iperf. → ${formatDist(dof.hyperfocalM)}</text>
    `}

    <!-- Linea piano di fuoco -->
    ${focusM <= maxDistM ? `
      <line x1="${focusX}" y1="50" x2="${focusX}" y2="${groundY}" stroke="#d81f79" stroke-width="1.9" stroke-dasharray="3 2"/>
      <text x="${clamp(focusX, 50, w - 34)}" y="52" text-anchor="middle" font-size="7.6" font-weight="800" fill="#d81f79" ${halo}>${lockedHyp ? "Fuoco = Iperf." : "Fuoco"}</text>
    ` : `
      <text x="${w - 14}" y="58" text-anchor="end" font-size="7.5" font-weight="800" fill="#d81f79" ${halo}>Fuoco → ${formatDist(focusM)}</text>
    `}

    <!-- Sfondo trascinabile (alberi) -->
    <g class="pro-diag-bg" data-drag-bg="1" style="cursor:ew-resize;">
      <rect x="${bgX - 16}" y="${groundY - 64}" width="32" height="64" fill="transparent"/>
      <rect x="${bgX - 3}" y="${groundY - 26}" width="6" height="26" fill="#5c402c"/>
      <circle cx="${bgX}" cy="${groundY - 38}" r="14" fill="#2e6b46" stroke="#1f4d31" stroke-width="1.2"/>
      <circle cx="${bgX - 7}" cy="${groundY - 32}" r="8" fill="#3a8256"/>
      <circle cx="${bgX + 7}" cy="${groundY - 32}" r="8" fill="#3a8256"/>
      <text x="${clamp(bgX, 42, w - 28)}" y="${groundY - 56}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#1f4d31" ${halo}>Sfondo</text>
    </g>

    <!-- Fotocamera trascinabile in alto/basso per regolare altezza -->
    <g class="pro-diag-cam" data-drag-cam="1" style="cursor:ns-resize;">
      <rect x="0" y="16" width="52" height="${groundY - 16}" fill="transparent"/>
      <line x1="${camX}" y1="${camY}" x2="${camX}" y2="${groundY}" stroke="#161c36" stroke-width="2" stroke-dasharray="2 2"/>
      <rect x="${camX - 16}" y="${camY - 9}" width="18" height="14" rx="3" fill="#161c36"/>
      <rect x="${camX + 2}" y="${camY - 6}" width="8" height="8" rx="1.5" fill="#1e3b9b"/>
      <circle cx="${camX - 7}" cy="${camY - 2}" r="2.5" fill="#d81f79"/>
      <text x="${camX - 7}" y="${Math.max(24, camY - 14)}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#1e3b9b" ${halo}>↕</text>
      <text x="${camX - 7}" y="${groundY + 17}" text-anchor="middle" font-size="7.6" font-weight="800" fill="#1e3b9b">${didactic.cameraHeightM.toFixed(1)}m</text>
    </g>

    <!-- Soggetto trascinabile -->
    <g class="pro-diag-subject" data-drag-subj="1" style="cursor:ew-resize;">
      ${subjIcon}
    </g>

    <!-- Scala distanze -->
    ${ticks.map((t) => {
      const tx = xOfM(t);
      return `<line x1="${tx}" y1="${groundY}" x2="${tx}" y2="${groundY + 5}" stroke="#5a586e" stroke-width="1"/>
              <text x="${tx}" y="${groundY + 17}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#5a586e">${formatDist(t)}</text>`;
    }).join("")}
  `;
}

/* =========================================================
   LIFECYCLE PUBBLICO & BINDING EVENTI
   ========================================================= */
export function setProSimTab(tab: ProTab): void {
  activeTab = tab;
  const view = document.getElementById("view-pro-simulator");
  if (view) view.setAttribute("data-pro-tab", tab);

  document.querySelectorAll<HTMLElement>("[data-pro-tab-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pro-tab-btn") === tab);
  });

  const livePanel = document.getElementById("proLivePanel");
  const didPanel = document.getElementById("proDidacticPanel");
  if (livePanel) livePanel.style.display = tab === "live" ? "flex" : "none";
  if (didPanel) didPanel.style.display = tab === "didactic" ? "flex" : "none";

  if (tab === "live") {
    renderLiveControlsUI();
    startLiveRearCamera().catch(() => {});
  } else {
    stopMeterLoop();
    stopCamera().catch(() => {});
    enforceVariableZoomAperture();
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  }
}

export async function openProSimulator(initialTab: ProTab = "live"): Promise<void> {
  if (!hostRef) return;
  if (savedFacingMode === null) savedFacingMode = getFacingMode();
  hostRef.switchView("view-pro-simulator");
  syncMuteButtons();
  setProSimTab(initialTab);
}

export async function closeProSimulator(): Promise<void> {
  stopMeterLoop();
  closeProPreviewModal();
  await stopCamera();
  if (savedFacingMode !== null) {
    setFacingMode(savedFacingMode);
    savedFacingMode = null;
  }
  hostRef?.refreshHomeStatus();
  hostRef?.switchView("view-home");
}

function wireKnurledDialDrag(): void {
  const dial = document.getElementById("proThumbDialPad");
  if (!dial) return;

  let dragging = false;
  let lastAngle = 0;
  let accumDeg = 0;

  const angleFromEvent = (ev: PointerEvent): number => {
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
  };

  dial.addEventListener("pointerdown", (ev) => {
    // Non interferire con i pulsanti − / + interni
    if ((ev.target as HTMLElement)?.closest("button")) return;
    dragging = true;
    lastAngle = angleFromEvent(ev);
    accumDeg = 0;
    try { dial.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
  });

  dial.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const cur = angleFromEvent(ev);
    let delta = cur - lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    lastAngle = cur;
    accumDeg += delta;

    const stepDeg = 16;
    while (Math.abs(accumDeg) >= stepDeg) {
      const dir: 1 | -1 = accumDeg > 0 ? 1 : -1;
      stepParameter(activeDial, dir);
      accumDeg -= dir * stepDeg;
    }
  });

  const end = (ev: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try { dial.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
  };
  dial.addEventListener("pointerup", end);
  dial.addEventListener("pointercancel", end);
}

function classifyShotType(subject: SubjectType, macroMode: boolean, coverage: number): string {
  if (macroMode) {
    if (coverage >= 1.35) return "Macro / Dettaglio";
    if (coverage >= 0.78) return "Primo piano";
    if (coverage >= 0.45) return "Campo stretto";
    if (coverage >= 0.24) return "Campo medio";
    return "Campo largo";
  }
  if (subject === "house") {
    if (coverage >= 1.55) return "Dettaglio";
    if (coverage >= 1.02) return "Campo stretto";
    if (coverage >= 0.70) return "Totale";
    if (coverage >= 0.40) return "Campo medio";
    if (coverage >= 0.22) return "Campo largo";
    if (coverage >= 0.11) return "Campo lungo";
    return "Campo lunghissimo";
  }
  if (subject === "desk") {
    if (coverage >= 2.90) return "Dettaglio";
    if (coverage >= 1.95) return "Primissimo piano";
    if (coverage >= 1.35) return "Primo piano";
    if (coverage >= 0.92) return "Piano medio";
    if (coverage >= 0.58) return "Totale";
    if (coverage >= 0.32) return "Campo medio";
    if (coverage >= 0.15) return "Campo lungo";
    return "Campo lunghissimo";
  }
  // Persona in piedi (1.72 m): scala ufficiale Piani / Campi
  if (coverage >= 3.80) return "Dettaglio";
  if (coverage >= 2.60) return "Primissimo piano";
  if (coverage >= 1.85) return "Primo piano";
  if (coverage >= 1.32) return "Piano medio";
  if (coverage >= 1.02) return "Piano americano";
  if (coverage >= 0.70) return "Figura intera";
  if (coverage >= 0.36) return "Campo medio";
  if (coverage >= 0.16) return "Campo lungo";
  return "Campo lunghissimo";
}

function wireDiagramAndSceneDrag(): void {
  // Drag fotocamera (verticale -> altezza), soggetto (orizzontale) o sfondo (orizzontale)
  const diag = document.getElementById("proDidSideDiagram");
  if (diag) {
    let dragMode: "cam" | "subj" | "bg" | null = null;
    const distFromEvent = (ev: PointerEvent): number => {
      const rect = diag.getBoundingClientRect();
      const xSvg = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 360;
      const maxDistM = Number(diag.dataset.maxDistM) || (didactic.macroMode ? 1.8 : 22);
      return ((xSvg - 32) / (360 - 32 - 24)) * maxDistM;
    };
    const heightFromEvent = (ev: PointerEvent): number => {
      const rect = diag.getBoundingClientRect();
      const ySvg = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 164;
      const rawH = ((136 - ySvg) / 86) * 2.4;
      return clamp(Math.round(rawH * 20) / 20, 0.3, 2.2);
    };
    const updateFromPointer = (ev: PointerEvent) => {
      if (dragMode === "cam") {
        didactic.cameraHeightM = heightFromEvent(ev);
      } else if (dragMode === "bg") {
        const d = distFromEvent(ev);
        const minBg = didactic.macroMode ? 0.2 : 0.8;
        const maxBg = didactic.macroMode ? 6 : 30;
        didactic.bgDistanceM = clamp(Number((d - didactic.subjectDistanceM).toFixed(2)), minBg, maxBg);
      } else {
        const d = distFromEvent(ev);
        const minD = didactic.macroMode ? 0.15 : 0.3;
        const maxD = didactic.macroMode ? 1.2 : 35;
        didactic.subjectDistanceM = clamp(Number(d.toFixed(2)), minD, maxD);
        if (shared.focusMode === "AF") shared.focusDistanceM = didactic.subjectDistanceM;
      }
      renderDidacticAll();
    };
    diag.addEventListener("pointerdown", (ev) => {
      const target = ev.target as Element | null;
      const rect = diag.getBoundingClientRect();
      const xSvg = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 360;
      if (target?.closest("[data-drag-cam]") || xSvg < 48) dragMode = "cam";
      else if (target?.closest("[data-drag-bg]")) dragMode = "bg";
      else if (target?.closest("[data-drag-subj]")) dragMode = "subj";
      else {
        const d = distFromEvent(ev);
        const bgAbs = didactic.subjectDistanceM + didactic.bgDistanceM;
        dragMode = Math.abs(d - bgAbs) < Math.abs(d - didactic.subjectDistanceM) ? "bg" : "subj";
      }
      try { diag.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
      updateFromPointer(ev);
    });
    diag.addEventListener("pointermove", (ev) => {
      if (!dragMode) return;
      updateFromPointer(ev);
    });
    const end = (ev: PointerEvent) => {
      if (!dragMode) return;
      dragMode = null;
      try { diag.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    };
    diag.addEventListener("pointerup", end);
    diag.addEventListener("pointercancel", end);
  }

  // Drag-to-pan fotocamera dentro al mirino live didattico
  const sceneFrame = document.getElementById("proDidSceneFrame");
  if (sceneFrame) {
    let panDragging = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    sceneFrame.addEventListener("pointerdown", (ev) => {
      if ((ev.target as HTMLElement)?.closest("button")) return;
      panDragging = true;
      startX = ev.clientX;
      startY = ev.clientY;
      origX = didactic.panX;
      origY = didactic.panY;
      try { sceneFrame.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    });
    sceneFrame.addEventListener("pointermove", (ev) => {
      if (!panDragging) return;
      didactic.panX = clamp(origX + (ev.clientX - startX) * 0.65, -90, 90);
      didactic.panY = clamp(origY + (ev.clientY - startY) * 0.55, -45, 45);
      renderDidacticAll();
    });
    const end = (ev: PointerEvent) => {
      if (!panDragging) return;
      panDragging = false;
      try { sceneFrame.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    };
    sceneFrame.addEventListener("pointerup", end);
    sceneFrame.addEventListener("pointercancel", end);
  }
}

export function initProSimulator(host: ProSimHost): void {
  if (initialized) return;
  initialized = true;
  hostRef = host;

  populateDidacticStaticControls();

  // Header
  onId("proSimBackHomeBtn", "click", () => { closeProSimulator().catch(() => {}); });
  document.querySelectorAll<HTMLElement>("[data-pro-tab-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-pro-tab-btn") === "didactic" ? "didactic" : "live";
      setProSimTab(next);
    });
  });

  // Live Camera Mode & Focus
  document.querySelectorAll<HTMLElement>("[data-pro-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.getAttribute("data-pro-mode") as ProMode;
      shared.mode = m;
      tickFeedback();
      if (m !== "M") {
        solveExposureTriangle(activeTab === "live" ? liveSceneEv : getEffectiveSceneEv(true), activeTab === "didactic");
      }
      renderLiveControlsUI();
      if (activeTab === "didactic") renderDidacticAll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-pro-focus-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const fm = btn.getAttribute("data-pro-focus-mode") as FocusMode;
      shared.focusMode = fm;
      if (fm === "AF") {
        hyperfocalLocked = false;
        if (activeDial === "focus") activeDial = "ev";
      } else {
        activeDial = "focus";
      }
      tickFeedback();
      applyLiveFocusHardware().catch(() => {});
      renderLiveControlsUI();
      if (activeTab === "didactic") renderDidacticAll();
    });
  });

  // 4 display cliccabili per collegare la ghièra XL
  document.querySelectorAll<HTMLElement>("[data-pro-dial]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.getAttribute("data-pro-dial");
      if (k === "aux") {
        activeDial = shared.focusMode === "MF" ? "focus" : "ev";
      } else if (k === "aperture" || k === "shutter" || k === "iso") {
        activeDial = k;
      }
      tickFeedback();
      renderLiveControlsUI();
    });
  });

  // Ghièra XL + / - e drag circolare
  onId("proDialMinusBtn", "click", () => stepParameter(activeDial, -1));
  onId("proDialPlusBtn", "click", () => stepParameter(activeDial, 1));
  wireKnurledDialDrag();

  // Pulsanti affiancati landscape/desktop
  onId("proDeskApMinus", "click", () => stepParameter("aperture", -1));
  onId("proDeskApPlus", "click", () => stepParameter("aperture", 1));
  onId("proDeskShMinus", "click", () => stepParameter("shutter", -1));
  onId("proDeskShPlus", "click", () => stepParameter("shutter", 1));
  onId("proDeskIsoMinus", "click", () => stepParameter("iso", -1));
  onId("proDeskIsoPlus", "click", () => stepParameter("iso", 1));
  onId("proDeskEvMinus", "click", () => stepParameter("ev", -1));
  onId("proDeskEvPlus", "click", () => stepParameter("ev", 1));

  // Peaking, Histogram, HW/SIM badge
  onId("proPeakingBtn", "click", () => {
    peakingEnabled = !peakingEnabled;
    if (peakingEnabled && shared.focusMode === "AF") {
      shared.focusMode = "MF";
      activeDial = "focus";
      applyLiveFocusHardware().catch(() => {});
    }
    tickFeedback();
    renderLiveControlsUI();
  });

  onId("proHistToggleBtn", "click", () => {
    histogramVisible = !histogramVisible;
    renderLiveControlsUI();
  });

  onId("proHwSimBadgeBtn", "click", () => {
    const pop = document.getElementById("proHwSimPopover");
    pop?.classList.toggle("open");
  });
  onId("proHwSimCloseBtn", "click", () => {
    document.getElementById("proHwSimPopover")?.classList.remove("open");
  });

  // Scatto pulito
  onId("proShutterBtn", "click", () => {
    captureProSimPhoto().catch(() => {});
  });

  // Post-shot preview modal
  onId("proPreviewCloseBtn", "click", closeProPreviewModal);
  onId("proPreviewSaveBtn", "click", () => {
    if (!lastCapturedBlob) return;
    downloadSingleBlob(lastCapturedBlob, lastCapturedName);
    showToast("Foto salvata in JPG!", { tone: "ok" });
  });
  onId("proPreviewShareBtn", "click", () => {
    shareOrSaveProShot().catch(() => {});
  });

  // Didattica controls
  onId("proDidFocalSlider", "input", (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    didactic.focalMm = clamp(Math.round(v), 14, 600);
    enforceVariableZoomAperture();
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proPresetFisheyeBtn", "click", () => setDidacticFocal(14));
  onId("proPreset24600Btn", "click", () => setDidacticFocal(24));
  onId("proPreset100400Btn", "click", () => setDidacticFocal(200));

  onId("proDidVarZoomToggle", "change", (e) => {
    didactic.variableApertureZoom = (e.target as HTMLInputElement).checked;
    enforceVariableZoomAperture();
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidIsoSelect", "change", (e) => {
    shared.isoIdx = Number((e.target as HTMLSelectElement).value);
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    tickFeedback();
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidShutterSelect", "change", (e) => {
    shared.shutterIdx = Number((e.target as HTMLSelectElement).value);
    if (shared.mode === "A") shared.mode = "M";
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    tickFeedback();
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidEvSlider", "input", (e) => {
    shared.evCompIdx = Number((e.target as HTMLInputElement).value);
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidDistSlider", "input", (e) => {
    didactic.subjectDistanceM = Number((e.target as HTMLInputElement).value);
    if (shared.focusMode === "AF") shared.focusDistanceM = didactic.subjectDistanceM;
    renderDidacticAll();
  });

  onId("proDidBgDistSlider", "input", (e) => {
    didactic.bgDistanceM = Number((e.target as HTMLInputElement).value);
    renderDidacticAll();
  });

  let prevCamMoveVal = 0;
  onId("proDidCamMoveSlider", "input", (e) => {
    // Spostare la camera avanti (+) o indietro (-) rispetto all'intera scena mantiene fissa la distanza tra soggetto e sfondo
    const nextOffset = Number((e.target as HTMLInputElement).value);
    const delta = nextOffset - prevCamMoveVal;
    prevCamMoveVal = nextOffset;
    didactic.cameraOffsetM = nextOffset;
    const minD = didactic.macroMode ? 0.15 : 0.3;
    const maxD = didactic.macroMode ? 1.2 : 35;
    // Muoversi in avanti avvicina la camera sia al soggetto sia allo sfondo (stessa delta su subjectDistanceM, bgDistanceM resta invariato!)
    didactic.subjectDistanceM = clamp(Number((didactic.subjectDistanceM - delta).toFixed(2)), minD, maxD);
    if (shared.focusMode === "AF") shared.focusDistanceM = didactic.subjectDistanceM;
    renderDidacticAll();
  });

  onId("proDidHeightSlider", "input", (e) => {
    didactic.cameraHeightM = Number((e.target as HTMLInputElement).value);
    renderDidacticAll();
  });

  onId("proDidSubjectSelect", "change", (e) => {
    didactic.subjectType = (e.target as HTMLSelectElement).value as SubjectType;
    if (didactic.subjectType === "house" && didactic.subjectDistanceM < 10 && !didactic.macroMode) {
      didactic.subjectDistanceM = 12;
      didactic.bgDistanceM = Math.max(didactic.bgDistanceM, 10);
      if (shared.focusMode === "AF") shared.focusDistanceM = didactic.subjectDistanceM;
    }
    renderDidacticAll();
  });

  onId("proDidMacroToggle", "change", (e) => {
    didactic.macroMode = (e.target as HTMLInputElement).checked;
    didactic.subjectDistanceM = didactic.macroMode ? 0.35 : 2.2;
    didactic.bgDistanceM = didactic.macroMode ? 0.8 : 4.5;
    didactic.cameraOffsetM = 0;
    prevCamMoveVal = 0;
    if (shared.focusMode === "AF") shared.focusDistanceM = didactic.subjectDistanceM;
    renderDidacticAll();
  });

  document.querySelectorAll<HTMLElement>("[data-pro-units]").forEach((btn) => {
    btn.addEventListener("click", () => {
      didactic.units = btn.getAttribute("data-pro-units") === "imperial" ? "imperial" : "metric";
      renderDidacticAll();
    });
  });

  onId("proDidFocusAfBtn", "click", () => {
    hyperfocalLocked = false;
    shared.focusMode = "AF";
    shared.focusDistanceM = didactic.subjectDistanceM;
    tickFeedback();
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidHyperfocalBtn", "click", () => {
    const dof = computeDof35mm(didactic.focalMm, APERTURES[shared.apertureIdx], didactic.subjectDistanceM);
    hyperfocalLocked = true;
    shared.focusMode = "MF";
    shared.focusDistanceM = dof.hyperfocalM;
    tickFeedback();
    showToast(`Agganciato a Iperfocale = ${formatDist(dof.hyperfocalM)} (nitido da ${formatDist(dof.hyperfocalM / 2)} a ∞)`, { tone: "ok", durationMs: 2800 });
    renderDidacticAll();
    renderLiveControlsUI();
  });

  onId("proDidLightSelect", "change", (e) => {
    didactic.lightingId = (e.target as HTMLSelectElement).value;
    const p = getLightingPreset(didactic.lightingId);
    didactic.lightKelvin = p.kelvin;
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  });

  onId("proDidLightIntSlider", "input", (e) => {
    didactic.lightIntensityOffset = Number((e.target as HTMLInputElement).value);
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  });

  onId("proDidLightKSlider", "input", (e) => {
    didactic.lightKelvin = Number((e.target as HTMLInputElement).value);
    renderDidacticAll();
  });

  document.querySelectorAll<HTMLElement>("[data-pro-wb-auto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      didactic.wbMode = btn.getAttribute("data-pro-wb-auto") === "no" ? "fixed" : "auto";
      tickFeedback();
      renderDidacticAll();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-pro-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      didactic.profile = btn.getAttribute("data-pro-profile") === "log" ? "log" : "standard";
      renderDidacticAll();
    });
  });

  onId("proDidNdSelect", "change", (e) => {
    didactic.ndFilterId = (e.target as HTMLSelectElement).value;
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  });

  onId("proDidVndSlider", "input", (e) => {
    didactic.vndStops = Number((e.target as HTMLInputElement).value);
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  });

  onId("proDidCplToggle", "change", (e) => {
    didactic.cplEnabled = (e.target as HTMLInputElement).checked;
    solveExposureTriangle(getEffectiveSceneEv(true), true);
    renderDidacticAll();
  });

  onId("proDidUvToggle", "change", (e) => {
    didactic.uvEnabled = (e.target as HTMLInputElement).checked;
    renderDidacticAll();
  });

  onId("proDidMotionToggle", "change", (e) => {
    didactic.showMotionSubject = (e.target as HTMLInputElement).checked;
    renderDidacticAll();
  });

  onId("proDidCenterBtn", "click", () => {
    didactic.panX = 0;
    didactic.panY = 0;
    renderDidacticAll();
  });

  onId("proDidApplyToLiveBtn", "click", () => {
    tickFeedback();
    showToast("Impostazioni applicate a Live Camera!", { tone: "ok", durationMs: 1800 });
    setProSimTab("live");
  });

  wireDiagramAndSceneDrag();
  wireProHelpAndGuide();
  renderLiveControlsUI();
  renderDidacticAll();
}

const PRO_HELP_ITEMS: Record<string, { title: string; body: string; tip: string; deep: string }> = {
  mirino: {
    title: "Mirino (35mm Full Frame)",
    body: "Mostra l’anteprima reale dell’inquadratura, della luminosità e dello sfocato sul formato standard 35mm Full Frame.",
    tip: "Trascina il soggetto per spostarlo; tocca «Centra» per rimetterlo in mezzo.",
    deep: "Nel formato 35mm Full Frame il sensore misura 36 × 24 mm, esattamente come un fotogramma di pellicola storica. Tutti gli obiettivi (14mm, 50mm, 200mm) producono qui il loro angolo di campo reale senza fattore di crop. Il cartellino «Bianco & Colori» in basso a sinistra funge da riferimento fisso: quando il bilanciamento automatico del bianco (WB Auto) è su NO, vedi subito come la luce altera il bianco, il grigio e i sei colori primari/secondari."
  },
  inquadratura: {
    title: "Tipo di inquadratura (Campi e Piani)",
    body: "Indica la scala dell’inquadratura usando la terminologia fotografica e cinematografica italiana, calcolata in base a quanto spazio occupa il soggetto rispetto al fotogramma.",
    tip: "Cambia zoom o distanza del soggetto per passare da Campo lungo a Figura intera, Piano americano o Primo piano.",
    deep: "Nella tradizione italiana si distinguono «campi» (quando domina l’ambiente o un edificio come la casa: Campo lunghissimo, Campo lungo, Campo largo, Campo medio, Totale, Campo stretto) e «piani» (riferiti alla figura umana: Figura intera, Piano americano dalle ginocchia in su, Piano medio o mezzo busto, Primo piano, Primissimo piano e Dettaglio). Il risultato dipende sia dalla distanza dal soggetto sia dalla lunghezza focale usata."
  },
  esposimetro: {
    title: "Esposimetro (−3 … 0 … +3 EV)",
    body: "Indica se la foto sta uscendo troppo scura (−), corretta (0 · OK) oppure troppo chiara (+).",
    tip: "In modalità M (Manuale) sposta diaframma, tempo o ISO finché la tacca si ferma vicino allo 0.",
    deep: "L’esposimetro confronta due numeri: la luce reale presente nella scena (diminuita da eventuali filtri ND o CPL) e la luce che le impostazioni della fotocamera (f/, tempo, ISO) riescono a raccogliere. La differenza si misura in EV (stop): ogni +1 EV raddoppia la luce che arriva sul sensore, ogni −1 EV la dimezza. Tra −0.3 e +0.3 EV l’esposizione è bilanciata (verde). In A, S e P la fotocamera sposta automaticamente il parametro libero per restare allo 0 (o al valore scelto in Comp. EV)."
  },
  vicino: {
    title: "Inizio nitido",
    body: "È la distanza minima dalla fotocamera da cui gli oggetti cominciano a risultare nitidi.",
    tip: "Tutto ciò che sta più vicino di questo valore appare sfocato.",
    deep: "In ottica una lente mette a fuoco perfettamente un solo piano sottile. Davanti a quel piano esiste comunque una fascia in cui i punti restano così piccoli (entro il «circolo di confusione», qui 0,030 mm) da sembrare nitidi all’occhio umano. Il limite anteriore di quella fascia è «Inizio nitido». Quando agganci l’Iperfocale, l’inizio nitido cade esattamente a metà della distanza iperfocale."
  },
  lontano: {
    title: "Fine nitido",
    body: "È la distanza massima fino alla quale gli oggetti restano nitidi. Se vedi ∞, resta nitido fino all’orizzonte.",
    tip: "Oltre questo punto lo sfondo sfoca progressivamente.",
    deep: "Man mano che chiudi il diaframma (f/8, f/11), usi un grandangolo (14–28mm) o ti allontani dal soggetto, il limite posteriore arretra rapidamente fino a raggiungere l’infinito (∞). In media, a distanze normali, la zona nitida si estende circa 1/3 davanti al punto di fuoco e 2/3 dietro; più ti avvicini al soggetto (macro), più diventa simmetrica (quasi 50% / 50%)."
  },
  dof: {
    title: "Zona nitida (profondità di campo)",
    body: "È lo spessore totale della fascia a fuoco, calcolato come «Fine nitido» meno «Inizio nitido».",
    tip: "Dipende da zoom, diaframma (f/) e distanza di messa a fuoco.",
    deep: "La profondità di campo (DoF) nasce dall’interazione di 4 fattori: lunghezza focale dell’obiettivo, apertura del diaframma, distanza di messa a fuoco e dimensione del sensore (qui fissa a 35mm Full Frame). Non esiste un valore «giusto» in assoluto: una DoF stretta (pochi centimetri) isola un ritratto; una DoF ampia (metri o infinita) racconta l’intero paesaggio."
  },
  iperfocale: {
    title: "Distanza Iperfocale",
    body: "È la distanza esatta a cui devi mettere a fuoco per avere nitidezza massima fino all’infinito (∞). Dipende solo da zoom e diaframma.",
    tip: "Premi «Aggancia Iperfocale» nello schema: sarà nitido tutto da metà di questo valore fino a ∞.",
    deep: "Se in un paesaggio metti a fuoco direttamente all’infinito (∞), sprechi metà della profondità di campo dietro l’orizzonte, dove non serve. Focheggiando invece esattamente sulla distanza iperfocale (formula ottica: H = f² / (N × CoC) + f), sposti il limite posteriore esattamente su ∞ e porti il limite anteriore più vicino possibile alla camera (esattamente a H/2). Cambiando zoom o diaframma l’Iperfocale cambia subito: per questo «Aggancia Iperfocale» la segue automaticamente."
  },
  schema: {
    title: "Schema laterale",
    body: "Vista di lato della scena: camera a sinistra, Sogg. (soggetto) e Sfondo (albero). Il rettangolo viola indica la fascia nitida; la linea magenta è il punto esatto di fuoco.",
    tip: "Trascina Sogg. o Sfondo con il dito per cambiare subito le distanze.",
    deep: "Il cono azzurro tratteggiato rappresenta l’angolo di campo verticale dell’obiettivo: si allarga col grandangolo e si stringe col teleobiettivo. La linea blu tratteggiata «Iperf.» indica sempre il valore teorico dell’iperfocale (se esce dal grafico compare come badge blu sul bordo destro). Quando il soggetto esce dal rettangolo viola risulta sfocato nel mirino."
  },
  zoom: {
    title: "Obiettivo & Zoom (focale)",
    body: "Valori bassi (14–28mm) allargano l’inquadratura e tengono molto nitido. Valori alti (85–600mm) avvicinano il soggetto e sfocano di più lo sfondo.",
    tip: "Più zoomi, più il tempo di scatto deve essere rapido per evitare il mosso (regola 1/focale).",
    deep: "La lunghezza focale (in mm) è la distanza ottica tra il centro della lente e il sensore quando si focheggia all’infinito. Più il numero cresce, più l’angolo di visione si restringe e i dettagli lontani vengono ingranditi — insieme a eventuali micro-tremori della mano. Per scattare a mano libera si usa la regola empirica del reciproco: il tempo non dovrebbe essere più lento di 1/focale (es. a 200mm almeno 1/250s)."
  },
  esposizione: {
    title: "Modalità M, A, S, P",
    body: "M: tutto manuale. A (Av): scegli diaframma f/, la camera calcola il tempo. S (Tv): scegli il tempo, la camera calcola f/. P: automatico programmato.",
    tip: "Per iniziare usa A (Av) se controlli lo sfocato, oppure S (Tv) per fermare il movimento.",
    deep: "Tutte e quattro le modalità governano lo stesso triangolo della luce (diaframma, tempo, ISO). In A (priorità di apertura) controlli la profondità di campo lasciando all’esposimetro la scelta del tempo. In S (priorità di tempi) controlli la resa del movimento (congelato o mosso creativo). In P la macchina bilancia entrambi seguendo una curva standard. In M (manuale) nessuna impostazione si muove da sola: usi l’esposimetro in alto come bussola verso lo 0."
  },
  diaframma: {
    title: "Diaframma (f/)",
    body: "È l’apertura dell’obiettivo. Numero piccolo (f/1.4) = tanta luce e sfondo molto sfocato. Numero grande (f/11) = meno luce e scena molto nitida.",
    tip: "A f/22 compare un avviso di diffrazione: l’immagine perde un po’ di micro-nitidezza.",
    deep: "Il valore f/ è un rapporto (lunghezza focale diviso diametro del foro). Poiché è un denominatore, un numero più piccolo indica un foro fisicamente più grande. Ogni «stop» intero (f/1.4 → f/2 → f/2.8 → f/4 → f/5.6 → f/8 → f/11 → f/16 → f/22) dimezza l’area del foro e quindi dimezza la luce che entra. Chiudendo molto (f/16–f/22) le onde luminose deviano leggermente sui bordi delle lamelle (diffrazione), rendendo i dettagli fini un po’ più morbidi."
  },
  tempo: {
    title: "Tempo di scatto",
    body: "Indica quanto resta aperto l’otturatore. Tempi veloci (1/1000s) congelano il movimento; tempi lenti (1/15s) fanno entrare più luce ma rischiano foto mosse.",
    tip: "Attiva «Soggetto in moto» per vedere subito l’effetto della velocità di scatto.",
    deep: "Il tempo agisce su due cose insieme: quantità di luce e resa del movimento. Raddoppiare il tempo (es. da 1/250s a 1/125s) vale esattamente +1 stop (+1 EV) di luce. Sotto 1/60s a mano libera aumentano le probabilità di micro-mosso; con un teleobiettivo servono tempi ancora più rapidi. Tempi lunghi (1/4s – 30s) su cavalletto creano l’effetto seta su acqua o scie luminose."
  },
  iso: {
    title: "ISO (sensibilità)",
    body: "Amplifica la luce letta dal sensore. ISO bassi (100–400) danno immagini pulite; ISO alti aiutano al buio ma introducono grana digitale.",
    tip: "Tienilo basso di giorno; alzalo solo quando non puoi rallentare il tempo o aprire di più f/.",
    deep: "In digitale l’ISO non cattura più fotoni dall’obiettivo: amplifica elettronicamente il segnale già arrivato sul sensore. Raddoppiare gli ISO (es. da 400 a 800) equivale a +1 stop di luminosità, ma amplifica insieme al segnale anche il rumore elettronico di fondo (grana colorata e perdita di dettaglio nelle ombre). La regola pratica è tenere ISO più bassi possibili finché diaframma e tempo restano gestibili."
  },
  ev: {
    title: "Compensazione EV",
    body: "Sposta l’esposizione automatica (A, S, P) verso foto più chiare (+) o più scure (−) a piccoli passi.",
    tip: "Utile su neve o controluce: +1 EV evita che il soggetto esca troppo scuro.",
    deep: "L’esposimetro cerca di rendere la media della scena equivalente a un grigio neutro al 18%. Se inquadri molta neve bianca, lo strumento pensa che ci sia troppa luce e sottoespone (neve grigia): impostando +1 o +1.5 EV la riporti bianca. Al contrario, su uno sfondo molto nero o notturno tende a schiarire troppo: con −1 EV proteggi atmosfera e ombre. In modalità M la compensazione viene ignorata perché decidi tu i singoli parametri."
  },
  distanze: {
    title: "Soggetto, Sfondo e Altezza",
    body: "«Soggetto» cambia la distanza camera→soggetto. «Sfondo» cambia lo spazio tra soggetto e albero dietro. «Altezza» alza o abbassa la fotocamera.",
    tip: "Allontanando lo sfondo dal soggetto aumenti lo sfocato anche senza aprire di più f/.",
    deep: "La separazione tra soggetto e sfondo dipende dal rapporto tra le due distanze. Se il soggetto è vicino alla camera e lo sfondo è molto lontano dietro di lui, l’albero esce rapidamente dalla zona nitida creando un bokeh morbido anche con obiettivi poco luminosi. L’altezza della fotocamera sposta invece la linea dell’orizzonte e cambia prospettiva e presenza psicologica del soggetto."
  },
  sposta: {
    title: "Sposta fotocamera",
    body: "Ti fa fare un passo avanti o indietro rispetto a tutta la scena: cambia insieme la distanza verso Soggetto e verso Sfondo, mantenendo fissa la distanza tra i due.",
    tip: "Avvicinarti al soggetto riduce la profondità di campo e sfoca di più lo sfondo.",
    deep: "A differenza di muovere solo lo slider «Soggetto» (che cambia la posizione del soggetto rispetto agli alberi), «Sposta» simula i tuoi piedi che camminano. È il modo più diretto per capire che lo zoom non altera la prospettiva: è solo spostarsi fisicamente avanti o indietro che cambia le proporzioni relative tra soggetto in primo piano e alberi sullo sfondo."
  },
  luce: {
    title: "Luce & Profilo immagine",
    body: "Cambia l’ora o il luogo (sole, tramonto, interni, notte) e il contrasto base dell’immagine (Standard o Log).",
    tip: "Provare la stessa scena al sole e al tramonto mostra subito come cambiano tempo, ISO ed esposimetro.",
    deep: "Ogni condizione reale ha una quantità di luce tipica (misurata in EV: sole pieno ≈ EV 15, cielo nuvoloso ≈ EV 12, interni ≈ EV 7–8, strada di notte ≈ EV 3–4). Il profilo Standard (Rec.709) applica subito contrasto e saturazione pronti all’uso. Il profilo Log comprime contrasto e colori in una curva «piatta» per conservare più dettagli nelle alte luci e nelle ombre, pronta per essere corretta in montaggio o post-produzione."
  },
  calore: {
    title: "Calore luce (Kelvin)",
    body: "Imposta il colore reale della sorgente luminosa: basso (~2500–3200 K) = calda/arancione; medio (~5500 K) = luce di giorno neutra; alto (~8000–10000 K) = fredda/blu.",
    tip: "Per vedere il cambio di tinta sulla scena e sul cartellino colori, metti «WB Auto» su NO.",
    deep: "La temperatura di colore si misura in gradi Kelvin (K) ed è una scala fisica controintuitiva: i numeri bassi indicano luci visivamente «calde» (candela ~2000 K, lampadina al tungsteno ~3200 K), mentre i numeri alti indicano luci «fredde» (cielo nuvoloso ~6500–7500 K, ombra blu ~8500–10000 K). Se WB Auto è attivo (SÌ), la fotocamera compensa e annulla gran parte della tinta; disattivandolo (NO) osservi il colore reale che colpisce il sensore."
  },
  wb: {
    title: "Bilanciamento del bianco (WB Auto)",
    body: "SÌ: la fotocamera si autoregola sui Kelvin della luce, annulla la dominante e riporta bianchi e colori neutri. NO: la camera resta fissa su 5500 K e lascia vedere la vera tinta calda o fredda della luce.",
    tip: "Guarda il cartellino «Bianco & Colori» nel mirino mentre alterni SÌ e NO con luce a 2800 K o 9000 K.",
    deep: "L’occhio umano si adatta da solo al colore della luce: un foglio bianco ci sembra bianco sia sotto una lampadina gialla sia all’ombra blu. Il sensore della fotocamera invece registra fedelmente il colore della sorgente. Quando WB Auto è su SÌ, il processore calcola quanta dominante rossa o blu è presente e applica la correzione opposta sui canali R, G e B per neutralizzare il bianco (in alcune fotocamere reali al tramonto si lascia volutamente una lieve scia calda per non spegnere l’atmosfera). Quando WB Auto è su NO, vedi l’effetto puro del calore della luce rispetto al riferimento neutro di giorno (5500 K)."
  },
  filtri: {
    title: "Filtri ottici (ND, CPL, UV)",
    body: "ND riduce la luce senza cambiare colori (occhiali da sole per l’obiettivo). CPL taglia i riflessi e scurisce il cielo. UV attenua una leggera foschia blu.",
    tip: "Usa un ND quando vuoi aprire f/1.4 o usare tempi lenti anche in pieno sole.",
    deep: "I filtri ND (Neutral Density) sottraggono stop di luce (da −1 fino a −10 stop con un ND1000) permettendo tempi molto lunghi di giorno o diaframmi aperti anche in spiaggia. Il polarizzatore circolare (CPL) seleziona le onde luminose per eliminare i riflessi non metallici (vetri, acqua) e rendere il cielo più blu, assorbendo circa 1,5 stop di luce. Il filtro UV oggi serve soprattutto come protezione fisica della lente frontale e per ridurre leggermente la dominante azzurrina della foschia lontana."
  }
};

function openProHelp(key: string): void {
  const item = PRO_HELP_ITEMS[key];
  const modal = document.getElementById("proHelpModal");
  const title = document.getElementById("proHelpTitle");
  const body = document.getElementById("proHelpBody");
  const tip = document.getElementById("proHelpTip");
  const deepDetails = document.getElementById("proHelpDeepDetails") as HTMLDetailsElement | null;
  const deepBody = document.getElementById("proHelpDeepBody");
  if (!item || !modal || !title || !body || !tip) return;
  title.textContent = item.title;
  body.textContent = item.body;
  tip.textContent = `Consiglio: ${item.tip}`;
  if (deepBody) deepBody.textContent = item.deep;
  if (deepDetails) deepDetails.open = false;
  modal.classList.add("open");
}

function closeProHelp(): void {
  document.getElementById("proHelpModal")?.classList.remove("open");
}

function openProGuide(): void {
  document.getElementById("proGuideModal")?.classList.add("open");
}

function closeProGuide(): void {
  document.getElementById("proGuideModal")?.classList.remove("open");
}

function wireProHelpAndGuide(): void {
  document.querySelectorAll<HTMLElement>("[data-pro-help]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const key = btn.getAttribute("data-pro-help") || "";
      if (key) openProHelp(key);
    });
  });

  onId("proHelpCloseBtn", "click", closeProHelp);
  onId("proHelpOkBtn", "click", closeProHelp);
  onId("proHelpModal", "click", (e) => {
    if (e.target === e.currentTarget) closeProHelp();
  });

  onId("proOpenGuideBtn", "click", openProGuide);
  onId("proOpenGuideInlineBtn", "click", openProGuide);
  onId("proGuideCloseBtn", "click", closeProGuide);
  onId("proGuideOkBtn", "click", closeProGuide);
  onId("proGuideModal", "click", (e) => {
    if (e.target === e.currentTarget) closeProGuide();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeProHelp();
      closeProGuide();
    }
  });
}

