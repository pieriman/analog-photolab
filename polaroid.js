/* =========================================================
   POLAROID.JS — v4.0.0-phase6 (SVILUPPO CROSS-BROWSER iOS/ANDROID,
   MULTI-SELEZIONE CON PRESSIONE PROLUNGATA, CESTINO GALLERY,
   SCORRIMENTO FULLSCREEN, 10 FONT, STICKER & WHATSAPP)
   ========================================================= */

const POLAROID_STOCKS = [
    {
        id: "color-600",
        name: "Color 600",
        tag: "600 CLASSIC",
        desc: "ISO 640 • Lucida • Toni crema",
        format: "classic",
        totalRatio: 88.5 / 107.5,
        imgRatio: 907 / 932,
        padSideFrac: 0.066,
        mmLabel: "88.5×107.5mm",
        surface: "Lucida",
        devSeconds: 900,
        previewGrad: "linear-gradient(135deg, #2d5a5e, #e8b878)",
        paperId: "kodak-endura",
        optics: { ca: 0.08, barrel: 0.012, softness: 0.04, fadeBlack: 0.014, edgeBleed: 0.14 },
        colorGrade: {
            shadowLift: [-0.008, 0.014, 0.016],
            midGain: [1.01, 1.00, 0.97],
            highGain: [1.02, 1.00, 0.93]
        },
        film: {
            id: "pol-600", name: "Polaroid Color 600", iso: 640, mode: "color",
            toe: 0.018, shoulder: 0.48, contrast: 0.30, temp: 0.05, tint: -0.02,
            saturation: 0.92, shadowTemp: -0.06, highTemp: 0.06,
            halation: 0.02, halThreshold: 0.90, bloom: 0.03, grain: 0.020, grainSize: 1.24,
            matrix: [1.02, 0.01, -0.03, -0.02, 1.03, -0.01, 0.02, 0.03, 0.95]
        }
    },
    {
        id: "color-itype",
        name: "Color i-Type",
        tag: "i-TYPE",
        desc: "ISO 640 • Colori moderni vivi",
        format: "classic",
        totalRatio: 88.5 / 107.5,
        imgRatio: 907 / 932,
        padSideFrac: 0.066,
        mmLabel: "88.5×107.5mm",
        surface: "Lucida",
        devSeconds: 900,
        previewGrad: "linear-gradient(135deg, #e63946, #457b9d)",
        paperId: "fuji-crystal-glossy",
        optics: { ca: 0.05, barrel: 0.010, softness: 0.0, fadeBlack: 0.008, edgeBleed: 0.08 },
        colorGrade: {
            shadowLift: [-0.004, 0.006, 0.008],
            midGain: [1.01, 1.00, 0.99],
            highGain: [1.02, 1.00, 0.96]
        },
        film: {
            id: "pol-itype", name: "Polaroid Color i-Type", iso: 640, mode: "color",
            toe: 0.012, shoulder: 0.42, contrast: 0.36, temp: 0.02, tint: 0.0,
            saturation: 1.06, shadowTemp: -0.04, highTemp: 0.03,
            halation: 0.0, halThreshold: 0.92, bloom: 0.02, grain: 0.016, grainSize: 1.12,
            matrix: [1.03, -0.01, -0.02, -0.01, 1.02, -0.01, 0.00, 0.02, 0.98]
        }
    },
    {
        id: "sx-70",
        name: "SX-70 Classic",
        tag: "SX-70",
        desc: "ISO 160 • Ocra calda anni '70",
        format: "classic",
        totalRatio: 88.5 / 107.5,
        imgRatio: 907 / 932,
        padSideFrac: 0.066,
        mmLabel: "88.5×107.5mm",
        surface: "Spessa",
        devSeconds: 900,
        previewGrad: "linear-gradient(135deg, #b86f28, #f4c97a)",
        paperId: "kodak-endura",
        optics: { ca: 0.10, barrel: 0.014, softness: 0.06, fadeBlack: 0.016, edgeBleed: 0.16 },
        colorGrade: {
            shadowLift: [0.010, 0.014, 0.006],
            midGain: [1.04, 0.99, 0.91],
            highGain: [1.04, 1.00, 0.89]
        },
        film: {
            id: "pol-sx70", name: "Polaroid SX-70", iso: 160, mode: "color",
            toe: 0.018, shoulder: 0.54, contrast: 0.32, temp: 0.11, tint: 0.02,
            saturation: 0.94, shadowTemp: 0.02, highTemp: 0.09,
            halation: 0.03, halThreshold: 0.88, bloom: 0.04, grain: 0.018, grainSize: 1.20,
            matrix: [1.06, 0.00, -0.06, 0.02, 1.00, -0.02, -0.05, 0.04, 1.01]
        }
    },
    {
        id: "bw-600",
        name: "B&W 600 Mono",
        tag: "B&W 600",
        desc: "ISO 640 • Argento caldo B&N",
        format: "classic",
        totalRatio: 88.5 / 107.5,
        imgRatio: 907 / 932,
        padSideFrac: 0.066,
        mmLabel: "88.5×107.5mm",
        surface: "Satinata",
        devSeconds: 360,
        previewGrad: "linear-gradient(135deg, #222226, #c9c4b8)",
        paperId: "ilford-fb-warm",
        optics: { ca: 0.0, barrel: 0.012, softness: 0.04, fadeBlack: 0.020, edgeBleed: 0.12 },
        colorGrade: {
            shadowLift: [0.014, 0.012, 0.010],
            midGain: [1.02, 1.00, 0.97],
            highGain: [1.02, 1.00, 0.95]
        },
        film: {
            id: "pol-bw", name: "Polaroid B&W 600", iso: 640, mode: "bw",
            toe: 0.020, shoulder: 0.42, contrast: 0.44, temp: 0.0, tint: 0.0,
            saturation: 0.0, shadowTemp: 0.03, highTemp: 0.04,
            halation: 0.02, halThreshold: 0.90, bloom: 0.03, grain: 0.032, grainSize: 1.28,
            matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1]
        }
    },
    {
        id: "round-600",
        name: "600 Round",
        tag: "ROUND Ø",
        desc: "ISO 640 • Finestra circolare",
        format: "round",
        totalRatio: 88.5 / 107.5,
        imgRatio: 1.0,
        padSideFrac: 0.066,
        mmLabel: "88.5×107.5mm (Ø76.8)",
        surface: "Lucida",
        devSeconds: 900,
        previewGrad: "linear-gradient(135deg, #2a9d8f, #e9c46a)",
        paperId: "kodak-endura",
        optics: { ca: 0.08, barrel: 0.012, softness: 0.04, fadeBlack: 0.014, edgeBleed: 0.14 },
        colorGrade: {
            shadowLift: [-0.008, 0.014, 0.016],
            midGain: [1.01, 1.00, 0.97],
            highGain: [1.02, 1.00, 0.93]
        },
        film: {
            id: "pol-round", name: "Polaroid Round 600", iso: 640, mode: "color",
            toe: 0.018, shoulder: 0.48, contrast: 0.30, temp: 0.05, tint: -0.02,
            saturation: 0.92, shadowTemp: -0.06, highTemp: 0.06,
            halation: 0.02, halThreshold: 0.90, bloom: 0.03, grain: 0.020, grainSize: 1.24,
            matrix: [1.02, 0.01, -0.03, -0.02, 1.03, -0.01, 0.02, 0.03, 0.95]
        }
    },
    {
        id: "polaroid-go",
        name: "Polaroid Go",
        tag: "GO MINI",
        desc: "ISO 640 • Formato tascabile",
        format: "go",
        totalRatio: 53.9 / 66.6,
        imgRatio: 543 / 555,
        padSideFrac: 0.0738,
        mmLabel: "53.9×66.6mm",
        surface: "Mini Lucida",
        devSeconds: 900,
        previewGrad: "linear-gradient(135deg, #ff6b6b, #ffd166)",
        paperId: "fuji-crystal-glossy",
        optics: { ca: 0.10, barrel: 0.014, softness: 0.04, fadeBlack: 0.010, edgeBleed: 0.18 },
        colorGrade: {
            shadowLift: [-0.005, 0.010, 0.014],
            midGain: [1.02, 0.99, 0.98],
            highGain: [1.03, 1.00, 0.94]
        },
        film: {
            id: "pol-go", name: "Polaroid Go", iso: 640, mode: "color",
            toe: 0.014, shoulder: 0.40, contrast: 0.38, temp: 0.03, tint: -0.01,
            saturation: 1.06, shadowTemp: -0.05, highTemp: 0.04,
            halation: 0.02, halThreshold: 0.90, bloom: 0.02, grain: 0.022, grainSize: 1.20,
            matrix: [1.03, -0.01, -0.02, -0.01, 1.03, -0.02, 0.00, 0.02, 0.98]
        }
    }
];

