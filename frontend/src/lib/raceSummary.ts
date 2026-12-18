import type { Tuning } from "./race";
import type { TrackRacer } from "./raceTracks";

export function raceLesson(
  a: TrackRacer,
  b: TrackRacer,
  left: Tuning,
  right: Tuning,
  differentWheelbases = false,
) {
  const weight = left.ounces !== right.ounces;
  const balance = left.balance !== right.balance;
  const model = a.model !== b.model;
  const changes = [
    model && "model",
    weight && "weight",
    balance && "balance point",
  ].filter(Boolean);
  if (changes.length > 1) {
    return {
      why: `${a.track} and ${b.track} differ in ${changes.slice(0, -1).join(", ")} and ${changes.at(-1)}. This race alone can’t tell us how much each change mattered.`,
      question: weight
        ? "What happens if you give both cars the same weight?"
        : "What happens if you center both balance points?",
    };
  }
  if (weight) {
    const heavy = left.ounces > right.ounces ? a : b;
    return {
      why: `${a.track} (${left.ounces.toFixed(1)} oz) and ${b.track} (${right.ounces.toFixed(1)} oz) have the same shape and balance. At the same speed, air pushes equally on both cars. That push slows ${heavy.track} less because it’s heavier.`,
      question: "What happens if both cars weigh the same?",
    };
  }
  if (balance) {
    const rear = left.balance < right.balance ? a : b;
    return {
      why: `Only the balance point changed. ${rear.track}’s is farther back, so it starts higher on the ramp. That extra drop gives the car more energy.`,
      question:
        "How far back can you move the balance point before the front wheels lift?",
    };
  }
  if (model) {
    const position =
      left.balance === 50
        ? "halfway between the axles"
        : left.balance === 0
          ? "at the rear axle"
          : left.balance === 100
            ? "at the front axle"
            : left.balance +
              "% of the way from the rear axle to the front axle";
    const spacing =
      differentWheelbases && left.balance > 0
        ? " The distances from the rear axle differ because the wheels are spaced differently."
        : "";
    return {
      why: `${a.track} and ${b.track} weigh the same and balance ${position}.${spacing} Compare drag at the same speed to see the effect of shape.`,
      question:
        "Which car feels less drag at the same speed? Does it also have the smaller front shadow?",
    };
  }
  return {
    why: `${a.track} and ${b.track} have the same car, weight and balance. This simulation gives identical setups the same run.`,
    question: "What happens if you change just one car’s weight?",
  };
}

export function raceChange(
  previous: { time: number; drag: number },
  time: number,
  drag: number,
) {
  // Subtract the numbers the table shows, so the two views always agree.
  const ms =
    Math.round(+time.toFixed(3) * 1000) -
    Math.round(+previous.time.toFixed(3) * 1000);
  const force = +drag.toFixed(2) - +previous.drag.toFixed(2);
  return [
    ms
      ? `${Math.abs(ms)} ms ${ms < 0 ? "faster" : "slower"}`
      : "Same time to 1 ms",
    force
      ? `${Math.abs(force).toFixed(2)} mN ${force < 0 ? "less" : "more"} drag`
      : "same drag to 0.01 mN",
  ].join(" · ");
}
