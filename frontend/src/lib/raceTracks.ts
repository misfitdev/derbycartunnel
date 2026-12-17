import type { Entry } from "./garage";

export const trackPaint = {
  Red: "#ff767b",
  Yellow: "#f6d46e",
  Blue: "#66baff",
  Green: "#8ce288",
};

export type TrackName = keyof typeof trackPaint;
export type TrackRacer = Entry & { track: TrackName };

export const trackNames = Object.keys(trackPaint) as TrackName[];
