/* =========================================================
   FILM35MM.JS — ANALOG LAB v4.1
   - Esposimetro calibrato su luce reale (base 6.5 EV100 interni,
     ISO 100 scurisce davvero al buio, M ignora slider EV, AUTO limite 1/15s)
   - Leva caricamento istantanea (0ms) + meter senza DOM thrashing
   - Camera Oscura, Tavolo Luminoso Negativi & Carosello Zoom
   - Ingranditore (curve Multigrade 00-5, 2*log2(8/N), filtro 85B)
   ========================================================= */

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
const AUTO_HANDHELD_SHUTTERS = SHUTTERS.slice(0, 7); // 1/1000 .. 1/15s

let camMode = "AUTO";
let selectedApertureIdx = 3;
let selectedShutterIdx = 3;
let camCompEV = 0.0;
let measuredSceneEV100 = 6.5;

let isShutterArmed = false;
let flashActive = false;
let isCapturing = false;
let isRewinding = false;
let rollPendingCount = 0;
let rollSaveQueue = Promise.resolve();

let lastCamFilterVal = "";
let lastFlashUiKey = "";

let selectedLoadFilmId = films[0].id;
let selectedExposures = 12;
let currentRoll = null;

/* =========================================================
   1. TRIANGOLO ESPOSIZIONE & LEVA CARICAMENTO
   ========================================================= */
function getEffectiveRollCount() {
    if (!currentRoll) return 0;
    return currentRoll.frames.length + rollPendingCount;
}

function setShutterArmedState(armed) {
    isShutterArmed = armed;
    const leverBtn = document.getElementById("advanceLeverBtn");
    const shutterBtn = document.getElementById("shutterBtn");
    const cockDot = document.getElementById("waCockDot");
    const cockBadge = document.getElementById("vfCockBadge");
    const shutterLbl = document.getElementById("shutterMechLabel");
    const leverTxt = document.getElementById("leverStatusTxt");

    const rollFull = currentRoll && getEffectiveRollCount() >= currentRoll.capacity;
    if (rollFull) {
        if (leverBtn) leverBtn.classList.remove("armed", "needs-cock");
        if (shutterBtn) shutterBtn.classList.add("locked");
        if (cockDot) cockDot.classList.remove("armed");
        if (cockBadge) { cockBadge.classList.remove("armed"); cockBadge.textContent = "RULLINO FINITO • RIAVVOLGI"; }
        if (shutterLbl) shutterLbl.textContent = "FINE";
        if (leverTxt) leverTxt.textContent = "FINE";
        return;
    }

    if (armed) {
        if (leverBtn) { leverBtn.classList.remove("needs-cock"); leverBtn.classList.add("armed"); }
        if (shutterBtn) shutterBtn.classList.remove("locked");
        if (cockDot) cockDot.classList.add("armed");
        if (cockBadge) { cockBadge.classList.add("armed"); cockBadge.textContent = "OTTURATORE ARMATO"; }
        if (shutterLbl) shutterLbl.textContent = "SCATTA";
        if (leverTxt) leverTxt.textContent = "CARICO";
    } else {
        if (leverBtn) { leverBtn.classList.remove("armed"); leverBtn.classList.add("needs-cock"); }
        if (shutterBtn) shutterBtn.classList.add("locked");
        if (cockDot) cockDot.classList.remove("armed");
        if (cockBadge) { cockBadge.classList.remove("armed"); cockBadge.textContent = "TIRA LEVA PER CARICARE"; }
        if (shutterLbl) shutterLbl.textContent = "BLOCCATO";
        if (leverTxt) leverTxt.textContent = "CARICA";
    }
}

const meterCanvas = document.createElement("canvas");
meterCanvas.width = 16;
meterCanvas.height = 16;
const meterCtx = meterCanvas.getContext("2d", { willReadFrequently: true });

function sampleLiveSceneEV() {
    const video = document.getElementById("camVideo");
    if (mediaStream && video && video.readyState >= 2 && video.videoWidth > 0) {
        meterCtx.drawImage(video, 0, 0, 16, 16);
        const data = meterCtx.getImageData(0, 0, 16, 16).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        const avg = sum / 256;
        // Base realistica 6.5 EV100 su grigio medio AE interno; scende a 2-4 al buio e sale a 11+ alla luce forte
        measuredSceneEV100 = 6.5 + Math.log2(Math.max(0.01, avg) / 0.18) * 2.2;
    } else {
        measuredSceneEV100 = 6.5;
    }
    recalculateExposureTriangle();
}

function update35mmFlashUI() {
    const btn = document.getElementById("flashToggleBtn");
    const lbl = document.getElementById("flashBtnLabel");
    if (!btn || !lbl) return;
    const fCap = getActiveFlashCapability();
    const key = `${!!mediaStream}|${fCap.available}|${fCap.label}|${flashActive}`;
    if (key === lastFlashUiKey) return;
    lastFlashUiKey = key;

    if (mediaStream && !fCap.available) {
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
    if (!currentRoll) return;
    update35mmFlashUI();

    const iso = currentRoll.film.iso || 400;
    const isoStops = Math.log2(iso / 100);
    // In Manuale (M) la ghiera EV non sposta il target: comandano solo f/, tempo e ISO!
    const activeComp = (camMode === "M") ? 0.0 : camCompEV;
    const targetCamEV = measuredSceneEV100 + isoStops - activeComp;

    let finalAp = APERTURES[selectedApertureIdx];
    let finalShutter = SHUTTERS[selectedShutterIdx];
    let actualCamEV = targetCamEV;

    if (camMode === "AUTO") {
        let bestAp = 4.0;
        if (targetCamEV < 8.5) bestAp = 2.0;
        else if (targetCamEV < 10.5) bestAp = 2.8;
        else if (targetCamEV < 12.5) bestAp = 5.6;
        else bestAp = 8.0;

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
    } else if (camMode === "M") {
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
            const angleDeg = (clampedEv / 2.2) * 44;
            document.getElementById("meterNeedleArm").setAttribute("transform", `rotate(${angleDeg.toFixed(1)} 70 52)`);
            const deltaEl = document.getElementById("needleEvDelta");
            deltaEl.textContent = (exposureErrorEV >= 0 ? "+" : "") + exposureErrorEV.toFixed(1) + " EV";
            deltaEl.style.color = Math.abs(exposureErrorEV) <= 0.4 ? "#7ce8a2" : "#ff8f8f";
        }
    }

    const hudAp = document.getElementById("hudAperture");
    const hudSh = document.getElementById("hudShutter");
    const hudSt = document.getElementById("hudStatus");

    hudAp.textContent = `f/${finalAp}`;
    hudSh.textContent = `${finalShutter.label}s`;
    hudAp.className = "vf-seg" + ((camMode === "AV" || camMode === "M") ? " locked" : "");
    hudSh.className = "vf-seg" + ((camMode === "TV" || camMode === "M") ? " locked" : "");

    const fCap = getActiveFlashCapability();
    if (flashActive && fCap.available) {
        hudSt.textContent = `${fCap.label} PRONTO ⚡`;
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

    const vigOpacity = finalAp <= 2.0 ? 0.75 : (finalAp <= 4.0 ? 0.40 : 0.20);
    document.getElementById("vfOpticalVignette").style.opacity = vigOpacity;

    const visualEV = activeComp + Math.max(-4.0, Math.min(2.2, exposureErrorEV));
    const nextFilter = `brightness(${Math.pow(2, visualEV * 0.65).toFixed(2)})`;
    if (nextFilter !== lastCamFilterVal) {
        lastCamFilterVal = nextFilter;
        document.getElementById("camVideo").style.filter = nextFilter;
    }

    return { aperture: finalAp, shutter: finalShutter, exposureErrorEV };
}

function buildSteppedCameraSliders() {
    const apSlider = document.getElementById("apertureSteppedSlider");
    const shSlider = document.getElementById("shutterSteppedSlider");
    const apTicks = document.getElementById("apSteppedTicks");
    const shTicks = document.getElementById("shSteppedTicks");
    if (!apSlider || !shSlider) return;

    apSlider.value = selectedApertureIdx;
    document.getElementById("apDialValue").textContent = `f/${APERTURES[selectedApertureIdx]}`;
    apTicks.innerHTML = "";
    APERTURES.forEach((ap, idx) => {
        const sp = document.createElement("span");
        sp.textContent = (camMode === "M" && idx % 2 === 1) ? "•" : `${ap}`;
        sp.className = idx === selectedApertureIdx ? "active" : "";
        apTicks.appendChild(sp);
    });

    shSlider.value = selectedShutterIdx;
    document.getElementById("shDialValue").textContent = `${SHUTTERS[selectedShutterIdx].label}s`;
    shTicks.innerHTML = "";
    SHUTTERS.forEach((sh, idx) => {
        const sp = document.createElement("span");
        sp.textContent = (camMode === "M" ? idx % 3 === 0 : idx % 2 === 0) ? sh.label : "•";
        sp.className = idx === selectedShutterIdx ? "active" : "";
        shTicks.appendChild(sp);
    });
}

/* =========================================================
   2. CONFIGURAZIONE RULLINO & ARCHIVIO 35MM
   ========================================================= */
async function enterRollsSection() {
    await Promise.race([rollSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 1500))]);
    const rolls = await getAllRollsFromDB();
    const activeShooting = rolls.find(r => r.status === "shooting");
    const activeRewound = rolls.find(r => r.status === "rewound");
    if (activeShooting) {
        currentRoll = activeShooting;
        enterCameraMode();
        return;
    }
    if (activeRewound) {
        currentRoll = activeRewound;
        goToDarkroom();
        return;
    }
    await refreshArchiveList();
    renderLoadView();
    switchView("view-load");
}

function renderLoadView() {
    const grid = document.getElementById("loadFilmGrid");
    if (!grid) return;
    grid.innerHTML = "";
    films.forEach(f => {
        const theme = resolveFilmBrandTheme(f);
        const div = document.createElement("div");
        div.className = "film-option" + (f.id === selectedLoadFilmId ? " selected" : "");
        div.style.setProperty("--brand-color", theme.color);
        const modeTxt = f.mode === "bw" ? "Bianco & Nero"
            : (f.mode === "slide" ? "Diapositiva (E-6)" : "Negativo Colore (C-41)");

        div.innerHTML = `
      <div class="film-canister-strip">
        <span class="film-canister-pill" style="background:${theme.bg}; color:${theme.text};">${theme.brand}</span>
        <span class="film-canister-iso">ISO ${f.iso}</span>
      </div>
      <strong>${f.name}</strong>
      <small>${modeTxt}</small>
    `;
        div.addEventListener("click", () => {
            selectedLoadFilmId = f.id;
            document.getElementById("selectedFilmIso").textContent = "ISO " + f.iso;
            renderLoadView();
        });
        grid.appendChild(div);
    });
    const selF = films.find(x => x.id === selectedLoadFilmId) || films[0];
    if (selF) {
        selectedLoadFilmId = selF.id;
        document.getElementById("selectedFilmIso").textContent = "ISO " + selF.iso;
    }
}

