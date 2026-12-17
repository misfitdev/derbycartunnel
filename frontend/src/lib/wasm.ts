export type TunnelCore = {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  malloc: (bytes: number) => number;
  free: (address: number) => void;
  raster: (mesh: number, faces: number, axis: number, result: number) => number;
  solve: (
    mesh: number,
    faces: number,
    field: number,
    pressure: number,
  ) => number;
  voxelize: (mesh: number, faces: number, output: number) => number;
  collision: (populations: number, count: number) => void;
};

export async function initializeCore(bytes: ArrayBuffer) {
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: { emscripten_notify_memory_growth() {} },
    wasi_snapshot_preview1: {
      proc_exit(code: number) {
        throw Error("Solver stopped (" + code + ").");
      },
    },
  });
  const core = instance.exports as unknown as TunnelCore;
  core._initialize();
  return core;
}
