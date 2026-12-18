import { finish, motion, type Drag } from "./racePhysics";
import { submitSimulation } from "./simulation";
import type { Model } from "./types";

export const ounce = 0.028349523125;
export type Tuning = { ounces: number; balance: number }; // percent from rear axle
export const defaults: Tuning = { ounces: 5, balance: 50 };
export const mass = defaults.ounces * ounce;
export const standardWheelbase = 111.125; // mm, 4 3/8 inches
export function validTuning(value?: Tuning): value is Tuning {
  return (
    !!value &&
    Number.isInteger(value.ounces * 10) &&
    value.ounces >= 3 &&
    value.ounces <= 6 &&
    Number.isInteger(value.balance) &&
    value.balance >= -10 &&
    value.balance <= 100
  );
}
export type LaneInput = {
  drag: Drag;
  tuning: Tuning;
  wheelbase: number;
  noseToRear: number;
};
export {
  foot,
  finish,
  track,
  slope,
  flat,
  airDrag,
  type Drag,
} from "./racePhysics";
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
export type RaceSample = ReturnType<ReturnType<typeof motion>["sample"]> & {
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

export function runLane(
  drag: Drag,
  tuning = defaults,
  wheelbase = standardWheelbase,
  noseToRear = 152.4,
) {
  if (
    !validTuning(tuning) ||
    !Number.isFinite(wheelbase) ||
    wheelbase <= 0 ||
    !Number.isFinite(noseToRear) ||
    noseToRear < wheelbase
  )
    throw Error("Check the weight, balance and wheelbase.");
  const mass = tuning.ounces * ounce;
  const noseToCG = (noseToRear - (tuning.balance * wheelbase) / 100) / 1000;
  const model = motion(mass, noseToCG, drag);
  const history: RaceSample[] = [
    { ...model.sample(0, 0), t: 0, airLoss: 0, rollingLoss: 0 },
  ];
  // In the supported, two-axle model the static front load fraction
  // is the balance fraction. End the run at release only for negative load.
  if (tuning.balance < 0)
    return laneFromRecord({
      noseToCG,
      time: 0,
      peak: history[0],
      history,
      failed: "Front lifted",
    });
  let time = Infinity;
  let previous = history[0];
  let peak = previous;
  let u = 0;
  for (let i = 1; i <= 15000; i++) {
    const current = model.step(previous.s, u, raceStep);
    u = current.u;
    const s = current.s;
    const ds = s - previous.s;
    const sample = {
      ...model.sample(s, u),
      t: i * raceStep,
      airLoss: previous.airLoss + current.air,
      rollingLoss: previous.rollingLoss + current.rolling,
    };
    const v = sample.v;
    history.push(sample);
    if (previous.s < finish && s >= finish)
      time = (i - 1 + (finish - previous.s) / ds) * raceStep;
    if (sample.t <= time && v > peak.v) peak = sample;
    if (s >= finish + 0.6 || v === 0) break;
    previous = sample;
  }
  if (!Number.isFinite(time))
    throw Error("This model stopped short. Try a smaller body.");

  return laneFromRecord({ noseToCG, time, peak, history });
}

export type LaneRecord = {
  noseToCG: number;
  failed?: string;
  time: number;
  peak: RaceSample;
  history: RaceSample[];
};

export function laneFromRecord({
  noseToCG,
  time,
  peak,
  history,
  failed,
}: LaneRecord) {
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
  return {
    noseToCG,
    time,
    peak,
    history,
    failed,
    at,
    timeAt,
    position: (t: number) => at(t).s,
  };
}

export type Lane = ReturnType<typeof runLane>;

export function relative(a: RaceSample, b: RaceSample) {
  return { gap: a.s - b.s, speed: a.v - b.v };
}
