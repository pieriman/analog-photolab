/* =========================================================
   UTILS.TS — ANALOG LAB v5.0
   Blob/Immagini, sicurezza dati, ZIP anti-crash RAM,
   lettura dimensioni reali JPEG (SOF) e cap iOS 16 MP
   ========================================================= */

export function onId<K extends keyof HTMLElementEventMap>(
  id: string,
  event: K,
  handler: (this: HTMLElement, ev: HTMLElementEventMap[K]) => unknown
): HTMLElement | null {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, handler as EventListener);
  return el;
}

export function waitPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

export function withTimeout<T>(promise: Promise<T>, ms: number, fallbackVal: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallbackVal),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallbackVal), ms);
    })
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeHexColor(value: unknown, fallback = "#e0a13c"): string {
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

export function isValidImageDataUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value);
}

export function safeDataUrlToBlob(dataUrl: string): Blob | null {
  if (!isValidImageDataUrl(dataUrl)) return null;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64$/i);
  if (!mimeMatch) return null;
  const mime = mimeMatch[1].toLowerCase() === "image/jpg" ? "image/jpeg" : mimeMatch[1].toLowerCase();
  try {
    const b64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, "");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
    r.onerror = () => reject(r.error ?? new Error("Errore lettura blob"));
    r.readAsDataURL(blob);
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = "image/jpeg",
  quality = 0.92
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/** Limita l'area canvas per evitare esportazioni bianche/vuote su Safari iOS (limite ~16.7 MP). */
export function capDimsForSafeCanvas(
  width: number,
  height: number,
  maxSide = 4096,
  maxArea = 15_200_000
): { width: number; height: number; scale: number } {
  let scale = 1;
  if (width > maxSide || height > maxSide) {
    scale = Math.min(scale, maxSide / Math.max(1, width), maxSide / Math.max(1, height));
  }
  const area = width * scale * (height * scale);
  if (area > maxArea) {
    scale *= Math.sqrt(maxArea / area);
  }
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    scale
  };
}

export function loadImageFromSource(srcOrBlob: Blob | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let objectUrl: string | null = null;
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

export async function loadFastThumbnailSource(
  srcOrBlob: Blob | string,
  maxWidth = 500
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function" && srcOrBlob instanceof Blob) {
    try {
      return await createImageBitmap(srcOrBlob, {
        resizeWidth: maxWidth,
        imageOrientation: "from-image"
      });
    } catch {
      /* fallback */
    }
  }
  return loadImageFromSource(srcOrBlob);
}

export function closeBitmapIfNeeded(src: ImageBitmap | HTMLImageElement | HTMLCanvasElement | null | undefined): void {
  if (src && typeof (src as ImageBitmap).close === "function") {
    try {
      (src as ImageBitmap).close();
    } catch {
      /* ignore */
    }
  }
}

export function attachBlobToImage(img: HTMLImageElement, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const cleanup = () => URL.revokeObjectURL(url);
  img.onload = cleanup;
  img.onerror = cleanup;
  img.src = url;
}

export function downloadSingleBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

/** Legge larghezza e altezza reali dall'header JPEG (SOF0/SOF1/SOF2) per PDF sempre validi. */
export async function readJpegDimensions(
  blob: Blob,
  fallbackW: number,
  fallbackH: number
): Promise<{ width: number; height: number }> {
  try {
    const slice = blob.slice(0, Math.min(blob.size, 256 * 1024));
    const bytes = new Uint8Array(await slice.arrayBuffer());
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return { width: fallbackW, height: fallbackH };
    }
    let offset = 2;
    while (offset + 4 < bytes.length) {
      while (offset < bytes.length && bytes[offset] !== 0xff) offset++;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) break;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        if (offset + 7 <= bytes.length) {
          const h = (bytes[offset + 3] << 8) | bytes[offset + 4];
          const w = (bytes[offset + 5] << 8) | bytes[offset + 6];
          if (w > 0 && h > 0) return { width: w, height: h };
        }
      }
      offset += segLen;
    }
  } catch {
    /* fallback */
  }
  return { width: fallbackW, height: fallbackH };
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