const POLAROID_FRAMES = [
    { id: "classic-white", name: "Bianca", bg: "#f6f4ee", text: "#26231e", innerBorder: "rgba(0,0,0,0.16)" },
    { id: "matte-ivory", name: "Avorio", bg: "#ede2cb", text: "#3f3628", innerBorder: "rgba(65,50,25,0.22)" },
    { id: "black-frame", name: "Black", bg: "#17171a", text: "#ede7da", innerBorder: "rgba(255,255,255,0.14)" },
    { id: "gold-frame", name: "Gold", bg: "#c8a962", text: "#261d0a", innerBorder: "rgba(38,29,10,0.26)" }
];

/* 10 GOOGLE FONTS HANDWRITING */
const POLAROID_FONTS = [
    { id: "caveat", name: "Caveat", family: "Caveat", label: "Pennarello", css: '"Caveat", cursive', weight: "600", sizeMul: 1.15 },
    { id: "permanent-marker", name: "Marker", family: "Permanent Marker", label: "Sharpie", css: '"Permanent Marker", cursive', weight: "400", sizeMul: 0.90 },
    { id: "shadows-into-light", name: "Shadows", family: "Shadows Into Light", label: "Diario", css: '"Shadows Into Light", cursive', weight: "400", sizeMul: 1.00 },
    { id: "indie-flower", name: "Indie", family: "Indie Flower", label: "Morbido", css: '"Indie Flower", cursive', weight: "400", sizeMul: 0.98 },
    { id: "patrick-hand", name: "Patrick", family: "Patrick Hand", label: "Ordinato", css: '"Patrick Hand", cursive', weight: "400", sizeMul: 1.02 },
    { id: "kalam", name: "Kalam", family: "Kalam", label: "Biro", css: '"Kalam", cursive', weight: "700", sizeMul: 0.96 },
    { id: "homemade-apple", name: "Apple", family: "Homemade Apple", label: "Stilografica", css: '"Homemade Apple", cursive', weight: "400", sizeMul: 0.78 },
    { id: "reenie-beanie", name: "Reenie", family: "Reenie Beanie", label: "Penna Veloce", css: '"Reenie Beanie", cursive', weight: "400", sizeMul: 1.26 },
    { id: "gloria-hallelujah", name: "Gloria", family: "Gloria Hallelujah", label: "Spontaneo", css: '"Gloria Hallelujah", cursive', weight: "400", sizeMul: 0.86 },
    { id: "nothing-you-could-do", name: "Nothing", family: "Nothing You Could Do", label: "Calligrafico", css: '"Nothing You Could Do", cursive', weight: "400", sizeMul: 0.94 }
];

const POLAROID_INK_COLORS = [
    { id: "auto", name: "Auto", hex: null },
    { id: "black", name: "Nero", hex: "#201e1a" },
    { id: "blue", name: "Blu Biro", hex: "#1b4494" },
    { id: "red", name: "Rosso", hex: "#b82520" },
    { id: "gold", name: "Oro", hex: "#d6a43e" },
    { id: "white", name: "Bianco", hex: "#f5f2ea" }
];

