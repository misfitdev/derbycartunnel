import type { CSSProperties } from "react";
import { wheelHardware, type Entry } from "../lib/garage";
import { defaults, ounce, standardWheelbase, type Tuning } from "../lib/race";
import type { TrackRacer } from "../lib/raceTracks";

export function axleGeometry(model: Entry["model"]) {
  const hardware = wheelHardware(model);
  if (!hardware) return { wheelbase: standardWheelbase, noseToRear: 152.4 };
  const rear = Math.max(...hardware.axles);
  return {
    wheelbase: rear - Math.min(...hardware.axles),
    noseToRear: rear - model.geometry.boundingBox!.min.x,
  };
}

function distance(model: Entry["model"], balance: number, metric: boolean) {
  const mm = (axleGeometry(model).wheelbase * Math.abs(balance)) / 100;
  return metric ? mm.toFixed(1) + " mm" : (mm / 25.4).toFixed(2) + " in";
}

export function weightText(ounces: number, metric: boolean) {
  return (
    ounces.toFixed(1) +
    " oz" +
    (metric ? " (" + (ounces * ounce * 1000).toFixed(1) + " g)" : "")
  );
}
export function setupText(
  model: Entry["model"],
  tuning: Tuning,
  metric: boolean,
) {
  const { ounces, balance } = tuning;
  if (balance === 0) return weightText(ounces, metric) + " · On rear axle";
  return (
    weightText(ounces, metric) +
    " · " +
    distance(model, balance, metric) +
    (balance < 0 ? " behind" : " ahead of") +
    " rear axle"
  );
}

export function CarTuning({
  entry,
  value,
  locked,
  metric,
  change,
}: {
  entry: TrackRacer;
  value: Tuning;
  locked: boolean;
  metric: boolean;
  change: (next: Tuning) => void;
}) {
  const { track, model } = entry;
  const { ounces, balance } = value;
  const offset = distance(model, balance, metric);
  // Model noses point toward −X. The diagram faces right, with the
  // tail at 0% and the nose at 100%, including both overhangs.
  const { min, max } = model.geometry.boundingBox!;
  const { wheelbase, noseToRear } = axleGeometry(model);
  const length = max.x - min.x;
  const rear = (100 * (length - noseToRear)) / length;
  const span = (100 * wheelbase) / length;
  const diagram = {
    "--rear": rear + "%",
    "--front": rear + span + "%",
    "--start": rear - span * 0.1 + "%",
    "--marker": rear + (span * balance) / 100 + "%",
  } as CSSProperties;
  const position =
    balance === 0
      ? "On rear axle"
      : offset + (balance < 0 ? " behind" : " ahead of") + " rear axle";
  return (
    <div className="car-tuning">
      <label className="tune-row">
        Weight
        <input
          type="range"
          min="3"
          max="6"
          step="0.1"
          value={ounces}
          disabled={locked}
          aria-label={track + " weight"}
          aria-valuetext={weightText(ounces, metric)}
          onChange={(e) => change({ ...value, ounces: e.target.valueAsNumber })}
        />
        <output className={ounces > 5 ? "warning" : ""}>
          {ounces.toFixed(1)} oz
          {metric && (
            <span className="grams">
              {(ounces * ounce * 1000).toFixed(1)} g
            </span>
          )}
        </output>
      </label>
      <label className="tune-row" title={position}>
        Balance
        <div className="balance-car" style={diagram}>
          <svg
            viewBox="0 0 120 26"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M0 4 H34 Q48 4 72 12 L117 15 L120 21 H0Z"
              fill="currentColor"
              opacity=".65"
            />
          </svg>
          <i className="balance-marker" aria-hidden="true" />
          <input
            type="range"
            min="-10"
            max="100"
            step="1"
            value={balance}
            disabled={locked}
            aria-label={track + " balance point"}
            aria-valuetext={position}
            onChange={(e) =>
              change({ ...value, balance: e.target.valueAsNumber })
            }
          />
        </div>
        <output className={balance <= 0 ? "warning" : ""}>
          {balance < 0 ? "−" : ""}
          {offset}
        </output>
      </label>
      <div className="tuning-footer">
        <div>
          <small className={balance <= 0 || ounces > 5 ? "warning" : ""}>
            {balance < 0
              ? locked
                ? "Front lifted · New Race to adjust"
                : "Front lifts · Move right to race"
              : balance === 0
                ? "No weight on front wheels"
                : ounces > 5
                  ? "Over the 5 oz derby limit" + (metric ? " (141.7 g)" : "")
                  : entry.mounted
                    ? "Wheels fitted to body"
                    : "Wheels & axles included"}
          </small>
          {balance <= 0 && ounces > 5 && (
            <small className="warning">
              Over the 5 oz derby limit{metric && " (141.7 g)"}
            </small>
          )}
        </div>
        <button
          type="button"
          className="reset-car"
          aria-label={`Reset ${track} car`}
          title={
            "Reset to 5 oz" +
            (metric ? " (141.7 g)" : "") +
            " and centered balance"
          }
          disabled={locked}
          onClick={() => change(defaults)}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