function crc32Bytes(u8: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC32_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeUniqueFilename(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let i = 2;
  while (used.has(`${base}-${i}${ext}`)) i++;
  const finalName = `${base}-${i}${ext}`;
  used.add(finalName);
  return finalName;
}

export interface ZipItem {
  name: string;
  blob: Blob;
}

/** Generatore ZIP leggero: evita di duplicare tutti i byte full-res nella RAM di iOS/Android. */
export async function buildZipBlob(
  items: ZipItem[],
  onProgress?: (current: number, total: number, name: string) => void
): Promise<Blob> {
  const encoder = new TextEncoder();
  const localParts: BlobPart[] = [];
  const centralParts: ArrayBuffer[] = [];
  const usedNames = new Set<string>();
  let offset = 0;

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const safeName = makeUniqueFilename(item.name, usedNames);
    if (onProgress) onProgress(idx + 1, items.length, safeName);
    await waitPaint();

    const nameBytes = encoder.encode(safeName);
    const dataBytes = new Uint8Array(await item.blob.arrayBuffer());
    const crc = crc32Bytes(dataBytes);
    const dataLen = dataBytes.length;

    const lh = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataLen, true);
    lv.setUint32(22, dataLen, true);
    lv.setUint16(26, nameBytes.length, true);
    new Uint8Array(lh, 30).set(nameBytes);

    localParts.push(lh, item.blob);

    const ch = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataLen, true);
    cv.setUint32(24, dataLen, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nameBytes);

    centralParts.push(ch);
    offset += 30 + nameBytes.length + dataLen;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, items.length, true);
  ev.setUint16(10, items.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
}

export async function downloadImagesBatch(
  items: ZipItem[],
  zipName: string,
  onProgress?: (current: number, total: number, name: string) => void
): Promise<void> {
  if (!items.length) return;
  if (items.length === 1) {
    downloadSingleBlob(items[0].blob, items[0].name);
    return;
  }
  const zipBlob = await buildZipBlob(items, onProgress);
  downloadSingleBlob(zipBlob, zipName);
}

export function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "analog";
}

/**
 * Fonde otticamente due esposizioni in modalità screen (additivo morbido),
 * adattando la prima alla cornice della seconda con crop center-cover.
 */
export function blendDoubleExposure(
  firstCanvas: HTMLCanvasElement,
  secondCanvas: HTMLCanvasElement,
  exposureGain = 0.9
): HTMLCanvasElement {
  const w = Math.max(1, secondCanvas.width);
  const h = Math.max(1, secondCanvas.height);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d")!;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, h);

  // Center-cover crop per evitare distorsioni se l'orientamento cambia tra i due scatti
  const fw = Math.max(1, firstCanvas.width);
  const fh = Math.max(1, firstCanvas.height);
  const scale = Math.max(w / fw, h / fh);
  const drawW = fw * scale;
  const drawH = fh * scale;
  const offsetX = (w - drawW) * 0.5;
  const offsetY = (h - drawH) * 0.5;

  const gain = Math.max(0.5, Math.min(1.0, exposureGain));
  ctx.globalAlpha = gain;
  ctx.drawImage(firstCanvas, offsetX, offsetY, drawW, drawH);

  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = gain;
  ctx.drawImage(secondCanvas, 0, 0, w, h);

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1.0;
  return out;
}

/**
 * Crea un ObjectURL leggero per la ghost overlay nel mirino rilasciando subito il canvas temporaneo.
 */
export async function createMxGhostObjectUrl(
  sourceCanvas: HTMLCanvasElement,
  maxLongSide = 720
): Promise<string | null> {
  const sw = Math.max(1, sourceCanvas.width);
  const sh = Math.max(1, sourceCanvas.height);
  const scale = Math.min(1, maxLongSide / Math.max(sw, sh));
  const tmp = document.createElement("canvas");
  tmp.width = Math.max(1, Math.round(sw * scale));
  tmp.height = Math.max(1, Math.round(sh * scale));
  tmp.getContext("2d")!.drawImage(sourceCanvas, 0, 0, tmp.width, tmp.height);
  try {
    const blob = await canvasToBlob(tmp, "image/jpeg", 0.72);
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    tmp.width = 0;
    tmp.height = 0;
  }
}

