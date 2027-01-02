/* =========================================================
   MAIN.TS — ANALOG LAB v5.0
   Entry point Vite + TypeScript:
   - Collega Home, Impostazioni, Diagnostica WebGL2 HDR, Polaroid,
     Usa & Getta e Pellicole 35mm senza variabili globali sporche
   - Gestione tasto Indietro Android pulita (zero stato history stantio)
   - Prompt discreto aggiornamento PWA offline-first
   ========================================================= */

// UI font locale (100% offline)
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-800.css";

// 10 font Polaroid locali (100% offline)
import "@fontsource/caveat/latin-600.css";
import "@fontsource/permanent-marker/latin-400.css";
import "@fontsource/shadows-into-light/latin-400.css";
import "@fontsource/indie-flower/latin-400.css";
import "@fontsource/patrick-hand/latin-400.css";
import "@fontsource/kalam/latin-400.css";
import "@fontsource/kalam/latin-700.css";
import "@fontsource/homemade-apple/latin-400.css";
import "@fontsource/reenie-beanie/latin-400.css";
import "@fontsource/gloria-hallelujah/latin-400.css";
import "@fontsource/nothing-you-could-do/latin-400.css";

// 7 font datari storici Usa & Getta locali (inclusi Righteous e Share Tech Mono)
import "@fontsource/special-elite/latin-400.css";
import "@fontsource/playfair-display/latin-700-italic.css";
import "@fontsource/montserrat/latin-800.css";
import "@fontsource/righteous/latin-400.css";
import "@fontsource/orbitron/latin-700.css";
import "@fontsource/vt323/latin-400.css";
import "@fontsource/share-tech-mono/latin-400.css";

import "./styles/main.css";
import { registerSW } from "virtual:pwa-register";
import type { ViewId } from "./types";
import { getAudioCtx, syncMuteButtons, toggleAudioMute } from "./audio";
import { VINTAGE_DECADES, createDefaultFrameDefects, getFilms, resolveFilmBrandTheme } from "./catalog";
import {
  analyzeAndPickBestCamera,
  applyHyperfocal1mConstraint,
  getActiveCamCaps,
  getBestCameraCache,
  getCameraSessionSeq,
  getLastSelectedLensInfo,
  openBestCameraStream,
  stopCamera,
  syncThirdsUI
} from "./camera";
import { MAX_TEX, getEngineBackendLabel, renderFilmPipeline } from "./webgl/engine";
import {
  buildBackupJsonBlob,
  computeStorageSummary,
  deletePolaroidShot,
  deleteRollFrame,
  deleteRollFull,
  deleteVintageFrame,
  deleteVintageRollFull,
  getAllPolaroidShots,
  getAllRollsHydrated,
  getAllVintageRollsHydrated,
  importBackupFromFile,
  initStorageDB,
  saveRollMeta,
  saveVintageRollMeta
} from "./storage";
import {
  closePolaroidDetailModal,
  closePolaroidShareModal,
  enterPolaroidMode,
  exitPolaroidMultiMode,
  getPolaroidGalleryOrigin,
  initPolaroidModule,
  isPolaroidCapturing,
  isPolaroidMultiMode,
  openPolaroidGallery,
  refreshPolaroidGalleryBadge,
  stopGalleryDevTicker,
  waitPolaroidSaveQueue
} from "./polaroid";
import {
  clearCurrentVintageRoll,
  clearCurrentVintageRollIfMatches,
  closeVintageDetailModal,
  enterDisposableSection,
  exitVintageMultiMode,
  initDisposableModule,
  isVintageCapturing,
  isVintageDeveloping,
  isVintageMultiMode,
  refreshVintageArchiveList,
  waitVintageSaveQueue
} from "./disposable";
import {
  clearCurrentRoll,
  clearCurrentRollIfMatches,
  closeLabModalCancel,
  closeNegativeModal,
  closePrintModal,
  enterRollsSection,
  initFilm35mmModule,
  is35mmRewinding,
  openLabModal,
  refreshArchiveList,
  renderLoadView,
  stop35mmMeter,
  wait35mmSaveQueue
} from "./film35mm";
import {
  closeProSimulator,
  initProSimulator,
  isProSimCapturing,
  openProSimulator
} from "./pro-simulator";
import { hideBusy, makeAccessibleButton, showBusy, showConfirm, showToast, updateBusy } from "./ui";
import { downloadSingleBlob, onId, withTimeout } from "./utils";

