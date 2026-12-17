import * as T from "three";
import { paintedModel, type Add } from "./samples";

const cream = "#fff3d4",
  red = "#ed364e",
  blue = "#3053bb",
  gold = "#ffb521";

function oval(x: number, y: number, z: number) {
  return new T.SphereGeometry(1, 32, 20).scale(x, y, z);
}

function cord(a: T.Vector3, b: T.Vector3, r: number) {
  const d = b.clone().sub(a);
  const mid = a.clone().lerp(b, 0.5);
  return new T.CylinderGeometry(r, r, d.length(), 8)
    .applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        d.normalize(),
      ),
    )
    .translate(mid.x, mid.y, mid.z);
}

function parachute(add: Add, racing = false) {
  // For the racer, lower the bridle to the front axle. Keep the canopy
  // upright, with the same vent and curvature as the tunnel sample.
  const towX = racing ? -158 : -101;
  const towZ = racing ? -67.5 : 0;
  const spread = racing ? 4 : 1;
  // Hollow shell with a small open vent at the crown. The mouth faces -X.
  const section = [];
  for (const thickness of [0, 2]) {
    for (let j = 0; j <= 16; j++) {
      const angle = ((thickness ? 16 - j : j) * 1.46) / 16;
      section.push(
        new T.Vector2(
          (83 - thickness) * Math.cos(angle),
          (64 - thickness) * Math.sin(angle),
        ),
      );
    }
  }
  section.push(section[0]);
  const step = Math.PI / 6;
  for (let i = 0; i < 12; i++) {
    add(
      new T.LatheGeometry(section, 6, i * step, step).rotateZ(-Math.PI / 2),
      i % 2 ? cream : red,
    );
    const end = new T.Vector3(
      0,
      -83 * Math.sin(i * step),
      83 * Math.cos(i * step),
    );
    add(
      cord(
        new T.Vector3(towX, end.y * 0.07 * spread, towZ + end.z * 0.07),
        end,
        0.72,
      ),
      cream,
    );
  }
  add(
    new T.TorusGeometry(6.5, 1.8, 8, 24)
      .rotateY(Math.PI / 2)
      .scale(1, spread, 1),
    gold,
    towX,
    0,
    towZ,
  );
}

export const raceCanopy = paintedModel("Parachute", (add) =>
  parachute(add, true),
);

