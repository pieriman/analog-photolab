/* =========================================================
   ANALOG PHOTOLAB v4.0.0-phase6 — APP.JS (CORE CONDIVISO)
   Gestione generale, DB, Memoria/Backup, Selezione Lente Ottimale,
   Camera/Flash, WebGL Core & Navigazione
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
   1. CATALOGO EMULSIONI, MARCHE & CARTE FOTOGRAFICHE
   ========================================================= */
const DEFAULT_FILMS = [
    {
        id: "portra-400", name: "Kodak Portra 400", iso: 400, mode: "color",
        toe: 0.020, shoulder: 0.55, contrast: 0.24, temp: 0.06, tint: 0.02,
        saturation: 0.94, shadowTemp: -0.02, highTemp: 0.04,
        halation: 0.12, halThreshold: 0.88, bloom: 0.08, grain: 0.026, grainSize: 1.05,
        matrix: [1.03, -0.02, -0.01, 0.01, 1.00, -0.01, -0.02, 0.03, 0.99]
    },
    {
        id: "cinestill-800t", name: "Cinestill 800T", iso: 800, mode: "color",
        toe: 0.012, shoulder: 0.38, contrast: 0.46, temp: -0.18, tint: -0.03,
        saturation: 1.06, shadowTemp: -0.10, highTemp: 0.06,
        halation: 1.55, halThreshold: 0.72, bloom: 0.14, grain: 0.044, grainSize: 1.25,
        matrix: [1.05, -0.03, -0.02, -0.02, 1.02, 0.00, -0.04, 0.04, 1.00]
    },
    {
        id: "kodak-gold-200", name: "Kodak Gold 200", iso: 200, mode: "color",
        toe: 0.016, shoulder: 0.42, contrast: 0.38, temp: 0.14, tint: 0.03,
        saturation: 1.12, shadowTemp: 0.03, highTemp: 0.09,
        halation: 0.18, halThreshold: 0.86, bloom: 0.10, grain: 0.024, grainSize: 1.00,
        matrix: [1.06, -0.04, -0.02, 0.02, 0.99, -0.01, -0.05, 0.03, 1.02]
    },
    {
        id: "fuji-superia-400", name: "Fuji Superia 400", iso: 400, mode: "color",
        toe: 0.015, shoulder: 0.44, contrast: 0.36, temp: -0.04, tint: -0.07,
        saturation: 1.04, shadowTemp: -0.06, highTemp: 0.02,
        halation: 0.10, halThreshold: 0.88, bloom: 0.06, grain: 0.032, grainSize: 1.10,
        matrix: [0.99, 0.02, -0.01, -0.03, 1.05, -0.02, -0.01, 0.02, 0.99]
    },
    {
        id: "ilford-hp5", name: "Ilford HP5 400", iso: 400, mode: "bw",
        toe: 0.018, shoulder: 0.34, contrast: 0.54, temp: 0.0, tint: 0.0,
        saturation: 0.0, shadowTemp: 0.01, highTemp: 0.03,
        halation: 0.06, halThreshold: 0.86, bloom: 0.12, grain: 0.054, grainSize: 1.30,
        matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1]
    },
    {
        id: "kodak-ektachrome-100", name: "Kodak Ektachrome E100", iso: 100, mode: "slide",
        toe: 0.008, shoulder: 0.30, contrast: 0.44, temp: -0.04, tint: 0.01,
        saturation: 1.16, shadowTemp: -0.04, highTemp: 0.02,
        halation: 0.045, halThreshold: 0.90, bloom: 0.05, grain: 0.016, grainSize: 0.95,
        matrix: [1.04, -0.02, -0.02, -0.01, 1.02, -0.01, -0.02, 0.01, 1.01]
    }
];

const BRAND_PROFILES = [
    { keys: ["kodak", "portra", "ektar", "ultramax", "tri-x", "t-max", "tmax", "colorplus", "kodachrome", "ektachrome", "vision3", "pro image"], brand: "KODAK", color: "#f4b400", text: "#141004", bg: "#f4b400" },
    { keys: ["fuji", "superia", "provia", "velvia", "astia", "pro 400h", "neopan", "acros", "c200"], brand: "FUJIFILM", color: "#1a9e56", text: "#ffffff", bg: "#1a9e56" },
    { keys: ["agfa", "apx", "vista", "precisa", "optima", "scala", "isopan", "agfachrome"], brand: "AGFA", color: "#e03c28", text: "#ffffff", bg: "#e03c28" },
    { keys: ["ilford", "hp5", "fp4", "delta", "xp2", "pan f"], brand: "ILFORD", color: "#cfd4dc", text: "#141418", bg: "#cfd4dc" },
    { keys: ["cinestill", "800t", "400d", "50d", "double-x"], brand: "CINESTILL", color: "#178ca6", text: "#ffffff", bg: "#178ca6" },
    { keys: ["lomo", "lomochrome", "metropolis", "purple", "turquoise", "redscale", "earl grey", "lady grey"], brand: "LOMO", color: "#b9388e", text: "#ffffff", bg: "#b9388e" },
    { keys: ["harman", "phoenix"], brand: "HARMAN", color: "#e86a24", text: "#ffffff", bg: "#e86a24" },
    { keys: ["kentmere"], brand: "KENTMERE", color: "#4a6fa5", text: "#ffffff", bg: "#4a6fa5" },
    { keys: ["foma", "fomapan", "retropan"], brand: "FOMA", color: "#267373", text: "#ffffff", bg: "#267373" },
    { keys: ["rollei", "retro", "rpx", "crossbird", "superpan"], brand: "ROLLEI", color: "#8f2d3c", text: "#ffffff", bg: "#8f2d3c" },
    { keys: ["ferrania", "solaris", "p30", "p33", "orto"], brand: "FERRANIA", color: "#2d5da8", text: "#ffffff", bg: "#2d5da8" },
    { keys: ["adox", "chs", "hr-50", "silvermax"], brand: "ADOX", color: "#737d3b", text: "#ffffff", bg: "#737d3b" },
    { keys: ["orwo", "wolfen", "un54", "n74", "nc500", "nc400"], brand: "ORWO", color: "#c96a1b", text: "#ffffff", bg: "#c96a1b" },
    { keys: ["bergger", "pancro"], brand: "BERGGER", color: "#8c6d53", text: "#ffffff", bg: "#8c6d53" },
    { keys: ["washi"], brand: "WASHI", color: "#c9886b", text: "#18120e", bg: "#c9886b" },
    { keys: ["konica", "centuria"], brand: "KONICA", color: "#2864b8", text: "#ffffff", bg: "#2864b8" },
    { keys: ["lucky"], brand: "LUCKY", color: "#c42b2b", text: "#ffffff", bg: "#c42b2b" },
    { keys: ["silbersalz"], brand: "SILBERSALZ", color: "#56616b", text: "#ffffff", bg: "#56616b" },
    { keys: ["dubble", "revolog", "yodica"], brand: "CREATIVE", color: "#e8567f", text: "#ffffff", bg: "#e8567f" },
    { keys: ["candido"], brand: "CANDIDO", color: "#3ab795", text: "#111a17", bg: "#3ab795" },
    { keys: ["kono"], brand: "KONO!", color: "#b5b02b", text: "#161608", bg: "#b5b02b" },
    { keys: ["street candy"], brand: "ST.CANDY", color: "#5c6b57", text: "#ffffff", bg: "#5c6b57" },
    { keys: ["flic"], brand: "FLIC FILM", color: "#2e8099", text: "#ffffff", bg: "#2e8099" },
    { keys: ["arista"], brand: "ARISTA", color: "#3b5998", text: "#ffffff", bg: "#3b5998" }
];

