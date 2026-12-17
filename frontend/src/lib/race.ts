import { submitSimulation } from "./simulation";
import type { Model } from "./types";

export const mass = 5 * 0.028349523125; // avoirdupois ounces to kg, assembled
export const foot = 0.3048;
export const finish = 32 * foot;
const drop = 4 * foot,
  pitch = (27 * Math.PI) / 180,
  radius = 2;
export const slope = (drop - radius * (1 - Math.cos(pitch))) / Math.sin(pitch);
export const flat = slope + radius * pitch;

// The track is parameterized by distance along its surface in metres.
export function track(s: number) {
  const straight = Math.min(s, slope);
  const angle = Math.max(0, pitch - Math.max(0, s - slope) / radius);
  const x =
    straight * Math.cos(pitch) +
    radius * (Math.sin(pitch) - Math.sin(angle)) +
    Math.max(0, s - flat);
  const z =
    drop -
    straight * Math.sin(pitch) -
    radius * (Math.cos(angle) - Math.cos(pitch));
  return { x, z, angle };
}

export type Drag = { quadratic: number; skin: number };
const cache = new WeakMap<Model, Drag>();
export async function resistance(model: Model, signal: AbortSignal) {
  const known = cache.get(model);
  if (known) return known;
  // The tunnel's shape term scales with v², skin friction with v^1.5.
  // Two evaluations recover both coefficients without another mesh solver.
  const force = async (speed: string) =>
    (
      await submitSimulation(
        {
          model,
          units: "mm",
          rotation: { x: 0, y: 0, z: 0 },
          speed,
          density: "1.225",
          flow: false,
          replay: false,
        },
        signal,
      )
    ).drag_force_newtons;
  const one = await force("1"),
    four = await force("4");
  const quadratic = (four - 8 * one) / 8;
  const drag = { quadratic, skin: one - quadratic };
  cache.set(model, drag);
  return drag;
}

export const raceStep = 0.001;
const gravity = 9.80665;
const inertia = 4 * 0.0026 * 0.65;

export function airDrag(drag: Drag, v: number) {
  return drag.quadratic * v * v + drag.skin * v ** 1.5;
}

function forces(drag: Drag, s: number, v: number) {
  const { angle, z } = track(s);
  const normal =
    mass *
    (gravity * Math.cos(angle) +
      (s > slope && s < flat ? (v * v) / radius : 0));
  const air = airDrag(drag, v);
  const rolling = 0.012 * normal;
  const acceleration =
    (mass * gravity * Math.sin(angle) - rolling - air) / (mass + inertia);
  const energy = mass * gravity * z + 0.5 * (mass + inertia) * v * v;
  return { angle, air, rolling, acceleration, energy };
}

export type RaceSample = ReturnType<typeof forces> & {
  t: number;
  s: number;
  v: number;
  airLoss: number;
  rollingLoss: number;
};

export function interpolate(
  a: RaceSample,
  b: RaceSample,
  f: number,
): RaceSample {
  return {
    t: a.t + f * (b.t - a.t),
    s: a.s + f * (b.s - a.s),
    v: a.v + f * (b.v - a.v),
    acceleration: a.acceleration + f * (b.acceleration - a.acceleration),
    angle: a.angle + f * (b.angle - a.angle),
    air: a.air + f * (b.air - a.air),
    rolling: a.rolling + f * (b.rolling - a.rolling),
    energy: a.energy + f * (b.energy - a.energy),
    airLoss: a.airLoss + f * (b.airLoss - a.airLoss),
    rollingLoss: a.rollingLoss + f * (b.rollingLoss - a.rollingLoss),
  };
}

export function runLane(drag: Drag) {
  const history: RaceSample[] = [
    { ...forces(drag, 0, 0), t: 0, s: 0, v: 0, airLoss: 0, rollingLoss: 0 },
  ];
  let time = Infinity;
  let previous = history[0];
  let peak = previous;
  for (let i = 1; i <= 15000; i++) {
    const v = Math.max(0, previous.v + raceStep * previous.acceleration);
    const ds = (raceStep * (v + previous.v)) / 2;
    const s = previous.s + ds;
    const current = forces(drag, s, v);
    const sample = {
      ...current,
      t: i * raceStep,
      s,
      v,
      airLoss: previous.airLoss + (ds * (previous.air + current.air)) / 2,
      rollingLoss:
        previous.rollingLoss + (ds * (previous.rolling + current.rolling)) / 2,
    };
    history.push(sample);
    if (previous.s < finish && s >= finish)
      time = (i - 1 + (finish - previous.s) / ds) * raceStep;
    if (sample.t <= time && v > peak.v) peak = sample;
    if (s >= finish + 0.6 || v === 0) break;
    previous = sample;
  }
  if (!Number.isFinite(time))
    throw Error("This model stopped short. Try a smaller body.");

  return laneFromRecord({ time, peak, history });
}

export type LaneRecord = {
  time: number;
  peak: RaceSample;
  history: RaceSample[];
};

export function laneFromRecord({ time, peak, history }: LaneRecord) {
  function at(t: number) {
    const index = Math.min(Math.max(0, t / raceStep), history.length - 1);
    const i = Math.floor(index);
    return interpolate(history[i], history[i + 1] ?? history[i], index - i);
  }
  function timeAt(distance: number) {
    const index = history.findIndex((sample) => sample.s >= distance);
    if (index <= 0) return 0;
    const a = history[index - 1],
      b = history[index];
    return a.t + ((b.t - a.t) * (distance - a.s)) / (b.s - a.s);
  }
  return { time, peak, history, at, timeAt, position: (t: number) => at(t).s };
}

export type Lane = ReturnType<typeof runLane>;

export function relative(a: RaceSample, b: RaceSample) {
  return { gap: a.s - b.s, speed: a.v - b.v };
}