async function refreshArchiveList() {
    const rolls = await getAllRollsFromDB();
    const developed = rolls.filter(r => r.status === "developed").sort((a, b) => b.createdAt - a.createdAt);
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
    developed.forEach(roll => {
        const theme = resolveFilmBrandTheme(roll.film);
        const item = document.createElement("div");
        item.className = "archive-item";
        item.style.borderLeft = `4px solid ${theme.color}`;
        const dateStr = new Date(roll.createdAt).toLocaleDateString("it-IT", { day: "2-digit", month: "short" });
        const pushStr = roll.pushStops === 0 ? "STD" : (roll.pushStops > 0 ? `PUSH +${roll.pushStops}` : `PULL ${roll.pushStops}`);
        const savedC = roll.frames.filter(f => f.savedLocally).length;
        const starC = roll.frames.filter(f => f.starred).length;
        item.innerHTML = `
      <div>
        <strong>${roll.film.name}</strong>
        <small>${roll.frames.length} pose • ${pushStr} • ★ ${starC} • ✓ ${savedC} • ${dateStr}</small>
      </div>
      <span style="color:var(--gold); font-size:12px; font-weight:700;">Tavolo Luminoso →</span>
    `;
        item.addEventListener("click", () => { currentRoll = roll; openContactSheet(); });
        list.appendChild(item);
    });
}

/* =========================================================
   3. FOTOCAMERA 35MM & RIAVVOLGIMENTO
   ========================================================= */
async function startCamera() {
    const localSession = ++cameraSessionSeq;
    const video = document.getElementById("camVideo");
    const fallback = document.getElementById("camFallbackMsg");
    lastFlashUiKey = "";
    try {
        const stream = await openBestCameraStream(facingMode, localSession);
        if (!stream || localSession !== cameraSessionSeq) return;
        video.srcObject = stream;
        video.style.display = "block";
        video.onloadedmetadata = () => syncViewfinderAspectFromVideo("camVideo", "vfFrame");
        video.onresize = () => syncViewfinderAspectFromVideo("camVideo", "vfFrame");
        await withTimeout(video.play(), 1200, undefined);
        syncViewfinderAspectFromVideo("camVideo", "vfFrame");
        if (localSession !== cameraSessionSeq) return;
        fallback.style.display = "none";
        recalculateExposureTriangle();
    } catch (err) {
        if (localSession === cameraSessionSeq) {
            video.style.display = "none";
            fallback.style.display = "flex";
            update35mmFlashUI();
        }
    }
}

function updateCameraHUD() {
    if (!currentRoll) return;
    const theme = resolveFilmBrandTheme(currentRoll.film);
    const canister = document.getElementById("camFilmCanister");
    canister.style.background = theme.bg;
    canister.style.color = theme.text;
    document.getElementById("camFilmBrand").textContent = `${theme.brand} • ${currentRoll.film.iso}`;
    document.getElementById("camFilmBadge").textContent = currentRoll.film.name;

    const cur = String(Math.min(currentRoll.capacity, getEffectiveRollCount())).padStart(2, "0");
    const tot = String(currentRoll.capacity).padStart(2, "0");
    document.getElementById("camCounter").textContent = `${cur} / ${tot}`;

    const isFull = getEffectiveRollCount() >= currentRoll.capacity;
    document.getElementById("rewindEarlyBtn").classList.toggle("pulse-finish", isFull);
    document.getElementById("rollFinishedOverlay").classList.toggle("open", isFull && !isRewinding);
}

function enterCameraMode() {
    isRewinding = false;
    isCapturing = false;
    rollPendingCount = 0;
    camCompEV = 0.0;
    lastCamFilterVal = "";
    lastFlashUiKey = "";
    document.getElementById("camExpSlider").value = 0;
    document.getElementById("camExpVal").textContent = "0.0";
    document.getElementById("rollFinishedOverlay").classList.remove("open");
    document.getElementById("rewindAnimOverlay").classList.remove("open");

    syncThirdsUI();
    setShutterArmedState(false);
    buildSteppedCameraSliders();
    updateCameraHUD();
    switchView("view-camera");
    startCamera();
    sampleLiveSceneEV();
    if (meterInterval) clearInterval(meterInterval);
    meterInterval = setInterval(sampleLiveSceneEV, 400);
}

function enqueueLatentFrame(sourceCanvas, expInfo, usedFlash = false, hardwareFlashFired = false) {
    if (!currentRoll || getEffectiveRollCount() >= currentRoll.capacity) {
        sourceCanvas.width = 0; sourceCanvas.height = 0;
        return Promise.resolve();
    }

    const rollRef = currentRoll;
    const compSnap = camCompEV;
    const modeSnap = camMode;

    rollPendingCount++;
    setShutterArmedState(false);
    updateCameraHUD();

    const job = rollSaveQueue.then(async () => {
        await new Promise(r => setTimeout(r, 70));
        try {
            let encodeCanvas = sourceCanvas;

            if (!usedFlash && expInfo.shutter.sec >= 1 / 15) {
                const ctx = encodeCanvas.getContext("2d");
                const snapCanvas = document.createElement("canvas");
                snapCanvas.width = encodeCanvas.width;
                snapCanvas.height = encodeCanvas.height;
                snapCanvas.getContext("2d").drawImage(encodeCanvas, 0, 0);
                const shakePx = Math.min(22, Math.round(expInfo.shutter.sec * 28));
                ctx.globalAlpha = 0.35;
                ctx.drawImage(snapCanvas, shakePx, Math.round(shakePx * 0.4));
                ctx.globalAlpha = 0.20;
                ctx.drawImage(snapCanvas, -Math.round(shakePx * 0.5), -Math.round(shakePx * 0.3));
                ctx.globalAlpha = 1.0;
                snapCanvas.width = 0; snapCanvas.height = 0;
            }

            const clampedErrEV = Math.max(-5.0, Math.min(2.8, expInfo.exposureErrorEV));
            const flashFillBoost = (usedFlash && hardwareFlashFired)
                ? (modeSnap === "M" ? Math.max(0, -clampedErrEV * 0.5) : 0.05)
                : 0.0;
            const effectiveFrameEV = Math.max(-5.0, Math.min(2.8, (modeSnap === "M" ? 0 : compSnap) + clampedErrEV + flashFillBoost));
            const seed = Math.random();

            const rawBlob = await canvasToBlob(encodeCanvas, "image/jpeg", 0.90);
            encodeCanvas.width = 0; encodeCanvas.height = 0;

            rollRef.frames.push({
                number: rollRef.frames.length + 1,
                exposureEV: effectiveFrameEV,
                aperture: expInfo.aperture,
                shutterLabel: expInfo.shutter.label,
                mode: modeSnap,
                flash: usedFlash && hardwareFlashFired,
                lightingShift: 0.0,
                optics: {
                    flashFalloff: (usedFlash && hardwareFlashFired) ? 0.28 : 0.0
                },
                starred: false,
                savedLocally: false,
                defectSeed: seed,
                defects: createDefaultFrameDefects(seed),
                rawBlob,
                negThumbBlob: null,
                thumbBlob: null
            });

            await saveRollToDB(rollRef);
        } finally {
            rollPendingCount = Math.max(0, rollPendingCount - 1);
            if (currentRoll === rollRef) updateCameraHUD();
        }
    });

    rollSaveQueue = job.catch(() => { });
    return job;
}

async function executeRewindSequence() {
    if (isRewinding || !currentRoll) return;
    getAudioCtx();
    isRewinding = true;
    document.getElementById("rollFinishedOverlay").classList.remove("open");
    const animOverlay = document.getElementById("rewindAnimOverlay");
    const fill = document.getElementById("rewindProgressFill");
    const counterEl = document.getElementById("camCounter");
    fill.style.width = "0%";
    animOverlay.classList.add("open");

    const totalFrames = getEffectiveRollCount();
    const totStr = String(currentRoll.capacity).padStart(2, "0");
    const durationMs = 1200;
    playFilmRewindSound(durationMs / 1000);

    const startTime = performance.now();
    const animPromise = new Promise((resolve) => {
        function step(now) {
            const p = Math.min(1, (now - startTime) / durationMs);
            fill.style.width = `${Math.round(p * 100)}%`;
            const rem = Math.max(0, Math.round(totalFrames * (1 - p)));
            counterEl.textContent = `${String(rem).padStart(2, "0")} / ${totStr}`;
            if (p < 1) requestAnimationFrame(step);
            else resolve();
        }
        requestAnimationFrame(step);
    });

    await Promise.all([animPromise, Promise.race([rollSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 2000))])]);

    animOverlay.classList.remove("open");
    isRewinding = false;
    await goToDarkroom();
}

/* =========================================================
   4. CAMERA OSCURA -> NEGATIVI SUL TAVOLO LUMINOSO
   ========================================================= */
let selectedPushStops = 0;
let devLightLeaks = false;
let devChemStains = false;
let devAgedPaper = false;

function getRollNegativeMode(roll) {
    if (!roll || !roll.film) return 1;
    if (roll.film.mode === "slide") return 0;
    if (roll.film.mode === "bw") return 2;
    return 1;
}

async function goToDarkroom() {
    currentRoll.status = "rewound";
    await saveRollToDB(currentRoll);
    refreshHomeStatus().catch(() => { });
    selectedPushStops = 0;
    devLightLeaks = false;
    devChemStains = false;
    devAgedPaper = false;

    document.querySelectorAll("#pushGrid .push-btn").forEach(b => b.classList.remove("selected"));
    const stdPush = document.querySelector('#pushGrid .push-btn[data-push="0"]');
    if (stdPush) stdPush.classList.add("selected");
    document.getElementById("drToggleLeaks").classList.remove("active");
    document.getElementById("drToggleChem").classList.remove("active");
    document.getElementById("drToggleAged").classList.remove("active");

    document.getElementById("drFilmTitle").textContent = currentRoll.film.name;
    document.getElementById("drFrameSummary").textContent = `${currentRoll.frames.length} fotogrammi latenti pronti per il bagno chimico`;
    document.getElementById("devProgressBox").style.display = "none";
    document.getElementById("startDevelopBtn").style.display = "inline-flex";
    switchView("view-darkroom");
}

/* =========================================================
   5. TAVOLO LUMINOSO NEGATIVI & VISORE CAROSELLO
   ========================================================= */
let activeNegIdx = 0;
let negRenderToken = 0;
let negZoom = 1.0;
let negPanX = 0;
let negPanY = 0;

function updateContactSelectionUI() {
    if (!currentRoll) return;
    const starCount = currentRoll.frames.filter(f => f.starred).length;
    const selBtn = document.getElementById("csSaveSelectedBtn");
    const allBtn = document.getElementById("csSelectAllBtn");
    if (selBtn) selBtn.textContent = `Stampa Selezionate (${starCount})`;
    if (allBtn) {
        const allStarred = currentRoll.frames.length > 0 && starCount === currentRoll.frames.length;
        allBtn.textContent = allStarred ? "☆ Deseleziona" : "★ Tutte";
    }
}