let isHandlingPopstate = false;

function isAtAppRoot(): boolean {
  const modalIds = [
    "printModal",
    "negativeModal",
    "polaroidShareModal",
    "polaroidDetailModal",
    "polaroidPackModal",
    "settingsModal",
    "vintageDetailModal",
    "labModal",
    "diagModal",
    "proPreviewModal"
  ];
  if (modalIds.some((id) => document.getElementById(id)?.classList.contains("open"))) return false;
  if (document.getElementById("polaroidDevTray")?.classList.contains("open")) return false;
  return !!document.getElementById("view-home")?.classList.contains("active");
}

function ensureBackGuard(): void {
  if (isHandlingPopstate || isAtAppRoot()) return;
  try {
    if (!window.history.state || !window.history.state.analogGuard) {
      window.history.pushState({ analogGuard: true }, "");
    }
  } catch { /* ignore */ }
}

function cleanupStaleBackGuardOnHome(): void {
  if (isHandlingPopstate || !isAtAppRoot()) return;
  try {
    if (window.history.state && window.history.state.analogGuard) {
      window.history.replaceState(null, "");
    }
  } catch { /* ignore */ }
}

function triggerViewFx(el: HTMLElement | null, className: string): void {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

function switchView(viewId: ViewId): void {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(viewId);
  target?.classList.add("active");
  const isBasicVintage = viewId === "view-vintage-camera" && target?.getAttribute("data-sim-mode") === "basic";
  document.body.classList.toggle("vintage-basic-active", isBasicVintage);
  if (viewId === "view-darkroom") {
    triggerViewFx(target, "safelight-enter");
  } else if (viewId === "view-contact") {
    triggerViewFx(target, "lamp-warmup");
  }
  if (
    viewId !== "view-camera" &&
    viewId !== "view-vintage-camera" &&
    viewId !== "view-polaroid" &&
    viewId !== "view-pro-simulator"
  ) {
    stopCamera().catch(() => {});
    stop35mmMeter();
  }
  if (viewId === "view-home") cleanupStaleBackGuardOnHome();
  else ensureBackGuard();
}

async function refreshStorageSummary(): Promise<void> {
  const sum = await computeStorageSummary();
  const mb = (sum.bytes / (1024 * 1024)).toFixed(1);
  const badge = document.getElementById("storageUsageBadge");
  const breakdown = document.getElementById("storageBreakdown");
  const quickVal = document.getElementById("homeStorageQuickVal");
  if (badge) badge.textContent = `${mb} MB`;
  if (quickVal) quickVal.textContent = `${mb} MB • Gestisci`;
  if (breakdown) {
    breakdown.textContent = `${sum.rollCount} rullini 35mm • ${sum.polaroidCount} Polaroid • ${sum.vintageRollCount} Usa & Getta • ${sum.totalFrames} scatti (★ ${sum.starredCount}, ✓ ${sum.savedCount})`;
  }
}

async function refreshHomeStatus(): Promise<void> {
  const [rolls, vRolls, pShots] = await Promise.all([
    getAllRollsHydrated(),
    getAllVintageRollsHydrated(),
    getAllPolaroidShots()
  ]);

  const activeRoll = rolls.find((r) => r.status === "shooting");
  const rewoundRoll = rolls.find((r) => r.status === "rewound");
  const devRolls = rolls.filter((r) => r.status === "developed");
  const rCard = document.getElementById("pathRollsBtn");
  const rBadge = document.getElementById("homeRollsStatusBadge");
  const rCta = document.getElementById("homeRollsCta");
  const rArchBtn = document.getElementById("homeRollsArchiveBtn");

  const current35Roll = activeRoll || rewoundRoll;
  if (rCard && rBadge && rCta) {
    rCard.classList.toggle("has-active-roll", !!current35Roll);
    const canBody = document.getElementById("homeSlrCanisterBody");
    const canText = document.getElementById("homeSlrCanisterText");
    const slrDot = document.getElementById("homeSlrAccentDot");
    const slrKnob = document.getElementById("homeSlrAccentKnob");

    if (current35Roll) {
      const theme = resolveFilmBrandTheme(current35Roll.film);
      rCard.style.setProperty("--slr-accent", theme.color);
      rCard.style.setProperty("--slr-accent-text", theme.text);
      rCard.style.setProperty("--slr-accent-ring", theme.color);
      if (canBody) canBody.setAttribute("fill", theme.color);
      if (canText) canText.setAttribute("fill", theme.text);
      if (slrDot) slrDot.setAttribute("fill", theme.color);
      if (slrKnob) slrKnob.setAttribute("fill", theme.color);
      rBadge.classList.add("live");
      if (activeRoll) {
        rBadge.textContent = `● ${String(activeRoll.frames.length).padStart(2, "0")}/${activeRoll.capacity}`;
        rCta.textContent = `Riprendi ${activeRoll.film.name} →`;
      } else {
        rBadge.textContent = "● Camera Oscura";
        rCta.textContent = "Sviluppa Rullino →";
      }
    } else {
      rCard.style.removeProperty("--slr-accent");
      rCard.style.removeProperty("--slr-accent-text");
      rCard.style.removeProperty("--slr-accent-ring");
      if (canBody) canBody.setAttribute("fill", "#1e3b9b");
      if (canText) canText.setAttribute("fill", "#f3ece0");
      if (slrDot) slrDot.setAttribute("fill", "#d81f79");
      if (slrKnob) slrKnob.setAttribute("fill", "#d81f79");
      rBadge.classList.remove("live");
      rBadge.textContent = "Pronto";
      rCta.textContent = "Apri 35mm →";
    }
  }
  if (rArchBtn) rArchBtn.textContent = `Archivio (${devRolls.length})`;

  const pBadge = document.getElementById("homePolaroidStatusBadge");
  const pGalBtn = document.getElementById("homePolaroidGalleryBtn");
  if (pBadge) pBadge.textContent = `${pShots.length} ${pShots.length === 1 ? "scatto" : "scatti"}`;
  if (pGalBtn) pGalBtn.textContent = `Galleria (${pShots.length})`;

  const activeV = vRolls.find((r) => r.status === "shooting");
  const devVRolls = vRolls.filter((r) => r.status === "developed");
  const dCard = document.getElementById("pathDisposableBtn");
  const dBadge = document.getElementById("homeDisposableStatusBadge");
  const dCta = document.getElementById("homeDisposableCta");
  const dArchBtn = document.getElementById("homeDisposableArchiveBtn");

  if (dCard && dBadge && dCta) {
    dCard.classList.toggle("has-active-roll", !!activeV);
    const dispLensRing = document.getElementById("homeDispLensRing");
    const dispIsoTag = document.getElementById("homeDispIsoTag");
    const dispShutter = document.getElementById("homeDispShutterBtn");
    const dispYearText = document.getElementById("homeDispIsoText");

    if (activeV) {
      const dec = VINTAGE_DECADES.find((d) => d.id === activeV.decadeId) ?? VINTAGE_DECADES[VINTAGE_DECADES.length - 1];
      dCard.style.setProperty("--disp-accent", dec.color);
      dCard.style.setProperty("--disp-accent-text", dec.textColor);
      dCard.style.setProperty("--disp-accent-ring", dec.color);
      if (dispLensRing) dispLensRing.setAttribute("stroke", dec.color);
      if (dispIsoTag) dispIsoTag.setAttribute("fill", dec.color);
      if (dispShutter) dispShutter.setAttribute("fill", dec.color);
      if (dispYearText) {
        dispYearText.setAttribute("fill", dec.textColor);
        dispYearText.textContent = dec.yearStamp;
      }
      dBadge.classList.add("live");
      dBadge.textContent = `● ${String(activeV.frames.length).padStart(2, "0")}/${activeV.capacity}`;
      dCta.textContent = `Riprendi ${dec.name} →`;
    } else {
      dCard.style.removeProperty("--disp-accent");
      dCard.style.removeProperty("--disp-accent-text");
      dCard.style.removeProperty("--disp-accent-ring");
      if (dispLensRing) dispLensRing.setAttribute("stroke", "#ec4ba0");
      if (dispIsoTag) dispIsoTag.setAttribute("fill", "#d81f79");
      if (dispShutter) dispShutter.setAttribute("fill", "#d81f79");
      if (dispYearText) {
        dispYearText.setAttribute("fill", "#ffffff");
        dispYearText.textContent = "800";
      }
      dBadge.classList.remove("live");
      dBadge.textContent = "Pronto";
      dCta.textContent = "Carica Usa & Getta →";
    }
  }
  if (dArchBtn) dArchBtn.textContent = `Archivio (${devVRolls.length})`;
}

async function refreshDiagSummary(): Promise<void> {
  const httpsEl = document.getElementById("diagHttps");
  const webglEl = document.getElementById("diagWebgl");
  const camsEl = document.getElementById("diagCams");
  const lensEl = document.getElementById("diagBestLens");
  const memEl = document.getElementById("diagMem");

  if (httpsEl) httpsEl.textContent = window.isSecureContext ? "SÌ (Attivo)" : "NO (Locale)";
  if (webglEl) webglEl.textContent = `${getEngineBackendLabel()} • ${MAX_TEX}px`;

  try {
    if (navigator.mediaDevices?.enumerateDevices) {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const cams = devs.filter((d) => d.kind === "videoinput");
      if (camsEl) camsEl.textContent = `${cams.length} sensori`;
      await analyzeAndPickBestCamera("environment", true);
      if (lensEl) {
        const best = getBestCameraCache("environment");
        lensEl.textContent = best
          ? `${best.label}${best.maxW && best.maxH ? ` • ${best.maxW}×${best.maxH}` : ""}${best.hasTorch ? " • Torcia OK" : ""}`
          : getLastSelectedLensInfo();
      }
    } else if (camsEl) camsEl.textContent = "Non supportato";
  } catch {
    if (camsEl) camsEl.textContent = "N/D";
  }

  try {
    const sum = await computeStorageSummary();
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usedMB = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
      if (memEl) memEl.textContent = `${usedMB} MB (incl. cache) • ${sum.totalFrames} scatti`;
    } else if (memEl) {
      memEl.textContent = `${(sum.bytes / (1024 * 1024)).toFixed(1)} MB • ${sum.totalFrames} scatti`;
    }
  } catch {
    if (memEl) memEl.textContent = "N/D";
  }
}

