/* =========================================================
   CATALOG.TS — ANALOG LAB v5.0
   Catalogo fisico calibrato + Filtri ottici B&N + Validazione JSON
   ========================================================= */

import type {
  AnalogSticker,
  BrandProfile,
  FilmMode,
  FilmStock,
  FrameDefects,
  Mat3,
  PaperStock,
  PolaroidFont,
  PolaroidFrameStyle,
  PolaroidInkColor,
  PolaroidStock,
  PrintPreset,
  ResolvedBrandTheme,
  StickerCategory,
  Vec3,
  VintageDecade
} from "./types";
import { clampNumber, sanitizeHexColor } from "./utils";

export const ENLARGER_APERTURES: number[] = [2.8, 4.0, 5.6, 8.0, 11, 16];

export const BW_OPTICAL_FILTERS: Array<{
  id: "none" | "yellow" | "orange" | "red" | "green";
  label: string;
  desc: string;
  weights: Vec3;
}> = [
  { id: "none", label: "Nessuno", desc: "Pancromatica standard", weights: [0.34, 0.56, 0.1] },
  { id: "yellow", label: "Giallo #8", desc: "Cieli più incisi, incarnati naturali", weights: [0.44, 0.5, 0.06] },
  { id: "orange", label: "Arancio #21", desc: "Riduce foschia, contrasto deciso", weights: [0.58, 0.39, 0.03] },
  { id: "red", label: "Rosso #25", desc: "Cieli drammatici quasi neri", weights: [0.76, 0.22, 0.02] },
  { id: "green", label: "Verde #58", desc: "Schiarisce fogliame, scurisce labbra", weights: [0.16, 0.72, 0.12] }
];

export const DEFAULT_FILMS: FilmStock[] = [
  {
    id: "portra-400", name: "Kodak Portra 400", iso: 400, mode: "color",
    toe: 0.018, shoulder: 0.54, contrast: 0.25, temp: 0.04, tint: 0.01,
    saturation: 0.98, shadowTemp: -0.02, highTemp: 0.03,
    halation: 0.06, halThreshold: 0.9, bloom: 0.04, grain: 0.024, grainSize: 1.02,
    matrix: [1.03, -0.02, -0.01, 0.01, 1.0, -0.01, -0.02, 0.03, 0.99]
  },
  {
    id: "cinestill-800t", name: "Cinestill 800T", iso: 800, mode: "color",
    toe: 0.012, shoulder: 0.4, contrast: 0.42, temp: -0.09, tint: -0.02,
    saturation: 1.04, shadowTemp: -0.07, highTemp: 0.04,
    halation: 0.85, halThreshold: 0.8, bloom: 0.09, grain: 0.038, grainSize: 1.18,
    matrix: [1.04, -0.03, -0.01, -0.02, 1.02, 0.0, -0.03, 0.03, 1.0]
  },
  {
    id: "kodak-gold-200", name: "Kodak Gold 200", iso: 200, mode: "color",
    toe: 0.016, shoulder: 0.44, contrast: 0.36, temp: 0.08, tint: 0.02,
    saturation: 1.09, shadowTemp: 0.02, highTemp: 0.05,
    halation: 0.08, halThreshold: 0.89, bloom: 0.04, grain: 0.022, grainSize: 1.0,
    matrix: [1.05, -0.03, -0.02, 0.02, 0.99, -0.01, -0.04, 0.02, 1.02]
  },
  {
    id: "fuji-superia-400", name: "Fuji Superia 400", iso: 400, mode: "color",
    toe: 0.015, shoulder: 0.44, contrast: 0.35, temp: -0.03, tint: -0.04,
    saturation: 1.03, shadowTemp: -0.05, highTemp: 0.01,
    halation: 0.06, halThreshold: 0.9, bloom: 0.03, grain: 0.03, grainSize: 1.08,
    matrix: [0.99, 0.02, -0.01, -0.02, 1.04, -0.02, -0.01, 0.02, 0.99]
  },
  {
    id: "ilford-hp5", name: "Ilford HP5+ 400", iso: 400, mode: "bw",
    toe: 0.016, shoulder: 0.42, contrast: 0.38, temp: 0.0, tint: 0.0,
    saturation: 0.0, shadowTemp: 0.01, highTemp: 0.02,
    halation: 0.03, halThreshold: 0.9, bloom: 0.03, grain: 0.038, grainSize: 1.18,
    matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1]
  },
  {
    id: "kodak-ektachrome-100", name: "Kodak Ektachrome E100", iso: 100, mode: "slide",
    toe: 0.008, shoulder: 0.32, contrast: 0.44, temp: -0.02, tint: 0.01,
    saturation: 1.08, shadowTemp: -0.03, highTemp: 0.02,
    halation: 0.05, halThreshold: 0.91, bloom: 0.03, grain: 0.015, grainSize: 0.94,
    matrix: [1.03, -0.02, -0.01, -0.01, 1.02, -0.01, -0.02, 0.01, 1.01]
  }
];