async function openContactSheet() {
    const negMode = getRollNegativeMode(currentRoll);
    document.getElementById("csTitle").textContent = currentRoll.film.name;
    document.getElementById("csSubtitle").textContent = negMode === 0
        ? "Diapositive positive su tavolo luminoso • Tocca per ispezionare"
        : "Negativi sviluppati • Tocca per carosello zoom e stampa";
    document.getElementById("csFilmEdge").textContent = `${currentRoll.film.name.toUpperCase()} • ISO ${currentRoll.film.iso}`;
    const pTxt = currentRoll.pushStops === 0 ? "DEV: STD" : (currentRoll.pushStops > 0 ? `PUSH +${currentRoll.pushStops}` : `PULL ${currentRoll.pushStops}`);
    document.getElementById("csDevEdge").textContent = pTxt;

    const hintEl = document.getElementById("csLightTableHint");
    if (hintEl) {
        if (negMode === 0) {
            hintEl.innerHTML = `<b>Tavolo Luminoso (Diapositiva E-6):</b> questa pellicola è invertita e mostra subito immagini positive trasparenti. Tocca una diapositiva per ispezionarla o passare all'Ingranditore; i tasti <b>Stampa</b> in alto esportano direttamente i file in positivo.`;
        } else if (negMode === 2) {
            hintEl.innerHTML = `<b>Tavolo Luminoso (Negativo B&amp;N):</b> le zone scure del negativo rappresentano le luci brillanti della scena, quelle chiare le ombre. Tocca un negativo per zoomare/scorrere o passare all'Ingranditore; <b>Stampa</b> esporta già in positivo.`;
        } else {
            hintEl.innerHTML = `<b>Tavolo Luminoso (Negativo Colore C-41):</b> la tipica maschera arancione serve a correggere i colori in fase di stampa. Tocca un negativo per zoomare/scorrere o passare all'Ingranditore; <b>Stampa</b> in alto esporta le foto già in positivo!`;
        }
    }

    const grid = document.getElementById("contactGrid");
    grid.innerHTML = "";
    currentRoll.frames.forEach((frame, idx) => {
        const cell = document.createElement("div");
        cell.className = "contact-frame" + (frame.starred ? " starred" : "");

        const img = document.createElement("img");
        const srcObj = frame.negThumbBlob || frame.thumbBlob || frame.thumbDataUrl;
        if (srcObj instanceof Blob) {
            const u = URL.createObjectURL(srcObj);
            img.onload = () => URL.revokeObjectURL(u);
            img.src = u;
        } else {
            img.src = srcObj || "";
        }

        const starBtn = document.createElement("button");
        starBtn.type = "button";
        starBtn.className = "frame-star-btn" + (frame.starred ? " active" : "");
        starBtn.textContent = frame.starred ? "★" : "☆";
        starBtn.title = "Scegli foto";
        starBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            frame.starred = !frame.starred;
            await saveRollToDB(currentRoll);
            openContactSheet();
        });

        cell.appendChild(img);
        cell.appendChild(starBtn);

        if (frame.savedLocally) {
            const badge = document.createElement("span");
            badge.className = "frame-saved-badge";
            badge.textContent = "✓ Salvata";
            cell.appendChild(badge);
        }

        const numStr = String(frame.number).padStart(2, "0") + "A";
        const numSpan = document.createElement("span");
        numSpan.className = "frame-num";
        numSpan.textContent = `${numStr}${frame.flash ? " ⚡" : ""}`;
        cell.appendChild(numSpan);

        if (hasAnyFrameDefect(frame)) {
            const dot = document.createElement("em");
            dot.className = "defect-dot";
            dot.textContent = "●";
            cell.appendChild(dot);
        }

        cell.addEventListener("click", () => openNegativeViewer(idx));
        grid.appendChild(cell);
    });

    updateContactSelectionUI();
    switchView("view-contact");
}

function applyNegativeTransform() {
    const imgEl = document.getElementById("negModalImg");
    const badge = document.getElementById("negZoomBadge");
    const resetBtn = document.getElementById("negModalResetZoomBtn");
    if (!imgEl) return;

    imgEl.style.transform = `translate3d(${negPanX}px, ${negPanY}px, 0) scale(${negZoom.toFixed(3)})`;
    if (badge) badge.textContent = `${negZoom.toFixed(1)}×`;
    if (resetBtn) resetBtn.style.display = negZoom > 1.05 ? "inline-flex" : "none";
}

function resetNegativeZoom() {
    negZoom = 1.0;
    negPanX = 0;
    negPanY = 0;
    applyNegativeTransform();
}

async function renderNegativeSlideAtIdx(idx) {
    if (!currentRoll || !currentRoll.frames[idx]) return;
    activeNegIdx = idx;
    resetNegativeZoom();

    const frame = currentRoll.frames[idx];
    const negMode = getRollNegativeMode(currentRoll);
    const total = currentRoll.frames.length;

    document.getElementById("negModalTitle").textContent = negMode === 0
        ? `Diapositiva #${String(frame.number).padStart(2, "0")} (${idx + 1}/${total})`
        : `Negativo #${String(frame.number).padStart(2, "0")} (${idx + 1}/${total})`;

    const apStr = frame.aperture ? `f/${frame.aperture}` : "f/4";
    const shStr = frame.shutterLabel ? `${frame.shutterLabel}s` : "1/125s";
    document.getElementById("negModalMeta").textContent = `${currentRoll.film.name} • ${apStr} • ${shStr}${frame.flash ? " • ⚡" : ""}`;

    const starBtn = document.getElementById("negModalStarBtn");
    starBtn.textContent = frame.starred ? "★" : "☆";
    starBtn.classList.toggle("btn-gold", !!frame.starred);

    document.getElementById("negPrevBtn").disabled = idx <= 0;
    document.getElementById("negNextBtn").disabled = idx >= total - 1;

    const noteEl = document.getElementById("negDidacticNote");
    if (negMode === 0) {
        noteEl.textContent = "Diapositiva E-6: colori e densità sono già positivi e pronti da osservare sul tavolo luminoso o da stampare su Ilfochrome-inspired.";
    } else if (negMode === 2) {
        noteEl.textContent = "Negativo Bianco & Nero: più argento metallico scuro vedi, più luminosa sarà quell'area nella stampa finale positiva.";
    } else {
        noteEl.textContent = "Maschera arancione C-41: i cieli azzurri appaiono arancioni e le ombre scure risultano quasi trasparenti. Passa alla stampa per invertire i colori.";
    }

    const token = ++negRenderToken;
    const imgEl = document.getElementById("negModalImg");
    const rawImg = await loadImageFromSource(frame.rawBlob || frame.rawDataUrl);
    if (token !== negRenderToken) return;
    const negCanvas = AnalogWebGLEngine.renderFilmPipeline(rawImg, currentRoll.film, frame, currentRoll.pushStops, null, false, 1400, negMode);
    const negBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.90);
    if (token !== negRenderToken) return;
    const u = URL.createObjectURL(negBlob);
    imgEl.onload = () => URL.revokeObjectURL(u);
    imgEl.src = u;
}

async function openNegativeViewer(idx) {
    document.getElementById("negativeModal").classList.add("open");
    ensureBackGuard();
    await renderNegativeSlideAtIdx(idx);
}

function closeNegativeModal() {
    document.getElementById("negativeModal").classList.remove("open");
}

async function exportContactFrames(framesToExport, labelSlug) {
    if (!framesToExport.length) {
        alert("Metti prima la stellina (★) su almeno una foto oppure clicca 'Stampa Tutte (+)'.");
        return;
    }
    const items = [];
    const slug = currentRoll.film.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const defPid = getDefaultPaperIdForFilm(currentRoll.film);

    for (const frame of framesToExport) {
        const img = await loadImageFromSource(frame.rawBlob || frame.rawDataUrl);
        const rendered = AnalogWebGLEngine.renderFilmPipeline(img, currentRoll.film, frame, currentRoll.pushStops, {
            paperId: defPid, time: 12.0, grade: 2.5, cyan: 0, mag: 0, yel: 0,
            burn: 0.08, grainScale: 1.0, paperTexScale: 1.0, enlargerApIdx: 3,
            tonerType: 0, tonerAmount: 0, testStrip: false,
            zoom: 1.0, rotation: 0, panX: 0, panY: 0, border: "none",
            defects: ensureFrameDefects(frame)
        }, false, null, 0);
        const blob = await canvasToBlob(rendered, "image/jpeg", 0.95);
        items.push({ name: `${slug}-f${String(frame.number).padStart(2, "0")}.jpg`, blob });
        frame.savedLocally = true;
    }

    await downloadImagesBatch(items, `analog-photolab-${slug}-${labelSlug}.zip`);
    await saveRollToDB(currentRoll);
    await refreshArchiveList();
    await refreshStorageSummary();
    openContactSheet();
}

/* =========================================================
   6. STAZIONE DI STAMPA / INGRANDITORE DIDATTICO
   ========================================================= */
let activePrintIdx = 0;
let activePrintImg = null;
let activePrintPreviewImg = null;
let printShowOriginal = false;
let activeFrameDirty = false;
let printRafPending = false;
let printInteractivePreview = false;

let activePrintPresetDefaults = {
    time: 12.0, grade: 2.5, cyan: 0, mag: 0, yel: 0, burn: 0.08,
    enlargerApIdx: 3, tonerType: 0, tonerAmount: 0.6,
    zoom: 1.0, rotation: 0, borderThickness: 0.06, grainScale: 1.0, paperTexScale: 1.0
};

let printState = {
    presetId: "lab-std",
    paperId: "kodak-endura",
    time: 12.0,
    enlargerApIdx: 3,
    grade: 2.5,
    cyan: 0,
    mag: 0,
    yel: 0,
    tonerType: 0,
    tonerAmount: 0.6,
    testStrip: false,
    burn: 0.08,
    border: "none",
    borderThickness: 0.06,
    grainScale: 1.0,
    paperTexScale: 1.0,
    zoom: 1.0,
    rotation: 0,
    panX: 0,
    panY: 0,
    defects: createDefaultFrameDefects(0.42)
};

function build35mmPreviewSource(img, maxDim = 1100) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h || (w <= maxDim && h <= maxDim)) return img;
    const sc = Math.min(maxDim / w, maxDim / h);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * sc));
    c.height = Math.max(1, Math.round(h * sc));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c;
}

function layoutPrintPreview() {
    const stage = document.getElementById("printStage");
    const wrap = document.getElementById("printWrapper");
    const printCanvas = document.getElementById("printCanvas");
    if (!stage || !wrap || !printCanvas || !printCanvas.width || !printCanvas.height) return;

    const availW = Math.max(80, stage.clientWidth - 24);
    const availH = Math.max(80, stage.clientHeight - 24);
    const aspect = printCanvas.width / printCanvas.height;

    let pSide = 0, pTop = 0, pBot = 0;
    if (printState.border === "white") {
        const t = printState.borderThickness;
        pSide = t; pTop = t; pBot = t;
    }

    const maxW_byW = availW / (1 + pSide * 2);
    const maxW_byH = availH / ((1 / aspect) + pTop + pBot);
    const dispW = Math.max(40, Math.floor(Math.min(maxW_byW, maxW_byH)));
    const dispH = Math.max(40, Math.floor(dispW / aspect));

    printCanvas.style.width = dispW + "px";
    printCanvas.style.height = dispH + "px";
    wrap.style.padding = `${Math.round(dispW * pTop)}px ${Math.round(dispW * pSide)}px ${Math.round(dispW * pBot)}px ${Math.round(dispW * pSide)}px`;
}

function renderTestStripOverlay() {
    const ov = document.getElementById("testStripOverlay");
    if (!ov) return;
    ov.classList.toggle("visible", !!printState.testStrip);
    if (!printState.testStrip) {
        ov.innerHTML = "";
        return;
    }
    const evs = [-1.0, -0.5, 0.0, 0.5, 1.0];
    ov.innerHTML = evs.map(ev => {
        const sec = (printState.time * Math.pow(2, ev)).toFixed(1);
        return `<div class="test-strip-col"><span class="test-strip-tag">${sec}s</span></div>`;
    }).join("");
}