async function navigateBackOneStep(): Promise<void> {
  const isOpen = (id: string) => !!document.getElementById(id)?.classList.contains("open");
  const isAct = (id: string) => !!document.getElementById(id)?.classList.contains("active");

  if (isOpen("printModal")) { await closePrintModal(); return; }
  if (isOpen("negativeModal")) { closeNegativeModal(); return; }
  if (isOpen("polaroidShareModal")) { closePolaroidShareModal(); return; }
  if (isOpen("polaroidDetailModal")) { await closePolaroidDetailModal(); return; }
  if (isOpen("polaroidPackModal")) { document.getElementById("polaroidPackModal")?.classList.remove("open"); return; }
  if (isOpen("vintageDetailModal")) { await closeVintageDetailModal(); return; }
  if (isOpen("labModal")) { closeLabModalCancel(); return; }
  if (isOpen("diagModal")) { document.getElementById("diagModal")?.classList.remove("open"); return; }
  if (isOpen("settingsModal")) { document.getElementById("settingsModal")?.classList.remove("open"); return; }
  if (isOpen("proPreviewModal")) { document.getElementById("proPreviewModal")?.classList.remove("open"); return; }

  if (isAct("view-pro-simulator")) {
    if (isProSimCapturing()) return;
    await closeProSimulator();
    return;
  }

  if (isAct("view-camera")) {
    if (is35mmRewinding()) return;
    await stopCamera();
    stop35mmMeter();
    await wait35mmSaveQueue();
    refreshHomeStatus().catch(() => {});
    refreshStorageSummary().catch(() => {});
    switchView("view-home");
    return;
  }
  if (isAct("view-darkroom")) { refreshHomeStatus().catch(() => {}); switchView("view-home"); return; }
  if (isAct("view-contact")) {
    clearCurrentRoll();
    await refreshArchiveList();
    renderLoadView();
    switchView("view-load");
    return;
  }
  if (isAct("view-load")) { refreshHomeStatus().catch(() => {}); switchView("view-home"); return; }
  if (isAct("view-polaroid-gallery")) {
    if (isPolaroidMultiMode()) { exitPolaroidMultiMode(); return; }
    stopGalleryDevTicker();
    if (getPolaroidGalleryOrigin() === "view-polaroid") enterPolaroidMode();
    else { refreshHomeStatus().catch(() => {}); refreshStorageSummary().catch(() => {}); switchView("view-home"); }
    return;
  }
  if (isAct("view-polaroid")) {
    const tray = document.getElementById("polaroidDevTray");
    if (tray?.classList.contains("open")) {
      document.getElementById("polaroidCloseTrayBtn")?.click();
      return;
    }
    if (isPolaroidCapturing()) return;
    await stopCamera();
    await waitPolaroidSaveQueue();
    refreshHomeStatus().catch(() => {});
    refreshStorageSummary().catch(() => {});
    switchView("view-home");
    return;
  }
  if (isAct("view-vintage-camera")) {
    if (isVintageDeveloping() || isVintageCapturing()) return;
    await stopCamera();
    await waitVintageSaveQueue();
    refreshVintageArchiveList().catch(() => {});
    refreshStorageSummary().catch(() => {});
    refreshHomeStatus().catch(() => {});
    switchView("view-home");
    return;
  }
  if (isAct("view-vintage-lab")) {
    if (isVintageMultiMode()) { exitVintageMultiMode(); return; }
    clearCurrentVintageRoll();
    await refreshVintageArchiveList();
    await refreshStorageSummary();
    refreshHomeStatus().catch(() => {});
    switchView("view-disposable-load");
    return;
  }
  if (isAct("view-disposable-load")) { refreshHomeStatus().catch(() => {}); switchView("view-home"); }
}