const CUSTOM_NON_BRAND_PALETTE = [
    "#6c5ce7", "#26998e", "#c45c82", "#4d79c7",
    "#9c7444", "#874b8c", "#5f8c56", "#b5563e"
];

function getContrastTextColor(hex) {
    if (!hex || !hex.startsWith("#") || hex.length < 7) return "#ffffff";
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 148 ? "#14120e" : "#ffffff";
}

function resolveFilmBrandTheme(film) {
    const nameLower = (film.name || "").toLowerCase();
    const matchedBrand = BRAND_PROFILES.find(b => b.keys.some(k => nameLower.includes(k)));

    if (film.customColor) {
        return {
            brand: matchedBrand ? matchedBrand.brand : "CUSTOM",
            color: film.customColor,
            bg: film.customColor,
            text: getContrastTextColor(film.customColor),
            isRecognizedBrand: !!matchedBrand
        };
    }

    if (matchedBrand) {
        return {
            brand: matchedBrand.brand,
            color: matchedBrand.color,
            bg: matchedBrand.bg,
            text: matchedBrand.text,
            isRecognizedBrand: true
        };
    }

    const keyStr = (film.id || "") + "|" + (film.name || "");
    let hash = 0;
    for (let i = 0; i < keyStr.length; i++) hash = ((hash << 5) - hash + keyStr.charCodeAt(i)) | 0;
    const fallbackHex = CUSTOM_NON_BRAND_PALETTE[Math.abs(hash) % CUSTOM_NON_BRAND_PALETTE.length];
    return {
        brand: "CUSTOM",
        color: fallbackHex,
        bg: fallbackHex,
        text: getContrastTextColor(fallbackHex),
        isRecognizedBrand: false
    };
}

const PAPER_STOCKS = [
    {
        id: "ilford-rc-glossy",
        name: "Ilford MG RC Glossy",
        surfaceLabel: "RC • Glossy",
        textureScale: 1.0,
        isBW: true,
        desc: "B&N Politeneata Lucida • Neri profondi, bianchi freddi",
        swatch: "#f7f8fa",
        baseTint: [0.99, 1.00, 1.02], shadowTint: [0.98, 0.99, 1.02], highTint: [1.00, 1.00, 1.01],
        dmax: 0.96, contrastOffset: 0.08, satMult: 1.0, texture: 0.004
    },
    {
        id: "ilford-rc-pearl",
        name: "Ilford MG RC Pearl",
        surfaceLabel: "RC • Pearl",
        textureScale: 1.08,
        isBW: true,
        desc: "B&N Satinata/Perlata • Antiriflesso equilibrata",
        swatch: "#f3f2ef",
        baseTint: [1.00, 1.00, 0.99], shadowTint: [1.00, 0.99, 0.98], highTint: [1.00, 1.00, 0.99],
        dmax: 0.90, contrastOffset: 0.02, satMult: 1.0, texture: 0.014
    },
    {
        id: "ilford-fb-classic",
        name: "Ilford MG FB Classic",
        surfaceLabel: "Fibra baritata",
        textureScale: 0.78,
        isBW: true,
        desc: "B&N Baritata Fibra • Tono neutro museale, neri vellutati",
        swatch: "#f4f1ea",
        baseTint: [1.01, 1.00, 0.96], shadowTint: [1.01, 0.99, 0.96], highTint: [1.02, 1.00, 0.97],
        dmax: 0.95, contrastOffset: 0.06, satMult: 1.0, texture: 0.026
    },
    {
        id: "ilford-fb-warm",
        name: "Ilford MG FB Warmtone",
        surfaceLabel: "Fibra baritata • warmtone",
        textureScale: 0.82,
        isBW: true,
        desc: "B&N Baritata Calda • Avorio e ombre brune (ottima per viraggi)",
        swatch: "#efe2c6",
        baseTint: [1.04, 0.97, 0.87], shadowTint: [1.07, 0.95, 0.83], highTint: [1.04, 0.98, 0.89],
        dmax: 0.91, contrastOffset: 0.04, satMult: 1.0, texture: 0.032
    },
    {
        id: "kodak-endura",
        name: "Kodak Endura Supra",
        surfaceLabel: "RA-4 • Satin/Lustre (modello)",
        textureScale: 1.0,
        isBW: false,
        desc: "RA-4 Satinata • Incarnati naturali e luci morbide",
        swatch: "#f6f1e6",
        baseTint: [1.01, 0.99, 0.95], shadowTint: [1.03, 0.99, 0.95], highTint: [1.02, 1.00, 0.96],
        dmax: 0.90, contrastOffset: -0.02, satMult: 0.98, texture: 0.016
    },
    {
        id: "kodak-metallic",
        name: "Kodak Endura Metallic",
        surfaceLabel: "RA-4 • Metallic",
        textureScale: 1.12,
        isBW: false,
        desc: "RA-4 Metallica • Riflessi perlescenti, contrasto e saturazione",
        swatch: "#eef1f5",
        baseTint: [1.00, 1.01, 1.03], shadowTint: [0.97, 0.99, 1.04], highTint: [1.03, 1.02, 1.00],
        dmax: 0.98, contrastOffset: 0.16, satMult: 1.22, texture: 0.006
    },
    {
        id: "fuji-crystal-glossy",
        name: "Fuji Crystal Archive Glossy",
        surfaceLabel: "RA-4 • Glossy",
        textureScale: 1.0,
        isBW: false,
        desc: "RA-4 Lucida • Bianchi freddi puri, colori vivi e nitidi",
        swatch: "#f0f5fc",
        baseTint: [0.96, 0.99, 1.04], shadowTint: [0.93, 0.98, 1.07], highTint: [0.98, 1.00, 1.03],
        dmax: 0.96, contrastOffset: 0.10, satMult: 1.14, texture: 0.004
    },
    {
        id: "fuji-crystal-matte",
        name: "Fuji Crystal Archive Matte",
        surfaceLabel: "RA-4 • Matte",
        textureScale: 0.76,
        isBW: false,
        desc: "RA-4 Opaca • Zero riflessi, neri morbidi editoriali",
        swatch: "#f4f2ed",
        baseTint: [1.00, 0.99, 0.97], shadowTint: [1.02, 1.00, 0.98], highTint: [1.00, 0.99, 0.97],
        dmax: 0.78, contrastOffset: -0.06, satMult: 0.92, texture: 0.028
    },
    {
        id: "ilfochrome-classic",
        name: "Ilfochrome / Cibachrome",
        surfaceLabel: "Positivo diretto • Glossy",
        textureScale: 1.0,
        isBW: false,
        desc: "Diapositiva Diretta • Poliestere lucido, contrasto e neri assoluti",
        swatch: "#f4f6fa",
        baseTint: [0.99, 1.00, 1.02], shadowTint: [0.95, 0.98, 1.05], highTint: [1.01, 1.01, 1.00],
        dmax: 0.99, contrastOffset: 0.20, satMult: 1.25, texture: 0.002
    }
];

