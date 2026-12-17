import * as T from "three";
import { paintedModel, type Add } from "./samples";

// Each station gives distance along the car, half-width, floor and roof (mm).
// Superellipses give the board a flat belly and the streamliner a round section.
const count = 64;
type Station = [number, number, number, number];
function body(stations: Station[], power: number) {
  const vertices: number[] = [],
    faces: number[] = [];
  const curve = (a: number) => Math.sign(a) * Math.abs(a) ** power;
  stations.forEach(([x, w, low, high], i) => {
    for (let j = 0; j < count; j++) {
      const angle = (2 * Math.PI * j) / count;
      // Split the broad, nearly flat top into narrow paint bands.
      const offset = j - count / 4;
      const band = power < 1 && Math.abs(offset) <= 2;
      vertices.push(
        x,
        band ? -offset * w * 0.095 : w * curve(Math.cos(angle)),
        (high + low + (high - low) * curve(Math.sin(angle))) / 2,
      );
      const a = i * count + j,
        b = i * count + ((j + 1) % count);
      if (i) faces.push(a - count, b - count, a, b - count, b, a);
      if (!i && j > 0 && j < count - 1) {
        const back = (stations.length - 1) * count;
        faces.push(0, j + 1, j, back, back + j, back + j + 1);
      }
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(faces);
  return geo;
}

function wheels(add: Add, kit: boolean) {
  const radius = kit ? 15 : 11,
    width = kit ? 9.5 : 2.5;
  const inside = 22.75;
  for (const x of [-47.625, 63.5]) {
    for (const side of [-1, 1]) {
      const outer = inside + width;
      // Four independent nails for the kit. The open design uses long pins
      // to span the space from the narrow spine to each wheel.
      const root = kit ? 10 : 2;
      add(
        new T.CylinderGeometry(1.1, 1.1, outer - root, 24),
        "#9aabb7",
        x,
        (side * (outer + root)) / 2,
        radius,
      );
      const profile = [
        [0, 0],
        [radius, 0],
        [radius, width],
        [radius - 1.6, width],
        [radius - 1.6, width - 0.9],
        [4, width - 0.9],
        [4, width],
        [0, width],
      ].map(([r, d]) => new T.Vector2(r, side * d));
      if (side < 0) profile.reverse();
      add(
        new T.LatheGeometry(profile, 64),
        "#222c3d",
        x,
        side * inside,
        radius,
      );
      add(
        new T.CylinderGeometry(2.4, 2.4, 1.25, 24),
        "#c9d7e5",
        x,
        side * (outer + 0.625),
        radius,
      );
    }
  }
}

const open: Station[] = [
  [-88.9, 1, 14, 15],
  [-87, 4, 12, 17],
  [-81, 7, 10.5, 18.5],
  [-70, 9, 10, 19],
  [-52, 10, 10, 19],
  [-26, 10, 10, 18.5],
  [5, 9, 10, 18],
  [42, 7, 10, 17],
  [65, 6, 10, 16],
  [78, 4, 11, 15],
  [88.9, 1, 12.5, 13.5],
];
const kit: Station[] = [
  [-88.9, 14, 11, 16],
  [-84, 17, 11, 17],
  [-71, 20, 11, 18],
  [-56, 22.225, 11, 19],
  [-40, 22.225, 11, 19],
  [-24, 16, 11, 18],
  [0, 13, 11, 18],
  [28, 16, 11, 19],
  [48, 21, 11, 21],
  [56, 22.225, 11, 21],
  [71, 22.225, 11, 20],
  [81, 18, 11, 17],
  [88.9, 14, 11, 15],
];

function car(name: string, color: string, isKit: boolean) {
  const shell = body(isKit ? kit : open, isKit ? 0.38 : 1);
  const model = paintedModel(name, (add) => {
    add(shell, color);
    wheels(add, isKit);
  });
  // Paint racing stripes on the existing triangles. Paint adds no frontal area.
  const paint = model.geometry.attributes.color;
  const stripe = new T.Color(isKit ? "#132b41" : "#fff3ce");
  // The STL exporter expands the indexed shell before the wheels.
  const indices = shell.getIndex()!;
  for (let i = 0; i < indices.count; i += 3) {
    const top = count / 4;
    const offsets = [0, 1, 2].map((k) => (indices.getX(i + k) % count) - top);
    if (
      offsets.every((n) => Math.abs(n) <= (isKit ? 1 : 2)) &&
      (isKit || !offsets.includes(0))
    ) {
      for (let j = i; j < i + 3; j++)
        paint.setXYZ(j, stripe.r, stripe.g, stripe.b);
    }
  }
  shell.dispose();
  return { name, color, model };
}

export const racers = [
  {
    ...car("Dream car", "#aa82ff", false),
    lesson:
      "What if we could pick any wheels? This car has skinny wheels and a body shaped like a drop of water. Its long tail gives air room to come back together.",
    tryIt:
      "Choose Front. Look at the thin lines where the wheels meet the track. Switch to Kit racer. Which car blocks more air?",
    derby:
      "The skinny wheels break the kit rules. We can borrow the idea of a low, smooth body and keep the real wheels.",
  },
  {
    ...car("Kit racer", "#85db59", true),
    lesson:
      "We kept the big kit wheels and shaved the wood down low between them. The wood stays wide where the axle nails go. The thicker part near the back leaves room for weight.",
    tryIt:
      "Choose Top. Find the narrow middle and the two wide spots where the wheels attach. Then compare the pair.",
    derby:
      "With the same total weight, moving some weight toward the back starts it higher on the hill. That gives it farther to fall. Keep enough weight on the front wheels to roll straight.",
  },
];
