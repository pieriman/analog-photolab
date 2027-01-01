/* =========================================================
   FILM35MM.TS — ANALOG LAB v5.0
   - Esposimetro lineare (fix bias ~3 stop sRGB -> lineare)
   - Leva trascinabile + shake + mosso direzionale realistico
   - Store separati Meta/Frame + debounce difetti + PrintState persistito
   - Confronto Prima/Dopo a tendina, Filtri ottici B&N, Auto-Crop, Fisica reale
   - Esportazione Foglio Provini a Contatto con matita rossa su ★
   - Cap canvas 16 MP iOS + Lab non distruttivo & anti-XSS
   ========================================================= */

import type {
  CameraMode35mm,
  FilmFrameRecord,
  FilmRollHydrated,
  FilmStock,
  PrintState,
  ViewId
} from "./types";
import {
  BW_OPTICAL_FILTERS,
  DEFAULT_FILMS,
  ENLARGER_APERTURES,
  PAPER_STOCKS,
  PRINT_PRESETS,
  createDefaultFrameDefects,
  ensureFrameDefects,
  getDefaultPaperIdForFilm,
  getFilms,
  hasAnyFrameDefect,
  resolveFilmBrandTheme,
  sanitizeFilmStock,
  saveFilms,
  setFilms
} from "./catalog";
import {
  deleteRollFull,
  getAllRollsHydrated,
  saveRollFrame,
  saveRollMeta
} from "./storage";
import {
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
import { renderFilmPipeline } from "./webgl/engine";
import {
  getAudioCtx,
  playAdvanceLeverSound,
  playDarkroomTick,
  playFilmRewindSound,
  playLockedShutterTick,
  playShutterSound,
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
  blendDoubleExposure,
  canvasToBlob,
  capDimsForSafeCanvas,
  closeBitmapIfNeeded,
  createMxGhostObjectUrl,
  downloadImagesBatch,
  downloadSingleBlob,
  loadFastThumbnailSource,
  loadImageFromSource,
  onId,
  sanitizeHexColor,
  slugify,
  waitPaint,
  withTimeout
} from "./utils";
import { iconSvg, setButtonIcon, setStarButtonState } from "./icons";

export interface Film35mmHost {
  switchView: (viewId: ViewId) => void;
  ensureBackGuard: () => void;
  refreshHomeStatus: () => void;
  refreshStorageSummary: () => Promise<void>;
}

let host: Film35mmHost = {
  switchView: () => {},
  ensureBackGuard: () => {},
  refreshHomeStatus: () => {},
  refreshStorageSummary: async () => {}
};

const APERTURES = [1.4, 2.0, 2.8, 4.0, 5.6, 8.0, 11, 16];
const SHUTTERS = [
  { label: "1/1000", sec: 1 / 1000 },
  { label: "1/500", sec: 1 / 500 },
  { label: "1/250", sec: 1 / 250 },
  { label: "1/125", sec: 1 / 125 },
  { label: "1/60", sec: 1 / 60 },
  { label: "1/30", sec: 1 / 30 },
  { label: "1/15", sec: 1 / 15 },
  { label: "1/8", sec: 1 / 8 },
  { label: "1/4", sec: 1 / 4 },
  { label: "1/2", sec: 1 / 2 },
  { label: '1"', sec: 1.0 }
];
const AUTO_HANDHELD_SHUTTERS = SHUTTERS.slice(0, 7);

let camMode: CameraMode35mm = "AUTO";
let selectedApertureIdx = 3;
let selectedShutterIdx = 3;
let camCompEV = 0.0;
let measuredSceneEV100 = 6.5;
let meterInterval: ReturnType<typeof setInterval> | null = null;

let isShutterArmed = false;
let flashActive = false;
let isCapturing = false;
let isRewinding = false;
let rollPendingCount = 0;
let rollSaveQueue: Promise<unknown> = Promise.resolve();

let lastCamFilterVal = "";
let lastFlashUiKey = "";

let selectedLoadFilmId = getFilms()[0].id;
let selectedEiISO = getFilms()[0].iso;
let selectedExposures = 12;
let currentRoll: FilmRollHydrated | null = null;

/* --- Doppia Esposizione (MX) 35mm --- */
type MxExpInfo = {
  aperture: number;
  shutter: { label: string; sec: number };
  exposureErrorEV: number;
};
let mxMode = false;
let mxFirstCanvas: HTMLCanvasElement | null = null;
let mxFirstExpInfo: MxExpInfo | null = null;
let mxFirstFlashFired = false;
let mxGhostUrl: string | null = null;

function formatIsoEiLabel(nominalIso: number, eiIso?: number): string {
  const ei = eiIso || nominalIso;
  return ei !== nominalIso ? `ISO ${nominalIso} @ EI ${ei}` : `ISO ${nominalIso}`;
}

function getSuggestedPushStops(nominalIso: number, eiIso?: number): number {
  const nom = Math.max(1, nominalIso || 400);
  const ei = Math.max(1, eiIso || nom);
  return Math.max(-1, Math.min(2, Math.round(Math.log2(ei / nom))));
}

function updateMxUI(): void {
  const btn = document.getElementById("camMxBtn");
  const lbl = document.getElementById("camMxLabel");
  const pending = !!mxFirstCanvas;
  if (btn) {
    btn.classList.toggle("active", mxMode && !pending);
    btn.classList.toggle("armed-second", pending);
    btn.setAttribute("aria-pressed", mxMode ? "true" : "false");
  }
  if (lbl) lbl.textContent = pending ? "MX 1/2" : "MX";
  const ghost = document.getElementById("camDoubleExpGhost") as HTMLImageElement | null;
  if (ghost) ghost.classList.toggle("visible", pending && !!mxGhostUrl);
}

function clearMxState(resetToggle = false): void {
  if (mxGhostUrl) {
    URL.revokeObjectURL(mxGhostUrl);
    mxGhostUrl = null;
  }
  const ghost = document.getElementById("camDoubleExpGhost") as HTMLImageElement | null;
  if (ghost) {
    ghost.classList.remove("visible");
    ghost.removeAttribute("src");
  }
  if (mxFirstCanvas) {
    mxFirstCanvas.width = 0;
    mxFirstCanvas.height = 0;
    mxFirstCanvas = null;
  }
  mxFirstExpInfo = null;
  mxFirstFlashFired = false;
  if (resetToggle) mxMode = false;
  updateMxUI();
}

async function handle35mmMxCapture(
  capCanvas: HTMLCanvasElement,
  expInfo: MxExpInfo,
  hardwareFlashFired: boolean,
  isFromGallery = false
): Promise<boolean> {
  if (!mxMode) return false;

  if (!mxFirstCanvas) {
    // 1° scatto: trattieni fotogramma senza avanzare il rullino
    mxFirstCanvas = capCanvas;
    mxFirstExpInfo = expInfo;
    mxFirstFlashFired = hardwareFlashFired;

    const newGhostUrl = await createMxGhostObjectUrl(capCanvas, 720);
    if (mxGhostUrl) URL.revokeObjectURL(mxGhostUrl);
    mxGhostUrl = newGhostUrl;
    const ghost = document.getElementById("camDoubleExpGhost") as HTMLImageElement | null;
    if (ghost && mxGhostUrl) {
      ghost.src = mxGhostUrl;
      ghost.classList.add("visible");
    }
    setShutterArmedState(false);
    updateMxUI();
    showToast(
      isFromGallery
        ? "MX 1/2 acquisito: carica o scatta il 2° fotogramma!"
        : "MX 1/2 acquisito: tira la leva per il 2° scatto!",
      { tone: "info" }
    );
    return true;
  }

  // 2° scatto: fusione ottica screen e rilascio immediato dei buffer intermedi
  const blended = blendDoubleExposure(mxFirstCanvas, capCanvas, 0.9);
  const blendedExp: MxExpInfo = {
    aperture: expInfo.aperture,
    shutter: expInfo.shutter,
    exposureErrorEV: ((mxFirstExpInfo?.exposureErrorEV ?? expInfo.exposureErrorEV) + expInfo.exposureErrorEV) * 0.5
  };
  const anyFlash = mxFirstFlashFired || hardwareFlashFired;

  capCanvas.width = 0;
  capCanvas.height = 0;
  clearMxState(true);
  setShutterArmedState(false);
  await enqueueLatentFrame(blended, blendedExp, anyFlash);
  showToast("Doppia esposizione (MX) salvata nel rullino!", { tone: "ok" });
  return true;
}

/* --- Exports per main.ts --- */
export function is35mmRewinding(): boolean { return isRewinding; }
export function clearCurrentRoll(): void {
  clearMxState(true);
  currentRoll = null;
}
export function clearCurrentRollIfMatches(ids: Set<string>): void {
  if (currentRoll && ids.has(currentRoll.id)) {
    clearMxState(true);
    currentRoll = null;
  }
}
export function stop35mmMeter(): void {
  if (meterInterval !== null) {
    clearInterval(meterInterval);
    meterInterval = null;
  }
}
export function wait35mmSaveQueue(): Promise<void> {
  return Promise.race([rollSaveQueue.then(() => undefined, () => undefined), new Promise<void>((r) => setTimeout(r, 1200))]);
}

function toMeta(roll: FilmRollHydrated) {
  return {
    id: roll.id,
    createdAt: roll.createdAt,
    film: roll.film,
    capacity: roll.capacity,
    eiISO: roll.eiISO,
    status: roll.status,
    pushStops: roll.pushStops,
    devDefects: roll.devDefects,
    frameIds: roll.frames.map((f) => f.id)
  };
}

function getEffectiveRollCount(): number {
  return currentRoll ? currentRoll.frames.length + rollPendingCount : 0;
}

function setShutterArmedState(armed: boolean): void {
  isShutterArmed = armed;
  const leverBtn = document.getElementById("advanceLeverBtn");
  const shutterBtn = document.getElementById("shutterBtn");
  const cockDot = document.getElementById("waCockDot");
  const cockBadge = document.getElementById("vfCockBadge");
  const shutterLbl = document.getElementById("shutterMechLabel");
  const leverTxt = document.getElementById("leverStatusTxt");

  const rollFull = !!currentRoll && getEffectiveRollCount() >= currentRoll.capacity;
  if (rollFull) {
    leverBtn?.classList.remove("armed", "needs-cock");
    shutterBtn?.classList.add("locked");
    cockDot?.classList.remove("armed");
    if (cockBadge) { cockBadge.classList.remove("armed"); cockBadge.textContent = "RULLINO FINITO • RIAVVOLGI"; }
    if (shutterLbl) shutterLbl.textContent = "FINE";
    if (leverTxt) leverTxt.textContent = "FINE";
    return;
  }
  if (armed) {
    leverBtn?.classList.remove("needs-cock");
    leverBtn?.classList.add("armed");
    shutterBtn?.classList.remove("locked");
    cockDot?.classList.add("armed");
    if (cockBadge) {
      cockBadge.classList.remove("mx-pending");
      cockBadge.classList.add("armed");
      cockBadge.textContent = mxFirstCanvas ? "MX 2/2 • PRONTO AL 2° SCATTO" : "OTTURATORE ARMATO";
    }
    if (shutterLbl) shutterLbl.textContent = "SCATTA";
    if (leverTxt) leverTxt.textContent = "CARICO";
  } else {
    leverBtn?.classList.remove("armed");
    leverBtn?.classList.add("needs-cock");
    shutterBtn?.classList.add("locked");
    cockDot?.classList.remove("armed");
    if (cockBadge) {
      cockBadge.classList.remove("armed");
      cockBadge.classList.toggle("mx-pending", !!mxFirstCanvas);
      cockBadge.textContent = mxFirstCanvas ? "MX 1/2 • TIRA LEVA PER 2° SCATTO" : "TIRA LEVA PER CARICARE";
    }
    if (shutterLbl) shutterLbl.textContent = "BLOCCATO";
    if (leverTxt) leverTxt.textContent = "CARICA";
  }
}

const meterCanvas = document.createElement("canvas");
meterCanvas.width = 16;
meterCanvas.height = 16;
const meterCtx = meterCanvas.getContext("2d", { willReadFrequently: true })!;

function sampleLiveSceneEV(): void {
  const video = document.getElementById("camVideo") as HTMLVideoElement | null;
  if (getMediaStream() && video && video.readyState >= 2 && video.videoWidth > 0) {
    meterCtx.drawImage(video, 0, 0, 16, 16);
    const data = meterCtx.getImageData(0, 0, 16, 16).data;
    let sumLin = 0;
    for (let i = 0; i < data.length; i += 4) {
      // Conversione sRGB -> lineare per eliminare il bias di ~3 stop! (PHYS-01)
      const r = Math.pow(data[i] / 255, 2.2);
      const g = Math.pow(data[i + 1] / 255, 2.2);
      const b = Math.pow(data[i + 2] / 255, 2.2);
      sumLin += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const avgLin = sumLin / 256;
    measuredSceneEV100 = 6.5 + Math.log2(Math.max(0.005, avgLin) / 0.18) * 2.0;
  } else {
    measuredSceneEV100 = 6.5;
  }
  recalculateExposureTriangle();
}

function update35mmFlashUI(): void {
  const btn = document.getElementById("flashToggleBtn") as HTMLButtonElement | null;
  const lbl = document.getElementById("flashBtnLabel");
  if (!btn || !lbl) return;
  const fCap = getActiveFlashCapability();
  const hasStream = !!getMediaStream();
  const key = `${hasStream}|${fCap.available}|${fCap.label}|${flashActive}`;
  if (key === lastFlashUiKey) return;
  lastFlashUiKey = key;

  if (hasStream && !fCap.available) {
    flashActive = false;
    btn.classList.remove("active");
    btn.disabled = true;
    lbl.textContent = "FLASH: N/D";
    return;
  }
  btn.disabled = false;
  btn.classList.toggle("active", flashActive);
  lbl.textContent = flashActive ? `FLASH: ${fCap.label}` : "FLASH: OFF";
}

function recalculateExposureTriangle() {
  if (!currentRoll) return { aperture: 4.0, shutter: SHUTTERS[3], exposureErrorEV: 0 };
  update35mmFlashUI();

  const iso = currentRoll.eiISO || currentRoll.film.iso || 400;
  const isoStops = Math.log2(iso / 100);
  const activeComp = camMode === "M" ? 0.0 : camCompEV;
  const targetCamEV = measuredSceneEV100 + isoStops - activeComp;

  document.getElementById("camEvBoxWrap")?.classList.toggle("disabled-in-m", camMode === "M");

  let finalAp = APERTURES[selectedApertureIdx];
  let finalShutter = SHUTTERS[selectedShutterIdx];
  let actualCamEV = targetCamEV;

  if (camMode === "AUTO") {
    const bestAp = targetCamEV < 8.5 ? 2.0 : targetCamEV < 10.5 ? 2.8 : targetCamEV < 12.5 ? 5.6 : 8.0;
    if (flashActive) {
      finalAp = 5.6;
      finalShutter = SHUTTERS[3];
      actualCamEV = targetCamEV;
    } else {
      const idealSec = (bestAp * bestAp) / Math.pow(2, targetCamEV);
      finalShutter = AUTO_HANDHELD_SHUTTERS.reduce((prev, curr) =>
        Math.abs(Math.log2(curr.sec) - Math.log2(idealSec)) < Math.abs(Math.log2(prev.sec) - Math.log2(idealSec)) ? curr : prev
      );
      finalAp = bestAp;
      actualCamEV = Math.log2((finalAp * finalAp) / finalShutter.sec);
    }
  } else if (camMode === "AV") {
    finalAp = APERTURES[selectedApertureIdx];
    if (flashActive) {
      finalShutter = SHUTTERS[3];
      actualCamEV = targetCamEV;
    } else {
      const idealSec = (finalAp * finalAp) / Math.pow(2, targetCamEV);
      finalShutter = SHUTTERS.reduce((prev, curr) =>
        Math.abs(Math.log2(curr.sec) - Math.log2(idealSec)) < Math.abs(Math.log2(prev.sec) - Math.log2(idealSec)) ? curr : prev
      );
      actualCamEV = Math.log2((finalAp * finalAp) / finalShutter.sec);
    }
  } else if (camMode === "TV") {
    finalShutter = SHUTTERS[selectedShutterIdx];
    if (flashActive) {
      finalAp = 5.6;
      actualCamEV = targetCamEV;
    } else {
      const idealAp = Math.sqrt(finalShutter.sec * Math.pow(2, targetCamEV));
      finalAp = APERTURES.reduce((prev, curr) =>
        Math.abs(Math.log2(curr) - Math.log2(idealAp)) < Math.abs(Math.log2(prev) - Math.log2(idealAp)) ? curr : prev
      );
      actualCamEV = Math.log2((finalAp * finalAp) / finalShutter.sec);
    }
  } else {
    finalAp = APERTURES[selectedApertureIdx];
    finalShutter = SHUTTERS[selectedShutterIdx];
    actualCamEV = Math.log2((finalAp * finalAp) / finalShutter.sec);
  }

  const exposureErrorEV = targetCamEV - actualCamEV;

  const needleBox = document.getElementById("vfNeedleMeter");
  if (needleBox) {
    needleBox.classList.toggle("visible", camMode === "M");
    if (camMode === "M") {
      const clampedEv = Math.max(-2.2, Math.min(2.2, exposureErrorEV));
      document.getElementById("meterNeedleArm")?.setAttribute("transform", `rotate(${((clampedEv / 2.2) * 44).toFixed(1)} 70 52)`);
      const deltaEl = document.getElementById("needleEvDelta");
      if (deltaEl) {
        deltaEl.textContent = `${exposureErrorEV >= 0 ? "+" : ""}${exposureErrorEV.toFixed(1)} EV`;
        deltaEl.style.color = Math.abs(exposureErrorEV) <= 0.4 ? "#7ce8a2" : "#ff8f8f";
      }
    }
  }

  const hudAp = document.getElementById("hudAperture");
  const hudSh = document.getElementById("hudShutter");
  const hudSt = document.getElementById("hudStatus");
  if (hudAp) {
    hudAp.textContent = `f/${finalAp}`;
    hudAp.className = "vf-seg" + (camMode === "AV" || camMode === "M" ? " locked" : "");
  }
  if (hudSh) {
    hudSh.textContent = `${finalShutter.label}s`;
    hudSh.className = "vf-seg" + (camMode === "TV" || camMode === "M" ? " locked" : "");
  }
  if (hudSt) {
    const fCap = getActiveFlashCapability();
    if (flashActive && fCap.available) {
      hudSt.innerHTML = `${fCap.label} PRONTO ${iconSvg("flash", "al-icon-xs")}`;
      hudSt.className = "meter-status meter-warn";
    } else if (exposureErrorEV < -0.7) {
      hudSt.textContent = `SOTTO ${exposureErrorEV.toFixed(1)} EV`;
      hudSt.className = "meter-status meter-err";
    } else if (exposureErrorEV > 0.7) {
      hudSt.textContent = `SOVRA +${exposureErrorEV.toFixed(1)} EV`;
      hudSt.className = "meter-status meter-err";
    } else if (finalShutter.sec >= 1 / 30) {
      hudSt.textContent = "RISCHIO MOSSO";
      hudSt.className = "meter-status meter-warn";
    } else {
      hudSt.textContent = "● ESPOSIZIONE OK";
      hudSt.className = "meter-status meter-ok";
    }
  }

  const vig = document.getElementById("vfOpticalVignette");
  if (vig) vig.style.opacity = String(finalAp <= 2.0 ? 0.75 : finalAp <= 4.0 ? 0.4 : 0.2);

  const visualEV = activeComp + Math.max(-4.0, Math.min(2.2, exposureErrorEV));
  const nextFilter = `brightness(${Math.pow(2, visualEV * 0.65).toFixed(2)})`;
  if (nextFilter !== lastCamFilterVal) {
    lastCamFilterVal = nextFilter;
    const vid = document.getElementById("camVideo");
    if (vid) vid.style.filter = nextFilter;
  }

  return { aperture: finalAp, shutter: finalShutter, exposureErrorEV };
}

function buildSteppedCameraSliders(): void {
  const apSlider = document.getElementById("apertureSteppedSlider") as HTMLInputElement | null;
  const shSlider = document.getElementById("shutterSteppedSlider") as HTMLInputElement | null;
  const apTicks = document.getElementById("apSteppedTicks");
  const shTicks = document.getElementById("shSteppedTicks");
  if (!apSlider || !shSlider || !apTicks || !shTicks) return;

  apSlider.value = String(selectedApertureIdx);
  const apVal = document.getElementById("apDialValue");
  if (apVal) apVal.textContent = `f/${APERTURES[selectedApertureIdx]}`;
  apTicks.innerHTML = "";
  APERTURES.forEach((ap, idx) => {
    const sp = document.createElement("span");
    sp.textContent = camMode === "M" && idx % 2 === 1 ? "•" : `${ap}`;
    sp.className = idx === selectedApertureIdx ? "active" : "";
    apTicks.appendChild(sp);
  });

  shSlider.value = String(selectedShutterIdx);
  const shVal = document.getElementById("shDialValue");
  if (shVal) shVal.textContent = `${SHUTTERS[selectedShutterIdx].label}s`;
  shTicks.innerHTML = "";
  SHUTTERS.forEach((sh, idx) => {
    const sp = document.createElement("span");
    sp.textContent = (camMode === "M" ? idx % 3 === 0 : idx % 2 === 0) ? sh.label : "•";
    sp.className = idx === selectedShutterIdx ? "active" : "";
    shTicks.appendChild(sp);
  });
}

/* --- Setup Rullino & Archivio (100% textContent — ZERO XSS! SEC-01) --- */
export async function enterRollsSection(): Promise<void> {
  await wait35mmSaveQueue();
  const rolls = await getAllRollsHydrated();
  const activeShooting = rolls.find((r) => r.status === "shooting");
  const activeRewound = rolls.find((r) => r.status === "rewound");
  if (activeShooting) {
    currentRoll = activeShooting;
    enterCameraMode();
    return;
  }
  if (activeRewound) {
    currentRoll = activeRewound;
    await goToDarkroom();
    return;
  }
  await refreshArchiveList();
  renderLoadView();
  host.switchView("view-load");
}

export function renderLoadView(): void {
  const grid = document.getElementById("loadFilmGrid");
  if (!grid) return;
  const films = getFilms();
  grid.innerHTML = "";

  films.forEach((f) => {
    const theme = resolveFilmBrandTheme(f);
    const safeColor = sanitizeHexColor(theme.color, "#e0a13c");
    const safeBg = sanitizeHexColor(theme.bg, safeColor);

    const card = document.createElement("div");
    card.className = "film-option" + (f.id === selectedLoadFilmId ? " selected" : "");
    card.style.setProperty("--brand-color", safeColor);

    const strip = document.createElement("div");
    strip.className = "film-canister-strip";
    const pill = document.createElement("span");
    pill.className = "film-canister-pill";
    pill.style.backgroundColor = safeBg;
    pill.style.color = theme.text;
    pill.textContent = theme.brand;
    const isoSpan = document.createElement("span");
    isoSpan.className = "film-canister-iso";
    isoSpan.textContent = `ISO ${f.iso}`;
    strip.append(pill, isoSpan);

    const nameEl = document.createElement("strong");
    nameEl.textContent = f.name;
    const modeEl = document.createElement("small");
    modeEl.textContent = f.mode === "bw" ? "Bianco & Nero" : f.mode === "slide" ? "Diapositiva (E-6)" : "Negativo Colore (C-41)";
    card.append(strip, nameEl, modeEl);

    makeAccessibleButton(card, () => {
      selectedLoadFilmId = f.id;
      selectedEiISO = f.iso;
      renderLoadView();
    });
    grid.appendChild(card);
  });

  const selF = films.find((x) => x.id === selectedLoadFilmId) ?? films[0];
  if (selF) {
    selectedLoadFilmId = selF.id;
    const eiOptions = [-1, 0, 1, 2].map((stops) => ({
      stops,
      iso: Math.max(25, Math.round(selF.iso * Math.pow(2, stops)))
    }));
    if (!eiOptions.some((o) => o.iso === selectedEiISO)) {
      selectedEiISO = selF.iso;
    }
    const lbl = document.getElementById("selectedFilmIso");
    if (lbl) lbl.textContent = formatIsoEiLabel(selF.iso, selectedEiISO);
    renderEiPresetRow(selF.iso, eiOptions);
  }
}

function renderEiPresetRow(nominalIso: number, options: Array<{ stops: number; iso: number }>): void {
  const row = document.getElementById("eiPresetRow");
  const deltaBadge = document.getElementById("eiBadgeDelta");
  const hint = document.getElementById("eiSuggestionHint");
  if (!row) return;

  row.innerHTML = "";
  options.forEach(({ stops, iso }) => {
    const pill = document.createElement("div");
    pill.className = "exp-pill" + (iso === selectedEiISO ? " selected" : "");
    const sub = document.createElement("span");
    sub.textContent = stops === 0 ? "Nominale" : stops > 0 ? `+${stops} Push` : `${stops} Pull`;
    pill.textContent = `EI ${iso}`;
    pill.appendChild(sub);
    makeAccessibleButton(pill, () => {
      selectedEiISO = iso;
      const lbl = document.getElementById("selectedFilmIso");
      if (lbl) lbl.textContent = formatIsoEiLabel(nominalIso, selectedEiISO);
      renderEiPresetRow(nominalIso, options);
    });
    row.appendChild(pill);
  });

  const suggested = getSuggestedPushStops(nominalIso, selectedEiISO);
  if (deltaBadge) {
    deltaBadge.textContent = suggested === 0
      ? "Nominale"
      : suggested > 0
        ? `PUSH +${suggested}`
        : `PULL ${suggested}`;
  }
  if (hint) {
    if (selectedEiISO === nominalIso) {
      hint.style.display = "none";
      hint.textContent = "";
    } else {
      const actionLbl = suggested > 0 ? `PUSH +${suggested}` : `PULL ${suggested}`;
      hint.style.display = "block";
      hint.textContent = `Esposimetro tarato a EI ${selectedEiISO} (pellicola ISO ${nominalIso}). In Camera Oscura verrà suggerito automaticamente ${actionLbl}.`;
    }
  }
}

export async function refreshArchiveList(): Promise<void> {
  const rolls = await getAllRollsHydrated();
  const developed = rolls.filter((r) => r.status === "developed");
  const list = document.getElementById("archiveList");
  const emptyMsg = document.getElementById("archiveEmptyMsg");
  const countEl = document.getElementById("archiveCount");
  if (!list || !emptyMsg || !countEl) return;

  countEl.textContent = `${developed.length} ${developed.length === 1 ? "rullino" : "rullini"}`;
  list.innerHTML = "";
  if (developed.length === 0) {
    emptyMsg.style.display = "block";
    return;
  }
  emptyMsg.style.display = "none";

  developed.forEach((roll) => {
    const theme = resolveFilmBrandTheme(roll.film);
    const item = document.createElement("div");
    item.className = "archive-item";
    item.style.borderLeft = `4px solid ${sanitizeHexColor(theme.color, "#e0a13c")}`;

    const dateStr = new Date(roll.createdAt).toLocaleDateString("it-IT", { day: "2-digit", month: "short" });
    const pushStr = roll.pushStops === 0 ? "STD" : roll.pushStops > 0 ? `PUSH +${roll.pushStops}` : `PULL ${roll.pushStops}`;
    const eiSuffix = roll.eiISO && roll.eiISO !== roll.film.iso ? ` • EI ${roll.eiISO}` : "";
    const savedC = roll.frames.filter((f) => f.savedLocally).length;
    const starC = roll.frames.filter((f) => f.starred).length;

    const left = document.createElement("div");
    const st = document.createElement("strong");
    st.textContent = roll.film.name;
    const sm = document.createElement("small");
    sm.textContent = `${roll.frames.length} pose${eiSuffix} • ${pushStr} • ★ ${starC} • ✓ ${savedC} • ${dateStr}`;
    left.append(st, sm);

    const right = document.createElement("span");
    right.style.cssText = "color:var(--gold); font-size:12px; font-weight:700;";
    right.textContent = "Tavolo →";
    item.append(left, right);

    makeAccessibleButton(item, () => {
      currentRoll = roll;
      openContactSheet().catch(() => {});
    });
    list.appendChild(item);
  });
}

/* --- Fotocamera 35mm --- */
async function startCamera(): Promise<void> {
  await stopCamera();
  const realSession = getCameraSessionSeq();
  const video = document.getElementById("camVideo") as HTMLVideoElement | null;
  const fallback = document.getElementById("camFallbackMsg");
  lastFlashUiKey = "";
  try {
    const stream = await openBestCameraStream(getFacingMode(), realSession);
    if (!stream || realSession !== getCameraSessionSeq()) return;
    if (video) {
      video.srcObject = stream;
      video.style.display = "block";
      video.onloadedmetadata = () => syncViewfinderAspectFromVideo("camVideo", "vfFrame");
      video.onresize = () => syncViewfinderAspectFromVideo("camVideo", "vfFrame");
      await withTimeout(video.play().catch(() => undefined), 1200, undefined);
      syncViewfinderAspectFromVideo("camVideo", "vfFrame");
    }
    if (realSession !== getCameraSessionSeq()) return;
    if (fallback) fallback.style.display = "none";
    recalculateExposureTriangle();
  } catch {
    if (realSession === getCameraSessionSeq()) {
      if (video) video.style.display = "none";
      if (fallback) fallback.style.display = "flex";
      update35mmFlashUI();
    }
  }
}

function updateCameraHUD(): void {
  if (!currentRoll) return;
  const theme = resolveFilmBrandTheme(currentRoll.film);
  const canister = document.getElementById("camFilmCanister");
  if (canister) {
    canister.style.backgroundColor = sanitizeHexColor(theme.bg, "#f4b400");
    canister.style.color = theme.text;
  }
  const brand = document.getElementById("camFilmBrand");
  if (brand) {
    const nom = currentRoll.film.iso;
    const ei = currentRoll.eiISO || nom;
    brand.textContent = ei !== nom ? `${theme.brand} • EI ${ei}` : `${theme.brand} • ${nom}`;
  }
  const badge = document.getElementById("camFilmBadge");
  if (badge) badge.textContent = currentRoll.film.name;

  const counter = document.getElementById("camCounter");
  if (counter) {
    counter.textContent = `${String(Math.min(currentRoll.capacity, getEffectiveRollCount())).padStart(2, "0")} / ${String(currentRoll.capacity).padStart(2, "0")}`;
  }
  const isFull = getEffectiveRollCount() >= currentRoll.capacity;
  document.getElementById("rewindEarlyBtn")?.classList.toggle("pulse-finish", isFull);
  document.getElementById("rollFinishedOverlay")?.classList.toggle("open", isFull && !isRewinding);
}

export function enterCameraMode(): void {
  isRewinding = false;
  isCapturing = false;
  rollPendingCount = 0;
  camCompEV = 0.0;
  lastCamFilterVal = "";
  lastFlashUiKey = "";
  const evS = document.getElementById("camExpSlider") as HTMLInputElement | null;
  if (evS) evS.value = "0";
  const evV = document.getElementById("camExpVal");
  if (evV) evV.textContent = "0.0";
  document.getElementById("rollFinishedOverlay")?.classList.remove("open");
  document.getElementById("rewindAnimOverlay")?.classList.remove("open");

  syncThirdsUI();
  clearMxState(true);
  setShutterArmedState(false);
  buildSteppedCameraSliders();
  updateCameraHUD();
  host.switchView("view-camera");
  startCamera().catch(() => {});
  sampleLiveSceneEV();
  stop35mmMeter();
  meterInterval = setInterval(sampleLiveSceneEV, 400);
}

function applySmoothMotionBlur(canvas: HTMLCanvasElement, shutterSec: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const snap = document.createElement("canvas");
  snap.width = canvas.width;
  snap.height = canvas.height;
  snap.getContext("2d")!.drawImage(canvas, 0, 0);

  const totalPx = Math.min(28, Math.max(4, Math.round(shutterSec * 36)));
  const taps = 6;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < taps; i++) {
    const t = i / (taps - 1) - 0.5;
    ctx.globalAlpha = 1 / (taps - i * 0.4);
    ctx.drawImage(snap, t * totalPx, t * totalPx * 0.35 + Math.sin(t * Math.PI) * totalPx * 0.14);
  }
  ctx.globalAlpha = 1.0;
  snap.width = 0;
  snap.height = 0;
}

function enqueueLatentFrame(
  sourceCanvas: HTMLCanvasElement,
  expInfo: { aperture: number; shutter: { label: string; sec: number }; exposureErrorEV: number },
  hardwareFlashFired: boolean
): Promise<void> {
  if (!currentRoll || getEffectiveRollCount() >= currentRoll.capacity) {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    return Promise.resolve();
  }

  const rollRef = currentRoll;
  const compSnap = camCompEV;
  const modeSnap = camMode;
  rollPendingCount++;
  setShutterArmedState(false);
  updateCameraHUD();

  const job = rollSaveQueue.then(async () => {
    await new Promise((r) => setTimeout(r, 70));
    try {
      if (!hardwareFlashFired && expInfo.shutter.sec >= 1 / 15) {
        applySmoothMotionBlur(sourceCanvas, expInfo.shutter.sec);
      }

      const clampedErrEV = Math.max(-5.0, Math.min(2.8, expInfo.exposureErrorEV));
      // Zero flash boost finto sopra la luce reale del flash hardware! (PHYS-05)
      const effectiveFrameEV = Math.max(-5.0, Math.min(2.8, (modeSnap === "M" ? 0 : compSnap) + clampedErrEV));
      const seed = Math.random();
      const rawBlob = await canvasToBlob(sourceCanvas, "image/jpeg", 0.9);
      sourceCanvas.width = 0;
      sourceCanvas.height = 0;

      const frameNum = rollRef.frames.length + 1;
      const frameRec: FilmFrameRecord = {
        id: `${rollRef.id}-f${frameNum}-${Date.now().toString(36)}`,
        rollId: rollRef.id,
        number: frameNum,
        exposureEV: effectiveFrameEV,
        aperture: expInfo.aperture,
        shutterLabel: expInfo.shutter.label,
        mode: modeSnap,
        flash: hardwareFlashFired,
        hardwareFlashFired,
        lightingShift: 0.0,
        optics: {},
        starred: false,
        savedLocally: false,
        defectSeed: seed,
        defects: createDefaultFrameDefects(seed),
        rawBlob,
        negThumbBlob: null,
        thumbBlob: null
      };

      rollRef.frames.push(frameRec);
      rollRef.frameIds = rollRef.frames.map((f) => f.id);
      await saveRollFrame(frameRec);
      await saveRollMeta(toMeta(rollRef));
    } finally {
      rollPendingCount = Math.max(0, rollPendingCount - 1);
      if (currentRoll === rollRef) updateCameraHUD();
    }
  });

  rollSaveQueue = job.catch(() => {});
  return job;
}

async function executeRewindSequence(): Promise<void> {
  if (isRewinding || !currentRoll) return;
  getAudioCtx();

  // Salva eventuale 1ª esposizione MX rimasta in sospeso prima di riavvolgere
  if (mxFirstCanvas && mxFirstExpInfo) {
    const pendingCanvas = mxFirstCanvas;
    const pendingInfo = mxFirstExpInfo;
    const pendingFlash = mxFirstFlashFired;
    mxFirstCanvas = null;
    clearMxState(true);
    await enqueueLatentFrame(pendingCanvas, pendingInfo, pendingFlash);
  } else {
    clearMxState(true);
  }

  isRewinding = true;
  document.getElementById("rollFinishedOverlay")?.classList.remove("open");
  const animOverlay = document.getElementById("rewindAnimOverlay");
  const fill = document.getElementById("rewindProgressFill");
  const counterEl = document.getElementById("camCounter");
  if (fill) fill.style.width = "0%";
  animOverlay?.classList.add("open");

  const totalFrames = getEffectiveRollCount();
  const totStr = String(currentRoll.capacity).padStart(2, "0");
  const durationMs = 1150;
  playFilmRewindSound(durationMs / 1000);
  vibratePattern([34, 34, 28, 34, 36, 34, 28, 34, 38, 32, 32, 32, 38, 30, 26, 40, 26, 48, 72]);
  const startTime = performance.now();

  const animPromise = new Promise<void>((resolve) => {
    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / durationMs);
      if (fill) fill.style.width = `${Math.round(p * 100)}%`;
      if (counterEl) counterEl.textContent = `${String(Math.max(0, Math.round(totalFrames * (1 - p)))).padStart(2, "0")} / ${totStr}`;
      if (p < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });

  await Promise.all([animPromise, wait35mmSaveQueue()]);
  animOverlay?.classList.remove("open");
  isRewinding = false;
  await goToDarkroom();
}

/* --- Camera Oscura --- */
let selectedPushStops = 0;
let devLightLeaks = false;
let devChemStains = false;
let devAgedPaper = false;

function getRollNegativeMode(roll: FilmRollHydrated | null): 0 | 1 | 2 {
  if (!roll?.film) return 1;
  if (roll.film.mode === "slide") return 0;
  if (roll.film.mode === "bw") return 2;
  return 1;
}

async function goToDarkroom(): Promise<void> {
  if (!currentRoll) return;
  clearMxState(true);
  currentRoll.status = "rewound";
  await saveRollMeta(toMeta(currentRoll));
  host.refreshHomeStatus();

  const nomIso = currentRoll.film.iso || 400;
  const eiIso = currentRoll.eiISO || nomIso;
  const suggestedPush = getSuggestedPushStops(nomIso, eiIso);

  selectedPushStops = suggestedPush;
  devLightLeaks = false;
  devChemStains = false;
  devAgedPaper = false;

  document.querySelectorAll("#pushGrid .push-btn").forEach((b) => b.classList.remove("selected", "suggested"));
  const targetBtn = document.querySelector(`#pushGrid .push-btn[data-push="${suggestedPush}"]`);
  targetBtn?.classList.add("selected");
  if (suggestedPush !== 0) targetBtn?.classList.add("suggested");

  const drSuggestion = document.getElementById("drPushSuggestion");
  if (drSuggestion) {
    if (eiIso !== nomIso) {
      const actionLbl = suggestedPush > 0 ? `PUSH +${suggestedPush}` : suggestedPush < 0 ? `PULL ${suggestedPush}` : "Standard (0)";
      drSuggestion.style.display = "block";
      drSuggestion.textContent = `Suggerito automaticamente: ${actionLbl} (rullino ${nomIso} esposto a EI ${eiIso}).`;
    } else {
      drSuggestion.style.display = "none";
      drSuggestion.textContent = "";
    }
  }

  document.getElementById("drToggleLeaks")?.classList.remove("active");
  document.getElementById("drToggleChem")?.classList.remove("active");
  document.getElementById("drToggleAged")?.classList.remove("active");

  const t = document.getElementById("drFilmTitle");
  const s = document.getElementById("drFrameSummary");
  if (t) t.textContent = currentRoll.film.name;
  if (s) {
    s.textContent = `${currentRoll.frames.length} fotogrammi latenti pronti • ${formatIsoEiLabel(nomIso, eiIso)}`;
  }
  const pb = document.getElementById("devProgressBox");
  const btn = document.getElementById("startDevelopBtn");
  if (pb) pb.style.display = "none";
  if (btn) btn.style.display = "inline-flex";
  host.switchView("view-darkroom");
}

/* --- Tavolo Luminoso & Visore Negativi --- */
let activeNegIdx = 0;
let negRenderToken = 0;
let negZoom = 1.0;
let negPanX = 0;
let negPanY = 0;

function updateContactSelectionUI(): void {
  if (!currentRoll) return;
  const starCount = currentRoll.frames.filter((f) => f.starred).length;
  const selBtn = document.getElementById("csSaveSelectedBtn");
  const allBtn = document.getElementById("csSelectAllBtn");
  if (selBtn) selBtn.textContent = `Stampa Selezionate (${starCount})`;
  if (allBtn) {
    const allStarred = currentRoll.frames.length > 0 && starCount === currentRoll.frames.length;
    setButtonIcon(allBtn, allStarred ? "star" : "starFilled", allStarred ? "Deseleziona" : "Tutte");
  }
}

async function openContactSheet(): Promise<void> {
  if (!currentRoll) return;
  const negMode = getRollNegativeMode(currentRoll);
  const csTitle = document.getElementById("csTitle");
  const csSub = document.getElementById("csSubtitle");
  const csEdge = document.getElementById("csFilmEdge");
  const csDev = document.getElementById("csDevEdge");
  if (csTitle) csTitle.textContent = currentRoll.film.name;
  if (csSub) csSub.textContent = negMode === 0 ? "Diapositive positive • Tocca per ispezionare" : "Negativi sviluppati • Tocca per carosello zoom e stampa";
  if (csEdge) csEdge.textContent = `${currentRoll.film.name.toUpperCase()} • ${formatIsoEiLabel(currentRoll.film.iso, currentRoll.eiISO)}`;
  if (csDev) csDev.textContent = currentRoll.pushStops === 0 ? "DEV: STD" : currentRoll.pushStops > 0 ? `PUSH +${currentRoll.pushStops}` : `PULL ${currentRoll.pushStops}`;

  const hintEl = document.getElementById("csLightTableHint");
  if (hintEl) {
    hintEl.textContent = negMode === 0
      ? "Tavolo Luminoso (Diapositiva E-6): immagini già positive trasparenti. Tocca una posa per ispezionarla o stamparla su Ilfochrome-inspired."
      : negMode === 2
        ? "Tavolo Luminoso (Negativo B&N): le aree scure sono le luci brillanti, quelle chiare le ombre. Tocca un negativo per l'Ingranditore."
        : "Tavolo Luminoso (Negativo Colore C-41): la maschera arancione corregge i colori in stampa. I pulsanti Stampa esportano già in positivo!";
  }

  const grid = document.getElementById("contactGrid");
  if (!grid) return;
  grid.innerHTML = "";
  currentRoll.frames.forEach((frame, idx) => {
    const cell = document.createElement("div");
    cell.className = "contact-frame" + (frame.starred ? " starred" : "");

    const img = document.createElement("img");
    const srcObj = frame.negThumbBlob || frame.thumbBlob;
    if (srcObj instanceof Blob) attachBlobToImage(img, srcObj);

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = "frame-star-btn" + (frame.starred ? " active" : "");
    setStarButtonState(starBtn, frame.starred);
    starBtn.setAttribute("aria-label", frame.starred ? "Rimuovi stella" : "Metti stella");
    starBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      frame.starred = !frame.starred;
      await saveRollFrame(frame);
      // Aggiornamento in-place senza ricostruire tutta la griglia (BUG-12c)
      cell.classList.toggle("starred", frame.starred);
      starBtn.classList.toggle("active", frame.starred);
      setStarButtonState(starBtn, frame.starred);
      updateContactSelectionUI();
    });

    cell.append(img, starBtn);
    if (frame.savedLocally) {
      const badge = document.createElement("span");
      badge.className = "frame-saved-badge";
      badge.textContent = "✓ Salvata";
      cell.appendChild(badge);
    }

    const metaRow = document.createElement("div");
    metaRow.className = "frame-meta-row";
    const numSpan = document.createElement("span");
    numSpan.className = "frame-num";
    numSpan.innerHTML = `${String(frame.number).padStart(2, "0")}A${frame.flash ? ` ${iconSvg("flash", "al-icon-xs")}` : ""}`;
    metaRow.appendChild(numSpan);
    if (hasAnyFrameDefect(frame)) {
      const dot = document.createElement("em");
      dot.className = "defect-dot";
      dot.textContent = "●";
      metaRow.appendChild(dot);
    }
    cell.appendChild(metaRow);

    cell.addEventListener("click", () => { openNegativeViewer(idx).catch(() => {}); });
    grid.appendChild(cell);
  });

  updateContactSelectionUI();
  host.switchView("view-contact");
}

