// Scouting America, Webelos Race Time track drawing. Distances along the
// plywood, with the start pin as s=0. See docs/architecture.md for the fit.
export const foot = 0.3048;
const inch = foot / 12;
export const deckLength = 32 * foot;
export const gateInset = 8 * inch;
export const brakeLength = 36 * inch;
export const finish = deckLength - gateInset - brakeLength;
export const pitch = Math.asin((48 - 43) / 11);
export const drop = 48 * inch - gateInset * Math.sin(pitch);

// Fit a tangent line and circular bend through the nominal 12-inch support,
// 9 inches before the first 96-inch joint. The drawing gives no bend radius.
function fitRamp() {
  const support = (96 - 9) * inch - gateInset;
  let low = 0,
    high = support;
  for (let i = 0; i < 50; i++) {
    const end = (low + high) / 2;
    const r = (drop - end * Math.sin(pitch)) / (1 - Math.cos(pitch));
    const height = r * (1 - Math.cos(pitch - (support - end) / r));
    if (height > 12 * inch) low = end;
    else high = end;
  }
  return (low + high) / 2;
}
export function trackProfile(drop: number, pitch: number, slope: number) {
  const radius = (drop - slope * Math.sin(pitch)) / (1 - Math.cos(pitch));
  const flat = slope + radius * pitch;

  function track(s: number) {
    const straight = Math.min(s, slope);
    const angle = Math.max(0, pitch - Math.max(0, s - slope) / radius);
    const x =
      straight * Math.cos(pitch) +
      radius * (Math.sin(pitch) - Math.sin(angle)) +
      Math.max(0, s - flat);
    const z =
      s < slope
        ? drop - straight * Math.sin(pitch)
        : radius * (1 - Math.cos(angle));
    return { x, z, angle };
  }

  return { slope, radius, flat, track };
}
const scoutTrack = trackProfile(drop, pitch, fitRamp());
export const { slope, radius, flat, track } = scoutTrack;
export type Drag = { quadratic: number; skin: number };
export function airDrag(drag: Drag, v: number) {
  return drag.quadratic * v * v + drag.skin * v ** 1.5;
}

// Mann, Gibbs & Sah (2012), Table 2, SI. The wheel masses are already
// included in the assembled mass. Use k and r_o as in Eqs. 6 and 20.
export const gravity = 9.81;
const wheelMass = 0.00265,
  wheelRadius = 0.0151,
  gyration = 0.0107;
const axleRatio = (2 * 0.167 * 0.00254) / wheelRadius;
const spinMass = 4 * wheelMass * (gyration / wheelRadius) ** 2;
const cgHeight = 0.013,
  pitchInertia = 2.5205e-4;

export function dynamics(mass: number, bendRadius = radius) {
  const straightMass = mass + spinMass;
  const bearingMass = (mass - 4 * wheelMass) * axleRatio;
  function section(curvature: number) {
    // Eq. 20 divided by R², using positive downhill surface speed.
    const pathRatio = 1 - cgHeight * curvature;
    const effective =
      mass * pathRatio ** 2 + spinMass + pitchInertia * curvature ** 2;
    const scale = Math.sqrt(straightMass / effective);
    function forces(angle: number, v: number, drag: Drag) {
      // Eqs. 11–12 and 22–26. Axle friction opposes travel even as
      // the angle decreases. The normal load includes centripetal acceleration.
      const rolling =
        bearingMass *
        (gravity * Math.cos(angle) + pathRatio * curvature * v * v);
      const air = airDrag(drag, v);
      const acceleration =
        (mass * gravity * pathRatio * Math.sin(angle) - rolling - air) /
        effective;
      return { air, rolling, acceleration };
    }
    return { scale, forces, effective };
  }
  return { straight: section(0), curve: section(1 / bendRadius), straightMass };
}

export function motion(
  mass: number,
  noseToCG: number,
  drag: Drag,
  profile = scoutTrack,
) {
  const { track, slope, flat, radius } = profile;
  const { straight, curve, straightMass } = dynamics(mass, radius);
  // Integrate u = sqrt(2 K / straightMass). K stays continuous at the
  // tangent joins where pitch rotation starts and stops. v = ds/dt.
  function sample(s: number, u: number) {
    const at = s - noseToCG;
    const { angle, z } = track(at);
    const segment =
      s >= slope + noseToCG && s < flat + noseToCG ? curve : straight;
    const v = u * segment.scale;
    const energy =
      mass * gravity * (z + cgHeight * (Math.cos(angle) - 1)) +
      (straightMass * u * u) / 2;
    return { s, v, angle, energy, ...segment.forces(angle, v, drag) };
  }
  function advance(s: number, u: number, dt: number) {
    const at = s - noseToCG;
    const segment =
      s >= slope + noseToCG && s < flat + noseToCG ? curve : straight;
    const scale = segment.scale;
    const v = u * scale;
    const start = segment.forces(track(at).angle, v, drag);
    const midV = Math.max(0, v + (dt * start.acceleration) / 2);
    const mid = segment.forces(track(at + (dt * v) / 2).angle, midV, drag);
    const ds = midV * dt;
    return {
      s: s + ds,
      u: Math.max(0, u + (dt * mid.acceleration) / scale),
      air: ds * mid.air,
      rolling: ds * mid.rolling,
    };
  }
  function step(s: number, u: number, dt: number) {
    const next = advance(s, u, dt);
    const join = s < slope + noseToCG ? slope + noseToCG : flat + noseToCG;
    if (s >= join || next.s <= join) return next;
    // Split the millisecond precisely at a change in curvature.
    let lo = 0,
      hi = dt;
    for (let i = 0; i < 28; i++) {
      const t = (lo + hi) / 2;
      if (advance(s, u, t).s < join) lo = t;
      else hi = t;
    }
    const before = advance(s, u, hi);
    const after = advance(join, before.u, dt - hi);
    return {
      ...after,
      air: before.air + after.air,
      rolling: before.rolling + after.rolling,
    };
  }
  return { sample, step };
}
