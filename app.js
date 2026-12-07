/* =========================================================
   APP.JS — ANALOG LAB v4.0
   Core snellito: IndexedDB, Helper Blob/Immagini/ZIP,
   Backup/Ripristino JSON, Navigazione & Back-Button, Diagnostica
   ========================================================= */

function onId(id, event, handler) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
    return el;
}

function appWaitPaint() {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

/* =========================================================
   1. HELPER BLOB, IMMAGINI & GENERATORE .ZIP
   ========================================================= */
function canvasToBlob(canvas, type = "image/jpeg", quality = 0.92) {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), type, quality);
    });
}

function loadImageFromSource(srcOrBlob) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        let objectUrl = null;
        img.onload = () => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            resolve(img);
        };
        img.onerror = (err) => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            reject(err);
        };
        if (srcOrBlob instanceof Blob) {
            objectUrl = URL.createObjectURL(srcOrBlob);
            img.src = objectUrl;
        } else {
            img.src = srcOrBlob;
        }
    });
}

async function loadFastThumbnailSource(srcOrBlob, maxWidth = 500) {
    if (typeof createImageBitmap === "function" && srcOrBlob instanceof Blob) {
        try {
            return await createImageBitmap(srcOrBlob, { resizeWidth: maxWidth });
        } catch (e) { }
    }
    return await loadImageFromSource(srcOrBlob);
}

function blobToDataUrl(blob) {
    return new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.readAsDataURL(blob);
    });
}

async function dataUrlToBlob(dataUrl) {
    return await (await fetch(dataUrl)).blob();
}

function downloadSingleBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
}

const CRC32_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c >>> 0;
    }
    return t;
})();

function crc32Bytes(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC32_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

async function buildZipBlob(items) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const item of items) {
        const nameBytes = encoder.encode(item.name);
        const dataBytes = new Uint8Array(await item.blob.arrayBuffer());
        const crc = crc32Bytes(dataBytes);

        const lh = new ArrayBuffer(30 + nameBytes.length);
        const lv = new DataView(lh);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true);
        lv.setUint16(10, 0, true);
        lv.setUint16(12, 0, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, dataBytes.length, true);
        lv.setUint32(22, dataBytes.length, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        new Uint8Array(lh, 30).set(nameBytes);

        localParts.push(new Uint8Array(lh), dataBytes);

        const ch = new ArrayBuffer(46 + nameBytes.length);
        const cv = new DataView(ch);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, dataBytes.length, true);
        cv.setUint32(24, dataBytes.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        new Uint8Array(ch, 46).set(nameBytes);

        centralParts.push(new Uint8Array(ch));
        offset += 30 + nameBytes.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, items.length, true);
    ev.setUint16(10, items.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: "application/zip" });
}

async function downloadImagesBatch(items, zipName) {
    if (!items.length) return;
    if (items.length === 1) {
        downloadSingleBlob(items[0].blob, items[0].name);
        return;
    }
    const zipBlob = await buildZipBlob(items);
    downloadSingleBlob(zipBlob, zipName);
}

/* =========================================================
   2. INDEXED-DB & GESTIONE SPAZIO
   ========================================================= */
const DB_NAME = "AnalogCameraDB_v7";
const DB_VERSION = 5;
let db = null;

function initDB() {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("IndexedDB timeout")), 1500);
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const d = e.target.result;
            if (!d.objectStoreNames.contains("rolls")) d.createObjectStore("rolls", { keyPath: "id" });
            if (!d.objectStoreNames.contains("vintageRolls")) d.createObjectStore("vintageRolls", { keyPath: "id" });
            if (!d.objectStoreNames.contains("polaroidShots")) d.createObjectStore("polaroidShots", { keyPath: "id" });
        };
        req.onsuccess = (e) => { clearTimeout(timer); db = e.target.result; resolve(db); };
        req.onerror = (e) => { clearTimeout(timer); reject(e); };
        req.onblocked = () => { clearTimeout(timer); reject(new Error("IndexedDB blocked")); };
    });
}

function saveRollToDB(roll) {
    if (!db || !db.objectStoreNames.contains("rolls")) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        const timer = setTimeout(done, 2500);
        try {
            const tx = db.transaction("rolls", "readwrite");
            tx.objectStore("rolls").put(roll);
            tx.oncomplete = () => { clearTimeout(timer); done(); };
            tx.onerror = () => { clearTimeout(timer); done(); };
            tx.onabort = () => { clearTimeout(timer); done(); };
        } catch (e) {
            clearTimeout(timer);
            done();
        }
    });
}

