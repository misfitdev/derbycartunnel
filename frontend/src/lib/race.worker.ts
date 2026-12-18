import { runLane, type LaneInput, type LaneRecord } from "./race";

self.onmessage = ({ data }: MessageEvent<LaneInput[]>) => {
  try {
    const records: LaneRecord[] = data.map(
      ({ drag, tuning, wheelbase, noseToRear }) => {
        const { noseToCG, time, peak, history, failed } = runLane(
          drag,
          tuning,
          wheelbase,
          noseToRear,
        );
        return { noseToCG, time, peak, history, failed };
      },
    );
    self.postMessage({ records });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Race unavailable.",
    });
  }
};