/* GALLERIA STICKER ANALOGICI VECTOR SVG (100% OFFLINE) */
const ANALOG_SVG_STICKERS = [
    {
        id: "washi-kraft",
        label: "Washi Kraft",
        defaultBorder: false,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><path d="M8 10 L172 8 L166 22 L173 36 L167 54 L9 56 L14 40 L6 24 Z" fill="rgba(205,168,118,0.86)" stroke="rgba(140,104,58,0.35)" stroke-width="1.5"/><path d="M18 18 L156 17 M20 32 L154 31 M16 46 L158 45" stroke="rgba(255,255,255,0.22)" stroke-width="1.2" stroke-dasharray="6 4"/></svg>`
    },
    {
        id: "washi-stripes",
        label: "Washi Righe",
        defaultBorder: false,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><defs><pattern id="st" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><rect width="8" height="16" fill="#e65f52"/><rect x="8" width="8" height="16" fill="#f7eedc"/></pattern></defs><path d="M6 12 L174 10 L169 27 L174 41 L169 54 L8 55 L13 38 L5 24 Z" fill="url(#st)" opacity="0.88"/></svg>`
    },
    {
        id: "washi-mint",
        label: "Washi Menta",
        defaultBorder: false,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><path d="M8 11 L171 9 L166 25 L173 40 L166 54 L9 55 L14 39 L7 25 Z" fill="rgba(128,196,174,0.86)"/><circle cx="42" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="76" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="110" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="144" cy="32" r="4" fill="#fff" opacity="0.55"/></svg>`
    },
    {
        id: "stamp-instant",
        label: "INSTANT",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><rect x="8" y="14" width="144" height="52" rx="8" fill="#d94e3f" stroke="#8a2419" stroke-width="3"/><rect x="14" y="20" width="132" height="40" rx="4" fill="none" stroke="#fff4e6" stroke-width="2" stroke-dasharray="5 3"/><text x="80" y="48" text-anchor="middle" font-family="monospace" font-weight="900" font-size="24" fill="#fffaf0" letter-spacing="2">INSTANT</text></svg>`
    },
    {
        id: "stamp-memories",
        label: "MEMORIES",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><circle cx="80" cy="45" r="38" fill="#2c5e8a" stroke="#183a59" stroke-width="3"/><circle cx="80" cy="45" r="31" fill="none" stroke="#f5efe0" stroke-width="1.8" stroke-dasharray="4 3"/><text x="80" y="41" text-anchor="middle" font-family="monospace" font-weight="900" font-size="11" fill="#ffd98e">MEMORIES</text><text x="80" y="57" text-anchor="middle" font-family="monospace" font-weight="800" font-size="10" fill="#ffffff">★ ANALOG ★</text></svg>`
    },
    {
        id: "badge-35mm",
        label: "600 FILM",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 90"><rect x="10" y="15" width="130" height="60" rx="10" fill="#1b1b20" stroke="#e0a13c" stroke-width="3"/><rect x="16" y="21" width="118" height="10" fill="#e63946"/><rect x="16" y="31" width="118" height="8" fill="#f4a261"/><text x="75" y="61" text-anchor="middle" font-family="monospace" font-weight="900" font-size="21" fill="#ffffff">POLAROID</text></svg>`
    },
    {
        id: "doodle-heart",
        label: "Cuore Penna",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M60 98 C25 74 14 50 22 32 C30 16 50 18 60 34 C70 18 90 16 98 32 C106 50 95 74 60 98 Z" fill="#e84855" stroke="#9e1c28" stroke-width="4" stroke-linejoin="round"/><path d="M35 36 C38 28 46 27 50 31" fill="none" stroke="#ffd2d6" stroke-width="4" stroke-linecap="round"/></svg>`
    },
    {
        id: "doodle-star",
        label: "Stella",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><polygon points="60,12 73,42 106,45 81,67 88,99 60,82 32,99 39,67 14,45 47,42" fill="#f4b942" stroke="#b57a14" stroke-width="4" stroke-linejoin="round"/></svg>`
    },
    {
        id: "doodle-sparkles",
        label: "Sparkles",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M52 16 Q54 48 86 50 Q54 52 52 84 Q50 52 18 50 Q50 48 52 16 Z" fill="#ffd15c" stroke="#c98b18" stroke-width="3"/><path d="M90 66 Q91 82 107 83 Q91 84 90 100 Q89 84 73 83 Q89 82 90 66 Z" fill="#ffe48f" stroke="#c98b18" stroke-width="2.5"/></svg>`
    },
    {
        id: "doodle-arrow",
        label: "Freccia",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 90"><path d="M16 64 Q56 18 112 36" fill="none" stroke="#ff6242" stroke-width="8" stroke-linecap="round"/><path d="M95 20 L118 37 L93 51" fill="none" stroke="#ff6242" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    },
    {
        id: "paperclip",
        label: "Graffetta",
        defaultBorder: false,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 130"><path d="M36 28 L36 92 A14 14 0 0 0 64 92 L64 24 A20 20 0 0 0 24 24 L24 88 A24 24 0 0 0 72 88 L72 34" fill="none" stroke="#c9ced6" stroke-width="7" stroke-linecap="round"/><path d="M36 28 L36 92 A14 14 0 0 0 64 92 L64 24 A20 20 0 0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="0.7"/></svg>`
    },
    {
        id: "stamp-love",
        label: "LOVE",
        defaultBorder: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 80"><rect x="10" y="14" width="130" height="52" rx="26" fill="#ff5c77" stroke="#b52641" stroke-width="3"/><text x="75" y="49" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="25" fill="#ffffff" letter-spacing="3">♥ LOVE</text></svg>`
    }
];

const STICKER_CATEGORIES = [
    { id: "analog", name: "Analog & Washi", type: "analog" },
    { id: "love", name: "Amore", emojis: ["❤️", "💖", "🫶", "💋", "✨", "🔥", "🥹", "😍", "💐", "🌹", "💌", "🦋"] },
    { id: "travel", name: "Viaggi & Foto", emojis: ["📸", "✈️", "🌴", "🌊", "☀️", "🗺️", "🛵", "⛺", "🏔️", "🌅", "🏖️", "🧭"] },
    { id: "party", name: "Feste & Cibo", emojis: ["🥂", "🎂", "🎉", "🎵", "🪩", "🕶️", "🍕", "☕", "🍦", "🍓", "🐾", "⭐"] }
];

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
let activeStickerCatId = "analog";
let defaultStickerWhiteBorder = true;
let selectedStickerId = null;

let stickerSpriteCache = new Map();
let twemojiImgCache = new Map();
let analogSvgImgCache = new Map();
let loadedFontsCache = new Set();

let polEditSaveTimer = null;
let isRenderingDetailPreview = false;
let queuedDetailPreview = false;
let detailPreviewRafPending = false;
let detailDevTicker = null;
let detailDevTickerToken = 0;
let polaroidDetailOpenToken = 0;
let galleryDevTicker = null;
let galleryRenderToken = 0;

let livePolAnimId = null;
let livePolActiveShot = null;
let livePolForceFinish = null;
let polSaveQueue = Promise.resolve();
let polSavePendingJobs = 0;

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

/* Sviluppo progressivo cross-browser (funziona anche su Safari iOS senza ctx.filter) */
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

        // Desaturazione compatibile Safari per pellicole B&N
        if (isBW) {
            ctx.globalCompositeOperation = "saturation";
            ctx.globalAlpha = 1.0;
            ctx.fillStyle = "#808080";
            ctx.fillRect(x, y, w, h);
        }
        ctx.restore();
    }

    // Sfumatura iniziale verde-ciano da reazione chimica che si dissolve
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
            new Promise(r => setTimeout(r, 1200))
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
        ctx.fillStyle = frameStyle.id === "matte-ivory" ? "rgba(120, 95, 50, 0.025)" : "rgba(0,0,0,0.012)";
        for (let i = 0; i < 650; i++) {
            const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
            const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
            ctx.fillRect(rx * geo.totalW, ry * geo.totalH, 2, 2);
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
        flashBtn.classList.toggle("active", polaroidFlashEnabled);
        if (!polaroidFlashEnabled) {
            flashBtn.textContent = "⚡ OFF";
        } else if (facingMode === "user") {
            flashBtn.textContent = "⚡ SCHERMO";
        } else if (hardwareFlashSupport.hasTorch) {
            flashBtn.textContent = "⚡ LED";
        } else {
            flashBtn.textContent = "⚡ ON";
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
    stopActiveMediaTracks();
    const localSession = ++cameraSessionSeq;
    const video = document.getElementById("polaroidVideo");
    const fallback = document.getElementById("polaroidFallbackMsg");
    const targetFacing = facingMode;
    const videoConstraints = await getCameraConstraintsForMode(targetFacing);
    if (localSession !== cameraSessionSeq) return;

    try {
        const stream = await openCameraStreamWithRetry(videoConstraints, localSession, targetFacing);
        if (!stream || localSession !== cameraSessionSeq) {
            if (stream) stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { } });
            return;
        }
        mediaStream = stream;
        if (video) {
            video.srcObject = mediaStream;
            video.style.display = "block";
            await withTimeout(video.play(), 1200, undefined);
        }
        if (localSession !== cameraSessionSeq) return;
        if (fallback) fallback.style.display = "none";
        await detectFlashCapabilities();
        if (localSession !== cameraSessionSeq) return;
        updatePolaroidUI();
    } catch (err) {
        if (localSession === cameraSessionSeq) {
            if (video) video.style.display = "none";
            if (fallback) fallback.style.display = "flex";
        }
    }
}

