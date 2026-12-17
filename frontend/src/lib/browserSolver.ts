import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { Matrix4, Vector3 } from "three";
import { euler } from "./model";
import {
  base64,
  cells,
  nx,
  nz,
  dynamicPaths,
  flowSlice,
  pressureField,
  snapshotPaths,
} from "./airfield";
import { recordDynamic } from "./dynamic";
import { initializeCore } from "./wasm";
import { mm, type Result, type Setup } from "./types";

export type Input = Omit<Setup, "model"> & { stl: ArrayBuffer };
let corePromise: ReturnType<typeof initializeCore> | undefined;
const projection = 512;

export async function browserSolve(
  input: Input,
  progress: (fraction: number) => void,
): Promise<Result> {
  const { units, stl, rotation } = input;
  const speed = +input.speed,
    density = +input.density;
  if (!units || !(units in mm))
    throw Error("Choose mm, cm, in or m for the STL.");
  if (!(speed >= 0.1 && speed <= 100))
    throw Error("Wind speed must be 0.1–100 m/s.");
  if (!(density >= 0.1 && density <= 3))
    throw Error("Air density must be 0.1–3 kg/m³.");
  const geom = new STLLoader().parse(stl);
  geom.computeBoundingBox();
  const bounds = geom.boundingBox!;
  const unit = mm[units] / 1000;
  const originalSpan = bounds.getSize(new Vector3()).multiplyScalar(unit);
  const longest = Math.max(...originalSpan.toArray());
  if (!(longest >= 0.005 && longest <= 0.5))
    throw Error("Check STL units. The longest side must be 5–500 mm.");
  const geometryCenter = bounds.getCenter(new Vector3());
  const matrix = new Matrix4().makeRotationFromEuler(euler(rotation));
  const p = geom.getAttribute("position");
  if (!p.count || p.count % 3 || !p.array.every(Number.isFinite))
    throw Error("The STL needs triangles with finite coordinates.");
  const points = new Float64Array(p.count * 3);
  const high = new Vector3(-Infinity, -Infinity, -Infinity);
  const low = new Vector3(Infinity, Infinity, Infinity);
  const point = new Vector3();
  for (let i = 0; i < p.count; i++) {
    point
      .fromBufferAttribute(p, i)
      .sub(geometryCenter)
      .multiplyScalar(unit)
      .applyMatrix4(matrix);
    high.max(point);
    low.min(point);
    point.toArray(points, i * 3);
  }
  const span = high.sub(low).toArray(),
    minimum = low.toArray();
  if (Math.min(...span) < 1e-5)
    throw Error("The model must have length, width and height.");

  const count = p.count / 3;
  const cosine = new Float64Array(3 * count);
  for (let i = 0; i < count; i++) {
    const o = 9 * i;
    const x = points[o + 3] - points[o],
      y = points[o + 4] - points[o + 1],
      z = points[o + 5] - points[o + 2];
    const a = points[o + 6] - points[o],
      b = points[o + 7] - points[o + 1],
      c = points[o + 8] - points[o + 2];
    const nx = y * c - z * b,
      ny = z * a - x * c,
      nz = x * b - y * a;
    const magnitude = Math.hypot(nx, ny, nz) || 1;
    cosine.set(
      [
        Math.abs(nx) / magnitude,
        Math.abs(ny) / magnitude,
        Math.abs(nz) / magnitude,
      ],
      i * 3,
    );
  }

  corePromise ??= fetch(import.meta.env.BASE_URL + "engine/tunnel.wasm")
    .then((res) => {
      if (!res.ok) throw Error("The browser solver could not load.");
      return res.arrayBuffer();
    })
    .then(initializeCore);
  const core = await corePromise;
  const allocations: number[] = [];
  function allocate(bytes: number) {
    const ptr = core.malloc(bytes);
    if (!ptr) throw Error("The browser solver ran out of memory.");
    allocations.push(ptr);
    return ptr;
  }
  try {
    const mesh = allocate(points.byteLength);
    const n = projection ** 2;
    const faces = allocate(2 * n * 4);
    let skin = 0,
      area = 0,
      nose = 0,
      tail = 0,
      hits = 0;
    new Float64Array(core.memory.buffer, mesh, points.length).set(
      points.map((x, i) => ((x - minimum[i % 3]) * projection) / span[i % 3]),
    );
    for (let axis = 0; axis < 3; axis++) {
      if (core.raster(mesh, count, axis, faces))
        throw Error("Too many overlapping faces. Simplify the STL.");
      const ids = new Int32Array(core.memory.buffer, faces, 2 * n);
      const pixel = (span[(axis + 1) % 3] * span[(axis + 2) % 3]) / n;
      for (let i = 0; i < n; i++) {
        const front = ids[i],
          back = ids[i + n];
        if (front < 0) continue;
        skin += pixel * (cosine[front * 3 + axis] + cosine[back * 3 + axis]);
        if (axis === 0) {
          hits++;
          nose += cosine[front * 3] ** 2;
          tail += cosine[back * 3] ** 2;
        }
      }
      if (!axis) area = pixel * hits;
    }
    if (!hits) throw Error("No visible frontal area. Check your mesh.");
    progress(0.25);
    const [length, width, height] = span;
    const reynolds = (density * speed * length) / 1.81e-5;
    const shape = 0.08 + (0.65 * nose) / hits + (0.12 * tail) / hits;
    const friction = (1.328 * skin) / area;
    const cd = shape + friction / Math.sqrt(reynolds);
    const result: Result = {
      dragTerms: { shape, friction },
      drag_coefficient: cd,
      drag_force_newtons: 0.5 * density * speed ** 2 * cd * area,
      frontal_area_m2: area,
      reynolds_number: reynolds,
      mesh_dimensions_m: { length, width, height },
      flow_slice: null,
      slice_data: null,
      flow_warning: null,
      streamlines: null,
      replay: false,
      births: null,
    };
    if (!input.flow) return result;
    const scale = Math.min(
      28 / Math.max(...span),
      14 / Math.max(width, height),
    );
    const center = minimum.map((n, i) => n + span[i] / 2);
    if (Math.round(Math.min(...span) * scale * 1e5) < 200000) {
      result.flow_warning =
        "This model is too thin for the flow grid. Only the drag estimate is shown.";
      return result;
    }
    const field = allocate(cells * 16);
    const pressure = allocate(cells * 4);
    new Float64Array(core.memory.buffer, mesh, points.length).set(
      points.map(
        (x, i) =>
          (Math.round((x - center[i % 3]) * scale * 1e5) / 1e5) * 0.999999 + 19,
      ),
    );
    if (input.replay) {
      const mask = allocate(cells);
      if (core.voxelize(mesh, count, mask))
        throw Error("The mesh exceeds the flow grid.");
      try {
        const { frames, cp, pressureSlices } = await recordDynamic(
          new Uint8Array(core.memory.buffer, mask, cells),
          (p) => progress(0.25 + 0.75 * p),
        );
        const last = frames[frames.length - 1];
        const slices = frames.map(flowSlice);
        const bytes = new Uint8Array(slices.length * slices[0].packed.length);
        slices.forEach((slice, i) =>
          bytes.set(slice.packed, i * slice.packed.length),
        );
        const replay = dynamicPaths(frames, center, scale, span);
        const pressure = pressureField(last, cp, center, scale, span);
        const packed = new Uint8Array(nx * nz * pressureSlices.length);
        const resolved = atob(pressure.slice);
        pressureSlices.forEach((slice, frame) => {
          for (let i = 0; i < slice.length; i++) {
            packed[frame * slice.length + i] = resolved.charCodeAt(i)
              ? 128 +
                Math.max(-127, Math.min(127, Math.round((slice[i] * 127) / 4)))
              : 0;
          }
        });
        pressure.slice = base64(packed);
        return {
          ...result,
          replay: true,
          streamlines: replay.paths,
          births: replay.births,
          flow_slice: slices[slices.length - 1].values,
          slice_data: base64(bytes),
          pressure,
        };
      } catch {
        result.flow_warning =
          "Dynamic airflow was unavailable. Showing an airflow snapshot.";
      }
    }
    if (core.solve(mesh, count, field, pressure)) {
      result.flow_warning = "Flow unstable. Try another orientation.";
      return result;
    }
    const velocity = new Float32Array(core.memory.buffer, field, cells * 4);
    const cp = new Float32Array(core.memory.buffer, pressure, cells);
    const slice = flowSlice(velocity);
    result.flow_slice = slice.values;
    result.slice_data = base64(slice.packed);
    result.streamlines = snapshotPaths(velocity, center, scale, span);
    result.pressure = pressureField(velocity, cp, center, scale, span);
    progress(1);
    return result;
  } finally {
    allocations.forEach((ptr) => core.free(ptr));
  }
}
