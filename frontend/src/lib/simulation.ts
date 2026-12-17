import {
  builtInReplay,
  localReplay,
  replayKey,
  storeReplay,
  withConditions,
} from "./replayCache";
import type { Result, Setup } from "./types";

type Capabilities = { dynamic: boolean; engine: string; resolution: string };
type Progress = (fraction: number) => void;
type Provider = {
  capabilities(): Promise<Capabilities>;
  simulate(s: Setup, signal: AbortSignal, progress?: Progress): Promise<Result>;
};

export const simulation: Provider = {
  async capabilities() {
    const { dynamicAdapter } = await import("./dynamic");
    return {
      dynamic: !!(await dynamicAdapter().catch(() => null)),
      engine: "C++ / WebAssembly · WebGPU dynamic airflow",
      resolution: "84 × 38 × 38",
    };
  },
  async simulate({ model, ...settings }, signal, progress) {
    const stl = await model.file.arrayBuffer();
    signal.throwIfAborted();
    const speed = +settings.speed,
      density = +settings.density;
    if (!(speed >= 0.1 && speed <= 100))
      throw Error("Wind speed must be 0.1–100 m/s.");
    if (!(density >= 0.1 && density <= 3))
      throw Error("Air density must be 0.1–3 kg/m³.");
    const key = await replayKey(stl, settings);
    const cached =
      (await localReplay(key).catch(() => undefined)) ??
      (model.demo
        ? await builtInReplay(key, signal).catch(() => undefined)
        : undefined);
    signal.throwIfAborted();
    if (cached) return withConditions(cached, speed, density);
    const result = await new Promise<Result>((resolve, reject) => {
      const worker = new Worker(
        new URL("./simulation.worker.ts", import.meta.url),
        { type: "module" },
      );
      function finish(error?: unknown, result?: Result) {
        worker.terminate();
        signal.removeEventListener("abort", abort);
        if (result) resolve(result);
        else reject(error);
      }
      const abort = () => finish(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.result) finish(undefined, data.result);
        else if (data.error) finish(Error(data.error));
        else if (typeof data.progress === "number") progress?.(data.progress);
      };
      worker.onerror = () =>
        finish(Error("Could not start the browser solver."));
      worker.postMessage({ ...settings, speed: "1", density: "1.225", stl }, [
        stl,
      ]);
    });
    if (!result.flow_warning) void storeReplay(key, result).catch(() => {});
    return withConditions(result, speed, density);
  },
};

export const submitSimulation = simulation.simulate;