function loadSavedFilmsSafe() {
    const keys = ["analog_lab_films_v10", "analog_lab_films_v9", "analog_lab_films_v7"];
    for (const k of keys) {
        try {
            const raw = localStorage.getItem(k);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    return parsed.map(savedFilm => {
                        if (!savedFilm || typeof savedFilm !== "object") return savedFilm;
                        const factory = DEFAULT_FILMS.find(stock => stock.id === savedFilm.id && stock.name === savedFilm.name);
                        const legacyHalation = {
                            "portra-400": [0.30, 0.86],
                            "kodak-gold-200": [0.42, 0.84],
                            "fuji-superia-400": [0.25, 0.86],
                            "ilford-hp5": [0.20, 0.82],
                            "kodak-ektachrome-100": [0.16, 0.88]
                        }[savedFilm.id];
                        // Migra soltanto il vecchio valore di fabbrica: non sovrascrive ritocchi personali.
                        const isUntouchedLegacyStock = factory && legacyHalation
                            && Number(savedFilm.halation) === legacyHalation[0]
                            && Number(savedFilm.halThreshold) === legacyHalation[1];
                        return isUntouchedLegacyStock
                            ? { ...savedFilm, halation: factory.halation, halThreshold: factory.halThreshold }
                            : savedFilm;
                    });
                }
            }
        } catch (e) { }
    }
    return JSON.parse(JSON.stringify(DEFAULT_FILMS));
}

let films = loadSavedFilmsSafe().filter(f => f && f.id !== "polaroid-600" && f.mode !== "instant");
if (films.length === 0) films = JSON.parse(JSON.stringify(DEFAULT_FILMS));
function saveFilms() { localStorage.setItem("analog_lab_films_v10", JSON.stringify(films)); }

function createDefaultFrameDefects(seed = Math.random()) {
    return {
        seed,
        lightLeak: { active: false, intensity: 0 },
        chemStain: { active: false, intensity: 0 },
        agedPaper: { active: false, intensity: 0 },
        scratches: { active: false, intensity: 0 }
    };
}

function ensureFrameDefects(frame) {
    if (!frame.defects) frame.defects = createDefaultFrameDefects(frame.defectSeed || Math.random());
    if (typeof frame.defects.seed !== "number") frame.defects.seed = frame.defectSeed || Math.random();
    return frame.defects;
}

function hasAnyFrameDefect(frame) {
    const d = ensureFrameDefects(frame);
    return (d.lightLeak.active && d.lightLeak.intensity > 0)
        || (d.chemStain.active && d.chemStain.intensity > 0)
        || (d.agedPaper.active && d.agedPaper.intensity > 0)
        || (d.scratches.active && d.scratches.intensity > 0);
}

/* =========================================================
   2. HELPER BLOB, IMMAGINI & GENERATORE .ZIP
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
    if (!(blob instanceof Blob)) {
        console.error("downloadSingleBlob: Blob non valido", blob);
        alert("Impossibile esportare: il file non è stato generato correttamente.");
        return false;
    }
    let url = null;
    let a = null;
    try {
        url = URL.createObjectURL(blob);
        a = document.createElement("a");
        a.href = url;
        a.download = filename || "analog-lab-export";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        // Il ritardo lascia al browser il tempo di avviare il download prima della revoca.
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return true;
    } catch (error) {
        if (url) URL.revokeObjectURL(url);
        console.error("downloadSingleBlob: download non avviato", error);
        alert("Il browser non è riuscito ad avviare il download. Riprova o usa un altro browser.");
        return false;
    } finally {
        if (a) a.remove();
    }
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
    if (!items.length) return false;
    if (items.length === 1) {
        return downloadSingleBlob(items[0].blob, items[0].name);
    }
    try {
        const zipBlob = await buildZipBlob(items);
        return downloadSingleBlob(zipBlob, zipName);
    } catch (error) {
        console.error("downloadImagesBatch: creazione archivio non riuscita", error);
        alert("Non è stato possibile preparare l'archivio ZIP. Riprova con meno fotografie.");
        return false;
    }
}

/* =========================================================
   3. INDEXED-DB, BACKUP & PULIZIA MEMORIA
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
        req.onsuccess = (e) => {
            clearTimeout(timer);
            const openedDb = e.target.result;
            // Una connessione aperta in un'altra scheda non deve bloccare gli aggiornamenti
            // dello schema: chiudila quando IndexedDB segnala un cambio versione.
            openedDb.onversionchange = () => {
                try { openedDb.close(); } catch (closeError) { }
                if (db === openedDb) db = null;
            };
            db = openedDb;
            resolve(db);
        };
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
    const [rolls, vRolls, pShots] = await Promise.all([
        getAllRollsFromDB(),
        typeof getAllVintageRollsFromDB === "function" ? getAllVintageRollsFromDB() : Promise.resolve([]),
        typeof getAllPolaroidShotsFromDB === "function" ? getAllPolaroidShotsFromDB() : Promise.resolve([])
    ]);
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
   4. SUONI MECCANICI REALISTICI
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

/* =========================================================
   5. MOTORE WEBGL CONDIVISO (35MM & POLAROID)
   ========================================================= */
const glCanvas = document.getElementById("printCanvas");
const gl = glCanvas
    ? (glCanvas.getContext("webgl", { preserveDrawingBuffer: true, alpha: false, antialias: false })
        || glCanvas.getContext("experimental-webgl", { preserveDrawingBuffer: true, alpha: false }))
    : null;
const RAW_MAX_GL_TEX = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 2048;
const MAX_GL_TEX = Math.min(4096, RAW_MAX_GL_TEX);

let program = null;
let glTex = null;

function initWebGLPipeline() {
    if (!gl) return false;
    function compileShader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            console.error("Shader compile error:", gl.getShaderInfoLog(s));
            return null;
        }
        return s;
    }
    const vsEl = document.getElementById("vs");
    const fsEl = document.getElementById("fs");
    if (!vsEl || !fsEl) return false;

    const vShader = compileShader(gl.VERTEX_SHADER, vsEl.text);
    const fShader = compileShader(gl.FRAGMENT_SHADER, fsEl.text);
    if (!vShader || !fShader) return false;

    program = gl.createProgram();
    gl.attachShader(program, vShader);
    gl.attachShader(program, fShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.error("Program link error:", gl.getProgramInfoLog(program));
        program = null;
        return false;
    }
    gl.useProgram(program);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    const texLoc = gl.getAttribLocation(program, "a_texCoord");
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    glTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(gl.getUniformLocation(program, "u_image"), 0);
    return true;
}

