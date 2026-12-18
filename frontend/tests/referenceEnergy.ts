// Independent distance-domain work balance. Integrate potential changes
// directly rather than using the race engine's accelerations or time steps.
export function referenceEnergy(
  m: number,
  x: number,
  q: number,
  b: number,
  profile = {
    pitch: Math.asin(5 / 11),
    top: 1.1268363636363636,
    ramp: 0.8520072330899782,
    finish: 8.636,
  },
) {
  const { pitch, top, ramp, finish } = profile;
  const R = (top - ramp * Math.sin(pitch)) / (1 - Math.cos(pitch));
  const g = 9.81;
  const straight = m + 4 * 0.00265 * (0.0107 / 0.0151) ** 2;
  const curved =
    m * ((R - 0.013) / R) ** 2 + (straight - m) + 0.00025205 / R ** 2;
  let time = 0,
    K = 0,
    z = top + x * Math.sin(pitch) + 0.013 * (Math.cos(pitch) - 1);
  const lengths = [ramp + x, R * pitch, finish - ramp - R * pitch - x];
  const count = 1400;
  for (const [section, length] of lengths.entries()) {
    const effective = section === 1 ? curved : straight;
    let v = Math.sqrt((2 * K) / effective),
      s = 0;
    for (let i = 1; i <= count; i++) {
      const target = length * (section === 0 ? (i / count) ** 2 : i / count);
      const ds = target - s;
      const angle =
        section === 0 ? pitch : section === 1 ? pitch - target / R : 0;
      const height =
        section === 0
          ? top + (x - target) * Math.sin(pitch) + 0.013 * (Math.cos(pitch) - 1)
          : (R - 0.013) * (1 - Math.cos(angle));
      const available = K + m * g * (z - height);
      let end = v;
      for (let j = 0; j < 3; j++) {
        const avg = (v + end) / 2;
        const normal =
          g * Math.cos(angle + (section === 1 ? ds / (2 * R) : 0)) +
          (section === 1 ? (R - 0.013) * (avg / R) ** 2 : 0);
        const loss =
          ds *
          (q * avg ** 2 +
            b * avg ** 1.5 +
            2 * 0.167 * (0.00254 / 0.0151) * (m - 0.0106) * normal);
        K = available - loss;
        end = Math.sqrt((2 * K) / effective);
      }
      time += (2 * ds) / (v + end);
      v = end;
      z = height;
      s = target;
    }
  }
  return { time, v: Math.sqrt((2 * K) / straight) };
}