function renderPrintPresetsAndPapers() {
    const pStrip = document.getElementById("printPresetStrip");
    if (!pStrip) return;
    pStrip.innerHTML = "";
    PRINT_PRESETS.forEach(pr => {
        const chip = document.createElement("div");
        chip.className = "preset-chip" + (printState.presetId === pr.id ? " active" : "");
        chip.innerHTML = `<strong>${pr.name}</strong><small>${pr.sub}</small>`;
        chip.addEventListener("click", () => {
            activePrintPresetDefaults = {
                ...activePrintPresetDefaults,
                time: pr.time, grade: pr.grade, cyan: pr.cyan, mag: pr.mag, yel: pr.yel,
                burn: pr.burn, tonerType: pr.tonerType, tonerAmount: pr.tonerAmount || 0.5
            };
            printState = {
                ...printState,
                presetId: pr.id,
                paperId: pr.paperId,
                time: pr.time,
                grade: pr.grade,
                cyan: pr.cyan,
                mag: pr.mag,
                yel: pr.yel,
                burn: pr.burn,
                border: pr.border,
                tonerType: pr.tonerType,
                tonerAmount: pr.tonerAmount || 0.5
            };
            syncPrintControlsUI();
            schedulePrintPreview(false);
        });
        pStrip.appendChild(chip);
    });

    const bwGroup = document.getElementById("paperGroupBW");
    const colGroup = document.getElementById("paperGroupColor");
    if (!bwGroup || !colGroup) return;
    bwGroup.innerHTML = "";
    colGroup.innerHTML = "";

    PAPER_STOCKS.forEach(pk => {
        const card = document.createElement("div");
        card.className = "paper-card" + (printState.paperId === pk.id ? " active" : "");
        card.innerHTML = `
      <div class="paper-swatch" style="background:${pk.swatch};"></div>
      <div>
        <strong>${pk.name}</strong>
        <small>${pk.desc}</small>
      </div>
    `;
        card.addEventListener("click", () => {
            printState.presetId = "custom";
            printState.paperId = pk.id;
            syncPrintControlsUI();
            schedulePrintPreview(false);
        });
        if (pk.isBW) bwGroup.appendChild(card);
        else colGroup.appendChild(card);
    });
}

function syncPrintControlsUI() {
    renderPrintPresetsAndPapers();

    const paper = PAPER_STOCKS.find(p => p.id === printState.paperId) || PAPER_STOCKS[0];
    const isSlide = currentRoll && currentRoll.film.mode === "slide";
    const frame = currentRoll ? currentRoll.frames[activePrintIdx] : null;

    document.getElementById("prZoomSlider").value = printState.zoom;
    document.getElementById("prZoomVal").textContent = printState.zoom.toFixed(2) + "x";

    document.getElementById("prRotSlider").value = printState.rotation;
    document.getElementById("prRotVal").textContent = Math.round(printState.rotation) + "°";

    document.getElementById("prTimeSlider").value = printState.time;
    document.getElementById("prTimeVal").textContent = printState.time.toFixed(1) + "s";

    document.getElementById("prLensApSlider").value = printState.enlargerApIdx;
    document.getElementById("prLensApVal").textContent = `f/${ENLARGER_APERTURES[printState.enlargerApIdx]}`;

    document.getElementById("prGradeSlider").value = printState.grade;
    document.getElementById("prGradeVal").textContent = "Gr. " + printState.grade.toFixed(1);

    document.getElementById("prCyanSlider").value = printState.cyan;
    document.getElementById("prCyanVal").textContent = (printState.cyan > 0 ? "+" : "") + printState.cyan + " C";

    document.getElementById("prMagSlider").value = printState.mag;
    document.getElementById("prMagVal").textContent = (printState.mag > 0 ? "+" : "") + printState.mag + " M";

    document.getElementById("prYelSlider").value = printState.yel;
    document.getElementById("prYelVal").textContent = (printState.yel > 0 ? "+" : "") + printState.yel + " Y";

    document.getElementById("prTonerSelect").value = String(printState.tonerType || 0);
    document.getElementById("tonerIntRow").style.display = (paper.isBW && printState.tonerType > 0) ? "flex" : "none";
    document.getElementById("prTonerIntSlider").value = printState.tonerAmount;
    document.getElementById("prTonerIntVal").textContent = Math.round(printState.tonerAmount * 100) + "%";

    document.getElementById("prBurnSlider").value = printState.burn;
    document.getElementById("prBurnVal").textContent = Math.round(printState.burn * 100) + "%";

    document.getElementById("prGrainSlider").value = printState.grainScale;
    document.getElementById("prGrainVal").textContent = Math.round(printState.grainScale * 100) + "%";

    document.getElementById("prPaperTexSlider").value = printState.paperTexScale;
    document.getElementById("prPaperTexVal").textContent = Math.round(printState.paperTexScale * 100) + "%";

    document.getElementById("prBorderThickSlider").value = printState.borderThickness;
    document.getElementById("prBorderThickVal").textContent = Math.round(printState.borderThickness * 100) + "%";
    document.getElementById("borderThicknessRow").style.display = printState.border === "white" ? "flex" : "none";

    document.getElementById("bwGradeBlock").style.display = paper.isBW ? "flex" : "none";
    document.getElementById("bwTonerBlock").style.display = paper.isBW ? "flex" : "none";
    document.getElementById("ra4HeadBlock").style.display = paper.isBW ? "none" : "flex";

    const lightBtn = document.getElementById("prLightingShiftBtn");
    if (lightBtn && currentRoll && frame) {
        const isTungstenFilm = (currentRoll.film.temp || 0) <= -0.05;
        lightBtn.style.display = isTungstenFilm ? "inline-flex" : "none";
        const active85B = (frame.lightingShift || 0) > 0.01;
        lightBtn.classList.toggle("btn-gold", active85B);
        lightBtn.classList.toggle("btn-gold-outline", !active85B);
        lightBtn.textContent = active85B
            ? "💡 Luce: Diurna (Filtro 85B ON)"
            : "💡 Luce: Tungsteno (Filtro 85B OFF)";
    }

    const ra4Explain = document.getElementById("ra4PhysicsExplain");
    if (ra4Explain) {
        if (isSlide) {
            ra4Explain.innerHTML = `Stampa diretta da <b>Diapositiva</b> (${paper.name}): i filtri agiscono in modo diretto (+Giallo riscalda in giallo, +Magenta aggiunge magenta, +Ciano raffredda in ciano).`;
        } else {
            ra4Explain.innerHTML = `Nella stampa da <b>negativo colore</b> i filtri agiscono in modo sottrattivo: aggiungere <b>+Giallo (Y)</b> blocca il blu rendendo la stampa più <b>Blu</b>; <b>+Magenta (M)</b> più <b>Verde</b>; <b>+Ciano (C)</b> più <b>Rossa</b>.`;
        }
    }

    const compatHint = document.getElementById("paperCompatibilityHint");
    if (compatHint && currentRoll) {
        if (paper.isBW && currentRoll.film.mode !== "bw") {
            compatHint.innerHTML = `<b>Nota didattica:</b> stai stampando un rullino a colori su carta <b>${paper.name}</b> (gelatina d'argento). Come in una vera camera oscura, il risultato è in <b>Bianco &amp; Nero</b> controllato dal Filtro Grado 00–5.`;
        } else {
            compatHint.innerHTML = `Scegli una carta fotografica reale: le carte <b>B&amp;N</b> usano le curve non-lineari <b>Grado 00–5</b> e viraggi; le carte <b>RA-4 / Positivo Diretto</b> usano la <b>Testa Dicromatica C/M/Y</b>.`;
        }
    }

    const stripBtn = document.getElementById("prTestStripBtn");
    stripBtn.textContent = printState.testStrip
        ? "📏 Provino a Scalare (5 Tempi): ON"
        : "📏 Provino a Scalare (5 Tempi): OFF";
    stripBtn.classList.toggle("btn-gold", !!printState.testStrip);
    stripBtn.classList.toggle("btn-gold-outline", !printState.testStrip);

    const d = printState.defects;
    document.getElementById("boxPrLeaks").classList.toggle("active", d.lightLeak.active);
    document.getElementById("prToggleLeaks").classList.toggle("active", d.lightLeak.active);
    document.getElementById("prLeakInt").value = d.lightLeak.intensity;
    document.getElementById("prLeakIntVal").textContent = Math.round(d.lightLeak.intensity * 100) + "%";

    document.getElementById("boxPrChem").classList.toggle("active", d.chemStain.active);
    document.getElementById("prToggleChem").classList.toggle("active", d.chemStain.active);
    document.getElementById("prChemInt").value = d.chemStain.intensity;
    document.getElementById("prChemIntVal").textContent = Math.round(d.chemStain.intensity * 100) + "%";

    document.getElementById("boxPrAged").classList.toggle("active", d.agedPaper.active);
    document.getElementById("prToggleAgedPaper").classList.toggle("active", d.agedPaper.active);
    document.getElementById("prAgedInt").value = d.agedPaper.intensity;
    document.getElementById("prAgedIntVal").textContent = Math.round(d.agedPaper.intensity * 100) + "%";

    document.getElementById("boxPrScratches").classList.toggle("active", d.scratches.active);
    document.getElementById("prToggleScratches").classList.toggle("active", d.scratches.active);
    document.getElementById("prScratchInt").value = d.scratches.intensity;
    document.getElementById("prScratchIntVal").textContent = Math.round(d.scratches.intensity * 100) + "%";

    const wrap = document.getElementById("printWrapper");
    const effectiveSwatch = (d.agedPaper.active && d.agedPaper.intensity > 0) ? "#e8d6b3" : paper.swatch;
    wrap.style.setProperty("--paper-bg", effectiveSwatch);
    wrap.className = "print-frame-wrapper";
    if (printState.border === "white") wrap.classList.add("border-white");

    document.querySelectorAll("#borderSelector button").forEach(b => {
        b.classList.toggle("btn-gold-outline", b.dataset.border === printState.border);
    });

    renderTestStripOverlay();
    layoutPrintPreview();
}

async function persistCurrentFrameDefects() {
    if (!currentRoll || !currentRoll.frames[activePrintIdx]) return;
    const frame = currentRoll.frames[activePrintIdx];
    frame.defects = JSON.parse(JSON.stringify(printState.defects));
    frame.defectSeed = frame.defects.seed;
    activeFrameDirty = true;
    await saveRollToDB(currentRoll);
}