function stopGalleryDevTicker() {
    if (galleryDevTicker !== null) {
        clearTimeout(galleryDevTicker);
        galleryDevTicker = null;
    }
    galleryRenderToken++;
}

function enterPolaroidMode() {
    stopGalleryDevTicker();
    polaroidCapturing = false;
    const tGrid = document.getElementById("polaroidThirdsGrid");
    const tBtn = document.getElementById("polaroidThirdsToggleBtn");
    if (tGrid) tGrid.classList.toggle("visible", thirdsVisible);
    if (tBtn) tBtn.classList.toggle("active", thirdsVisible);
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
    chin.textContent = "Sviluppo chimico...";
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
            if (devFinished) {
                savedShot.devCompleted = true;
            }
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

    function onWavePointerMove(e) {
        if (devFinished) return;
        const x = e.clientX;
        if (lastWaveX !== null && Math.abs(x - lastWaveX) > 10) {
            const add = Math.min(165, Math.abs(x - lastWaveX) * 2.6);
            localBoostMs = Math.min(devDurationMs * 0.52, localBoostMs + add);
            if (livePolActiveShot) {
                livePolActiveShot.devBoostMs = localBoostMs;
            }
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

    function tick() {
        if (!tray.classList.contains("open")) {
            if (livePolActiveShot) {
                livePolActiveShot.devBoostMs = Math.max(livePolActiveShot.devBoostMs || 0, localBoostMs);
                savePolaroidShotToDB(livePolActiveShot).catch(() => { });
            }
            livePolAnimId = null;
            return;
        }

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

async function processPolaroidInQueue(croppedCanvas, stock, frameStyle, ldEV, flashRequested, flashFired, hardwareFlashFired, flashMode, devStartedAtMs) {
    const flashBoost = 0.0;
    const frameStub = {
        exposureEV: ldEV + flashBoost - 0.10,
        aperture: 4.0,
        defectSeed: Math.random(),
        defects: createDefaultFrameDefects(Math.random()),
        grade: stock.colorGrade || null,
        optics: {
            ca: stock.optics.ca,
            barrel: stock.optics.barrel,
            softness: stock.optics.softness,
            fadeBlack: stock.optics.fadeBlack,
            flashFalloff: 0.0
        }
    };
    const fullTargetDim = Math.min(MAX_GL_TEX, 3072, Math.max(croppedCanvas.width, croppedCanvas.height));
    // Modalità 3: positivo istantaneo, senza carta RA-4 o viraggio da ingranditore.
    renderFrameWithWebGL(croppedCanvas, stock.film, frameStub, 0, null, false, fullTargetDim, 3);
    croppedCanvas.width = 0; croppedCanvas.height = 0;

    const innerW = glCanvas.width;
    const innerH = glCanvas.height;
    const innerCanvas = document.createElement("canvas");
    innerCanvas.width = innerW;
    innerCanvas.height = innerH;
    innerCanvas.getContext("2d").drawImage(glCanvas, 0, 0, innerW, innerH);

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
        flash: !!flashFired,
        flashRequested: !!flashRequested,
        hardwareFlashFired: !!hardwareFlashFired,
        flashMode: flashMode || "off",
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

function captureAndDevelopPolaroidInstant(croppedCanvas, flashRequested = false, flashFired = false, hardwareFlashFired = false, flashMode = "off") {
    const stock = getPolaroidStock();
    const frameStyle = getPolaroidFrameStyle();
    const ldSnapshot = polaroidLdEV;
    const devStartedAtMs = Date.now();

    const previewCanvas = buildPolaroidFastPreview(croppedCanvas, stock);

    polSavePendingJobs++;
    const bgJob = polSaveQueue.then(async () => {
        await new Promise(r => setTimeout(r, 80));
        return processPolaroidInQueue(croppedCanvas, stock, frameStyle, ldSnapshot, flashRequested, flashFired, hardwareFlashFired, flashMode, devStartedAtMs);
    });
    polSaveQueue = bgJob.catch(() => null);
    bgJob.then(
        () => { polSavePendingJobs = Math.max(0, polSavePendingJobs - 1); },
        () => { polSavePendingJobs = Math.max(0, polSavePendingJobs - 1); }
    );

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

async function updatePolaroidSelectionUI(shotsSnapshot = null) {
    const shots = shotsSnapshot || await getAllPolaroidShotsFromDB();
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

async function openPolaroidGallery(origin = null, silentRefresh = false) {
    stopGalleryDevTicker();
    const renderToken = galleryRenderToken;
    const pendingQueueAtOpen = polSaveQueue;
    const hadPendingSaves = polSavePendingJobs > 0;
    if (origin) polaroidGalleryOrigin = origin;
    const backBtn = document.getElementById("polaroidGalleryBackCamBtn");
    if (backBtn) {
        backBtn.textContent = polaroidGalleryOrigin === "view-home" ? "← Home" : "← Camera";
    }

    // Cambia vista subito: il tempo di attesa dei salvataggi non deve bloccare la navigazione.
    // Nei refresh in background mantieni visibile la griglia esistente fino al nuovo snapshot.
    if (!silentRefresh) {
        switchView("view-polaroid-gallery");
        const loadingGrid = document.getElementById("polaroidGalleryGrid");
        const loadingEmpty = document.getElementById("polaroidGalleryEmpty");
        if (loadingGrid) loadingGrid.replaceChildren();
        if (loadingEmpty) {
            loadingEmpty.style.display = "block";
            loadingEmpty.textContent = "Caricamento fotografie…";
        }
    } else {
        const currentView = document.getElementById("view-polaroid-gallery");
        if (!currentView || !currentView.classList.contains("active")) return;
    }

    // Mostra subito gli scatti già persistiti: non bloccare la libreria aspettando l'elaborazione
    // di un fotogramma appena acquisito. Se esistono salvataggi pendenti, aggiorna la griglia
    // quando la coda termina, ma solo se l'utente è ancora nella galleria corrente.
    if (renderToken !== galleryRenderToken || !document.getElementById("view-polaroid-gallery")?.classList.contains("active")) return;
    const shots = (await getAllPolaroidShotsFromDB()).sort((a, b) => b.createdAt - a.createdAt);
    if (renderToken !== galleryRenderToken || !document.getElementById("view-polaroid-gallery")?.classList.contains("active")) return;
    polaroidGalleryShotIds = shots.map(s => s.id);

    // Ripulisci eventuali ID selezionati non più esistenti
    const existingSet = new Set(polaroidGalleryShotIds);
    Array.from(polaroidSelectedIds).forEach(id => {
        if (!existingSet.has(id)) polaroidSelectedIds.delete(id);
    });
    if (shots.length === 0) polaroidMultiMode = false;

    const grid = document.getElementById("polaroidGalleryGrid");
    const empty = document.getElementById("polaroidGalleryEmpty");
    if (!grid || !empty || renderToken !== galleryRenderToken) return;
    grid.replaceChildren();

    const developingCells = [];

    if (shots.length === 0) {
        empty.style.display = "block";
        empty.textContent = "Nessuna fotografia salvata";
    } else {
        empty.style.display = "none";
        for (let shotIndex = 0; shotIndex < shots.length; shotIndex++) {
            if (renderToken !== galleryRenderToken) return;
            const shot = shots[shotIndex];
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
                    const releaseThumbUrl = () => URL.revokeObjectURL(u);
                    img.onload = releaseThumbUrl;
                    img.onerror = releaseThumbUrl;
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

            // Gestione Long-Press per selezione multipla vs Tap per aprire a tutto schermo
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
            if ((shotIndex + 1) % 32 === 0) {
                await polWaitPaint();
                if (renderToken !== galleryRenderToken) return;
            }
        }
    }

    syncPolaroidMultiCellsInPlace();

    if (developingCells.length > 0) {
        const renderDevelopingCells = async () => {
            if (renderToken !== galleryRenderToken) return;
            const galView = document.getElementById("view-polaroid-gallery");
            if (!galView || !galView.classList.contains("active")) return;
            let anyStillDeveloping = false;
            for (const item of developingCells) {
                if (renderToken !== galleryRenderToken) return;
                const prog = getShotDevProgress(item.shot);
                const img = await item.innerImgPromise;
                if (!img || renderToken !== galleryRenderToken) continue;
                const sheetRes = await renderPolaroidSheetCanvas(img, item.stock, item.frameStyle, {
                    caption: item.shot.caption || "",
                    fontId: item.shot.fontId,
                    inkColor: item.shot.inkColor,
                    stickers: item.shot.stickers,
                    maxSideOverride: 280,
                    devProgress: prog
                });
                if (renderToken !== galleryRenderToken) {
                    sheetRes.canvas.width = 0;
                    sheetRes.canvas.height = 0;
                    return;
                }
                item.miniCanvas.width = sheetRes.canvas.width;
                item.miniCanvas.height = sheetRes.canvas.height;
                const miniCtx = item.miniCanvas.getContext("2d");
                if (miniCtx) miniCtx.drawImage(sheetRes.canvas, 0, 0);
                sheetRes.canvas.width = 0;
                sheetRes.canvas.height = 0;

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
            if (renderToken === galleryRenderToken && anyStillDeveloping) {
                // setTimeout parte solo al termine del render precedente: niente sovrapposizioni.
                galleryDevTicker = setTimeout(() => renderDevelopingCells().catch(() => { }), 900);
            }
        };
        renderDevelopingCells().catch(err => console.warn("Anteprima sviluppo Polaroid:", err));
    }

    await updatePolaroidSelectionUI(shots);
    if (renderToken !== galleryRenderToken || !document.getElementById("view-polaroid-gallery")?.classList.contains("active")) return;

    if (hadPendingSaves) {
        pendingQueueAtOpen.then(() => {
            if (renderToken === galleryRenderToken && polSavePendingJobs === 0) {
                const currentView = document.getElementById("view-polaroid-gallery");
                if (currentView && currentView.classList.contains("active")) {
                    openPolaroidGallery(null, true);
                }
            }
        }).catch(() => { });
    }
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
        txt.textContent = `🧪 Sviluppo chimico... ${formatDevRemainingStr(shot)} (${Math.round(p * 100)}%) • sventola col dito!`;
    }
}

async function runCoalescedDetailPreviewRender() {
    if (!activeDetailInnerImg || !activePolaroidShot) return;
    if (isRenderingDetailPreview) {
        queuedDetailPreview = true;
        return;
    }
    isRenderingDetailPreview = true;
    try {
        do {
            queuedDetailPreview = false;
            const shot = activePolaroidShot;
            if (!shot) break;
            ensureShotDefaults(shot);
            const stock = getPolaroidStock(shot.stockId);
            const frameStyle = getPolaroidFrameStyle(shot.frameId);
            const devP = getShotDevProgress(shot);
            updateDetailDevBannerUI(shot);

            const res = await renderPolaroidSheetCanvas(activeDetailInnerImg, stock, frameStyle, {
                caption: shot.caption || "",
                fontId: shot.fontId,
                inkColor: shot.inkColor,
                stickers: shot.stickers,
                maxSideOverride: 950,
                selectedStickerIdForUi: selectedStickerId,
                devProgress: devP
            });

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
        isRenderingDetailPreview = false;
    }
}

function schedulePolaroidPreviewRender() {
    if (detailPreviewRafPending) return;
    detailPreviewRafPending = true;
    requestAnimationFrame(() => {
        detailPreviewRafPending = false;
        runCoalescedDetailPreviewRender();
    });
}

async function commitPolaroidEditsToFullRes(shot) {
    if (!shot || !shot.innerBlob) return shot;
    ensureShotDefaults(shot);
    const innerImg = (activePolaroidShot && activePolaroidShot.id === shot.id && activeDetailInnerImg)
        ? activeDetailInnerImg
        : await loadImageFromSource(shot.innerBlob);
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
    clearTimeout(polEditSaveTimer);
    polEditSaveTimer = setTimeout(() => {
        commitPolaroidEditsToFullRes(shot).catch(() => { });
    }, 320);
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
    detailDevTickerToken++;
    if (detailDevTicker !== null) {
        clearTimeout(detailDevTicker);
        detailDevTicker = null;
    }
}

async function openPolaroidDetail(shotId) {
    const openToken = ++polaroidDetailOpenToken;
    stopGalleryDevTicker();
    stopDetailDevTicker();
    const shots = (await getAllPolaroidShotsFromDB()).sort((a, b) => b.createdAt - a.createdAt);
    if (openToken !== polaroidDetailOpenToken) return;
    polaroidGalleryShotIds = shots.map(s => s.id);
    const shot = shots.find(s => s.id === shotId);
    if (!shot) return;
    ensureShotDefaults(shot);
    activePolaroidShot = shot;
    activePolaroidDetailId = shot.id;
    selectedStickerId = null;

    let detailImage = null;
    if (shot.innerBlob) {
        detailImage = await loadImageFromSource(shot.innerBlob);
    } else if (shot.sheetBlob) {
        detailImage = await loadImageFromSource(shot.sheetBlob);
    }
    if (openToken !== polaroidDetailOpenToken) return;
    activeDetailInnerImg = detailImage;

    const inp = document.getElementById("polaroidCaptionInput");
    if (inp) inp.value = shot.caption || "";

    const tray = document.getElementById("polaroidDevTray");
    if (tray) tray.classList.remove("open");

    syncPolaroidEditorControlsUI();
    const detailModal = document.getElementById("polaroidDetailModal");
    if (detailModal) detailModal.classList.add("open");
    if (typeof ensureBackGuard === "function") ensureBackGuard();
    await runCoalescedDetailPreviewRender();
    if (openToken !== polaroidDetailOpenToken || !activePolaroidShot || activePolaroidShot.id !== shot.id) return;

    if (getShotDevProgress(shot) < 1.0) {
        const tickerToken = detailDevTickerToken;
        const tick = async () => {
            if (tickerToken !== detailDevTickerToken) return;
            if (!activePolaroidShot || activePolaroidShot.id !== shot.id) {
                stopDetailDevTicker();
                return;
            }
            const currentShot = activePolaroidShot;
            const progress = getShotDevProgress(currentShot);
            schedulePolaroidPreviewRender();
            if (progress >= 1.0) {
                detailDevTicker = null;
                currentShot.devCompleted = true;
                await savePolaroidShotToDB(currentShot).catch(error => console.warn("Salvataggio sviluppo Polaroid:", error));
                if (tickerToken === detailDevTickerToken && activePolaroidShot && activePolaroidShot.id === shot.id) {
                    refreshPolaroidGalleryBadge().catch(() => { });
                }
                return;
            }
            // Il tick successivo parte solo quando il precedente ha terminato: niente callback sovrapposte.
            if (tickerToken === detailDevTickerToken) {
                detailDevTicker = setTimeout(() => tick().catch(error => console.warn("Aggiornamento sviluppo Polaroid:", error)), 160);
            }
        };
        detailDevTicker = setTimeout(() => tick().catch(error => console.warn("Aggiornamento sviluppo Polaroid:", error)), 160);
    }
}

async function navigatePolaroidDetail(delta) {
    if (!activePolaroidDetailId || !polaroidGalleryShotIds.length) return;
    const idx = polaroidGalleryShotIds.indexOf(activePolaroidDetailId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= polaroidGalleryShotIds.length) return;

    clearTimeout(polEditSaveTimer);
    if (activePolaroidShot) {
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) activePolaroidShot.caption = inp.value || "";
        await commitPolaroidEditsToFullRes(activePolaroidShot);
    }
    await openPolaroidDetail(polaroidGalleryShotIds[nextIdx]);
}

async function closePolaroidDetailModal() {
    polaroidDetailOpenToken++;
    clearTimeout(polEditSaveTimer);
    stopDetailDevTicker();
    if (activePolaroidShot) {
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) activePolaroidShot.caption = inp.value || "";
        await commitPolaroidEditsToFullRes(activePolaroidShot);
    }
    selectedStickerId = null;
    activePolaroidShot = null;
    activePolaroidDetailId = null;
    activeDetailInnerImg = null;
    document.getElementById("polaroidDetailModal").classList.remove("open");
    await refreshPolaroidGalleryBadge();
    const galView = document.getElementById("view-polaroid-gallery");
    if (galView && galView.classList.contains("active")) {
        openPolaroidGallery();
    }
}

/* =========================================================
   CONDIVISIONE WHATSAPP (FOTO JPG VS DOCUMENTO PDF 100%)
   ========================================================= */
let pendingShareShotId = null;
let pendingSharePrepared = null;
let pendingSharePrepareToken = 0;

function setPolaroidShareBusy(isBusy) {
    ["polaroidShareAsPhotoBtn", "polaroidShareAsDocBtn", "polaroidShareSaveJpgBtn"].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.disabled = !!isBusy;
    });
    const sub = document.querySelector("#polaroidShareModal .pol-share-sub");
    if (sub) sub.textContent = isBusy
        ? "Preparazione del file ad alta qualità… attendi qualche secondo."
        : "Scegli come condividere. Su telefoni compatibili si aprirà il menu di condivisione, dove potrai scegliere WhatsApp.";
}

function openPolaroidShareModal(shotId) {
    pendingShareShotId = shotId;
    pendingSharePrepared = null;
    const token = ++pendingSharePrepareToken;
    const modal = document.getElementById("polaroidShareModal");
    if (modal) modal.classList.add("open");
    setPolaroidShareBusy(true);
    if (typeof ensureBackGuard === "function") ensureBackGuard();

    // Tutto il lavoro asincrono avviene PRIMA che l'utente prema il pulsante di condivisione.
    (async () => {
        let shot = (activePolaroidShot && activePolaroidShot.id === shotId)
            ? activePolaroidShot
            : (await getAllPolaroidShotsFromDB()).find(s => s.id === shotId);
        if (token !== pendingSharePrepareToken) return;
        if (!shot) throw new Error("Fotografia non trovata nell'archivio.");
        if (activePolaroidShot && activePolaroidShot.id === shot.id) {
            const inp = document.getElementById("polaroidCaptionInput");
            if (inp) activePolaroidShot.caption = inp.value || "";
        }
        shot.devCompleted = true;
        await commitPolaroidEditsToFullRes(shot);
        if (token !== pendingSharePrepareToken) return;
        if (!shot.sheetBlob) throw new Error("Impossibile generare l'immagine finale.");
        const stock = getPolaroidStock(shot.stockId);
        const baseName = `polaroid-${stock.id}-${Date.now().toString().slice(-4)}`;
        const jpgFile = new File([shot.sheetBlob], `${baseName}.jpg`, { type: "image/jpeg" });
        const pdfBlob = await buildSingleImagePdfBlob(shot.sheetBlob, shot.width || 1800, shot.height || 2186);
        if (token !== pendingSharePrepareToken) return;
        const pdfFile = new File([pdfBlob], `${baseName}-HD.pdf`, { type: "application/pdf" });
        pendingSharePrepared = { shot, jpgFile, pdfFile, shotId };
        setPolaroidShareBusy(false);
    })().catch(err => {
        if (token !== pendingSharePrepareToken) return;
        pendingSharePrepared = null;
        setPolaroidShareBusy(false);
        const sub = document.querySelector("#polaroidShareModal .pol-share-sub");
        if (sub) sub.textContent = err && err.message ? err.message : "Errore durante la preparazione del file.";
    })();
}

function closePolaroidShareModal() {
    // Impedisce a una preparazione JPG/PDF ancora in corso di aggiornare una modale chiusa.
    pendingSharePrepareToken++;
    pendingSharePrepared = null;
    pendingShareShotId = null;
    const modal = document.getElementById("polaroidShareModal");
    if (modal) modal.classList.remove("open");
}

function sharePolaroidWithMode(mode) {
    const prepared = pendingSharePrepared;
    if (!prepared || prepared.shotId !== pendingShareShotId) {
        alert("Il file è ancora in preparazione. Attendi che il pulsante sia disponibile.");
        return;
    }
    const { shot, jpgFile, pdfFile } = prepared;
    const fileToShare = mode === "doc-pdf" ? pdfFile : jpgFile;

    if (mode === "save-jpg") {
        if (!downloadSingleBlob(fileToShare, fileToShare.name)) return;
        shot.savedLocally = true;
        savePolaroidShotToDB(shot).catch(() => { });
        closePolaroidShareModal();
        refreshPolaroidGalleryBadge().catch(() => { });
        return;
    }

    // IMPORTANT: navigator.share viene invocato immediatamente nel gesto click,
    // senza await, IndexedDB, rendering o chiusura modale prima della chiamata.
    if (navigator.share && navigator.canShare) {
        let canShareFiles = false;
        try { canShareFiles = navigator.canShare({ files: [fileToShare] }); } catch (e) { }
        if (canShareFiles) {
            let sharePromise;
            try {
                sharePromise = navigator.share({ files: [fileToShare], title: "Analog Lab", text: shot.caption || "" });
            } catch (err) {
                sharePromise = Promise.reject(err);
            }
            closePolaroidShareModal();
            sharePromise.then(() => {
                shot.savedLocally = true;
                savePolaroidShotToDB(shot).catch(() => { });
                refreshPolaroidGalleryBadge().catch(() => { });
            }).catch(err => {
                if (err && err.name === "AbortError") return;
                alert("La condivisione non è stata completata. Puoi salvare il JPG e allegarlo manualmente in WhatsApp.");
            });
            return;
        }
    }

    // Fallback reale: download del file. wa.me NON può allegare file automaticamente.
    if (!downloadSingleBlob(fileToShare, fileToShare.name)) return;
    shot.savedLocally = true;
    savePolaroidShotToDB(shot).catch(() => { });
    closePolaroidShareModal();
    refreshPolaroidGalleryBadge().catch(() => { });
    const sub = "File salvato. Apri WhatsApp e allegalo dalla galleria o come documento: il browser non consente a un link wa.me di inserire automaticamente un allegato.";
    alert(sub);
}

async function exportPolaroidBatch(shotsToExport, zipName) {
    if (!shotsToExport.length) {
        alert("Seleziona almeno una Polaroid oppure clicca 'Salva Tutte'.");
        return;
    }
    const items = [];
    const includedShots = [];
    for (let i = 0; i < shotsToExport.length; i++) {
        const s = shotsToExport[i];
        const stock = getPolaroidStock(s.stockId);
        if (s.sheetBlob) {
            items.push({
                name: `polaroid-${stock.id}-${String(i + 1).padStart(2, "0")}.jpg`,
                blob: s.sheetBlob
            });
            includedShots.push(s);
        }
    }
    const downloadStarted = await downloadImagesBatch(items, zipName);
    if (!downloadStarted) return;
    for (const shot of includedShots) {
        shot.savedLocally = true;
        await savePolaroidShotToDB(shot);
    }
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

    const pOn = (id, ev, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener(ev, fn);
    };

    pOn("polaroidExitBtn", "click", async () => {
        stopCamera();
        stopGalleryDevTicker();
        if (livePolAnimId) cancelAnimationFrame(livePolAnimId);
        if (livePolActiveShot) await savePolaroidShotToDB(livePolActiveShot);
        polaroidCapturing = false;
        await Promise.race([polSaveQueue.catch(() => null), new Promise(r => setTimeout(r, 1000))]);
        refreshHomeStatus();
        refreshStorageSummary();
        switchView("view-home");
    });

    pOn("polaroidOpenGalleryBtn", "click", () => {
        if (polaroidCapturing) return;
        stopCamera();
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

    // Multi-selezione Gallery Polaroid & Cestino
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
        if (!confirm(`Eliminare definitivamente ${cnt} ${cnt === 1 ? "Polaroid" : "Polaroid"} dalla memoria?`)) return;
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
        const tGrid = document.getElementById("polaroidThirdsGrid");
        const tBtn = document.getElementById("polaroidThirdsToggleBtn");
        if (tGrid) tGrid.classList.toggle("visible", thirdsVisible);
        if (tBtn) tBtn.classList.toggle("active", thirdsVisible);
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
        if (typeof ensureBackGuard === "function") ensureBackGuard();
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

    pOn("polaroidOpenEjectedBtn", async () => {
        if (livePolActiveShot) {
            await savePolaroidShotToDB(livePolActiveShot);
            openPolaroidDetail(livePolActiveShot.id);
        }
    });

    pOn("polaroidEjectWhatsappBtn", () => {
        if (livePolActiveShot) openPolaroidShareModal(livePolActiveShot.id);
    });

    pOn("polaroidDetailCompleteDevBtn", async () => {
        if (!activePolaroidShot) return;
        activePolaroidShot.devCompleted = true;
        stopDetailDevTicker();
        await savePolaroidShotToDB(activePolaroidShot);
        await runCoalescedDetailPreviewRender();
        refreshPolaroidGalleryBadge().catch(() => { });
    });

    pOn("polaroidShutterBtn", "click", async () => {
        if (polaroidCapturing) return;
        if (isCameraRestarting) {
            await withTimeout(cameraRestartPromise, 1500, null);
        }
        const video = document.getElementById("polaroidVideo");
        if (!mediaStream || !video || video.readyState < 2 || video.videoWidth === 0) {
            alert("Fotocamera live non ancora pronta: tocca il pulsante a 4 pallini colorati in basso a sinistra per caricare una foto dalla galleria!");
            return;
        }
        polaroidCapturing = true;
        const useFlash = polaroidFlashEnabled;
        const curtain = document.getElementById("polaroidCurtain");

        try {
            const stock = getPolaroidStock();
            const { canvas: capCanvas, hardwareFlashFired, flashFired, flashRequested, flashMode } = await captureFrameWithSyncedFlash(video, stock.imgRatio, {
                useFlash,
                maxLongSide: 2400,
                curtainEl: curtain,
                curtainMinMs: 110,
                restartStreamFn: startPolaroidCameraStream,
                onShutterFire: () => playPolaroidEjectSound(useFlash)
            });
            if (!capCanvas) return;
            await polWaitPaint();
            captureAndDevelopPolaroidInstant(capCanvas, flashRequested, flashFired, hardwareFlashFired, flashMode);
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
            captureAndDevelopPolaroidInstant(c, false, false, false, "file");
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

    pOn("polaroidDetailCloseBtn", closePolaroidDetailModal);
    pOn("polaroidPrevBtn", "click", () => navigatePolaroidDetail(-1));
    pOn("polaroidNextBtn", "click", () => navigatePolaroidDetail(1));

    pOn("polaroidDetailWhatsappBtn", () => {
        if (activePolaroidDetailId) openPolaroidShareModal(activePolaroidDetailId);
    });

    pOn("polaroidShareCloseBtn", closePolaroidShareModal);
    pOn("polaroidShareModal", "click", (e) => {
        if (e.target && e.target.id === "polaroidShareModal") {
            closePolaroidShareModal();
        }
    });
    pOn("polaroidShareAsPhotoBtn", () => sharePolaroidWithMode("photo-jpg"));
    pOn("polaroidShareAsDocBtn", () => sharePolaroidWithMode("doc-pdf"));
    pOn("polaroidShareSaveJpgBtn", () => sharePolaroidWithMode("save-jpg"));

    document.querySelectorAll(".pol-editor-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".pol-editor-tab").forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".pol-editor-body").forEach(b => b.classList.remove("active"));
            tab.classList.add("active");
            const body = document.getElementById(tab.dataset.polTab);
            if (body) body.classList.add("active");
        });
    });

    pOn("polaroidDetailStarBtn", async () => {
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

    pOn("polaroidApplyCaptionBtn", async () => {
        if (!activePolaroidShot) return;
        const inp = document.getElementById("polaroidCaptionInput");
        if (inp) {
            activePolaroidShot.caption = inp.value || "";
            inp.blur();
        }
        await commitPolaroidEditsToFullRes(activePolaroidShot);
        await runCoalescedDetailPreviewRender();
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidDefaultBorderToggle", () => {
        defaultStickerWhiteBorder = !defaultStickerWhiteBorder;
        syncPolaroidEditorControlsUI();
    });

    pOn("polaroidAddCustomEmojiBtn", () => {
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

    pOn("polStickerBorderToggleBtn", () => mutateSelectedSticker((st) => { st.whiteBorder = !st.whiteBorder; }));
    pOn("polStickerSmallerBtn", () => mutateSelectedSticker((st) => { st.scale = Math.max(0.35, +(st.scale - 0.15).toFixed(2)); }));
    pOn("polStickerBiggerBtn", () => mutateSelectedSticker((st) => { st.scale = Math.min(2.6, +(st.scale + 0.15).toFixed(2)); }));
    pOn("polStickerRotLeftBtn", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) - 12; }));
    pOn("polStickerRotRightBtn", () => mutateSelectedSticker((st) => { st.rotation = (st.rotation || 0) + 12; }));
    pOn("polStickerDeleteBtn", () => mutateSelectedSticker((_, shot) => {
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
            } else {
                selectedStickerId = null;
                stickerDrag.active = false;
                if (activePolaroidShot.devCompleted) {
                    detailSwipe = { active: true, startX: e.clientX, startY: e.clientY };
                }
            }
            syncPolaroidEditorControlsUI();
            schedulePolaroidPreviewRender();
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
                if (dx > 8) {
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

        // Se ci sono altre foto nella gallery, passa alla successiva/precedente invece di chiudere per forza
        if (polaroidGalleryShotIds.length > 0) {
            const nextId = polaroidGalleryShotIds[Math.min(oldIdx, polaroidGalleryShotIds.length - 1)];
            await openPolaroidDetail(nextId);
            return;
        }
        activePolaroidShot = null;
        activePolaroidDetailId = null;
        selectedStickerId = null;
        activeDetailInnerImg = null;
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