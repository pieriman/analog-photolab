/* =========================================================
   STORAGE.TS — ANALOG LAB v5.0
   IndexedDB a store separati (Meta leggeri + Frame individuali!)
   - Mettere una stella o muovere uno slider NON riscrive mai l'intero rullino
   - Migrazione automatica non distruttiva dal vecchio AnalogCameraDB_v7
   - Fallback in RAM anche per i rullini 35mm
   - Avvisi reali su QuotaExceededError / errori disco
   ========================================================= */

import type {
  BackupPayload,
  FilmFrameRecord,
  FilmRollHydrated,
  FilmRollMeta,
  PolaroidShot,
  VintageFrameRecord,
  VintageRollHydrated,
  VintageRollMeta
} from "./types";
import { getFilms, saveFilms, sanitizeFilmStock, setFilms } from "./catalog";
import { blobToDataUrl, safeDataUrlToBlob } from "./utils";
import { showToast } from "./ui";

const DB_NAME = "AnalogCameraDB_v8";
const DB_VERSION = 1;
const LEGACY_DB_NAME = "AnalogCameraDB_v7";

let db: IDBDatabase | null = null;
let quotaWarned = false;

// Fallback in RAM (utilizzato solo se IndexedDB non è disponibile, es. Safari privato restrittivo)
const memRolls = new Map<string, FilmRollMeta>();
const memRollFrames = new Map<string, FilmFrameRecord>();
const memVintageRolls = new Map<string, VintageRollMeta>();
const memVintageFrames = new Map<string, VintageFrameRecord>();
const memPolaroids = new Map<string, PolaroidShot>();

function notifyStorageError(err: unknown): void {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "QuotaExceededError") {
    if (!quotaWarned) {
      quotaWarned = true;
      showToast("Memoria del browser piena! Esporta o pulisci gli scatti vecchi nelle Impostazioni.", {
        tone: "error",
        durationMs: 6500
      });
      setTimeout(() => { quotaWarned = false; }, 12000);
    }
  } else {
    showToast("Errore salvataggio locale: alcuni scatti potrebbero restare solo in memoria.", {
      tone: "warn",
      durationMs: 4500
    });
  }
}

export function initStorageDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), 2000);
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("rolls")) d.createObjectStore("rolls", { keyPath: "id" });
        if (!d.objectStoreNames.contains("rollFrames")) {
          const st = d.createObjectStore("rollFrames", { keyPath: "id" });
          st.createIndex("by_roll", "rollId", { unique: false });
        }
        if (!d.objectStoreNames.contains("vintageRolls")) d.createObjectStore("vintageRolls", { keyPath: "id" });
        if (!d.objectStoreNames.contains("vintageFrames")) {
          const st = d.createObjectStore("vintageFrames", { keyPath: "id" });
          st.createIndex("by_roll", "rollId", { unique: false });
        }
        if (!d.objectStoreNames.contains("polaroidShots")) d.createObjectStore("polaroidShots", { keyPath: "id" });
      };
      req.onsuccess = async () => {
        clearTimeout(timer);
        db = req.result;
        await migrateLegacyDBIfNeeded().catch(() => {});
        resolve(db);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      req.onblocked = () => {
        clearTimeout(timer);
        resolve(null);
      };
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}


function putRecord<T>(storeName: string, record: T): Promise<boolean> {
  const database = db;
  if (!database || !database.objectStoreNames.contains(storeName)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    const timer = setTimeout(() => done(false), 4500);
    try {
      const tx = database.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => { clearTimeout(timer); done(true); };
      tx.onerror = () => { clearTimeout(timer); notifyStorageError(tx.error); done(false); };
      tx.onabort = () => { clearTimeout(timer); notifyStorageError(tx.error); done(false); };
    } catch (err) {
      clearTimeout(timer);
      notifyStorageError(err);
      done(false);
    }
  });
}