async function openPrintEnlarger(idx) {
    activePrintIdx = idx;
    activeFrameDirty = false;
    const frame = currentRoll.frames[idx];
    document.getElementById("printFrameTitle").textContent = `Stampa #${String(frame.number).padStart(2, "0")}`;
    const apStr = frame.aperture ? `f/${frame.aperture}` : "f/4";
    const shStr = frame.shutterLabel ? `${frame.shutterLabel}s` : "1/125s";
    const flStr = frame.flash ? " • ⚡" : "";
    document.getElementById("printExifMeta").textContent = `${frame.mode || "AUTO"} • ${apStr} • ${shStr}${flStr}`;

    const frameDef = ensureFrameDefects(frame);

    const defPreset = currentRoll.film.mode === "bw"
        ? PRINT_PRESETS[1]
        : (currentRoll.film.mode === "slide" ? PRINT_PRESETS[3] : PRINT_PRESETS[0]);
    const defPaperId = currentRoll.film.mode === "slide" ? "ilfochrome-classic" : defPreset.paperId;

    activePrintPresetDefaults = {
        time: defPreset.time, grade: defPreset.grade, cyan: 0, mag: 0, yel: 0, burn: defPreset.burn,
        enlargerApIdx: 3, tonerType: defPreset.tonerType, tonerAmount: defPreset.tonerAmount || 0.5,
        zoom: 1.0, rotation: 0, borderThickness: 0.06, grainScale: 1.0, paperTexScale: 1.0
    };

    printState = {
        presetId: currentRoll.film.mode === "slide" ? "custom" : defPreset.id,
        paperId: defPaperId,
        time: defPreset.time,
        enlargerApIdx: 3,
        grade: defPreset.grade,
        cyan: 0,
        mag: 0,
        yel: 0,
        tonerType: defPreset.tonerType,
        tonerAmount: defPreset.tonerAmount || 0.5,
        testStrip: false,
        burn: defPreset.burn,
        border: defPreset.border,
        borderThickness: 0.06,
        grainScale: 1.0,
        paperTexScale: 1.0,
        zoom: 1.0,
        rotation: 0,
        panX: 0,
        panY: 0,
        defects: JSON.parse(JSON.stringify(frameDef))
    };

    activePrintImg = await loadImageFromSource(frame.rawBlob || frame.rawDataUrl);
    activePrintPreviewImg = build35mmPreviewSource(activePrintImg, 1100);
    document.getElementById("printModal").classList.add("open");
    ensureBackGuard();
    updatePrintPreviewNow(false);
    syncPrintControlsUI();
}

async function closePrintModal() {
    const rollRef = currentRoll;
    const idxToUpdate = activePrintIdx;
    const rawToUse = activePrintImg;
    const shouldRefreshThumb = activeFrameDirty && rollRef && rollRef.frames[idxToUpdate] && rawToUse;

    document.getElementById("printModal").classList.remove("open");
    activePrintImg = null;
    activePrintPreviewImg = null;

    if (shouldRefreshThumb) {
        const frame = rollRef.frames[idxToUpdate];
        const negMode = getRollNegativeMode(rollRef);
        const negCanvas = AnalogWebGLEngine.renderFilmPipeline(rawToUse, rollRef.film, frame, rollRef.pushStops, null, false, 480, negMode);
        frame.negThumbBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.84);
        frame.thumbBlob = frame.negThumbBlob;
        await saveRollToDB(rollRef);
        openContactSheet();
    }
}

function updatePrintPreviewNow(isInteractive = false) {
    const src = activePrintPreviewImg || activePrintImg;
    if (!src || !currentRoll) return;
    const frame = currentRoll.frames[activePrintIdx];
    const printCanvas = document.getElementById("printCanvas");
    const maxD = isInteractive ? 820 : 1100;
    AnalogWebGLEngine.renderFilmPipeline(src, currentRoll.film, frame, currentRoll.pushStops, printState, printShowOriginal, maxD, 0, printCanvas);
    layoutPrintPreview();
}

function schedulePrintPreview(isInteractive = false) {
    printInteractivePreview = !!isInteractive;
    if (printRafPending) return;
    printRafPending = true;
    requestAnimationFrame(() => {
        printRafPending = false;
        updatePrintPreviewNow(printInteractivePreview);
    });
}

/* =========================================================
   7. LAB EMULSIONI 35MM (ZERO CARTA + ISO NON DISTRUTTIVO)
   ========================================================= */
let labEditingId = films[0].id;
let labSampleImg = null;
let labShowOriginal = false;
let isoDebounceTimer = null;
let labSnapshotFilms = null;
let labSnapshotSelectedId = null;

function ensureBaseIsoProfile(film) {
    if (film._baseIsoProfile) return film._baseIsoProfile;
    const builtin = DEFAULT_FILMS.find(d => d.id === film.id);
    const ref = builtin || film;
    film._baseIsoProfile = {
        iso: ref.iso || 400,
        grain: ref.grain,
        grainSize: ref.grainSize,
        contrast: ref.contrast,
        toe: ref.toe,
        saturation: ref.saturation,
        bloom: ref.bloom
    };
    return film._baseIsoProfile;
}

function getLabPresetBaseline(film) {
    const builtin = DEFAULT_FILMS.find(d => d.id === film.id);
    if (builtin) return builtin;
    if (film._presetDefaults) return film._presetDefaults;
    return {
        toe: 0.018, shoulder: 0.44, contrast: 0.34, temp: 0.0, tint: 0.0,
        saturation: film.mode === "bw" ? 0.0 : 1.0,
        halation: 0.06, bloom: 0.04, grain: 0.026, grainSize: 1.08
    };
}

function markFilmAsModifiedInLab(film) {
    const isDefault = DEFAULT_FILMS.some(d => d.id === film.id);
    if (isDefault && !film._nameEditedManually && !/\bcustom\b/i.test(film.name)) {
        film.name = film.name.trim() + " Custom";
        populateLabSelect();
    }
}

function buildDefaultLabSampleCanvas() {
    const c = document.createElement("canvas");
    c.width = 540; c.height = 360;
    const ctx = c.getContext("2d");

    const sky = ctx.createLinearGradient(0, 0, 0, 220);
    sky.addColorStop(0, "#1d3557");
    sky.addColorStop(0.55, "#457b9d");
    sky.addColorStop(0.88, "#f4a261");
    sky.addColorStop(1, "#fff6d6");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 540, 220);

    const sun = ctx.createRadialGradient(420, 68, 8, 420, 68, 72);
    sun.addColorStop(0, "#ffffff");
    sun.addColorStop(0.32, "#fff9dc");
    sun.addColorStop(0.7, "rgba(255, 210, 140, 0.35)");
    sun.addColorStop(1, "rgba(255, 210, 140, 0)");
    ctx.fillStyle = sun;
    ctx.fillRect(340, 0, 170, 150);

    const arch = ctx.createLinearGradient(0, 40, 170, 300);
    arch.addColorStop(0, "#0b0b0e");
    arch.addColorStop(1, "#242228");
    ctx.fillStyle = arch;
    ctx.fillRect(0, 40, 130, 260);
    ctx.fillStyle = "#ffe599";
    ctx.fillRect(42, 72, 22, 42);

    const grass = ctx.createLinearGradient(0, 215, 0, 305);
    grass.addColorStop(0, "#3b6e4c");
    grass.addColorStop(1, "#1e3a28");
    ctx.fillStyle = grass;
    ctx.fillRect(130, 215, 410, 90);

    ctx.fillStyle = "#2e353b";
    ctx.beginPath();
    ctx.ellipse(275, 290, 66, 52, 0, Math.PI, 0);
    ctx.fill();

    const skin = ctx.createRadialGradient(264, 150, 10, 275, 165, 58);
    skin.addColorStop(0, "#f5cfb3");
    skin.addColorStop(0.65, "#d8a07a");
    skin.addColorStop(1, "#9a6345");
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(275, 165, 42, 52, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#251a14";
    ctx.beginPath();
    ctx.ellipse(275, 126, 44, 24, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#1f1815";
    ctx.beginPath();
    ctx.arc(259, 160, 4, 0, Math.PI * 2);
    ctx.arc(291, 160, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#b05e52";
    ctx.fillRect(264, 188, 22, 4);

    ctx.fillStyle = "#121215";
    ctx.fillRect(0, 300, 540, 60);
    ["#c93b34", "#d97b29", "#e5c135", "#3d9956", "#3185b8", "#7e4fa3", "#c85b89"].forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(10 + i * 36, 308, 30, 22);
    });
    for (let g = 0; g < 8; g++) {
        const v = Math.round((g / 7) * 255);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(272 + g * 32, 308, 28, 22);
    }
    ctx.fillStyle = "#98938a";
    ctx.font = 'bold 10px "Courier New", monospace';
    ctx.fillText("SKIN • HIGHLIGHT • SHADOW • COLOR & GRAY RAMP", 12, 349);

    return c;
}

function ensureLabSampleImage() {
    if (!labSampleImg) labSampleImg = buildDefaultLabSampleCanvas();
    return labSampleImg;
}

function renderLabPreview() {
    const lm = document.getElementById("labModal");
    if (!lm || !lm.classList.contains("open")) return;
    const f = films.find(x => x.id === labEditingId) || films[0];
    const sample = ensureLabSampleImage();
    const previewCanvas = document.getElementById("labPreviewCanvas");

    AnalogWebGLEngine.renderFilmPipeline(
        sample,
        f,
        { exposureEV: 0, aperture: 2.8, defects: createDefaultFrameDefects(0.5) },
        0,
        null,
        labShowOriginal,
        640,
        0,
        previewCanvas
    );
}

function applyIsoPhysics(film, newIso) {
    const clampedIso = Math.max(12, Math.min(12800, Math.round(newIso)));
    if (clampedIso === film.iso) return;
    const base = ensureBaseIsoProfile(film);
    const stopsFromBase = Math.log2(clampedIso / Math.max(12, base.iso));
    film.iso = clampedIso;
    film.grain = +Math.max(0.006, Math.min(0.095, base.grain * Math.pow(1.36, stopsFromBase))).toFixed(3);
    film.grainSize = +Math.max(0.80, Math.min(2.25, base.grainSize + stopsFromBase * 0.12)).toFixed(2);
    film.contrast = +Math.max(0.08, Math.min(0.82, base.contrast + stopsFromBase * 0.025)).toFixed(2);
    film.toe = +Math.max(0.004, Math.min(0.055, base.toe + (stopsFromBase > 0 ? stopsFromBase * 0.0020 : stopsFromBase * 0.0012))).toFixed(3);
    if (film.mode !== "bw") {
        film.saturation = +Math.max(0.65, Math.min(1.35, base.saturation * Math.pow(0.965, stopsFromBase))).toFixed(2);
    }
    film.bloom = +Math.max(0.0, Math.min(0.65, base.bloom + Math.max(0, stopsFromBase) * 0.012)).toFixed(2);
}

function openLabModal() {
    labSnapshotFilms = JSON.parse(JSON.stringify(films));
    labSnapshotSelectedId = selectedLoadFilmId;
    labEditingId = films.some(f => f.id === selectedLoadFilmId) ? selectedLoadFilmId : films[0].id;

    films.forEach(f => {
        delete f._nameEditedManually;
        if (f.mode === "instant") f.mode = "color";
        ensureBaseIsoProfile(f);
        if (!DEFAULT_FILMS.some(d => d.id === f.id) && !f._presetDefaults) {
            f._presetDefaults = {
                toe: f.toe, shoulder: f.shoulder, contrast: f.contrast,
                temp: f.temp, tint: f.tint, saturation: f.saturation,
                halation: f.halation, bloom: f.bloom, grain: f.grain, grainSize: f.grainSize
            };
        }
    });

    populateLabSelect();
    syncLabForm();
    document.getElementById("labModal").classList.add("open");
    ensureBackGuard();
    renderLabPreview();
}

function closeLabModalCancel() {
    if (labSnapshotFilms) {
        films = JSON.parse(JSON.stringify(labSnapshotFilms));
        selectedLoadFilmId = labSnapshotSelectedId || films[0].id;
    }
    document.getElementById("labModal").classList.remove("open");
    renderLoadView();
}

