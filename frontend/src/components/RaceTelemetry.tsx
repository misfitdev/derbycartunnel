import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  finish,
  foot,
  relative,
  type Lane,
  type RaceSample,
} from "../lib/race";
import { trackPaint, type TrackRacer } from "../lib/raceTracks";
import type { Playback } from "../lib/playback";

export const speedText = (speed: number, metric: boolean) =>
  (speed * (metric ? 3.6 : 2.236936)).toFixed(2) + (metric ? " km/h" : " mph");

export function carLength({ model }: TrackRacer) {
  const { min, max } = model.geometry.boundingBox!;
  return (max.x - min.x) / 1000;
}
export const scaleFactor = (length: number) => (14 * foot) / length;

type Metric = {
  name: string;
  unit: string;
  value: (sample: RaceSample) => number;
};
export function RaceTelemetry({
  lanes,
  racers,
  playback,
  metric,
  seek,
  graph,
  setGraph,
  loopSelection,
  looping,
  scaleSpeed,
  recorded,
}: {
  lanes: Lane[];
  racers: TrackRacer[];
  playback: Playback;
  metric: boolean;
  seek: (time: number) => void;
  loopSelection: (start: number, end: number) => void;
  looping: boolean;
  scaleSpeed: boolean;
  recorded: boolean;
  graph: number;
  setGraph: (graph: number) => void;
}) {
  const subscribe = useCallback(
    (update: () => void) => playback.subscribe(update),
    [playback],
  );
  const time = useSyncExternalStore(subscribe, () => playback.time);
  const [cursor, setCursor] = useState<number>();
  const [anchor, setAnchor] = useState<number>();
  const empty = lanes.length === 0;
  const last = Math.max(0, ...lanes.map((lane) => lane.time));
  const [zoomHistory, setZoomHistory] = useState<[number, number][]>([]);
  useEffect(() => {
    if (empty) {
      setZoomHistory([]);
      setCursor(undefined);
      setAnchor(undefined);
    }
  }, [empty]);
  const windowRange = empty ? undefined : zoomHistory.at(-1);
  const [start, end] = windowRange ?? [0, last];
  const span = end - start;
  const scaled = graph === 0 && scaleSpeed;
  // Fitted objects can be shorter than a standard seven-inch derby car.
  const lengths = useMemo(() => racers.map(carLength), [racers]);
  const factors = useMemo(
    () => lengths.map((length) => (scaled ? scaleFactor(length) : 1)),
    [lengths, scaled],
  );
  const xFor = (t: number) => ((t - start) * 720) / span;
  // External scrubbing always keeps the playback markers in view.
  useEffect(() => {
    if (time < start || time > end) setZoomHistory([]);
  }, [time, start, end]);
  const metrics = useMemo<Metric[]>(
    () => [
      {
        name: "Speed",
        unit: metric ? "km/h" : "mph",
        value: (s) => s.v * (metric ? 3.6 : 2.236936),
      },
      {
        name: "Distance",
        unit: metric ? "m" : "ft",
        value: (s) => s.s / (metric ? 1 : foot),
      },
      {
        name: "Acceleration",
        unit: metric ? "m/s²" : "ft/s²",
        value: (s) => s.acceleration / (metric ? 1 : foot),
      },
      {
        name: "Air drag",
        unit: "mN",
        value: (s) => s.air * 1000,
      },
      {
        name: "Energy lost to air",
        unit: metric ? "J" : "ft·lbf",
        value: (s) => s.airLoss / (metric ? 1 : 1.355818),
      },
    ],
    [metric],
  );
  const twoCars = racers.length === 2;
  const showGap = graph === metrics.length && racers.length > 1;
  const graphMetric = metrics[graph] ?? metrics[0];
  const gapUnit = metric ? 0.001 : foot / 12;
  function gaps(distances: number[]) {
    if (twoCars) return [(distances[0] - distances[1]) / gapUnit];
    const leader = Math.max(...distances);
    return distances.map((distance) => (leader - distance) / gapUnit);
  }
  const series = useMemo(() => {
    if (!lanes.length) return [];
    const count = 240;
    const values = Array.from({ length: count + 1 }, (_, i) =>
      lanes.map((lane) => lane.at(start + (span * i) / count)),
    );
    if (!showGap)
      return lanes.map((_, lane) =>
        values.map(
          (samples) => factors[lane] * graphMetric.value(samples[lane]),
        ),
      );
    const differences = values.map((samples) =>
      gaps(samples.map((sample) => sample.s)),
    );
    return differences[0].map((_, lane) => differences.map((row) => row[lane]));
  }, [lanes, start, span, factors, showGap, graphMetric, gapUnit]);

  const { min, max, paths } = useMemo(() => {
    if (!series.length) return { min: 0, max: 1, paths: [] };
    const values = series.flat();
    const low = Math.min(...values),
      high = Math.max(...values);
    const padding = Math.max((high - low) * 0.07, 0.000001);
    const min = windowRange && low !== 0 ? low - padding : Math.min(0, low);
    const max = windowRange ? high + padding : Math.max(0, high, min + 0.00001);
    const paths = series.map((values) =>
      values
        .map(
          (v, j) =>
            `${(j * 720) / (values.length - 1)},${157 - ((v - min) * 154) / (max - min)}`,
        )
        .join(" "),
    );
    return { min, max, paths };
  }, [series, windowRange]);
  const samples = lanes.map((lane) => lane.at(time));
  const compare = !empty && twoCars ? relative(samples[0], samples[1]) : null;
  const finishTimes = lanes.map((lane) => lane.time).sort((a, b) => a - b);
  const precision = Math.min(
    8,
    Math.max(2, Math.ceil(-Math.log10((max - min) / 4)) + 1),
  );
  const cursorTime = cursor ?? time;
  const minSpan = 0.001;
  function zoom(a: number, b: number) {
    const width = Math.min(last, Math.max(minSpan, Math.abs(b - a)));
    const from = Math.max(start, Math.min(end - width, (a + b - width) / 2));
    const to = Math.min(end, from + width);
    seek(time >= from && time <= to ? time : from);
    setZoomHistory((history) => [...history, [from, to]]);
    setCursor(undefined);
    setAnchor(undefined);
  }
  function cancelDrag() {
    setCursor(undefined);
    setAnchor(undefined);
  }
  const unit = showGap
    ? metric
      ? "mm"
      : "in"
    : scaled
      ? "scale " + graphMetric.unit
      : graphMetric.unit;
  function graphValues(at: RaceSample[]) {
    if (!at.length) return [];
    return showGap
      ? gaps(at.map((s) => s.s))
      : at.map((s, i) => factors[i] * graphMetric.value(s));
  }
  const points = graphValues(samples);
  const cursorValues =
    cursor === undefined
      ? points
      : graphValues(lanes.map((lane) => lane.at(cursor)));
  const yFor = (value: number) => 157 - ((value - min) * 154) / (max - min);
  function name(index: number) {
    return racers[index].track + " · " + racers[index].name;
  }
  function zoomOut(reset = false) {
    if (looping) seek(playback.time);
    setZoomHistory((history) => (reset ? [] : history.slice(0, -1)));
    cancelDrag();
  }
  function pointer(event: React.PointerEvent<SVGSVGElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return (
      start + Math.max(0, Math.min(1, (event.clientX - left) / width)) * span
    );
  }
  return (
    <div className="race-telemetry">
      <div className="graph-tools">
        <label className="graph-choice">
          Graph{" "}
          <select
            value={showGap ? graph : metrics.indexOf(graphMetric)}
            onChange={(e) => setGraph(+e.target.value)}
          >
            {metrics.map(({ name }, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
            {racers.length > 1 && (
              <option value={metrics.length}>
                {twoCars ? "Gap between racers" : "Gap to leader"}
              </option>
            )}
          </select>
        </label>
        <p className="graph-hint">
          {empty
            ? "The graph fills in as the cars race."
            : showGap && twoCars
              ? `Positive means ${racers[0].track} leads. Negative means ${racers[1].track} leads.`
              : "Hover to inspect, click to jump, or drag to zoom and loop."}
        </p>
        <div className="race-tools">
          <button
            disabled={end - time < minSpan}
            onClick={() => zoom(time, end)}
          >
            Set start
          </button>
          <button
            disabled={time - start < minSpan}
            onClick={() => zoom(start, time)}
          >
            Set end
          </button>
          {windowRange && (
            <button
              aria-pressed={looping}
              onClick={() =>
                looping ? seek(playback.time) : loopSelection(start, end)
              }
            >
              {looping ? "Stop loop" : "Loop selection"}
            </button>
          )}
          <button
            disabled={span <= minSpan * 1.001}
            onClick={() => zoom(cursorTime - span / 4, cursorTime + span / 4)}
          >
            Zoom in
          </button>
          <button disabled={!windowRange} onClick={() => zoomOut()}>
            Zoom out
          </button>
          <button disabled={!windowRange} onClick={() => zoomOut(true)}>
            Reset zoom
          </button>
        </div>
      </div>
      <div className="graph-layout">
        <div className="graph-scale">
          {[4, 3, 2, 1, 0].map((tick) => (
            <span key={tick}>
              {empty
                ? tick === 4
                  ? unit
                  : ""
                : `${(min + ((max - min) * tick) / 4).toFixed(precision)} ${unit}`}
            </span>
          ))}
        </div>
        <div className="graph-plot">
          <div className="graph-surface">
            <svg
              className="race-graph"
              aria-disabled={empty}
              viewBox="0 0 720 160"
              preserveAspectRatio="none"
              role="img"
              aria-label={
                empty
                  ? `Race graph. ${showGap ? "Gap" : graphMetric.name} in ${unit}. No race data yet.`
                  : `Race graph. ${scaled ? "Scale speed" : showGap ? "Gap" : graphMetric.name} in ${unit} from ${start.toFixed(3)} to ${end.toFixed(3)} seconds. Click to seek or drag to zoom.`
              }
              onPointerDown={(e) => {
                if (empty || !e.isPrimary || e.button !== 0) return;
                seek(playback.time);
                e.currentTarget.setPointerCapture(e.pointerId);
                setAnchor(pointer(e));
                setCursor(pointer(e));
              }}
              onPointerMove={(e) => {
                if (!empty && e.isPrimary) setCursor(pointer(e));
              }}
              onPointerLeave={() => {
                if (anchor === undefined) setCursor(undefined);
              }}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={cancelDrag}
              onPointerUp={(e) => {
                if (
                  anchor === undefined ||
                  !e.currentTarget.hasPointerCapture(e.pointerId)
                )
                  return;
                const target = pointer(e);
                if (
                  (Math.abs(target - anchor) *
                    e.currentTarget.getBoundingClientRect().width) /
                    span <
                  5
                ) {
                  seek(target);
                  cancelDrag();
                } else zoom(anchor, target);
              }}
            >
              {[3, 41.5, 80, 118.5, 157].map((y) => (
                <line key={y} x2="720" y1={y} y2={y} stroke="#2c3949" />
              ))}
              {!empty && (
                <>
                  {" "}
                  <g
                    className="graph-traces"
                    style={{
                      clipPath: recorded
                        ? "none"
                        : `inset(0 ${100 - Math.max(0, Math.min(1, (time - start) / span)) * 100}% 0 0)`,
                    }}
                  >
                    {paths.map((path, i) => (
                      <polyline
                        key={i}
                        fill="none"
                        stroke={trackPaint[racers[i].track]}
                        strokeWidth="2"
                        points={path}
                      />
                    ))}
                  </g>
                  <line
                    className="graph-focus"
                    y2="160"
                    stroke="#eff4fa"
                    x1={xFor(cursorTime)}
                    x2={xFor(cursorTime)}
                    strokeDasharray={cursor === undefined ? undefined : "4 3"}
                  />
                  {anchor !== undefined && cursor !== undefined && (
                    <rect
                      x={xFor(Math.min(anchor, cursor))}
                      width={Math.abs(xFor(cursor) - xFor(anchor))}
                      height="160"
                      fill="#78e3e3"
                      fillOpacity="0.22"
                      stroke="#78e3e3"
                    />
                  )}
                </>
              )}
            </svg>
            {points.map((v, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="graph-point"
                style={{
                  left: xFor(time) / 7.2 + "%",
                  top: yFor(v) / 1.6 + "%",
                  backgroundColor: trackPaint[racers[i].track],
                }}
              />
            ))}
          </div>
          <div className="graph-time">
            <span>{start.toFixed(3)} s</span>
            <span>Replay time</span>
            <span>{empty ? "Finish" : end.toFixed(3) + " s"}</span>
          </div>
        </div>
      </div>
      {!empty && (
        <>
          {" "}
          <div className="graph-readout">
            <span>
              {cursor === undefined ? "Replay" : "Preview"} ·{" "}
              {cursorTime.toFixed(3)} s
            </span>
            {cursorValues.map((value, i) => (
              <strong key={i} style={{ color: trackPaint[racers[i].track] }}>
                {showGap && twoCars ? name(0) + " minus " + name(1) : name(i)}{" "}
                {value.toFixed(Math.max(3, precision))} {unit}
              </strong>
            ))}
          </div>
          {scaled && (
            <div className="scale-note">
              <strong>
                How fast would a {metric ? "4.27 m" : "14 ft"} car have to go to
                cover the same number of car lengths each second?
              </strong>
              <p>
                {metric
                  ? "A 17.78 cm derby car at 16 km/h matches a full-size car at 384 km/h."
                  : "A 7-inch derby car at 10 mph matches a full-size car at 240 mph."}{" "}
                Each car’s scale speed uses its own length.
              </p>
            </div>
          )}
          <table>
            <caption>Measurements at replay time · {time.toFixed(3)} s</caption>
            <thead>
              <tr>
                <th scope="col">Measurement</th>
                {racers.map(({ track, name }) => (
                  <th key={track} scope="col">
                    <span style={{ color: trackPaint[track] }}>
                      {track} Track
                    </span>{" "}
                    · {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.name}>
                  <th scope="row">{m.name}</th>
                  {samples.map((s, i) => (
                    <td key={i}>
                      {m.value(s).toFixed(2)} {m.unit}
                      {m.name === "Distance" && s.s > finish + 0.00001 && (
                        <small className="rollout">
                          {" "}
                          ·{" "}
                          {(
                            (s.s - finish) *
                            (metric ? 100 : 12 / foot)
                          ).toFixed(2)}{" "}
                          {metric ? "cm" : "in"} past finish
                        </small>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              {scaled && (
                <>
                  <tr>
                    <th scope="row">Car lengths per second</th>
                    {samples.map((sample, i) => (
                      <td key={i}>{(sample.v / lengths[i]).toFixed(2)}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Scale speed</th>
                    {samples.map((sample, i) => (
                      <td key={i}>
                        {speedText(sample.v * factors[i], metric)}
                      </td>
                    ))}
                  </tr>
                </>
              )}
              <tr>
                <th scope="row">Finish time</th>
                {lanes.map((lane, i) => (
                  <td key={i}>
                    {time >= lane.time ? lane.time.toFixed(3) + " s" : "Racing"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          {compare && (
            <p>
              {Math.abs(compare.gap) < 0.0001
                ? "The noses are level."
                : `${racers[compare.gap > 0 ? 0 : 1].track} Track is ${(Math.abs(compare.gap) * (metric ? 100 : 12 / foot)).toFixed(1)} ${metric ? "cm" : "in"} ahead.`}{" "}
              {Math.abs(compare.speed) < 0.001
                ? "Both are moving at the same speed."
                : `${racers[compare.speed > 0 ? 0 : 1].track} Track is moving ${speedText(Math.abs(compare.speed), metric)} faster.`}{" "}
              {Math.abs(compare.gap * compare.speed) > 0.000001 &&
              time < finishTimes[0]
                ? compare.gap * compare.speed < 0
                  ? "The trailing car is catching up."
                  : "The gap is growing."
                : ""}
            </p>
          )}
          {lanes.length > 1 && (recorded || time >= finishTimes[1]) && (
            <p>
              First to second ·{" "}
              {((finishTimes[1] - finishTimes[0]) * 1000).toFixed(2)} ms
            </p>
          )}
        </>
      )}
    </div>
  );
}
