import { browserSolve, type Input } from "./browserSolver";

self.onmessage = async (event: MessageEvent<Input>) => {
  try {
    const result = await browserSolve(event.data, (progress) =>
      self.postMessage({ progress }),
    );
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "The browser solver failed.",
    });
  }
};
