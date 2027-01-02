/* =========================================================
   CAMERA.TS — ANALOG LAB v5.0
   - Coda hardware serializzata (zero race condition)
   - Selfie: preview specchiata (.is-front-cam), foto salvata DRITTA
   - Singolo trigger suono/tendina garantito su fallback flash
   - Invalidazione cache deviceId se obsoleto
   - WakeLock per tenere lo schermo acceso durante scatto/sviluppo
   ========================================================= */

import type {
  ActiveCamCaps,
  ActiveFlashCapability,
  BestCameraInfo,
  FacingMode
} from "./types";
import { loadImageFromSource, withTimeout } from "./utils";

let mediaStream: MediaStream | null = null;
let facingMode: FacingMode = "environment";
let cameraSessionSeq = 0;
let lastCameraStopAt = 0;
let isCameraRestarting = false;
let cameraRestartPromise: Promise<void> = Promise.resolve();

let hwTaskQueue: Promise<unknown> = Promise.resolve();
let activeTorchTrack: MediaStreamTrack | null = null;
let activeCamCaps: ActiveCamCaps = { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
const cameraCapsById = new Map<string, ActiveCamCaps>();
const bestCameraDeviceCache: Record<FacingMode, BestCameraInfo | null> = {
  environment: null,
  user: null
};
let bestCameraScanDone = false;
let lastSelectedLensInfo = "Automatica (predefinita)";

let thirdsVisible = localStorage.getItem("analog_lab_thirds_v7") === "1";
let wakeLockSentinel: WakeLockSentinel | null = null;

export function getMediaStream(): MediaStream | null {
  return mediaStream;
}

export function getFacingMode(): FacingMode {
  return facingMode;
}

export function setFacingMode(next: FacingMode): void {
  facingMode = next;
  syncFrontCamMirrorClasses();
}

export function toggleFacingMode(): FacingMode {
  facingMode = facingMode === "environment" ? "user" : "environment";
  syncFrontCamMirrorClasses();
  return facingMode;
}

export function getCameraSessionSeq(): number {
  return cameraSessionSeq;
}

export function isRestartingCamera(): boolean {
  return isCameraRestarting;
}

export function getCameraRestartPromise(): Promise<void> {
  return cameraRestartPromise;
}

export function getActiveCamCaps(): ActiveCamCaps {
  return activeCamCaps;
}

export function getBestCameraCache(mode: FacingMode): BestCameraInfo | null {
  return bestCameraDeviceCache[mode];
}

export function getLastSelectedLensInfo(): string {
  return lastSelectedLensInfo;
}

export function isThirdsVisible(): boolean {
  return thirdsVisible;
}

export function toggleThirdsVisible(): boolean {
  thirdsVisible = !thirdsVisible;
  localStorage.setItem("analog_lab_thirds_v7", thirdsVisible ? "1" : "0");
  syncThirdsUI();
  return thirdsVisible;
}

export function syncThirdsUI(): void {
  const pairs: Array<[string, string]> = [
    ["vfThirdsGrid", "vfThirdsToggleBtn"],
    ["polaroidThirdsGrid", "polaroidThirdsToggleBtn"],
    ["vintageThirdsGrid", "vintageThirdsToggleBtn"]
  ];
  pairs.forEach(([gridId, btnId]) => {
    const g = document.getElementById(gridId);
    const b = document.getElementById(btnId);
    if (g) g.classList.toggle("visible", thirdsVisible);
    if (b) b.classList.toggle("active", thirdsVisible);
  });
}

export function syncFrontCamMirrorClasses(): void {
  const isFront = facingMode === "user";
  ["camVideo", "vintageVideo", "polaroidVideo"].forEach((id) => {
    const v = document.getElementById(id);
    if (v) v.classList.toggle("is-front-cam", isFront);
  });
}

export async function requestWakeLock(): Promise<void> {
  try {
    if ("wakeLock" in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => {
        wakeLockSentinel = null;
      });
    }
  } catch {
    /* ignore */
  }
}

export function releaseWakeLock(): void {
  if (wakeLockSentinel) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
}

function enqueueCameraTask<T>(fn: () => Promise<T>): Promise<T> {
  const run = hwTaskQueue.then(fn, fn);
  hwTaskQueue = run.catch(() => {});
  return run;
}

