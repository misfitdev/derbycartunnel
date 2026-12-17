// Fixed across runs. Expand the small speed differences near the inlet.
// Components use display RGB in both the canvas and the custom WebGL shader.
const stops = [
  [0, 53, 47, 154],
  [0.5, 56, 107, 237],
  [0.85, 31, 190, 255],
  [0.96, 41, 229, 210],
  [1, 121, 234, 157],
  [1.04, 255, 224, 79],
  [1.085, 255, 139, 47],
  [1.13, 255, 64, 78],
];
export const fastLimit = stops[stops.length - 1][0];
export function airRGB(ratio: number) {
  const i = stops.findIndex(([v]) => v >= ratio);
  if (i === -1) return stops[stops.length - 1].slice(1);
  if (i === 0) return stops[0].slice(1);
  const a = stops[i - 1],
    b = stops[i],
    f = (ratio - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * f);
}

export function ramp(from: number, to: number) {
  return (
    "linear-gradient(90deg, " +
    stops
      .filter(([v]) => v >= from && v <= to)
      .map(
        ([v, r, g, b]) =>
          "rgb(" +
          [r, g, b].join(",") +
          ") " +
          (100 * (v - from)) / (to - from) +
          "%",
      )
      .join(",") +
    ")"
  );
}