// Closed cross sections along the length of the sneaker.
function shoeLayer(rows: number[][]) {
  const positions: number[] = [],
    indices: number[] = [];
  const n = 32;
  const curve = (x: number) => Math.sign(x) * Math.abs(x) ** 0.65;
  rows.forEach(([x, width, bottom, top], i) => {
    for (let j = 0; j < n; j++) {
      const angle = (j * 2 * Math.PI) / n;
      positions.push(
        x,
        width * curve(Math.cos(angle)),
        (bottom + top) / 2 + ((top - bottom) * curve(Math.sin(angle))) / 2,
      );
      const a = i * n + j,
        b = i * n + ((j + 1) % n);
      if (i > 0) indices.push(a - n, b - n, a, b - n, b, a);
      if (j > 0 && j < n - 1) {
        const end = (rows.length - 1) * n;
        indices.push(0, j + 1, j, end, end + j, end + j + 1);
      }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  return g;
}

function sneaker(add: Add) {
  const rows = [
    [-89, 4, 10, 19],
    [-86, 18, 6, 25],
    [-75, 29, 3, 33],
    [-55, 34, 1, 36],
    [-36, 35, 0, 39],
    [-20, 34, 0, 46],
    [0, 31, 1, 61],
    [19, 28, 2, 76],
    [40, 28, 0, 68],
    [64, 29, 0, 73],
    [80, 25, 0, 76],
    [87, 16, 2, 71],
    [89, 4, 4, 62],
  ];
  add(shoeLayer(rows.map(([x, w, b]) => [x, w, b, b + 7])), "#202d49");
  add(shoeLayer(rows.map(([x, w, b]) => [x, w + 0.5, b + 5, b + 16])), cream);
  add(shoeLayer(rows.map(([x, w, b, t]) => [x * 0.98, w - 1, b + 12, t])), red);
  add(oval(25, 19, 6), "#18253f", 51, 0, 72);
  add(new T.TorusGeometry(1, 0.17, 12, 40).scale(29, 21, 29), blue, 51, 0, 73);
  for (const side of [-1, 1]) {
    for (const x of [3, 20, 37])
      add(
        new T.BoxGeometry(8, 3, 30).rotateY(0.58).rotateZ(-side * 0.045),
        cream,
        x,
        side * (30 - x * 0.07),
        34,
      );
  }
  for (let i = 0; i < 5; i++) {
    const x = -29 + i * 10,
      z = 42 + 6.9 * i;
    const lace = new T.QuadraticBezierCurve3(
      new T.Vector3(x, -24, z - 8),
      new T.Vector3(x, 0, z + 12),
      new T.Vector3(x, 24, z - 8),
    );
    add(new T.TubeGeometry(lace, 16, 2.1, 8, false), cream);
  }
}

function duck(add: Add) {
  add(oval(69, 48, 42), gold, 10, 0, 39);
  add(oval(39, 37, 38), gold, -32, 0, 89);
  add(oval(25, 26, 8), "#ff621d", -70, 0, 83);
  add(oval(28, 26, 17).rotateY(-0.65), gold, 64, 0, 61);
  for (const side of [-1, 1]) {
    add(oval(39, 12, 21).rotateY(-0.2), "#ff9220", 15, side * 40, 44);
    add(oval(6, 5, 7), "#1d2131", -57, side * 26, 97);
    add(oval(2, 2, 2), cream, -60, side * 29, 100);
  }
}

function donut(add: Add) {
  add(new T.TorusGeometry(58, 25, 32, 64).rotateY(-Math.PI / 2), "#c77d36");
  add(new T.TorusGeometry(58, 24, 32, 64).rotateY(-Math.PI / 2), "#fb679d", -6);
  for (let i = 0; i < 48; i++) {
    const angle = i * 2.4,
      r = 40 + ((i * 17) % 37);
    const x = -6 - Math.sqrt(24 ** 2 - (r - 58) ** 2);
    add(
      oval(1.7, 5, 1.7).rotateX(i * 1.7),
      [cream, blue, gold, "#39e0bd"][i % 4],
      x,
      r * Math.sin(angle),
      r * Math.cos(angle),
    );
  }
}

function beachBall(add: Add) {
  for (let i = 0; i < 8; i++) {
    add(
      new T.SphereGeometry(83, 10, 32, (i * Math.PI) / 4, Math.PI / 4).rotateX(
        Math.PI / 2,
      ),
      [red, cream, blue, cream, gold, cream, "#16b6a9", cream][i],
    );
  }
  add(oval(13, 13, 2), cream, 0, 0, 82);
}

export const objects = [
  {
    name: "Parachute",
    draw: parachute,
    lesson:
      "Air slows down inside the bowl and pushes on the cloth. Most of the air has to spill around the rim. That big push is what slows a falling parachute.",
    tryIt:
      "Choose Cutaway and show the wind. Find the tiny blue dots inside. Can you see air moving faster around the rim?",
    derby:
      "That backward push is called drag. It helps a parachute land gently, but it slows a derby car down. Think twice before putting a big scoop on the nose!",
  },
  {
    name: "Sneaker",
    draw: sneaker,
    lesson:
      "The toe is low, but the heel sticks way up. Air that passes over the toe still has to climb over the rest of the shoe.",
    tryIt:
      "Choose Front. Guess how big the shadow will get if you turn the shoe sideways. Move Yaw to 90° to find out.",
    derby:
      "Look at your car from the front. Even a tall decoration at the back can stick up into the wind.",
  },
  {
    name: "Rubber duck",
    draw: duck,
    lesson:
      "The duck has a little beak and a big belly. The air splits around the whole duck, leaving a patch of slower air behind its tail. That patch is called a wake.",
    tryIt:
      "Choose Side and show the wind. Find the wake. What changes if you switch to the Wedge and show the wind again?",
    derby:
      "A pointy nose alone won’t make a fast car. Keep the body low and give the air a gentle path back together at the tail.",
  },
  {
    name: "Sprinkle donut",
    draw: donut,
    lesson:
      "Air has two ways past the donut. Some goes through the hole. Some goes around the outside. The thick ring still has to push air aside.",
    tryIt:
      "Choose Front to find the hole. Then choose Cutaway and show the wind. Can you follow a dot through the middle?",
    derby:
      "A hole lets some air through, but its walls rub against the moving air too. A hole in a car won’t always make it faster.",
  },
  {
    name: "Beach ball",
    draw: beachBall,
    lesson:
      "Air slows down where it hits the front of the ball. It speeds up around the sides. Behind the ball, the air can peel away and leave a wide, slow wake.",
    tryIt:
      "Choose Side and show the wind. Can you find slow air both in front of the ball and behind it?",
    derby:
      "A round nose can help air turn. A tail that gets narrower a little at a time can help the air stay close and leave a smaller wake.",
  },
].map(({ draw, ...info }) => ({
  ...info,
  model: paintedModel(info.name, draw),
}));