function clearAllVideoSrcObjects(): void {
  ["camVideo", "vintageVideo", "polaroidVideo", "proSimVideo"].forEach((id) => {
    const v = document.getElementById(id) as HTMLVideoElement | null;
    if (v && v.srcObject) {
      try { v.pause(); } catch { /* ignore */ }
      v.srcObject = null;
    }
  });
}

async function turnOffTorchSafely(track: MediaStreamTrack | null): Promise<boolean> {
  if (!track || track.readyState === "ended" || typeof track.applyConstraints !== "function") {
    if (activeTorchTrack === track) activeTorchTrack = null;
    return false;
  }
  try {
    await withTimeout(
      track.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }),
      1200,
      undefined
    );
  } catch { /* ignore */ }
  try {
    await withTimeout(
      track.applyConstraints({ torch: false } as MediaTrackConstraintSet),
      600,
      undefined
    );
  } catch { /* ignore */ }
  if (activeTorchTrack === track) activeTorchTrack = null;
  await new Promise((r) => setTimeout(r, 110));
  return true;
}

async function stopActiveMediaTracksInternal(): Promise<void> {
  const tracksToStop = new Set<MediaStreamTrack>();
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => tracksToStop.add(t));
    mediaStream = null;
  }
  if (activeTorchTrack) tracksToStop.add(activeTorchTrack);
  clearAllVideoSrcObjects();

  if (activeTorchTrack && activeTorchTrack.readyState !== "ended") {
    await turnOffTorchSafely(activeTorchTrack);
  }
  activeTorchTrack = null;

  if (tracksToStop.size > 0) {
    tracksToStop.forEach((t) => {
      try { t.stop(); } catch { /* ignore */ }
    });
    lastCameraStopAt = performance.now();
  }
  activeCamCaps = { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
}

export function stopCamera(): Promise<void> {
  cameraSessionSeq++;
  isCameraRestarting = false;
  releaseWakeLock();
  return enqueueCameraTask(() => stopActiveMediaTracksInternal());
}

export async function analyzeAndPickBestCamera(
  targetFacingMode: FacingMode,
  forceRescan = false
): Promise<BestCameraInfo | null> {
  if (!forceRescan && bestCameraDeviceCache[targetFacingMode]) {
    return bestCameraDeviceCache[targetFacingMode];
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return null;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevs = devices.filter((d) => d.kind === "videoinput");
    if (!videoDevs.length) return null;

    const hasLabels = videoDevs.some((d) => !!(d.label && d.label.trim()));
    const isEnv = targetFacingMode === "environment";
    const scored: BestCameraInfo[] = [];

    for (let idx = 0; idx < videoDevs.length; idx++) {
      const dev = videoDevs[idx] as InputDeviceInfo;
      const label = (dev.label || "").toLowerCase();
      let caps: (MediaTrackCapabilities & { torch?: boolean }) | null = null;
      if (typeof dev.getCapabilities === "function") {
        try { caps = dev.getCapabilities() as MediaTrackCapabilities & { torch?: boolean }; } catch { caps = null; }
      }

      let devFacing: string | null = null;
      if (caps && Array.isArray(caps.facingMode) && caps.facingMode.length > 0) {
        devFacing = caps.facingMode[0];
      } else if (/front|user|selfie|facetime|anterior/.test(label)) {
        devFacing = "user";
      } else if (/back|rear|environment|posterior/.test(label)) {
        devFacing = "environment";
      }

      if (devFacing && devFacing !== targetFacingMode) continue;
      if (!devFacing && !label && videoDevs.length > 1) continue;

      let score = 0;
      const maxW = caps?.width?.max ?? 0;
      const maxH = caps?.height?.max ?? 0;
      const mp = (maxW * maxH) / 1_000_000;
      score += Math.min(280, mp * 14);

      if (isEnv) {
        if (caps?.torch === true) score += 1000;
        if (caps && Array.isArray((caps as { focusMode?: string[] }).focusMode) && (caps as { focusMode?: string[] }).focusMode!.includes("continuous")) score += 80;
        if (/macro|depth|tof|bokeh|ir\b|infrared|mono/.test(label)) score -= 850;
        if (/ultra|0\.5x|0\.6x|super\s*wide/.test(label)) score -= 240;
        if (/tele|periscope|3x|5x|10x/.test(label)) score -= 160;
        if (/camera2?\s*0|main|primary|wide/.test(label) && !/ultra/.test(label)) score += 130;
      } else {
        if (/wide|main|primary/.test(label)) score += 40;
        if (/ir\b|depth/.test(label)) score -= 800;
      }
      score -= idx * 2;

      scored.push({
        deviceId: dev.deviceId,
        label: dev.label || `Sensore #${idx + 1}`,
        maxW,
        maxH,
        hasTorch: caps?.torch === true,
        score
      });
    }

    if (!scored.length) return null;
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (best.deviceId && hasLabels) {
      bestCameraDeviceCache[targetFacingMode] = best;
      bestCameraScanDone = true;
    }
    return best;
  } catch {
    return null;
  }
}