if (glCanvas) {
    glCanvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        console.warn("WebGL context lost");
    });
    glCanvas.addEventListener("webglcontextrestored", () => {
        initWebGLPipeline();
    });
}
initWebGLPipeline();

function getDefaultPaperIdForFilm(film) {
    if (!film) return "kodak-endura";
    if (film.mode === "bw") return "ilford-rc-glossy";
    if (film.mode === "slide") return "ilfochrome-classic";
    return "kodak-endura";
}

function renderFrameWithWebGL(imgElement, film, frameData, pushStops = 0, printOpts = null, showOrig = false, customMaxDim = null, negativeMode = 0) {
    let srcW = imgElement.naturalWidth || imgElement.width;
    let srcH = imgElement.naturalHeight || imgElement.height;
    if (!gl || !program || gl.isContextLost() || !srcW || !srcH) {
        if (glCanvas && srcW && srcH) {
            glCanvas.width = srcW;
            glCanvas.height = srcH;
        }
        return;
    }

    gl.useProgram(program);

    let uploadSource = imgElement;
    let tempPreScale = null;
    if (srcW > MAX_GL_TEX || srcH > MAX_GL_TEX) {
        const sc = Math.min(MAX_GL_TEX / srcW, MAX_GL_TEX / srcH);
        const nw = Math.round(srcW * sc);
        const nh = Math.round(srcH * sc);
        tempPreScale = document.createElement("canvas");
        tempPreScale.width = nw;
        tempPreScale.height = nh;
        tempPreScale.getContext("2d").drawImage(imgElement, 0, 0, nw, nh);
        uploadSource = tempPreScale;
        srcW = nw;
        srcH = nh;
    }

    const targetMaxDim = Math.min(MAX_GL_TEX, customMaxDim || Math.max(srcW, srcH));
    const zoom = printOpts ? (printOpts.zoom || 1.0) : 1.0;
    const rotDeg = printOpts ? (printOpts.rotation || 0) : 0;
    const rotRad = (rotDeg * Math.PI) / 180.0;
    const panX = printOpts ? (printOpts.panX || 0) : 0;
    const panY = printOpts ? (printOpts.panY || 0) : 0;

    const isQuarterTurn = Math.abs(Math.sin(rotRad)) > Math.abs(Math.cos(rotRad));
    const rotSrcW = isQuarterTurn ? srcH : srcW;
    const rotSrcH = isQuarterTurn ? srcW : srcH;

    let outW = rotSrcW;
    let outH = rotSrcH;
    if (outW > targetMaxDim || outH > targetMaxDim) {
        const r = Math.min(targetMaxDim / outW, targetMaxDim / outH);
        outW = Math.round(outW * r);
        outH = Math.round(outH * r);
    }

    const dimScale = outW / rotSrcW;
    const effSrcW = srcW * dimScale;
    const effSrcH = srcH * dimScale;

    glCanvas.width = outW;
    glCanvas.height = outH;
    gl.viewport(0, 0, outW, outH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource);
    gl.uniform1i(gl.getUniformLocation(program, "u_image"), 0);
    if (tempPreScale) { tempPreScale.width = 0; tempPreScale.height = 0; }

    const isBW = film.mode === "bw";
    const isSlide = film.mode === "slide";

    const ap = frameData.aperture || 4.0;
    const optics = frameData.optics || {};
    const enlargerApIdx = (printOpts && typeof printOpts.enlargerApIdx === "number") ? printOpts.enlargerApIdx : 3;
    const enlargerEvShift = printOpts ? (3 - enlargerApIdx) * 0.35 : 0.0;
    const enlargerEdgeVig = enlargerApIdx <= 1 ? (2 - enlargerApIdx) * 0.12 : 0.0;
    const enlargerSoft = enlargerApIdx === 0 ? 0.30 : (enlargerApIdx === 5 ? 0.12 : 0.0);

    const lensVignette = (ap <= 2.0 ? 0.34 : (ap <= 2.8 ? 0.18 : 0.05)) + enlargerEdgeVig;
    const lensSoftness = (ap <= 1.8 ? 0.75 : (ap <= 2.8 ? 0.30 : 0.0)) + (optics.softness || 0) + enlargerSoft;

    const defaultPid = getDefaultPaperIdForFilm(film);
    const paper = printOpts
        ? (PAPER_STOCKS.find(p => p.id === printOpts.paperId) || PAPER_STOCKS.find(p => p.id === defaultPid) || PAPER_STOCKS[0])
        : (PAPER_STOCKS.find(p => p.id === defaultPid) || PAPER_STOCKS[0]);

    const isPrintRender = !!printOpts && negativeMode === 0;
    const timerEV = isPrintRender ? Math.log2(printOpts.time / 12.0) : 0.0;
    const gradeDelta = (isPrintRender && paper.isBW) ? (printOpts.grade - 2.5) * 0.15 : 0.0;

    const dirSign = isSlide ? -1.0 : 1.0;
    const cyanShift = (isPrintRender && !paper.isBW) ? (printOpts.cyan || 0) * 0.008 * dirSign : 0.0;
    const magShift = (isPrintRender && !paper.isBW) ? (printOpts.mag || 0) * 0.008 * dirSign : 0.0;
    const yelShift = (isPrintRender && !paper.isBW) ? (printOpts.yel || 0) * 0.008 * dirSign : 0.0;

    const edgeBurn = isPrintRender ? (Number.isFinite(printOpts.burn) ? printOpts.burn : 0.0) : 0.0;
    const grainScale = isPrintRender ? (printOpts.grainScale || 1.0) : 1.0;
    const paperTexScale = (isPrintRender && typeof printOpts.paperTexScale === "number") ? printOpts.paperTexScale : 1.0;

    const frameDef = ensureFrameDefects(frameData);
    const activeDef = (printOpts && printOpts.defects) ? printOpts.defects : frameDef;

    const seed = typeof activeDef.seed === "number" ? activeDef.seed : 0.42;
    const lightLeakAmount = activeDef.lightLeak.active ? activeDef.lightLeak.intensity : 0.0;
    const chemStainAmount = activeDef.chemStain.active ? activeDef.chemStain.intensity : 0.0;
    // Usura e invecchiamento appartengono alla copia cartacea, non all'emulsione del negativo.
    const agedPaperAmount = isPrintRender && activeDef.agedPaper.active ? activeDef.agedPaper.intensity : 0.0;
    const scratchesAmount = isPrintRender && activeDef.scratches.active ? activeDef.scratches.intensity : 0.0;

    const effectiveExp = (frameData.exposureEV || 0) + (pushStops * 0.55) + timerEV + enlargerEvShift;
    const baseContrast = isSlide ? film.contrast + 0.18 : film.contrast;
    const paperContrastOffset = isPrintRender ? paper.contrastOffset : 0.0;
    const effectiveContrast = Math.min(0.95, Math.max(0.05, baseContrast + pushStops * 0.11 + gradeDelta + paperContrastOffset));
    const effectiveToe = Math.max(0.0, (isSlide ? film.toe * 0.4 : film.toe) - pushStops * 0.003);
    const effectiveGrain = film.grain * grainScale * (pushStops > 0 ? 1 + pushStops * 0.35 : 1 + pushStops * 0.15);
    const effectiveGrainSize = film.grainSize * (pushStops > 0 ? 1 + pushStops * 0.12 : 1.0);

    gl.uniform2f(gl.getUniformLocation(program, "u_srcResolution"), effSrcW, effSrcH);
    gl.uniform2f(gl.getUniformLocation(program, "u_outResolution"), outW, outH);
    gl.uniform1f(gl.getUniformLocation(program, "u_zoom"), zoom);
    gl.uniform1f(gl.getUniformLocation(program, "u_rotationRad"), rotRad);
    gl.uniform2f(gl.getUniformLocation(program, "u_pan"), panX, panY);
    gl.uniform1f(gl.getUniformLocation(program, "u_coverScale"), 1.0);
    gl.uniform1i(gl.getUniformLocation(program, "u_showOriginal"), showOrig ? 1 : 0);

    gl.uniform1f(gl.getUniformLocation(program, "u_exposure"), effectiveExp);
    gl.uniform1f(gl.getUniformLocation(program, "u_toe"), effectiveToe);
    gl.uniform1f(gl.getUniformLocation(program, "u_shoulder"), isSlide ? film.shoulder * 0.5 : film.shoulder);
    gl.uniform1f(gl.getUniformLocation(program, "u_contrast"), effectiveContrast);
    gl.uniform1f(gl.getUniformLocation(program, "u_fadeBlack"), optics.fadeBlack || 0.0);

    const rGain = 1.0 + film.temp * 0.75 + film.tint * 0.35 + cyanShift * 0.75 - magShift * 0.25 - yelShift * 0.25;
    const gGain = 1.0 - film.tint * 0.55 - cyanShift * 0.25 + magShift * 0.75 - yelShift * 0.25;
    const bGain = 1.0 - film.temp * 0.75 + film.tint * 0.35 - cyanShift * 0.25 - magShift * 0.25 + yelShift * 0.85;
    gl.uniform3f(gl.getUniformLocation(program, "u_wbGain"), Math.max(0.25, rGain), Math.max(0.25, gGain), Math.max(0.25, bGain));

    gl.uniform1i(gl.getUniformLocation(program, "u_isBW"), isBW ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(program, "u_orthoBW"), optics.orthoBW ? 1 : 0);
    gl.uniformMatrix3fv(gl.getUniformLocation(program, "u_colorMatrix"), false, new Float32Array(film.matrix || [1, 0, 0, 0, 1, 0, 0, 0, 1]));
    gl.uniform1f(gl.getUniformLocation(program, "u_saturation"), (isSlide ? film.saturation * 1.12 : film.saturation) * (isPrintRender ? paper.satMult : 1.0));

    gl.uniform3f(gl.getUniformLocation(program, "u_shadowTint"), 1.0 + film.shadowTemp * 0.45, 1.0 + Math.abs(film.shadowTemp) * 0.08, 1.0 - film.shadowTemp * 0.45);
    gl.uniform3f(gl.getUniformLocation(program, "u_highlightTint"), 1.0 + film.highTemp * 0.45, 1.0 + film.highTemp * 0.12, 1.0 - film.highTemp * 0.45);
    gl.uniform3f(gl.getUniformLocation(program, "u_bwWeights"), 0.34, 0.56, 0.10);

    const grade = frameData.grade || {};
    const sLift = grade.shadowLift || [0.0, 0.0, 0.0];
    const mGain = grade.midGain || [1.0, 1.0, 1.0];
    const hGain = grade.highGain || [1.0, 1.0, 1.0];
    gl.uniform3fv(gl.getUniformLocation(program, "u_shadowLift"), new Float32Array(sLift));
    gl.uniform3fv(gl.getUniformLocation(program, "u_midGain"), new Float32Array(mGain));
    gl.uniform3fv(gl.getUniformLocation(program, "u_highGain"), new Float32Array(hGain));

    gl.uniform1f(gl.getUniformLocation(program, "u_halation"), film.halation);
    gl.uniform1f(gl.getUniformLocation(program, "u_halThreshold"), film.halThreshold);
    gl.uniform3f(gl.getUniformLocation(program, "u_halationColor"), 0.96, 0.18, 0.04);
    gl.uniform1f(gl.getUniformLocation(program, "u_bloom"), film.bloom);

    gl.uniform1f(gl.getUniformLocation(program, "u_lensVignette"), lensVignette);
    gl.uniform1f(gl.getUniformLocation(program, "u_lensSoftness"), lensSoftness);
    gl.uniform1f(gl.getUniformLocation(program, "u_chromaticAberration"), optics.ca || 0.0);
    gl.uniform1f(gl.getUniformLocation(program, "u_barrelDistort"), optics.barrel || 0.0);
    gl.uniform1f(gl.getUniformLocation(program, "u_flashFalloff"), optics.flashFalloff || 0.0);

    gl.uniform1i(gl.getUniformLocation(program, "u_paperIsBW"), (negativeMode === 0 && paper.isBW) ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(program, "u_paperDmax"), paper.dmax);
    gl.uniform3fv(gl.getUniformLocation(program, "u_paperBaseTint"), new Float32Array(paper.baseTint));
    gl.uniform3fv(gl.getUniformLocation(program, "u_paperShadowTint"), new Float32Array(paper.shadowTint || [1, 1, 1]));
    gl.uniform3fv(gl.getUniformLocation(program, "u_paperHighTint"), new Float32Array(paper.highTint || [1, 1, 1]));
    gl.uniform1f(gl.getUniformLocation(program, "u_paperTexture"), (paper.texture || 0.01) * paperTexScale);
    gl.uniform1f(gl.getUniformLocation(program, "u_paperTextureScale"), paper.textureScale || 1.0);
    gl.uniform1f(gl.getUniformLocation(program, "u_edgeBurn"), edgeBurn);
    gl.uniform1f(gl.getUniformLocation(program, "u_tonerType"), printOpts ? (printOpts.tonerType || 0) : 0);
    gl.uniform1f(gl.getUniformLocation(program, "u_tonerAmount"), printOpts ? (printOpts.tonerAmount || 0) : 0);
    gl.uniform1i(gl.getUniformLocation(program, "u_testStrip"), (printOpts && printOpts.testStrip && negativeMode === 0) ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(program, "u_negativeMode"), negativeMode || 0);

    gl.uniform1f(gl.getUniformLocation(program, "u_defectSeed"), seed);
    gl.uniform1f(gl.getUniformLocation(program, "u_lightLeakAmount"), lightLeakAmount);
    gl.uniform1f(gl.getUniformLocation(program, "u_chemStainAmount"), chemStainAmount);
    gl.uniform1f(gl.getUniformLocation(program, "u_agedPaperAmount"), agedPaperAmount);
    gl.uniform1f(gl.getUniformLocation(program, "u_scratchesAmount"), scratchesAmount);

    gl.uniform1f(gl.getUniformLocation(program, "u_grain"), effectiveGrain);
    gl.uniform1f(gl.getUniformLocation(program, "u_grainSize"), effectiveGrainSize);

    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
}

