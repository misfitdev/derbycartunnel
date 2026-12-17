import { runLane, type Drag, type LaneRecord } from "./race";

self.onmessage = ({ data }: MessageEvent<Drag[]>) => {
  try {
    const records: LaneRecord[] = data.map((drag) => {
      const { time, peak, history } = runLane(drag);
      return { time, peak, history };
    });
    self.postMessage({ records });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Race unavailable.",
    });
  }
};