function getAllRollsFromDB() {
    if (!db || !db.objectStoreNames.contains("rolls")) return Promise.resolve([]);
    return new Promise((resolve) => {
        try {
            const tx = db.transaction("rolls", "readonly");
            const req = tx.objectStore("rolls").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        } catch (e) {
            resolve([]);
        }
    });
}

function deleteRollFromDB(id) {
    if (!db || !db.objectStoreNames.contains("rolls")) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        const timer = setTimeout(done, 2000);
        try {
            const tx = db.transaction("rolls", "readwrite");
            tx.objectStore("rolls").delete(id);
            tx.oncomplete = () => { clearTimeout(timer); done(); };
            tx.onerror = () => { clearTimeout(timer); done(); };
            tx.onabort = () => { clearTimeout(timer); done(); };
        } catch (e) {
            clearTimeout(timer);
            done();
        }
    });
}

function measureItemBytes(val) {
    if (!val) return 0;
    if (val instanceof Blob) return val.size;
    if (typeof val === "string") return val.length;
    return 0;
}

async function refreshStorageSummary() {
    const rolls = await getAllRollsFromDB();
    const vRolls = typeof getAllVintageRollsFromDB === "function" ? await getAllVintageRollsFromDB() : [];
    const pShots = typeof getAllPolaroidShotsFromDB === "function" ? await getAllPolaroidShotsFromDB() : [];
    let bytes = 0;
    let totalFrames = 0;
    let starredCount = 0;
    let savedCount = 0;

    const inspectFrames = (frames = []) => {
        frames.forEach(f => {
            totalFrames++;
            if (f.starred) starredCount++;
            if (f.savedLocally) savedCount++;
            bytes += measureItemBytes(f.rawBlob) + measureItemBytes(f.rawDataUrl)
                + measureItemBytes(f.negThumbBlob)
                + measureItemBytes(f.thumbBlob) + measureItemBytes(f.thumbDataUrl)
                + measureItemBytes(f.developedBlob) + measureItemBytes(f.dataUrl);
        });
    };
    rolls.forEach(r => inspectFrames(r.frames));
    vRolls.forEach(r => inspectFrames(r.frames));

    pShots.forEach(s => {
        totalFrames++;
        if (s.starred) starredCount++;
        if (s.savedLocally) savedCount++;
        bytes += measureItemBytes(s.innerBlob) + measureItemBytes(s.sheetBlob) + measureItemBytes(s.thumbBlob);
    });

    const mb = (bytes / (1024 * 1024)).toFixed(1);
    const badge = document.getElementById("storageUsageBadge");
    const breakdown = document.getElementById("storageBreakdown");
    const quickVal = document.getElementById("homeStorageQuickVal");
    if (badge) badge.textContent = `${mb} MB`;
    if (quickVal) quickVal.textContent = `${mb} MB • Gestisci ⚙️`;
    if (breakdown) {
        breakdown.textContent = `${rolls.length} rullini pellicola • ${pShots.length} Polaroid • ${vRolls.length} Usa & Getta • ${totalFrames} scatti totali (★ ${starredCount}, ✓ ${savedCount})`;
    }
}

/* =========================================================
   3. NAVIGAZIONE HOME, BACK BUTTON & STATO RULLINI
   ========================================================= */
let isHandlingPopstate = false;
let meterInterval = null;

function isAtAppRoot() {
    const anyModalOpen = [
        "printModal",
        "negativeModal",
        "polaroidShareModal",
        "polaroidDetailModal",
        "polaroidPackModal",
        "settingsModal",
        "vintageDetailModal",
        "labModal",
        "diagModal"
    ].some(id => {
        const el = document.getElementById(id);
        return el && el.classList.contains("open");
    });
    if (anyModalOpen) return false;
    const polTray = document.getElementById("polaroidDevTray");
    if (polTray && polTray.classList.contains("open")) return false;
    const home = document.getElementById("view-home");
    return !!(home && home.classList.contains("active"));
}

