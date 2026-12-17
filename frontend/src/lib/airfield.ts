import type { PressureField, Streamlines } from "./types";

export const nx = 84,
  ny = 38,
  nz = 38,
  cells = nx * ny * nz;
export const origin = [29, 19, 19];
const step = 0.6;
const index = (x: number, y: number, z: number) => (z * ny + y) * nx + x;

export function velocity(field: Float32Array, point: number[]) {
  const base = point.map((p) => Math.floor(p - 0.5));
  const frac = point.map((p, i) => p - 0.5 - base[i]);
  let u = 0,
    v = 0,
    w = 0,
    fluid = 0;
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const weight =
          (x ? frac[0] : 1 - frac[0]) *
          (y ? frac[1] : 1 - frac[1]) *
          (z ? frac[2] : 1 - frac[2]);
        const i = 4 * index(base[0] + x, base[1] + y, base[2] + z);
        u += field[i] * weight;
        v += field[i + 1] * weight;
        w += field[i + 2] * weight;
        fluid += field[i + 3] * weight;
      }
  return { vector: [u, v, w], fluid };
}

const inside = (p: number[]) =>
  p.every((value, i) => value >= 1 && value <= [nx, ny, nz][i] - 1.5);
const round = (p: number) => Math.round(p * 1e6) / 1e6;
function trace(
  seed: number[],
  direction: number,
  field: Float32Array,
  center: number[],
  scale: number,
) {
  const path: Streamlines[number] = [];
  let p = seed;
  for (let i = 0; i < 190 && inside(p); i++) {
    const now = velocity(field, p);
    if (now.fluid < 0.94) break;
    const mid = p.map((c, j) => c + (now.vector[j] * step * direction) / 2);
    if (!inside(mid)) break;
    const { vector, fluid } = velocity(field, mid);
    if (fluid < 0.94) break;
    const speed = Math.hypot(...vector);
    path.push([
      round((p[0] - origin[0]) / scale + center[0]),
      round((p[1] - origin[1]) / scale + center[1]),
      round((p[2] - origin[2]) / scale + center[2]),
      round(speed),
    ]);
    if (speed < 0.003) break;
    p = p.map((c, j) => c + vector[j] * step * direction);
  }
  return path;
}

export function snapshotPaths(
  field: Float32Array,
  center: number[],
  scale: number,
  span: number[],
) {
  const paths: Streamlines = [];
  const half = span.map((n) => (n * scale) / 2);
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 7; j++) {
      paths.push(
        trace(
          [
            1.5,
            19 + (i / 3 - 1) * (half[1] + 2.5),
            19 + (j / 3 - 1 + 0.07 * (i % 2)) * (half[2] + 3),
          ],
          1,
          field,
          center,
          scale,
        ),
      );
    }
  for (const x of [-0.7, 0, 0.36, 0.65, 1.2])
    for (const y of [-1.17, -0.5, 0, 0.5, 1.17])
      for (const z of [-0.8, 0, 0.8]) {
        const seed = [29 + x * half[0], 19 + y * half[1], 19 + z * half[2]];
        const back = trace(seed, -1, field, center, scale);
        const forward = trace(seed, 1, field, center, scale);
        paths.push(back.slice(1).reverse().concat(forward));
      }
  return paths.filter((path) => path.length >= 5);
}

export function flowSlice(field: Float32Array) {
  const packed = new Uint8Array(nx * nz * 3);
  const values: number[][] = [];
  const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value)));
  for (let row = nz - 1; row >= 0; row--) {
    const speeds: number[] = [];
    for (let x = 0; x < nx; x++) {
      const i = index(x, Math.floor(ny / 2), row) * 4;
      const speed = field[i + 3]
        ? Math.hypot(field[i], field[i + 1], field[i + 2])
        : -1;
      speeds.push(speed);
      const offset = ((nz - 1 - row) * nx + x) * 3;
      packed[offset] = byte(field[i] * 60 + 128);
      packed[offset + 1] = byte(field[i + 2] * 60 + 128);
      packed[offset + 2] = speed < 0 ? 255 : Math.min(254, byte(speed * 60));
    }
    values.push(speeds);
  }
  return { values, packed };
}

export function pressureField(
  field: Float32Array,
  cp: Float32Array,
  center: number[],
  scale: number,
  span: number[],
): PressureField {
  const bounds = span.map((n) => Math.ceil((n * scale) / 2) + 3);
  const low = origin.map((n, i) => n - bounds[i]);
  const size = bounds.map((n) => 2 * n);
  const packed = new Uint8Array(size[0] * size[1] * size[2]);
  let p = 0;
  // Byte 0 identifies a solid or unresolved cell. The remaining bytes encode ±4 Cp.
  const encode = (i: number) =>
    field[i * 4 + 3] && Number.isFinite(cp[i])
      ? 128 + Math.max(-127, Math.min(127, Math.round((cp[i] * 127) / 4)))
      : 0;
  for (let z = 0; z < size[2]; z++)
    for (let y = 0; y < size[1]; y++)
      for (let x = 0; x < size[0]; x++) {
        packed[p++] = encode(index(low[0] + x, low[1] + y, low[2] + z));
      }
  const slice = new Uint8Array(nx * nz);
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++)
      slice[z * nx + x] = encode(index(x, 19, nz - 1 - z));
  return {
    center,
    scale,
    low,
    size,
    data: base64(packed),
    slice: base64(slice),
    sliceSize: [nx, nz],
  };
}

export function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function dynamicPaths(
  fields: Float32Array[],
  center: number[],
  scale: number,
  span: number[],
) {
  let randomSeed = 42;
  function random() {
    randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0;
    return randomSeed / 2 ** 32;
  }
  const paths: Streamlines = [];
  const births: number[] = [];
  const steps = (fields.length - 1) * 5;
  for (let i = 0; i < 420; i++) {
    const birth = i % 3 ? Math.floor(random() * (steps - 12)) : 0;
    let p = [
      i % 4 === 1 ? 1.5 : 2 + random() * 65,
      19 + (2 * random() - 1) * (i % 5 === 0 ? 2 : (span[1] * scale) / 2 + 3),
      19 + (2 * random() - 1) * (i % 5 === 0 ? 2 : (span[2] * scale) / 2 + 3),
    ];
    const path: Streamlines[number] = [];
    for (let j = birth; j < steps && inside(p); j++) {
      const frame = Math.floor(j / 5);
      const fraction = (j % 5) / 5;
      const a = velocity(fields[frame], p);
      const b = velocity(fields[frame + 1], p);
      if (a.fluid < 0.94 || b.fluid < 0.94) break;
      const v = a.vector.map((n, k) => n + fraction * (b.vector[k] - n));
      path.push([
        round((p[0] - origin[0]) / scale + center[0]),
        round((p[1] - origin[1]) / scale + center[1]),
        round((p[2] - origin[2]) / scale + center[2]),
        round(Math.hypot(...v)),
      ]);
      p = p.map((c, k) => c + v[k] * 0.26);
    }
    if (path.length >= 5) {
      births.push(birth);
      paths.push(path);
    }
  }
  return { paths, births };
}