window.addEventListener("popstate", async () => {
  if (isAtAppRoot()) return;
  isHandlingPopstate = true;
  try {
    await navigateBackOneStep();
  } finally {
    isHandlingPopstate = false;
    if (!isAtAppRoot()) ensureBackGuard();
  }
});

function initCoreUI(): void {
  syncMuteButtons();
  document.querySelectorAll<HTMLElement>("[data-mute-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nowMuted = toggleAudioMute();
      showToast(nowMuted ? "Suoni silenziati" : "Suoni fotocamera attivi", { tone: "info", durationMs: 1600 });
    });
  });

  const pCard = document.getElementById("pathPolaroidBtn");
  const dCard = document.getElementById("pathDisposableBtn");
  const rCard = document.getElementById("pathRollsBtn");
  if (pCard) makeAccessibleButton(pCard, () => { getAudioCtx(); enterPolaroidMode(); });
  if (dCard) makeAccessibleButton(dCard, () => { getAudioCtx(); enterDisposableSection().catch(() => {}); });
  if (rCard) makeAccessibleButton(rCard, () => { getAudioCtx(); enterRollsSection().catch(() => {}); });
  onId("homeProSimBtn", "click", () => { getAudioCtx(); openProSimulator("live").catch(() => {}); });

  onId("homePolaroidGalleryBtn", "click", (e) => { e.stopPropagation(); openPolaroidGallery("view-home").catch(() => {}); });
  onId("homeDisposableArchiveBtn", "click", async (e) => {
    e.stopPropagation();
    await refreshVintageArchiveList();
    switchView("view-disposable-load");
  });
  onId("homeRollsArchiveBtn", "click", async (e) => {
    e.stopPropagation();
    await refreshArchiveList();
    renderLoadView();
    switchView("view-load");
  });

  const openSettings = async () => {
    await refreshStorageSummary();
    document.getElementById("settingsModal")?.classList.add("open");
    ensureBackGuard();
  };
  onId("openSettingsBtn", "click", openSettings);
  onId("homeStorageQuickBtn", "click", openSettings);
  onId("closeSettingsModalBtn", "click", () => document.getElementById("settingsModal")?.classList.remove("open"));
  onId("openLabFromLoadBtn", "click", () => {
    document.getElementById("settingsModal")?.classList.remove("open");
    openLabModal();
  });

  onId("openDiagBtn", "click", async () => {
    await refreshDiagSummary();
    document.getElementById("diagModal")?.classList.add("open");
    ensureBackGuard();
  });
  onId("closeDiagBtn", "click", () => document.getElementById("diagModal")?.classList.remove("open"));

  // Test sensore + Benchmark GPU con blocco doppio click (BUG-08b)
  onId("runDiagTestBtn", "click", async function () {
    const btn = this as HTMLButtonElement;
    if (btn.disabled) return;
    btn.disabled = true;
    const log = document.getElementById("diagLog");
    if (log) log.textContent = "1/2 Ricerca lente principale e apertura sensore...";
    try {
      await stopCamera();
      const session = getCameraSessionSeq();
      const stream = await openBestCameraStream("environment", session);
      if (!stream) throw new Error("Timeout apertura fotocamera");
      const tempVid = document.createElement("video");
      tempVid.playsInline = true;
      tempVid.muted = true;
      tempVid.srcObject = stream;
      await withTimeout(tempVid.play().catch(() => undefined), 1200, undefined);
      await new Promise((r) => setTimeout(r, 220));
      const sw = tempVid.videoWidth;
      const sh = tempVid.videoHeight;
      const resEl = document.getElementById("diagSensorRes");
      if (resEl) resEl.textContent = `${sw}×${sh} (${((sw * sh) / 1_000_000).toFixed(1)} MP)`;

      const track = stream.getVideoTracks()[0] ?? null;
      const focusRes = await applyHyperfocal1mConstraint(track);
      const caps = getActiveCamCaps();
      const flashTxt = caps.hasFlash ? "Flash reale" : caps.hasTorch ? "Torcia LED OK" : "Senza flash post.";
      const lensEl = document.getElementById("diagBestLens");
      if (lensEl && track) lensEl.textContent = `${track.label || "Sensore"} • ${sw}×${sh} • ${flashTxt}`;

      tempVid.srcObject = null;
      await stopCamera();
      if (log) log.textContent = `Sensore OK: ${sw}×${sh}px | ${flashTxt} | ${focusRes.applied ? "Fuoco 1m–∞ OK" : "AF OS"}. 2/2 Benchmark GPU...`;
    } catch (err) {
      const resEl = document.getElementById("diagSensorRes");
      if (resEl) resEl.textContent = "Bloccato (Serve HTTPS)";
      if (log) log.textContent = `Camera non accessibile (${err instanceof Error ? err.message : "Errore"}). 2/2 Benchmark GPU...`;
    }

    const testCanvas = document.createElement("canvas");
    testCanvas.width = 2400;
    testCanvas.height = 3200;
    const tCtx = testCanvas.getContext("2d")!;
    tCtx.fillStyle = "#7ea3b8";
    tCtx.fillRect(0, 0, 2400, 3200);
    const t0 = performance.now();
    renderFilmPipeline(testCanvas, getFilms()[0], { exposureEV: 0, aperture: 2.8, defects: createDefaultFrameDefects(0.5) }, 0, null, false, 3200, 0);
    const dt = (performance.now() - t0).toFixed(1);
    testCanvas.width = 0;
    testCanvas.height = 0;

    const gpuEl = document.getElementById("diagGpuTime");
    if (gpuEl) gpuEl.textContent = `${dt} ms (${getEngineBackendLabel()})`;
    await refreshDiagSummary();
    if (log) log.textContent += ` Completato in ${dt} ms!`;
    btn.disabled = false;
  });

  // Pulizia sicura che aggiorna anche eventuali riferimenti correnti (BUG-08)
  onId("cleanDiscardsBtn", "click", async () => {
    const ok = await showConfirm("Pulizia scarti", "Tenere solo le foto scelte (★) e già salvate (✓)? I rullini ancora in scatto non verranno toccati.", { confirmText: "Pulisci", danger: true });
    if (!ok) return;
    const delRolls = new Set<string>();
    const delVRolls = new Set<string>();

    for (const r of await getAllRollsHydrated()) {
      if (r.status !== "developed") continue;
      const keep = r.frames.filter((f) => f.starred || f.savedLocally);
      const drop = r.frames.filter((f) => !f.starred && !f.savedLocally);
      if (keep.length === 0) { await deleteRollFull(r.id); delRolls.add(r.id); }
      else if (drop.length > 0) {
        for (const f of drop) await deleteRollFrame(f.id);
        await saveRollMeta({ ...r, frameIds: keep.map((f) => f.id) });
      }
    }
    for (const vr of await getAllVintageRollsHydrated()) {
      if (vr.status !== "developed") continue;
      const keep = vr.frames.filter((f) => f.starred || f.savedLocally);
      const drop = vr.frames.filter((f) => !f.starred && !f.savedLocally);
      if (keep.length === 0) { await deleteVintageRollFull(vr.id); delVRolls.add(vr.id); }
      else if (drop.length > 0) {
        for (const f of drop) await deleteVintageFrame(f.id);
        await saveVintageRollMeta({ ...vr, frameIds: keep.map((f) => f.id) });
      }
    }
    for (const ps of await getAllPolaroidShots()) {
      if (!ps.starred && !ps.savedLocally) await deletePolaroidShot(ps.id);
    }
    clearCurrentRollIfMatches(delRolls);
    clearCurrentVintageRollIfMatches(delVRolls);
    await Promise.all([refreshArchiveList(), refreshVintageArchiveList(), refreshPolaroidGalleryBadge(), refreshHomeStatus(), refreshStorageSummary()]);
    showToast("Pulizia scarti completata!", { tone: "ok" });
  });

  onId("cleanSavedBtn", "click", async () => {
    const ok = await showConfirm("Libera spazio", "Rimuovere dal browser le copie delle foto già salvate (✓)? I file .jpg già scaricati restano al sicuro.", { confirmText: "Libera", danger: true });
    if (!ok) return;
    const delRolls = new Set<string>();
    const delVRolls = new Set<string>();

    for (const r of await getAllRollsHydrated()) {
      if (r.status !== "developed") continue;
      const keep = r.frames.filter((f) => !f.savedLocally);
      const drop = r.frames.filter((f) => f.savedLocally);
      if (keep.length === 0) { await deleteRollFull(r.id); delRolls.add(r.id); }
      else if (drop.length > 0) {
        for (const f of drop) await deleteRollFrame(f.id);
        await saveRollMeta({ ...r, frameIds: keep.map((f) => f.id) });
      }
    }
    for (const vr of await getAllVintageRollsHydrated()) {
      if (vr.status !== "developed") continue;
      const keep = vr.frames.filter((f) => !f.savedLocally);
      const drop = vr.frames.filter((f) => f.savedLocally);
      if (keep.length === 0) { await deleteVintageRollFull(vr.id); delVRolls.add(vr.id); }
      else if (drop.length > 0) {
        for (const f of drop) await deleteVintageFrame(f.id);
        await saveVintageRollMeta({ ...vr, frameIds: keep.map((f) => f.id) });
      }
    }
    for (const ps of await getAllPolaroidShots()) {
      if (ps.savedLocally) await deletePolaroidShot(ps.id);
    }
    clearCurrentRollIfMatches(delRolls);
    clearCurrentVintageRollIfMatches(delVRolls);
    await Promise.all([refreshArchiveList(), refreshVintageArchiveList(), refreshPolaroidGalleryBadge(), refreshHomeStatus(), refreshStorageSummary()]);
    showToast("Spazio liberato!", { tone: "ok" });
  });

  onId("clearAllStorageBtn", "click", async () => {
    const ok = await showConfirm("Svuota memoria", "Eliminare TUTTI i rullini e le Polaroid dal browser? I preset pellicole e i .jpg già esportati resteranno intatti.", { confirmText: "Svuota tutto", danger: true });
    if (!ok) return;
    for (const r of await getAllRollsHydrated()) await deleteRollFull(r.id);
    for (const vr of await getAllVintageRollsHydrated()) await deleteVintageRollFull(vr.id);
    for (const ps of await getAllPolaroidShots()) await deletePolaroidShot(ps.id);
    clearCurrentRoll();
    clearCurrentVintageRoll();
    await Promise.all([refreshArchiveList(), refreshVintageArchiveList(), refreshPolaroidGalleryBadge(), refreshHomeStatus(), refreshStorageSummary()]);
    showToast("Memoria temporanea svuotata.", { tone: "ok" });
  });

  onId("exportBackupBtn", "click", async () => {
    showBusy("Esportazione Backup", "Raccolta rullini e pellicole...", 10);
    try {
      const blob = await buildBackupJsonBlob((label, pct) => updateBusy(label, pct));
      downloadSingleBlob(blob, `analog-photolab-backup-${new Date().toISOString().slice(0, 10)}.json`);
      showToast("Backup esportato!", { tone: "ok" });
    } catch {
      showToast("Errore durante l'esportazione del backup.", { tone: "error" });
    } finally {
      hideBusy();
    }
  });

  onId("importBackupInput", "change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    showBusy("Ripristino Backup", "Lettura e validazione sicura...", 35);
    try {
      const count = await importBackupFromFile(file);
      renderLoadView();
      await Promise.all([refreshArchiveList(), refreshVintageArchiveList(), refreshPolaroidGalleryBadge(), refreshHomeStatus(), refreshStorageSummary()]);
      showToast(`Ripristino completato: ${count} elementi importati!`, { tone: "ok", durationMs: 4000 });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "File backup JSON non valido.", { tone: "error", durationMs: 4500 });
    } finally {
      hideBusy();
    }
  });
}

async function bootAnalogLab(): Promise<void> {
  syncThirdsUI();
  initCoreUI();

  const host = {
    switchView,
    ensureBackGuard,
    refreshHomeStatus: () => { refreshHomeStatus().catch(() => {}); },
    refreshStorageSummary
  };

  initFilm35mmModule(host);
  initPolaroidModule(host);
  initDisposableModule(host);
  initProSimulator(host);

  await initStorageDB();
  await Promise.all([
    refreshStorageSummary(),
    refreshHomeStatus(),
    refreshArchiveList(),
    refreshVintageArchiveList(),
    refreshPolaroidGalleryBadge()
  ]);

  // Avviso aggiornamento PWA non intrusivo (mai reload improvvisi mentre scatti!)
  const updateSW = registerSW({
    onNeedRefresh() {
      showToast("Nuova versione di GRANA disponibile!", {
        tone: "info",
        durationMs: 0,
        actionLabel: "Aggiorna",
        onAction: () => { updateSW(true).catch(() => {}); }
      });
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { bootAnalogLab().catch(() => {}); });
} else {
  bootAnalogLab().catch(() => {});
}