function ensureBackGuard() {
    if (isHandlingPopstate || isAtAppRoot()) return;
    try {
        if (!window.history.state || !window.history.state.analogGuard) {
            window.history.pushState({ analogGuard: true }, "");
        }
    } catch (e) { }
}

function switchView(viewId) {
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    const target = document.getElementById(viewId);
    if (target) target.classList.add("active");
    if (viewId !== "view-camera" && viewId !== "view-vintage-camera" && viewId !== "view-polaroid") {
        stopCamera();
        if (meterInterval) { clearInterval(meterInterval); meterInterval = null; }
    }
    if (viewId !== "view-home") ensureBackGuard();
}

async function navigateBackOneStep() {
    const isModalOpen = (id) => {
        const el = document.getElementById(id);
        return el && el.classList.contains("open");
    };
    const isViewActive = (id) => {
        const el = document.getElementById(id);
        return el && el.classList.contains("active");
    };

    if (isModalOpen("printModal")) {
        if (typeof closePrintModal === "function") await closePrintModal();
        return;
    }
    if (isModalOpen("negativeModal")) {
        if (typeof closeNegativeModal === "function") closeNegativeModal();
        return;
    }
    if (isModalOpen("polaroidShareModal")) {
        if (typeof closePolaroidShareModal === "function") closePolaroidShareModal();
        else document.getElementById("polaroidShareModal").classList.remove("open");
        return;
    }
    if (isModalOpen("polaroidDetailModal")) {
        if (typeof closePolaroidDetailModal === "function") await closePolaroidDetailModal();
        return;
    }
    if (isModalOpen("polaroidPackModal")) {
        document.getElementById("polaroidPackModal").classList.remove("open");
        return;
    }
    if (isModalOpen("vintageDetailModal")) {
        if (typeof closeVintageDetailModal === "function") await closeVintageDetailModal();
        return;
    }
    if (isModalOpen("labModal")) {
        if (typeof closeLabModalCancel === "function") closeLabModalCancel();
        return;
    }
    if (isModalOpen("diagModal")) {
        closeDiagModal();
        return;
    }
    if (isModalOpen("settingsModal")) {
        document.getElementById("settingsModal").classList.remove("open");
        return;
    }

    if (isViewActive("view-camera")) {
        if (typeof isRewinding !== "undefined" && isRewinding) return;
        await stopCamera();
        if (typeof isCapturing !== "undefined") isCapturing = false;
        if (typeof rollSaveQueue !== "undefined") {
            await Promise.race([rollSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 1000))]);
        }
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
        return;
    }
    if (isViewActive("view-darkroom")) {
        refreshHomeStatus();
        switchView("view-home");
        return;
    }
    if (isViewActive("view-contact")) {
        if (typeof currentRoll !== "undefined") currentRoll = null;
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof renderLoadView === "function") renderLoadView();
        switchView("view-load");
        return;
    }
    if (isViewActive("view-load")) {
        refreshHomeStatus();
        switchView("view-home");
        return;
    }
    if (isViewActive("view-polaroid-gallery")) {
        if (typeof polaroidMultiMode !== "undefined" && polaroidMultiMode && typeof exitPolaroidMultiMode === "function") {
            exitPolaroidMultiMode();
            return;
        }
        if (typeof stopGalleryDevTicker === "function") stopGalleryDevTicker();
        if (typeof polaroidGalleryOrigin !== "undefined" && polaroidGalleryOrigin === "view-polaroid") {
            enterPolaroidMode();
        } else {
            refreshHomeStatus();
            refreshStorageSummary();
            switchView("view-home");
        }
        return;
    }
    if (isViewActive("view-polaroid")) {
        const tray = document.getElementById("polaroidDevTray");
        if (tray && tray.classList.contains("open")) {
            const closeBtn = document.getElementById("polaroidCloseTrayBtn");
            if (closeBtn) closeBtn.click();
            else tray.classList.remove("open");
            return;
        }
        if (typeof polaroidCapturing !== "undefined" && polaroidCapturing) return;
        await stopCamera();
        if (typeof polSaveQueue !== "undefined") {
            await Promise.race([polSaveQueue.catch(() => null), new Promise(r => setTimeout(r, 1000))]);
        }
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
        return;
    }
    if (isViewActive("view-vintage-camera")) {
        if (typeof vintageDeveloping !== "undefined" && vintageDeveloping) return;
        if (typeof vintageCapturing !== "undefined" && vintageCapturing) return;
        await stopCamera();
        if (typeof vintageSaveQueue !== "undefined") {
            await Promise.race([vintageSaveQueue.catch(() => { }), new Promise(r => setTimeout(r, 1000))]);
        }
        if (typeof refreshVintageArchiveList === "function") refreshVintageArchiveList();
        refreshStorageSummary();
        refreshHomeStatus();
        switchView("view-home");
        return;
    }
    if (isViewActive("view-vintage-lab")) {
        if (typeof vintageMultiMode !== "undefined" && vintageMultiMode && typeof exitVintageMultiMode === "function") {
            exitVintageMultiMode();
            return;
        }
        if (typeof currentVintageRoll !== "undefined") currentVintageRoll = null;
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        await refreshStorageSummary();
        refreshHomeStatus();
        switchView("view-disposable-load");
        return;
    }
    if (isViewActive("view-disposable-load")) {
        refreshHomeStatus();
        switchView("view-home");
        return;
    }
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

