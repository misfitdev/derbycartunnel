import { useEffect, useRef } from "react";
import { racers } from "../lib/racers";
import { objects } from "../lib/objects";
import { samples } from "../lib/samples";
import type { Model, Result } from "../lib/types";

// Project the real STL triangles along the wind. Both cars use the
// same millimeter scale and sit on the same baseline.
export function Shadow({
  car,
  scale = 4,
  label,
}: {
  car: { model: Model; color: string };
  scale?: number;
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const p = car.model.geometry.getAttribute("position");
    const bottom = car.model.geometry.boundingBox!.min.z;
    ctx.clearRect(0, 0, 320, 144);
    ctx.fillStyle = car.color;
    const x = (j: number) => 160 + scale * p.getY(j);
    const y = (j: number) => 136 - scale * (p.getZ(j) - bottom);
    // Appending every triangle to one Canvas path can take seconds on a
    // detailed STL. Bound path complexity without dropping any faces.
    const batch = 128 * 3;
    for (let i = 0; i < p.count; i += 3) {
      if (i % batch === 0) ctx.beginPath();
      // Match winding so overlapping parts add to the shadow.
      const forward =
        (x(i + 1) - x(i)) * (y(i + 2) - y(i)) >
        (x(i + 2) - x(i)) * (y(i + 1) - y(i));
      ctx.moveTo(x(i), y(i));
      for (const j of forward ? [i + 1, i + 2] : [i + 2, i + 1])
        ctx.lineTo(x(j), y(j));
      ctx.closePath();
      if ((i + 3) % batch === 0 || i + 3 === p.count) ctx.fill();
    }
  }, [car.model, car.color, scale]);
  return (
    <canvas
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      width="320"
      height="144"
      ref={ref}
    />
  );
}

function Rules() {
  return (
    <details className="kit-rules">
      <summary>Would it pass inspection?</summary>
      <p>
        We used the{" "}
        <a
          target="_blank"
          rel="noreferrer"
          href="https://scoutingevent.com/Download/216174101/OR/KAC_Pinewood_Derby_Rules_2026.pdf"
        >
          2026 Katahdin Area Council rules
        </a>
        . Check your pack’s rules before cutting.
      </p>
      <p>
        The Kit racer is 7 inches long and 67 mm wide. The body clears the track
        by 11 mm. There are 45.5 mm between the wheels and 4⅜ inches between the
        front and back axles.
      </p>
      <p>
        Build with the official pine block, the original slots, four kit nails
        and unmodified kit wheels. Keep the nose flat against the start pin.
        Secure any added weight. All four wheels must touch and roll freely.
      </p>
      <p>
        The drawing simplifies the wheels and nails. Check the real parts,
        clearance and weight at inspection. The whole car must weigh 5 ounces or
        less.
      </p>
    </details>
  );
}

