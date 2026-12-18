import {
  laneFromRecord,
  type LaneInput,
  type Lane,
  type LaneRecord,
} from "./race";

export function recordRace(
  inputs: LaneInput[],
  signal: AbortSignal,
): Promise<Lane[]> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./race.worker.ts", import.meta.url), {
      type: "module",
    });
    function stop() {
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      stop();
      reject(signal.reason);
    }
    worker.onmessage = ({
      data,
    }: MessageEvent<{ records?: LaneRecord[]; error?: string }>) => {
      stop();
      if (data.records) resolve(data.records.map(laneFromRecord));
      else reject(Error(data.error ?? "Race unavailable."));
    };
    worker.onerror = () => {
      stop();
      reject(Error("The race engine could not start."));
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.postMessage(inputs);
  });
}