/* =========================================================
   6. FOTOCAMERA CONDIVISA, SELEZIONE LENTE OTTIMALE, TORCIA & CATTURA
   ========================================================= */
let mediaStream = null;
let facingMode = "environment";
let hardwareFlashSupport = { hasTorch: false };
let cameraSessionSeq = 0;
let activeTorchTrack = null;
let lastCameraStopAt = 0;
let cameraRestartPromise = Promise.resolve();
let isCameraRestarting = false;
let knownBackTorchSupported = false;
let meterInterval = null;
let thirdsVisible = localStorage.getItem("analog_lab_thirds_v7") === "1";

let bestCameraDeviceCache = { environment: null, user: null };
let lastSelectedLensInfo = "Automatica (predefinita)";

function syncThirdsUI() {
    const vfGrid = document.getElementById("vfThirdsGrid");
    const vfBtn = document.getElementById("vfThirdsToggleBtn");
    if (vfGrid) vfGrid.classList.toggle("visible", thirdsVisible);
    if (vfBtn) vfBtn.classList.toggle("active", thirdsVisible);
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

function clearAllVideoSrcObjects() {
    ["camVideo", "vintageVideo", "polaroidVideo"].forEach(id => {
        const v = document.getElementById(id);
        if (v && v.srcObject) {
            try { v.pause(); } catch (e) { }
            v.srcObject = null;
        }
    });
}

function stopActiveMediaTracks() {
    const tracksToStop = new Set();
    if (mediaStream) {
        mediaStream.getTracks().forEach(t => tracksToStop.add(t));
        mediaStream = null;
    }
    if (activeTorchTrack) tracksToStop.add(activeTorchTrack);
    clearAllVideoSrcObjects();

    if (tracksToStop.size > 0) {
        tracksToStop.forEach(t => {
            if (t === activeTorchTrack && typeof t.applyConstraints === "function") {
                try { t.applyConstraints({ advanced: [{ torch: false }] }).catch(() => { }); } catch (e) { }
            }
            try { t.stop(); } catch (e) { }
        });
        lastCameraStopAt = performance.now();
    }
    activeTorchTrack = null;
    hardwareFlashSupport = { hasTorch: false };
}

function stopCamera() {
    cameraSessionSeq++;
    isCameraRestarting = false;
    stopActiveMediaTracks();
}

/* Selezione automatica della lente principale più prestazionale su smartphone multi-camera */
async function analyzeAndPickBestCamera(targetFacingMode) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return null;
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevs = devices.filter(d => d.kind === "videoinput");
        if (!videoDevs.length) return null;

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
        if (best.deviceId) bestCameraDeviceCache[targetFacingMode] = best;
        return best;
    } catch (e) {
        return null;
    }
}

