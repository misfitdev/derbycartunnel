import { origin } from "./airfield";
import type { PressureField } from "./types";

export const pressureLimit = 25;
export const racePressureLimit = 15;
export const dynamicPressure = (density: number, speed: number) =>
  0.5 * density * speed ** 2;

export function decodePressure(field: PressureField) {
  // Convert model coordinates (mm) to the packed volume's local cell grid.
  return {
    bytes: Uint8Array.from(atob(field.data), (c) => c.charCodeAt(0)),
    cellsPerMM: field.scale / 1000,
    offset: field.center.map(
      (center, i) =>
        (field.origin ?? origin)[i] - field.low[i] - center * field.scale,
    ),
  };
}

export function pressureColor(value: number, limit = pressureLimit) {
  const amount = Math.min(1, Math.abs(value) / limit);
  const neutral = [239, 230, 219];
  const end = value < 0 ? [153, 94, 210] : [230, 102, 43];
  return (
    "rgb(" +
    neutral.map((n, i) => Math.round(n + amount * (end[i] - n))).join(",") +
    ")"
  );
}
