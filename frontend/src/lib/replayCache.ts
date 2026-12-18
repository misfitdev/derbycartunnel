import type { Result, Setup } from "./types";

export const solverVersion = "cpp-d3q19-webgpu-1";
const dbName = "will-it-race";
const limit = 64;
let database: Promise<IDBDatabase> | undefined;
function db() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("experiments")) {
        const store = request.result.createObjectStore("experiments");
        store.createIndex("used", "used");
      }
      request.result.createObjectStore("saved");
    };
  });
  return database;
}

export async function replayKey(
  stl: ArrayBuffer,
  settings: Omit<Setup, "model">,
) {
  const digest = await crypto.subtle.digest("SHA-256", stl);
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return [
    solverVersion,
    hex,
    settings.units,
    settings.rotation.x,
    settings.rotation.y,
    settings.rotation.z,
    settings.flow ? (settings.replay ? "dynamic" : "snapshot") : "geometry",
  ].join("_");
}

export async function localReplay(key: string) {
  const storage = await db();
  return new Promise<Result | undefined>((resolve, reject) => {
    const store = storage
      .transaction("experiments", "readwrite")
      .objectStore("experiments");
    const request = store.get(key);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (request.result)
        store.put({ result: request.result.result, used: Date.now() }, key);
      resolve(request.result?.result);
    };
  }).catch(() => undefined);
}

export async function storeReplay(key: string, result: Result) {
  const storage = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = storage.transaction("experiments", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("experiments");
    store.put({ result, used: Date.now() }, key);
    const count = store.count();
    count.onsuccess = () => {
      let excess = count.result - limit;
      if (excess <= 0) return;
      const oldest = store.index("used").openCursor();
      oldest.onsuccess = () => {
        if (oldest.result && excess-- > 0) {
          oldest.result.delete();
          oldest.result.continue();
        }
      };
    };
  });
}

export async function builtInReplay(
  key: string,
  signal: AbortSignal,
): Promise<Result | undefined> {
  const response = await fetch(
    import.meta.env.BASE_URL + "engine/replays/" + key + ".json.gz",
    { signal },
  );
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.includes("text/html")
  )
    return;
  // Vite serves .json.gz with HTTP gzip encoding, which fetch decodes.
  // Static hosts can instead return the original gzip file.
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new Response(bytes).json();
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json();
}

export function withConditions(
  result: Result,
  speed: number,
  density: number,
): Result {
  if (!result.dragTerms) return result;
  const reynolds =
    (density * speed * result.mesh_dimensions_m.length) / 1.81e-5;
  const cd =
    result.dragTerms.shape + result.dragTerms.friction / Math.sqrt(reynolds);
  return {
    ...result,
    reynolds_number: reynolds,
    drag_coefficient: cd,
    drag_force_newtons:
      0.5 * density * speed ** 2 * cd * result.frontal_area_m2,
  };
}

type SavedSetup = Omit<Setup, "model"> & { file: File };
export type SavedExperiment = {
  id: string;
  label: string;
  setup: SavedSetup;
  result: Result;
};

export async function savedExperiments() {
  const storage = await db();
  return new Promise<SavedExperiment[]>((resolve, reject) => {
    const request = storage.transaction("saved").objectStore("saved").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveExperiment(
  { model, ...settings }: Setup,
  label: string,
  result: Result,
) {
  const id =
    (await replayKey(await model.file.arrayBuffer(), settings)) +
    "_" +
    settings.speed +
    "_" +
    settings.density;
  await storeExperiment({
    id,
    label,
    setup: { ...settings, file: model.file },
    result,
  });
  return id;
}

export async function storeExperiment(
  record: SavedExperiment,
  restoring = false,
) {
  const storage = await db();
  const { id } = record;
  return new Promise<void>((resolve, reject) => {
    const transaction = storage.transaction("saved", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? Error("Saved experiments are unavailable."));
    const store = transaction.objectStore("saved");
    const count = store.count(),
      existing = store.getKey(id);
    existing.onsuccess = () => {
      if (count.result >= 12 && !existing.result) {
        reject(Error("Remove a saved experiment before saving another."));
        transaction.abort();
      } else {
        if (!restoring || !existing.result) store.put(record, id);
      }
    };
  });
}

export async function deleteExperiment(id: string) {
  const storage = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = storage.transaction("saved", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore("saved").delete(id);
  });
}