/* WOW: Esporta vero Foglio Provini a Contatto (nero con perforazioni e cerchio rosso su ★!) */
async function exportAuthenticContactSheet(): Promise<void> {
  if (!currentRoll || !currentRoll.frames.length) return;
  showBusy("Foglio Provini a Contatto", "Preparazione foglio laboratorio...", 5);
  try {
    const cols = 6;
    const rows = Math.ceil(currentRoll.frames.length / cols);
    const cellW = 340;
    const cellH = 260;
    const stripGap = 28;
    const padX = 56;
    const headH = 96;
    const canvas = document.createElement("canvas");
    const targetW = padX * 2 + cols * cellW;
    const targetH = headH + rows * (cellH + stripGap) + 54;
    const capped = capDimsForSafeCanvas(targetW, targetH, 4096, 15_000_000);
    canvas.width = capped.width;
    canvas.height = capped.height;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(capped.scale, capped.scale);

    ctx.fillStyle = "#0e0e11";
    ctx.fillRect(0, 0, targetW, targetH);

    ctx.fillStyle = "#e0a13c";
    ctx.font = 'bold 28px "Courier New", monospace';
    ctx.fillText(`ANALOG LAB • ${currentRoll.film.name.toUpperCase()}`, padX, 50);
    ctx.fillStyle = "#a49e93";
    ctx.font = 'bold 18px "Courier New", monospace';
    const pushStr = currentRoll.pushStops === 0 ? "DEV: STD" : currentRoll.pushStops > 0 ? `PUSH +${currentRoll.pushStops}` : `PULL ${currentRoll.pushStops}`;
    ctx.fillText(`${formatIsoEiLabel(currentRoll.film.iso, currentRoll.eiISO)} • ${pushStr} • ${currentRoll.frames.length} POSE • ${new Date(currentRoll.createdAt).toLocaleDateString("it-IT")}`, padX, 78);

    const defPid = getDefaultPaperIdForFilm(currentRoll.film);
    for (let i = 0; i < currentRoll.frames.length; i++) {
      const f = currentRoll.frames[i];
      if (!f.rawBlob) continue;
      updateBusy(`Provino ${i + 1}/${currentRoll.frames.length}...`, 10 + Math.round((i / currentRoll.frames.length) * 85));
      await waitPaint();
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padX + col * cellW;
      const y = headH + row * (cellH + stripGap);

      // Perforazioni pellicola 35mm
      ctx.fillStyle = "#1d1d22";
      for (let h = 0; h < 6; h++) {
        ctx.fillRect(x + 22 + h * 50, y + 6, 22, 13);
        ctx.fillRect(x + 22 + h * 50, y + cellH - 19, 22, 13);
      }

      const rawImg = await loadFastThumbnailSource(f.rawBlob, 420);
      const rendered = renderFilmPipeline(rawImg, currentRoll.film, f, currentRoll.pushStops, {
        presetId: "custom",
        paperId: defPid,
        time: 12.0,
        enlargerApIdx: 3,
        grade: 2.5,
        cyan: 0,
        mag: 0,
        yel: 0,
        tonerType: 0,
        tonerAmount: 0,
        testStrip: false,
        burn: 0.06,
        border: "none",
        borderThickness: 0.06,
        grainScale: 1.0,
        paperTexScale: 0.5,
        zoom: 1.0,
        rotation: 0,
        panX: 0,
        panY: 0,
        autoCropRotate: false,
        darkroomPhysics: false,
        bwFilter: "none",
        defects: ensureFrameDefects(f)
      }, false, 380, 0);
      closeBitmapIfNeeded(rawImg);

      const boxX = x + 12;
      const boxY = y + 26;
      const boxW = cellW - 24;
      const boxH = cellH - 52;
      const sc = Math.min(boxW / rendered.width, boxH / rendered.height);
      const dw = rendered.width * sc;
      const dh = rendered.height * sc;
      ctx.drawImage(rendered, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);

      ctx.fillStyle = "#e0a13c";
      ctx.font = 'bold 14px "Courier New", monospace';
      ctx.fillText(`${String(f.number).padStart(2, "0")}A`, x + 14, y + cellH - 2);

      // Cerchio a matita grassa rossa sulle foto selezionate con ★!
      if (f.starred) {
        ctx.strokeStyle = "#e63946";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(boxX + boxW / 2, boxY + boxH / 2, boxW * 0.49, boxH * 0.48, -0.04, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
    canvas.width = 0;
    canvas.height = 0;
    if (blob) {
      downloadSingleBlob(blob, `provino-contatto-${slugify(currentRoll.film.name)}.jpg`);
      showToast("Foglio Provini a Contatto salvato!", { tone: "ok" });
    }
  } finally {
    hideBusy();
  }
}

function applyNegativeTransform(): void {
  const imgEl = document.getElementById("negModalImg");
  const badge = document.getElementById("negZoomBadge");
  const resetBtn = document.getElementById("negModalResetZoomBtn");
  if (imgEl) imgEl.style.transform = `translate3d(${negPanX}px, ${negPanY}px, 0) scale(${negZoom.toFixed(3)})`;
  if (badge) badge.textContent = `${negZoom.toFixed(1)}×`;
  if (resetBtn) resetBtn.style.display = negZoom > 1.05 ? "inline-flex" : "none";
}

function resetNegativeZoom(): void {
  negZoom = 1.0;
  negPanX = 0;
  negPanY = 0;
  applyNegativeTransform();
}

async function renderNegativeSlideAtIdx(idx: number): Promise<void> {
  if (!currentRoll?.frames[idx]) return;
  activeNegIdx = idx;
  resetNegativeZoom();

  const frame = currentRoll.frames[idx];
  const negMode = getRollNegativeMode(currentRoll);
  const titleEl = document.getElementById("negModalTitle");
  const metaEl = document.getElementById("negModalMeta");
  if (titleEl) titleEl.textContent = `${negMode === 0 ? "Diapositiva" : "Negativo"} #${String(frame.number).padStart(2, "0")} (${idx + 1}/${currentRoll.frames.length})`;
  if (metaEl) metaEl.textContent = `${currentRoll.film.name} • f/${frame.aperture || 4} • ${frame.shutterLabel || "1/125"}s${frame.flash ? " • FLASH" : ""}`;

  const starBtn = document.getElementById("negModalStarBtn");
  if (starBtn) {
    setStarButtonState(starBtn, frame.starred);
    starBtn.classList.toggle("btn-gold", !!frame.starred);
  }
  const prevB = document.getElementById("negPrevBtn") as HTMLButtonElement | null;
  const nextB = document.getElementById("negNextBtn") as HTMLButtonElement | null;
  if (prevB) prevB.disabled = idx <= 0;
  if (nextB) nextB.disabled = idx >= currentRoll.frames.length - 1;

  const noteEl = document.getElementById("negDidacticNote");
  if (noteEl) {
    noteEl.textContent = negMode === 0
      ? "Diapositiva E-6: già positiva, pronta per Ilfochrome-inspired."
      : negMode === 2
        ? "Negativo B&N: più argento scuro vedi, più luce apparirà sulla stampa."
        : "Maschera arancione C-41: i cieli azzurri appaiono arancioni. Passa all'Ingranditore per invertire i colori.";
  }

  if (!frame.rawBlob) return;
  const token = ++negRenderToken;
  const rawImg = await loadImageFromSource(frame.rawBlob);
  if (token !== negRenderToken) return;
  const negCanvas = renderFilmPipeline(rawImg, currentRoll.film, frame, currentRoll.pushStops, null, false, 1400, negMode);
  const negBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.9);
  if (token !== negRenderToken || !negBlob) return;
  const imgEl = document.getElementById("negModalImg") as HTMLImageElement | null;
  if (imgEl) attachBlobToImage(imgEl, negBlob);
}

async function openNegativeViewer(idx: number): Promise<void> {
  document.getElementById("negativeModal")?.classList.add("open");
  host.ensureBackGuard();
  await renderNegativeSlideAtIdx(idx);
}

export function closeNegativeModal(): void {
  document.getElementById("negativeModal")?.classList.remove("open");
}

async function exportContactFrames(framesToExport: FilmFrameRecord[], labelSlug: string): Promise<void> {
  if (!currentRoll || !framesToExport.length) {
    showToast("Metti prima la stellina ★ su almeno una foto.", { tone: "warn" });
    return;
  }
  showBusy("Stampa Rullino 35mm HD", "Preparazione positivi...", 5);
  try {
    const items: Array<{ name: string; blob: Blob }> = [];
    const slug = slugify(currentRoll.film.name);
    const defPid = getDefaultPaperIdForFilm(currentRoll.film);

    for (let i = 0; i < framesToExport.length; i++) {
      const frame = framesToExport[i];
      if (!frame.rawBlob) continue;
      updateBusy(`Stampa ${i + 1}/${framesToExport.length}...`, Math.round(((i + 1) / framesToExport.length) * 65));
      await waitPaint();
      const img = await loadImageFromSource(frame.rawBlob);
      const ps: PrintState = {
        paperId: frame.printState?.paperId ?? defPid,
        presetId: frame.printState?.presetId ?? "custom",
        time: frame.printState?.time ?? 12.0,
        enlargerApIdx: frame.printState?.enlargerApIdx ?? 3,
        grade: frame.printState?.grade ?? 2.5,
        cyan: frame.printState?.cyan ?? 0,
        mag: frame.printState?.mag ?? 0,
        yel: frame.printState?.yel ?? 0,
        tonerType: frame.printState?.tonerType ?? 0,
        tonerAmount: frame.printState?.tonerAmount ?? 0,
        testStrip: false,
        burn: frame.printState?.burn ?? 0.08,
        border: frame.printState?.border ?? "none",
        borderThickness: frame.printState?.borderThickness ?? 0.06,
        grainScale: frame.printState?.grainScale ?? 1.0,
        paperTexScale: frame.printState?.paperTexScale ?? 1.0,
        zoom: frame.printState?.zoom ?? 1.0,
        rotation: frame.printState?.rotation ?? 0,
        panX: frame.printState?.panX ?? 0,
        panY: frame.printState?.panY ?? 0,
        autoCropRotate: frame.printState?.autoCropRotate ?? true,
        darkroomPhysics: frame.printState?.darkroomPhysics ?? false,
        bwFilter: frame.printState?.bwFilter ?? "none",
        defects: ensureFrameDefects(frame)
      };
      const rendered = renderFilmPipeline(img, currentRoll.film, frame, currentRoll.pushStops, ps, false, null, 0);
      const blob = await canvasToBlob(rendered, "image/jpeg", 0.95);
      if (blob) {
        items.push({ name: `${slug}-f${String(frame.number).padStart(2, "0")}.jpg`, blob });
        frame.savedLocally = true;
        await saveRollFrame(frame);
      }
    }

    await downloadImagesBatch(items, `analog-photolab-${slug}-${labelSlug}.zip`, (cur, tot) => {
      updateBusy(`Creazione ZIP ${cur}/${tot}...`, 65 + Math.round((cur / tot) * 35));
    });
    await refreshArchiveList();
    await host.refreshStorageSummary();
    await openContactSheet();
    showToast(`${items.length} stampe esportate!`, { tone: "ok" });
  } finally {
    hideBusy();
  }
}

/* --- Ingranditore / Stampa (PrintState salvato per singolo frame!) --- */
let activePrintIdx = 0;
let activePrintImg: HTMLImageElement | null = null;
let activePrintPreviewImg: HTMLCanvasElement | HTMLImageElement | null = null;
let printShowOriginal = false;
let splitCompareActive = false;
let splitRatio = 0.5;
let activeFrameThumbDirty = false;
let printRafPending = false;
let printInteractivePreview = false;
let defectSaveTimer: ReturnType<typeof setTimeout> | undefined;
let printStateSaveTimer: ReturnType<typeof setTimeout> | undefined;

let activePrintPresetDefaults = {
  time: 12.0, grade: 2.5, cyan: 0, mag: 0, yel: 0, burn: 0.08,
  enlargerApIdx: 3, tonerType: 0, tonerAmount: 0.6,
  zoom: 1.0, rotation: 0, borderThickness: 0.06, grainScale: 1.0, paperTexScale: 1.0
};

let printState: PrintState = {
  presetId: "lab-std", paperId: "kodak-endura", time: 12.0, enlargerApIdx: 3,
  grade: 2.5, cyan: 0, mag: 0, yel: 0, tonerType: 0, tonerAmount: 0.6,
  testStrip: false, burn: 0.08, border: "none", borderThickness: 0.06,
  grainScale: 1.0, paperTexScale: 1.0, zoom: 1.0, rotation: 0, panX: 0, panY: 0,
  autoCropRotate: true, darkroomPhysics: false, bwFilter: "none",
  defects: createDefaultFrameDefects(0.42)
};

function build35mmPreviewSource(img: HTMLImageElement, maxDim = 1100): HTMLCanvasElement | HTMLImageElement {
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

function layoutPrintPreview(): void {
  const stage = document.getElementById("printStage");
  const wrap = document.getElementById("printWrapper");
  const printCanvas = document.getElementById("printCanvas") as HTMLCanvasElement | null;
  if (!stage || !wrap || !printCanvas || !printCanvas.width || !printCanvas.height) return;

  const availW = Math.max(80, stage.clientWidth - 24);
  const availH = Math.max(80, stage.clientHeight - 24);
  const aspect = printCanvas.width / printCanvas.height;
  const t = printState.border === "white" ? printState.borderThickness : 0;

  const maxW = Math.min(availW / (1 + t * 2), availH / (1 / aspect + t * 2));
  const dispW = Math.max(40, Math.floor(maxW));
  const dispH = Math.max(40, Math.floor(dispW / aspect));

  printCanvas.style.width = `${dispW}px`;
  printCanvas.style.height = `${dispH}px`;
  const padPx = Math.round(dispW * t);
  wrap.style.padding = `${padPx}px`;

  updateSplitOverlayLayout();
}

function updateSplitOverlayLayout(): void {
  const ov = document.getElementById("splitCompareOverlay");
  const line = document.getElementById("splitLine");
  const row = document.getElementById("splitSliderRow");
  const origCanvas = document.getElementById("splitOrigCanvas") as HTMLCanvasElement | null;
  const printCanvas = document.getElementById("printCanvas") as HTMLCanvasElement | null;
  if (!ov || !line || !row || !origCanvas || !printCanvas) return;

  ov.classList.toggle("visible", splitCompareActive);
  line.classList.toggle("visible", splitCompareActive);
  row.classList.toggle("visible", splitCompareActive);
  if (!splitCompareActive) return;

  const pct = Math.max(0, Math.min(100, splitRatio * 100));
  ov.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
  line.style.left = `${pct}%`;
  const src = activePrintPreviewImg || activePrintImg;
  if (src && currentRoll?.frames[activePrintIdx]) {
    origCanvas.width = printCanvas.width;
    origCanvas.height = printCanvas.height;
    renderFilmPipeline(src, currentRoll.film, currentRoll.frames[activePrintIdx], currentRoll.pushStops, printState, true, printCanvas.width, 0, origCanvas);
  }
}

function renderTestStripOverlay(): void {
  const ov = document.getElementById("testStripOverlay");
  if (!ov) return;
  ov.classList.toggle("visible", printState.testStrip);
  if (!printState.testStrip) { ov.innerHTML = ""; return; }
  const isSlide = currentRoll?.film.mode === "slide";
  const expDir = printState.darkroomPhysics ? (isSlide ? 1 : -1) : 1;
  const evs = [-1.0, -0.5, 0.0, 0.5, 1.0];
  ov.innerHTML = evs.map((ev) => {
    const sec = (printState.time * Math.pow(2, ev * expDir)).toFixed(1);
    return `<div class="test-strip-col"><span class="test-strip-tag">${sec}s</span></div>`;
  }).join("");
}

function renderPrintPresetsAndPapers(): void {
  const pStrip = document.getElementById("printPresetStrip");
  if (pStrip) {
    pStrip.innerHTML = "";
    PRINT_PRESETS.forEach((pr) => {
      const chip = document.createElement("div");
      chip.className = "preset-chip" + (printState.presetId === pr.id ? " active" : "");
      const st = document.createElement("strong");
      st.textContent = pr.name;
      const sm = document.createElement("small");
      sm.textContent = pr.sub;
      chip.append(st, sm);
      makeAccessibleButton(chip, () => {
        activePrintPresetDefaults = {
          ...activePrintPresetDefaults,
          time: pr.time, grade: pr.grade, cyan: pr.cyan, mag: pr.mag, yel: pr.yel,
          burn: pr.burn, tonerType: pr.tonerType, tonerAmount: pr.tonerAmount || 0.5
        };
        printState = {
          ...printState,
          presetId: pr.id, paperId: pr.paperId, time: pr.time, grade: pr.grade,
          cyan: pr.cyan, mag: pr.mag, yel: pr.yel, burn: pr.burn, border: pr.border,
          tonerType: pr.tonerType, tonerAmount: pr.tonerAmount || 0.5
        };
        syncPrintControlsUI(true);
        schedulePrintPreview(false);
        schedulePersistPrintState();
      });
      pStrip.appendChild(chip);
    });
  }

  const bwGroup = document.getElementById("paperGroupBW");
  const colGroup = document.getElementById("paperGroupColor");
  if (!bwGroup || !colGroup) return;
  bwGroup.innerHTML = "";
  colGroup.innerHTML = "";

  PAPER_STOCKS.forEach((pk) => {
    const card = document.createElement("div");
    card.className = "paper-card" + (printState.paperId === pk.id ? " active" : "");
    const sw = document.createElement("div");
    sw.className = "paper-swatch";
    sw.style.backgroundColor = pk.swatch;
    const textWrap = document.createElement("div");
    const st = document.createElement("strong");
    st.textContent = pk.name;
    const sm = document.createElement("small");
    sm.textContent = pk.desc;
    textWrap.append(st, sm);
    card.append(sw, textWrap);
    makeAccessibleButton(card, () => {
      printState.presetId = "custom";
      printState.paperId = pk.id;
      syncPrintControlsUI(true);
      schedulePrintPreview(false);
      schedulePersistPrintState();
    });
    if (pk.isBW) bwGroup.appendChild(card);
    else colGroup.appendChild(card);
  });
}

function renderBWFilterStrip(): void {
  const strip = document.getElementById("bwFilterStrip");
  if (!strip) return;
  strip.innerHTML = "";
  BW_OPTICAL_FILTERS.forEach((bf) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bw-filter-pill" + (printState.bwFilter === bf.id ? " active" : "");
    btn.textContent = bf.label;
    btn.title = bf.desc;
    btn.addEventListener("click", () => {
      playDarkroomTick("grade");
      printState.bwFilter = bf.id;
      renderBWFilterStrip();
      schedulePrintPreview(false);
      schedulePersistPrintState();
    });
    strip.appendChild(btn);
  });
}

function syncPrintControlsUI(rebuildCards = false): void {
  if (rebuildCards) {
    renderPrintPresetsAndPapers();
    renderBWFilterStrip();
  }

  const paper = PAPER_STOCKS.find((p) => p.id === printState.paperId) ?? PAPER_STOCKS[0];
  const isSlide = currentRoll?.film.mode === "slide";
  const frame = currentRoll?.frames[activePrintIdx] ?? null;

  const setVal = (id: string, v: string | number) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = String(v);
  };
  const setTxt = (id: string, txt: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setVal("prZoomSlider", printState.zoom); setTxt("prZoomVal", `${printState.zoom.toFixed(2)}x`);
  setVal("prRotSlider", printState.rotation); setTxt("prRotVal", `${Math.round(printState.rotation)}°`);
  setVal("prTimeSlider", printState.time); setTxt("prTimeVal", `${printState.time.toFixed(1)}s`);
  setVal("prLensApSlider", printState.enlargerApIdx); setTxt("prLensApVal", `f/${ENLARGER_APERTURES[printState.enlargerApIdx]}`);
  setVal("prGradeSlider", printState.grade); setTxt("prGradeVal", `Gr. ${printState.grade.toFixed(1)}`);
  setVal("prCyanSlider", printState.cyan); setTxt("prCyanVal", `${printState.cyan > 0 ? "+" : ""}${printState.cyan} C`);
  setVal("prMagSlider", printState.mag); setTxt("prMagVal", `${printState.mag > 0 ? "+" : ""}${printState.mag} M`);
  setVal("prYelSlider", printState.yel); setTxt("prYelVal", `${printState.yel > 0 ? "+" : ""}${printState.yel} Y`);
  setVal("prTonerSelect", printState.tonerType);
  setVal("prTonerIntSlider", printState.tonerAmount); setTxt("prTonerIntVal", `${Math.round(printState.tonerAmount * 100)}%`);
  setVal("prBurnSlider", printState.burn); setTxt("prBurnVal", `${Math.round(printState.burn * 100)}%`);
  setVal("prGrainSlider", printState.grainScale); setTxt("prGrainVal", `${Math.round(printState.grainScale * 100)}%`);
  setVal("prPaperTexSlider", printState.paperTexScale); setTxt("prPaperTexVal", `${Math.round(printState.paperTexScale * 100)}%`);
  setVal("prBorderThickSlider", printState.borderThickness); setTxt("prBorderThickVal", `${Math.round(printState.borderThickness * 100)}%`);

  const show = (id: string, visible: boolean, disp = "flex") => {
    const el = document.getElementById(id);
    if (el) el.style.display = visible ? disp : "none";
  };
  show("tonerIntRow", paper.isBW && printState.tonerType > 0);
  show("borderThicknessRow", printState.border === "white");
  show("bwGradeBlock", paper.isBW);
  show("bwTonerBlock", paper.isBW);
  show("bwOpticalFilterBlock", paper.isBW);
  show("ra4HeadBlock", !paper.isBW);

  const autoCropBtn = document.getElementById("prAutoCropBtn");
  if (autoCropBtn) {
    autoCropBtn.textContent = printState.autoCropRotate ? "📐 Auto-Crop: ON" : "📐 Auto-Crop: OFF";
    autoCropBtn.classList.toggle("btn-gold-outline", printState.autoCropRotate);
  }

  const physBtn = document.getElementById("prDarkroomPhysicsBtn");
  if (physBtn) {
    physBtn.textContent = printState.darkroomPhysics ? "🧪 Fisica Reale: ON" : "🧪 Fisica Reale: OFF";
    physBtn.classList.toggle("btn-gold", printState.darkroomPhysics);
    physBtn.classList.toggle("btn-gold-outline", !printState.darkroomPhysics);
  }

  const splitBtn = document.getElementById("prSplitCompareBtn");
  if (splitBtn) {
    splitBtn.textContent = splitCompareActive ? "◧ Prima/Dopo: ON" : "◧ Prima/Dopo";
    splitBtn.classList.toggle("btn-gold", splitCompareActive);
    splitBtn.classList.toggle("btn-gold-outline", !splitCompareActive);
  }

  const lightBtn = document.getElementById("prLightingShiftBtn");
  if (lightBtn && currentRoll && frame) {
    const isTungsten = (currentRoll.film.temp || 0) <= -0.05;
    lightBtn.style.display = isTungsten ? "inline-flex" : "none";
    const active85B = (frame.lightingShift || 0) > 0.01;
    lightBtn.classList.toggle("btn-gold", active85B);
    lightBtn.classList.toggle("btn-gold-outline", !active85B);
    lightBtn.textContent = active85B ? "💡 Luce: Diurna (85B ON)" : "💡 Luce: Tungsteno (85B OFF)";
  }

  const ra4Explain = document.getElementById("ra4PhysicsExplain");
  if (ra4Explain) {
    ra4Explain.textContent = isSlide
      ? `Stampa diretta da Diapositiva (${paper.name}): +Giallo riscalda, +Magenta aggiunge magenta, +Ciano raffredda.`
      : "Da negativo colore i filtri sono sottrattivi: +Giallo (Y) rende più Blu, +Magenta (M) più Verde, +Ciano (C) più Rossa.";
  }

  const stripBtn = document.getElementById("prTestStripBtn");
  if (stripBtn) {
    stripBtn.textContent = printState.testStrip ? "📏 Provino (5 Tempi): ON" : "📏 Provino (5 Tempi): OFF";
    stripBtn.classList.toggle("btn-gold", printState.testStrip);
    stripBtn.classList.toggle("btn-gold-outline", !printState.testStrip);
  }

  const d = printState.defects;
  const syncDef = (boxId: string, togId: string, sliderId: string, valId: string, item: { active: boolean; intensity: number }) => {
    document.getElementById(boxId)?.classList.toggle("active", item.active);
    document.getElementById(togId)?.classList.toggle("active", item.active);
    setVal(sliderId, item.intensity);
    setTxt(valId, `${Math.round(item.intensity * 100)}%`);
  };
  syncDef("boxPrLeaks", "prToggleLeaks", "prLeakInt", "prLeakIntVal", d.lightLeak);
  syncDef("boxPrChem", "prToggleChem", "prChemInt", "prChemIntVal", d.chemStain);
  syncDef("boxPrAged", "prToggleAgedPaper", "prAgedInt", "prAgedIntVal", d.agedPaper);
  syncDef("boxPrScratches", "prToggleScratches", "prScratchInt", "prScratchIntVal", d.scratches);

  const wrap = document.getElementById("printWrapper");
  if (wrap) {
    wrap.style.setProperty("--paper-bg", d.agedPaper.active && d.agedPaper.intensity > 0 ? "#e8d6b3" : paper.swatch);
    wrap.className = "print-frame-wrapper" + (printState.border === "white" ? " border-white" : "");
  }
  document.querySelectorAll<HTMLElement>("#borderSelector button").forEach((b) => {
    b.classList.toggle("btn-gold-outline", b.dataset.border === printState.border);
  });

  renderTestStripOverlay();
  layoutPrintPreview();
}

function schedulePersistFrameDefects(markThumbDirty = true): void {
  const frame = currentRoll?.frames[activePrintIdx];
  if (!frame) return;
  frame.defects = structuredClone(printState.defects);
  frame.defectSeed = frame.defects.seed;
  if (markThumbDirty) activeFrameThumbDirty = true;
  if (defectSaveTimer !== undefined) clearTimeout(defectSaveTimer);
  defectSaveTimer = setTimeout(() => { saveRollFrame(frame).catch(() => {}); }, 250);
}

function schedulePersistPrintState(): void {
  const frame = currentRoll?.frames[activePrintIdx];
  if (!frame) return;
  const { defects: _d, testStrip: _t, ...rest } = printState;
  void _d;
  void _t;
  frame.printState = structuredClone(rest);
  if (printStateSaveTimer !== undefined) clearTimeout(printStateSaveTimer);
  printStateSaveTimer = setTimeout(() => { saveRollFrame(frame).catch(() => {}); }, 300);
}

async function openPrintEnlarger(idx: number): Promise<void> {
  if (!currentRoll?.frames[idx]) return;
  activePrintIdx = idx;
  activeFrameThumbDirty = false;
  splitCompareActive = false;
  const frame = currentRoll.frames[idx];
  if (!frame.rawBlob) return;

  const titleEl = document.getElementById("printFrameTitle");
  const exifEl = document.getElementById("printExifMeta");
  if (titleEl) titleEl.textContent = `Stampa #${String(frame.number).padStart(2, "0")}`;
  if (exifEl) exifEl.textContent = `${frame.mode || "AUTO"} • f/${frame.aperture || 4} • ${frame.shutterLabel || "1/125"}s${frame.flash ? " • FLASH" : ""}`;

  const frameDef = ensureFrameDefects(frame);
  const defPreset = currentRoll.film.mode === "bw" ? PRINT_PRESETS[1] : currentRoll.film.mode === "slide" ? PRINT_PRESETS[3] : PRINT_PRESETS[0];
  const defPaperId = currentRoll.film.mode === "slide" ? "ilfochrome-classic" : defPreset.paperId;

  activePrintPresetDefaults = {
    time: defPreset.time, grade: defPreset.grade, cyan: 0, mag: 0, yel: 0, burn: defPreset.burn,
    enlargerApIdx: 3, tonerType: defPreset.tonerType, tonerAmount: defPreset.tonerAmount || 0.5,
    zoom: 1.0, rotation: 0, borderThickness: 0.06, grainScale: 1.0, paperTexScale: 1.0
  };

  // Ripristina le impostazioni di stampa salvate sul fotogramma se presenti! (BUG-12b)
  const saved = frame.printState;
  printState = {
    presetId: saved?.presetId ?? (currentRoll.film.mode === "slide" ? "custom" : defPreset.id),
    paperId: saved?.paperId ?? defPaperId,
    time: saved?.time ?? defPreset.time,
    enlargerApIdx: saved?.enlargerApIdx ?? 3,
    grade: saved?.grade ?? defPreset.grade,
    cyan: saved?.cyan ?? 0,
    mag: saved?.mag ?? 0,
    yel: saved?.yel ?? 0,
    tonerType: saved?.tonerType ?? defPreset.tonerType,
    tonerAmount: saved?.tonerAmount ?? (defPreset.tonerAmount || 0.5),
    testStrip: false,
    burn: saved?.burn ?? defPreset.burn,
    border: saved?.border ?? defPreset.border,
    borderThickness: saved?.borderThickness ?? 0.06,
    grainScale: saved?.grainScale ?? 1.0,
    paperTexScale: saved?.paperTexScale ?? 1.0,
    zoom: saved?.zoom ?? 1.0,
    rotation: saved?.rotation ?? 0,
    panX: saved?.panX ?? 0,
    panY: saved?.panY ?? 0,
    autoCropRotate: saved?.autoCropRotate ?? true,
    darkroomPhysics: saved?.darkroomPhysics ?? false,
    bwFilter: saved?.bwFilter ?? "none",
    defects: structuredClone(frameDef)
  };

  activePrintImg = await loadImageFromSource(frame.rawBlob);
  activePrintPreviewImg = build35mmPreviewSource(activePrintImg, 1100);
  document.getElementById("printModal")?.classList.add("open");
  host.ensureBackGuard();
  updatePrintPreviewNow(false);
  syncPrintControlsUI(true);
}

export async function closePrintModal(): Promise<void> {
  if (defectSaveTimer !== undefined) clearTimeout(defectSaveTimer);
  if (printStateSaveTimer !== undefined) clearTimeout(printStateSaveTimer);

  const rollRef = currentRoll;
  const frame = rollRef?.frames[activePrintIdx] ?? null;
  if (frame) {
    const { defects: _d, testStrip: _t, ...rest } = printState;
    void _d;
    void _t;
    frame.printState = structuredClone(rest);
    frame.defects = structuredClone(printState.defects);
    frame.defectSeed = frame.defects.seed;
    await saveRollFrame(frame);
  }

  const rawToUse = activePrintImg;
  const shouldRefreshThumb = activeFrameThumbDirty && !!rollRef && !!frame && !!rawToUse;
  document.getElementById("printModal")?.classList.remove("open");
  activePrintImg = null;
  activePrintPreviewImg = null;
  splitCompareActive = false;

  if (shouldRefreshThumb && rollRef && frame && rawToUse) {
    const negMode = getRollNegativeMode(rollRef);
    const negCanvas = renderFilmPipeline(rawToUse, rollRef.film, frame, rollRef.pushStops, null, false, 480, negMode);
    frame.negThumbBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.84);
    frame.thumbBlob = frame.negThumbBlob;
    await saveRollFrame(frame);
    await openContactSheet();
  }
}

function updatePrintPreviewNow(isInteractive = false): void {
  const src = activePrintPreviewImg || activePrintImg;
  const frame = currentRoll?.frames[activePrintIdx];
  const printCanvas = document.getElementById("printCanvas") as HTMLCanvasElement | null;
  if (!src || !currentRoll || !frame || !printCanvas) return;
  renderFilmPipeline(src, currentRoll.film, frame, currentRoll.pushStops, printState, printShowOriginal, isInteractive ? 820 : 1100, 0, printCanvas);
  layoutPrintPreview();
}

function schedulePrintPreview(isInteractive = false): void {
  printInteractivePreview = isInteractive;
  if (printRafPending) return;
  printRafPending = true;
  requestAnimationFrame(() => {
    printRafPending = false;
    updatePrintPreviewNow(printInteractivePreview);
  });
}

/* --- Lab Emulsioni (non distruttivo, anti-XSS, fix cursor & ISO) --- */
let labEditingId = getFilms()[0].id;
let labSampleImg: HTMLCanvasElement | null = null;
let labShowOriginal = false;
let isoDebounceTimer: ReturnType<typeof setTimeout> | undefined;
let labSnapshotFilms: FilmStock[] | null = null;
let labSnapshotSelectedId: string | null = null;

function ensureBaseIsoProfile(film: FilmStock) {
  if (film._baseIsoProfile) return film._baseIsoProfile;
  const ref = DEFAULT_FILMS.find((d) => d.id === film.id) ?? film;
  film._baseIsoProfile = {
    iso: ref.iso, grain: ref.grain, grainSize: ref.grainSize,
    contrast: ref.contrast, toe: ref.toe, saturation: ref.saturation, bloom: ref.bloom
  };
  return film._baseIsoProfile;
}

function getLabPresetBaseline(film: FilmStock) {
  return DEFAULT_FILMS.find((d) => d.id === film.id) ?? film._presetDefaults ?? film;
}

// Clona automaticamente un film built-in alla prima modifica invece di sovrascriverlo! (BUG-13)
function ensureEditableFilm(): FilmStock {
  const films = getFilms();
  const current = films.find((x) => x.id === labEditingId) ?? films[0];
  const isBuiltin = DEFAULT_FILMS.some((d) => d.id === current.id);
  if (isBuiltin && !current._isUserClone) {
    const clone = structuredClone(current);
    clone.id = `custom-${Date.now()}`;
    clone.name = `${current.name} Custom`;
    clone._isUserClone = true;
    clone._presetDefaults = {
      toe: current.toe, shoulder: current.shoulder, contrast: current.contrast,
      temp: current.temp, tint: current.tint, saturation: current.saturation,
      halation: current.halation, bloom: current.bloom, grain: current.grain, grainSize: current.grainSize
    };
    ensureBaseIsoProfile(clone);
    films.push(clone);
    labEditingId = clone.id;
    populateLabSelect();
    showToast(`Creata copia "${clone.name}" (originale intatto!)`, { tone: "info", durationMs: 2600 });
    return clone;
  }
  return current;
}

function buildDefaultLabSampleCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 540;
  c.height = 360;
  const ctx = c.getContext("2d")!;

  const sky = ctx.createLinearGradient(0, 0, 0, 220);
  sky.addColorStop(0, "#1d3557"); sky.addColorStop(0.55, "#457b9d"); sky.addColorStop(0.88, "#f4a261"); sky.addColorStop(1, "#fff6d6");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 540, 220);

  const sun = ctx.createRadialGradient(420, 68, 8, 420, 68, 72);
  sun.addColorStop(0, "#ffffff"); sun.addColorStop(0.32, "#fff9dc"); sun.addColorStop(0.7, "rgba(255,210,140,0.35)"); sun.addColorStop(1, "rgba(255,210,140,0)");
  ctx.fillStyle = sun; ctx.fillRect(340, 0, 170, 150);

  const arch = ctx.createLinearGradient(0, 40, 170, 300);
  arch.addColorStop(0, "#0b0b0e"); arch.addColorStop(1, "#242228");
  ctx.fillStyle = arch; ctx.fillRect(0, 40, 130, 260);
  ctx.fillStyle = "#ffe599"; ctx.fillRect(42, 72, 22, 42);

  const grass = ctx.createLinearGradient(0, 215, 0, 305);
  grass.addColorStop(0, "#3b6e4c"); grass.addColorStop(1, "#1e3a28");
  ctx.fillStyle = grass; ctx.fillRect(130, 215, 410, 90);

  ctx.fillStyle = "#2e353b"; ctx.beginPath(); ctx.ellipse(275, 290, 66, 52, 0, Math.PI, 0); ctx.fill();
  const skin = ctx.createRadialGradient(264, 150, 10, 275, 165, 58);
  skin.addColorStop(0, "#f5cfb3"); skin.addColorStop(0.65, "#d8a07a"); skin.addColorStop(1, "#9a6345");
  ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(275, 165, 42, 52, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#251a14"; ctx.beginPath(); ctx.ellipse(275, 126, 44, 24, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "#1f1815"; ctx.beginPath(); ctx.arc(259, 160, 4, 0, Math.PI * 2); ctx.arc(291, 160, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#b05e52"; ctx.fillRect(264, 188, 22, 4);

  ctx.fillStyle = "#121215"; ctx.fillRect(0, 300, 540, 60);
  ["#c93b34", "#d97b29", "#e5c135", "#3d9956", "#3185b8", "#7e4fa3", "#c85b89"].forEach((col, i) => {
    ctx.fillStyle = col; ctx.fillRect(10 + i * 36, 308, 30, 22);
  });
  for (let g = 0; g < 8; g++) {
    const v = Math.round((g / 7) * 255);
    ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(272 + g * 32, 308, 28, 22);
  }
  ctx.fillStyle = "#98938a"; ctx.font = 'bold 10px "Courier New", monospace';
  ctx.fillText("SKIN • HIGHLIGHT • SHADOW • COLOR & GRAY RAMP", 12, 349);
  return c;
}

