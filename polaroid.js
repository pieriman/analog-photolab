/* =========================================================
   POLAROID.JS — ANALOG LAB v4.2
   - Fix completo pOn("click") su tutti i pulsanti Polaroid
   - Messaggio "In corso..." e blocco doppi tocchi su invio WhatsApp
   - Emulsione integrale autonoma (zero contaminazione carte RA-4)
   - Flash onesto per deviceId, multi-selezione & swipe fullscreen
   ========================================================= */

let selectedPolaroidStockId = localStorage.getItem("analog_photolab_pol_stock") || "color-600";
let selectedPolaroidFrameId = localStorage.getItem("analog_photolab_pol_frame") || "classic-white";
let polaroidLdEV = 0.0;
let polaroidFlashEnabled = false;
let polaroidCapturing = false;
let polaroidGalleryOrigin = "view-polaroid";
let memoryPolaroidShots = [];
let activePolaroidDetailId = null;

let polaroidGalleryShotIds = [];
let polaroidMultiMode = false;
let polaroidSelectedIds = new Set();

let activePolaroidShot = null;
let activeDetailInnerImg = null;
let activeDetailPreviewImg = null;
let polDetailDirty = false;
let activeStickerCatId = "analog";
let defaultStickerWhiteBorder = true;
let selectedStickerId = null;

const stickerSpriteCache = new Map();
const twemojiImgCache = new Map();
const analogSvgImgCache = new Map();
const loadedFontsCache = new Set();
const paperGrainTileCache = new Map();

let polEditSaveTimer = null;
let detailRenderPromise = null;
let queuedDetailPreview = false;
let detailPreviewRafPending = false;
let detailDevTicker = null;
let galleryDevTicker = null;

let livePolAnimId = null;
let livePolActiveShot = null;
let livePolForceFinish = null;
let polSaveQueue = Promise.resolve();

function polWaitPaint() {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

function getPolaroidStock(id = selectedPolaroidStockId) {
    return POLAROID_STOCKS.find(s => s.id === id) || POLAROID_STOCKS[0];
}

function getPolaroidFrameStyle(id = selectedPolaroidFrameId) {
    return POLAROID_FRAMES.find(f => f.id === id) || POLAROID_FRAMES[0];
}

function getPolaroidFont(id = "caveat") {
    return POLAROID_FONTS.find(f => f.id === id) || POLAROID_FONTS[0];
}

function ensureShotDefaults(shot) {
    if (!shot.fontId || !POLAROID_FONTS.some(f => f.id === shot.fontId)) shot.fontId = "caveat";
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

function getShotDevProgress(shot) {
    ensureShotDefaults(shot);
    if (shot.devCompleted) return 1.0;
    const dur = shot.devDurationMs || 120000;
    const elapsed = Math.max(0, Date.now() - (shot.devStartedAt || shot.createdAt || Date.now()));
    const boost = Math.min(dur * 0.52, shot.devBoostMs || 0);
    const p = Math.min(1.0, (elapsed + boost) / dur);
    if (p >= 1.0) shot.devCompleted = true;
    return p;
}

function formatDevRemainingStr(shot) {
    const p = getShotDevProgress(shot);
    if (p >= 1.0) return "0:00";
    const dur = shot.devDurationMs || 120000;
    const remSec = Math.max(1, Math.ceil(((1.0 - p) * dur) / 1000));
    const min = Math.floor(remSec / 60);
    const sec = String(remSec % 60).padStart(2, "0");
    return `${min}:${sec}`;
}

function applyWaveBoostToShot(shot, deltaX) {
    ensureShotDefaults(shot);
    if (shot.devCompleted) return false;
    const dur = shot.devDurationMs || 120000;
    const maxBoost = dur * 0.52;
    const add = Math.min(165, Math.abs(deltaX) * 2.6);
    shot.devBoostMs = Math.min(maxBoost, (shot.devBoostMs || 0) + add);
    return true;
}

function buildFastPreviewSource(imgOrCanvas, maxDim = 880) {
    const w = imgOrCanvas.naturalWidth || imgOrCanvas.width;
    const h = imgOrCanvas.naturalHeight || imgOrCanvas.height;
    if (!w || !h) return imgOrCanvas;
    if (w <= maxDim && h <= maxDim) return imgOrCanvas;
    const sc = Math.min(maxDim / w, maxDim / h);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * sc));
    c.height = Math.max(1, Math.round(h * sc));
    c.getContext("2d").drawImage(imgOrCanvas, 0, 0, c.width, c.height);
    return c;
}

function getPaperGrainTile(frameId) {
    if (paperGrainTileCache.has(frameId)) return paperGrainTileCache.get(frameId);
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const gctx = c.getContext("2d");
    gctx.fillStyle = frameId === "matte-ivory" ? "rgba(120, 95, 50, 0.028)" : "rgba(0,0,0,0.014)";
    for (let i = 0; i < 120; i++) {
        const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
        const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
        gctx.fillRect(Math.floor(rx * 128), Math.floor(ry * 128), 2, 2);
    }
    paperGrainTileCache.set(frameId, c);
    return c;
}

