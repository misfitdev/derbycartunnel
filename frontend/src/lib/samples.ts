import * as T from "three";
import { binary, parse } from "./model";

function extrude(profile: T.Shape, width: number, bevel: number) {
  const geometry = new T.ExtrudeGeometry(profile, {
    depth: width - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSegments: 6,
    bevelThickness: bevel,
    bevelSize: bevel,
    curveSegments: 24,
  });
  geometry.translate(0, 0, bevel - width / 2);
  return geometry.rotateX(Math.PI / 2);
}

function roundedBody() {
  const p = new T.Shape();
  p.moveTo(-79, 10);
  p.lineTo(66, 10);
  p.quadraticCurveTo(84, 11, 85, 32);
  p.bezierCurveTo(66, 13, 51, 21, 24, 26);
  p.bezierCurveTo(-10, 33, -47, 24, -79, 19);
  p.bezierCurveTo(-87, 18, -87, 11, -79, 10);
  p.closePath();
  return extrude(p, 43, 3.5);
}

function fender() {
  const arch = new T.Shape();
  arch.absarc(0, 0, 20, 0, Math.PI, false);
  arch.absarc(0, 0, 17, Math.PI, 0, true);
  arch.closePath();
  return extrude(arch, 13, 0.8);
}

// Preserve per-part colors in exactly the same triangle order as the exported STL.
export function paintedModel(name: string, draw: (add: Add) => void) {
  const group = new T.Group();
  const parts: { count: number; color: T.Color }[] = [];
  function add(geo: T.BufferGeometry, paint: string, x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(geo);
    mesh.position.set(x, y, z);
    group.add(mesh);
    parts.push({
      count: geo.index?.count ?? geo.getAttribute("position").count,
      color: new T.Color(paint),
    });
  }
  draw(add);
  const model = parse(binary(group), name + ".stl", true);
  const rgb = new Float32Array(
    model.geometry.getAttribute("position").count * 3,
  );
  let offset = 0;
  for (const part of parts)
    for (let i = 0; i < part.count; i++) part.color.toArray(rgb, offset++ * 3);
  model.geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
  return model;
}
export type Add = (
  geo: T.BufferGeometry,
  paint: string,
  x?: number,
  y?: number,
  z?: number,
) => void;

function build(
  kind: "block" | "wedge" | "curved",
  name: string,
  color: string,
) {
  const model = paintedModel(name, (add) => {
    if (kind === "block")
      add(new T.BoxGeometry(177.8, 44.45, 31.75), color, 0, 0, 22.875);
    if (kind === "wedge") {
      const p = new T.Shape();
      p.moveTo(-88.9, 7);
      p.lineTo(88.9, 7);
      p.lineTo(88.9, 27);
      p.lineTo(-88.9, 14.8);
      p.closePath();
      add(extrude(p, 44.45, 0), color);
    }
    if (kind === "curved") {
      const body = roundedBody();
      body.computeBoundingBox();
      const bounds = body.boundingBox!;
      body.translate(-(bounds.max.x + bounds.min.x) / 2, 0, 0);
      body.scale(177.8 / (bounds.max.x - bounds.min.x), 1, 1);
      add(body, color);
    }
    for (const x of [-60, 60]) {
      add(new T.CylinderGeometry(1.2, 1.2, 47, 24), "#afc1d5", x, 0, 15);
      for (const side of [-1, 1]) {
        if (kind === "curved") add(fender(), color, x, side * 27, 15);
        add(
          new T.CylinderGeometry(15, 15, 9, 48),
          "#233145",
          x,
          side * 27.5,
          15,
        );
        add(new T.CylinderGeometry(9, 9, 1, 48), "#afc1d5", x, side * 32.5, 15);
        add(new T.CylinderGeometry(4, 4, 1, 48), "#364459", x, side * 33.5, 15);
      }
    }
  });
  return { model, name, color };
}

export const samples = [
  {
    ...build("block", "Uncut block", "#fac264"),
    path: "M2 5h76v14H2Z",
    lesson:
      "Imagine holding your palm up to a fan. Now turn your hand edge first. Which way feels a bigger push? The block’s tall, flat nose is like your open palm.",
    tryIt:
      "Choose Front. Look at the block’s shadow, then switch to Wedge. How much wood disappears from view?",
    derby:
      "A tall nose catches lots of air. Cutting the nose lower can shrink that backward push, called drag.",
  },
  {
    ...build("wedge", "Wedge", "#ff6945"),
    path: "M2 17 78 8v11H2Z",
    lesson:
      "Follow the top of the car in Side view. The low nose gives the air a gentle ramp. Switch to Top. See how the wheels stick out into the wind?",
    tryIt:
      "Choose Front. Can you spot the parts of the wheels that rise above the wood?",
    derby:
      "A low body can cut drag. The wheels matter too. On the track, a wheel that rubs the body wastes energy.",
  },
  {
    ...build("curved", "Curved racer", "#43ced0"),
    path: "M2 18Q0 13 10 12Q18 4 25 10Q39 5 54 11Q64 2 72 11L78 5Q78 19 70 19H2Z",
    lesson:
      "The round covers over the wheels are called fenders. They help air turn around the wheels, but they also stick up above the wheels. The little kick at the tail turns air upward.",
    tryIt:
      "Which will catch less air, this car or the Wedge? Make a guess, then choose Compare all three.",
    derby:
      "Every extra part has a trade-off. A smooth cover can guide the air and still get in its way. Test the whole shape.",
  },
];