async function getCameraConstraintsForMode(targetFacingMode: FacingMode): Promise<MediaTrackConstraints> {
  const best = await analyzeAndPickBestCamera(targetFacingMode);
  if (best && best.deviceId) {
    const resStr = best.maxW && best.maxH ? ` • max ${best.maxW}×${best.maxH}` : "";
    const torchStr = best.hasTorch ? " • Torcia" : "";
    lastSelectedLensInfo = `${best.label}${resStr}${torchStr}`;
    return {
      deviceId: { exact: best.deviceId },
      width: { ideal: best.maxW ? Math.min(2560, best.maxW) : 2560 },
      height: { ideal: best.maxH ? Math.min(1920, best.maxH) : 1920 }
    };
  }
  lastSelectedLensInfo = targetFacingMode === "user" ? "Frontale (auto OS)" : "Posteriore principale (auto OS)";
  return {
    facingMode: targetFacingMode,
    width: { ideal: 2560 },
    height: { ideal: 1920 }
  };
}

async function probeTrackCapabilities(
  track: MediaStreamTrack | null,
  targetFacingMode: FacingMode
): Promise<ActiveCamCaps> {
  if (!track || track.readyState === "ended") {
    return { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
  }
  const settings = typeof track.getSettings === "function" ? track.getSettings() : {};
  const devId = settings.deviceId || `default-${targetFacingMode}`;

  if (targetFacingMode === "user") {
    const res: ActiveCamCaps = { deviceId: devId, hasTorch: false, hasFlash: false, mode: "screen" };
    cameraCapsById.set(devId, res);
    return res;
  }

  let hasTorch = false;
  let hasFlash = false;

const isTrackEnded = (t: MediaStreamTrack): boolean => t.readyState === "ended";
  const readTrackCaps = (): (MediaTrackCapabilities & { torch?: boolean }) | null => {
    if (typeof track.getCapabilities !== "function") return null;
    try { return track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean }; } catch { return null; }
  };

  let caps = readTrackCaps();
  if (!caps || caps.torch === undefined) {
    await new Promise((r) => setTimeout(r, 85));
    if (!isTrackEnded(track)) caps = readTrackCaps();
  }
  if (caps?.torch === true) hasTorch = true;

  const W = window as unknown as {
    ImageCapture?: new (t: MediaStreamTrack) => {
      getPhotoCapabilities?: () => Promise<{ fillLightMode?: string[] }>;
      takePhoto?: (opts: { fillLightMode: string }) => Promise<Blob>;
    };
  };
  if (typeof W.ImageCapture !== "undefined" && !isTrackEnded(track)) {
    try {
      const ic = new W.ImageCapture(track);
      if (typeof ic.getPhotoCapabilities === "function") {
        const pc = await withTimeout(ic.getPhotoCapabilities(), 600, null);
        if (pc && Array.isArray(pc.fillLightMode)) {
          if (pc.fillLightMode.includes("flash")) hasFlash = true;
          if (pc.fillLightMode.includes("torch")) hasTorch = true;
        }
      }
    } catch { /* ignore */ }
  }

  // Non salvare un falso negativo se il track si è chiuso durante il controllo asincrono.
  if (isTrackEnded(track)) {
    return cameraCapsById.get(devId) ?? { deviceId: devId, hasTorch: false, hasFlash: false, mode: "none" };
  }

  const mode = hasFlash ? "flash" : (hasTorch ? "torch" : "none");
  const res: ActiveCamCaps = { deviceId: devId, hasTorch, hasFlash, mode };
  cameraCapsById.set(devId, res);
  return res;
}

