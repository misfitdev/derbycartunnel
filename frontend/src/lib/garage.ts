import * as T from "three";
import { paintedModel, samples } from "./samples";
import { racers } from "./racers";
import { objects, raceCanopy } from "./objects";
import type { Model, Setup } from "./types";
import type { Drag } from "./race";
import { binary, euler, parse } from "./model";

export type Entry = {
  name: string;
  model: Model;
  mounted: boolean;
  drag?: Drag;
  builtIn?: boolean;
};
export const cars: Entry[] = [...samples, ...racers].map(({ name, model }) => ({
  name,
  model,
  mounted: false,
  builtIn: true,
}));
type Axle = { x: number; left: number; right: number };
export type Hardware = { axles: number[]; radius: number; outside: number };
export const fittings = new WeakMap<Model, Hardware>();
const fitted = new WeakMap<Model, Model>();

// Intersect a row of parallel Y rays with the triangles at axle height.
// Locate the outermost skin on each side so nails stop inside the body,
// including on rings where a single through-axle would cross the hole.
function section(geo: T.BufferGeometry, length: number, z: number) {
  const vertices = geo.getAttribute("position");
  const cuts: Axle[] = Array.from({ length: 101 }, (_, i) => ({
    x: (length * (i - 50)) / 100,
    left: Infinity,
    right: -Infinity,
  }));
  for (let i = 0; i < vertices.count; i += 3) {
    const a = vertices.getZ(i),
      b = vertices.getZ(i + 1),
      c = vertices.getZ(i + 2);
    if (z < Math.min(a, b, c) || z > Math.max(a, b, c)) continue;
    const x0 = vertices.getX(i),
      x1 = vertices.getX(i + 1),
      x2 = vertices.getX(i + 2);
    const det = (x1 - x0) * (c - a) - (x2 - x0) * (b - a);
    if (Math.abs(det) < 1e-10) continue;
    const start = Math.max(
      0,
      Math.floor(50 + (100 * Math.min(x0, x1, x2)) / length),
    );
    const end = Math.min(
      100,
      Math.ceil(50 + (100 * Math.max(x0, x1, x2)) / length),
    );
    for (let k = start; k <= end; k++) {
      const cut = cuts[k];
      const u = ((cut.x - x0) * (c - a) - (x2 - x0) * (z - a)) / det;
      const v = ((x1 - x0) * (z - a) - (cut.x - x0) * (b - a)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y =
        (1 - u - v) * vertices.getY(i) +
        u * vertices.getY(i + 1) +
        v * vertices.getY(i + 2);
      cut.left = Math.min(cut.left, y);
      cut.right = Math.max(cut.right, y);
    }
  }
  return cuts.filter((p) => p.right - p.left > 0.2);
}

function locate(geo: T.BufferGeometry, size: T.Vector3, canopy: boolean) {
  const floor = geo.boundingBox!.min.z;
  const target = size.x * 0.31;
  for (const height of [7.6, 4.2, 11.5, 2.1, 15.2]) {
    const depth = Math.min(height, size.z * 0.48);
    const cuts = section(geo, size.x, floor + depth);
    if (cuts.length < 2) continue;
    const radius = Math.min(Math.max(15, depth + 7), size.x * 0.19);
    if (radius - depth < 6.5 || radius < 8) continue;
    const best = (side: number) =>
      cuts.reduce((a, b) => {
        const cost = (p: Axle) =>
          Math.abs(p.x - side * target) - 0.16 * (p.right - p.left);
        return cost(a) < cost(b) ? a : b;
      });
    // The lower suspension lines also cross this plane. Anchor both
    // front nails in the wide tow ring, never in the middle of a cord.
    const front = canopy
        ? cuts
            .filter((p) => p.x < -size.x * 0.45)
            .sort((a, b) => b.right - b.left - (a.right - a.left))[0]
        : best(-1),
      rear = best(1);
    if (
      !front ||
      front.x >= 0 ||
      rear.x <= 0 ||
      rear.x - front.x < 2 * radius + 1.5
    )
      continue;
    return { axles: [front, rear], radius, depth };
  }
  return null;
}

export function fitWheels(source: Model, preserveOrientation = false) {
  const known = preserveOrientation ? undefined : fitted.get(source);
  if (known) return known;

  const name = objects.find((o) => o.model === source)?.name;
  const canopy = name === "Parachute";
  const geo = (canopy ? raceCanopy : source).geometry.clone();
  if (name === "Sprinkle donut") geo.rotateY(Math.PI / 2);
  if (!name && !preserveOrientation) {
    const d = geo.boundingBox!.getSize(new T.Vector3());
    // Give flat upright discs and thin slabs a broad footprint. Keep
    // upright models such as figurines in their supplied Z-up orientation.
    if (d.x < 0.6 * Math.min(d.y, d.z)) geo.rotateY(Math.PI / 2);
    else if (d.y < 0.6 * Math.min(d.x, d.z)) geo.rotateX(Math.PI / 2);
    const footprint = geo.boundingBox!.getSize(new T.Vector3());
    if (footprint.y > footprint.x) geo.rotateZ(Math.PI / 2);
  }
  function fit() {
    geo.center();
    const d = geo.boundingBox!.getSize(new T.Vector3());
    if (Math.min(d.x, d.y, d.z) <= 0) return null;
    const scale = Math.min(177.8 / d.x, 82 / d.y, 106 / d.z);
    geo.scale(scale, scale, scale);
    const size = geo.boundingBox!.getSize(new T.Vector3());
    const layout = locate(geo, size, canopy);
    return layout && { ...layout, size };
  }
  let layout = fit();
  // A tall or top-heavy upload can offer a longer mounting surface on its side.
  if (!layout && !name && !preserveOrientation) {
    geo.rotateY(Math.PI / 2);
    layout = fit();
  }
  if (!layout && !name && !preserveOrientation) {
    geo.rotateX(Math.PI / 2);
    layout = fit();
  }
  if (!layout) {
    geo.dispose();
    throw Error(
      "No room for two pairs of wheels. Try a wider, solid shape or rotate the STL.",
    );
  }
  const { axles, radius, depth, size } = layout;
  geo.translate(0, 0, radius - depth - geo.boundingBox!.min.z);
  const inner = Math.max(22.75, size.y / 2 + 1);
  const outside = inner + 9.5;
  const model = paintedModel(
    source.file.name.replace(/\.stl$/i, "") + " racer",
    (add) => {
      add(geo, "#fd956c");
      for (const { x, left, right } of axles) {
        for (const side of [-1, 1]) {
          const face = side < 0 ? -left : right;
          const root = face - Math.min(2.5, (right - left) * 0.4);
          add(
            new T.CylinderGeometry(radius, radius, 9.5, 48),
            "#222c3d",
            x,
            side * (inner + 4.75),
            radius,
          );
          add(
            new T.CylinderGeometry(1.1, 1.1, outside - root, 20),
            "#9aabb7",
            x,
            (side * (outside + root)) / 2,
            radius,
          );
          add(
            new T.CylinderGeometry(2.4, 2.4, 1.25, 20),
            "#dfeafd",
            x,
            side * (outside + 0.625),
            radius,
          );
        }
      }
    },
  );
  const colors = geo.getAttribute("color");
  if (colors)
    (model.geometry.getAttribute("color").array as Float32Array).set(
      colors.array,
    );
  geo.dispose();
  const min = Math.min(-size.x / 2, axles[0].x - radius);
  const max = Math.max(size.x / 2, axles[1].x + radius);
  fittings.set(model, {
    radius,
    outside,
    axles: axles.map((a) => a.x - (min + max) / 2),
  });
  if (!preserveOrientation) fitted.set(source, model);
  return model;
}
export function entrants(): Entry[] {
  return [
    ...cars,
    ...objects.map((o) => ({
      name: o.name,
      model: fitWheels(o.model),
      mounted: true,
      builtIn: true,
    })),
  ];
}
export function customCar(
  model: Model,
  complete: boolean,
  preserveOrientation = false,
) {
  if (!complete) return fitWheels(model, preserveOrientation);
  const shape = model.geometry.clone();
  // Complete race uploads use a seven-inch length, regardless of STL units.
  const size = shape.boundingBox!.getSize(new T.Vector3());
  if (size.x <= 0 || size.y > size.x * 0.55 || size.z > size.x * 0.8)
    throw Error(
      "Point the nose along −X and the roof up along Z. Check the car’s width.",
    );
  shape.scale(177.8 / size.x, 177.8 / size.x, 177.8 / size.x);
  const car = parse(binary(new T.Mesh(shape)), model.file.name);
  shape.dispose();
  return car;
}

export function wheelHardware(model: Model): Hardware | undefined {
  const fitted = fittings.get(model);
  if (fitted) return fitted;
  const index = cars.findIndex((car) => car.model === model);
  if (index < 0) return;
  if (index < 3) return { radius: 15, outside: 32, axles: [60, -60] };
  return {
    radius: index === 3 ? 11 : 15,
    outside: index === 3 ? 25.25 : 32.25,
    axles: [63.5, -47.625],
  };
}

export function prepareRacer(setup: Setup): Entry {
  const { model, rotation, units, assembled } = setup;
  const rotated = Object.values(rotation).some(Boolean);
  const name = model.file.name.replace(/\.stl$/i, "");
  if (!rotated && units === "mm") {
    const stock = cars.find((entry) => entry.model === model);
    if (stock) return stock;
    const object = objects.find((entry) => entry.model === model);
    if (object)
      return {
        name: object.name,
        model: fitWheels(model),
        mounted: true,
        builtIn: true,
      };
    if (assembled) return { name, model, mounted: !!fittings.get(model) };
  }
  if (!rotated)
    return { name, model: customCar(model, !!assembled), mounted: !assembled };
  const geometry = model.geometry.clone();
  try {
    geometry.applyMatrix4(
      new T.Matrix4().makeRotationFromEuler(euler(rotation)),
    );
    const source = parse(binary(new T.Mesh(geometry)), model.file.name);
    try {
      return {
        name,
        model: customCar(source, !!assembled, true),
        mounted: !assembled,
      };
    } finally {
      source.geometry.dispose();
    }
  } finally {
    geometry.dispose();
  }
}