async function refreshHomeStatus() {
    const rolls = await getAllRollsFromDB();
    const vRolls = typeof getAllVintageRollsFromDB === "function" ? await getAllVintageRollsFromDB() : [];
    const pShots = typeof getAllPolaroidShotsFromDB === "function" ? await getAllPolaroidShotsFromDB() : [];

    const activeRoll = rolls.find(r => r.status === "shooting");
    const rewoundRoll = rolls.find(r => r.status === "rewound");
    const devRolls = rolls.filter(r => r.status === "developed");
    const rCard = document.getElementById("pathRollsBtn");
    const rBadge = document.getElementById("homeRollsStatusBadge");
    const rCta = document.getElementById("homeRollsCta");
    const rArchBtn = document.getElementById("homeRollsArchiveBtn");

    if (rCard && rBadge && rCta) {
        rCard.classList.toggle("has-active-roll", !!(activeRoll || rewoundRoll));
        if (activeRoll) {
            rBadge.classList.add("live");
            rBadge.textContent = `● ${String(activeRoll.frames.length).padStart(2, "0")}/${activeRoll.capacity}`;
            rCta.textContent = `Riprendi ${activeRoll.film.name} →`;
        } else if (rewoundRoll) {
            rBadge.classList.add("live");
            rBadge.textContent = "● Camera Oscura";
            rCta.textContent = "Sviluppa Rullino →";
        } else {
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

    const activeV = vRolls.find(r => r.status === "shooting");
    const devVRolls = vRolls.filter(r => r.status === "developed");
    const dCard = document.getElementById("pathDisposableBtn");
    const dBadge = document.getElementById("homeDisposableStatusBadge");
    const dCta = document.getElementById("homeDisposableCta");
    const dArchBtn = document.getElementById("homeDisposableArchiveBtn");

    if (dCard && dBadge && dCta) {
        dCard.classList.toggle("has-active-roll", !!activeV);
        if (activeV) {
            dBadge.classList.add("live");
            dBadge.textContent = `● ${String(activeV.frames.length).padStart(2, "0")}/${activeV.capacity}`;
            dCta.textContent = "Riprendi Usa & Getta →";
        } else {
            dBadge.classList.remove("live");
            dBadge.textContent = "Pronto";
            dCta.textContent = "Carica Usa & Getta →";
        }
    }
    if (dArchBtn) dArchBtn.textContent = `Archivio (${devVRolls.length})`;
}

/* =========================================================
   4. DIAGNOSTICA DISPOSITIVO & BACKUP/MEMORIA
   ========================================================= */
async function refreshDiagSummary() {
    const isHttps = window.isSecureContext;
    document.getElementById("diagHttps").textContent = isHttps ? "SÌ (Attivo)" : "NO (Locale)";
    document.getElementById("diagWebgl").textContent = `${AnalogWebGLEngine.MAX_TEX} × ${AnalogWebGLEngine.MAX_TEX} px`;

    try {
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
            const devs = await navigator.mediaDevices.enumerateDevices();
            const cams = devs.filter(d => d.kind === "videoinput");
            document.getElementById("diagCams").textContent = `${cams.length} sensori`;
            await analyzeAndPickBestCamera("environment", true);
            const lensEl = document.getElementById("diagBestLens");
            if (lensEl) {
                const best = bestCameraDeviceCache.environment;
                if (best) {
                    const res = (best.maxW && best.maxH) ? ` • ${best.maxW}×${best.maxH}` : "";
                    lensEl.textContent = `${best.label}${res}${best.hasTorch ? " • Torcia OK" : ""}`;
                } else {
                    lensEl.textContent = lastSelectedLensInfo;
                }
            }
        } else {
            document.getElementById("diagCams").textContent = "Non supportato";
        }
    } catch (e) {
        document.getElementById("diagCams").textContent = "N/D";
    }

    try {
        const rolls = await getAllRollsFromDB();
        const vRolls = typeof getAllVintageRollsFromDB === "function" ? await getAllVintageRollsFromDB() : [];
        const pShots = typeof getAllPolaroidShotsFromDB === "function" ? await getAllPolaroidShotsFromDB() : [];
        const totalFrames = rolls.reduce((acc, r) => acc + (r.frames ? r.frames.length : 0), 0)
            + vRolls.reduce((acc, r) => acc + (r.frames ? r.frames.length : 0), 0)
            + pShots.length;
        if (navigator.storage && navigator.storage.estimate) {
            const est = await navigator.storage.estimate();
            const usedMB = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
            document.getElementById("diagMem").textContent = `${usedMB} MB (${totalFrames} scatti)`;
        } else {
            document.getElementById("diagMem").textContent = `${rolls.length + vRolls.length} rullini / ${totalFrames} scatti`;
        }
    } catch (e) {
        document.getElementById("diagMem").textContent = "N/D";
    }
}

function closeDiagModal() {
    document.getElementById("diagModal").classList.remove("open");
}

function initCoreEventListeners() {
    onId("pathPolaroidBtn", "click", () => {
        getAudioCtx();
        if (typeof enterPolaroidMode === "function") enterPolaroidMode();
    });
    onId("homePolaroidGalleryBtn", "click", (e) => {
        e.stopPropagation();
        if (typeof openPolaroidGallery === "function") openPolaroidGallery("view-home");
    });

    onId("pathDisposableBtn", "click", () => {
        getAudioCtx();
        if (typeof enterDisposableSection === "function") enterDisposableSection();
    });
    onId("homeDisposableArchiveBtn", "click", async (e) => {
        e.stopPropagation();
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        switchView("view-disposable-load");
    });

    onId("pathRollsBtn", "click", () => {
        getAudioCtx();
        if (typeof enterRollsSection === "function") enterRollsSection();
    });
    onId("homeRollsArchiveBtn", "click", async (e) => {
        e.stopPropagation();
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof renderLoadView === "function") renderLoadView();
        switchView("view-load");
    });

    const openSettingsModal = async () => {
        await refreshStorageSummary();
        const m = document.getElementById("settingsModal");
        if (m) m.classList.add("open");
        ensureBackGuard();
    };
    onId("openSettingsBtn", "click", openSettingsModal);
    onId("homeStorageQuickBtn", "click", openSettingsModal);
    onId("closeSettingsModalBtn", "click", () => {
        const m = document.getElementById("settingsModal");
        if (m) m.classList.remove("open");
    });

    onId("openDiagBtn", "click", async () => {
        await refreshDiagSummary();
        document.getElementById("diagModal").classList.add("open");
        ensureBackGuard();
    });
    onId("closeDiagBtn", "click", closeDiagModal);

    onId("runDiagTestBtn", "click", async () => {
        const log = document.getElementById("diagLog");
        log.textContent = "1/2 Ricerca lente principale e apertura sensore...";

        try {
            const localSession = ++cameraSessionSeq;
            const stream = await openBestCameraStream("environment", localSession);
            if (!stream) throw new Error("Timeout apertura fotocamera");
            const tempVid = document.createElement("video");
            tempVid.playsInline = true;
            tempVid.muted = true;
            tempVid.srcObject = stream;
            await withTimeout(tempVid.play(), 1200, undefined);
            await new Promise(r => setTimeout(r, 220));

            const sw = tempVid.videoWidth;
            const sh = tempVid.videoHeight;
            const mp = ((sw * sh) / 1000000).toFixed(1);
            document.getElementById("diagSensorRes").textContent = `${sw}×${sh} (${mp} MP)`;

            const track = stream.getVideoTracks()[0];
            const focusRes = await applyHyperfocal1mConstraint(track);
            const focusTxt = focusRes.applied ? "Fuoco manuale 1m–∞ OK" : "Autofocus OS";
            const flashModeTxt = activeCamCaps.hasFlash
                ? "Flash reale (ImageCapture)"
                : (activeCamCaps.hasTorch ? "Torcia LED OK" : "Senza flash posteriore");

            const lensEl = document.getElementById("diagBestLens");
            if (lensEl && track) {
                lensEl.textContent = `${track.label || "Sensore"} • ${sw}×${sh} • ${flashModeTxt}`;
            }

            tempVid.srcObject = null;
            await stopCamera();
            log.textContent = `Sensore OK: ${sw}×${sh}px | ${flashModeTxt} | ${focusTxt}. 2/2 Benchmark GPU WebGL...`;
        } catch (err) {
            document.getElementById("diagSensorRes").textContent = "Bloccato (Serve HTTPS)";
            log.textContent = `Camera non accessibile (${err.name || err.message}). 2/2 Benchmark GPU WebGL...`;
        }

        const testCanvas = document.createElement("canvas");
        testCanvas.width = 2400;
        testCanvas.height = 3200;
        const tCtx = testCanvas.getContext("2d");
        tCtx.fillStyle = "#7ea3b8";
        tCtx.fillRect(0, 0, 2400, 3200);

        const t0 = performance.now();
        AnalogWebGLEngine.renderFilmPipeline(
            testCanvas,
            films[0],
            { exposureEV: 0, aperture: 2.8, defects: createDefaultFrameDefects(0.5) },
            0,
            null,
            false,
            3200,
            0
        );
        const dt = (performance.now() - t0).toFixed(1);
        document.getElementById("diagGpuTime").textContent = `${dt} ms (3200px)`;
        testCanvas.width = 0; testCanvas.height = 0;

        await refreshDiagSummary();
        log.textContent += ` Completato in ${dt} ms!`;
    });

    onId("cleanDiscardsBtn", "click", async () => {
        if (!confirm("Eliminare dal browser tutte le foto NON scelte (☆) e NON ancora salvate in locale? Resteranno solo quelle con ★ o ✓ Salvata.")) return;
        const rolls = await getAllRollsFromDB();
        for (const r of rolls) {
            if (r.status !== "developed") continue;
            r.frames = r.frames.filter(f => f.starred || f.savedLocally);
            if (r.frames.length === 0) await deleteRollFromDB(r.id);
            else await saveRollToDB(r);
        }
        const vRolls = await getAllVintageRollsFromDB();
        for (const vr of vRolls) {
            if (vr.status !== "developed") continue;
            vr.frames = vr.frames.filter(f => f.starred || f.savedLocally);
            if (vr.frames.length === 0) await deleteVintageRollFromDB(vr.id);
            else await saveVintageRollToDB(vr);
        }
        const pShots = await getAllPolaroidShotsFromDB();
        for (const ps of pShots) {
            if (!ps.starred && !ps.savedLocally) await deletePolaroidShotFromDB(ps.id);
        }
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        if (typeof refreshPolaroidGalleryBadge === "function") await refreshPolaroidGalleryBadge();
        await refreshHomeStatus();
        await refreshStorageSummary();
        alert("Pulizia scarti completata! Restano solo le foto scelte (★) e salvate (✓).");
    });

    onId("cleanSavedBtn", "click", async () => {
        if (!confirm("Rimuovere dal browser i file temporanei delle foto già salvate in locale (✓)? I file .jpg già scaricati sul dispositivo resteranno intatti.")) return;
        const rolls = await getAllRollsFromDB();
        for (const r of rolls) {
            if (r.status !== "developed") continue;
            r.frames = r.frames.filter(f => !f.savedLocally);
            if (r.frames.length === 0) await deleteRollFromDB(r.id);
            else await saveRollToDB(r);
        }
        const vRolls = await getAllVintageRollsFromDB();
        for (const vr of vRolls) {
            if (vr.status !== "developed") continue;
            vr.frames = vr.frames.filter(f => !f.savedLocally);
            if (vr.frames.length === 0) await deleteVintageRollFromDB(vr.id);
            else await saveVintageRollToDB(vr);
        }
        const pShots = await getAllPolaroidShotsFromDB();
        for (const ps of pShots) {
            if (ps.savedLocally) await deletePolaroidShotFromDB(ps.id);
        }
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        if (typeof refreshPolaroidGalleryBadge === "function") await refreshPolaroidGalleryBadge();
        await refreshHomeStatus();
        await refreshStorageSummary();
        alert("Spazio liberato! I file .jpg salvati sul dispositivo restano al sicuro.");
    });

    onId("clearAllStorageBtn", "click", async () => {
        if (!confirm("Svuotare TUTTI i rullini, le Polaroid e le foto temporanee dal browser? I preset pellicole e i .jpg già esportati NON verranno toccati.")) return;
        const rolls = await getAllRollsFromDB();
        for (const r of rolls) await deleteRollFromDB(r.id);
        const vRolls = await getAllVintageRollsFromDB();
        for (const vr of vRolls) await deleteVintageRollFromDB(vr.id);
        const pShots = await getAllPolaroidShotsFromDB();
        for (const ps of pShots) await deletePolaroidShotFromDB(ps.id);

        if (typeof currentRoll !== "undefined") currentRoll = null;
        if (typeof currentVintageRoll !== "undefined") currentVintageRoll = null;
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        if (typeof refreshPolaroidGalleryBadge === "function") await refreshPolaroidGalleryBadge();
        await refreshHomeStatus();
        await refreshStorageSummary();
        alert("Memoria temporanea svuotata completamente!");
    });

    onId("exportBackupBtn", "click", async () => {
        const rolls = await getAllRollsFromDB();
        const vRolls = await getAllVintageRollsFromDB();
        const pShots = await getAllPolaroidShotsFromDB();
        if (rolls.length === 0 && vRolls.length === 0 && pShots.length === 0 && films.length === DEFAULT_FILMS.length) {
            alert("Nessun dato salvato in archivio da esportare.");
            return;
        }

        const serializeRoll = async (roll) => {
            const clone = { ...roll, frames: [] };
            for (const f of roll.frames) {
                const fc = { ...f };
                if (fc.rawBlob instanceof Blob) { fc.rawDataUrl = await blobToDataUrl(fc.rawBlob); delete fc.rawBlob; }
                if (fc.negThumbBlob instanceof Blob) { fc.negThumbDataUrl = await blobToDataUrl(fc.negThumbBlob); delete fc.negThumbBlob; }
                if (fc.thumbBlob instanceof Blob) { fc.thumbDataUrl = await blobToDataUrl(fc.thumbBlob); delete fc.thumbBlob; }
                if (fc.developedBlob instanceof Blob) { fc.dataUrl = await blobToDataUrl(fc.developedBlob); delete fc.developedBlob; }
                clone.frames.push(fc);
            }
            return clone;
        };

        const serRolls = [];
        for (const r of rolls) serRolls.push(await serializeRoll(r));
        const serVRolls = [];
        for (const vr of vRolls) serVRolls.push(await serializeRoll(vr));
        const serPShots = [];
        for (const ps of pShots) {
            const pc = { ...ps };
            if (pc.innerBlob instanceof Blob) { pc.innerDataUrl = await blobToDataUrl(pc.innerBlob); delete pc.innerBlob; }
            if (pc.sheetBlob instanceof Blob) { pc.sheetDataUrl = await blobToDataUrl(pc.sheetBlob); delete pc.sheetBlob; }
            if (pc.thumbBlob instanceof Blob) { pc.thumbDataUrl = await blobToDataUrl(pc.thumbBlob); delete pc.thumbBlob; }
            serPShots.push(pc);
        }

        const backupPayload = {
            app: "AnalogPhotoLab", version: "4.0", exportedAt: new Date().toISOString(),
            films, rolls: serRolls, vintageRolls: serVRolls, polaroidShots: serPShots
        };
        const blob = new Blob([JSON.stringify(backupPayload)], { type: "application/json" });
        downloadSingleBlob(blob, `analog-photolab-backup-${new Date().toISOString().slice(0, 10)}.json`);
    });

    onId("importBackupInput", "change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const parsed = JSON.parse(ev.target.result);
                if (!parsed || (!Array.isArray(parsed.rolls) && !Array.isArray(parsed.vintageRolls) && !Array.isArray(parsed.polaroidShots))) {
                    throw new Error("Formato backup non riconosciuto.");
                }
                const hydrateRoll = async (r) => {
                    for (const f of r.frames) {
                        if (f.rawDataUrl && !f.rawBlob) { f.rawBlob = await dataUrlToBlob(f.rawDataUrl); delete f.rawDataUrl; }
                        if (f.negThumbDataUrl && !f.negThumbBlob) { f.negThumbBlob = await dataUrlToBlob(f.negThumbDataUrl); delete f.negThumbDataUrl; }
                        if (f.thumbDataUrl && !f.thumbBlob) { f.thumbBlob = await dataUrlToBlob(f.thumbDataUrl); delete f.thumbDataUrl; }
                        if (f.dataUrl && !f.developedBlob) { f.developedBlob = await dataUrlToBlob(f.dataUrl); delete f.dataUrl; }
                    }
                    return r;
                };

                let count = 0;
                if (Array.isArray(parsed.rolls)) {
                    for (const r of parsed.rolls) {
                        if (r && r.id && r.film && Array.isArray(r.frames)) {
                            await saveRollToDB(await hydrateRoll(r));
                            count++;
                        }
                    }
                }
                if (Array.isArray(parsed.vintageRolls)) {
                    for (const vr of parsed.vintageRolls) {
                        if (vr && vr.id && Array.isArray(vr.frames)) {
                            await saveVintageRollToDB(await hydrateRoll(vr));
                            count++;
                        }
                    }
                }
                if (Array.isArray(parsed.polaroidShots)) {
                    for (const ps of parsed.polaroidShots) {
                        if (ps && ps.id) {
                            if (ps.innerDataUrl && !ps.innerBlob) { ps.innerBlob = await dataUrlToBlob(ps.innerDataUrl); delete ps.innerDataUrl; }
                            if (ps.sheetDataUrl && !ps.sheetBlob) { ps.sheetBlob = await dataUrlToBlob(ps.sheetDataUrl); delete ps.sheetDataUrl; }
                            if (ps.thumbDataUrl && !ps.thumbBlob) { ps.thumbBlob = await dataUrlToBlob(ps.thumbDataUrl); delete ps.thumbDataUrl; }
                            await savePolaroidShotToDB(ps);
                            count++;
                        }
                    }
                }
                if (Array.isArray(parsed.films) && parsed.films.length > 0) {
                    const existingIds = new Set(films.map(f => f.id));
                    parsed.films.forEach(f => {
                        if (f && f.id && f.id !== "polaroid-600" && f.mode !== "instant" && !existingIds.has(f.id)) films.push(f);
                    });
                    saveFilms();
                    if (typeof renderLoadView === "function") renderLoadView();
                }
                if (typeof refreshArchiveList === "function") await refreshArchiveList();
                if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
                if (typeof refreshPolaroidGalleryBadge === "function") await refreshPolaroidGalleryBadge();
                await refreshHomeStatus();
                await refreshStorageSummary();
                alert(`Ripristino completato: ${count} elementi importati!`);
            } catch (err) {
                alert("Errore durante il ripristino del backup: file JSON non valido.");
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    });
}

/* =========================================================
   5. AVVIO UNIFICATO APP
   ========================================================= */
async function bootAnalogLab() {
    syncThirdsUI();
    initCoreEventListeners();

    try {
        if (typeof initFilm35mmEventListeners === "function") initFilm35mmEventListeners();
    } catch (e) { console.error("Errore init 35mm:", e); }

    try {
        if (typeof initPolaroidEventListeners === "function") initPolaroidEventListeners();
    } catch (e) { console.error("Errore init Polaroid:", e); }

    try {
        if (typeof initVintageEventListeners === "function") initVintageEventListeners();
    } catch (e) { console.error("Errore init Usa & Getta:", e); }

    try {
        await initDB();
    } catch (e) {
        console.warn("IndexedDB non disponibile, uso memoria temporanea:", e);
    }

    await refreshStorageSummary();
    await refreshHomeStatus();

    if (db) {
        if (typeof refreshArchiveList === "function") await refreshArchiveList();
        if (typeof refreshVintageArchiveList === "function") await refreshVintageArchiveList();
        if (typeof refreshPolaroidGalleryBadge === "function") await refreshPolaroidGalleryBadge();
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootAnalogLab);
} else {
    bootAnalogLab();
}