function deleteRecord(storeName: string, key: string): Promise<boolean> {
  const database = db;
  if (!database || !database.objectStoreNames.contains(storeName)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    const timer = setTimeout(() => done(false), 2500);
    try {
      const tx = database.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => { clearTimeout(timer); done(true); };
      tx.onerror = () => { clearTimeout(timer); done(false); };
      tx.onabort = () => { clearTimeout(timer); done(false); };
    } catch {
      clearTimeout(timer);
      done(false);
    }
  });
}

function getAllRecords<T>(storeName: string): Promise<T[]> {
  const database = db;
  if (!database || !database.objectStoreNames.contains(storeName)) return Promise.resolve([]);
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function getByRollIndex<T>(storeName: string, rollId: string): Promise<T[]> {
  const database = db;
  if (!database || !database.objectStoreNames.contains(storeName)) return Promise.resolve([]);
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, "readonly");
      const idx = tx.objectStore(storeName).index("by_roll");
      const req = idx.getAll(rollId);
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/* --- Migrazione automatica dal vecchio AnalogCameraDB_v7 --- */
async function migrateLegacyDBIfNeeded(): Promise<void> {
  const flagKey = "analog_lab_migrated_v8";
  if (!db || localStorage.getItem(flagKey) === "1") return;

  const existingNew = await getAllRecords("rolls");
  const existingNewV = await getAllRecords("vintageRolls");
  const existingNewP = await getAllRecords("polaroidShots");
  if (existingNew.length || existingNewV.length || existingNewP.length) {
    localStorage.setItem(flagKey, "1");
    return;
  }

  const legacyDb = await new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB.databases !== "function") {
      // Alcuni Safari vecchi non espongono indexedDB.databases(); evitiamo di creare DB vuoti.
      resolve(null);
      return;
    }
    indexedDB.databases().then((list) => {
      if (!list.some((info) => info.name === LEGACY_DB_NAME)) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    }).catch(() => resolve(null));
  });

  if (!legacyDb) {
    localStorage.setItem(flagKey, "1");
    return;
  }

  try {
    const readLegacy = <T>(storeName: string): Promise<T[]> => {
      if (!legacyDb.objectStoreNames.contains(storeName)) return Promise.resolve([]);
      return new Promise((resolve) => {
        const tx = legacyDb.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => resolve([]);
      });
    };

    const oldRolls = await readLegacy<Record<string, unknown>>("rolls");
    const oldVRolls = await readLegacy<Record<string, unknown>>("vintageRolls");
    const oldPols = await readLegacy<PolaroidShot>("polaroidShots");

    let migratedCount = 0;

    for (const r of oldRolls) {
      const id = String(r.id || "");
      if (!id) continue;
      const frames = Array.isArray(r.frames) ? (r.frames as Record<string, unknown>[]) : [];
      const frameIds: string[] = [];
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const fid = `${id}-f${i + 1}-${Date.now().toString(36)}`;
        frameIds.push(fid);
        await saveRollFrame({
          ...(f as unknown as FilmFrameRecord),
          id: fid,
          rollId: id,
          number: typeof f.number === "number" ? f.number : i + 1,
          hardwareFlashFired: !!f.flash
        });
      }
      await saveRollMeta({
        id,
        createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
        film: sanitizeFilmStock(r.film) ?? getFilms()[0],
        capacity: typeof r.capacity === "number" ? r.capacity : 12,
        status: r.status === "developed" ? "developed" : (r.status === "rewound" ? "rewound" : "shooting"),
        pushStops: typeof r.pushStops === "number" ? r.pushStops : 0,
        devDefects: (r.devDefects as FilmRollMeta["devDefects"]) ?? { lightLeaks: false, chemStains: false, agedPaper: false },
        frameIds
      });
      migratedCount++;
    }

    for (const vr of oldVRolls) {
      const id = String(vr.id || "");
      if (!id) continue;
      const frames = Array.isArray(vr.frames) ? (vr.frames as Record<string, unknown>[]) : [];
      const frameIds: string[] = [];
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const fid = `${id}-vf${i + 1}-${Date.now().toString(36)}`;
        frameIds.push(fid);
        await saveVintageFrame({
          ...(f as unknown as VintageFrameRecord),
          id: fid,
          rollId: id,
          number: typeof f.number === "number" ? f.number : i + 1
        });
      }
      await saveVintageRollMeta({
        id,
        createdAt: typeof vr.createdAt === "number" ? vr.createdAt : Date.now(),
        decadeId: (vr.decadeId as VintageRollMeta["decadeId"]) || "1990s",
        capacity: typeof vr.capacity === "number" ? vr.capacity : 12,
        status: vr.status === "developed" ? "developed" : "shooting",
        frameIds
      });
      migratedCount++;
    }

    for (const ps of oldPols) {
      if (ps && ps.id) {
        await savePolaroidShot(ps);
        migratedCount++;
      }
    }

    localStorage.setItem(flagKey, "1");
    if (migratedCount > 0) {
      showToast(`Migrate ${migratedCount} voci dal vecchio archivio!`, { tone: "ok", durationMs: 4000 });
    }
  } finally {
    legacyDb.close();
  }
}

