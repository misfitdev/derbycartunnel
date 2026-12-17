import { writeFile, mkdir, readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { browserSolve } from "../frontend/src/lib/browserSolver";
import { replayKey } from "../frontend/src/lib/replayCache";
import { entrants } from "../frontend/src/lib/garage";
import { objects } from "../frontend/src/lib/objects";

const wasm = await readFile("frontend/public/engine/tunnel.wasm");
globalThis.fetch = async (input) => {
  if (String(input).endsWith("engine/tunnel.wasm")) return new Response(wasm);
  throw Error("Unexpected request");
};
const target = "frontend/public/engine/replays";
await mkdir(target, { recursive: true });
const keys = new Set<string>();
for (const { name, model } of [...entrants(), ...objects]) {
  const stl = await model.file.arrayBuffer();
  const settings = {
    units: "mm",
    rotation: { x: 0, y: 0, z: 0 },
    speed: "1",
    density: "1.225",
    flow: true,
    replay: false,
  } as const;
  const key = await replayKey(stl, settings);
  if (keys.has(key)) continue;
  keys.add(key);
  const result = await browserSolve({ ...settings, stl }, () => {});
  const geometry = {
    ...result,
    streamlines: null,
    pressure: undefined,
    flow_slice: null,
    slice_data: null,
    flow_warning: null,
  };
  for (const [k, replay] of [
    [key, result],
    [await replayKey(stl, { ...settings, flow: false }), geometry],
  ] as const) {
    await writeFile(
      `${target}/${k}.json.gz`,
      gzipSync(JSON.stringify(replay), { level: 9 }),
    );
  }
  console.log(name, key, result.streamlines?.length ?? result.flow_warning);
}