function drawDevelopingPhotoRegion(ctx, imgSource, x, y, w, h, progress, isBW = false, srcDrawParams = null) {
    const p = Math.max(0, Math.min(1, progress));
    if (p >= 0.999) {
        if (srcDrawParams) {
            ctx.drawImage(imgSource, srcDrawParams.dx, srcDrawParams.dy, srcDrawParams.dw, srcDrawParams.dh);
        } else {
            ctx.drawImage(imgSource, x, y, w, h);
        }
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
        if (srcDrawParams) {
            ctx.drawImage(imgSource, srcDrawParams.dx, srcDrawParams.dy, srcDrawParams.dw, srcDrawParams.dh);
        } else {
            ctx.drawImage(imgSource, x, y, w, h);
        }

        if (isBW) {
            ctx.globalCompositeOperation = "saturation";
            ctx.globalAlpha = 1.0;
            ctx.fillStyle = "#808080";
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
        grad.addColorStop(0, `rgba(212, 234, 228, ${(veilAlpha * 0.80).toFixed(3)})`);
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

function computePolaroidSheetGeometry(srcImgW, srcImgH, stock, maxSideOverride = null) {
    const imgFracW = 1 - 2 * stock.padSideFrac;
    let totalW = Math.round(srcImgW / imgFracW);
    let totalH = Math.round(totalW / stock.totalRatio);

    const MAX_SIDE = maxSideOverride || 3600;
    const MAX_AREA = maxSideOverride ? (maxSideOverride * maxSideOverride) : 11000000;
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
    return { totalW, totalH, imgW, imgH, padSide, padTop };
}

/* =========================================================
   STICKER LOADER (OFFLINE SVG + TWEMOJI HD CON FALLBACK)
   ========================================================= */
function emojiToTwemojiCode(emoji) {
    const cps = Array.from(emoji).map(c => c.codePointAt(0).toString(16));
    const hasZwj = cps.includes("200d");
    const filtered = hasZwj ? cps : cps.filter(cp => cp !== "fe0f");
    return filtered.join("-");
}

function loadTwemojiImage(emoji) {
    if (twemojiImgCache.has(emoji)) return twemojiImgCache.get(emoji);
    const code = emojiToTwemojiCode(emoji);
    const url = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/svg/${code}.svg`;
    const p = new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        const timer = setTimeout(() => resolve(null), 2200);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); resolve(null); };
        img.src = url;
    });
    twemojiImgCache.set(emoji, p);
    return p;
}

function loadAnalogSvgImage(svgId) {
    if (analogSvgImgCache.has(svgId)) return analogSvgImgCache.get(svgId);
    const item = ANALOG_SVG_STICKERS.find(s => s.id === svgId);
    if (!item) return Promise.resolve(null);
    const p = new Promise((resolve) => {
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

async function getStickerSpriteCanvas(sticker) {
    const key = `${sticker.type}:${sticker.value}:${sticker.whiteBorder ? "B1" : "B0"}`;
    if (stickerSpriteCache.has(key)) return stickerSpriteCache.get(key);

    const SIZE = 256;
    const PAD = 30;
    const innerSize = SIZE - PAD * 2;

    const iconCanvas = document.createElement("canvas");
    iconCanvas.width = SIZE;
    iconCanvas.height = SIZE;
    const iCtx = iconCanvas.getContext("2d");

    let loadedImg = null;
    if (sticker.type === "analog") {
        loadedImg = await loadAnalogSvgImage(sticker.value);
    } else {
        loadedImg = await loadTwemojiImage(sticker.value);
    }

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
    const oCtx = outCanvas.getContext("2d");

    if (sticker.whiteBorder) {
        const borderMask = document.createElement("canvas");
        borderMask.width = SIZE;
        borderMask.height = SIZE;
        const bCtx = borderMask.getContext("2d");

        const rOuter = 16;
        const rInner = 8;
        const steps = 16;
        for (let i = 0; i < steps; i++) {
            const ang = (i / steps) * Math.PI * 2;
            bCtx.drawImage(iconCanvas, Math.cos(ang) * rOuter, Math.sin(ang) * rOuter);
            bCtx.drawImage(iconCanvas, Math.cos(ang) * rInner, Math.sin(ang) * rInner);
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

    if (sticker.type !== "analog" || !String(sticker.value).startsWith("washi-")) {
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

    stickerSpriteCache.set(key, outCanvas);
    return outCanvas;
}

/* =========================================================
   FONT LOADER & RENDERING FOGLIO POLAROID (DEDICA + STICKER)
   ========================================================= */
async function ensureFontLoadedForCanvas(fontObj) {
    if (loadedFontsCache.has(fontObj.id)) return;
    if (!document.fonts || typeof document.fonts.load !== "function") return;
    try {
        await Promise.race([
            document.fonts.load(`${fontObj.weight} 48px "${fontObj.family}"`),
            new Promise(r => setTimeout(r, 900))
        ]);
        loadedFontsCache.add(fontObj.id);
    } catch (e) { }
}

async function renderPolaroidSheetCanvas(innerImgOrCanvas, stock, frameStyle, opts = {}) {
    const {
        caption = "",
        fontId = "caveat",
        inkColor = null,
        stickers = [],
        maxSideOverride = null,
        selectedStickerIdForUi = null,
        devProgress = 1.0
    } = opts;

    const srcW = innerImgOrCanvas.naturalWidth || innerImgOrCanvas.width;
    const srcH = innerImgOrCanvas.naturalHeight || innerImgOrCanvas.height;
    const geo = computePolaroidSheetGeometry(srcW, srcH, stock, maxSideOverride);

    const outCanvas = document.createElement("canvas");
    outCanvas.width = geo.totalW;
    outCanvas.height = geo.totalH;
    const ctx = outCanvas.getContext("2d");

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

    const x = geo.padSide;
    const y = geo.padTop;
    const w = geo.imgW;
    const h = geo.imgH;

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

    const scale = Math.max(w / srcW, h / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = x + (w - drawW) / 2;
    const dy = y + (h - drawH) / 2;

    drawDevelopingPhotoRegion(ctx, innerImgOrCanvas, x, y, w, h, devProgress, stock.film.mode === "bw", {
        dx, dy, dw: drawW, dh: drawH
    });

    const bleedAmt = (stock.optics && stock.optics.edgeBleed) ? stock.optics.edgeBleed : 0.12;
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

    if (Array.isArray(stickers) && stickers.length > 0) {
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
                ctx.save();
                ctx.translate(sx, sy);
                ctx.rotate(rot);
                ctx.strokeStyle = "#e63946";
                ctx.lineWidth = Math.max(2, geo.totalW * 0.004);
                ctx.setLineDash([8, 6]);
                ctx.strokeRect(-stSize * 0.46, -stSize * 0.46, stSize * 0.92, stSize * 0.92);
                ctx.restore();
            }
        }
    }

    return { canvas: outCanvas, width: geo.totalW, height: geo.totalH };
}

async function renderPolaroidFinalSheetBlob(innerImgOrCanvas, stock, frameStyle, captionOrOpts = "") {
    const opts = typeof captionOrOpts === "string"
        ? { caption: captionOrOpts }
        : (captionOrOpts || {});
    const res = await renderPolaroidSheetCanvas(innerImgOrCanvas, stock, frameStyle, { ...opts, devProgress: 1.0 });
    const outBlob = await canvasToBlob(res.canvas, "image/jpeg", 0.95);
    res.canvas.width = 0;
    res.canvas.height = 0;
    return { blob: outBlob, width: res.width, height: res.height };
}

/* =========================================================
   GENERATORE PDF ZERO-DIPENDENZE (STREAM JPEG NATIVO 100%)
   ========================================================= */
async function buildSingleImagePdfBlob(jpegBlob, imgW, imgH) {
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const ptW = +(Math.max(100, (imgW * 72) / 300)).toFixed(2);
    const ptH = +(Math.max(100, (imgH * 72) / 300)).toFixed(2);
    const enc = new TextEncoder();

    const chunks = [];
    let byteLen = 0;
    const offsets = [0];

    const pushBytes = (u8) => {
        chunks.push(u8);
        byteLen += u8.length;
    };
    const pushStr = (s) => pushBytes(enc.encode(s));

    pushStr("%PDF-1.4\n");
    pushBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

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
    for (let i = 1; i < offsets.length; i++) {
        xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    pushStr(xref);

    return new Blob(chunks, { type: "application/pdf" });
}

/* =========================================================
   PERSISTENZA INDEXED-DB
   ========================================================= */
function savePolaroidShotToDB(shot) {
    const idx = memoryPolaroidShots.findIndex(s => s.id === shot.id);
    if (idx >= 0) memoryPolaroidShots[idx] = shot;
    else memoryPolaroidShots.unshift(shot);

    if (!db || !db.objectStoreNames.contains("polaroidShots")) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        const timer = setTimeout(done, 2500);
        try {
            const tx = db.transaction("polaroidShots", "readwrite");
            tx.objectStore("polaroidShots").put(shot);
            tx.oncomplete = () => { clearTimeout(timer); done(); };
            tx.onerror = () => { clearTimeout(timer); done(); };
            tx.onabort = () => { clearTimeout(timer); done(); };
        } catch (e) {
            clearTimeout(timer);
            done();
        }
    });
}

function getAllPolaroidShotsFromDB() {
    if (!db || !db.objectStoreNames.contains("polaroidShots")) {
        return Promise.resolve([...memoryPolaroidShots]);
    }
    return new Promise((resolve) => {
        try {
            const tx = db.transaction("polaroidShots", "readonly");
            const req = tx.objectStore("polaroidShots").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([...memoryPolaroidShots]);
        } catch (e) {
            resolve([...memoryPolaroidShots]);
        }
    });
}

function deletePolaroidShotFromDB(id) {
    memoryPolaroidShots = memoryPolaroidShots.filter(s => s.id !== id);
    if (!db || !db.objectStoreNames.contains("polaroidShots")) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        const timer = setTimeout(done, 2000);
        try {
            const tx = db.transaction("polaroidShots", "readwrite");
            tx.objectStore("polaroidShots").delete(id);
            tx.oncomplete = () => { clearTimeout(timer); done(); };
            tx.onerror = () => { clearTimeout(timer); done(); };
            tx.onabort = () => { clearTimeout(timer); done(); };
        } catch (e) {
            clearTimeout(timer);
            done();
        }
    });
}

/* =========================================================
   SUONI & FOTOCAMERA POLAROID ONESTEP
   ========================================================= */
function playPolaroidEjectSound(withFlash = false) {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;

        const clickOsc = ctx.createOscillator();
        const clickGain = ctx.createGain();
        clickOsc.type = "triangle";
        clickOsc.frequency.setValueAtTime(1150, now);
        clickOsc.frequency.exponentialRampToValueAtTime(240, now + 0.04);
        clickGain.gain.setValueAtTime(0.42, now);
        clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        clickOsc.connect(clickGain); clickGain.connect(ctx.destination);
        clickOsc.start(now); clickOsc.stop(now + 0.05);

        if (withFlash) {
            const fOsc = ctx.createOscillator();
            const fGain = ctx.createGain();
            fOsc.type = "sine";
            fOsc.frequency.setValueAtTime(3100, now);
            fOsc.frequency.exponentialRampToValueAtTime(700, now + 0.032);
            fGain.gain.setValueAtTime(0.24, now);
            fGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
            fOsc.connect(fGain); fGain.connect(ctx.destination);
            fOsc.start(now); fOsc.stop(now + 0.04);
        }

        const motorOsc = ctx.createOscillator();
        const lfoOsc = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const motorGain = ctx.createGain();

        motorOsc.type = "sawtooth";
        motorOsc.frequency.setValueAtTime(145, now + 0.08);
        motorOsc.frequency.linearRampToValueAtTime(175, now + 0.35);
        motorOsc.frequency.linearRampToValueAtTime(135, now + 0.78);

        lfoOsc.type = "sine";
        lfoOsc.frequency.setValueAtTime(34, now + 0.08);
        lfoGain.gain.setValueAtTime(28, now + 0.08);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(motorOsc.frequency);

        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 540;
        bp.Q.value = 1.4;

        motorGain.gain.setValueAtTime(0.001, now + 0.07);
        motorGain.gain.linearRampToValueAtTime(0.24, now + 0.14);
        motorGain.gain.setValueAtTime(0.22, now + 0.65);
        motorGain.gain.exponentialRampToValueAtTime(0.001, now + 0.80);

        motorOsc.connect(bp);
        bp.connect(motorGain);
        motorGain.connect(ctx.destination);

        motorOsc.start(now + 0.08);
        lfoOsc.start(now + 0.08);
        motorOsc.stop(now + 0.82);
        lfoOsc.stop(now + 0.82);
    } catch (e) { }
}

async function refreshPolaroidGalleryBadge() {
    const shots = (await getAllPolaroidShotsFromDB()).sort((a, b) => b.createdAt - a.createdAt);
    polaroidGalleryShotIds = shots.map(s => s.id);
    const pocketBadge = document.getElementById("polaroidPocketBadge");
    const counterDigit = document.getElementById("polaroidCounterDigit");
    const pocketThumb = document.getElementById("polaroidPocketThumb");
    const emptyIco = document.getElementById("polaroidPocketEmptyIco");

    if (pocketBadge) pocketBadge.textContent = String(shots.length);
    if (counterDigit) counterDigit.textContent = String(shots.length).padStart(2, "0");

    if (pocketThumb && emptyIco) {
        const latest = shots[0];
        const srcObj = latest ? (latest.thumbBlob || latest.sheetBlob) : null;
        if (srcObj instanceof Blob && (!latest || getShotDevProgress(latest) >= 0.35)) {
            const u = URL.createObjectURL(srcObj);
            pocketThumb.onload = () => URL.revokeObjectURL(u);
            pocketThumb.src = u;
            pocketThumb.style.display = "block";
            emptyIco.style.display = "none";
        } else {
            pocketThumb.style.display = "none";
            emptyIco.style.display = "block";
        }
    }
    if (typeof refreshHomeStatus === "function") refreshHomeStatus();
}

function updatePolaroidUI() {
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
    if (ldVal) ldVal.textContent = (polaroidLdEV > 0 ? "+" : "") + polaroidLdEV.toFixed(1);

    const flashBtn = document.getElementById("polaroidFlashBtn");
    if (flashBtn) {
        const fCap = getActiveFlashCapability();
        if (!fCap.available && polaroidFlashEnabled) polaroidFlashEnabled = false;
        flashBtn.classList.toggle("active", polaroidFlashEnabled && fCap.available);
        flashBtn.disabled = !fCap.available && !!mediaStream;
        if (mediaStream && !fCap.available) {
            flashBtn.textContent = "⚡ N/D";
            flashBtn.title = "Flash non supportato dal browser su questa lente";
        } else if (!polaroidFlashEnabled) {
            flashBtn.textContent = "⚡ OFF";
        } else {
            flashBtn.textContent = `⚡ ${fCap.label}`;
        }
    }

    const stockStrip = document.getElementById("polaroidStockStrip");
    if (stockStrip) {
        stockStrip.innerHTML = "";
        POLAROID_STOCKS.forEach(s => {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "pol-stock-card" + (s.id === stock.id ? " active" : "");
            chip.innerHTML = `
              <div class="pol-stock-mini-icon">
                <div class="pol-stock-mini-win ${s.format === "round" ? "round" : ""}" style="background:${s.previewGrad};"></div>
              </div>
              <div style="min-width:0;">
                <strong>${s.name}</strong>
                <small>${s.desc}</small>
              </div>
            `;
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
        POLAROID_FRAMES.forEach(fr => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pol-frame-card" + (fr.id === frameStyle.id ? " active" : "");
            btn.innerHTML = `
              <div class="pol-frame-swatch" style="background:${fr.bg};">
                <div class="pol-frame-swatch-in"></div>
              </div>
              <span>${fr.name}</span>
            `;
            btn.addEventListener("click", () => {
                selectedPolaroidFrameId = fr.id;
                localStorage.setItem("analog_photolab_pol_frame", fr.id);
                updatePolaroidUI();
            });
            frameStrip.appendChild(btn);
        });
    }
}

async function startPolaroidCameraStream() {
    const localSession = ++cameraSessionSeq;
    const video = document.getElementById("polaroidVideo");
    const fallback = document.getElementById("polaroidFallbackMsg");

    try {
        const stream = await openBestCameraStream(facingMode, localSession);
        if (!stream || localSession !== cameraSessionSeq) return;
        if (video) {
            video.srcObject = stream;
            video.style.display = "block";
            await withTimeout(video.play(), 1200, undefined);
        }
        if (localSession !== cameraSessionSeq) return;
        if (fallback) fallback.style.display = "none";
        updatePolaroidUI();
    } catch (err) {
        if (localSession === cameraSessionSeq) {
            if (video) video.style.display = "none";
            if (fallback) fallback.style.display = "flex";
            updatePolaroidUI();
        }
    }
}

function stopGalleryDevTicker() {
    if (galleryDevTicker) {
        clearInterval(galleryDevTicker);
        galleryDevTicker = null;
    }
}

function enterPolaroidMode() {
    stopGalleryDevTicker();
    polaroidCapturing = false;
    syncThirdsUI();
    const tray = document.getElementById("polaroidDevTray");
    if (tray) tray.classList.remove("open");
    updatePolaroidUI();
    refreshPolaroidGalleryBadge();
    switchView("view-polaroid");
    startPolaroidCameraStream();
}

function buildPolaroidFastPreview(sourceCanvas, stock) {
    const pCanvas = document.createElement("canvas");
    const w = 340;
    const h = Math.round(w / stock.imgRatio);
    pCanvas.width = w;
    pCanvas.height = h;
    const pCtx = pCanvas.getContext("2d");
    pCtx.drawImage(sourceCanvas, 0, 0, w, h);

    if (stock.film && stock.film.mode === "bw") {
        const imgData = pCtx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
            const lum = Math.round(d[i] * 0.30 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
            d[i] = Math.min(255, Math.round(lum * 1.02));
            d[i + 1] = lum;
            d[i + 2] = Math.round(lum * 0.96);
        }
        pCtx.putImageData(imgData, 0, 0);
    }
    return pCanvas;
}

function startLivePolaroidDevelopment(previewImgOrCanvas, stock, frameStyle, pendingShotPromise, devStartedAtMs) {
    if (livePolAnimId) cancelAnimationFrame(livePolAnimId);
    livePolActiveShot = null;
    let activePreview = previewImgOrCanvas;
    let devFinished = false;
    const devDurationMs = (stock.devSeconds || 120) * 1000;
    let localBoostMs = 0;

    const tray = document.getElementById("polaroidDevTray");
    const card = document.getElementById("polaroidEjectCard");
    const cardFrame = document.getElementById("polaroidEjectFrame");
    const canvas = document.getElementById("polaroidLiveCanvas");
    const chin = document.getElementById("polaroidEjectChin");
    const statusTxt = document.getElementById("polaroidDevStatusTxt");
    const skipBtn = document.getElementById("polaroidSkipDevBtn");
    const openBtn = document.getElementById("polaroidOpenEjectedBtn");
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
        closeTrayBtn.textContent = "Salva in Galleria ✕";
    }

    canvas.width = 340;
    canvas.height = Math.round(340 / stock.imgRatio);
    canvas.style.width = "";
    canvas.style.height = "auto";
    canvas.style.aspectRatio = String(stock.imgRatio);
    canvas.style.borderRadius = stock.format === "round" ? "50%" : "0px";

    tray.classList.add("open");
    card.classList.remove("ejected");
    requestAnimationFrame(() => {
        requestAnimationFrame(() => card.classList.add("ejected"));
    });

    if (pendingShotPromise) {
        pendingShotPromise.then(async (savedShot) => {
            if (!savedShot) return;
            savedShot.devBoostMs = Math.max(savedShot.devBoostMs || 0, localBoostMs);
            if (devFinished) savedShot.devCompleted = true;
            await savePolaroidShotToDB(savedShot);
            livePolActiveShot = savedShot;
            openBtn.style.display = "inline-flex";
            if (savedShot.innerBlob) {
                try {
                    const developedImg = await loadFastThumbnailSource(savedShot.innerBlob, 360);
                    activePreview = developedImg;
                    if (devFinished) {
                        drawDevelopingPhotoRegion(canvas.getContext("2d"), activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
                        const resTxt = savedShot.width && savedShot.height ? `${savedShot.width}×${savedShot.height}px` : "HD";
                        statusTxt.textContent = `Pronta • ${resTxt}`;
                        if (waBtn) waBtn.style.display = "inline-flex";
                        if (closeTrayBtn) closeTrayBtn.textContent = "Scatta ancora ✕";
                    }
                } catch (e) { }
            }
        });
    }

    const ctx = canvas.getContext("2d");
    let lastWaveX = null;
    let lastVibrateAt = 0;
    let lastDrawAt = 0;

    function onWavePointerMove(e) {
        if (devFinished) return;
        const x = e.clientX;
        if (lastWaveX !== null && Math.abs(x - lastWaveX) > 10) {
            const add = Math.min(165, Math.abs(x - lastWaveX) * 2.6);
            localBoostMs = Math.min(devDurationMs * 0.52, localBoostMs + add);
            if (livePolActiveShot) livePolActiveShot.devBoostMs = localBoostMs;
            const now = performance.now();
            if (navigator.vibrate && now - lastVibrateAt > 140) {
                navigator.vibrate(6);
                lastVibrateAt = now;
            }
        }
        lastWaveX = x;
    }
    const resetWave = () => { lastWaveX = null; };
    card.onpointermove = onWavePointerMove;
    card.onpointerup = resetWave;
    card.onpointercancel = resetWave;

    async function finishNow() {
        if (livePolAnimId) cancelAnimationFrame(livePolAnimId);
        livePolAnimId = null;
        devFinished = true;
        drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
        chin.textContent = stock.name;
        skipBtn.style.display = "none";
        if (closeTrayBtn) closeTrayBtn.textContent = "Scatta ancora ✕";

        if (!livePolActiveShot && pendingShotPromise) {
            statusTxt.textContent = "Finalizzazione HD...";
            await pendingShotPromise;
        }
        if (livePolActiveShot) {
            livePolActiveShot.devCompleted = true;
            await savePolaroidShotToDB(livePolActiveShot);
            refreshPolaroidGalleryBadge().catch(() => { });
        }
        drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, 1.0, stock.film.mode === "bw");
        const s = livePolActiveShot;
        const resTxt = s && s.width && s.height ? `${s.width}×${s.height}px` : "HD";
        statusTxt.textContent = `Pronta • ${resTxt}`;
        openBtn.style.display = s ? "inline-flex" : "none";
        if (waBtn) waBtn.style.display = s ? "inline-flex" : "none";
    }

    livePolForceFinish = finishNow;

    function tick(now) {
        if (!tray.classList.contains("open")) {
            if (livePolActiveShot) {
                livePolActiveShot.devBoostMs = Math.max(livePolActiveShot.devBoostMs || 0, localBoostMs);
                savePolaroidShotToDB(livePolActiveShot).catch(() => { });
            }
            livePolAnimId = null;
            return;
        }

        if (now - lastDrawAt < 90) {
            livePolAnimId = requestAnimationFrame(tick);
            return;
        }
        lastDrawAt = now;

        const elapsed = Math.max(0, Date.now() - devStartedAtMs);
        const effBoost = Math.min(devDurationMs * 0.52, localBoostMs);
        const p = Math.min(1.0, (elapsed + effBoost) / devDurationMs);

        drawDevelopingPhotoRegion(ctx, activePreview, 0, 0, canvas.width, canvas.height, p, stock.film.mode === "bw");
        const remSec = Math.max(1, Math.ceil(((1 - p) * devDurationMs) / 1000));
        const mm = Math.floor(remSec / 60);
        const ss = String(remSec % 60).padStart(2, "0");
        statusTxt.textContent = `👋 Sventola col dito • ${mm}:${ss} (${Math.round(p * 100)}%)`;

        if (p < 1) {
            livePolAnimId = requestAnimationFrame(tick);
        } else {
            finishNow();
        }
    }
    livePolAnimId = requestAnimationFrame(tick);
}

async function processPolaroidInQueue(croppedCanvas, stock, frameStyle, ldEV, usedFlash, hardwareFlashFired, devStartedAtMs) {
    const flashBoost = (usedFlash && hardwareFlashFired) ? 0.05 : 0.0;
    const frameStub = {
        exposureEV: ldEV + flashBoost - 0.08,
        aperture: 4.0,
        isPolaroid: true,
        defectSeed: Math.random(),
        defects: createDefaultFrameDefects(Math.random()),
        grade: stock.colorGrade || null,
        optics: {
            ca: stock.optics.ca,
            barrel: stock.optics.barrel,
            softness: stock.optics.softness,
            fadeBlack: stock.optics.fadeBlack,
            flashFalloff: (usedFlash && hardwareFlashFired) ? 0.28 : 0.0
        }
    };

    const fullTargetDim = Math.min(AnalogWebGLEngine.MAX_TEX, 3072, Math.max(croppedCanvas.width, croppedCanvas.height));
    const renderedCanvas = AnalogWebGLEngine.renderFilmPipeline(croppedCanvas, stock.film, frameStub, 0, null, false, fullTargetDim, 0);
    croppedCanvas.width = 0; croppedCanvas.height = 0;

    const innerCanvas = document.createElement("canvas");
    innerCanvas.width = renderedCanvas.width;
    innerCanvas.height = renderedCanvas.height;
    innerCanvas.getContext("2d").drawImage(renderedCanvas, 0, 0);

    const innerBlob = await canvasToBlob(innerCanvas, "image/jpeg", 0.94);
    const sheetResult = await renderPolaroidFinalSheetBlob(innerCanvas, stock, frameStyle, {
        caption: "",
        fontId: "caveat",
        inkColor: null,
        stickers: []
    });
    innerCanvas.width = 0; innerCanvas.height = 0;

    const sheetImg = await loadFastThumbnailSource(sheetResult.blob, 360);
    const tCanvas = document.createElement("canvas");
    tCanvas.width = 360;
    tCanvas.height = Math.round(360 / stock.totalRatio);
    tCanvas.getContext("2d").drawImage(sheetImg, 0, 0, tCanvas.width, tCanvas.height);
    if (sheetImg && typeof sheetImg.close === "function") sheetImg.close();
    const thumbBlob = await canvasToBlob(tCanvas, "image/jpeg", 0.82);
    tCanvas.width = 0; tCanvas.height = 0;

    const shot = {
        id: "pol-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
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
        flash: usedFlash && hardwareFlashFired,
        starred: false,
        savedLocally: false,
        width: sheetResult.width,
        height: sheetResult.height,
        innerBlob,
        sheetBlob: sheetResult.blob,
        thumbBlob
    };

    await savePolaroidShotToDB(shot);
    refreshPolaroidGalleryBadge().catch(() => { });
    return shot;
}

function captureAndDevelopPolaroidInstant(croppedCanvas, usedFlash = false, hardwareFlashFired = false) {
    const stock = getPolaroidStock();
    const frameStyle = getPolaroidFrameStyle();
    const ldSnapshot = polaroidLdEV;
    const devStartedAtMs = Date.now();

    const previewCanvas = buildPolaroidFastPreview(croppedCanvas, stock);

    const bgJob = polSaveQueue.then(async () => {
        await new Promise(r => setTimeout(r, 450));
        return processPolaroidInQueue(croppedCanvas, stock, frameStyle, ldSnapshot, usedFlash, hardwareFlashFired, devStartedAtMs);
    });
    polSaveQueue = bgJob.catch(() => null);

    startLivePolaroidDevelopment(previewCanvas, stock, frameStyle, bgJob, devStartedAtMs);
}

/* =========================================================
   GALLERIA (MULTI-SELEZIONE LONG-PRESS + CESTINO) & EDITOR
   ========================================================= */
function syncPolaroidMultiCellsInPlace() {
    const grid = document.getElementById("polaroidGalleryGrid");
    if (!grid) return;
    const cells = grid.querySelectorAll(".contact-frame[data-shot-id]");
    cells.forEach(cell => {
        const sid = cell.dataset.shotId;
        const isSel = polaroidMultiMode && polaroidSelectedIds.has(sid);
        cell.classList.toggle("multi-selected", isSel);

        const starBtn = cell.querySelector(".frame-star-btn");
        if (starBtn) starBtn.style.display = polaroidMultiMode ? "none" : "flex";

        const chk = cell.querySelector(".frame-check-badge");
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
    const saveBtn = document.getElementById("polaroidMultiSaveBtn");
    const delBtn = document.getElementById("polaroidMultiDeleteBtn");
    const allBtn = document.getElementById("polaroidMultiSelectAllBtn");
    const cnt = polaroidSelectedIds.size;

    if (countEl) countEl.textContent = cnt === 1 ? "1 selezionata" : `${cnt} selezionate`;
    if (saveBtn) saveBtn.disabled = cnt === 0;
    if (delBtn) delBtn.disabled = cnt === 0;
    if (allBtn) {
        const allSel = polaroidGalleryShotIds.length > 0 && cnt === polaroidGalleryShotIds.length;
        allBtn.textContent = allSel ? "Nessuna" : "Tutte";
    }
}

function enterPolaroidMultiMode(initialId = null) {
    polaroidMultiMode = true;
    if (initialId) polaroidSelectedIds.add(initialId);
    syncPolaroidMultiCellsInPlace();
    ensureBackGuard();
}

function exitPolaroidMultiMode() {
    polaroidMultiMode = false;
    polaroidSelectedIds.clear();
    syncPolaroidMultiCellsInPlace();
}

function togglePolaroidMultiSelection(shotId) {
    if (polaroidSelectedIds.has(shotId)) polaroidSelectedIds.delete(shotId);
    else polaroidSelectedIds.add(shotId);
    syncPolaroidMultiCellsInPlace();
}

async function updatePolaroidSelectionUI() {
    const shots = await getAllPolaroidShotsFromDB();
    const starCount = shots.filter(s => s.starred).length;
    const selBtn = document.getElementById("polaroidSaveSelectedBtn");
    const allBtn = document.getElementById("polaroidSelectAllBtn");
    if (selBtn) selBtn.textContent = `Salva Selezionate (${starCount})`;
    if (allBtn) {
        const allStarred = shots.length > 0 && starCount === shots.length;
        allBtn.textContent = allStarred ? "☆ Deseleziona" : "★ Tutte";
    }
    const trashBtn = document.getElementById("polaroidGalleryTrashBtn");
    if (trashBtn) trashBtn.disabled = shots.length === 0;
}

async function openPolaroidGallery(origin = null) {
    stopGalleryDevTicker();
    if (origin) polaroidGalleryOrigin = origin;
    const backBtn = document.getElementById("polaroidGalleryBackCamBtn");
    if (backBtn) {
        backBtn.textContent = polaroidGalleryOrigin === "view-home" ? "← Home" : "← Camera";
    }

    await Promise.race([polSaveQueue.catch(() => null), new Promise(r => setTimeout(r, 2000))]);
    const shots = (await getAllPolaroidShotsFromDB()).sort((a, b) => b.createdAt - a.createdAt);
    polaroidGalleryShotIds = shots.map(s => s.id);

    const existingSet = new Set(polaroidGalleryShotIds);
    Array.from(polaroidSelectedIds).forEach(id => {
        if (!existingSet.has(id)) polaroidSelectedIds.delete(id);
    });
    if (shots.length === 0) polaroidMultiMode = false;

    const grid = document.getElementById("polaroidGalleryGrid");
    const empty = document.getElementById("polaroidGalleryEmpty");
    if (!grid || !empty) return;
    grid.innerHTML = "";

    const developingCells = [];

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

                const innerImgPromise = loadFastThumbnailSource(shot.innerBlob || shot.sheetBlob, 260);
                developingCells.push({ shot, stock, frameStyle, miniCanvas, devBadge, innerImgPromise });
            } else {
                if (!shot.devCompleted) {
                    shot.devCompleted = true;
                    savePolaroidShotToDB(shot).catch(() => { });
                }
                const img = document.createElement("img");
                img.style.aspectRatio = String(stock.totalRatio);
                img.draggable = false;
                const srcObj = shot.thumbBlob || shot.sheetBlob;
                if (srcObj instanceof Blob) {
                    const u = URL.createObjectURL(srcObj);
                    img.onload = () => URL.revokeObjectURL(u);
                    img.src = u;
                }
                cell.appendChild(img);
            }

            const starBtn = document.createElement("button");
            starBtn.type = "button";
            starBtn.className = "frame-star-btn" + (shot.starred ? " active" : "");
            starBtn.textContent = shot.starred ? "★" : "☆";
            starBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                shot.starred = !shot.starred;
                await savePolaroidShotToDB(shot);
                openPolaroidGallery();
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

            const numSpan = document.createElement("span");
            numSpan.className = "frame-num";
            numSpan.textContent = `${stock.tag}${shot.flash ? " ⚡" : ""}`;
            cell.appendChild(numSpan);

            let lpTimer = null;
            let lpTriggered = false;
            let startX = 0, startY = 0;

            cell.addEventListener("pointerdown", (e) => {
                if (e.target.closest(".frame-star-btn")) return;
                lpTriggered = false;
                startX = e.clientX;
                startY = e.clientY;
                clearTimeout(lpTimer);
                lpTimer = setTimeout(() => {
                    lpTriggered = true;
                    if (navigator.vibrate) navigator.vibrate(14);
                    if (!polaroidMultiMode) enterPolaroidMultiMode(shot.id);
                    else togglePolaroidMultiSelection(shot.id);
                }, 420);
            });

            cell.addEventListener("pointermove", (e) => {
                if (lpTimer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
                    clearTimeout(lpTimer);
                    lpTimer = null;
                }
            });

            const clearLp = () => {
                clearTimeout(lpTimer);
                lpTimer = null;
            };
            cell.addEventListener("pointerup", clearLp);
            cell.addEventListener("pointercancel", clearLp);
            cell.addEventListener("contextmenu", (e) => e.preventDefault());

            cell.addEventListener("click", () => {
                if (lpTriggered) { lpTriggered = false; return; }
                if (polaroidMultiMode) {
                    togglePolaroidMultiSelection(shot.id);
                } else {
                    openPolaroidDetail(shot.id);
                }
            });

            grid.appendChild(cell);
        }
    }

    syncPolaroidMultiCellsInPlace();

    if (developingCells.length > 0) {
        let isGalTicking = false;
        const renderDevelopingCells = async () => {
            if (isGalTicking) return;
            const galView = document.getElementById("view-polaroid-gallery");
            if (!galView || !galView.classList.contains("active")) {
                stopGalleryDevTicker();
                return;
            }
            isGalTicking = true;
            try {
                let anyStillDeveloping = false;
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
                    item.miniCanvas.getContext("2d").drawImage(sheetRes.canvas, 0, 0);
                    sheetRes.canvas.width = 0; sheetRes.canvas.height = 0;

                    if (prog >= 1.0) {
                        item.devBadge.style.display = "none";
                        if (!item.shot.devCompleted) {
                            item.shot.devCompleted = true;
                            await savePolaroidShotToDB(item.shot);
                            refreshPolaroidGalleryBadge().catch(() => { });
                        }
                    } else {
                        anyStillDeveloping = true;
                        item.devBadge.textContent = `⏳ ${Math.round(prog * 100)}%`;
                    }
                }
                if (!anyStillDeveloping) stopGalleryDevTicker();
            } finally {
                isGalTicking = false;
            }
        };
        await renderDevelopingCells();
        galleryDevTicker = setInterval(renderDevelopingCells, 1200);
    }

    await updatePolaroidSelectionUI();
    switchView("view-polaroid-gallery");
}

function layoutPolaroidDetailCanvas(canvas) {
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
    canvas.style.width = Math.round(dw) + "px";
    canvas.style.height = Math.round(dh) + "px";
}

function updateDetailDevBannerUI(shot) {
    const banner = document.getElementById("polaroidDetailDevBanner");
    const txt = document.getElementById("polaroidDetailDevText");
    if (!banner || !txt || !shot) return;
    const p = getShotDevProgress(shot);
    if (p >= 1.0) {
        banner.style.display = "none";
        if (!shot.devCompleted) {
            shot.devCompleted = true;
            savePolaroidShotToDB(shot).catch(() => { });
        }
    } else {
        banner.style.display = "flex";
        txt.textContent = `🧪 Sviluppo accelerato... ${formatDevRemainingStr(shot)} (${Math.round(p * 100)}%) • sventola col dito!`;
    }
}

async function runCoalescedDetailPreviewRender() {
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
                const devP = getShotDevProgress(shot);
                updateDetailDevBannerUI(shot);

                const res = await renderPolaroidSheetCanvas(srcImg, stock, frameStyle, {
                    caption: shot.caption || "",
                    fontId: shot.fontId,
                    inkColor: shot.inkColor,
                    stickers: shot.stickers,
                    maxSideOverride: 880,
                    selectedStickerIdForUi: selectedStickerId,
                    devProgress: devP
                });

                if (!activePolaroidShot || activePolaroidShot.id !== shot.id) {
                    res.canvas.width = 0; res.canvas.height = 0;
                    break;
                }

                const detailCanvas = document.getElementById("polaroidDetailCanvas");
                if (detailCanvas && res.canvas.width > 0) {
                    detailCanvas.width = res.canvas.width;
                    detailCanvas.height = res.canvas.height;
                    detailCanvas.getContext("2d").drawImage(res.canvas, 0, 0);
                    layoutPolaroidDetailCanvas(detailCanvas);
                }
                res.canvas.width = 0; res.canvas.height = 0;
            } while (queuedDetailPreview);
        } finally {
            detailRenderPromise = null;
        }
    })();

    return detailRenderPromise;
}

function schedulePolaroidPreviewRender() {
    if (detailPreviewRafPending) return;
    detailPreviewRafPending = true;
    requestAnimationFrame(() => {
        detailPreviewRafPending = false;
        runCoalescedDetailPreviewRender();
    });
}

async function commitPolaroidEditsToFullRes(shot, explicitInnerImg = null) {
    if (!shot || !shot.innerBlob) return shot;
    ensureShotDefaults(shot);
    const innerImg = explicitInnerImg
        || ((activePolaroidShot && activePolaroidShot.id === shot.id && activeDetailInnerImg) ? activeDetailInnerImg : null)
        || await loadImageFromSource(shot.innerBlob);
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

    const sheetImg = await loadFastThumbnailSource(shot.sheetBlob, 360);
    const tCanvas = document.createElement("canvas");
    tCanvas.width = 360;
    tCanvas.height = Math.round(360 / stock.totalRatio);
    tCanvas.getContext("2d").drawImage(sheetImg, 0, 0, tCanvas.width, tCanvas.height);
    if (sheetImg && typeof sheetImg.close === "function") sheetImg.close();
    shot.thumbBlob = await canvasToBlob(tCanvas, "image/jpeg", 0.82);
    tCanvas.width = 0; tCanvas.height = 0;

    await savePolaroidShotToDB(shot);
    await refreshStorageSummary();
    return shot;
}

function schedulePolaroidEditSave(shot) {
    polDetailDirty = true;
    clearTimeout(polEditSaveTimer);
    polEditSaveTimer = setTimeout(() => {
        commitPolaroidEditsToFullRes(shot).then(() => {
            if (activePolaroidShot && activePolaroidShot.id === shot.id) polDetailDirty = false;
        }).catch(() => { });
    }, 400);
}

function syncPolaroidDetailNavArrows() {
    const prevBtn = document.getElementById("polaroidPrevBtn");
    const nextBtn = document.getElementById("polaroidNextBtn");
    if (!prevBtn || !nextBtn) return;
    const idx = polaroidGalleryShotIds.indexOf(activePolaroidDetailId);
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx < 0 || idx >= polaroidGalleryShotIds.length - 1;
}

function syncPolaroidEditorControlsUI() {
    const shot = activePolaroidShot;
    if (!shot) return;
    ensureShotDefaults(shot);

    const stock = getPolaroidStock(shot.stockId);
    const frameStyle = getPolaroidFrameStyle(shot.frameId);
    const posIdx = polaroidGalleryShotIds.indexOf(shot.id);
    const posStr = posIdx >= 0 ? ` (${posIdx + 1}/${polaroidGalleryShotIds.length})` : "";
    document.getElementById("polaroidDetailTitle").textContent = `${stock.name}${posStr}`;
    const dimLabel = (shot.width && shot.height) ? `${shot.width}×${shot.height} px` : "Piena risoluzione";
    document.getElementById("polaroidDetailMeta").textContent = `${frameStyle.name} • ${dimLabel}`;

    syncPolaroidDetailNavArrows();

    const starBtn = document.getElementById("polaroidDetailStarBtn");
    starBtn.textContent = shot.starred ? "★" : "☆";
    starBtn.style.backgroundColor = shot.starred ? "#f4b400" : "";
    starBtn.style.color = shot.starred ? "#14120e" : "";

    const captionInput = document.getElementById("polaroidCaptionInput");
    if (captionInput && document.activeElement !== captionInput) {
        captionInput.value = shot.caption || "";
    }

    const fStrip = document.getElementById("polaroidFontStrip");
    if (fStrip) {
        fStrip.innerHTML = "";
        POLAROID_FONTS.forEach(f => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pol-font-pill" + (shot.fontId === f.id ? " active" : "");
            btn.innerHTML = `<span class="font-sample" style="font-family:${f.css}; font-weight:${f.weight};">${f.name}</span><small>${f.label}</small>`;
            btn.addEventListener("click", () => {
                if (!activePolaroidShot) return;
                const inp = document.getElementById("polaroidCaptionInput");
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
        POLAROID_INK_COLORS.forEach(ink => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.title = ink.name;
            dot.className = "pol-ink-dot" + (shot.inkColor === ink.hex ? " active" : "");
            if (ink.hex === null) {
                dot.style.background = `linear-gradient(135deg, ${frameStyle.text} 50%, #e0a13c 50%)`;
            } else {
                dot.style.backgroundColor = ink.hex;
            }
            dot.addEventListener("click", () => {
                if (!activePolaroidShot) return;
                const inp = document.getElementById("polaroidCaptionInput");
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
    const activeSt = shot.stickers.find(s => s.id === selectedStickerId);
    if (sBar) {
        sBar.style.display = activeSt ? "flex" : "none";
        if (activeSt) {
            const bBtn = document.getElementById("polStickerBorderToggleBtn");
            bBtn.textContent = activeSt.whiteBorder ? "Bordo Bianco: ON" : "Bordo Bianco: OFF";
            bBtn.classList.toggle("active", !!activeSt.whiteBorder);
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
        STICKER_CATEGORIES.forEach(cat => {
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
        const cat = STICKER_CATEGORIES.find(c => c.id === activeStickerCatId) || STICKER_CATEGORIES[0];
        if (cat.type === "analog") {
            ANALOG_SVG_STICKERS.forEach(st => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "pol-sticker-btn";
                b.title = st.label;
                b.innerHTML = st.svg;
                b.addEventListener("click", () => {
                    const useBorder = st.defaultBorder ? defaultStickerWhiteBorder : false;
                    addStickerToActiveShot("analog", st.id, useBorder);
                });
                sGrid.appendChild(b);
            });
        } else {
            cat.emojis.forEach(em => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "pol-sticker-btn";
                const code = emojiToTwemojiCode(em);
                const img = document.createElement("img");
                img.alt = em;
                img.src = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/svg/${code}.svg`;
                img.onerror = () => {
                    b.innerHTML = `<span>${em}</span>`;
                };
                b.appendChild(img);
                b.addEventListener("click", () => {
                    addStickerToActiveShot("emoji", em, defaultStickerWhiteBorder);
                });
                sGrid.appendChild(b);
            });
        }
    }
}

function addStickerToActiveShot(type, value, whiteBorder) {
    if (!activePolaroidShot) return;
    ensureShotDefaults(activePolaroidShot);

    const isWashi = type === "analog" && String(value).startsWith("washi-");
    const newSt = {
        id: "st-" + Date.now() + "-" + Math.floor(Math.random() * 999),
        type,
        value,
        whiteBorder: !!whiteBorder,
        x: isWashi ? 0.50 : (0.30 + Math.random() * 0.40),
        y: isWashi ? 0.08 : (0.26 + Math.random() * 0.42),
        scale: isWashi ? 1.25 : 1.0,
        rotation: Math.round((Math.random() - 0.5) * 16)
    };

    activePolaroidShot.stickers.push(newSt);
    selectedStickerId = newSt.id;
    syncPolaroidEditorControlsUI();
    schedulePolaroidPreviewRender();
    schedulePolaroidEditSave(activePolaroidShot);
}

function stopDetailDevTicker() {
    if (detailDevTicker) {
        clearInterval(detailDevTicker);
        detailDevTicker = null;
    }
}

async function openPolaroidDetail(shotId) {
    stopGalleryDevTicker();
    stopDetailDevTicker();
    const shots = (await getAllPolaroidShotsFromDB()).sort((a, b) => b.createdAt - a.createdAt);
    polaroidGalleryShotIds = shots.map(s => s.id);
    const shot = shots.find(s => s.id === shotId);
    if (!shot) return;
    ensureShotDefaults(shot);
    activePolaroidShot = shot;
    activePolaroidDetailId = shot.id;
    polDetailDirty = false;
    selectedStickerId = null;

    if (shot.innerBlob) {
        activeDetailInnerImg = await loadImageFromSource(shot.innerBlob);
    } else if (shot.sheetBlob) {
        activeDetailInnerImg = await loadImageFromSource(shot.sheetBlob);
    }
    activeDetailPreviewImg = activeDetailInnerImg ? buildFastPreviewSource(activeDetailInnerImg, 880) : null;

    const inp = document.getElementById("polaroidCaptionInput");
    if (inp) inp.value = shot.caption || "";

    const tray = document.getElementById("polaroidDevTray");
    if (tray) tray.classList.remove("open");

    syncPolaroidEditorControlsUI();
    document.getElementById("polaroidDetailModal").classList.add("open");
    ensureBackGuard();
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
                await savePolaroidShotToDB(activePolaroidShot);
                refreshPolaroidGalleryBadge().catch(() => { });
            }
        }, 450);
    }
}

async function navigatePolaroidDetail(delta) {
    if (!activePolaroidDetailId || !polaroidGalleryShotIds.length) return;
    const idx = polaroidGalleryShotIds.indexOf(activePolaroidDetailId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= polaroidGalleryShotIds.length) return;

    clearTimeout(polEditSaveTimer);
    if (polDetailDirty && activePolaroidShot) {
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) activePolaroidShot.caption = inp.value || "";
        await commitPolaroidEditsToFullRes(activePolaroidShot, activeDetailInnerImg);
        polDetailDirty = false;
    }
    await openPolaroidDetail(polaroidGalleryShotIds[nextIdx]);
}

async function closePolaroidDetailModal() {
    clearTimeout(polEditSaveTimer);
    stopDetailDevTicker();
    queuedDetailPreview = false;

    const shotToCommit = activePolaroidShot;
    const innerToCommit = activeDetailInnerImg;
    const shouldCommit = polDetailDirty && !!shotToCommit;
    if (shotToCommit) {
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) shotToCommit.caption = inp.value || "";
    }

    selectedStickerId = null;
    activePolaroidShot = null;
    activePolaroidDetailId = null;
    activeDetailInnerImg = null;
    activeDetailPreviewImg = null;
    polDetailDirty = false;
    document.getElementById("polaroidDetailModal").classList.remove("open");

    if (shouldCommit) {
        await commitPolaroidEditsToFullRes(shotToCommit, innerToCommit);
    } else if (shotToCommit) {
        await savePolaroidShotToDB(shotToCommit);
    }

    await refreshPolaroidGalleryBadge();
    const galView = document.getElementById("view-polaroid-gallery");
    if (galView && galView.classList.contains("active")) {
        openPolaroidGallery();
    }
}

/* =========================================================
   CONDIVISIONE WHATSAPP ISTANTANEA CON STATO "IN CORSO..."
   ========================================================= */
let pendingShareShotId = null;
let pendingShareReadyShot = null;
let pendingSharePdfBlob = null;
let pendingSharePrepPromise = null;

function setShareModalBusy(busy, statusText = null) {
    const modal = document.getElementById("polaroidShareModal");
    if (!modal) return;
    const subEl = modal.querySelector(".pol-share-sub");
    if (subEl && statusText) subEl.textContent = statusText;
    ["polaroidShareAsPhotoBtn", "polaroidShareAsDocBtn", "polaroidShareSaveJpgBtn"].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.disabled = !!busy;
    });
}

function openPolaroidShareModal(shotId) {
    pendingShareShotId = shotId;
    pendingShareReadyShot = null;
    pendingSharePdfBlob = null;

    const modal = document.getElementById("polaroidShareModal");
    if (modal) modal.classList.add("open");
    ensureBackGuard();
    setShareModalBusy(false, "Scegli come inviare la Polaroid (con dedica e sticker inclusi):");

    const fastShot = (activePolaroidShot && activePolaroidShot.id === shotId)
        ? activePolaroidShot
        : ((livePolActiveShot && livePolActiveShot.id === shotId) ? livePolActiveShot : null);

    const needsRebuild = !fastShot || !fastShot.sheetBlob || !fastShot.devCompleted
        || (activePolaroidShot && activePolaroidShot.id === shotId && polDetailDirty);

    if (!needsRebuild && fastShot && fastShot.sheetBlob) {
        pendingShareReadyShot = fastShot;
        pendingSharePrepPromise = buildSingleImagePdfBlob(fastShot.sheetBlob, fastShot.width || 1800, fastShot.height || 2186)
            .then(pdf => {
                if (pendingShareShotId === shotId) pendingSharePdfBlob = pdf;
                return fastShot;
            })
            .catch(() => fastShot);
        return;
    }

    setShareModalBusy(false, "⏳ Preparazione file HD in corso...");
    pendingSharePrepPromise = (async () => {
        let shot = fastShot || (await getAllPolaroidShotsFromDB()).find(s => s.id === shotId);
        if (!shot) return null;

        if (!shot.devCompleted || !shot.sheetBlob || (activePolaroidShot && activePolaroidShot.id === shot.id && polDetailDirty)) {
            shot.devCompleted = true;
            await commitPolaroidEditsToFullRes(shot);
            if (activePolaroidShot && activePolaroidShot.id === shot.id) polDetailDirty = false;
        }
        if (pendingShareShotId !== shotId) return shot;
        pendingShareReadyShot = shot;
        if (shot.sheetBlob) {
            pendingSharePdfBlob = await buildSingleImagePdfBlob(shot.sheetBlob, shot.width || 1800, shot.height || 2186);
        }
        if (pendingShareShotId === shotId) {
            setShareModalBusy(false, "✓ Pronto! Scegli come inviare la Polaroid:");
        }
        return shot;
    })().catch(() => null);
}

function closePolaroidShareModal() {
    setShareModalBusy(false, "Scegli come inviare la Polaroid (con dedica e sticker inclusi):");
    const modal = document.getElementById("polaroidShareModal");
    if (modal) modal.classList.remove("open");
    pendingShareShotId = null;
}

async function sharePolaroidWithMode(mode) {
    const busyMsg = mode === "doc-pdf"
        ? "⏳ Generazione PDF e apertura WhatsApp in corso..."
        : (mode === "save-jpg" ? "⏳ Salvataggio JPG in corso..." : "⏳ Invio su WhatsApp in corso...");
    setShareModalBusy(true, busyMsg);

    let shot = pendingShareReadyShot;
    let pdfBlob = pendingSharePdfBlob;

    if (!shot || !shot.sheetBlob || (mode === "doc-pdf" && !pdfBlob)) {
        if (pendingSharePrepPromise) {
            shot = await pendingSharePrepPromise;
            pdfBlob = pendingSharePdfBlob;
        }
    }
    if (!shot || !shot.sheetBlob) {
        setShareModalBusy(false, "Impossibile preparare l'immagine.");
        alert("Impossibile preparare l'immagine da condividere.");
        return;
    }

    const stock = getPolaroidStock(shot.stockId);
    const baseName = `polaroid-${stock.id}-${Date.now().toString().slice(-4)}`;

    if (mode === "save-jpg") {
        downloadSingleBlob(shot.sheetBlob, `${baseName}.jpg`);
        shot.savedLocally = true;
        closePolaroidShareModal();
        savePolaroidShotToDB(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => { });
        return;
    }

    let fileToShare = null;
    if (mode === "doc-pdf") {
        if (!pdfBlob) {
            pdfBlob = await buildSingleImagePdfBlob(shot.sheetBlob, shot.width || 1800, shot.height || 2186);
        }
        fileToShare = new File([pdfBlob], `${baseName}-HD.pdf`, { type: "application/pdf" });
    } else {
        fileToShare = new File([shot.sheetBlob], `${baseName}.jpg`, { type: "image/jpeg" });
    }

    try {
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [fileToShare] })) {
            await navigator.share({ files: [fileToShare] });
            closePolaroidShareModal();
            shot.savedLocally = true;
            savePolaroidShotToDB(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => { });
            return;
        }
    } catch (err) {
        if (err && err.name === "AbortError") {
            closePolaroidShareModal();
            return;
        }
        if (err && err.name === "NotAllowedError") {
            setShareModalBusy(false, "✓ File HD pronto! Tocca di nuovo per aprire WhatsApp.");
            return;
        }
    }

    closePolaroidShareModal();
    downloadSingleBlob(fileToShare, fileToShare.name);
    shot.savedLocally = true;
    savePolaroidShotToDB(shot).then(() => refreshPolaroidGalleryBadge()).catch(() => { });
    const waText = encodeURIComponent(shot.caption ? `📸 ${shot.caption}` : "📸 Guarda questa Polaroid!");
    if (confirm("Il file è stato scaricato sul dispositivo.\nVuoi aprire WhatsApp per allegarlo subito nella chat?")) {
        window.open(`https://wa.me/?text=${waText}`, "_blank");
    }
}

async function exportPolaroidBatch(shotsToExport, zipName) {
    if (!shotsToExport.length) {
        alert("Seleziona almeno una Polaroid oppure clicca 'Salva Tutte'.");
        return;
    }
    const items = [];
    for (let i = 0; i < shotsToExport.length; i++) {
        const s = shotsToExport[i];
        const stock = getPolaroidStock(s.stockId);
        if (s.sheetBlob) {
            items.push({
                name: `polaroid-${stock.id}-${String(i + 1).padStart(2, "0")}.jpg`,
                blob: s.sheetBlob
            });
            s.savedLocally = true;
            await savePolaroidShotToDB(s);
        }
    }
    await downloadImagesBatch(items, zipName);
    await refreshPolaroidGalleryBadge();
    await refreshStorageSummary();
    const galView = document.getElementById("view-polaroid-gallery");
    if (galView && galView.classList.contains("active")) {
        openPolaroidGallery();
    }
}

/* =========================================================
   EVENT LISTENERS POLAROID
   ========================================================= */
function initPolaroidEventListeners() {
    updatePolaroidUI();

    const pOn = (id, evOrFn, maybeFn) => {
        const el = document.getElementById(id);
        if (!el) return;
        const ev = typeof evOrFn === "function" ? "click" : evOrFn;
        const fn = typeof evOrFn === "function" ? evOrFn : maybeFn;
        if (typeof fn === "function") el.addEventListener(ev, fn);
    };

    pOn("polaroidExitBtn", "click", async () => {
        await stopCamera();
        stopGalleryDevTicker();
        if (livePolAnimId) cancelAnimationFrame(livePolAnimId);
        if (livePolActiveShot) await savePolaroidShotToDB(livePolActiveShot);
        polaroidCapturing = false;
        await Promise.race([polSaveQueue.catch(() => null), new Promise(r => setTimeout(r, 1000))]);
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
    });

    pOn("polaroidOpenGalleryBtn", "click", async () => {
        if (polaroidCapturing) return;
        await stopCamera();
        if (livePolActiveShot) savePolaroidShotToDB(livePolActiveShot).catch(() => { });
        polaroidMultiMode = false;
        polaroidSelectedIds.clear();
        openPolaroidGallery("view-polaroid");
    });

    pOn("polaroidGalleryBackCamBtn", "click", () => {
        stopGalleryDevTicker();
        exitPolaroidMultiMode();
        if (polaroidGalleryOrigin === "view-home") {
            refreshHomeStatus();
            refreshStorageSummary();
            switchView("view-home");
        } else {
            enterPolaroidMode();
        }
    });

    pOn("polaroidGalleryHomeBtn", "click", () => {
        stopGalleryDevTicker();
        exitPolaroidMultiMode();
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
    });

    pOn("polaroidGalleryTrashBtn", "click", () => {
        if (!polaroidGalleryShotIds.length) return;
        enterPolaroidMultiMode();
    });

    pOn("polaroidMultiCancelBtn", "click", exitPolaroidMultiMode);

    pOn("polaroidMultiSelectAllBtn", "click", () => {
        if (polaroidSelectedIds.size === polaroidGalleryShotIds.length) {
            polaroidSelectedIds.clear();
        } else {
            polaroidGalleryShotIds.forEach(id => polaroidSelectedIds.add(id));
        }
        syncPolaroidMultiCellsInPlace();
    });

    pOn("polaroidMultiSaveBtn", "click", async () => {
        if (!polaroidSelectedIds.size) return;
        const shots = await getAllPolaroidShotsFromDB();
        const chosen = shots.filter(s => polaroidSelectedIds.has(s.id));
        exitPolaroidMultiMode();
        await exportPolaroidBatch(chosen, "polaroid-selezionate.zip");
    });

    pOn("polaroidMultiDeleteBtn", "click", async () => {
        const cnt = polaroidSelectedIds.size;
        if (!cnt) return;
        if (!confirm(`Eliminare definitivamente ${cnt} Polaroid dalla memoria?`)) return;
        for (const id of Array.from(polaroidSelectedIds)) {
            await deletePolaroidShotFromDB(id);
        }
        exitPolaroidMultiMode();
        await refreshPolaroidGalleryBadge();
        await refreshStorageSummary();
        openPolaroidGallery();
    });

    pOn("polaroidThirdsToggleBtn", "click", () => {
        thirdsVisible = !thirdsVisible;
        localStorage.setItem("analog_lab_thirds_v7", thirdsVisible ? "1" : "0");
        syncThirdsUI();
    });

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
        if (mediaStream && !fCap.available) {
            polaroidFlashEnabled = false;
            updatePolaroidUI();
            alert("Flash hardware non disponibile dal browser su questa lente posteriore.");
            return;
        }
        polaroidFlashEnabled = !polaroidFlashEnabled;
        updatePolaroidUI();
    });

    pOn("polaroidSwitchCamBtn", "click", () => {
        if (polaroidCapturing || isCameraRestarting) return;
        facingMode = facingMode === "environment" ? "user" : "environment";
        startPolaroidCameraStream();
    });

    pOn("polaroidPackBtn", "click", () => {
        updatePolaroidUI();
        const pm = document.getElementById("polaroidPackModal");
        if (pm) pm.classList.add("open");
        ensureBackGuard();
    });

    pOn("polaroidPackCloseBtn", "click", () => {
        const pm = document.getElementById("polaroidPackModal");
        if (pm) pm.classList.remove("open");
    });

    pOn("polaroidPackModal", "click", (e) => {
        if (e.target && e.target.id === "polaroidPackModal") {
            e.target.classList.remove("open");
        }
    });

    pOn("polaroidCloseTrayBtn", "click", async () => {
        if (livePolAnimId) cancelAnimationFrame(livePolAnimId);
        livePolAnimId = null;
        if (livePolActiveShot) await savePolaroidShotToDB(livePolActiveShot);
        const tray = document.getElementById("polaroidDevTray");
        if (tray) tray.classList.remove("open");
        refreshPolaroidGalleryBadge().catch(() => { });
    });

    pOn("polaroidSkipDevBtn", "click", () => {
        if (typeof livePolForceFinish === "function") livePolForceFinish();
    });

    pOn("polaroidOpenEjectedBtn", "click", async () => {
        if (livePolActiveShot) {
            await savePolaroidShotToDB(livePolActiveShot);
            openPolaroidDetail(livePolActiveShot.id);
        }
    });

    pOn("polaroidEjectWhatsappBtn", "click", () => {
        if (livePolActiveShot) openPolaroidShareModal(livePolActiveShot.id);
    });

    pOn("polaroidDetailCompleteDevBtn", "click", async () => {
        if (!activePolaroidShot) return;
        const shot = activePolaroidShot;
        shot.devCompleted = true;
        polDetailDirty = true;
        stopDetailDevTicker();

        const banner = document.getElementById("polaroidDetailDevBanner");
        if (banner) banner.style.display = "none";

        queuedDetailPreview = true;
        await runCoalescedDetailPreviewRender();
        await savePolaroidShotToDB(shot);
        refreshPolaroidGalleryBadge().catch(() => { });
    });

    pOn("polaroidShutterBtn", "click", async () => {
        if (polaroidCapturing) return;
        if (isCameraRestarting) {
            await withTimeout(cameraRestartPromise, 1500, null);
        }
        const video = document.getElementById("polaroidVideo");
        if (!mediaStream || !video || video.readyState < 2 || video.videoWidth === 0) {
            alert("Fotocamera live non ancora pronta: tocca il pulsante 'Modelli' a sinistra per caricare una foto dalla galleria!");
            return;
        }
        polaroidCapturing = true;
        const fCap = getActiveFlashCapability();
        const useFlash = polaroidFlashEnabled && fCap.available;
        const curtain = document.getElementById("polaroidCurtain");

        try {
            const stock = getPolaroidStock();
            const { canvas: capCanvas, hardwareFlashFired } = await captureFrameWithSyncedFlash(video, stock.imgRatio, {
                useFlash,
                maxLongSide: 2400,
                curtainEl: curtain,
                curtainMinMs: 110,
                restartStreamFn: startPolaroidCameraStream,
                onShutterFire: () => playPolaroidEjectSound(useFlash)
            });
            if (!capCanvas) return;
            await polWaitPaint();
            captureAndDevelopPolaroidInstant(capCanvas, useFlash, hardwareFlashFired);
        } finally {
            polaroidCapturing = false;
        }
    });

    pOn("polaroidGalleryInput", "change", async (e) => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
            const img = await loadImageFromSource(file);
            const pm = document.getElementById("polaroidPackModal");
            if (pm) pm.classList.remove("open");
            playPolaroidEjectSound(false);
            const stock = getPolaroidStock();
            const c = drawCroppedToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, stock.imgRatio, false, 3072);
            captureAndDevelopPolaroidInstant(c, false, false);
        } catch (err) {
            alert("Impossibile caricare l'immagine selezionata.");
        }
    });

    pOn("polaroidSelectAllBtn", "click", async () => {
        const shots = await getAllPolaroidShotsFromDB();
        if (!shots.length) return;
        const allStarred = shots.every(s => s.starred);
        for (const s of shots) {
            s.starred = !allStarred;
            await savePolaroidShotToDB(s);
        }
        openPolaroidGallery();
    });

    pOn("polaroidSaveSelectedBtn", "click", async () => {
        const shots = await getAllPolaroidShotsFromDB();
        const selected = shots.filter(s => s.starred);
        await exportPolaroidBatch(selected, "polaroid-scelte.zip");
    });

    pOn("polaroidSaveAllBtn", "click", async () => {
        const shots = await getAllPolaroidShotsFromDB();
        await exportPolaroidBatch(shots, "polaroid-tutte.zip");
    });

    pOn("polaroidDetailCloseBtn", "click", closePolaroidDetailModal);
    pOn("polaroidPrevBtn", "click", () => navigatePolaroidDetail(-1));
    pOn("polaroidNextBtn", "click", () => navigatePolaroidDetail(1));

    pOn("polaroidDetailWhatsappBtn", "click", () => {
        if (!activePolaroidDetailId) return;
        if (activePolaroidShot) {
            const inp = document.getElementById("polaroidCaptionInput");
            if (inp && inp.value !== activePolaroidShot.caption) {
                activePolaroidShot.caption = inp.value || "";
                polDetailDirty = true;
            }
        }
        openPolaroidShareModal(activePolaroidDetailId);
    });

    pOn("polaroidShareCloseBtn", "click", closePolaroidShareModal);
    pOn("polaroidShareModal", "click", (e) => {
        if (e.target && e.target.id === "polaroidShareModal") {
            closePolaroidShareModal();
        }
    });
    pOn("polaroidShareAsPhotoBtn", "click", () => sharePolaroidWithMode("photo-jpg"));
    pOn("polaroidShareAsDocBtn", "click", () => sharePolaroidWithMode("doc-pdf"));
    pOn("polaroidShareSaveJpgBtn", "click", () => sharePolaroidWithMode("save-jpg"));

    document.querySelectorAll(".pol-editor-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".pol-editor-tab").forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".pol-editor-body").forEach(b => b.classList.remove("active"));
            tab.classList.add("active");
            const body = document.getElementById(tab.dataset.polTab);
            if (body) body.classList.add("active");
        });
    });

    pOn("polaroidDetailStarBtn", "click", async () => {
        if (!activePolaroidShot) return;
        activePolaroidShot.starred = !activePolaroidShot.starred;
        await savePolaroidShotToDB(activePolaroidShot);
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidCaptionInput", "input", (e) => {
        if (!activePolaroidShot) return;
        activePolaroidShot.caption = e.target.value || "";
        schedulePolaroidPreviewRender();
        schedulePolaroidEditSave(activePolaroidShot);
    });

    pOn("polaroidApplyCaptionBtn", "click", async () => {
        if (!activePolaroidShot) return;
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) {
            activePolaroidShot.caption = inp.value || "";
            inp.blur();
        }
        await commitPolaroidEditsToFullRes(activePolaroidShot);
        polDetailDirty = false;
        await runCoalescedDetailPreviewRender();
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidDefaultBorderToggle", "click", () => {
        defaultStickerWhiteBorder = !defaultStickerWhiteBorder;
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidAddCustomEmojiBtn", "click", () => {
        const inp = document.getElementById("polaroidCustomEmojiInput");
        const val = (inp ? inp.value : "").trim();
        if (!val) return;
        const firstGrapheme = Array.from(val).slice(0, 4).join("");
        addStickerToActiveShot("emoji", firstGrapheme, defaultStickerWhiteBorder);
        if (inp) inp.value = "";
    });

    function mutateSelectedSticker(mutator) {
        if (!activePolaroidShot || !selectedStickerId) return;
        ensureShotDefaults(activePolaroidShot);
        const st = activePolaroidShot.stickers.find(s => s.id === selectedStickerId);
        if (!st) return;
        mutator(st, activePolaroidShot);
        syncPolaroidEditorControlsUI();
        schedulePolaroidPreviewRender();
        schedulePolaroidEditSave(activePolaroidShot);
    }

    pOn("polStickerBorderToggleBtn", "click", () => mutateSelectedSticker((st) => { st.whiteBorder = !st.whiteBorder; }));
    pOn("polStickerSmallerBtn", "click", () => mutateSelectedSticker((st) => { st.scale = Math.max(0.35, +(st.scale - 0.15).toFixed(2)); }));
    pOn("polStickerBiggerBtn", "click", () => mutateSelectedSticker((st) => { st.scale = Math.min(2.6, +(st.scale + 0.15).toFixed(2)); }));
    pOn("polStickerRotLeftBtn", "click", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) - 12; }));
    pOn("polStickerRotRightBtn", "click", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) + 12; }));
    pOn("polStickerDeleteBtn", "click", () => mutateSelectedSticker((_, shot) => {
        shot.stickers = shot.stickers.filter(s => s.id !== selectedStickerId);
        selectedStickerId = null;
    }));

    const dCanvas = document.getElementById("polaroidDetailCanvas");
    const dStage = document.getElementById("polaroidDetailStage");
    let stickerDrag = { active: false, stickerId: null, offsetX: 0, offsetY: 0 };
    let detailWaveLastX = null;
    let detailLastVib = 0;
    let detailSwipe = { active: false, startX: 0, startY: 0 };

    if (dStage) {
        dStage.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button") || e.target === dCanvas) return;
            detailSwipe = { active: true, startX: e.clientX, startY: e.clientY };
        });
        dStage.addEventListener("pointerup", (e) => {
            if (!detailSwipe.active) return;
            detailSwipe.active = false;
            const dx = e.clientX - detailSwipe.startX;
            const dy = e.clientY - detailSwipe.startY;
            if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                if (dx < 0) navigatePolaroidDetail(1);
                else navigatePolaroidDetail(-1);
            }
        });
        dStage.addEventListener("pointercancel", () => { detailSwipe.active = false; });
    }

    if (dCanvas) {
        dCanvas.addEventListener("pointerdown", (e) => {
            if (!activePolaroidShot) return;
            ensureShotDefaults(activePolaroidShot);
            detailWaveLastX = e.clientX;
            detailSwipe = { active: false, startX: e.clientX, startY: e.clientY };

            const rect = dCanvas.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / rect.width;
            const ny = (e.clientY - rect.top) / rect.height;

            let hit = null;
            for (let i = activePolaroidShot.stickers.length - 1; i >= 0; i--) {
                const st = activePolaroidShot.stickers[i];
                const halfX = Math.max(0.11, 0.12 * (st.scale || 1.0));
                const halfY = Math.max(0.09, 0.10 * (st.scale || 1.0));
                if (Math.abs(nx - st.x) <= halfX && Math.abs(ny - st.y) <= halfY) {
                    hit = st;
                    break;
                }
            }

            if (hit) {
                e.preventDefault();
                selectedStickerId = hit.id;
                stickerDrag = { active: true, stickerId: hit.id, offsetX: nx - hit.x, offsetY: ny - hit.y };
                if (dCanvas.setPointerCapture) {
                    try { dCanvas.setPointerCapture(e.pointerId); } catch (err) { }
                }
                syncPolaroidEditorControlsUI();
                schedulePolaroidPreviewRender();
            } else {
                const hadSelected = !!selectedStickerId;
                selectedStickerId = null;
                stickerDrag.active = false;
                if (activePolaroidShot.devCompleted) {
                    detailSwipe = { active: true, startX: e.clientX, startY: e.clientY };
                }
                if (hadSelected) {
                    syncPolaroidEditorControlsUI();
                    schedulePolaroidPreviewRender();
                }
            }
        });

        dCanvas.addEventListener("pointermove", (e) => {
            if (!activePolaroidShot) return;

            if (stickerDrag.active && stickerDrag.stickerId) {
                const st = activePolaroidShot.stickers.find(s => s.id === stickerDrag.stickerId);
                if (!st) return;
                e.preventDefault();
                const rect = dCanvas.getBoundingClientRect();
                const nx = (e.clientX - rect.left) / rect.width;
                const ny = (e.clientY - rect.top) / rect.height;
                st.x = Math.max(0.04, Math.min(0.96, nx - stickerDrag.offsetX));
                st.y = Math.max(0.04, Math.min(0.96, ny - stickerDrag.offsetY));
                schedulePolaroidPreviewRender();
                return;
            }

            if (!activePolaroidShot.devCompleted && detailWaveLastX !== null) {
                const dx = Math.abs(e.clientX - detailWaveLastX);
                if (dx > 10) {
                    applyWaveBoostToShot(activePolaroidShot, dx);
                    const now = performance.now();
                    if (navigator.vibrate && now - detailLastVib > 140) {
                        navigator.vibrate(6);
                        detailLastVib = now;
                    }
                    schedulePolaroidPreviewRender();
                }
                detailWaveLastX = e.clientX;
            }
        });

        const endStickerDrag = (e) => {
            detailWaveLastX = null;
            if (stickerDrag.active) {
                stickerDrag.active = false;
                if (activePolaroidShot) schedulePolaroidEditSave(activePolaroidShot);
                return;
            }
            if (activePolaroidShot && !activePolaroidShot.devCompleted) {
                savePolaroidShotToDB(activePolaroidShot).catch(() => { });
                return;
            }
            if (detailSwipe.active && e && typeof e.clientX === "number") {
                detailSwipe.active = false;
                const dx = e.clientX - detailSwipe.startX;
                const dy = e.clientY - detailSwipe.startY;
                if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                    if (dx < 0) navigatePolaroidDetail(1);
                    else navigatePolaroidDetail(-1);
                }
            }
        };
        dCanvas.addEventListener("pointerup", endStickerDrag);
        dCanvas.addEventListener("pointercancel", () => {
            detailWaveLastX = null;
            detailSwipe.active = false;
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
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) activePolaroidShot.caption = inp.value || "";
        await commitPolaroidEditsToFullRes(activePolaroidShot);
        polDetailDirty = false;
        await exportPolaroidBatch([activePolaroidShot], "polaroid-hd.zip");
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidDeleteShotBtn", "click", async () => {
        if (!activePolaroidDetailId) return;
        if (!confirm("Eliminare questa Polaroid dalla memoria?")) return;
        const idToDel = activePolaroidDetailId;
        const oldIdx = polaroidGalleryShotIds.indexOf(idToDel);
        stopDetailDevTicker();
        await deletePolaroidShotFromDB(idToDel);
        await refreshPolaroidGalleryBadge();
        await refreshStorageSummary();

        if (polaroidGalleryShotIds.length > 0) {
            const nextId = polaroidGalleryShotIds[Math.min(oldIdx, polaroidGalleryShotIds.length - 1)];
            await openPolaroidDetail(nextId);
            return;
        }
        activePolaroidShot = null;
        activePolaroidDetailId = null;
        selectedStickerId = null;
        activeDetailInnerImg = null;
        activeDetailPreviewImg = null;
        polDetailDirty = false;
        document.getElementById("polaroidDetailModal").classList.remove("open");
        const galView = document.getElementById("view-polaroid-gallery");
        if (galView && galView.classList.contains("active")) {
            openPolaroidGallery();
        }
    });

    window.addEventListener("resize", () => {
        const dm = document.getElementById("polaroidDetailModal");
        if (dm && dm.classList.contains("open")) {
            layoutPolaroidDetailCanvas(document.getElementById("polaroidDetailCanvas"));
        }
    });
}