function renderLabPreview(): void {
  if (!document.getElementById("labModal")?.classList.contains("open")) return;
  const f = getFilms().find((x) => x.id === labEditingId) ?? getFilms()[0];
  if (!labSampleImg) labSampleImg = buildDefaultLabSampleCanvas();
  const c = document.getElementById("labPreviewCanvas") as HTMLCanvasElement | null;
  if (!c) return;
  renderFilmPipeline(labSampleImg, f, { exposureEV: 0, aperture: 2.8, defects: createDefaultFrameDefects(0.5) }, 0, null, labShowOriginal, 640, 0, c);
}

function applyIsoPhysics(film: FilmStock, newIso: number): void {
  const clampedIso = Math.max(12, Math.min(12800, Math.round(newIso)));
  if (clampedIso === film.iso) return;
  const base = ensureBaseIsoProfile(film);
  const stopsFromBase = Math.log2(clampedIso / Math.max(12, base.iso));
  film.iso = clampedIso;
  film.grain = +Math.max(0.006, Math.min(0.095, base.grain * Math.pow(1.36, stopsFromBase))).toFixed(3);
  film.grainSize = +Math.max(0.8, Math.min(2.25, base.grainSize + stopsFromBase * 0.12)).toFixed(2);
  film.contrast = +Math.max(0.08, Math.min(0.82, base.contrast + stopsFromBase * 0.025)).toFixed(2);
  film.toe = +Math.max(0.004, Math.min(0.055, base.toe + (stopsFromBase > 0 ? stopsFromBase * 0.002 : stopsFromBase * 0.0012))).toFixed(3);
  if (film.mode !== "bw") film.saturation = +Math.max(0.65, Math.min(1.35, base.saturation * Math.pow(0.965, stopsFromBase))).toFixed(2);
  film.bloom = +Math.max(0.0, Math.min(0.65, base.bloom + Math.max(0, stopsFromBase) * 0.012)).toFixed(2);
}