async function getCameraConstraintsForMode(targetFacingMode) {
    // 4000x3000 (4:3 pieno) per evitare ritagli 16:9 sul sensore principale
    const best = await analyzeAndPickBestCamera(targetFacingMode);
    if (best && best.deviceId) {
        const resStr = (best.maxW && best.maxH) ? ` • ${best.maxW}×${best.maxH}` : "";
        const torchStr = best.hasTorch ? " • Torcia" : "";
        lastSelectedLensInfo = `${best.label}${resStr}${torchStr}`;
        return {
            deviceId: { exact: best.deviceId },
            width: { ideal: best.maxW ? Math.min(4096, best.maxW) : 4000 },
            height: { ideal: best.maxH ? Math.min(3072, best.maxH) : 3000 }
        };
    }
    lastSelectedLensInfo = targetFacingMode === "user" ? "Frontale (auto OS)" : "Posteriore principale (auto OS)";
    return {
        facingMode: targetFacingMode,
        width: { ideal: 4000 },
        height: { ideal: 3000 }
    };
}

/* Blocca la lente in iperfocale (~2.2m) quando il browser Android lo supporta */
async function applyHyperfocal1mConstraint(track) {
    if (!track || typeof track.getCapabilities !== "function" || typeof track.applyConstraints !== "function") {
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
            track.applyConstraints({ advanced: [{ focusMode: "manual", focusDistance: targetDist }] }),
            600,
            null
        );
        const settings = typeof track.getSettings === "function" ? track.getSettings() : {};
        if (settings.focusMode === "manual") {
            return { applied: true, distance: settings.focusDistance || targetDist };
        }
        return { applied: false, reason: "not-accepted" };
    } catch (e) {
        return { applied: false, reason: "error" };
    }
}

async function getUserMediaWithTimeout(videoConstraints, expectedSession, timeoutMs = 4500) {
    let timedOut = false;
    let timerId = null;
    const request = navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false })
        .then(stream => {
            // getUserMedia non è annullabile: uno stream consegnato dopo timeout o cambio sessione
            // deve essere chiuso subito, altrimenti può lasciare la camera occupata.
            if (timedOut || expectedSession !== cameraSessionSeq) {
                try { stream.getTracks().forEach(track => track.stop()); } catch (e) { }
                return null;
            }
            return stream;
        })
        .catch(() => null);
    const timeoutMarker = {};
    const timeout = new Promise(resolve => {
        timerId = setTimeout(() => {
            timedOut = true;
            resolve(timeoutMarker);
        }, timeoutMs);
    });
    const result = await Promise.race([request, timeout]);
    if (timerId !== null) clearTimeout(timerId);
    if (result === timeoutMarker) return null;
    return result;
}

async function openCameraStreamWithRetry(videoConstraints, expectedSession = cameraSessionSeq, fallbackFacingMode = null) {
    const elapsedSinceStop = performance.now() - lastCameraStopAt;
    if (lastCameraStopAt > 0 && elapsedSinceStop < 380) {
        await new Promise(r => setTimeout(r, 380 - elapsedSinceStop));
    }
    if (expectedSession !== cameraSessionSeq) return null;

    const tryFacing = fallbackFacingMode || facingMode;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (expectedSession !== cameraSessionSeq) return null;
        const activeConstraints = (attempt > 0 && videoConstraints && videoConstraints.deviceId)
            ? { facingMode: tryFacing, width: { ideal: 4000 }, height: { ideal: 3000 } }
            : videoConstraints;

        const stream = await getUserMediaWithTimeout(activeConstraints, expectedSession, 4500);
        if (stream) {
            if (expectedSession !== cameraSessionSeq) {
                stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { } });
                return null;
            }
            const track = stream.getVideoTracks()[0];
            if (track && track.label) {
                const s = typeof track.getSettings === "function" ? track.getSettings() : {};
                const resTag = (s.width && s.height) ? ` • ${s.width}×${s.height}` : "";
                lastSelectedLensInfo = `${track.label}${resTag}`;
            }
            analyzeAndPickBestCamera(tryFacing).catch(() => { });
            return stream;
        }
        await new Promise(r => setTimeout(r, 350));
    }
    throw new Error("Camera unavailable or timed out");
}

function syncViewfinderAspectFromVideo(videoId, frameId) {
    const v = document.getElementById(videoId);
    const f = document.getElementById(frameId);
    if (!v || !f || !v.videoWidth || !v.videoHeight) return;
    f.style.aspectRatio = v.videoWidth > v.videoHeight ? "4 / 3" : "3 / 4";
}

