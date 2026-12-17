import { origin } from "./airfield";
import type { PressureField } from "./types";

export const pressureLimit = 25;
export const dynamicPressure = (density: number, speed: number) =>
  0.5 * density * speed ** 2;

export function decodePressure(field: PressureField) {
  const packed = atob(field.data);
  const [width, height, depth] = field.size;
  return (x: number, y: number, z: number) => {
    const p = [x, y, z].map(
      (n, i) =>
        (n - field.center[i]) * field.scale +
        (field.origin ?? origin)[i] -
        field.low[i],
    );
    let sum = 0,
      weight = 0;
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const px = Math.floor(p[0]) + i,
            py = Math.floor(p[1]) + j,
            pz = Math.floor(p[2]) + k;
          if (
            px < 0 ||
            px >= width ||
            py < 0 ||
            py >= height ||
            pz < 0 ||
            pz >= depth
          )
            continue;
          const byte = packed.charCodeAt((pz * height + py) * width + px);
          if (!byte) continue;
          const distance = Math.hypot(
            px + 0.5 - p[0],
            py + 0.5 - p[1],
            pz + 0.5 - p[2],
          );
          if (distance > 1.65) continue;
          const w = 1 / Math.max(distance ** 2, 0.08);
          sum += (w * (byte - 128) * 4) / 127;
          weight += w;
        }
    return weight ? { cp: sum / weight, valid: 1 } : { cp: 0, valid: 0 };
  };
}

export function pressureColor(value: number) {
  const amount = Math.min(1, Math.abs(value) / pressureLimit);
  const neutral = [239, 230, 219];
  const end = value < 0 ? [153, 94, 210] : [230, 102, 43];
  return (
    "rgb(" +
    neutral.map((n, i) => Math.round(n + amount * (end[i] - n))).join(",") +
    ")"
  );
}