export function getActiveFlashCapability(): ActiveFlashCapability {
  if (facingMode === "user") {
    return { available: true, mode: "screen", label: "SCHERMO" };
  }
  if (activeCamCaps.hasFlash) {
    return { available: true, mode: "flash", label: "FLASH" };
  }
  if (activeCamCaps.hasTorch) {
    return { available: true, mode: "torch", label: "LED" };
  }
  return { available: false, mode: "none", label: "NO FLASH" };
}

export async function openBestCameraStream(
  targetFacingMode: FacingMode,
  expectedSession: number
): Promise<MediaStream | null> {
  return enqueueCameraTask(async () => {
    await stopActiveMediaTracksInternal();
    if (expectedSession !== cameraSessionSeq) return null;

    const elapsed = performance.now() - lastCameraStopAt;
    if (lastCameraStopAt > 0 && elapsed < 380) {
      await new Promise((r) => setTimeout(r, 380 - elapsed));
    }
    if (expectedSession !== cameraSessionSeq) return null;

    const videoConstraints = await getCameraConstraintsForMode(targetFacingMode);
    if (expectedSession !== cameraSessionSeq) return null;

    let stream: MediaStream | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (expectedSession !== cameraSessionSeq) return null;
      const useFallback = attempt > 0 && Boolean(videoConstraints.deviceId);
      const activeConstraints: MediaTrackConstraints = useFallback
        ? { facingMode: targetFacingMode, width: { ideal: 2560 }, height: { ideal: 1920 } }
        : videoConstraints;

      stream = await withTimeout(
        navigator.mediaDevices.getUserMedia({ video: activeConstraints, audio: false }).catch(() => null),
        4500,
        null
      );
      if (stream) break;
      if (attempt === 0 && videoConstraints.deviceId) {
        bestCameraDeviceCache[targetFacingMode] = null;
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    if (!stream) throw new Error("Camera unavailable or timed out");
    if (expectedSession !== cameraSessionSeq) {
      stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
      return null;
    }

    mediaStream = stream;
    syncFrontCamMirrorClasses();
    requestWakeLock().catch(() => {});

    const track = stream.getVideoTracks()[0];
    if (track) {
      const s = typeof track.getSettings === "function" ? track.getSettings() : {};
      if (track.label) {
        const resTag = s.width && s.height ? ` • ${s.width}×${s.height}` : "";
        lastSelectedLensInfo = `${track.label}${resTag}`;
      }
      if (targetFacingMode === "environment" && typeof track.applyConstraints === "function") {
        await withTimeout(
          track.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }),
          400,
          undefined
        );
      }
      activeCamCaps = await probeTrackCapabilities(track, targetFacingMode);
    }

    if (!bestCameraScanDone) {
      analyzeAndPickBestCamera(targetFacingMode, true).catch(() => {});
    }
    return stream;
  });
}

export async function applyHyperfocal1mConstraint(
  track: MediaStreamTrack | null
): Promise<{ applied: boolean; reason?: string; distance?: number }> {
  if (!track || track.readyState === "ended" || typeof track.getCapabilities !== "function" || typeof track.applyConstraints !== "function") {
    return { applied: false, reason: "unsupported" };
  }
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      focusMode?: string[];
      focusDistance?: { min?: number; max?: number; step?: number };
    };
    if (!caps || !Array.isArray(caps.focusMode) || !caps.focusMode.includes("manual")) {
      return { applied: false, reason: "no-manual-focus" };
    }
    const fd = caps.focusDistance;
    if (!fd || typeof fd.min !== "number" || typeof fd.max !== "number" || fd.max < 2.5) {
      return { applied: false, reason: "no-meter-range" };
    }
    // Alcuni driver Android Camera2 usano diottrie (min === 0 = infinito, max ~10 = 10cm);
    // altri usano metri (min > 0, max >= 3).
    const looksLikeDiopters = fd.min === 0 && fd.max <= 20;
    const rawTarget = looksLikeDiopters ? 1 / 2.2 : 2.2;
    const targetDist = Math.max(fd.min, Math.min(fd.max, rawTarget));

    await withTimeout(
      track.applyConstraints({ focusMode: "manual", focusDistance: targetDist } as MediaTrackConstraintSet),
      450,
      undefined
    );
    let settings = (typeof track.getSettings === "function" ? track.getSettings() : {}) as MediaTrackSettings & {
      focusMode?: string;
      focusDistance?: number;
    };
    if (settings.focusMode !== "manual") {
      await withTimeout(
        track.applyConstraints({ advanced: [{ focusMode: "manual", focusDistance: targetDist } as MediaTrackConstraintSet] }),
        450,
        undefined
      );
      settings = (typeof track.getSettings === "function" ? track.getSettings() : {}) as MediaTrackSettings & {
        focusMode?: string;
        focusDistance?: number;
      };
    }
    if (settings.focusMode === "manual") {
      return { applied: true, distance: settings.focusDistance ?? targetDist };
    }
    return { applied: false, reason: "not-accepted" };
  } catch {
    return { applied: false, reason: "error" };
  }
}