export function Garage({
  model,
  select,
  compare,
  raceGroup,
  disabled,
  results,
  speed,
  density,
}: {
  model: Model;
  select: (m: Model) => void;
  raceGroup: (models: Model[]) => void;
  compare: (pair: boolean) => void;
  disabled: boolean;
  results: Result[];
  speed: string;
  density: string;
}) {
  const chosen = objects.find((o) => o.model === model);
  const pair = results.length === racers.length;
  const group = pair ? racers : samples;
  const max = Math.max(...results.map((r) => r.drag_force_newtons));
  return (
    <>
      <nav aria-label="Sample cars">
        {samples.map((car) => (
          <button
            key={car.name}
            aria-pressed={model === car.model}
            onClick={() => select(car.model)}
          >
            <svg width="68" height="27" viewBox="0 0 80 28" aria-hidden="true">
              <path d={car.path} fill={car.color} />
              {[14, 66].map((x) => (
                <circle
                  key={x}
                  cx={x}
                  cy={18}
                  r={6}
                  stroke="#b2c1cf"
                  strokeWidth={2}
                  fill="#172333"
                />
              ))}
            </svg>
            {car.name}
          </button>
        ))}
        <button
          className="compare"
          disabled={disabled}
          onClick={() => compare(false)}
        >
          {results.length === samples.length
            ? "Hide comparison"
            : "Compare all three"}
        </button>
      </nav>
      <section className="faceoff" aria-label="Dream car and kit racer">
        <div>
          <h2>What if we changed the rules?</h2>
          <p>Front shadows at the same scale</p>
        </div>
        {racers.map((car, i) => (
          <button
            key={car.name}
            aria-pressed={model === car.model}
            onClick={() => select(car.model)}
          >
            <Shadow car={car} />
            <span>
              {car.name}
              <small>{i === 0 ? "Any wheels" : "Kit wheels"}</small>
            </span>
          </button>
        ))}
        <button
          className="compare"
          disabled={disabled}
          onClick={() => compare(true)}
        >
          {pair ? "Hide comparison" : "Compare the pair"}
        </button>
      </section>
      <div className="experiments">
        <label htmlFor="objects">What else can we test?</label>
        <select
          id="objects"
          value={chosen?.name ?? ""}
          onChange={(e) => {
            const option = objects.find((o) => o.name === e.target.value);
            if (option) select(option.model);
          }}
        >
          <option value="" disabled>
            Pick a weird object
          </option>
          {objects.map((o) => (
            <option key={o.name}>{o.name}</option>
          ))}
        </select>
      </div>
      {results.length > 0 && (
        <section className="chart" aria-live="polite">
          <h2>How hard does the air push back?</h2>
          {pair ? (
            <p>
              Both cars are seven inches long. We changed the body and wheels
              and gave them the same wind. The shorter bar means less estimated
              drag.
            </p>
          ) : (
            <p>
              Each car has the same wheels and length. We gave them the same
              wind. A shorter bar means we think the air will push back less.
              That push is called drag.
            </p>
          )}
          {results.map((r, i) => (
            <div key={group[i].name} className="bar">
              <strong>{group[i].name}</strong>
              <div>
                <i
                  style={{
                    width: (100 * r.drag_force_newtons) / max + "%",
                    background: group[i].color,
                  }}
                />
              </div>
              <span>{(1000 * r.drag_force_newtons).toPrecision(4)} mN</span>
              <small>{(r.frontal_area_m2 * 1e4).toPrecision(4)} cm²</small>
            </div>
          ))}
          {pair ? (
            <>
              <p>
                <strong>Look at the wheels.</strong> The Kit racer’s shadow
                covers about{" "}
                {(
                  results[1].frontal_area_m2 / results[0].frontal_area_m2
                ).toFixed(0)}{" "}
                times as much space as the Dream car’s. Its wheels and body are
                both wider. We changed two things, so we can’t tell how much
                each one matters on its own.
              </p>
              <p>
                <strong>Who wins on the track?</strong> The tunnel only looks at
                air. A real car also needs wheels that roll freely and enough
                weight up front to steer straight.
              </p>
              <div className="race-tools">
                <button
                  disabled={disabled}
                  onClick={() => raceGroup(group.map((car) => car.model))}
                >
                  Race Dream car vs Kit racer
                </button>
              </div>
              {!racers.some((car) => car.model === model) && <Rules />}
            </>
          ) : (
            <>
              <p>
                <strong>Why does the Wedge get the shortest bar?</strong> Its
                nose is low and its top slopes gently. The curved racer has
                smooth edges, but its fenders and tail stick up into the wind.
              </p>
              <p>
                <strong>Would the Wedge win?</strong> Gravity gets the car
                rolling down the hill. Drag and rubbing wheels slow it down.
                Give all three cars the same weight and balance. Does the
                shortest bar predict the winner?
              </p>
              <div className="race-tools">
                <button
                  disabled={disabled}
                  onClick={() => raceGroup(group.map((car) => car.model))}
                >
                  Race these three
                </button>
              </div>
            </>
          )}
          <details>
            <summary>What do the numbers mean?</summary>
            <p>
              mN measures the push in millinewtons. cm² measures the front
              shadow in square centimeters. We used wind at {speed} m/s and air
              density of {density} kg/m³.
            </p>
          </details>
        </section>
      )}
    </>
  );
}
export function Lesson({ model, tilted }: { model: Model; tilted: boolean }) {
  const item = [...samples, ...racers, ...objects].find(
    (c) => c.model === model,
  );
  const tip = tilted
    ? {
        lesson:
          "You turned the model. The wind still blows the same way, so it meets a different part first.",
        tryIt:
          "Choose Front. Did the shadow grow or shrink? Press Reset by the angle sliders to compare.",
        derby:
          "A car that rolls straight spends less time bumping the guide rail. Try a gentle roll on a flat board to see which way yours goes.",
      }
    : (item ?? {
        lesson:
          "Look at the front of your design. The shadow shows how much of the wind’s path your model blocks.",
        tryIt:
          "Show the wind. Where does it split? Follow the dots to the back. Can you spot a patch of slower air?",
        derby:
          "Change one thing, like the height of the nose. Save the first run as a baseline. Test the new shape in the same wind.",
      });
  return (
    <section className="lesson">
      <h2>{item?.name ?? "Your design"}</h2>
      <p>{tip.lesson}</p>
      <p>
        <strong>Try it</strong> {tip.tryIt}
      </p>
      <p className="derby">
        <strong>On race day</strong> {tip.derby}
      </p>
      {racers.some((car) => car.model === model) && <Rules />}
    </section>
  );
}