function populateLabSelect(): void {
  const sel = document.getElementById("labFilmSelect") as HTMLSelectElement | null;
  if (!sel) return;
  sel.innerHTML = "";
  getFilms().forEach((f) => {
    const opt = document.createElement("option");
    opt.value = f.id;
    opt.textContent = `${f.name} (ISO ${f.iso})`;
    if (f.id === labEditingId) opt.selected = true;
    sel.appendChild(opt);
  });
}

function syncLabForm(skipNameInput = false): void {
  const f = getFilms().find((x) => x.id === labEditingId) ?? getFilms()[0];
  const edName = document.getElementById("edName") as HTMLInputElement | null;
  if (edName && !skipNameInput && document.activeElement !== edName) edName.value = f.name;
  const edIso = document.getElementById("edIso") as HTMLInputElement | null;
  if (edIso && document.activeElement !== edIso) edIso.value = String(f.iso);
  const edMode = document.getElementById("edMode") as HTMLSelectElement | null;
  if (edMode) edMode.value = f.mode;

  document.querySelectorAll<HTMLElement>("#labIsoPresets .iso-chip").forEach((ch) => {
    ch.classList.toggle("active", parseInt(ch.dataset.iso || "0", 10) === f.iso);
  });

  const theme = resolveFilmBrandTheme(f);
  const chip = document.getElementById("labBrandColorChip");
  const det = document.getElementById("labBrandDetectedLabel");
  const colInp = document.getElementById("edCustomColor") as HTMLInputElement | null;
  if (chip) chip.style.backgroundColor = sanitizeHexColor(theme.bg, "#e0a13c");
  if (det) {
    det.textContent = f.customColor
      ? `Colore personalizzato (${f.customColor})`
      : theme.isRecognizedBrand
        ? `Marca rilevata: ${theme.brand}`
        : `Colore custom automatico (${theme.color})`;
  }
  if (colInp) colInp.value = sanitizeHexColor(theme.color, "#e0a13c");

  const setS = (id: string, vid: string, val: number, fmt: (v: number) => string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    const vEl = document.getElementById(vid);
    if (el) el.value = String(val);
    if (vEl) vEl.textContent = fmt(val);
  };
  setS("edToe", "vToe", f.toe, (v) => v.toFixed(3));
  setS("edShoulder", "vShoulder", f.shoulder, (v) => `${Math.round(v * 100)}%`);
  setS("edContrast", "vContrast", f.contrast, (v) => `${Math.round(v * 100)}%`);
  setS("edTemp", "vTemp", f.temp, (v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`);
  setS("edTint", "vTint", f.tint, (v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`);
  setS("edSat", "vSat", f.saturation, (v) => `${Math.round(v * 100)}%`);
  setS("edHalation", "vHalation", f.halation, (v) => `${Math.round(v * 100)}%`);
  setS("edBloom", "vBloom", f.bloom, (v) => `${Math.round(v * 100)}%`);
  setS("edGrain", "vGrain", f.grain, (v) => String(Math.round(v * 1000)));
  setS("edGrainSize", "vGrainSize", f.grainSize, (v) => `${v.toFixed(2)}x`);

  const jsonArea = document.getElementById("jsonArea") as HTMLTextAreaElement | null;
  if (jsonArea) {
    const clean = { ...f };
    delete clean._baseIsoProfile;
    delete clean._presetDefaults;
    delete clean._isUserClone;
    jsonArea.value = JSON.stringify(clean, null, 2);
  }
}

function handleIsoChange(newVal: string | number): void {
  const val = parseInt(String(newVal), 10);
  if (Number.isNaN(val) || val < 12) return;
  const f = ensureEditableFilm();
  applyIsoPhysics(f, val);
  populateLabSelect();
  syncLabForm();
  renderLabPreview();
}

export function openLabModal(): void {
  const films = getFilms();
  labSnapshotFilms = structuredClone(films);
  labSnapshotSelectedId = selectedLoadFilmId;
  labEditingId = films.some((f) => f.id === selectedLoadFilmId) ? selectedLoadFilmId : films[0].id;
  films.forEach((f) => ensureBaseIsoProfile(f));
  populateLabSelect();
  syncLabForm();
  document.getElementById("labModal")?.classList.add("open");
  host.ensureBackGuard();
  renderLabPreview();
}

export function closeLabModalCancel(): void {
  if (isoDebounceTimer !== undefined) clearTimeout(isoDebounceTimer);
  if (labSnapshotFilms) {
    setFilms(structuredClone(labSnapshotFilms));
    selectedLoadFilmId = labSnapshotSelectedId || getFilms()[0].id;
  }
  document.getElementById("labModal")?.classList.remove("open");
  renderLoadView();
}

export function initFilm35mmModule(callbacks: Film35mmHost): void {
  host = callbacks;
  renderLoadView();

  onId("vfThirdsToggleBtn", "click", () => toggleThirdsVisible());

  // Leva di caricamento 35mm sia cliccabile sia trascinabile!
  const leverBtn = document.getElementById("advanceLeverBtn");
  const triggerArmLever = () => {
    if (isRewinding || (currentRoll && getEffectiveRollCount() >= currentRoll.capacity)) {
      playLockedShutterTick();
      shakeElement(leverBtn);
      return;
    }
    if (isShutterArmed) {
      playLockedShutterTick();
      return;
    }
    setShutterArmedState(true);
    vibratePattern([10, 22, 10, 22, 10, 22, 20]);
    if (leverBtn) {
      leverBtn.classList.remove("detent-pulse");
      void leverBtn.offsetWidth;
      leverBtn.classList.add("cocking", "detent-pulse");
      setTimeout(() => leverBtn.classList.remove("cocking"), 220);
      setTimeout(() => leverBtn.classList.remove("detent-pulse"), 360);
    }
    playAdvanceLeverSound();
  };

  if (leverBtn) {
    let startX = 0;
    let dragged = false;
    leverBtn.addEventListener("pointerdown", (e) => { startX = e.clientX; dragged = false; });
    leverBtn.addEventListener("pointermove", (e) => {
      if (!dragged && Math.abs(e.clientX - startX) > 22) {
        dragged = true;
        triggerArmLever();
      }
    });
    leverBtn.addEventListener("click", () => { if (!dragged) triggerArmLever(); });
  }

  onId("camMxBtn", "click", async () => {
    if (isCapturing || isRewinding) return;
    if (!mxMode) {
      mxMode = true;
      playLockedShutterTick();
      updateMxUI();
      showToast("Modalità MX attiva: scatta 2 esposizioni sullo stesso fotogramma.", { tone: "info" });
      return;
    }
    if (mxFirstCanvas && mxFirstExpInfo) {
      const saveSingle = await showConfirm(
        "Esci da MX",
        "Hai già acquisito la 1ª esposizione. Vuoi salvarla come scatto singolo oppure scartarla?",
        { confirmText: "Salva singola", cancelText: "Scarta 1° scatto" }
      );
      if (saveSingle) {
        const pendingCanvas = mxFirstCanvas;
        const pendingInfo = mxFirstExpInfo;
        const pendingFlash = mxFirstFlashFired;
        mxFirstCanvas = null;
        clearMxState(true);
        await enqueueLatentFrame(pendingCanvas, pendingInfo, pendingFlash);
      } else {
        clearMxState(true);
      }
      setShutterArmedState(isShutterArmed);
      return;
    }
    clearMxState(true);
    playLockedShutterTick();
  });

  onId("flashToggleBtn", "click", () => {
    if (getMediaStream() && !getActiveFlashCapability().available) {
      flashActive = false;
      update35mmFlashUI();
      showToast("Flash hardware non disponibile su questa lente posteriore.", { tone: "warn" });
      return;
    }
    flashActive = !flashActive;
    playLockedShutterTick();
    recalculateExposureTriangle();
  });

  onId("apertureSteppedSlider", "input", (e) => {
    selectedApertureIdx = parseInt((e.target as HTMLInputElement).value, 10);
    buildSteppedCameraSliders();
    recalculateExposureTriangle();
  });
  onId("shutterSteppedSlider", "input", (e) => {
    selectedShutterIdx = parseInt((e.target as HTMLInputElement).value, 10);
    buildSteppedCameraSliders();
    recalculateExposureTriangle();
  });
  onId("resetApertureBtn", "click", () => { selectedApertureIdx = 3; buildSteppedCameraSliders(); recalculateExposureTriangle(); });
  onId("resetShutterBtn", "click", () => { selectedShutterIdx = 3; buildSteppedCameraSliders(); recalculateExposureTriangle(); });
  onId("resetCamEvBtn", "click", () => {
    camCompEV = 0.0;
    const sl = document.getElementById("camExpSlider") as HTMLInputElement | null;
    const vl = document.getElementById("camExpVal");
    if (sl) sl.value = "0";
    if (vl) vl.textContent = "0.0";
    recalculateExposureTriangle();
  });

  document.querySelectorAll<HTMLElement>("#camModeSelector .mode-pill").forEach((pill) => {
    makeAccessibleButton(pill, () => {
      document.querySelectorAll("#camModeSelector .mode-pill").forEach((p) => {
        p.classList.remove("active", "mode-detent");
      });
      pill.classList.add("active");
      void pill.offsetWidth;
      pill.classList.add("mode-detent");
      setTimeout(() => pill.classList.remove("mode-detent"), 260);
      vibrateLight(8);
      camMode = (pill.dataset.mode as CameraMode35mm) || "AUTO";
      document.getElementById("waDialsGrid")?.classList.toggle("dual", camMode === "M");
      const apB = document.getElementById("apertureDialBox");
      const shB = document.getElementById("shutterDialBox");
      if (apB) apB.style.display = camMode === "AV" || camMode === "M" ? "flex" : "none";
      if (shB) shB.style.display = camMode === "TV" || camMode === "M" ? "flex" : "none";
      buildSteppedCameraSliders();
      recalculateExposureTriangle();
    });
  });

  onId("backHomeFromLoadBtn", "click", () => { host.refreshHomeStatus(); host.switchView("view-home"); });
  onId("openLabFromRollsBtn", "click", openLabModal);
  onId("openLabFromLoadBtn", "click", openLabModal);

  document.querySelectorAll<HTMLElement>("#expCountRow .exp-pill").forEach((pill) => {
    makeAccessibleButton(pill, () => {
      document.querySelectorAll("#expCountRow .exp-pill").forEach((p) => p.classList.remove("selected"));
      pill.classList.add("selected");
      selectedExposures = parseInt(pill.dataset.count || "12", 10);
    });
  });

  onId("loadRollBtn", "click", async () => {
    getAudioCtx();
    const films = getFilms();
    const srcFilm = films.find((f) => f.id === selectedLoadFilmId) ?? films[0];
    const filmCopy = structuredClone(srcFilm);
    delete filmCopy._baseIsoProfile;
    delete filmCopy._presetDefaults;
    delete filmCopy._isUserClone;

    currentRoll = {
      id: `roll-${Date.now()}`,
      createdAt: Date.now(),
      film: filmCopy,
      capacity: selectedExposures,
      eiISO: selectedEiISO || filmCopy.iso,
      status: "shooting",
      pushStops: 0,
      devDefects: { lightLeaks: false, chemStains: false, agedPaper: false },
      frameIds: [],
      frames: []
    };
    await saveRollMeta(toMeta(currentRoll));
    host.refreshHomeStatus();
    enterCameraMode();
  });

  onId("camHomeBtn", "click", async () => {
    if (isRewinding) return;
    if (mxFirstCanvas && mxFirstExpInfo) {
      const saveSingle = await showConfirm(
        "Uscire dalla fotocamera?",
        "Hai una 1ª esposizione MX in sospeso. Salvarla come scatto singolo prima di tornare alla Home?",
        { confirmText: "Salva singola", cancelText: "Scarta 1° scatto" }
      );
      if (saveSingle) {
        const pendingCanvas = mxFirstCanvas;
        const pendingInfo = mxFirstExpInfo;
        const pendingFlash = mxFirstFlashFired;
        mxFirstCanvas = null;
        clearMxState(true);
        await enqueueLatentFrame(pendingCanvas, pendingInfo, pendingFlash);
      } else {
        clearMxState(true);
      }
    } else {
      clearMxState(true);
    }
    await stopCamera();
    stop35mmMeter();
    isCapturing = false;
    await wait35mmSaveQueue();
    host.refreshHomeStatus();
    await host.refreshStorageSummary();
    host.switchView("view-home");
  });

  onId("camExpSlider", "input", (e) => {
    camCompEV = parseFloat((e.target as HTMLInputElement).value);
    const vl = document.getElementById("camExpVal");
    if (vl) vl.textContent = `${camCompEV > 0 ? "+" : ""}${camCompEV.toFixed(1)}`;
    recalculateExposureTriangle();
  });

  onId("switchCamBtn", "click", () => {
    if (isCapturing || isRestartingCamera()) return;
    toggleFacingMode();
    startCamera().catch(() => {});
  });

  onId("shutterBtn", "click", async () => {
    if (isCapturing || isRewinding) return;
    if (!currentRoll || getEffectiveRollCount() >= currentRoll.capacity) {
      playLockedShutterTick();
      shakeElement(document.getElementById("shutterBtn"));
      return;
    }
    if (!isShutterArmed) {
      playLockedShutterTick();
      shakeElement(document.getElementById("shutterBtn"));
      shakeElement(document.getElementById("advanceLeverBtn"));
      return;
    }
    if (isRestartingCamera()) await withTimeout(getCameraRestartPromise(), 1500, undefined);

    const video = document.getElementById("camVideo") as HTMLVideoElement | null;
    if (!getMediaStream() || !video || video.readyState < 2 || video.videoWidth === 0) {
      showToast("Fotocamera non pronta: usa '+ GALLERIA' per esporre una foto.", { tone: "warn" });
      return;
    }

    const expInfo = recalculateExposureTriangle();
    const useFlash = flashActive && getActiveFlashCapability().available;
    const curtain = document.getElementById("shutterCurtain");
    const blinkDuration = Math.min(600, Math.max(95, expInfo.shutter.sec * 1000));
    const targetRatio = video.videoWidth > video.videoHeight ? 4 / 3 : 3 / 4;

    isCapturing = true;
    try {
      const { canvas: capCanvas, hardwareFlashFired } = await captureFrameWithSyncedFlash(video, targetRatio, {
        useFlash,
        maxLongSide: 2400,
        curtainEl: curtain,
        curtainMinMs: blinkDuration,
        restartStreamFn: startCamera,
        onShutterFire: () => playShutterSound(expInfo.shutter.sec, useFlash)
      });
      if (!capCanvas) return;
      if (await handle35mmMxCapture(capCanvas, expInfo, hardwareFlashFired, false)) return;
      setShutterArmedState(false);
      await enqueueLatentFrame(capCanvas, expInfo, hardwareFlashFired);
    } finally {
      isCapturing = false;
    }
  });

  onId("camGalleryInput", "change", async (e) => {
    const input = e.target as HTMLInputElement;
    if (isRewinding || (currentRoll && getEffectiveRollCount() >= currentRoll.capacity)) { input.value = ""; return; }
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const img = await loadImageFromSource(file);
      const expInfo = recalculateExposureTriangle();
      playShutterSound(expInfo.shutter.sec, false);
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      if (await handle35mmMxCapture(c, expInfo, false, true)) return;
      await enqueueLatentFrame(c, expInfo, false);
    } catch {
      showToast("Impossibile caricare l'immagine selezionata.", { tone: "error" });
    }
  });

  onId("finishRewindBtn", "click", () => { executeRewindSequence().catch(() => {}); });
  onId("rewindEarlyBtn", "click", async () => {
    if (isRewinding || !currentRoll) return;
    const count = getEffectiveRollCount();
    if (count === 0 && !mxFirstCanvas) {
      const ok = await showConfirm("Rullino vuoto", "Nessuna foto scattata. Estrarre ed eliminare il rullino vuoto?", {
        confirmText: "Estrai",
        danger: true
      });
      if (ok) {
        clearMxState(true);
        await wait35mmSaveQueue();
        await deleteRollFull(currentRoll.id);
        currentRoll = null;
        host.refreshHomeStatus();
        host.refreshStorageSummary().catch(() => {});
        host.switchView("view-load");
      }
      return;
    }
    if (count >= currentRoll.capacity) { await executeRewindSequence(); return; }
    const ok = await showConfirm("Riavvolgi rullino", `Riavvolgere con ${count} scatti ed entrare in Camera Oscura?`, {
      confirmText: "Riavvolgi"
    });
    if (ok) await executeRewindSequence();
  });

  // Camera Oscura
  onId("darkroomHomeBtn", "click", () => { host.refreshHomeStatus(); host.switchView("view-home"); });
  document.querySelectorAll<HTMLElement>("#pushGrid .push-btn").forEach((btn) => {
    makeAccessibleButton(btn, () => {
      document.querySelectorAll("#pushGrid .push-btn").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      selectedPushStops = parseInt(btn.dataset.push || "0", 10);
    });
  });

  onId("drToggleLeaks", "click", function () { devLightLeaks = !devLightLeaks; this.classList.toggle("active", devLightLeaks); });
  onId("drToggleChem", "click", function () { devChemStains = !devChemStains; this.classList.toggle("active", devChemStains); });
  onId("drToggleAged", "click", function () { devAgedPaper = !devAgedPaper; this.classList.toggle("active", devAgedPaper); });

  onId("startDevelopBtn", "click", async () => {
    if (!currentRoll) return;
    const startBtn = document.getElementById("startDevelopBtn");
    const progBox = document.getElementById("devProgressBox");
    const progFill = document.getElementById("devProgressFill");
    const statusTxt = document.getElementById("devStatusText");
    if (startBtn) startBtn.style.display = "none";
    if (progBox) progBox.style.display = "flex";
    if (progFill) progFill.style.width = "5%";

    currentRoll.pushStops = selectedPushStops;
    currentRoll.devDefects = { lightLeaks: devLightLeaks, chemStains: devChemStains, agedPaper: devAgedPaper };
    const total = currentRoll.frames.length;
    const negMode = getRollNegativeMode(currentRoll);
     let prevHadLeak: boolean = false;

    for (let i = 0; i < total; i++) {
      if (statusTxt) statusTxt.textContent = `Sviluppo chimico fotogramma ${i + 1} di ${total}...`;
      if (progFill) progFill.style.width = `${Math.round(((i + 0.5) / Math.max(1, total)) * 100)}%`;
      await waitPaint();

      const frame = currentRoll.frames[i];
      if (!frame.rawBlob) continue;
      const fDef = ensureFrameDefects(frame);

      if (devLightLeaks) {
      const hit: boolean = Math.random() < (prevHadLeak ? 0.55 : 0.4);
        fDef.lightLeak.active = hit;
        fDef.lightLeak.intensity = hit ? +(0.35 + Math.random() * 0.65).toFixed(2) : 0;
        prevHadLeak = hit;
      } else { fDef.lightLeak.active = false; fDef.lightLeak.intensity = 0; prevHadLeak = false; }

      if (devChemStains) {
        const hit = Math.random() < 0.48;
        fDef.chemStain.active = hit;
        fDef.chemStain.intensity = hit ? +(0.35 + Math.random() * 0.65).toFixed(2) : 0;
      } else { fDef.chemStain.active = false; fDef.chemStain.intensity = 0; }

      if (devAgedPaper) {
        const hit = Math.random() < 0.55;
        fDef.agedPaper.active = hit;
        fDef.agedPaper.intensity = hit ? +(0.35 + Math.random() * 0.65).toFixed(2) : 0;
      } else { fDef.agedPaper.active = false; fDef.agedPaper.intensity = 0; }

      const img = await loadFastThumbnailSource(frame.rawBlob, 480);
      const negCanvas = renderFilmPipeline(img, currentRoll.film, frame, currentRoll.pushStops, null, false, 480, negMode);
      closeBitmapIfNeeded(img);
      frame.negThumbBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.84);
      frame.thumbBlob = frame.negThumbBlob;
      await saveRollFrame(frame);
    }

    if (progFill) progFill.style.width = "100%";
    if (statusTxt) statusTxt.textContent = "Asciugatura completata!";
    currentRoll.status = "developed";
    await saveRollMeta(toMeta(currentRoll));
    host.refreshHomeStatus();
    host.refreshStorageSummary().catch(() => {});
    refreshArchiveList().catch(() => {});
    await openContactSheet();
  });

  // Visore Negativi
  onId("negModalCloseBtn", "click", closeNegativeModal);
  onId("negModalResetZoomBtn", "click", resetNegativeZoom);
  onId("negModalStarBtn", "click", async () => {
    const fr = currentRoll?.frames[activeNegIdx];
    if (!fr) return;
    fr.starred = !fr.starred;
    await saveRollFrame(fr);
    const starBtn = document.getElementById("negModalStarBtn");
    if (starBtn) {
      setStarButtonState(starBtn, fr.starred);
      starBtn.classList.toggle("btn-gold", fr.starred);
    }
    await openContactSheet();
  });
  onId("negPrevBtn", "click", () => { if (activeNegIdx > 0) renderNegativeSlideAtIdx(activeNegIdx - 1).catch(() => {}); });
  onId("negNextBtn", "click", () => { if (currentRoll && activeNegIdx < currentRoll.frames.length - 1) renderNegativeSlideAtIdx(activeNegIdx + 1).catch(() => {}); });
  onId("negPrintBtn", "click", () => { closeNegativeModal(); openPrintEnlarger(activeNegIdx).catch(() => {}); });

  const negStage = document.getElementById("negModalStage");
  const negPointers = new Map<number, { x: number; y: number }>();
  let negPinchStartDist = 0;
  let negPinchStartZoom = 1;
  let negSwipeStart = { x: 0, y: 0, panX: 0, panY: 0, moved: false };
  let negLastTapTime = 0;

  if (negStage) {
    negStage.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      negPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (negPointers.size === 1) {
        negSwipeStart = { x: e.clientX, y: e.clientY, panX: negPanX, panY: negPanY, moved: false };
      } else if (negPointers.size === 2) {
        const pts = Array.from(negPointers.values());
        negPinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        negPinchStartZoom = negZoom;
      }
    });
    negStage.addEventListener("pointermove", (e) => {
      if (!negPointers.has(e.pointerId)) return;
      negPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (negPointers.size === 2) {
        const pts = Array.from(negPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (negPinchStartDist > 10) {
          negZoom = Math.max(1.0, Math.min(4.0, negPinchStartZoom * (dist / negPinchStartDist)));
          if (negZoom <= 1.02) { negZoom = 1.0; negPanX = 0; negPanY = 0; }
          applyNegativeTransform();
        }
        return;
      }
      const dx = e.clientX - negSwipeStart.x;
      const dy = e.clientY - negSwipeStart.y;
      if (Math.hypot(dx, dy) > 8) negSwipeStart.moved = true;
      if (negZoom > 1.05) {
        const limitX = negStage.clientWidth * (negZoom - 1) * 0.5;
        const limitY = negStage.clientHeight * (negZoom - 1) * 0.5;
        negPanX = Math.max(-limitX, Math.min(limitX, negSwipeStart.panX + dx));
        negPanY = Math.max(-limitY, Math.min(limitY, negSwipeStart.panY + dy));
        applyNegativeTransform();
      }
    });
    const endNeg = (e: PointerEvent) => {
      if (!negPointers.has(e.pointerId)) return;
      const endPos = negPointers.get(e.pointerId)!;
      negPointers.delete(e.pointerId);
      if (negPointers.size === 0) {
        const dx = endPos.x - negSwipeStart.x;
        const dy = endPos.y - negSwipeStart.y;
        if (!negSwipeStart.moved) {
          const now = Date.now();
          if (now - negLastTapTime < 280) {
            if (negZoom > 1.1) resetNegativeZoom();
            else { negZoom = 2.5; negPanX = 0; negPanY = 0; applyNegativeTransform(); }
            negLastTapTime = 0;
          } else negLastTapTime = now;
        } else if (negZoom <= 1.05 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0 && currentRoll && activeNegIdx < currentRoll.frames.length - 1) renderNegativeSlideAtIdx(activeNegIdx + 1).catch(() => {});
          else if (dx > 0 && activeNegIdx > 0) renderNegativeSlideAtIdx(activeNegIdx - 1).catch(() => {});
        }
      }
    };
    negStage.addEventListener("pointerup", endNeg);
    negStage.addEventListener("pointercancel", endNeg);
  }

  onId("csSelectAllBtn", "click", async () => {
    if (!currentRoll) return;
    const allStarred = currentRoll.frames.every((f) => f.starred);
    for (const f of currentRoll.frames) { f.starred = !allStarred; await saveRollFrame(f); }
    await openContactSheet();
  });
  onId("csSaveSelectedBtn", "click", async () => {
    if (currentRoll) await exportContactFrames(currentRoll.frames.filter((f) => f.starred), "scelte");
  });
  onId("csSaveAllBtn", "click", async () => {
    if (currentRoll) await exportContactFrames(currentRoll.frames, "tutte");
  });
  onId("csExportSheetBtn", "click", () => { exportAuthenticContactSheet().catch(() => {}); });
  onId("csBackArchiveBtn", "click", async () => {
    currentRoll = null;
    await refreshArchiveList();
    renderLoadView();
    host.switchView("view-load");
  });
  onId("newRollFromCsBtn", "click", () => {
    currentRoll = null;
    refreshArchiveList().catch(() => {});
    host.refreshHomeStatus();
    host.refreshStorageSummary().catch(() => {});
    host.switchView("view-home");
  });

  // Ingranditore
  window.addEventListener("resize", () => {
    if (document.getElementById("printModal")?.classList.contains("open")) layoutPrintPreview();
  });

  document.querySelectorAll<HTMLElement>("#printTabs .print-tab").forEach((tab) => {
    makeAccessibleButton(tab, () => {
      document.querySelectorAll("#printTabs .print-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".print-tab-body").forEach((b) => b.classList.remove("active"));
      tab.classList.add("active");
      const id = tab.dataset.tab;
      if (id) document.getElementById(id)?.classList.add("active");
    });
  });

  onId("prTestStripBtn", "click", () => { printState.testStrip = !printState.testStrip; syncPrintControlsUI(); schedulePrintPreview(false); });
  onId("prAutoCropBtn", "click", () => { printState.autoCropRotate = !printState.autoCropRotate; syncPrintControlsUI(); schedulePrintPreview(false); schedulePersistPrintState(); });
  onId("prDarkroomPhysicsBtn", "click", () => { printState.darkroomPhysics = !printState.darkroomPhysics; syncPrintControlsUI(); schedulePrintPreview(false); schedulePersistPrintState(); });
  onId("prSplitCompareBtn", "click", () => { splitCompareActive = !splitCompareActive; syncPrintControlsUI(); });
  onId("splitRangeInput", "input", (e) => {
    splitRatio = parseFloat((e.target as HTMLInputElement).value);
    updateSplitOverlayLayout();
  });

  onId("prLightingShiftBtn", "click", async () => {
    const frame = currentRoll?.frames[activePrintIdx];
    if (!frame) return;
    frame.lightingShift = (frame.lightingShift || 0) > 0.01 ? 0.0 : 0.14;
    activeFrameThumbDirty = true;
    await saveRollFrame(frame);
    syncPrintControlsUI();
    schedulePrintPreview(false);
  });

  const rotatePrint90 = () => {
    printState.rotation = (Math.round(printState.rotation) + 90) % 360;
    printState.panX = 0;
    printState.panY = 0;
    schedulePrintPreview(false);
    syncPrintControlsUI();
    schedulePersistPrintState();
  };
  onId("prRotate90Btn", "click", rotatePrint90);
  onId("headerRotate90Btn", "click", rotatePrint90);
  onId("prResetGeomBtn", "click", () => {
    printState.zoom = 1.0; printState.rotation = 0; printState.panX = 0; printState.panY = 0;
    schedulePrintPreview(false); syncPrintControlsUI(); schedulePersistPrintState();
  });

  onId("prZoomSlider", "input", (e) => {
    printState.zoom = parseFloat((e.target as HTMLInputElement).value);
    const maxPan = Math.max(0, 0.5 * (1 - 1 / printState.zoom));
    printState.panX = Math.max(-maxPan, Math.min(maxPan, printState.panX));
    printState.panY = Math.max(-maxPan, Math.min(maxPan, printState.panY));
    const v = document.getElementById("prZoomVal");
    if (v) v.textContent = `${printState.zoom.toFixed(2)}x`;
    schedulePrintPreview(true);
    schedulePersistPrintState();
  });
  onId("prZoomSlider", "change", () => schedulePrintPreview(false));

  onId("prRotSlider", "input", (e) => {
    printState.rotation = parseFloat((e.target as HTMLInputElement).value) % 360;
    const v = document.getElementById("prRotVal");
    if (v) v.textContent = `${Math.round(printState.rotation)}°`;
    schedulePrintPreview(true);
    schedulePersistPrintState();
  });
  onId("prRotSlider", "change", () => schedulePrintPreview(false));

  onId("prLensApSlider", "input", (e) => {
    const nextIdx = parseInt((e.target as HTMLInputElement).value, 10);
    if (nextIdx !== printState.enlargerApIdx) playDarkroomTick("aperture");
    printState.enlargerApIdx = nextIdx;
    syncPrintControlsUI(); schedulePrintPreview(true); schedulePersistPrintState();
  });
  onId("prLensApSlider", "change", () => schedulePrintPreview(false));

  onId("prTonerSelect", "change", (e) => {
    printState.tonerType = parseInt((e.target as HTMLSelectElement).value, 10);
    if (printState.tonerType > 0 && printState.tonerAmount === 0) printState.tonerAmount = 0.6;
    syncPrintControlsUI(); schedulePrintPreview(false); schedulePersistPrintState();
  });
  onId("prTonerIntSlider", "input", (e) => {
    printState.tonerAmount = parseFloat((e.target as HTMLInputElement).value);
    syncPrintControlsUI(); schedulePrintPreview(true); schedulePersistPrintState();
  });
  onId("prTonerIntSlider", "change", () => schedulePrintPreview(false));

  onId("prBorderThickSlider", "input", (e) => {
    printState.borderThickness = parseFloat((e.target as HTMLInputElement).value);
    const v = document.getElementById("prBorderThickVal");
    if (v) v.textContent = `${Math.round(printState.borderThickness * 100)}%`;
    layoutPrintPreview();
    schedulePersistPrintState();
  });

  document.querySelectorAll<HTMLElement>("[data-reset-print]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.resetPrint as keyof typeof activePrintPresetDefaults;
      const defVal = activePrintPresetDefaults[key];
      if (typeof defVal !== "number") return;
      (printState as unknown as Record<string, unknown>)[key] = defVal;
      if (key === "zoom" || key === "rotation") { printState.panX = 0; printState.panY = 0; }
      syncPrintControlsUI(); schedulePrintPreview(false); schedulePersistPrintState();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-reset-defect]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.resetDefect as "lightLeak" | "chemStain" | "agedPaper" | "scratches";
      printState.defects[key].intensity = 0;
      schedulePersistFrameDefects();
      syncPrintControlsUI();
      schedulePrintPreview(false);
    });
  });

  const numSliders: Array<[string, "time" | "grade" | "cyan" | "mag" | "yel" | "burn" | "grainScale" | "paperTexScale"]> = [
    ["prTimeSlider", "time"], ["prGradeSlider", "grade"], ["prCyanSlider", "cyan"],
    ["prMagSlider", "mag"], ["prYelSlider", "yel"], ["prBurnSlider", "burn"],
    ["prGrainSlider", "grainScale"], ["prPaperTexSlider", "paperTexScale"]
  ];
  numSliders.forEach(([id, prop]) => {
    onId(id, "input", (e) => {
      const nextVal = parseFloat((e.target as HTMLInputElement).value);
      if (nextVal !== printState[prop]) {
        if (prop === "time") playDarkroomTick("timer");
        else if (prop === "grade") playDarkroomTick("grade");
      }
      printState.presetId = "custom";
      printState[prop] = nextVal;
      syncPrintControlsUI(false); // Zero thrashing DOM! (BUG-12c)
      schedulePrintPreview(true);
      schedulePersistPrintState();
    });
    onId(id, "change", () => schedulePrintPreview(false));
  });

  const defToggles: Array<[string, "lightLeak" | "chemStain" | "agedPaper" | "scratches"]> = [
    ["prToggleLeaks", "lightLeak"], ["prToggleChem", "chemStain"],
    ["prToggleAgedPaper", "agedPaper"], ["prToggleScratches", "scratches"]
  ];
  defToggles.forEach(([id, key]) => {
    onId(id, "click", () => {
      printState.defects[key].active = !printState.defects[key].active;
      schedulePersistFrameDefects();
      syncPrintControlsUI();
      schedulePrintPreview(false);
    });
  });

  const defSliders: Array<[string, "lightLeak" | "chemStain" | "agedPaper" | "scratches"]> = [
    ["prLeakInt", "lightLeak"], ["prChemInt", "chemStain"],
    ["prAgedInt", "agedPaper"], ["prScratchInt", "scratches"]
  ];
  defSliders.forEach(([id, key]) => {
    onId(id, "input", (e) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      printState.defects[key].intensity = val;
      if (val > 0) printState.defects[key].active = true;
      schedulePersistFrameDefects(); // Debounced single-frame write! (BUG-04)
      syncPrintControlsUI();
      schedulePrintPreview(true);
    });
    onId(id, "change", () => schedulePrintPreview(false));
  });

  onId("rerollDefectsBtn", "click", () => { printState.defects.seed = Math.random(); schedulePersistFrameDefects(); syncPrintControlsUI(); schedulePrintPreview(false); });
  onId("clearFrameDefectsBtn", "click", () => {
    printState.defects.lightLeak = { active: false, intensity: 0 };
    printState.defects.chemStain = { active: false, intensity: 0 };
    printState.defects.agedPaper = { active: false, intensity: 0 };
    printState.defects.scratches = { active: false, intensity: 0 };
    schedulePersistFrameDefects(); syncPrintControlsUI(); schedulePrintPreview(false);
  });

  document.querySelectorAll<HTMLElement>("#borderSelector button").forEach((btn) => {
    btn.addEventListener("click", () => {
      printState.presetId = "custom";
      printState.border = btn.dataset.border === "white" ? "white" : "none";
      schedulePrintPreview(false); syncPrintControlsUI(); schedulePersistPrintState();
    });
  });

  const pStage = document.getElementById("printStage");
  const stageDrag = { active: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0, holdTimer: undefined as ReturnType<typeof setTimeout> | undefined };
  if (pStage) {
    pStage.addEventListener("pointerdown", (e) => {
      if (splitCompareActive) return;
      e.preventDefault();
      stageDrag.active = true; stageDrag.moved = false;
      stageDrag.startX = e.clientX; stageDrag.startY = e.clientY;
      stageDrag.startPanX = printState.panX; stageDrag.startPanY = printState.panY;
      if (stageDrag.holdTimer !== undefined) clearTimeout(stageDrag.holdTimer);
      stageDrag.holdTimer = setTimeout(() => {
        if (stageDrag.active && !stageDrag.moved) { printShowOriginal = true; updatePrintPreviewNow(false); }
      }, 180);
    });
  }
  window.addEventListener("pointermove", (e) => {
    if (!stageDrag.active) return;
    const dx = e.clientX - stageDrag.startX;
    const dy = e.clientY - stageDrag.startY;
    const printCanvas = document.getElementById("printCanvas");
    if (Math.hypot(dx, dy) > 6) {
      stageDrag.moved = true;
      if (stageDrag.holdTimer !== undefined) clearTimeout(stageDrag.holdTimer);
      if (printShowOriginal) { printShowOriginal = false; schedulePrintPreview(false); }
      if (printState.zoom > 1.01 && printCanvas) {
        const dispMin = Math.max(100, Math.min(printCanvas.clientWidth, printCanvas.clientHeight));
        const maxPan = 0.5 * (1 - 1 / printState.zoom) + 0.15;
        // Velocità pan normalizzata per lo zoom -> segue il dito 1:1! (BUG-13b)
        printState.panX = Math.max(-maxPan, Math.min(maxPan, stageDrag.startPanX + dx / (dispMin * printState.zoom)));
        printState.panY = Math.max(-maxPan, Math.min(maxPan, stageDrag.startPanY - dy / (dispMin * printState.zoom)));
        schedulePrintPreview(true);
      }
    }
  });
  const endStagePtr = () => {
    if (!stageDrag.active) return;
    stageDrag.active = false;
    if (stageDrag.holdTimer !== undefined) clearTimeout(stageDrag.holdTimer);
    if (printShowOriginal || stageDrag.moved) {
      printShowOriginal = false;
      schedulePrintPreview(false);
      schedulePersistPrintState();
    }
  };
  window.addEventListener("pointerup", endStagePtr);
  window.addEventListener("pointercancel", endStagePtr);

  onId("closePrintBtn", "click", () => { closePrintModal().catch(() => {}); });

  onId("downloadPrintBtn", "click", async () => {
    const frame = currentRoll?.frames[activePrintIdx];
    if (!activePrintImg || !currentRoll || !frame) return;
    printShowOriginal = false;
    const prevStrip = printState.testStrip;
    printState.testStrip = false;

    const fullRendered = renderFilmPipeline(activePrintImg, currentRoll.film, frame, currentRoll.pushStops, printState, false, null, 0);
    const imgW = fullRendered.width;
    const imgH = fullRendered.height;
    const paper = PAPER_STOCKS.find((p) => p.id === printState.paperId) ?? PAPER_STOCKS[0];
    const agedActive = printState.defects.agedPaper.active && printState.defects.agedPaper.intensity > 0;
    const paperBgColor = agedActive ? "#e8d6b3" : paper.swatch;

    const padRaw = printState.border === "white" ? Math.round(imgW * printState.borderThickness) : 0;
    // Cap sicuro 15.2 MP per evitare JPEG vuoti su iPhone/iPad! (BUG-11)
    const safeDims = capDimsForSafeCanvas(imgW + padRaw * 2, imgH + padRaw * 2, 4096, 15_200_000);
    const outCanvas = document.createElement("canvas");
    outCanvas.width = safeDims.width;
    outCanvas.height = safeDims.height;
    const ctx = outCanvas.getContext("2d")!;
    if (padRaw > 0) {
      const scaledPad = Math.round(padRaw * safeDims.scale);
      ctx.fillStyle = paperBgColor;
      ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      ctx.drawImage(fullRendered, scaledPad, scaledPad, outCanvas.width - scaledPad * 2, outCanvas.height - scaledPad * 2);
    } else {
      ctx.drawImage(fullRendered, 0, 0, outCanvas.width, outCanvas.height);
    }

    const outBlob = await canvasToBlob(outCanvas, "image/jpeg", 0.96);
    outCanvas.width = 0;
    outCanvas.height = 0;
    printState.testStrip = prevStrip;
    updatePrintPreviewNow(false);

    if (outBlob) {
      downloadSingleBlob(outBlob, `print-${slugify(currentRoll.film.name)}-f${frame.number}.jpg`);
      frame.savedLocally = true;
      await saveRollFrame(frame);
      await host.refreshStorageSummary();
      showToast("Stampa salvata in HD!", { tone: "ok" });
    }
  });

  // Lab Emulsioni
  const labPrevWrap = document.getElementById("labPreviewWrap");
  if (labPrevWrap) {
    labPrevWrap.addEventListener("pointerdown", (e) => { e.preventDefault(); labShowOriginal = true; renderLabPreview(); });
  }
  window.addEventListener("pointerup", () => { if (labShowOriginal) { labShowOriginal = false; renderLabPreview(); } });
  window.addEventListener("pointercancel", () => { if (labShowOriginal) { labShowOriginal = false; renderLabPreview(); } });

  onId("labSampleUpload", "change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const img = await loadImageFromSource(file);
      const r = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * r);
      c.height = Math.round(img.naturalHeight * r);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      labSampleImg = c;
      renderLabPreview();
    } catch { /* ignore */ }
  });

  onId("labResetSampleBtn", "click", () => { labSampleImg = buildDefaultLabSampleCanvas(); renderLabPreview(); });
  onId("labFilmSelect", "change", (e) => {
    labEditingId = (e.target as HTMLSelectElement).value;
    syncLabForm();
    renderLabPreview();
  });

  document.querySelectorAll<HTMLElement>("[data-reset-lab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prop = btn.dataset.resetLab as keyof FilmStock;
      const f = getFilms().find((x) => x.id === labEditingId);
      if (!f) return;
      const baseline = getLabPresetBaseline(f) as unknown as Record<string, unknown>;
      if (typeof baseline[prop] === "number") {
        (f as unknown as Record<string, unknown>)[prop] = baseline[prop];
        delete f._baseIsoProfile;
        ensureBaseIsoProfile(f);
        syncLabForm();
        renderLabPreview();
      }
    });
  });

  const labSliders: Array<[string, "toe" | "shoulder" | "contrast" | "temp" | "tint" | "saturation" | "halation" | "bloom" | "grain" | "grainSize"]> = [
    ["edToe", "toe"], ["edShoulder", "shoulder"], ["edContrast", "contrast"],
    ["edTemp", "temp"], ["edTint", "tint"], ["edSat", "saturation"],
    ["edHalation", "halation"], ["edBloom", "bloom"], ["edGrain", "grain"], ["edGrainSize", "grainSize"]
  ];
  labSliders.forEach(([id, prop]) => {
    onId(id, "input", (e) => {
      const f = ensureEditableFilm();
      f[prop] = parseFloat((e.target as HTMLInputElement).value);
      f._baseIsoProfile = {
        iso: f.iso, grain: f.grain, grainSize: f.grainSize,
        contrast: f.contrast, toe: f.toe, saturation: f.saturation, bloom: f.bloom
      };
      syncLabForm();
      renderLabPreview();
    });
  });

  // Fix salto cursore su edName! (BUG-12)
  onId("edName", "input", (e) => {
    const val = (e.target as HTMLInputElement).value;
    const f = ensureEditableFilm();
    f.name = val.slice(0, 64);
    populateLabSelect();
    syncLabForm(true);
  });

  onId("edIso", "input", (e) => {
    const raw = (e.target as HTMLInputElement).value;
    if (isoDebounceTimer !== undefined) clearTimeout(isoDebounceTimer);
    isoDebounceTimer = setTimeout(() => handleIsoChange(raw), 500);
  });
  onId("edIso", "change", (e) => {
    if (isoDebounceTimer !== undefined) clearTimeout(isoDebounceTimer);
    handleIsoChange((e.target as HTMLInputElement).value);
  });

  document.querySelectorAll<HTMLElement>("#labIsoPresets .iso-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isoDebounceTimer !== undefined) clearTimeout(isoDebounceTimer);
      handleIsoChange(btn.dataset.iso || "400");
    });
  });

  onId("edCustomColor", "input", (e) => {
    const f = ensureEditableFilm();
    f.customColor = sanitizeHexColor((e.target as HTMLInputElement).value, "#e0a13c");
    syncLabForm();
  });
  onId("labResetColorBtn", "click", () => {
    const f = ensureEditableFilm();
    delete f.customColor;
    syncLabForm();
  });
  onId("edMode", "change", (e) => {
    const f = ensureEditableFilm();
    const m = (e.target as HTMLSelectElement).value;
    f.mode = m === "bw" ? "bw" : m === "slide" ? "slide" : "color";
    if (f.mode !== "bw" && f.saturation === 0) f.saturation = 1.0;
    syncLabForm();
    renderLabPreview();
  });

  onId("labNewBtn", "click", () => {
    const films = getFilms();
    const base = structuredClone(films.find((x) => x.id === labEditingId) ?? films[0]);
    base.id = `custom-${Date.now()}`;
    base.name = /\bcustom\b/i.test(base.name) ? base.name : `${base.name} Custom`;
    base._isUserClone = true;
    delete base.customColor;
    delete base._baseIsoProfile;
    base._presetDefaults = {
      toe: base.toe, shoulder: base.shoulder, contrast: base.contrast,
      temp: base.temp, tint: base.tint, saturation: base.saturation,
      halation: base.halation, bloom: base.bloom, grain: base.grain, grainSize: base.grainSize
    };
    ensureBaseIsoProfile(base);
    films.push(base);
    labEditingId = base.id;
    populateLabSelect();
    syncLabForm();
    renderLabPreview();
  });

  onId("copyJsonTemplateBtn", "click", async () => {
    const area = document.getElementById("jsonArea") as HTMLTextAreaElement | null;
    if (!area) return;
    try {
      await navigator.clipboard.writeText(area.value);
      showToast("Ricetta JSON copiata negli appunti!", { tone: "ok" });
    } catch {
      area.select();
      showToast("Seleziona e copia il testo JSON.", { tone: "info" });
    }
  });

  onId("importJsonBtn", "click", () => {
    const area = document.getElementById("jsonArea") as HTMLTextAreaElement | null;
    if (!area) return;
    try {
      const parsed = sanitizeFilmStock(JSON.parse(area.value), `imp-${Date.now()}`);
      if (!parsed) throw new Error("Campi non validi");
      parsed.id = `imp-${Date.now()}`;
      parsed._isUserClone = true;
      parsed._presetDefaults = {
        toe: parsed.toe, shoulder: parsed.shoulder, contrast: parsed.contrast,
        temp: parsed.temp, tint: parsed.tint, saturation: parsed.saturation,
        halation: parsed.halation, bloom: parsed.bloom, grain: parsed.grain, grainSize: parsed.grainSize
      };
      ensureBaseIsoProfile(parsed);
      getFilms().push(parsed);
      labEditingId = parsed.id;
      populateLabSelect();
      syncLabForm();
      renderLabPreview();
      showToast(`"${parsed.name}" importata nel catalogo!`, { tone: "ok" });
    } catch {
      showToast("JSON pellicola non valido.", { tone: "error" });
    }
  });

  onId("deleteFilmBtn", "click", async () => {
    const films = getFilms();
    if (films.length <= 1) {
      showToast("Deve restare almeno una pellicola.", { tone: "warn" });
      return;
    }
    const target = films.find((x) => x.id === labEditingId);
    const ok = await showConfirm("Elimina pellicola", `Eliminare definitivamente "${target?.name ?? "questa pellicola"}"?`, {
      confirmText: "Elimina",
      danger: true
    });
    if (!ok) return;
    const next = films.filter((x) => x.id !== labEditingId);
    setFilms(next);
    labEditingId = next[0].id;
    if (target && selectedLoadFilmId === target.id) selectedLoadFilmId = next[0].id;
    populateLabSelect();
    syncLabForm();
    renderLabPreview();
  });

  onId("cancelLabModalBtn", "click", closeLabModalCancel);

  onId("closeLabModalBtn", "click", () => {
    // Applica eventuale ISO appena digitato prima di salvare! (BUG-13)
    if (isoDebounceTimer !== undefined) {
      clearTimeout(isoDebounceTimer);
      isoDebounceTimer = undefined;
      const isoInp = document.getElementById("edIso") as HTMLInputElement | null;
      if (isoInp) handleIsoChange(isoInp.value);
    }
    const edName = document.getElementById("edName") as HTMLInputElement | null;
    const active = getFilms().find((x) => x.id === labEditingId);
    if (active && edName && !edName.value.trim()) active.name = "Custom Film";
    saveFilms();
    document.getElementById("labModal")?.classList.remove("open");
    renderLoadView();
    showToast("Catalogo pellicole salvato!", { tone: "ok", durationMs: 2000 });
  });
}