export function syncViewfinderAspectFromVideo(videoId: string, frameId: string): void {
  const v = document.getElementById(videoId) as HTMLVideoElement | null;
  const f = document.getElementById(frameId);
  if (!v || !f || !v.videoWidth || !v.videoHeight) return;
  f.style.aspectRatio = v.videoWidth > v.videoHeight ? "4 / 3" : "3 / 4";
}

export function drawCroppedToCanvas(
  sourceObj: CanvasImageSource,
  srcW: number,
  srcH: number,
  targetRatio: number,
  mirror = false,
  maxLongSide = 2400,
  zoomFactor = 1.0
): HTMLCanvasElement {
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcW / srcH > targetRatio) {
    sw = Math.round(srcH * targetRatio);
    sx = Math.round((srcW - sw) / 2);
  } else {
    sh = Math.round(srcW / targetRatio);
    sy = Math.round((srcH - sh) / 2);
  }
  const safeZoom = Math.max(1.0, Math.min(3.0, zoomFactor || 1.0));
  if (safeZoom > 1.001) {
    const zsw = Math.max(1, Math.round(sw / safeZoom));
    const zsh = Math.max(1, Math.round(sh / safeZoom));
    sx += Math.round((sw - zsw) / 2);
    sy += Math.round((sh - zsh) / 2);
    sw = zsw;
    sh = zsh;
  }
  let dw = sw;
  let dh = sh;
  if (maxLongSide && (dw > maxLongSide || dh > maxLongSide)) {
    const s = Math.min(maxLongSide / dw, maxLongSide / dh);
    dw = Math.round(dw * s);
    dh = Math.round(dh * s);
  }
  const c = document.createElement("canvas");
  c.width = dw;
  c.height = dh;
  const ctx = c.getContext("2d")!;
  if (mirror) {
    ctx.translate(dw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(sourceObj, sx, sy, sw, sh, 0, 0, dw, dh);
  return c;
}

function waitForLitVideoFrames(
  video: HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number },
  minMs = 220,
  minFrames = 3,
  maxMs = 460
): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    let frames = 0;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    const hardTimer = setTimeout(finish, maxMs);

    if (typeof video.requestVideoFrameCallback === "function") {
      const onFrame = () => {
        if (done) return;
        frames++;
        if (performance.now() - start >= minMs && frames >= minFrames) {
          clearTimeout(hardTimer);
          finish();
        } else {
          video.requestVideoFrameCallback!(onFrame);
        }
      };
      video.requestVideoFrameCallback(onFrame);
    } else {
      setTimeout(() => { clearTimeout(hardTimer); finish(); }, minMs);
    }
  });
}

export interface CaptureFlashOptions {
  useFlash?: boolean;
  maxLongSide?: number;
  fovZoom?: number;
  curtainEl?: HTMLElement | null;
  curtainMinMs?: number;
  restartStreamFn?: (() => Promise<void>) | null;
  onShutterFire?: (() => void) | null;
}

