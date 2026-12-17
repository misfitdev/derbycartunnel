import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";

const [cpp, rust] = process.argv.slice(2);
const triangles = new Float64Array(300 * 9);
let rng = 16807;
for (let i = 0; i < triangles.length; i++) {
  rng = Math.imul(rng, 48271) >>> 0;
  triangles[i] = (i % 9 < 3 ? 250 : 230) + (60 * rng) / 2 ** 32;
}
const count = 84 * 38 * 38;
const particles = new Float32Array(count * 19).fill(1 / 19);
const med = (values) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const summarize = (values) => +med(values).toFixed(3);
async function run(path) {
  const wasm = readFileSync(path);
  const { instance } = await WebAssembly.instantiate(wasm, {
    env: { emscripten_notify_memory_growth() {} },
  });
  const api = instance.exports;
  api._initialize?.();
  const alloc = api.malloc ?? api.reserve;
  const mesh = alloc(triangles.byteLength),
    ids = alloc(2 * 512 ** 2 * 4);
  const pop = alloc(particles.byteLength);
  new Float64Array(api.memory.buffer, mesh, triangles.length).set(triangles);
  new Float32Array(api.memory.buffer, pop, particles.length).set(particles);
  const timings = (operation) =>
    Array.from({ length: 28 }, (_, i) => {
      const start = performance.now();
      operation(i);
      return performance.now() - start;
    }).slice(8);
  const projection = timings((i) => {
    if (api.raster(mesh, triangles.length / 9, i % 3, ids))
      throw Error("Projection failed");
  });
  const collision = timings(() => api.collision(pop, count));
  return {
    projectionMs: summarize(projection),
    collisionMs: summarize(collision),
    peakWasmMemory: api.memory.buffer.byteLength,
    wasmBytes: statSync(path).size,
    gzipBytes: gzipSync(wasm).length,
    faces: new Int32Array(api.memory.buffer, ids, 2 * 512 ** 2),
    populations: new Float32Array(api.memory.buffer, pop, particles.length),
  };
}
const { faces: cppFaces, populations: cppPop, ...cppResults } = await run(cpp);
const {
  faces: rustFaces,
  populations: rustPop,
  ...rustResults
} = await run(rust);
let differingPixels = 0,
  maxPopulationError = 0;
for (let i = 0; i < cppFaces.length; i++)
  differingPixels += Number(cppFaces[i] !== rustFaces[i]);
for (let i = 0; i < cppPop.length; i++)
  maxPopulationError = Math.max(
    maxPopulationError,
    Math.abs(cppPop[i] - rustPop[i]),
  );
console.log(
  JSON.stringify(
    {
      node: process.version,
      cpp: cppResults,
      rust: rustResults,
      differingPixels,
      maxPopulationError,
    },
    null,
    2,
  ),
);