export const BRAND_PROFILES: BrandProfile[] = [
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

export function getContrastTextColor(hex: string): string {
  const safe = sanitizeHexColor(hex, "#e0a13c");
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 148 ? "#14120e" : "#ffffff";
}

export function resolveFilmBrandTheme(film: FilmStock): ResolvedBrandTheme {
  const nameLower = (film.name || "").toLowerCase();
  const matchedBrand = BRAND_PROFILES.find((b) => b.keys.some((k) => nameLower.includes(k)));

  if (film.customColor) {
    const safeColor = sanitizeHexColor(film.customColor, "#e0a13c");
    return {
      brand: matchedBrand ? matchedBrand.brand : "CUSTOM",
      color: safeColor,
      bg: safeColor,
      text: getContrastTextColor(safeColor),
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

  const keyStr = `${film.id || ""}|${film.name || ""}`;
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

export function sanitizeFilmStock(raw: unknown, fallbackId?: string): FilmStock | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const nameRaw = typeof r.name === "string" ? r.name.trim().slice(0, 64) : "";
  if (!nameRaw) return null;

  const modeRaw = r.mode;
  const mode: FilmMode = modeRaw === "bw" ? "bw" : (modeRaw === "slide" ? "slide" : "color");

  const matIn = r.matrix;
  let matrix: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (Array.isArray(matIn) && matIn.length === 9 && matIn.every((v) => typeof v === "number" && Number.isFinite(v))) {
    matrix = matIn.map((v) => Math.max(-2, Math.min(2, v))) as Mat3;
  }

  const stock: FilmStock = {
    id: typeof r.id === "string" && r.id.trim() ? r.id.trim().slice(0, 64) : (fallbackId ?? `custom-${Date.now()}`),
    name: nameRaw,
    iso: Math.round(clampNumber(r.iso, 12, 12800, 400)),
    mode,
    toe: clampNumber(r.toe, 0, 0.1, 0.016),
    shoulder: clampNumber(r.shoulder, 0.05, 0.95, 0.44),
    contrast: clampNumber(r.contrast, 0.05, 0.9, 0.34),
    temp: clampNumber(r.temp, -0.5, 0.5, 0),
    tint: clampNumber(r.tint, -0.4, 0.4, 0),
    saturation: mode === "bw" ? 0 : clampNumber(r.saturation, 0, 1.8, 1.0),
    shadowTemp: clampNumber(r.shadowTemp, -0.4, 0.4, 0),
    highTemp: clampNumber(r.highTemp, -0.4, 0.4, 0),
    halation: clampNumber(r.halation, 0, 2.0, 0.06),
    halThreshold: clampNumber(r.halThreshold, 0.5, 0.98, 0.88),
    bloom: clampNumber(r.bloom, 0, 1.0, 0.04),
    grain: clampNumber(r.grain, 0, 0.12, 0.024),
    grainSize: clampNumber(r.grainSize, 0.7, 2.6, 1.05),
    matrix
  };

  if (typeof r.customColor === "string" && /^#[0-9a-fA-F]{6}$/.test(r.customColor.trim())) {
    stock.customColor = r.customColor.trim().toLowerCase();
  }
  if (r._isUserClone === true) stock._isUserClone = true;

  if (r._baseIsoProfile && typeof r._baseIsoProfile === "object") {
    const bp = r._baseIsoProfile as Record<string, unknown>;
    stock._baseIsoProfile = {
      iso: Math.round(clampNumber(bp.iso, 12, 12800, stock.iso)),
      grain: clampNumber(bp.grain, 0, 0.12, stock.grain),
      grainSize: clampNumber(bp.grainSize, 0.7, 2.6, stock.grainSize),
      contrast: clampNumber(bp.contrast, 0.05, 0.9, stock.contrast),
      toe: clampNumber(bp.toe, 0, 0.1, stock.toe),
      saturation: clampNumber(bp.saturation, 0, 1.8, stock.saturation),
      bloom: clampNumber(bp.bloom, 0, 1.0, stock.bloom)
    };
  }

  if (r._presetDefaults && typeof r._presetDefaults === "object") {
    const pd = r._presetDefaults as Record<string, unknown>;
    stock._presetDefaults = {
      toe: clampNumber(pd.toe, 0, 0.1, stock.toe),
      shoulder: clampNumber(pd.shoulder, 0.05, 0.95, stock.shoulder),
      contrast: clampNumber(pd.contrast, 0.05, 0.9, stock.contrast),
      temp: clampNumber(pd.temp, -0.5, 0.5, stock.temp),
      tint: clampNumber(pd.tint, -0.4, 0.4, stock.tint),
      saturation: clampNumber(pd.saturation, 0, 1.8, stock.saturation),
      halation: clampNumber(pd.halation, 0, 2.0, stock.halation),
      bloom: clampNumber(pd.bloom, 0, 1.0, stock.bloom),
      grain: clampNumber(pd.grain, 0, 0.12, stock.grain),
      grainSize: clampNumber(pd.grainSize, 0.7, 2.6, stock.grainSize)
    };
  }

  return stock;
}

export const PAPER_STOCKS: PaperStock[] = [
  {
    id: "ilford-rc-glossy", name: "Ilford MG RC Glossy", isBW: true,
    desc: "B&N Politenata Lucida • Neri profondi, bianchi freddi",
    swatch: "#f7f8fa",
    baseTint: [0.99, 1.0, 1.01], shadowTint: [0.98, 0.99, 1.02], highTint: [1.0, 1.0, 1.01],
    dmax: 0.98, contrastOffset: 0.06, satMult: 1.0, texture: 0.003, sheen: 0.04
  },
  {
    id: "ilford-rc-pearl", name: "Ilford MG RC Pearl", isBW: true,
    desc: "B&N Perlata • Micro-trama satinata antiriflesso",
    swatch: "#f4f3ef",
    baseTint: [1.0, 1.0, 0.99], shadowTint: [1.0, 0.99, 0.99], highTint: [1.0, 1.0, 0.99],
    dmax: 0.93, contrastOffset: 0.02, satMult: 1.0, texture: 0.018, sheen: 0.09
  },
  {
    id: "ilford-fb-classic", name: "Ilford MG FB Classic", isBW: true,
    desc: "B&N Baritata Fibra • Tono neutro museale, neri vellutati",
    swatch: "#f4f1ea",
    baseTint: [1.01, 1.0, 0.97], shadowTint: [1.01, 0.99, 0.97], highTint: [1.01, 1.0, 0.98],
    dmax: 0.97, contrastOffset: 0.05, satMult: 1.0, texture: 0.026, sheen: 0.02
  },
  {
    id: "ilford-fb-warm", name: "Ilford MG FB Warmtone", isBW: true,
    desc: "B&N Baritata Calda • Avorio tenue (viraggio opzionale)",
    swatch: "#f2e8d4",
    baseTint: [1.02, 0.99, 0.92], shadowTint: [1.04, 0.98, 0.89], highTint: [1.02, 0.99, 0.94],
    dmax: 0.94, contrastOffset: 0.03, satMult: 1.0, texture: 0.028, sheen: 0.02
  },
  {
    id: "kodak-endura", name: "Kodak Endura Supra", isBW: false,
    desc: "RA-4 Satinata • Riferimento neutro, incarnati fedeli",
    swatch: "#f6f3ec",
    baseTint: [1.0, 1.0, 0.99], shadowTint: [1.01, 1.0, 0.99], highTint: [1.0, 1.0, 0.99],
    dmax: 0.94, contrastOffset: 0.0, satMult: 1.0, texture: 0.012, sheen: 0.03
  },
  {
    id: "kodak-metallic", name: "Kodak Endura Metallic", isBW: false,
    desc: "RA-4 Metallica • Brillantezza speculare sulle alte luci",
    swatch: "#eef1f5",
    baseTint: [1.0, 1.0, 1.02], shadowTint: [0.98, 0.99, 1.03], highTint: [1.02, 1.01, 1.0],
    dmax: 0.98, contrastOffset: 0.08, satMult: 1.08, texture: 0.004, sheen: 0.16
  },
  {
    id: "fuji-crystal-glossy", name: "Fuji Crystal Archive Glossy", isBW: false,
    desc: "RA-4 Lucida • Bianchi puliti, contrasto vivace",
    swatch: "#f3f6fa",
    baseTint: [0.98, 1.0, 1.02], shadowTint: [0.97, 0.99, 1.03], highTint: [0.99, 1.0, 1.01],
    dmax: 0.97, contrastOffset: 0.06, satMult: 1.06, texture: 0.003, sheen: 0.05
  },
  {
    id: "fuji-crystal-matte", name: "Fuji Crystal Archive Matte", isBW: false,
    desc: "RA-4 Opaca • Finitura diffusa vellutata senza riflessi",
    swatch: "#f4f2ed",
    baseTint: [1.0, 1.0, 0.99], shadowTint: [1.01, 1.0, 0.99], highTint: [1.0, 1.0, 0.99],
    dmax: 0.88, contrastOffset: -0.02, satMult: 0.98, texture: 0.026, sheen: 0.0
  },
  {
    id: "ilfochrome-classic", name: "Ilfochrome-Inspired", isBW: false, isPositiveDirect: true,
    desc: "Positivo Diretto • Alta densità neri per Diapositive E-6",
    swatch: "#f4f6fa",
    baseTint: [0.99, 1.0, 1.01], shadowTint: [0.98, 0.99, 1.02], highTint: [1.01, 1.01, 1.0],
    dmax: 0.99, contrastOffset: 0.08, satMult: 1.06, texture: 0.002, sheen: 0.07
  }
];

export const PRINT_PRESETS: PrintPreset[] = [
  { id: "lab-std", name: "Lab RA-4 Neutro", sub: "Endura Satinata • Colore fedele", paperId: "kodak-endura", time: 12.0, grade: 2.5, cyan: 0, mag: 0, yel: 0, burn: 0.08, border: "none", tonerType: 0, tonerAmount: 0 },
  { id: "bw-portrait", name: "Ritratto Baritata Calda", sub: "Ilford FB Warm • Gr. 2.0 morbida", paperId: "ilford-fb-warm", time: 11.5, grade: 2.0, cyan: 0, mag: 0, yel: 0, burn: 0.14, border: "white", tonerType: 0, tonerAmount: 0 },
  { id: "bw-street", name: "Street B&N Contrasto Duro", sub: "RC Lucida Gr. 3.5 + Selenio", paperId: "ilford-rc-glossy", time: 13.0, grade: 3.5, cyan: 0, mag: 0, yel: 0, burn: 0.24, border: "white", tonerType: 1, tonerAmount: 0.4 },
  { id: "vivid-gallery", name: "Galleria Alta Brillantezza", sub: "Fuji Crystal Lucida • Marginatore", paperId: "fuji-crystal-glossy", time: 12.5, grade: 2.5, cyan: 0, mag: 0, yel: 0, burn: 0.18, border: "white", tonerType: 0, tonerAmount: 0 }
];

export const POLAROID_STOCKS: PolaroidStock[] = [
  {
    id: "color-600", name: "Color 600", tag: "600 CLASSIC", desc: "ISO 640 • Sviluppo ~2 min • Toni crema",
    format: "classic", totalRatio: 88.5 / 107.5, imgRatio: 907 / 932, padSideFrac: 0.066,
    mmLabel: "88.5×107.5mm", surface: "Lucida", devSeconds: 120,
    previewGrad: "linear-gradient(135deg, #2d5a5e, #e8b878)",
    optics: { ca: 0.08, barrel: 0.012, softness: 0.05, fadeBlack: 0.018, edgeBleed: 0.14 },
    colorGrade: { shadowLift: [-0.008, 0.014, 0.016], midGain: [1.01, 1.0, 0.97], highGain: [1.02, 1.0, 0.93] },
    film: {
      id: "pol-600", name: "Polaroid Color 600", iso: 640, mode: "color",
      toe: 0.02, shoulder: 0.5, contrast: 0.3, temp: 0.04, tint: -0.02,
      saturation: 0.92, shadowTemp: -0.05, highTemp: 0.05,
      halation: 0.0, halThreshold: 0.92, bloom: 0.03, grain: 0.02, grainSize: 1.24,
      matrix: [1.02, 0.01, -0.03, -0.02, 1.03, -0.01, 0.02, 0.03, 0.95]
    }
  },
  {
    id: "color-itype", name: "Color i-Type", tag: "i-TYPE", desc: "ISO 640 • Sviluppo ~2 min • Colori vivi",
    format: "classic", totalRatio: 88.5 / 107.5, imgRatio: 907 / 932, padSideFrac: 0.066,
    mmLabel: "88.5×107.5mm", surface: "Lucida", devSeconds: 110,
    previewGrad: "linear-gradient(135deg, #e63946, #457b9d)",
    optics: { ca: 0.05, barrel: 0.01, softness: 0.02, fadeBlack: 0.01, edgeBleed: 0.08 },
    colorGrade: { shadowLift: [-0.004, 0.006, 0.008], midGain: [1.01, 1.0, 0.99], highGain: [1.02, 1.0, 0.96] },
    film: {
      id: "pol-itype", name: "Polaroid Color i-Type", iso: 640, mode: "color",
      toe: 0.014, shoulder: 0.44, contrast: 0.35, temp: 0.02, tint: 0.0,
      saturation: 1.04, shadowTemp: -0.03, highTemp: 0.02,
      halation: 0.0, halThreshold: 0.92, bloom: 0.02, grain: 0.016, grainSize: 1.12,
      matrix: [1.03, -0.01, -0.02, -0.01, 1.02, -0.01, 0.0, 0.02, 0.98]
    }
  },
  {
    id: "sx-70", name: "SX-70 Classic", tag: "SX-70", desc: "ISO 160 • Sviluppo ~2 min • Ocra anni '70",
    format: "classic", totalRatio: 88.5 / 107.5, imgRatio: 907 / 932, padSideFrac: 0.066,
    mmLabel: "88.5×107.5mm", surface: "Spessa", devSeconds: 130,
    previewGrad: "linear-gradient(135deg, #b86f28, #f4c97a)",
    optics: { ca: 0.1, barrel: 0.014, softness: 0.07, fadeBlack: 0.018, edgeBleed: 0.16 },
    colorGrade: { shadowLift: [0.008, 0.012, 0.004], midGain: [1.04, 0.99, 0.92], highGain: [1.04, 1.0, 0.9] },
    film: {
      id: "pol-sx70", name: "Polaroid SX-70", iso: 160, mode: "color",
      toe: 0.018, shoulder: 0.56, contrast: 0.3, temp: 0.09, tint: 0.02,
      saturation: 0.92, shadowTemp: 0.02, highTemp: 0.08,
      halation: 0.0, halThreshold: 0.92, bloom: 0.04, grain: 0.018, grainSize: 1.18,
      matrix: [1.06, 0.0, -0.06, 0.02, 1.0, -0.02, -0.05, 0.04, 1.01]
    }
  },
  {
    id: "bw-600", name: "B&W 600 Mono", tag: "B&W 600", desc: "ISO 640 • Sviluppo ~95s • Argento B&N",
    format: "classic", totalRatio: 88.5 / 107.5, imgRatio: 907 / 932, padSideFrac: 0.066,
    mmLabel: "88.5×107.5mm", surface: "Satinata", devSeconds: 95,
    previewGrad: "linear-gradient(135deg, #222226, #c9c4b8)",
    optics: { ca: 0.0, barrel: 0.012, softness: 0.04, fadeBlack: 0.022, edgeBleed: 0.12 },
    colorGrade: { shadowLift: [0.012, 0.01, 0.008], midGain: [1.01, 1.0, 0.98], highGain: [1.01, 1.0, 0.96] },
    film: {
      id: "pol-bw", name: "Polaroid B&W 600", iso: 640, mode: "bw",
      toe: 0.022, shoulder: 0.44, contrast: 0.4, temp: 0.0, tint: 0.0,
      saturation: 0.0, shadowTemp: 0.02, highTemp: 0.03,
      halation: 0.0, halThreshold: 0.92, bloom: 0.02, grain: 0.03, grainSize: 1.28,
      matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1]
    }
  },
  {
    id: "round-600", name: "600 Round", tag: "ROUND Ø", desc: "ISO 640 • Finestra circolare 600",
    format: "round", totalRatio: 88.5 / 107.5, imgRatio: 1.0, padSideFrac: 0.066,
    mmLabel: "88.5×107.5mm (Ø76.8)", surface: "Lucida", devSeconds: 120,
    previewGrad: "linear-gradient(135deg, #2a9d8f, #e9c46a)",
    optics: { ca: 0.08, barrel: 0.012, softness: 0.05, fadeBlack: 0.018, edgeBleed: 0.14 },
    colorGrade: { shadowLift: [-0.008, 0.014, 0.016], midGain: [1.01, 1.0, 0.97], highGain: [1.02, 1.0, 0.93] },
    film: {
      id: "pol-round", name: "Polaroid Round 600", iso: 640, mode: "color",
      toe: 0.02, shoulder: 0.5, contrast: 0.3, temp: 0.04, tint: -0.02,
      saturation: 0.92, shadowTemp: -0.05, highTemp: 0.05,
      halation: 0.0, halThreshold: 0.92, bloom: 0.03, grain: 0.02, grainSize: 1.24,
      matrix: [1.02, 0.01, -0.03, -0.02, 1.03, -0.01, 0.02, 0.03, 0.95]
    }
  },
  {
    id: "polaroid-go", name: "Polaroid Go", tag: "GO MINI", desc: "ISO 640 • Mini tascabile (~2 min)",
    format: "go", totalRatio: 53.9 / 66.6, imgRatio: 543 / 555, padSideFrac: 0.0738,
    mmLabel: "53.9×66.6mm", surface: "Mini Lucida", devSeconds: 110,
    previewGrad: "linear-gradient(135deg, #ff6b6b, #ffd166)",
    optics: { ca: 0.12, barrel: 0.016, softness: 0.08, fadeBlack: 0.014, edgeBleed: 0.18 },
    colorGrade: { shadowLift: [-0.005, 0.01, 0.014], midGain: [1.02, 0.99, 0.98], highGain: [1.03, 1.0, 0.94] },
    film: {
      id: "pol-go", name: "Polaroid Go", iso: 640, mode: "color",
      toe: 0.016, shoulder: 0.42, contrast: 0.36, temp: 0.03, tint: -0.01,
      saturation: 1.04, shadowTemp: -0.04, highTemp: 0.04,
      halation: 0.0, halThreshold: 0.92, bloom: 0.03, grain: 0.028, grainSize: 1.42,
      matrix: [1.03, -0.01, -0.02, -0.01, 1.03, -0.02, 0.0, 0.02, 0.98]
    }
  }
];

export const POLAROID_FRAMES: PolaroidFrameStyle[] = [
  { id: "classic-white", name: "Bianca", bg: "#f6f4ee", text: "#26231e", innerBorder: "rgba(0,0,0,0.16)" },
  { id: "matte-ivory", name: "Avorio", bg: "#ede2cb", text: "#3f3628", innerBorder: "rgba(65,50,25,0.22)" },
  { id: "black-frame", name: "Black", bg: "#17171a", text: "#ede7da", innerBorder: "rgba(255,255,255,0.14)" },
  { id: "gold-frame", name: "Gold", bg: "#c8a962", text: "#261d0a", innerBorder: "rgba(38,29,10,0.26)" }
];

export const POLAROID_FONTS: PolaroidFont[] = [
  { id: "caveat", name: "Caveat", family: "Caveat", label: "Pennarello", css: '"Caveat", cursive', weight: "600", sizeMul: 1.15 },
  { id: "permanent-marker", name: "Marker", family: "Permanent Marker", label: "Sharpie", css: '"Permanent Marker", cursive', weight: "400", sizeMul: 0.9 },
  { id: "shadows-into-light", name: "Shadows", family: "Shadows Into Light", label: "Diario", css: '"Shadows Into Light", cursive', weight: "400", sizeMul: 1.0 },
  { id: "indie-flower", name: "Indie", family: "Indie Flower", label: "Morbido", css: '"Indie Flower", cursive', weight: "400", sizeMul: 0.98 },
  { id: "patrick-hand", name: "Patrick", family: "Patrick Hand", label: "Ordinato", css: '"Patrick Hand", cursive', weight: "400", sizeMul: 1.02 },
  { id: "kalam", name: "Kalam", family: "Kalam", label: "Biro", css: '"Kalam", cursive', weight: "700", sizeMul: 0.96 },
  { id: "homemade-apple", name: "Apple", family: "Homemade Apple", label: "Stilografica", css: '"Homemade Apple", cursive', weight: "400", sizeMul: 0.78 },
  { id: "reenie-beanie", name: "Reenie", family: "Reenie Beanie", label: "Penna Veloce", css: '"Reenie Beanie", cursive', weight: "400", sizeMul: 1.26 },
  { id: "gloria-hallelujah", name: "Gloria", family: "Gloria Hallelujah", label: "Spontaneo", css: '"Gloria Hallelujah", cursive', weight: "400", sizeMul: 0.86 },
  { id: "nothing-you-could-do", name: "Nothing", family: "Nothing You Could Do", label: "Calligrafico", css: '"Nothing You Could Do", cursive', weight: "400", sizeMul: 0.94 }
];

export const POLAROID_INK_COLORS: PolaroidInkColor[] = [
  { id: "auto", name: "Auto", hex: null },
  { id: "black", name: "Nero", hex: "#201e1a" },
  { id: "blue", name: "Blu Biro", hex: "#1b4494" },
  { id: "red", name: "Rosso", hex: "#b82520" },
  { id: "gold", name: "Oro", hex: "#d6a43e" },
  { id: "white", name: "Bianco", hex: "#f5f2ea" }
];

export const ANALOG_SVG_STICKERS: AnalogSticker[] = [
  { id: "washi-kraft", label: "Washi Kraft", defaultBorder: false, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><path d="M8 10 L172 8 L166 22 L173 36 L167 54 L9 56 L14 40 L6 24 Z" fill="rgba(205,168,118,0.86)" stroke="rgba(140,104,58,0.35)" stroke-width="1.5"/><path d="M18 18 L156 17 M20 32 L154 31 M16 46 L158 45" stroke="rgba(255,255,255,0.22)" stroke-width="1.2" stroke-dasharray="6 4"/></svg>` },
  { id: "washi-stripes", label: "Washi Righe", defaultBorder: false, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><defs><pattern id="st" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><rect width="8" height="16" fill="#e65f52"/><rect x="8" width="8" height="16" fill="#f7eedc"/></pattern></defs><path d="M6 12 L174 10 L169 27 L174 41 L169 54 L8 55 L13 38 L5 24 Z" fill="url(#st)" opacity="0.88"/></svg>` },
  { id: "washi-mint", label: "Washi Menta", defaultBorder: false, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><path d="M8 11 L171 9 L166 25 L173 40 L166 54 L9 55 L14 39 L7 25 Z" fill="rgba(128,196,174,0.86)"/><circle cx="42" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="76" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="110" cy="32" r="4" fill="#fff" opacity="0.55"/><circle cx="144" cy="32" r="4" fill="#fff" opacity="0.55"/></svg>` },
  { id: "stamp-instant", label: "INSTANT", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><rect x="8" y="14" width="144" height="52" rx="8" fill="#d94e3f" stroke="#8a2419" stroke-width="3"/><rect x="14" y="20" width="132" height="40" rx="4" fill="none" stroke="#fff4e6" stroke-width="2" stroke-dasharray="5 3"/><text x="80" y="48" text-anchor="middle" font-family="monospace" font-weight="900" font-size="24" fill="#fffaf0" letter-spacing="2">INSTANT</text></svg>` },
  { id: "stamp-memories", label: "MEMORIES", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><circle cx="80" cy="45" r="38" fill="#2c5e8a" stroke="#183a59" stroke-width="3"/><circle cx="80" cy="45" r="31" fill="none" stroke="#f5efe0" stroke-width="1.8" stroke-dasharray="4 3"/><text x="80" y="41" text-anchor="middle" font-family="monospace" font-weight="900" font-size="11" fill="#ffd98e">MEMORIES</text><text x="80" y="57" text-anchor="middle" font-family="monospace" font-weight="800" font-size="10" fill="#ffffff">★ ANALOG ★</text></svg>` },
  { id: "badge-35mm", label: "600 FILM", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 90"><rect x="10" y="15" width="130" height="60" rx="10" fill="#1b1b20" stroke="#e0a13c" stroke-width="3"/><rect x="16" y="21" width="118" height="10" fill="#e63946"/><rect x="16" y="31" width="118" height="8" fill="#f4a261"/><text x="75" y="61" text-anchor="middle" font-family="monospace" font-weight="900" font-size="21" fill="#ffffff">POLAROID</text></svg>` },
  { id: "doodle-heart", label: "Cuore Penna", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M60 98 C25 74 14 50 22 32 C30 16 50 18 60 34 C70 18 90 16 98 32 C106 50 95 74 60 98 Z" fill="#e84855" stroke="#9e1c28" stroke-width="4" stroke-linejoin="round"/><path d="M35 36 C38 28 46 27 50 31" fill="none" stroke="#ffd2d6" stroke-width="4" stroke-linecap="round"/></svg>` },
  { id: "doodle-star", label: "Stella", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><polygon points="60,12 73,42 106,45 81,67 88,99 60,82 32,99 39,67 14,45 47,42" fill="#f4b942" stroke="#b57a14" stroke-width="4" stroke-linejoin="round"/></svg>` },
  { id: "doodle-sparkles", label: "Sparkles", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M52 16 Q54 48 86 50 Q54 52 52 84 Q50 52 18 50 Q50 48 52 16 Z" fill="#ffd15c" stroke="#c98b18" stroke-width="3"/><path d="M90 66 Q91 82 107 83 Q91 84 90 100 Q89 84 73 83 Q89 82 90 66 Z" fill="#ffe48f" stroke="#c98b18" stroke-width="2.5"/></svg>` },
  { id: "doodle-arrow", label: "Freccia", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 90"><path d="M16 64 Q56 18 112 36" fill="none" stroke="#ff6242" stroke-width="8" stroke-linecap="round"/><path d="M95 20 L118 37 L93 51" fill="none" stroke="#ff6242" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>` },
  { id: "paperclip", label: "Graffetta", defaultBorder: false, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 130"><path d="M36 28 L36 92 A14 14 0 0 0 64 92 L64 24 A20 20 0 0 0 24 24 L24 88 A24 24 0 0 0 72 88 L72 34" fill="none" stroke="#c9ced6" stroke-width="7" stroke-linecap="round"/><path d="M36 28 L36 92 A14 14 0 0 0 64 92 L64 24 A20 20 0 0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="0.7"/></svg>` },
  { id: "stamp-love", label: "LOVE", defaultBorder: true, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 80"><rect x="10" y="14" width="130" height="52" rx="26" fill="#ff5c77" stroke="#b52641" stroke-width="3"/><text x="75" y="49" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="25" fill="#ffffff" letter-spacing="3">♥ LOVE</text></svg>` }
];

export const STICKER_CATEGORIES: StickerCategory[] = [
  { id: "analog", name: "Analog & Washi", type: "analog" },
  { id: "love", name: "Amore", emojis: ["❤️", "💖", "🫶", "💋", "✨", "🔥", "🥹", "😍", "💐", "🌹", "💌", "🦋"] },
  { id: "travel", name: "Viaggi & Foto", emojis: ["📸", "✈️", "🌴", "🌊", "☀️", "🗺️", "🛵", "⛺", "🏔️", "🌅", "🏖️", "🧭"] },
  { id: "party", name: "Feste & Cibo", emojis: ["🥂", "🎂", "🎉", "🎵", "🪩", "🕶️", "🍕", "☕", "🍦", "🍓", "🐾", "⭐"] }
];

export const VINTAGE_DECADES: VintageDecade[] = [
  {
    id: "1940s", name: "Anni '40 • Photo-Pac", subtitle: "Photo-Pac '49 • 50mm f/14 • ISO 25 • 8 pose",
    vfSpec: "50mm f/14 • 1/50s • ISO 25", tag: "PHOTO-PAC", yearStamp: "'49",
    cameraModel: "Photo-Pac Camera",
    filmStock: "Kodacolor 127 • ISO 25 (1949)",
    eraLabel: "1940s · Box Economica",
    bodyHeadline: "Photo-Pac",
    bodyInstructions: "SNAP AND MAIL • 8 EXPOSURES • PRINTED 3¼×4½\" • DALLAS 6, TEXAS",
    bodySpecLine: "LENS 50mm f/14 • 1/50s • ISO 25",
    isDisposable: false,
    lensLabel: "50mm f/14",
    focalLengthMm: 50,
    eqFocalLengthMm: 50,
    fovZoom: 1.65,
    aperture: 14,
    shutterSec: 1 / 50,
    shutterLabel: "1/50s",
    iso: 25,
    ev100: 15.26,
    stampStyle: "archival-stamp", color: "#d63626", textColor: "#fff8e8", stampColor: "#f0d399", evBase: 0.02,
    optics: { ca: 0.14, barrel: 0.028, softness: 0.28, vignette: 0.42, bloom: 0.18 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.032, contrast: 0.36, shoulder: 0.46, saturation: 0.66,
      temp: 0.045, tint: -0.012,
      matrix: [1.04, 0.02, -0.06, 0.01, 0.98, 0.01, -0.06, 0.06, 1.00],
      halation: 0.07, halThreshold: 0.87, grain: 0.034, grainSize: 1.24
    },
    labGrade: { shadowLift: [0.008, 0.002, -0.008], midGain: [1.03, 0.99, 0.91], highGain: [1.04, 0.99, 0.88] },
    aging: { leakProb: 0.20, chemProb: 0.10, agedProb: 0.30, scratchProb: 0.20 }
  },
  {
    id: "1950s", name: "Anni '50 • Brownie", subtitle: "Brownie Holiday '53 • 75mm f/14 • ISO 32",
    vfSpec: "75mm (≈50mm eq) f/14 • 1/40s • ISO 32", tag: "BROWNIE '53", yearStamp: "'53",
    cameraModel: "Kodak Brownie Holiday",
    filmStock: "Kodacolor 127 • ISO 32 (1953)",
    eraLabel: "1950s · Bachelite",
    bodyHeadline: "BROWNIE Holiday",
    bodyInstructions: "EASTMAN KODAK CO. • ROCHESTER, N.Y. • KODET/DAKON LENS • 127 FILM",
    bodySpecLine: "75mm (≈50mm eq) f/14 • 1/40s • ISO 32",
    isDisposable: false,
    lensLabel: "75mm f/14",
    focalLengthMm: 75,
    eqFocalLengthMm: 50,
    fovZoom: 1.65,
    aperture: 14,
    shutterSec: 1 / 40,
    shutterLabel: "1/40s",
    iso: 32,
    ev100: 14.58,
    stampStyle: "kodachrome-serif", color: "#8a2521", textColor: "#f5efe0", stampColor: "#ffd07a", evBase: 0.03,
    optics: { ca: 0.12, barrel: 0.022, softness: 0.22, vignette: 0.34, bloom: 0.16 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.022, contrast: 0.40, shoulder: 0.42, saturation: 1.06,
      temp: 0.038, tint: 0.004,
      matrix: [1.08, -0.04, -0.04, 0.01, 0.99, 0.0, -0.04, 0.03, 1.01],
      halation: 0.08, halThreshold: 0.87, grain: 0.020, grainSize: 1.06
    },
    labGrade: { shadowLift: [-0.008, -0.004, 0.008], midGain: [1.03, 0.99, 0.95], highGain: [1.04, 1.0, 0.92] },
    aging: { leakProb: 0.18, chemProb: 0.06, agedProb: 0.20, scratchProb: 0.10 }
  },
  {
    id: "1960s", name: "Anni '60 • Instamatic 100", subtitle: "Instamatic 100 '63 • 43mm f/11 • ISO 64",
    vfSpec: "43mm (≈47mm eq) f/11 • 1/90s • ISO 64", tag: "INSTA 100", yearStamp: "'63",
    cameraModel: "Kodak Instamatic 100",
    filmStock: "Kodacolor-X 126 • ISO 64 (1963)",
    eraLabel: "1960s · Cartuccia 126",
    bodyHeadline: "INSTAMATIC 100",
    bodyInstructions: "POP-UP FLASH • 126 CARTRIDGE • KODAK ROCHESTER • AIM & SHOOT",
    bodySpecLine: "43mm f/11 • 1/90s (1/40s FLASH) • ISO 64",
    isDisposable: false,
    lensLabel: "43mm f/11",
    focalLengthMm: 43,
    eqFocalLengthMm: 47,
    fovZoom: 1.56,
    aperture: 11,
    shutterSec: 1 / 90,
    shutterLabel: "1/90s",
    flashShutterSec: 1 / 40,
    iso: 64,
    ev100: 14.05,
    stampStyle: "mod-geometric", color: "#c8232c", textColor: "#ffffff", stampColor: "#ff9a3c", evBase: 0.04,
    optics: { ca: 0.18, barrel: 0.024, softness: 0.19, vignette: 0.30, bloom: 0.15 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.015, contrast: 0.36, shoulder: 0.44, saturation: 1.10,
      temp: 0.032, tint: -0.012,
      matrix: [1.06, -0.03, -0.03, -0.01, 1.02, -0.01, -0.03, 0.04, 0.99],
      halation: 0.09, halThreshold: 0.87, grain: 0.020, grainSize: 1.04
    },
    labGrade: { shadowLift: [-0.004, 0.004, 0.012], midGain: [1.02, 1.00, 0.95], highGain: [1.03, 1.00, 0.92] },
    aging: { leakProb: 0.22, chemProb: 0.06, agedProb: 0.18, scratchProb: 0.10 }
  },
  {
    id: "1970s", name: "Anni '70 • Pocket 20", subtitle: "Pocket Instamatic 20 '72 • 25mm f/9.5 • ISO 80",
    vfSpec: "25mm (≈50mm eq) f/9.5 • 1/100s • ISO 80", tag: "POCKET 20", yearStamp: "'72",
    cameraModel: "Kodak Pocket Instamatic 20",
    filmStock: "Kodacolor II 110 • ISO 80 (1972)",
    eraLabel: "1970s · Formato 110",
    bodyHeadline: "Pocket Instamatic 20",
    bodyInstructions: "SLIDE COVER TO SHOOT • MAGICUBE FLASH • 110 CARTRIDGE • 5ft–∞",
    bodySpecLine: "25mm (≈50mm eq) f/9.5 • 1/100s • ISO 80",
    isDisposable: false,
    lensLabel: "25mm f/9.5",
    focalLengthMm: 25,
    eqFocalLengthMm: 50,
    fovZoom: 1.65,
    aperture: 9.5,
    shutterSec: 1 / 100,
    shutterLabel: "1/100s",
    flashShutterSec: 1 / 40,
    iso: 80,
    ev100: 13.46,
    stampStyle: "retro-groovy", color: "#dc2626", textColor: "#ffffff", stampColor: "#ff8c2e", evBase: 0.02,
    optics: { ca: 0.24, barrel: 0.028, softness: 0.26, vignette: 0.36, bloom: 0.18 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.012, contrast: 0.32, shoulder: 0.48, saturation: 0.98,
      temp: 0.056, tint: 0.006,
      matrix: [1.05, 0.0, -0.05, 0.02, 1.00, -0.02, -0.05, 0.03, 1.02],
      halation: 0.10, halThreshold: 0.86, grain: 0.036, grainSize: 1.28
    },
    labGrade: { shadowLift: [0.006, 0.002, -0.012], midGain: [1.04, 0.99, 0.92], highGain: [1.04, 0.99, 0.90] },
    aging: { leakProb: 0.26, chemProb: 0.08, agedProb: 0.22, scratchProb: 0.14 }
  },
  {
    id: "1980s", name: "Anni '80 • Utsurun-Desu", subtitle: "Super HR 100 '86 • 32mm f/10 • ISO 100",
    vfSpec: "32mm f/10 • 1/140s • ISO 100", tag: "FUJI '86", yearStamp: "'86",
    cameraModel: "Fujifilm Utsurun-Desu (Super HR 100)",
    filmStock: "Fujicolor Super HR • ISO 100 (1986)",
    eraLabel: "1980s · Prima Usa & Getta",
    bodyHeadline: "FUJICOLOR SUPER HR 100",
    bodyInstructions: "FILM WITH LENS • WIND UNTIL STOP • 1m–∞ FIXED FOCUS • DO NOT OPEN",
    bodySpecLine: "32mm f/10 • 1/140s • ISO 100",
    isDisposable: true,
    lensLabel: "32mm f/10",
    focalLengthMm: 32,
    eqFocalLengthMm: 32,
    fovZoom: 1.28,
    aperture: 10,
    shutterSec: 1 / 140,
    shutterLabel: "1/140s",
    iso: 100,
    ev100: 13.77,
    stampStyle: "quartz", color: "#15994c", textColor: "#ffffff", stampColor: "#ff5518", evBase: 0.05,
    optics: { ca: 0.26, barrel: 0.032, softness: 0.20, vignette: 0.32, bloom: 0.16 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.022, contrast: 0.40, shoulder: 0.38, saturation: 1.16,
      temp: -0.018, tint: -0.022,
      matrix: [1.02, -0.02, 0.0, -0.02, 1.03, -0.01, -0.01, 0.02, 0.99],
      halation: 0.11, halThreshold: 0.86, grain: 0.022, grainSize: 1.02
    },
    labGrade: { shadowLift: [-0.008, 0.002, 0.012], midGain: [0.99, 1.02, 1.01], highGain: [1.00, 1.01, 1.00] },
    aging: { leakProb: 0.24, chemProb: 0.03, agedProb: 0.04, scratchProb: 0.05 }
  },
  {
    id: "1990s", name: "Anni '90 • Stretch 35", subtitle: "Kodak Stretch 35 '90 • 25mm f/12 • ISO 200",
    vfSpec: "25mm f/12 • 1/100s • ISO 200", tag: "STRETCH 35", yearStamp: "'90",
    cameraModel: "Kodak Stretch 35",
    filmStock: "Kodacolor Gold • ISO 200 (1990)",
    eraLabel: "1990s · Usa & Getta Panoramica",
    bodyHeadline: "Kodak Stretch 35",
    bodyInstructions: "3½ × 10\" PANORAMIC PRINT • WIND BEFORE EACH SHOT • LOADED WITH GOLD 200",
    bodySpecLine: "25mm WIDE f/12 • 1/100s • ISO 200",
    isDisposable: true,
    lensLabel: "25mm f/12",
    focalLengthMm: 25,
    eqFocalLengthMm: 25,
    fovZoom: 1.0,
    aperture: 12,
    shutterSec: 1 / 100,
    shutterLabel: "1/100s",
    iso: 200,
    ev100: 12.81,
    stampStyle: "dot-matrix", color: "#f6b800", textColor: "#14120e", stampColor: "#ff6a22", evBase: 0.06,
    optics: { ca: 0.30, barrel: 0.040, softness: 0.22, vignette: 0.34, bloom: 0.20 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.020, contrast: 0.42, shoulder: 0.37, saturation: 1.18,
      temp: 0.042, tint: -0.008,
      matrix: [1.07, -0.03, -0.04, -0.01, 1.00, 0.01, -0.04, 0.02, 1.02],
      halation: 0.13, halThreshold: 0.85, grain: 0.026, grainSize: 1.06
    },
    labGrade: { shadowLift: [-0.006, -0.002, 0.004], midGain: [1.04, 1.00, 0.94], highGain: [1.05, 1.01, 0.92] },
    aging: { leakProb: 0.30, chemProb: 0.0, agedProb: 0.0, scratchProb: 0.0 }
  },
  {
    id: "1999", name: "1999 • SuperEye 800", subtitle: "Fujifilm Superia 800 • 32mm f/10 • ISO 800",
    vfSpec: "32mm f/10 • 1/125s • ISO 800", tag: "1999", yearStamp: "'99",
    cameraModel: "Fujifilm SuperEye 800",
    filmStock: "Fujicolor Superia • ISO 800 (1999)",
    eraLabel: "1999 · Plastica Y2K",
    bodyHeadline: "SuperEye 800",
    bodyInstructions: "FILM WITH LENS • FLASH SWITCH ON/OFF • 1m–∞ • TURN WHEEL TO ADVANCE",
    bodySpecLine: "32mm f/10 • 1/125s • ISO 800",
    isDisposable: true,
    lensLabel: "32mm f/10",
    focalLengthMm: 32,
    eqFocalLengthMm: 32,
    fovZoom: 1.28,
    aperture: 10,
    shutterSec: 1 / 125,
    shutterLabel: "1/125s",
    iso: 800,
    ev100: 10.61,
    stampStyle: "y2k-quartz", color: "#2255d4", textColor: "#ffffff", stampColor: "#ffcb3d", leakMode: 2, evBase: -0.22,
    optics: { ca: 0.36, barrel: 0.010, softness: 0.16, vignette: 0.16, bloom: 0.18 },
    emulsion: {
      isBW: false, orthoBW: false,
      toe: 0.005, contrast: 0.42, shoulder: 0.34, saturation: 1.06,
      temp: -0.022, tint: 0.036,
      // GLSL column-major: leggera dominante malva-fredda da vera usa & getta 1999 (zero fucsia neon)
      matrix: [1.02, 0.0, -0.01, -0.01, 0.98, 0.0, -0.01, 0.01, 1.03],
      halation: 0.07, halThreshold: 0.88, grain: 0.030, grainSize: 1.06
    },
    labGrade: {
      shadowLift: [0.004, 0.0, 0.022],
      midGain: [1.03, 0.95, 1.05],
      highGain: [1.02, 0.97, 1.02]
    },
    aging: { leakProb: 0.18, chemProb: 0.0, agedProb: 0.0, scratchProb: 0.0 }
  }
];

const FILMS_KEY = "analog_lab_films_v12";
const LEGACY_FILMS_KEYS = ["analog_lab_films_v12", "analog_lab_films_v10", "analog_lab_films_v9"];

let filmsState: FilmStock[] = loadSavedFilms();

function loadSavedFilms(): FilmStock[] {
  for (const key of LEGACY_FILMS_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const clean = parsed
        .map((item) => sanitizeFilmStock(item))
        .filter((f): f is FilmStock => !!f && f.id !== "polaroid-600");
      if (clean.length > 0) return clean;
    } catch {
      /* ignore corrupted localStorage */
    }
  }
  return structuredClone(DEFAULT_FILMS);
}

export function getFilms(): FilmStock[] {
  return filmsState;
}

export function setFilms(next: FilmStock[]): void {
  filmsState = next.length > 0 ? next : structuredClone(DEFAULT_FILMS);
  saveFilms();
}

export function saveFilms(): void {
  try {
    localStorage.setItem(FILMS_KEY, JSON.stringify(filmsState));
  } catch {
    /* ignore */
  }
}

export function getDefaultPaperIdForFilm(film?: FilmStock | null): string {
  if (!film) return "kodak-endura";
  if (film.mode === "bw") return "ilford-rc-glossy";
  if (film.mode === "slide") return "ilfochrome-classic";
  return "kodak-endura";
}

export function createDefaultFrameDefects(seed = Math.random()): FrameDefects {
  return {
    seed,
    lightLeak: { active: false, intensity: 0 },
    chemStain: { active: false, intensity: 0 },
    agedPaper: { active: false, intensity: 0 },
    scratches: { active: false, intensity: 0 }
  };
}

export function ensureFrameDefects(frame: { defects?: FrameDefects; defectSeed?: number }): FrameDefects {
  if (!frame.defects) {
    frame.defects = createDefaultFrameDefects(typeof frame.defectSeed === "number" ? frame.defectSeed : Math.random());
  }
  if (typeof frame.defects.seed !== "number") {
    frame.defects.seed = typeof frame.defectSeed === "number" ? frame.defectSeed : Math.random();
  }
  return frame.defects;
}

export function hasAnyFrameDefect(frame: { defects?: FrameDefects; defectSeed?: number }): boolean {
  const d = ensureFrameDefects(frame);
  return (
    (d.lightLeak.active && d.lightLeak.intensity > 0) ||
    (d.chemStain.active && d.chemStain.intensity > 0) ||
    (d.agedPaper.active && d.agedPaper.intensity > 0) ||
    (d.scratches.active && d.scratches.intensity > 0)
  );
}