function populateLabSelect() {
    const sel = document.getElementById("labFilmSelect");
    if (!sel) return;
    sel.innerHTML = "";
    films.forEach(f => {
        const opt = document.createElement("option");
        opt.value = f.id;
        opt.textContent = `${f.name} (ISO ${f.iso})`;
        if (f.id === labEditingId) opt.selected = true;
        sel.appendChild(opt);
    });
}

function syncLabForm() {
    const f = films.find(x => x.id === labEditingId) || films[0];
    document.getElementById("edName").value = f.name;
    document.getElementById("edIso").value = f.iso;
    document.getElementById("edMode").value = f.mode === "instant" ? "color" : f.mode;

    document.querySelectorAll("#labIsoPresets .iso-chip").forEach(ch => {
        ch.classList.toggle("active", parseInt(ch.dataset.iso) === f.iso);
    });

    const theme = resolveFilmBrandTheme(f);
    document.getElementById("labBrandColorChip").style.background = theme.bg;
    document.getElementById("labBrandDetectedLabel").textContent = f.customColor
        ? `Colore personalizzato (${f.customColor})`
        : (theme.isRecognizedBrand ? `Marca rilevata: ${theme.brand}` : `Colore custom automatico (${theme.color})`);
    document.getElementById("edCustomColor").value = theme.color;

    const fields = [
        ["edToe", "vToe", f.toe, v => v.toFixed(3)],
        ["edShoulder", "vShoulder", f.shoulder, v => Math.round(v * 100) + "%"],
        ["edContrast", "vContrast", f.contrast, v => Math.round(v * 100) + "%"],
        ["edTemp", "vTemp", f.temp, v => (v > 0 ? "+" : "") + Math.round(v * 100)],
        ["edTint", "vTint", f.tint, v => (v > 0 ? "+" : "") + Math.round(v * 100)],
        ["edSat", "vSat", f.saturation, v => Math.round(v * 100) + "%"],
        ["edHalation", "vHalation", f.halation, v => Math.round(v * 100) + "%"],
        ["edBloom", "vBloom", f.bloom, v => Math.round(v * 100) + "%"],
        ["edGrain", "vGrain", f.grain, v => Math.round(v * 1000)],
        ["edGrainSize", "vGrainSize", f.grainSize, v => v.toFixed(2) + "x"]
    ];
    fields.forEach(([id, vid, val, fmt]) => {
        document.getElementById(id).value = val;
        document.getElementById(vid).textContent = fmt(val);
    });
    const cleanCopy = { ...f };
    delete cleanCopy._baseIsoProfile;
    delete cleanCopy._nameEditedManually;
    delete cleanCopy._presetDefaults;
    document.getElementById("jsonArea").value = JSON.stringify(cleanCopy, null, 2);
}

function handleIsoChange(newVal) {
    const val = parseInt(newVal);
    if (isNaN(val) || val < 12) return;
    const f = films.find(x => x.id === labEditingId);
    if (val !== f.iso) {
        applyIsoPhysics(f, val);
        markFilmAsModifiedInLab(f);
    }
    populateLabSelect();
    syncLabForm();
    renderLabPreview();
}

/* =========================================================
   8. INIZIALIZZAZIONE EVENT LISTENERS 35MM
   ========================================================= */
