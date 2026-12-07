/* =========================================================
   CAMERA-CORE.JS — ANALOG LAB v4.0
   - Coda hardware serializzata (zero race condition tra torch/focus/open/stop)
   - Selezione automatica lente principale migliore su multi-camera
   - Capacità Flash/Torcia salvate per singolo deviceId
   - Flash a 3 livelli:
       1) ImageCapture.takePhoto({ fillLightMode: "flash" }) se supportato
       2) Torcia LED continua serializzata (con spegnimento verificato)
       3) Schermo flash SOLO per camera frontale (nessun finto lampo dietro)
   - Messa a fuoco iperfocale 1m–∞ su sensori compatibili
   - Sintesi audio meccanica + crop immagine
   ========================================================= */

let mediaStream = null;
let facingMode = "environment";
let cameraSessionSeq = 0;
let lastCameraStopAt = 0;
let isCameraRestarting = false;
let cameraRestartPromise = Promise.resolve();

let hwTaskQueue = Promise.resolve();
let activeTorchTrack = null;
let activeCamCaps = { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
const cameraCapsById = new Map();
const bestCameraDeviceCache = { environment: null, user: null };
let bestCameraScanDone = false;
let lastSelectedLensInfo = "Automatica (predefinita)";

let thirdsVisible = localStorage.getItem("analog_lab_thirds_v7") === "1";

function enqueueCameraTask(fn) {
    const run = hwTaskQueue.then(() => fn(), () => fn());
    hwTaskQueue = run.catch(() => { });
    return run;
}

function withTimeout(promise, ms, fallbackVal = false) {
    let timer;
    return Promise.race([
        Promise.resolve(promise).catch(() => fallbackVal),
        new Promise((resolve) => {
            timer = setTimeout(() => resolve(fallbackVal), ms);
        })
    ]).finally(() => clearTimeout(timer));
}

function syncThirdsUI() {
    const pairs = [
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

function clearAllVideoSrcObjects() {
    ["camVideo", "vintageVideo", "polaroidVideo"].forEach(id => {
        const v = document.getElementById(id);
        if (v && v.srcObject) {
            try { v.pause(); } catch (e) { }
            v.srcObject = null;
        }
    });
}

async function turnOffTorchSafely(track) {
    if (!track || track.readyState === "ended" || typeof track.applyConstraints !== "function") {
        if (activeTorchTrack === track) activeTorchTrack = null;
        return false;
    }
    try {
        await withTimeout(track.applyConstraints({ advanced: [{ torch: false }] }), 1200, null);
    } catch (e) { }
    try {
        await withTimeout(track.applyConstraints({ torch: false }), 600, null);
    } catch (e) { }
    if (activeTorchTrack === track) activeTorchTrack = null;
    await new Promise(r => setTimeout(r, 110));
    return true;
}

async function stopActiveMediaTracksInternal() {
    const tracksToStop = new Set();
    if (mediaStream) {
        mediaStream.getTracks().forEach(t => tracksToStop.add(t));
        mediaStream = null;
    }
    if (activeTorchTrack) tracksToStop.add(activeTorchTrack);
    clearAllVideoSrcObjects();

    if (activeTorchTrack && activeTorchTrack.readyState !== "ended") {
        await turnOffTorchSafely(activeTorchTrack);
    }
    activeTorchTrack = null;

    if (tracksToStop.size > 0) {
        tracksToStop.forEach(t => {
            try { t.stop(); } catch (e) { }
        });
        lastCameraStopAt = performance.now();
    }
    activeCamCaps = { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
}

function stopCamera() {
    cameraSessionSeq++;
    isCameraRestarting = false;
    return enqueueCameraTask(() => stopActiveMediaTracksInternal());
}

/* =========================================================
   SELEZIONE AUTOMATICA DELLA LENTE MIGLIORE
   ========================================================= */
async function analyzeAndPickBestCamera(targetFacingMode, forceRescan = false) {
    if (!forceRescan && bestCameraDeviceCache[targetFacingMode]) {
        return bestCameraDeviceCache[targetFacingMode];
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return null;
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevs = devices.filter(d => d.kind === "videoinput");
        if (!videoDevs.length) return null;

        const hasLabels = videoDevs.some(d => !!(d.label && d.label.trim()));
        const isEnv = targetFacingMode === "environment";
        const scored = [];

        for (let idx = 0; idx < videoDevs.length; idx++) {
            const dev = videoDevs[idx];
            const label = (dev.label || "").toLowerCase();
            let caps = null;
            if (typeof dev.getCapabilities === "function") {
                try { caps = dev.getCapabilities(); } catch (e) { caps = null; }
            }

            let devFacing = null;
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
            const maxW = (caps && caps.width && caps.width.max) ? caps.width.max : 0;
            const maxH = (caps && caps.height && caps.height.max) ? caps.height.max : 0;
            const mp = (maxW * maxH) / 1000000;
            score += Math.min(280, mp * 14);

            if (isEnv) {
                if (caps && caps.torch === true) score += 1000;
                if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) score += 80;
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
                hasTorch: !!(caps && caps.torch === true),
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
    } catch (e) {
        return null;
    }
}

async function getCameraConstraintsForMode(targetFacingMode) {
    const best = await analyzeAndPickBestCamera(targetFacingMode);
    if (best && best.deviceId) {
        const resStr = (best.maxW && best.maxH) ? ` • max ${best.maxW}×${best.maxH}` : "";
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

/* =========================================================
   CAPACITÀ FLASH / TORCIA PER SINGOLO DEVICE-ID
   ========================================================= */
async function probeTrackCapabilities(track, targetFacingMode) {
    if (!track || track.readyState === "ended") {
        return { deviceId: null, hasTorch: false, hasFlash: false, mode: "none" };
    }
    const settings = typeof track.getSettings === "function" ? track.getSettings() : {};
    const devId = settings.deviceId || ("default-" + targetFacingMode);

    if (targetFacingMode === "user") {
        const res = { deviceId: devId, hasTorch: false, hasFlash: false, mode: "screen" };
        cameraCapsById.set(devId, res);
        return res;
    }

    let hasTorch = false;
    let hasFlash = false;

    const readTrackCaps = () => {
        if (typeof track.getCapabilities !== "function") return null;
        try { return track.getCapabilities(); } catch (e) { return null; }
    };

    let caps = readTrackCaps();
    if (!caps || caps.torch === undefined) {
        await new Promise(r => setTimeout(r, 85));
        if (track.readyState !== "ended") caps = readTrackCaps();
    }
    if (caps && caps.torch === true) hasTorch = true;

    if (typeof ImageCapture !== "undefined" && track.readyState !== "ended") {
        try {
            const ic = new ImageCapture(track);
            if (typeof ic.getPhotoCapabilities === "function") {
                const pc = await withTimeout(ic.getPhotoCapabilities(), 600, null);
                if (pc && Array.isArray(pc.fillLightMode)) {
                    if (pc.fillLightMode.includes("flash")) hasFlash = true;
                    if (pc.fillLightMode.includes("torch")) hasTorch = true;
                }
            }
        } catch (e) { }
    }

    const cached = cameraCapsById.get(devId);
    if (cached && !hasTorch && !hasFlash && track.readyState === "ended") {
        return cached;
    }

    const mode = hasFlash ? "flash" : (hasTorch ? "torch" : "none");
    const res = { deviceId: devId, hasTorch, hasFlash, mode };
    cameraCapsById.set(devId, res);
    return res;
}

function getActiveFlashCapability() {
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

/* =========================================================
   APERTURA STREAM SERIALIZZATA & FUOCO FISSO 1m–∞
   ========================================================= */
async function openBestCameraStream(targetFacingMode, expectedSession) {
    return enqueueCameraTask(async () => {
        await stopActiveMediaTracksInternal();
        if (expectedSession !== cameraSessionSeq) return null;

        const elapsedSinceStop = performance.now() - lastCameraStopAt;
        if (lastCameraStopAt > 0 && elapsedSinceStop < 380) {
            await new Promise(r => setTimeout(r, 380 - elapsedSinceStop));
        }
        if (expectedSession !== cameraSessionSeq) return null;

        const videoConstraints = await getCameraConstraintsForMode(targetFacingMode);
        if (expectedSession !== cameraSessionSeq) return null;

        let stream = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            if (expectedSession !== cameraSessionSeq) return null;
            const activeConstraints = (attempt > 0 && videoConstraints && videoConstraints.deviceId)
                ? { facingMode: targetFacingMode, width: { ideal: 2560 }, height: { ideal: 1920 } }
                : videoConstraints;

            stream = await withTimeout(
                navigator.mediaDevices.getUserMedia({ video: activeConstraints, audio: false }),
                4500,
                null
            );
            if (stream) break;
            await new Promise(r => setTimeout(r, 320));
        }

        if (!stream) throw new Error("Camera unavailable or timed out");
        if (expectedSession !== cameraSessionSeq) {
            stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { } });
            return null;
        }

        mediaStream = stream;
        const track = stream.getVideoTracks()[0];
        if (track) {
            const s = typeof track.getSettings === "function" ? track.getSettings() : {};
            if (track.label) {
                const resTag = (s.width && s.height) ? ` • ${s.width}×${s.height}` : "";
                lastSelectedLensInfo = `${track.label}${resTag}`;
            }
            if (targetFacingMode === "environment" && typeof track.applyConstraints === "function") {
                await withTimeout(track.applyConstraints({ advanced: [{ torch: false }] }), 400, null).catch(() => { });
            }
            activeCamCaps = await probeTrackCapabilities(track, targetFacingMode);
        }

        if (!bestCameraScanDone) {
            analyzeAndPickBestCamera(targetFacingMode, true).catch(() => { });
        }
        return stream;
    });
}

async function applyHyperfocal1mConstraint(track) {
    if (!track || track.readyState === "ended" || typeof track.getCapabilities !== "function" || typeof track.applyConstraints !== "function") {
        return { applied: false, reason: "unsupported" };
    }
    try {
        const caps = track.getCapabilities();
        if (!caps || !Array.isArray(caps.focusMode) || !caps.focusMode.includes("manual")) {
            return { applied: false, reason: "no-manual-focus" };
        }
        const fd = caps.focusDistance;
        if (!fd || typeof fd.min !== "number" || typeof fd.max !== "number" || fd.max < 2.5 || fd.min > 0.7) {
            return { applied: false, reason: "no-meter-range" };
        }
        const targetDist = Math.max(fd.min, Math.min(fd.max, 2.2));
        await withTimeout(
            track.applyConstraints({ focusMode: "manual", focusDistance: targetDist }),
            450,
            null
        ).catch(() => { });
        let settings = typeof track.getSettings === "function" ? track.getSettings() : {};
        if (settings.focusMode !== "manual") {
            await withTimeout(
                track.applyConstraints({ advanced: [{ focusMode: "manual", focusDistance: targetDist }] }),
                450,
                null
            ).catch(() => { });
            settings = typeof track.getSettings === "function" ? track.getSettings() : {};
        }
        if (settings.focusMode === "manual") {
            return { applied: true, distance: settings.focusDistance || targetDist };
        }
        return { applied: false, reason: "not-accepted" };
    } catch (e) {
        return { applied: false, reason: "error" };
    }
}

function syncViewfinderAspectFromVideo(videoId, frameId) {
    const v = document.getElementById(videoId);
    const f = document.getElementById(frameId);
    if (!v || !f || !v.videoWidth || !v.videoHeight) return;
    f.style.aspectRatio = v.videoWidth > v.videoHeight ? "4 / 3" : "3 / 4";
}

function drawCroppedToCanvas(sourceObj, srcW, srcH, targetRatio, mirror = false, maxLongSide = 2400) {
    let sx = 0, sy = 0, sw = srcW, sh = srcH;
    if (srcW / srcH > targetRatio) {
        sw = Math.round(srcH * targetRatio);
        sx = Math.round((srcW - sw) / 2);
    } else {
        sh = Math.round(srcW / targetRatio);
        sy = Math.round((srcH - sh) / 2);
    }
    let dw = sw, dh = sh;
    if (maxLongSide && (dw > maxLongSide || dh > maxLongSide)) {
        const s = Math.min(maxLongSide / dw, maxLongSide / dh);
        dw = Math.round(dw * s);
        dh = Math.round(dh * s);
    }
    const c = document.createElement("canvas");
    c.width = dw;
    c.height = dh;
    const ctx = c.getContext("2d");
    if (mirror) { ctx.translate(dw, 0); ctx.scale(-1, 1); }
    ctx.drawImage(sourceObj, sx, sy, sw, sh, 0, 0, dw, dh);
    return c;
}

function waitForLitVideoFrames(video, minMs = 220, minFrames = 3, maxMs = 440) {
    return new Promise((resolve) => {
        const start = performance.now();
        let frames = 0;
        let done = false;

        const finish = () => { if (!done) { done = true; resolve(); } };
        const hardTimer = setTimeout(finish, maxMs);

        if (video && typeof video.requestVideoFrameCallback === "function") {
            const onFrame = () => {
                if (done) return;
                frames++;
                if (performance.now() - start >= minMs && frames >= minFrames) {
                    clearTimeout(hardTimer);
                    finish();
                } else {
                    video.requestVideoFrameCallback(onFrame);
                }
            };
            video.requestVideoFrameCallback(onFrame);
        } else {
            setTimeout(() => { clearTimeout(hardTimer); finish(); }, minMs);
        }
    });
}

/* =========================================================
   SCATTO & FLASH SERIALIZZATO A 3 LIVELLI (ZERO RACE CONDITION)
   ========================================================= */
async function captureFrameWithSyncedFlash(video, targetRatio, opts = {}) {
    const {
        useFlash = false,
        maxLongSide = 2400,
        curtainEl = null,
        curtainMinMs = 110,
        restartStreamFn = null,
        onShutterFire = null
    } = opts;
    const isFrontCam = facingMode === "user";
    const mySession = cameraSessionSeq;

    const blinkCurtain = (ms) => {
        if (!curtainEl) return;
        curtainEl.style.backgroundColor = "#000000";
        curtainEl.classList.add("blink");
        setTimeout(() => curtainEl.classList.remove("blink"), ms);
    };

    if (!useFlash) {
        if (onShutterFire) onShutterFire();
        blinkCurtain(curtainMinMs);
        const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide);
        return { canvas: c, hardwareFlashFired: false };
    }

    // LIVELLO FRONTALE: usa lo schermo bianco reale
    if (isFrontCam) {
        const frontFlash = document.getElementById("frontScreenFlash");
        if (frontFlash) frontFlash.classList.add("lit");
        try {
            await waitForLitVideoFrames(video, 200, 2, 380);
            if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
            if (onShutterFire) onShutterFire();
            blinkCurtain(curtainMinMs);
            const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide);
            return { canvas: c, hardwareFlashFired: true };
        } finally {
            if (frontFlash) frontFlash.classList.remove("lit");
        }
    }

    // LIVELLO POSTERIORE SERIALIZZATO
    return enqueueCameraTask(async () => {
        if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
        const track = mediaStream && mediaStream.getVideoTracks ? mediaStream.getVideoTracks()[0] : null;
        if (!track || track.readyState === "ended") return { canvas: null, hardwareFlashFired: false };

        // TIER 1: Vero flash fotografico via ImageCapture.takePhoto (se supportato da Android)
        if (activeCamCaps.hasFlash && typeof ImageCapture !== "undefined") {
            try {
                const ic = new ImageCapture(track);
                if (typeof ic.takePhoto === "function") {
                    if (onShutterFire) onShutterFire();
                    blinkCurtain(curtainMinMs);
                    const photoBlob = await withTimeout(ic.takePhoto({ fillLightMode: "flash" }), 2600, null);
                    if (photoBlob && mySession === cameraSessionSeq) {
                        const bmp = typeof createImageBitmap === "function"
                            ? await createImageBitmap(photoBlob)
                            : await loadImageFromSource(photoBlob);
                        const pw = bmp.width || bmp.naturalWidth;
                        const ph = bmp.height || bmp.naturalHeight;
                        const c = drawCroppedToCanvas(bmp, pw, ph, targetRatio, false, maxLongSide);
                        if (bmp && typeof bmp.close === "function") bmp.close();
                        return { canvas: c, hardwareFlashFired: true };
                    }
                }
            } catch (e) { }
        }

        // TIER 2: Torcia LED continua serializzata (attesa completa, zero race condition)
        if (activeCamCaps.hasTorch) {
            let torchLit = false;
            const curtainStart = performance.now();
            try {
                try {
                    await withTimeout(track.applyConstraints({ advanced: [{ torch: true }] }), 1500, null);
                    activeTorchTrack = track;
                    torchLit = true;
                } catch (e) {
                    try {
                        await withTimeout(track.applyConstraints({ torch: true }), 1000, null);
                        activeTorchTrack = track;
                        torchLit = true;
                    } catch (e2) {
                        torchLit = false;
                    }
                }

                if (torchLit) {
                    await waitForLitVideoFrames(video, 240, 3, 450);
                    if (mySession !== cameraSessionSeq || !video.videoWidth) {
                        return { canvas: null, hardwareFlashFired: false };
                    }
                    if (onShutterFire) onShutterFire();
                    if (curtainEl) {
                        curtainEl.style.backgroundColor = "#000000";
                        curtainEl.classList.add("blink");
                    }
                    const captured = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide);
                    await new Promise(r => setTimeout(r, 35));
                    return { canvas: captured, hardwareFlashFired: true };
                }
            } finally {
                if (torchLit) {
                    await turnOffTorchSafely(track);
                    await stopActiveMediaTracksInternal();
                    if (mySession === cameraSessionSeq && typeof restartStreamFn === "function") {
                        isCameraRestarting = true;
                        // Riavvio stream eseguito fuori dalla coda interna per non creare deadlock
                        cameraRestartPromise = new Promise((resolve) => {
                            setTimeout(() => {
                                if (mySession === cameraSessionSeq) {
                                    Promise.resolve(restartStreamFn()).catch(() => { }).finally(() => {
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
                if (curtainEl) {
                    const rem = Math.max(0, curtainMinMs - (performance.now() - curtainStart));
                    setTimeout(() => curtainEl.classList.remove("blink"), rem);
                }
            }
        }

        // TIER 3: Nessun flash hardware sulla camera posteriore — scatto pulito senza finto lampo
        if (mySession !== cameraSessionSeq) return { canvas: null, hardwareFlashFired: false };
        if (onShutterFire) onShutterFire();
        blinkCurtain(curtainMinMs);
        const c = drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide);
        return { canvas: c, hardwareFlashFired: false };
    });
}

/* =========================================================
   SINTESI AUDIO MECCANICA
   ========================================================= */
let sharedAudioCtx = null;
function getAudioCtx() {
    if (!sharedAudioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx && sharedAudioCtx.state === "suspended") sharedAudioCtx.resume().catch(() => { });
    return sharedAudioCtx;
}

function playAdvanceLeverSound() {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;

        [0.00, 0.045, 0.09, 0.135].forEach((off, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(1900 + idx * 180, now + off);
            osc.frequency.exponentialRampToValueAtTime(520, now + off + 0.022);
            gain.gain.setValueAtTime(0.28, now + off);
            gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.025);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(now + off); osc.stop(now + off + 0.028);
        });

        const clangTime = now + 0.18;
        const oscClang = ctx.createOscillator();
        const gainClang = ctx.createGain();
        oscClang.type = "sine";
        oscClang.frequency.setValueAtTime(840, clangTime);
        oscClang.frequency.exponentialRampToValueAtTime(290, clangTime + 0.075);
        gainClang.gain.setValueAtTime(0.45, clangTime);
        gainClang.gain.exponentialRampToValueAtTime(0.001, clangTime + 0.08);
        oscClang.connect(gainClang); gainClang.connect(ctx.destination);
        oscClang.start(clangTime); oscClang.stop(clangTime + 0.085);

        const bufLen = Math.floor(ctx.sampleRate * 0.035);
        const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = 2300;
        const nGain = ctx.createGain(); nGain.gain.value = 0.42;
        noise.connect(bp); bp.connect(nGain); nGain.connect(ctx.destination);
        noise.start(clangTime);
    } catch (e) { }
}

function playShutterSound(shutterSeconds = 0.008, withFlash = false) {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const delay = Math.min(1.0, Math.max(0.038, shutterSeconds));

        [0, delay].forEach((offset, idx) => {
            const bufferSize = Math.floor(ctx.sampleRate * 0.04);
            const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
            const noise = ctx.createBufferSource();
            noise.buffer = buffer;

            const filter = ctx.createBiquadFilter();
            filter.type = "bandpass";
            filter.frequency.value = idx === 0 ? 1350 : 1950;
            filter.Q.value = 1.6;

            const gain = ctx.createGain();
            gain.gain.value = idx === 0 ? 0.65 : 0.48;
            noise.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
            noise.start(now + offset);

            const ping = ctx.createOscillator();
            const pGain = ctx.createGain();
            ping.type = "triangle";
            ping.frequency.setValueAtTime(idx === 0 ? 620 : 980, now + offset);
            ping.frequency.exponentialRampToValueAtTime(idx === 0 ? 180 : 340, now + offset + 0.045);
            pGain.gain.setValueAtTime(idx === 0 ? 0.42 : 0.28, now + offset);
            pGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
            ping.connect(pGain); pGain.connect(ctx.destination);
            ping.start(now + offset); ping.stop(now + offset + 0.055);
        });

        if (withFlash) {
            const fOsc = ctx.createOscillator();
            const fGain = ctx.createGain();
            fOsc.type = "sine";
            fOsc.frequency.setValueAtTime(3200, now);
            fOsc.frequency.exponentialRampToValueAtTime(750, now + 0.032);
            fGain.gain.setValueAtTime(0.24, now);
            fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
            fOsc.connect(fGain); fGain.connect(ctx.destination);
            fOsc.start(now); fOsc.stop(now + 0.042);
        }
    } catch (e) { }
}

function playLockedShutterTick() {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.02);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.028);
    } catch (e) { }
}

function playFilmRewindSound(durationSec = 1.2) {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const slideEnd = Math.max(0.4, durationSec - 0.16);

        const noiseLen = Math.floor(ctx.sampleRate * slideEnd);
        const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < noiseLen; i++) {
            const t = i / ctx.sampleRate;
            const crankWave = 0.65 + 0.35 * Math.sin(t * Math.PI * 5.2);
            ch[i] = (Math.random() * 2 - 1) * crankWave;
        }
        const slideNoise = ctx.createBufferSource();
        slideNoise.buffer = noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1600, now);
        bp.frequency.linearRampToValueAtTime(2200, now + slideEnd);
        bp.Q.value = 1.1;

        const slideGain = ctx.createGain();
        slideGain.gain.setValueAtTime(0.01, now);
        slideGain.gain.linearRampToValueAtTime(0.16, now + 0.1);
        slideGain.gain.setValueAtTime(0.16, now + slideEnd - 0.15);
        slideGain.gain.exponentialRampToValueAtTime(0.001, now + slideEnd);
        slideNoise.connect(bp); bp.connect(slideGain); slideGain.connect(ctx.destination);
        slideNoise.start(now);

        let tCursor = 0.03;
        let stepIdx = 0;
        while (tCursor < slideEnd - 0.06) {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = "triangle";
            const crankAccent = (stepIdx % 5 === 0) ? 1.35 : 1.0;
            const baseFreq = 1150 + Math.sin(tCursor * 6.0) * 240 + (stepIdx % 3) * 95;
            osc.frequency.setValueAtTime(baseFreq, now + tCursor);
            osc.frequency.exponentialRampToValueAtTime(380, now + tCursor + 0.018);
            g.gain.setValueAtTime(0.14 * crankAccent, now + tCursor);
            g.gain.exponentialRampToValueAtTime(0.001, now + tCursor + 0.02);
            osc.connect(g); g.connect(ctx.destination);
            osc.start(now + tCursor); osc.stop(now + tCursor + 0.024);

            tCursor += 0.042 + 0.016 * Math.cos(tCursor * Math.PI * 3.8);
            stepIdx++;
        }

        const snapTime = now + slideEnd + 0.02;
        const snapOsc = ctx.createOscillator();
        const snapGain = ctx.createGain();
        snapOsc.type = "triangle";
        snapOsc.frequency.setValueAtTime(780, snapTime);
        snapOsc.frequency.exponentialRampToValueAtTime(170, snapTime + 0.09);
        snapGain.gain.setValueAtTime(0.45, snapTime);
        snapGain.gain.exponentialRampToValueAtTime(0.001, snapTime + 0.11);
        snapOsc.connect(snapGain); snapGain.connect(ctx.destination);
        snapOsc.start(snapTime); snapOsc.stop(snapTime + 0.12);
    } catch (e) { }
}