export async function captureFrameWithSyncedFlash(
  video: HTMLVideoElement,
  targetRatio: number,
  opts: CaptureFlashOptions = {}
): Promise<{ canvas: HTMLCanvasElement | null; hardwareFlashFired: boolean }> {
  const {
    useFlash = false,
    maxLongSide = 2400,
    fovZoom = 1.0,
    curtainEl = null,
    curtainMinMs = 110,
    restartStreamFn = null,
    onShutterFire = null
  } = opts;
  const isFrontCam = facingMode === "user";
  const mySession = cameraSessionSeq;
  let shutterFiredOnce = false;

  const fireShutterOnce = () => {
    if (shutterFiredOnce) return;
    shutterFiredOnce = true;
    if (onShutterFire) onShutterFire();
    if (curtainEl) {
      curtainEl.style.backgroundColor = "#000000";
      curtainEl.classList.add("blink");
      setTimeout(() => curtainEl.classList.remove("blink"), curtainMinMs);
    }
  };

  // La preview selfie ha CSS scaleX(-1), mentre il fotogramma raw WebRTC è dritto:
  // salviamo quindi mirror = false così le scritte restano sempre leggibili!
  if (!useFlash) {
    fireShutterOnce();
    const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide, fovZoom);
    return { canvas: c, hardwareFlashFired: false };
  }

  if (isFrontCam) {
    const frontFlash = document.getElementById("frontScreenFlash");
    if (frontFlash) frontFlash.classList.add("lit");
    try {
      await waitForLitVideoFrames(video, 240, 2, 420);
      if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
      fireShutterOnce();
      const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide, fovZoom);
      return { canvas: c, hardwareFlashFired: true };
    } finally {
      if (frontFlash) frontFlash.classList.remove("lit");
    }
  }

  return enqueueCameraTask(async () => {
    if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
    const track = mediaStream?.getVideoTracks()?.[0] ?? null;
    if (!track || track.readyState === "ended") return { canvas: null, hardwareFlashFired: false };

    const W = window as unknown as {
      ImageCapture?: new (t: MediaStreamTrack) => {
        takePhoto?: (o: { fillLightMode: string }) => Promise<Blob>;
      };
    };

    if (activeCamCaps.hasFlash && typeof W.ImageCapture !== "undefined") {
      try {
        const ic = new W.ImageCapture(track);
        if (typeof ic.takePhoto === "function") {
          const photoBlob = await withTimeout(
            ic.takePhoto({ fillLightMode: "flash" }).catch(() => null),
            2600,
            null
          );
          if (photoBlob && mySession === cameraSessionSeq) {
            fireShutterOnce();
            const bmp = typeof createImageBitmap === "function"
              ? await createImageBitmap(photoBlob, { imageOrientation: "from-image" })
              : await loadImageFromSource(photoBlob);
            const pw = bmp instanceof HTMLImageElement ? bmp.naturalWidth : bmp.width;
            const ph = bmp instanceof HTMLImageElement ? bmp.naturalHeight : bmp.height;
            const c = drawCroppedToCanvas(bmp, pw, ph, targetRatio, false, maxLongSide, fovZoom);
            if (!(bmp instanceof HTMLImageElement) && typeof bmp.close === "function") bmp.close();
            return { canvas: c, hardwareFlashFired: true };
          }
        }
      } catch { /* fall through to torch */ }
    }

    if (activeCamCaps.hasTorch) {
      let torchLit = false;
      try {
        try {
          await withTimeout(
            track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }),
            1500,
            undefined
          );
          activeTorchTrack = track;
          torchLit = true;
        } catch {
          try {
            await withTimeout(
              track.applyConstraints({ torch: true } as MediaTrackConstraintSet),
              1000,
              undefined
            );
            activeTorchTrack = track;
            torchLit = true;
          } catch {
            torchLit = false;
          }
        }

        if (torchLit) {
          await waitForLitVideoFrames(video, 240, 3, 460);
          if (mySession !== cameraSessionSeq || !video.videoWidth) {
            return { canvas: null, hardwareFlashFired: false };
          }
          fireShutterOnce();
          const captured = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide, fovZoom);
          await new Promise((r) => setTimeout(r, 35));
          return { canvas: captured, hardwareFlashFired: true };
        }
      } finally {
        if (torchLit) {
          await turnOffTorchSafely(track);
          await stopActiveMediaTracksInternal();
          if (mySession === cameraSessionSeq && typeof restartStreamFn === "function") {
            isCameraRestarting = true;
            cameraRestartPromise = new Promise<void>((resolve) => {
              setTimeout(() => {
                if (mySession === cameraSessionSeq) {
                  Promise.resolve(restartStreamFn()).catch(() => {}).finally(() => {
                    isCameraRestarting = false;
                    resolve();
                  });
                } else {
                  isCameraRestarting = false;
                  resolve();
                }
              }, 340);
            });
          }
        }
      }
    }

    if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
    fireShutterOnce();
    const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide, fovZoom);
    return { canvas: c, hardwareFlashFired: false };
  });
}
