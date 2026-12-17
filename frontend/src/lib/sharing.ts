import { base64 } from "./airfield";
import { parse } from "./model";
import {
  fittings,
  prepareRacer,
  wheelHardware,
  type Entry,
  type Hardware,
} from "./garage";
import { resistance, type Drag } from "./race";
import type { Result, Setup } from "./types";

export const sharingEnabled = import.meta.env.VITE_PRIVATE_SHARING === "true";
const maxUpload = 5_000_000;
const maxDecoded = 50_000_000;
type SharedExperiment = {
  name: string;
  setup: Omit<Setup, "model">;
  result: Result;
  modelBytes?: number;
  racer?: {
    name: string;
    mounted: boolean;
    sameGeometry: boolean;
    wheels?: Hardware;
    drag: Drag;
    builtIn?: boolean;
  };
};

export async function shareExperiment(
  setup: Setup,
  result: Result,
  prepared?: Entry,
) {
  const { model, ...settings } = setup;
  let racer = prepared;
  if (!racer) {
    try {
      racer = prepareRacer(setup);
    } catch {
      // A test shape can have a valid wind-tunnel replay with nowhere to fit wheels.
    }
  }
  const drag =
    racer &&
    (racer.drag ??
      (await resistance(racer.model, AbortSignal.timeout(30_000))));
  const sameGeometry = racer?.model === model;
  const metadata = JSON.stringify({
    version: 2,
    name: model.file.name,
    setup: settings,
    result,
    modelBytes: model.file.size,
    racer: racer && {
      name: racer.name,
      mounted: racer.mounted,
      sameGeometry,
      wheels: wheelHardware(racer.model),
      drag,
      builtIn: racer.builtIn,
    },
  });
  const parts: BlobPart[] = [metadata, "\n", model.file];
  if (racer && !sameGeometry) parts.push(racer.model.file);
  const bundle = new Blob(parts);
  if (bundle.size > maxDecoded) {
    throw Error("This experiment has too much data to share. Try a snapshot.");
  }
  const compressed = bundle.stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = await new Response(compressed).arrayBuffer();
  if (bytes.byteLength + 28 > maxUpload)
    throw Error(
      "This experiment is too large to share. Try a simpler model or a snapshot.",
    );
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    bytes,
  );
  const response = await fetch("/api/share", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Blob([iv, cipher]),
  });
  const data = await response.json().catch(() => undefined);
  if (!response.ok || !/^[a-f0-9]{64}$/.test(data?.id))
    throw Error(data?.message ?? "Private sharing is temporarily unavailable.");
  const raw = base64(new Uint8Array(await crypto.subtle.exportKey("raw", key)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const url = new URL(location.pathname, location.origin);
  url.hash = `share=${data.id}.${raw}`;
  return { url: url.href, expires: new Date(data.expires) };
}

async function readBounded(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks).arrayBuffer();
      size += value.byteLength;
      if (size > maxDecoded) {
        await reader.cancel();
        throw Error("This replay exceeds the size limit.");
      }
      chunks.push(Uint8Array.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function openExperiment(hash: string, signal: AbortSignal) {
  const match = /^#share=([a-f0-9]{64})\.([\w-]{43})$/.exec(hash);
  if (!match) throw Error("The private replay link is incomplete.");
  const [, id, secret] = match;
  const raw = Uint8Array.from(
    atob(secret.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  const response = await fetch("/api/share/" + id, { signal });
  if (!response.ok) throw Error("This replay expired or is unavailable.");
  const body = await response.arrayBuffer();
  if (body.byteLength > maxUpload || body.byteLength < 29)
    throw Error("This replay has the wrong size.");
  const key = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: body.slice(0, 12) },
    key,
    body.slice(12),
  );
  const decoded = await readBounded(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  );
  const split = new Uint8Array(decoded).indexOf(10);
  if (split < 0) throw Error("The replay is incomplete.");
  const experiment = JSON.parse(
    new TextDecoder().decode(decoded.slice(0, split)),
  ) as SharedExperiment & { version: number };
  if (
    ![1, 2].includes(experiment.version) ||
    typeof experiment.name !== "string" ||
    !["mm", "cm", "in", "m"].includes(experiment.setup?.units) ||
    !["x", "y", "z"].every((axis) =>
      Number.isFinite(experiment.setup?.rotation?.[axis as "x" | "y" | "z"]),
    ) ||
    !Number.isFinite(experiment.result?.drag_force_newtons)
  )
    throw Error("This replay format is invalid.");
  const geometryStart = split + 1;
  const modelBytes =
    experiment.version === 1
      ? decoded.byteLength - geometryStart
      : experiment.modelBytes!;
  const geometryEnd = geometryStart + modelBytes;
  if (
    !Number.isSafeInteger(modelBytes) ||
    modelBytes < 84 ||
    geometryEnd > decoded.byteLength
  )
    throw Error("The shared model is incomplete.");
  const model = parse(
    decoded.slice(geometryStart, geometryEnd),
    experiment.name,
    false,
    "centered-replay",
  );
  let racer: Entry | undefined;
  if (experiment.version === 2 && experiment.racer) {
    const data = experiment.racer;
    if (
      typeof data.name !== "string" ||
      typeof data.mounted !== "boolean" ||
      typeof data.sameGeometry !== "boolean" ||
      !Number.isFinite(data.drag?.quadratic) ||
      data.drag.quadratic < 0 ||
      !Number.isFinite(data.drag?.skin) ||
      data.drag.skin < 0 ||
      (data.sameGeometry
        ? geometryEnd !== decoded.byteLength
        : decoded.byteLength - geometryEnd < 84)
    )
      throw Error("The shared race configuration is incomplete.");
    const raceModel = data.sameGeometry
      ? model
      : parse(
          decoded.slice(geometryEnd),
          data.name + " racer.stl",
          false,
          "centered-replay",
        );
    const wheels = data.wheels;
    if (
      wheels &&
      Number.isFinite(wheels.radius) &&
      wheels.radius > 0 &&
      Number.isFinite(wheels.outside) &&
      wheels.outside > 0 &&
      Array.isArray(wheels.axles) &&
      wheels.axles.length === 2 &&
      wheels.axles.every(Number.isFinite)
    )
      fittings.set(raceModel, wheels);
    racer = {
      name: data.name,
      model: raceModel,
      mounted: data.mounted,
      drag: data.drag,
      builtIn: data.builtIn === true,
    };
  }
  return {
    setup: { ...experiment.setup, model },
    result: experiment.result,
    racer,
  };
}