function initFilm35mmEventListeners() {
    renderLoadView();

    onId("vfThirdsToggleBtn", "click", () => {
        thirdsVisible = !thirdsVisible;
        localStorage.setItem("analog_lab_thirds_v7", thirdsVisible ? "1" : "0");
        syncThirdsUI();
    });

    // Leva caricamento reattiva istantanea (0ms)
    onId("advanceLeverBtn", "click", () => {
        if (isRewinding || (currentRoll && getEffectiveRollCount() >= currentRoll.capacity)) {
            playLockedShutterTick();
            return;
        }
        if (isShutterArmed) {
            playLockedShutterTick();
            return;
        }
        const leverBtn = document.getElementById("advanceLeverBtn");
        setShutterArmedState(true);
        if (leverBtn) {
            leverBtn.classList.add("cocking");
            setTimeout(() => leverBtn.classList.remove("cocking"), 180);
        }
        playAdvanceLeverSound();
    });

    onId("flashToggleBtn", "click", () => {
        const fCap = getActiveFlashCapability();
        if (mediaStream && !fCap.available) {
            flashActive = false;
            update35mmFlashUI();
            alert("Flash hardware non disponibile dal browser su questa lente posteriore.");
            return;
        }
        flashActive = !flashActive;
        playLockedShutterTick();
        recalculateExposureTriangle();
    });

    onId("apertureSteppedSlider", "input", (e) => {
        selectedApertureIdx = parseInt(e.target.value);
        buildSteppedCameraSliders();
        recalculateExposureTriangle();
    });

    onId("shutterSteppedSlider", "input", (e) => {
        selectedShutterIdx = parseInt(e.target.value);
        buildSteppedCameraSliders();
        recalculateExposureTriangle();
    });

    onId("resetApertureBtn", "click", () => {
        selectedApertureIdx = 3;
        buildSteppedCameraSliders();
        recalculateExposureTriangle();
    });

    onId("resetShutterBtn", "click", () => {
        selectedShutterIdx = 3;
        buildSteppedCameraSliders();
        recalculateExposureTriangle();
    });

    onId("resetCamEvBtn", "click", () => {
        camCompEV = 0.0;
        document.getElementById("camExpSlider").value = 0;
        document.getElementById("camExpVal").textContent = "0.0";
        recalculateExposureTriangle();
    });

    document.querySelectorAll("#camModeSelector .mode-pill").forEach(pill => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#camModeSelector .mode-pill").forEach(p => p.classList.remove("active"));
            pill.classList.add("active");
            camMode = pill.dataset.mode;
            const grid = document.getElementById("waDialsGrid");
            grid.classList.toggle("dual", camMode === "M");
            document.getElementById("apertureDialBox").style.display = (camMode === "AV" || camMode === "M") ? "flex" : "none";
            document.getElementById("shutterDialBox").style.display = (camMode === "TV" || camMode === "M") ? "flex" : "none";
            buildSteppedCameraSliders();
            recalculateExposureTriangle();
        });
    });

    onId("backHomeFromLoadBtn", "click", () => {
        refreshHomeStatus();
        switchView("view-home");
    });

    onId("openLabFromRollsBtn", "click", openLabModal);
    onId("openLabFromLoadBtn", "click", openLabModal);

    document.querySelectorAll("#expCountRow .exp-pill").forEach(pill => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#expCountRow .exp-pill").forEach(p => p.classList.remove("selected"));
            pill.classList.add("selected");
            selectedExposures = parseInt(pill.dataset.count);
        });
    });

    onId("loadRollBtn", "click", async () => {
        getAudioCtx();
        const filmCopy = JSON.parse(JSON.stringify(films.find(f => f.id === selectedLoadFilmId) || films[0]));
        delete filmCopy._baseIsoProfile;
        delete filmCopy._nameEditedManually;
        delete filmCopy._presetDefaults;
        currentRoll = {
            id: "roll-" + Date.now(),
            createdAt: Date.now(),
            film: filmCopy,
            capacity: selectedExposures,
            status: "shooting",
            pushStops: 0,
            devDefects: { lightLeaks: false, chemStains: false, agedPaper: false },
            frames: []
        };
        await saveRollToDB(currentRoll);
        refreshHomeStatus().catch(() => { });
        enterCameraMode();
    });

    onId("camHomeBtn", "click", async () => {
        if (isRewinding) return;
        await stopCamera();
        isCapturing = false;
        await Promise.race([rollSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 1000))]);
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
    });

    onId("camExpSlider", "input", (e) => {
        camCompEV = parseFloat(e.target.value);
        document.getElementById("camExpVal").textContent = (camCompEV > 0 ? "+" : "") + camCompEV.toFixed(1);
        recalculateExposureTriangle();
    });

    onId("switchCamBtn", "click", () => {
        if (isCapturing || isCameraRestarting) return;
        facingMode = facingMode === "environment" ? "user" : "environment";
        startCamera();
    });

    onId("shutterBtn", "click", async () => {
        if (isCapturing || isRewinding) return;
        if (!currentRoll || getEffectiveRollCount() >= currentRoll.capacity) {
            playLockedShutterTick();
            return;
        }
        if (!isShutterArmed) {
            playLockedShutterTick();
            const badge = document.getElementById("vfCockBadge");
            if (badge) {
                badge.style.transform = "scale(1.08)";
                setTimeout(() => { badge.style.transform = "scale(1)"; }, 160);
            }
            return;
        }

        if (isCameraRestarting) await withTimeout(cameraRestartPromise, 1500, null);

        const video = document.getElementById("camVideo");
        if (!mediaStream || !video || video.readyState < 2 || video.videoWidth === 0) {
            alert("Fotocamera live non ancora pronta: attendi un istante o tocca '+ GALLERIA' in basso a sinistra per esporre una foto sul rullino!");
            return;
        }

        const expInfo = recalculateExposureTriangle();
        const fCap = getActiveFlashCapability();
        const useFlash = flashActive && fCap.available;
        const curtain = document.getElementById("shutterCurtain");
        const blinkDuration = Math.min(600, Math.max(95, expInfo.shutter.sec * 1000));
        const targetRatio = video.videoWidth > video.videoHeight ? (4 / 3) : (3 / 4);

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
            setShutterArmedState(false);
            enqueueLatentFrame(capCanvas, expInfo, useFlash, hardwareFlashFired);
        } finally {
            isCapturing = false;
        }
    });

    onId("camGalleryInput", "change", async (e) => {
        if (isRewinding || (currentRoll && getEffectiveRollCount() >= currentRoll.capacity)) {
            e.target.value = "";
            return;
        }
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
            const img = await loadImageFromSource(file);
            const expInfo = recalculateExposureTriangle();
            playShutterSound(expInfo.shutter.sec, false);
            const c = document.createElement("canvas");
            c.width = img.naturalWidth || img.width;
            c.height = img.naturalHeight || img.height;
            c.getContext("2d").drawImage(img, 0, 0);
            await enqueueLatentFrame(c, expInfo, false, false);
        } catch (err) {
            alert("Impossibile caricare l'immagine selezionata.");
        }
    });

    onId("finishRewindBtn", "click", executeRewindSequence);
    onId("rewindEarlyBtn", "click", async () => {
        if (isRewinding || !currentRoll) return;
        const count = getEffectiveRollCount();
        if (count === 0) {
            if (confirm("Nessuna foto scattata. Estrarre il rullino vuoto?")) {
                await Promise.race([rollSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 1000))]);
                await deleteRollFromDB(currentRoll.id);
                currentRoll = null;
                refreshHomeStatus().catch(() => { });
                refreshStorageSummary().catch(() => { });
                switchView("view-load");
            }
            return;
        }
        if (count >= currentRoll.capacity) {
            executeRewindSequence();
            return;
        }
        if (confirm(`Riavvolgere il rullino con ${count} scatti e andare in Camera Oscura?`)) {
            executeRewindSequence();
        }
    });

    // Camera Oscura
    onId("darkroomHomeBtn", "click", () => {
        refreshHomeStatus();
        switchView("view-home");
    });

    document.querySelectorAll("#pushGrid .push-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll("#pushGrid .push-btn").forEach(b => b.classList.remove("selected"));
            btn.classList.add("selected");
            selectedPushStops = parseInt(btn.dataset.push);
        });
    });

    onId("drToggleLeaks", "click", function () { devLightLeaks = !devLightLeaks; this.classList.toggle("active", devLightLeaks); });
    onId("drToggleChem", "click", function () { devChemStains = !devChemStains; this.classList.toggle("active", devChemStains); });
    onId("drToggleAged", "click", function () { devAgedPaper = !devAgedPaper; this.classList.toggle("active", devAgedPaper); });

    onId("startDevelopBtn", "click", async () => {
        document.getElementById("startDevelopBtn").style.display = "none";
        const progBox = document.getElementById("devProgressBox");
        const progFill = document.getElementById("devProgressFill");
        const statusTxt = document.getElementById("devStatusText");
        progBox.style.display = "flex";
        progFill.style.width = "5%";

        currentRoll.pushStops = selectedPushStops;
        currentRoll.devDefects = { lightLeaks: devLightLeaks, chemStains: devChemStains, agedPaper: devAgedPaper };
        const total = currentRoll.frames.length;
        const negMode = getRollNegativeMode(currentRoll);
        let prevHadLeak = false;

        for (let i = 0; i < total; i++) {
            statusTxt.textContent = `Sviluppo chimico fotogramma ${i + 1} di ${total}...`;
            progFill.style.width = `${Math.round(((i + 0.5) / total) * 100)}%`;
            await appWaitPaint();

            const frame = currentRoll.frames[i];
            const fDef = ensureFrameDefects(frame);

            if (devLightLeaks) {
                const leakProb = prevHadLeak ? 0.55 : 0.40;
                const hit = Math.random() < leakProb;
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

            const img = await loadFastThumbnailSource(frame.rawBlob || frame.rawDataUrl, 480);
            const negCanvas = AnalogWebGLEngine.renderFilmPipeline(img, currentRoll.film, frame, currentRoll.pushStops, null, false, 480, negMode);
            if (img && typeof img.close === "function") img.close();
            frame.negThumbBlob = await canvasToBlob(negCanvas, "image/jpeg", 0.84);
            frame.thumbBlob = frame.negThumbBlob;
        }

        progFill.style.width = "100%";
        statusTxt.textContent = "Asciugatura completata!";
        currentRoll.status = "developed";
        await saveRollToDB(currentRoll);
        refreshHomeStatus().catch(() => { });
        refreshStorageSummary().catch(() => { });
        refreshArchiveList().catch(() => { });
        openContactSheet();
    });

    // Tavolo Luminoso & Visore Negativi
    onId("negModalCloseBtn", "click", closeNegativeModal);
    onId("negModalResetZoomBtn", "click", resetNegativeZoom);
    onId("negModalStarBtn", "click", async () => {
        if (!currentRoll || !currentRoll.frames[activeNegIdx]) return;
        const fr = currentRoll.frames[activeNegIdx];
        fr.starred = !fr.starred;
        await saveRollToDB(currentRoll);
        const starBtn = document.getElementById("negModalStarBtn");
        starBtn.textContent = fr.starred ? "★" : "☆";
        starBtn.classList.toggle("btn-gold", !!fr.starred);
        openContactSheet();
    });
    onId("negPrevBtn", "click", () => { if (activeNegIdx > 0) renderNegativeSlideAtIdx(activeNegIdx - 1); });
    onId("negNextBtn", "click", () => {
        if (currentRoll && activeNegIdx < currentRoll.frames.length - 1) renderNegativeSlideAtIdx(activeNegIdx + 1);
    });
    onId("negPrintBtn", "click", () => { closeNegativeModal(); openPrintEnlarger(activeNegIdx); });

    const negStage = document.getElementById("negModalStage");
    let negPointers = new Map();
    let negPinchStartDist = 0;
    let negPinchStartZoom = 1;
    let negSwipeStart = { x: 0, y: 0, panX: 0, panY: 0, moved: false };
    let negLastTapTime = 0;

    if (negStage) {
        negStage.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button")) return;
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

            if (negPointers.size === 1) {
                const dx = e.clientX - negSwipeStart.x;
                const dy = e.clientY - negSwipeStart.y;
                if (Math.hypot(dx, dy) > 8) negSwipeStart.moved = true;

                if (negZoom > 1.05) {
                    const limitX = (negStage.clientWidth * (negZoom - 1)) * 0.5;
                    const limitY = (negStage.clientHeight * (negZoom - 1)) * 0.5;
                    negPanX = Math.max(-limitX, Math.min(limitX, negSwipeStart.panX + dx));
                    negPanY = Math.max(-limitY, Math.min(limitY, negSwipeStart.panY + dy));
                    applyNegativeTransform();
                }
            }
        });

        const handleNegPointerEnd = (e) => {
            if (!negPointers.has(e.pointerId)) return;
            const endPos = negPointers.get(e.pointerId);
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
                    } else {
                        negLastTapTime = now;
                    }
                } else if (negZoom <= 1.05 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    if (dx < 0 && currentRoll && activeNegIdx < currentRoll.frames.length - 1) {
                        renderNegativeSlideAtIdx(activeNegIdx + 1);
                    } else if (dx > 0 && activeNegIdx > 0) {
                        renderNegativeSlideAtIdx(activeNegIdx - 1);
                    }
                }
            }
        };
        negStage.addEventListener("pointerup", handleNegPointerEnd);
        negStage.addEventListener("pointercancel", handleNegPointerEnd);
    }

    onId("csSelectAllBtn", "click", async () => {
        if (!currentRoll) return;
        const allStarred = currentRoll.frames.every(f => f.starred);
        currentRoll.frames.forEach(f => { f.starred = !allStarred; });
        await saveRollToDB(currentRoll);
        openContactSheet();
    });

    onId("csSaveSelectedBtn", "click", async () => {
        if (!currentRoll) return;
        await exportContactFrames(currentRoll.frames.filter(f => f.starred), "scelte");
    });

    onId("csSaveAllBtn", "click", async () => {
        if (!currentRoll) return;
        await exportContactFrames(currentRoll.frames, "tutte");
    });

    onId("csBackArchiveBtn", "click", async () => {
        currentRoll = null;
        await refreshArchiveList();
        renderLoadView();
        switchView("view-load");
    });

    onId("newRollFromCsBtn", "click", () => {
        currentRoll = null;
        refreshArchiveList();
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
    });

    // Ingranditore / Stampa
    window.addEventListener("resize", () => {
        const pm = document.getElementById("printModal");
        if (pm && pm.classList.contains("open")) layoutPrintPreview();
    });

    document.querySelectorAll("#printTabs .print-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll("#printTabs .print-tab").forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".print-tab-body").forEach(b => b.classList.remove("active"));
            tab.classList.add("active");
            const target = document.getElementById(tab.dataset.tab);
            if (target) target.classList.add("active");
        });
    });

    onId("prTestStripBtn", "click", () => {
        printState.testStrip = !printState.testStrip;
        syncPrintControlsUI();
        schedulePrintPreview(false);
    });

    onId("prLightingShiftBtn", "click", async () => {
        if (!currentRoll || !currentRoll.frames[activePrintIdx]) return;
        const frame = currentRoll.frames[activePrintIdx];
        frame.lightingShift = (frame.lightingShift || 0) > 0.01 ? 0.0 : 0.14;
        activeFrameDirty = true;
        await saveRollToDB(currentRoll);
        syncPrintControlsUI();
        schedulePrintPreview(false);
    });

    const rotatePrint90 = () => {
        printState.rotation = (Math.round(printState.rotation) + 90) % 360;
        printState.panX = 0;
        printState.panY = 0;
        schedulePrintPreview(false);
        syncPrintControlsUI();
    };
    onId("prRotate90Btn", "click", rotatePrint90);
    onId("headerRotate90Btn", "click", rotatePrint90);

    onId("prResetGeomBtn", "click", () => {
        printState.zoom = 1.0;
        printState.rotation = 0;
        printState.panX = 0;
        printState.panY = 0;
        schedulePrintPreview(false);
        syncPrintControlsUI();
    });

    onId("prZoomSlider", "input", (e) => {
        printState.zoom = parseFloat(e.target.value);
        const maxPan = Math.max(0, 0.5 * (1 - 1 / printState.zoom));
        printState.panX = Math.max(-maxPan, Math.min(maxPan, printState.panX));
        printState.panY = Math.max(-maxPan, Math.min(maxPan, printState.panY));
        document.getElementById("prZoomVal").textContent = printState.zoom.toFixed(2) + "x";
        schedulePrintPreview(true);
    });
    onId("prZoomSlider", "change", () => schedulePrintPreview(false));

    onId("prRotSlider", "input", (e) => {
        printState.rotation = parseFloat(e.target.value) % 360;
        document.getElementById("prRotVal").textContent = Math.round(printState.rotation) + "°";
        schedulePrintPreview(true);
    });
    onId("prRotSlider", "change", () => schedulePrintPreview(false));

    onId("prLensApSlider", "input", (e) => {
        printState.enlargerApIdx = parseInt(e.target.value);
        syncPrintControlsUI();
        schedulePrintPreview(true);
    });
    onId("prLensApSlider", "change", () => schedulePrintPreview(false));

    onId("prTonerSelect", "change", (e) => {
        printState.tonerType = parseInt(e.target.value);
        if (printState.tonerType > 0 && printState.tonerAmount === 0) printState.tonerAmount = 0.6;
        syncPrintControlsUI();
        schedulePrintPreview(false);
    });

    onId("prTonerIntSlider", "input", (e) => {
        printState.tonerAmount = parseFloat(e.target.value);
        syncPrintControlsUI();
        schedulePrintPreview(true);
    });
    onId("prTonerIntSlider", "change", () => schedulePrintPreview(false));

    onId("prBorderThickSlider", "input", (e) => {
        printState.borderThickness = parseFloat(e.target.value);
        document.getElementById("prBorderThickVal").textContent = Math.round(printState.borderThickness * 100) + "%";
        layoutPrintPreview();
    });

    document.querySelectorAll("[data-reset-print]").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.dataset.resetPrint;
            const defVal = activePrintPresetDefaults[key];
            if (typeof defVal !== "number") return;
            printState[key] = defVal;
            if (key === "zoom" || key === "rotation") { printState.panX = 0; printState.panY = 0; }
            syncPrintControlsUI();
            schedulePrintPreview(false);
        });
    });

    document.querySelectorAll("[data-reset-defect]").forEach(btn => {
        btn.addEventListener("click", async () => {
            const key = btn.dataset.resetDefect;
            printState.defects[key].intensity = 0;
            await persistCurrentFrameDefects();
            syncPrintControlsUI();
            schedulePrintPreview(false);
        });
    });

    [
        ["prTimeSlider", "time"],
        ["prGradeSlider", "grade"],
        ["prCyanSlider", "cyan"],
        ["prMagSlider", "mag"],
        ["prYelSlider", "yel"],
        ["prBurnSlider", "burn"],
        ["prGrainSlider", "grainScale"],
        ["prPaperTexSlider", "paperTexScale"]
    ].forEach(([id, prop]) => {
        onId(id, "input", (e) => {
            printState.presetId = "custom";
            printState[prop] = parseFloat(e.target.value);
            syncPrintControlsUI();
            schedulePrintPreview(true);
        });
        onId(id, "change", () => schedulePrintPreview(false));
    });

    [
        ["prToggleLeaks", "lightLeak"],
        ["prToggleChem", "chemStain"],
        ["prToggleAgedPaper", "agedPaper"],
        ["prToggleScratches", "scratches"]
    ].forEach(([id, key]) => {
        onId(id, "click", async () => {
            printState.defects[key].active = !printState.defects[key].active;
            await persistCurrentFrameDefects();
            syncPrintControlsUI();
            schedulePrintPreview(false);
        });
    });

    [
        ["prLeakInt", "lightLeak"],
        ["prChemInt", "chemStain"],
        ["prAgedInt", "agedPaper"],
        ["prScratchInt", "scratches"]
    ].forEach(([id, key]) => {
        onId(id, "input", async (e) => {
            const val = parseFloat(e.target.value);
            printState.defects[key].intensity = val;
            if (val > 0) printState.defects[key].active = true;
            await persistCurrentFrameDefects();
            syncPrintControlsUI();
            schedulePrintPreview(true);
        });
        onId(id, "change", () => schedulePrintPreview(false));
    });

    onId("rerollDefectsBtn", "click", async () => {
        printState.defects.seed = Math.random();
        await persistCurrentFrameDefects();
        syncPrintControlsUI();
        schedulePrintPreview(false);
    });

    onId("clearFrameDefectsBtn", "click", async () => {
        const d = printState.defects;
        d.lightLeak = { active: false, intensity: 0 };
        d.chemStain = { active: false, intensity: 0 };
        d.agedPaper = { active: false, intensity: 0 };
        d.scratches = { active: false, intensity: 0 };
        await persistCurrentFrameDefects();
        syncPrintControlsUI();
        schedulePrintPreview(false);
    });

    document.querySelectorAll("#borderSelector button").forEach(btn => {
        btn.addEventListener("click", () => {
            printState.presetId = "custom";
            printState.border = btn.dataset.border;
            schedulePrintPreview(false);
            syncPrintControlsUI();
        });
    });

    const pStage = document.getElementById("printStage");
    let stageDrag = { active: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0, holdTimer: null };

    if (pStage) {
        pStage.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            stageDrag.active = true;
            stageDrag.moved = false;
            stageDrag.startX = e.clientX;
            stageDrag.startY = e.clientY;
            stageDrag.startPanX = printState.panX;
            stageDrag.startPanY = printState.panY;

            clearTimeout(stageDrag.holdTimer);
            stageDrag.holdTimer = setTimeout(() => {
                if (stageDrag.active && !stageDrag.moved) {
                    printShowOriginal = true;
                    updatePrintPreviewNow(false);
                }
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
            clearTimeout(stageDrag.holdTimer);
            if (printShowOriginal) {
                printShowOriginal = false;
                schedulePrintPreview(false);
            }
            if (printState.zoom > 1.01 && printCanvas) {
                const dispMin = Math.max(100, Math.min(printCanvas.clientWidth, printCanvas.clientHeight));
                const maxPan = 0.5 * (1 - 1 / printState.zoom) + 0.15;
                printState.panX = Math.max(-maxPan, Math.min(maxPan, stageDrag.startPanX + (dx / dispMin)));
                printState.panY = Math.max(-maxPan, Math.min(maxPan, stageDrag.startPanY - (dy / dispMin)));
                schedulePrintPreview(true);
            }
        }
    });

    const endStagePointer = () => {
        if (!stageDrag.active) return;
        stageDrag.active = false;
        clearTimeout(stageDrag.holdTimer);
        if (printShowOriginal || stageDrag.moved) {
            printShowOriginal = false;
            schedulePrintPreview(false);
        }
    };
    window.addEventListener("pointerup", endStagePointer);
    window.addEventListener("pointercancel", endStagePointer);

    onId("closePrintBtn", "click", closePrintModal);

    onId("downloadPrintBtn", "click", async () => {
        if (!activePrintImg || !currentRoll) return;
        printShowOriginal = false;
        const prevStrip = printState.testStrip;
        printState.testStrip = false;
        const frame = currentRoll.frames[activePrintIdx];

        const fullRendered = AnalogWebGLEngine.renderFilmPipeline(activePrintImg, currentRoll.film, frame, currentRoll.pushStops, printState, false, null, 0);
        const imgW = fullRendered.width;
        const imgH = fullRendered.height;
        const outCanvas = document.createElement("canvas");
        const ctx = outCanvas.getContext("2d");
        const paper = PAPER_STOCKS.find(p => p.id === printState.paperId) || PAPER_STOCKS[0];
        const agedActive = printState.defects.agedPaper.active && printState.defects.agedPaper.intensity > 0;
        const paperBgColor = agedActive ? "#e8d6b3" : paper.swatch;

        if (printState.border === "white") {
            const pad = Math.round(imgW * printState.borderThickness);
            outCanvas.width = imgW + pad * 2;
            outCanvas.height = imgH + pad * 2;
            ctx.fillStyle = paperBgColor;
            ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
            ctx.drawImage(fullRendered, pad, pad);
        } else {
            outCanvas.width = imgW;
            outCanvas.height = imgH;
            ctx.drawImage(fullRendered, 0, 0);
        }

        const outBlob = await canvasToBlob(outCanvas, "image/jpeg", 0.96);
        const slug = currentRoll.film.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        downloadSingleBlob(outBlob, `print-${slug}-f${activePrintIdx + 1}.jpg`);
        outCanvas.width = 0; outCanvas.height = 0;

        printState.testStrip = prevStrip;
        updatePrintPreviewNow(false);

        if (frame) {
            frame.savedLocally = true;
            activeFrameDirty = true;
            await saveRollToDB(currentRoll);
            await refreshStorageSummary();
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
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
            const img = await loadImageFromSource(file);
            const maxD = 800;
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (w > maxD || h > maxD) {
                const r = Math.min(maxD / w, maxD / h);
                w = Math.round(w * r); h = Math.round(h * r);
            }
            const c = document.createElement("canvas");
            c.width = w; c.height = h;
            c.getContext("2d").drawImage(img, 0, 0, w, h);
            labSampleImg = c;
            renderLabPreview();
        } catch (err) { }
    });

    onId("labResetSampleBtn", "click", () => {
        labSampleImg = buildDefaultLabSampleCanvas();
        renderLabPreview();
    });

    onId("labFilmSelect", "change", (e) => {
        labEditingId = e.target.value;
        syncLabForm();
        renderLabPreview();
    });

    document.querySelectorAll("[data-reset-lab]").forEach(btn => {
        btn.addEventListener("click", () => {
            const prop = btn.dataset.resetLab;
            const f = films.find(x => x.id === labEditingId);
            const baseline = getLabPresetBaseline(f);
            if (typeof baseline[prop] === "number") {
                f[prop] = baseline[prop];
                delete f._baseIsoProfile;
                ensureBaseIsoProfile(f);
                syncLabForm();
                renderLabPreview();
            }
        });
    });

    [
        ["edToe", "toe"], ["edShoulder", "shoulder"], ["edContrast", "contrast"],
        ["edTemp", "temp"], ["edTint", "tint"], ["edSat", "saturation"],
        ["edHalation", "halation"], ["edBloom", "bloom"], ["edGrain", "grain"], ["edGrainSize", "grainSize"]
    ].forEach(([id, prop]) => {
        onId(id, "input", (e) => {
            const f = films.find(x => x.id === labEditingId);
            f[prop] = parseFloat(e.target.value);
            f._baseIsoProfile = {
                iso: f.iso, grain: f.grain, grainSize: f.grainSize,
                contrast: f.contrast, toe: f.toe, saturation: f.saturation, bloom: f.bloom
            };
            markFilmAsModifiedInLab(f);
            syncLabForm();
            renderLabPreview();
        });
    });

    onId("edName", "input", (e) => {
        const f = films.find(x => x.id === labEditingId);
        f._nameEditedManually = true;
        f.name = e.target.value || "Custom Film";
        populateLabSelect();
        syncLabForm();
    });

    onId("edIso", "input", (e) => {
        clearTimeout(isoDebounceTimer);
        isoDebounceTimer = setTimeout(() => handleIsoChange(e.target.value), 500);
    });
    onId("edIso", "change", (e) => {
        clearTimeout(isoDebounceTimer);
        handleIsoChange(e.target.value);
    });

    document.querySelectorAll("#labIsoPresets .iso-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            clearTimeout(isoDebounceTimer);
            handleIsoChange(btn.dataset.iso);
        });
    });

    onId("edCustomColor", "input", (e) => {
        const f = films.find(x => x.id === labEditingId);
        f.customColor = e.target.value;
        markFilmAsModifiedInLab(f);
        syncLabForm();
    });

    onId("labResetColorBtn", "click", () => {
        const f = films.find(x => x.id === labEditingId);
        delete f.customColor;
        syncLabForm();
    });

    onId("edMode", "change", (e) => {
        const f = films.find(x => x.id === labEditingId);
        f.mode = e.target.value;
        if (f.mode !== "bw" && f.saturation === 0) f.saturation = 1.0;
        markFilmAsModifiedInLab(f);
        syncLabForm();
        renderLabPreview();
    });

    onId("labNewBtn", "click", () => {
        const base = JSON.parse(JSON.stringify(films.find(x => x.id === labEditingId)));
        base.id = "custom-" + Date.now();
        if (!/\bcustom\b/i.test(base.name)) base.name = base.name + " Custom";
        delete base.customColor;
        delete base._nameEditedManually;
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
        try {
            await navigator.clipboard.writeText(document.getElementById("jsonArea").value);
            alert("Ricetta JSON copiata negli appunti!");
        } catch (e) {
            document.getElementById("jsonArea").select();
            alert("Seleziona e copia il testo JSON qui sopra.");
        }
    });

    onId("importJsonBtn", "click", () => {
        try {
            const parsed = JSON.parse(document.getElementById("jsonArea").value);
            if (!parsed.name || typeof parsed.shoulder !== "number") throw new Error();
            parsed.id = "imp-" + Date.now();
            if (parsed.mode === "instant") parsed.mode = "color";
            parsed._presetDefaults = {
                toe: parsed.toe, shoulder: parsed.shoulder, contrast: parsed.contrast,
                temp: parsed.temp, tint: parsed.tint, saturation: parsed.saturation,
                halation: parsed.halation, bloom: parsed.bloom, grain: parsed.grain, grainSize: parsed.grainSize
            };
            ensureBaseIsoProfile(parsed);
            films.push(parsed);
            labEditingId = parsed.id;
            populateLabSelect();
            syncLabForm();
            renderLabPreview();
            alert("Pellicola importata nel catalogo!");
        } catch (e) {
            alert("JSON non valido.");
        }
    });

    onId("deleteFilmBtn", "click", () => {
        if (films.length <= 1) return alert("Deve restare almeno una pellicola.");
        const target = films.find(x => x.id === labEditingId);
        const label = target ? target.name : "questa pellicola";
        if (!confirm(`Sei sicuro di voler eliminare definitivamente "${label}"?`)) return;

        films = films.filter(x => x.id !== labEditingId);
        labEditingId = films[0].id;
        if (target && selectedLoadFilmId === target.id) selectedLoadFilmId = films[0].id;
        populateLabSelect();
        syncLabForm();
        renderLabPreview();
    });

    onId("cancelLabModalBtn", "click", closeLabModalCancel);

    onId("closeLabModalBtn", "click", () => {
        films.forEach(f => {
            delete f._nameEditedManually;
            delete f._baseIsoProfile;
        });
        saveFilms();
        document.getElementById("labModal").classList.remove("open");
        renderLoadView();
    });
}