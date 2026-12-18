import { defaults, validTuning, type Tuning } from "./race";
import { fittings, wheelHardware, type Entry, type Hardware } from "./garage";
import { parse } from "./model";
import { Float32BufferAttribute } from "three";
import { trackNames, type TrackName, type TrackRacer } from "./raceTracks";

type SavedCar = {
  track: TrackName;
  tuning?: Tuning;
  builtin?: string;
  file?: File;
  name: string;
  mounted: boolean;
  drag?: Entry["drag"];
  hardware?: Hardware;
  demo?: boolean;
  colors?: Float32Array;
};

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("will-it-race-lineup", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("lineup");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let pendingSave = Promise.resolve();

export function saveLineup(
  cars: TrackRacer[],
  builtins: Entry[],
  settings: Partial<Record<TrackName, Tuning>>,
) {
  const saved: SavedCar[] = cars.map((car) => {
    const builtin = builtins.find((entry) => entry.model === car.model);
    return {
      track: car.track,
      tuning: settings[car.track],
      builtin: builtin?.name,
      file: builtin ? undefined : car.model.file,
      name: car.name,
      mounted: car.mounted,
      drag: car.drag,
      hardware: wheelHardware(car.model),
      demo: car.model.demo,
      colors: builtin
        ? undefined
        : (car.model.geometry.getAttribute("color")?.array as
            Float32Array | undefined),
    };
  });
  const operation = pendingSave
    .catch(() => {})
    .then(async () => {
      const db = await database();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("lineup", "readwrite");
          tx.objectStore("lineup").put(saved, "current");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    });
  pendingSave = operation;
  return operation;
}

export async function loadLineup(
  builtins: Entry[],
): Promise<(TrackRacer & { tuning: Tuning })[] | undefined> {
  const db = await database();
  let saved: SavedCar[] | undefined;
  try {
    saved = await new Promise((resolve, reject) => {
      const request = db
        .transaction("lineup")
        .objectStore("lineup")
        .get("current");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
  if (!saved?.length) return;
  if (
    saved.length > trackNames.length ||
    saved.some((car) => !trackNames.includes(car.track)) ||
    new Set(saved.map((car) => car.track)).size !== saved.length
  )
    throw Error("The saved lineup is invalid.");
  return Promise.all(
    saved.map(async (car) => {
      const builtin = builtins.find((entry) => entry.name === car.builtin);
      const tuning = validTuning(car.tuning) ? car.tuning : defaults;
      if (builtin) return { ...builtin, track: car.track, tuning };
      if (!car.file) throw Error("The saved car file is unavailable.");
      const model = parse(
        await car.file.arrayBuffer(),
        car.file.name,
        car.demo,
        "centered-replay",
      );
      if (car.colors)
        model.geometry.setAttribute(
          "color",
          new Float32BufferAttribute(car.colors, 3),
        );
      if (car.hardware) fittings.set(model, car.hardware);
      return {
        track: car.track,
        tuning,
        name: car.name,
        mounted: car.mounted,
        drag: car.drag,
        model,
      };
    }),
  );
}