async function checkTrackSupportsTorch(track) {
    if (!track || track.readyState === "ended") return false;
    try {
        if (typeof track.getCapabilities === "function") {
            const caps = track.getCapabilities();
            if (caps && caps.torch === true) return true;
            if (caps && caps.torch === false) return false;
        }
    } catch (e) { }

    await new Promise(r => setTimeout(r, 90));
    if (!track || track.readyState === "ended") return false;
    try {
        if (typeof track.getCapabilities === "function") {
            const caps2 = track.getCapabilities();
            if (caps2 && caps2.torch === true) return true;
            if (caps2 && caps2.torch === false) return false;
        }
    } catch (e) { }

    try {
        if (typeof ImageCapture !== "undefined") {
            const ic = new ImageCapture(track);
            if (typeof ic.getPhotoCapabilities === "function") {
                const pc = await withTimeout(ic.getPhotoCapabilities(), 500, null);
                if (pc && Array.isArray(pc.fillLightMode) && pc.fillLightMode.includes("torch")) return true;
            }
        }
    } catch (e) { }
    return false;
}

async function detectFlashCapabilities() {
    hardwareFlashSupport = { hasTorch: false };
    if (!mediaStream) return hardwareFlashSupport;
    const track = mediaStream.getVideoTracks()[0];
    if (!track) return hardwareFlashSupport;
    if (facingMode === "user") {
        hardwareFlashSupport.hasTorch = false;
        return hardwareFlashSupport;
    }
    let supported = await checkTrackSupportsTorch(track);
    if (!supported && knownBackTorchSupported) supported = true;
    else if (supported) knownBackTorchSupported = true;
    hardwareFlashSupport.hasTorch = supported;
    return hardwareFlashSupport;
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

function triggerFlashStrobeVisual(durationMs = 70) {
    const frontFlash = document.getElementById("frontScreenFlash");
    if (!frontFlash) return;
    frontFlash.classList.add("lit");
    setTimeout(() => frontFlash.classList.remove("lit"), durationMs);
}

const torchCommandQueues = new WeakMap();

async function setTrackTorch(track, enabled) {
    if (!track || track.readyState === "ended" || typeof track.applyConstraints !== "function") {
        return { ok: false, timedOut: false, reason: "unavailable" };
    }
    const previous = torchCommandQueues.get(track) || Promise.resolve(false);
    const run = async () => {
        if (track.readyState === "ended") return false;
        const caps = typeof track.getCapabilities === "function" ? track.getCapabilities() : {};
        if (caps && caps.torch === false) return false;
        try {
            await track.applyConstraints({ advanced: [{ torch: !!enabled }] });
            if (enabled) activeTorchTrack = track;
            else if (activeTorchTrack === track) activeTorchTrack = null;
            return true;
        } catch (e) {
            try {
                await track.applyConstraints({ torch: !!enabled });
                if (enabled) activeTorchTrack = track;
                else if (activeTorchTrack === track) activeTorchTrack = null;
                return true;
            } catch (e2) {
                if (!enabled && activeTorchTrack === track) activeTorchTrack = null;
                return false;
            }
        }
    };
    const job = previous.catch(() => false).then(run);
    torchCommandQueues.set(track, job.catch(() => false));
    const timeoutToken = Symbol("torch-timeout");
    const result = await withTimeout(job, enabled ? 1100 : 1400, timeoutToken);
    if (result === timeoutToken) {
        // applyConstraints non è cancellabile. Il chiamante fermerà la track in caso di timeout;
        // se ON si conclude prima dello stop, accodiamo comunque un OFF sulla stessa track.
        if (enabled) job.then(() => setTrackTorch(track, false)).catch(() => { });
        return { ok: false, timedOut: true, reason: "timeout" };
    }
    return { ok: result === true, timedOut: false, reason: result === true ? "ok" : "unsupported-or-rejected" };
}

function waitForLitVideoFrames(video, minMs = 520, minFrames = 6, maxMs = 850) {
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

async function stopTorchAndResetStream(track, restartStreamFn, mySession) {
    // Tentativo limitato di spegnimento; se il driver non risponde, stop() della traccia
    // è il failsafe che rilascia comunque la fotocamera e la torcia.
    await setTrackTorch(track, false);
    if (mySession !== cameraSessionSeq) return;
    stopActiveMediaTracks();
    if (track && track.readyState !== "ended") {
        try { track.stop(); } catch (e) { }
    }
    lastCameraStopAt = performance.now();
    if (mySession !== cameraSessionSeq || typeof restartStreamFn !== "function") return;

    isCameraRestarting = true;
    const restartJob = (async () => {
        try {
            await new Promise(r => setTimeout(r, 240));
            if (mySession === cameraSessionSeq) await restartStreamFn();
        } catch (e) {
        } finally {
            if (mySession === cameraSessionSeq) isCameraRestarting = false;
        }
    })();
    cameraRestartPromise = restartJob;
    await restartJob;
}

async function captureFrameWithSyncedFlash(video, targetRatio, opts = {}) {
    const {
        useFlash = false,
        maxLongSide = 2400,
        curtainEl = null,
        curtainMinMs = 110,
        onShutterFire = null,
        restartStreamFn = null
    } = opts;
    const isFrontCam = facingMode === "user";
    const mySession = cameraSessionSeq;
    let shutterSoundFired = false;
    const fireShutterSound = () => {
        if (shutterSoundFired) return;
        shutterSoundFired = true;
        if (onShutterFire) onShutterFire();
    };
    const blinkCurtain = (ms) => {
        if (!curtainEl) return;
        curtainEl.style.backgroundColor = "#000000";
        curtainEl.classList.add("blink");
        setTimeout(() => curtainEl.classList.remove("blink"), ms);
    };
    const captureVideoFrame = () => {
        if (mySession !== cameraSessionSeq || !video || !video.videoWidth || !video.videoHeight) return null;
        return drawCroppedToCanvas(video, video.videoWidth, video.videoHeight, targetRatio, false, maxLongSide);
    };
    const result = (canvas, flashFired, hardwareFlashFired, flashMode) => ({
        canvas,
        flashRequested: !!useFlash,
        flashFired: !!flashFired,
        hardwareFlashFired: !!hardwareFlashFired,
        flashMode
    });

    if (!useFlash) {
        fireShutterSound();
        blinkCurtain(curtainMinMs);
        return result(captureVideoFrame(), false, false, "off");
    }

    // La luce dello schermo può illuminare il soggetto con la camera frontale.
    if (isFrontCam) {
        const frontFlash = document.getElementById("frontScreenFlash");
        if (frontFlash) frontFlash.classList.add("lit");
        try {
            await waitForLitVideoFrames(video, 100, 2, 220);
            if (mySession !== cameraSessionSeq) return result(null, false, false, "cancelled");
            fireShutterSound();
            blinkCurtain(curtainMinMs);
            return result(captureVideoFrame(), true, false, "screen");
        } finally {
            if (frontFlash) frontFlash.classList.remove("lit");
        }
    }

    const track = mediaStream && mediaStream.getVideoTracks ? mediaStream.getVideoTracks()[0] : null;
    const supportsTorch = !!(track && await checkTrackSupportsTorch(track));
    if (track && supportsTorch && mySession === cameraSessionSeq) {
        const torchOn = await setTrackTorch(track, true);
        if (torchOn.ok) {
            let captured = null;
            try {
                await waitForLitVideoFrames(video, 90, 2, 240);
                if (mySession !== cameraSessionSeq) return result(null, false, false, "cancelled");
                fireShutterSound();
                blinkCurtain(curtainMinMs);
                captured = captureVideoFrame();
            } finally {
                const torchOff = await setTrackTorch(track, false);
                if (!torchOff.ok && mySession === cameraSessionSeq) {
                    // Se il driver non spegne il LED, chiudere la traccia è più sicuro che
                    // lasciare la torcia accesa; il flusso viene riaperto sulla stessa modalità.
                    isCameraRestarting = true;
                    cameraRestartPromise = stopTorchAndResetStream(track, restartStreamFn, mySession)
                        .finally(() => { if (mySession === cameraSessionSeq) isCameraRestarting = false; });
                    await cameraRestartPromise;
                }
            }
            return result(captured, !!captured, !!captured, "torch");
        }
        if (torchOn.timedOut) {
            const fallbackCanvas = captureVideoFrame();
            fireShutterSound();
            blinkCurtain(curtainMinMs);
            isCameraRestarting = true;
            cameraRestartPromise = stopTorchAndResetStream(track, restartStreamFn, mySession)
                .finally(() => { if (mySession === cameraSessionSeq) isCameraRestarting = false; });
            return result(fallbackCanvas, false, false, "torch-timeout");
        }
    }

    // Nessuna luce fisica disponibile: niente flash grafico posteriore e niente esposizione fittizia.
    if (mySession !== cameraSessionSeq) return result(null, false, false, "cancelled");
    fireShutterSound();
    blinkCurtain(curtainMinMs);
    return result(captureVideoFrame(), false, false, "unavailable");
}

/* =========================================================
   7. NAVIGAZIONE HOME, BACK BUTTON & STATO RULLINI
   ========================================================= */
let isHandlingPopstate = false;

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
    // Invalidare i render asincroni della galleria quando si lascia la relativa schermata.
    if (viewId !== "view-polaroid-gallery" && typeof stopGalleryDevTicker === "function") {
        stopGalleryDevTicker();
    }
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
        stopCamera();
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
        stopCamera();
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
        stopCamera();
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
    const [rolls, vRolls, pShots] = await Promise.all([
        getAllRollsFromDB(),
        typeof getAllVintageRollsFromDB === "function" ? getAllVintageRollsFromDB() : Promise.resolve([]),
        typeof getAllPolaroidShotsFromDB === "function" ? getAllPolaroidShotsFromDB() : Promise.resolve([])
    ]);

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
   8. DIAGNOSTICA DISPOSITIVO & BACKUP/MEMORIA LISTENERS
   ========================================================= */
async function refreshDiagSummary() {
    const isHttps = window.isSecureContext;
    document.getElementById("diagHttps").textContent = isHttps ? "SÌ (Attivo)" : "NO (Locale)";
    document.getElementById("diagWebgl").textContent = `${MAX_GL_TEX} × ${MAX_GL_TEX} px`;

    try {
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
            const devs = await navigator.mediaDevices.enumerateDevices();
            const cams = devs.filter(d => d.kind === "videoinput");
            document.getElementById("diagCams").textContent = `${cams.length} sensori`;
            await analyzeAndPickBestCamera("environment");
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
        const [rolls, vRolls, pShots] = await Promise.all([
            getAllRollsFromDB(),
            typeof getAllVintageRollsFromDB === "function" ? getAllVintageRollsFromDB() : Promise.resolve([]),
            typeof getAllPolaroidShotsFromDB === "function" ? getAllPolaroidShotsFromDB() : Promise.resolve([])
        ]);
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
        log.textContent = "1/2 Ricerca lente principale e apertura sensore ad alta risoluzione...";
        let diagStream = null;
        let tempVid = null;

        try {
            const bestConstraints = await getCameraConstraintsForMode("environment");
            diagStream = await getUserMediaWithTimeout(bestConstraints, cameraSessionSeq, 5000);
            if (!diagStream) throw new Error("Timeout apertura fotocamera");
            tempVid = document.createElement("video");
            tempVid.playsInline = true;
            tempVid.muted = true;
            tempVid.srcObject = diagStream;
            await withTimeout(tempVid.play(), 1200, undefined);
            await new Promise(r => setTimeout(r, 250));

            const sw = tempVid.videoWidth;
            const sh = tempVid.videoHeight;
            const mp = ((sw * sh) / 1000000).toFixed(1);
            document.getElementById("diagSensorRes").textContent = `${sw}×${sh} (${mp} MP)`;

            const track = diagStream.getVideoTracks()[0];
            const hasTorch = await checkTrackSupportsTorch(track);
            const focusRes = await applyHyperfocal1mConstraint(track);
            const focusTxt = focusRes.applied ? "Fuoco manuale 1m–∞ OK" : "Autofocus OS";
            const flashCapsTxt = hasTorch ? "Torcia LED OK" : "Torcia non esposta";

            const lensEl = document.getElementById("diagBestLens");
            if (lensEl && track) {
                lensEl.textContent = `${track.label || "Sensore"} • ${sw}×${sh}${hasTorch ? " • Torcia OK" : ""}`;
            }
            log.textContent = `Sensore OK: ${sw}×${sh}px | ${flashCapsTxt} | ${focusTxt}. 2/2 Benchmark GPU WebGL...`;
        } catch (err) {
            document.getElementById("diagSensorRes").textContent = "Bloccato (Serve HTTPS)";
            log.textContent = `Camera non accessibile (${err.name || err.message}). 2/2 Benchmark GPU WebGL...`;
        } finally {
            if (tempVid) {
                try { tempVid.pause(); } catch (e) { }
                tempVid.srcObject = null;
            }
            if (diagStream) {
                try { diagStream.getTracks().forEach(t => t.stop()); } catch (e) { }
                lastCameraStopAt = performance.now();
            }
        }

        const testCanvas = document.createElement("canvas");
        testCanvas.width = 2400;
        testCanvas.height = 3200;
        const tCtx = testCanvas.getContext("2d");
        tCtx.fillStyle = "#7ea3b8";
        tCtx.fillRect(0, 0, 2400, 3200);

        const t0 = performance.now();
        renderFrameWithWebGL(
            testCanvas,
            films[0],
            { exposureEV: 0, aperture: 2.8, defects: createDefaultFrameDefects(0.5) },
            0,
            null,
            false,
            3200,
            0
        );
        if (gl) gl.finish();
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
            app: "AnalogPhotoLab", version: "3.4", exportedAt: new Date().toISOString(),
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
   9. AVVIO UNIFICATO APP (DOPO IL CARICAMENTO DI TUTTI I MODULI)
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