/* --- 35mm API --- */
export async function saveRollMeta(meta: FilmRollMeta): Promise<boolean> {
  memRolls.set(meta.id, { ...meta, frameIds: [...meta.frameIds] });
  return putRecord("rolls", meta);
}

export async function saveRollFrame(frame: FilmFrameRecord): Promise<boolean> {
  memRollFrames.set(frame.id, frame);
  return putRecord("rollFrames", frame);
}

export async function deleteRollFrame(frameId: string): Promise<boolean> {
  memRollFrames.delete(frameId);
  return deleteRecord("rollFrames", frameId);
}

export async function deleteRollFull(rollId: string): Promise<void> {
  const frames = await getRollFrames(rollId);
  for (const f of frames) {
    memRollFrames.delete(f.id);
    await deleteRecord("rollFrames", f.id);
  }
  memRolls.delete(rollId);
  await deleteRecord("rolls", rollId);
}

export async function getAllRollMetas(): Promise<FilmRollMeta[]> {
  if (!db) return Array.from(memRolls.values()).sort((a, b) => b.createdAt - a.createdAt);
  const rows = await getAllRecords<FilmRollMeta>("rolls");
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRollFrames(rollId: string): Promise<FilmFrameRecord[]> {
  if (!db) {
    return Array.from(memRollFrames.values())
      .filter((f) => f.rollId === rollId)
      .sort((a, b) => a.number - b.number);
  }
  const rows = await getByRollIndex<FilmFrameRecord>("rollFrames", rollId);
  return rows.sort((a, b) => a.number - b.number);
}

export async function hydrateRoll(meta: FilmRollMeta): Promise<FilmRollHydrated> {
  const frames = await getRollFrames(meta.id);
  return { ...meta, frames };
}

export async function getAllRollsHydrated(): Promise<FilmRollHydrated[]> {
  const metas = await getAllRollMetas();
  const out: FilmRollHydrated[] = [];
  for (const m of metas) out.push(await hydrateRoll(m));
  return out;
}

/* --- Usa & Getta API --- */
export async function saveVintageRollMeta(meta: VintageRollMeta): Promise<boolean> {
  memVintageRolls.set(meta.id, { ...meta, frameIds: [...meta.frameIds] });
  return putRecord("vintageRolls", meta);
}

export async function saveVintageFrame(frame: VintageFrameRecord): Promise<boolean> {
  memVintageFrames.set(frame.id, frame);
  return putRecord("vintageFrames", frame);
}

export async function deleteVintageFrame(frameId: string): Promise<boolean> {
  memVintageFrames.delete(frameId);
  return deleteRecord("vintageFrames", frameId);
}

export async function deleteVintageRollFull(rollId: string): Promise<void> {
  const frames = await getVintageFrames(rollId);
  for (const f of frames) {
    memVintageFrames.delete(f.id);
    await deleteRecord("vintageFrames", f.id);
  }
  memVintageRolls.delete(rollId);
  await deleteRecord("vintageRolls", rollId);
}

export async function getAllVintageRollMetas(): Promise<VintageRollMeta[]> {
  if (!db) return Array.from(memVintageRolls.values()).sort((a, b) => b.createdAt - a.createdAt);
  const rows = await getAllRecords<VintageRollMeta>("vintageRolls");
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getVintageFrames(rollId: string): Promise<VintageFrameRecord[]> {
  if (!db) {
    return Array.from(memVintageFrames.values())
      .filter((f) => f.rollId === rollId)
      .sort((a, b) => a.number - b.number);
  }
  const rows = await getByRollIndex<VintageFrameRecord>("vintageFrames", rollId);
  return rows.sort((a, b) => a.number - b.number);
}

export async function hydrateVintageRoll(meta: VintageRollMeta): Promise<VintageRollHydrated> {
  const frames = await getVintageFrames(meta.id);
  return { ...meta, frames };
}

export async function getAllVintageRollsHydrated(): Promise<VintageRollHydrated[]> {
  const metas = await getAllVintageRollMetas();
  const out: VintageRollHydrated[] = [];
  for (const m of metas) out.push(await hydrateVintageRoll(m));
  return out;
}

/* --- Polaroid API --- */
export async function savePolaroidShot(shot: PolaroidShot): Promise<boolean> {
  memPolaroids.set(shot.id, shot);
  return putRecord("polaroidShots", shot);
}

export async function getAllPolaroidShots(): Promise<PolaroidShot[]> {
  if (!db) return Array.from(memPolaroids.values()).sort((a, b) => b.createdAt - a.createdAt);
  const rows = await getAllRecords<PolaroidShot>("polaroidShots");
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deletePolaroidShot(id: string): Promise<boolean> {
  memPolaroids.delete(id);
  return deleteRecord("polaroidShots", id);
}

/* --- Calcolo spazio --- */
function blobSize(v: unknown): number {
  if (v instanceof Blob) return v.size;
  if (typeof v === "string") return v.length;
  return 0;
}

export interface StorageSummary {
  bytes: number;
  rollCount: number;
  vintageRollCount: number;
  polaroidCount: number;
  totalFrames: number;
  starredCount: number;
  savedCount: number;
}

export async function computeStorageSummary(): Promise<StorageSummary> {
  const rolls = await getAllRollsHydrated();
  const vRolls = await getAllVintageRollsHydrated();
  const pShots = await getAllPolaroidShots();
  let bytes = 0;
  let totalFrames = 0;
  let starredCount = 0;
  let savedCount = 0;

  for (const r of rolls) {
    for (const f of r.frames) {
      totalFrames++;
      if (f.starred) starredCount++;
      if (f.savedLocally) savedCount++;
      bytes += blobSize(f.rawBlob) + blobSize(f.negThumbBlob) + blobSize(f.thumbBlob);
    }
  }
  for (const vr of vRolls) {
    for (const f of vr.frames) {
      totalFrames++;
      if (f.starred) starredCount++;
      if (f.savedLocally) savedCount++;
      bytes += blobSize(f.rawBlob) + blobSize(f.thumbBlob);
    }
  }
  for (const ps of pShots) {
    totalFrames++;
    if (ps.starred) starredCount++;
    if (ps.savedLocally) savedCount++;
    bytes += blobSize(ps.innerBlob) + blobSize(ps.sheetBlob) + blobSize(ps.thumbBlob);
  }

  return {
    bytes,
    rollCount: rolls.length,
    vintageRollCount: vRolls.length,
    polaroidCount: pShots.length,
    totalFrames,
    starredCount,
    savedCount
  };
}

/* --- Backup / Ripristino validato (v4.0 e v5.0 compatibili) --- */
export async function buildBackupJsonBlob(
  onProgress?: (label: string, pct: number) => void
): Promise<Blob> {
  const rolls = await getAllRollsHydrated();
  const vRolls = await getAllVintageRollsHydrated();
  const pShots = await getAllPolaroidShots();

  const totalSteps = Math.max(1, rolls.length + vRolls.length + pShots.length);
  let done = 0;
  const tick = (label: string) => {
    done++;
    if (onProgress) onProgress(label, Math.round((done / totalSteps) * 95));
  };

  const serRolls: Array<Record<string, unknown>> = [];
  for (const r of rolls) {
    const framesOut: Array<Record<string, unknown>> = [];
    for (const f of r.frames) {
      const copy: Record<string, unknown> = { ...f };
      // Omit redundant thumbnails to cut backup size drastically
      delete copy.negThumbBlob;
      delete copy.thumbBlob;
      if (f.rawBlob instanceof Blob) {
        copy.rawDataUrl = await blobToDataUrl(f.rawBlob);
        delete copy.rawBlob;
      }
      framesOut.push(copy);
    }
    serRolls.push({ ...r, frames: framesOut });
    tick(`Backup rullino ${r.film.name}...`);
  }

  const serVRolls: Array<Record<string, unknown>> = [];
  for (const vr of vRolls) {
    const framesOut: Array<Record<string, unknown>> = [];
    for (const f of vr.frames) {
      const copy: Record<string, unknown> = { ...f };
      delete copy.thumbBlob;
      if (f.rawBlob instanceof Blob) {
        copy.rawDataUrl = await blobToDataUrl(f.rawBlob);
        delete copy.rawBlob;
      }
      framesOut.push(copy);
    }
    serVRolls.push({ ...vr, frames: framesOut });
    tick(`Backup Usa & Getta ${vr.decadeId}...`);
  }

  const serPols: Array<Record<string, unknown>> = [];
  for (const ps of pShots) {
    const copy: Record<string, unknown> = { ...ps };
    delete copy.thumbBlob;
    if (ps.innerBlob instanceof Blob) {
      copy.innerDataUrl = await blobToDataUrl(ps.innerBlob);
      delete copy.innerBlob;
    }
    if (ps.sheetBlob instanceof Blob) {
      copy.sheetDataUrl = await blobToDataUrl(ps.sheetBlob);
      delete copy.sheetBlob;
    }
    serPols.push(copy);
    tick("Backup Polaroid...");
  }

  const payload: BackupPayload = {
    app: "AnalogPhotoLab",
    version: "5.0",
    exportedAt: new Date().toISOString(),
    films: getFilms(),
    rolls: serRolls,
    vintageRolls: serVRolls,
    polaroidShots: serPols
  };

  return new Blob([JSON.stringify(payload)], { type: "application/json" });
}

export async function importBackupFromFile(file: File): Promise<number> {
  if (file.size > 250 * 1024 * 1024) {
    throw new Error("File di backup troppo grande (> 250 MB).");
  }
  const text = await file.text();
  const parsed = JSON.parse(text) as Record<string, unknown>;
  if (!parsed || (!Array.isArray(parsed.rolls) && !Array.isArray(parsed.vintageRolls) && !Array.isArray(parsed.polaroidShots))) {
    throw new Error("Formato backup non riconosciuto.");
  }

  let count = 0;

  if (Array.isArray(parsed.rolls)) {
    for (const rawRoll of parsed.rolls) {
      if (!rawRoll || typeof rawRoll !== "object") continue;
      const r = rawRoll as Record<string, unknown>;
      const rollId = typeof r.id === "string" && r.id ? r.id : `roll-${Date.now()}-${count}`;
      const cleanFilm = sanitizeFilmStock(r.film) ?? getFilms()[0];
      const framesIn = Array.isArray(r.frames) ? r.frames : [];
      const frameIds: string[] = [];

      for (let i = 0; i < framesIn.length; i++) {
        const f = framesIn[i] as Record<string, unknown>;
        if (!f || typeof f !== "object") continue;
        const fid = typeof f.id === "string" && f.id ? f.id : `${rollId}-f${i + 1}`;
        const rawBlob = typeof f.rawDataUrl === "string" ? safeDataUrlToBlob(f.rawDataUrl) : null;
        if (!rawBlob) continue;
        frameIds.push(fid);
        await saveRollFrame({
          ...(f as unknown as FilmFrameRecord),
          id: fid,
          rollId,
          number: typeof f.number === "number" ? f.number : i + 1,
          rawBlob,
          negThumbBlob: null,
          thumbBlob: null,
          hardwareFlashFired: !!f.hardwareFlashFired
        });
      }

      await saveRollMeta({
        id: rollId,
        createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
        film: cleanFilm,
        capacity: typeof r.capacity === "number" ? r.capacity : Math.max(12, frameIds.length),
        status: r.status === "developed" ? "developed" : (r.status === "rewound" ? "rewound" : "shooting"),
        pushStops: typeof r.pushStops === "number" ? r.pushStops : 0,
        devDefects: (r.devDefects as FilmRollMeta["devDefects"]) ?? { lightLeaks: false, chemStains: false, agedPaper: false },
        frameIds
      });
      count++;
    }
  }

  if (Array.isArray(parsed.vintageRolls)) {
    for (const rawRoll of parsed.vintageRolls) {
      if (!rawRoll || typeof rawRoll !== "object") continue;
      const r = rawRoll as Record<string, unknown>;
      const rollId = typeof r.id === "string" && r.id ? r.id : `vroll-${Date.now()}-${count}`;
      const framesIn = Array.isArray(r.frames) ? r.frames : [];
      const frameIds: string[] = [];

      for (let i = 0; i < framesIn.length; i++) {
        const f = framesIn[i] as Record<string, unknown>;
        if (!f || typeof f !== "object") continue;
        const fid = typeof f.id === "string" && f.id ? f.id : `${rollId}-vf${i + 1}`;
        const rawBlob = typeof f.rawDataUrl === "string" ? safeDataUrlToBlob(f.rawDataUrl) : null;
        if (!rawBlob) continue;
        frameIds.push(fid);
        await saveVintageFrame({
          ...(f as unknown as VintageFrameRecord),
          id: fid,
          rollId,
          number: typeof f.number === "number" ? f.number : i + 1,
          rawBlob,
          thumbBlob: null
        });
      }

      await saveVintageRollMeta({
        id: rollId,
        createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
        decadeId: (r.decadeId as VintageRollMeta["decadeId"]) || "1990s",
        capacity: typeof r.capacity === "number" ? r.capacity : Math.max(12, frameIds.length),
        status: r.status === "developed" ? "developed" : "shooting",
        frameIds
      });
      count++;
    }
  }

  if (Array.isArray(parsed.polaroidShots)) {
    for (const rawShot of parsed.polaroidShots) {
      if (!rawShot || typeof rawShot !== "object") continue;
      const ps = rawShot as Record<string, unknown>;
      if (typeof ps.id !== "string" || !ps.id) continue;
      const innerBlob = typeof ps.innerDataUrl === "string" ? safeDataUrlToBlob(ps.innerDataUrl) : null;
      const sheetBlob = typeof ps.sheetDataUrl === "string" ? safeDataUrlToBlob(ps.sheetDataUrl) : null;
      if (!innerBlob && !sheetBlob) continue;
      await savePolaroidShot({
        ...(ps as unknown as PolaroidShot),
        innerBlob,
        sheetBlob,
        thumbBlob: null
      });
      count++;
    }
  }

  if (Array.isArray(parsed.films)) {
    const current = getFilms();
    const existingIds = new Set(current.map((f) => f.id));
    let added = false;
    for (const rawFilm of parsed.films) {
      const clean = sanitizeFilmStock(rawFilm);
      if (clean && clean.id !== "polaroid-600" && !existingIds.has(clean.id)) {
        current.push(clean);
        existingIds.add(clean.id);
        added = true;
      }
    }
    if (added) {
      setFilms(current);
      saveFilms();
    }
  }

  return count;
}
