import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { entrants, customCar, type Entry } from "../lib/garage";
import { simulation } from "../lib/simulation";
import type { Result } from "../lib/types";
import { PressureLegend, PressureSlice } from "./PressureSlice";
import { parse } from "../lib/model";
import {
  defaults,
  type Tuning,
  airDrag,
  finish,
  foot,
  slope,
  flat,
  resistance,
  type Lane,
} from "../lib/race";
import { pitch, drop } from "../lib/racePhysics";
import { raceScene, type RaceCamera, type TrackSide } from "../lib/raceScene";
import {
  trackNames,
  trackPaint,
  type TrackName,
  type TrackRacer,
} from "../lib/raceTracks";
import { recordRace } from "../lib/recordRace";
import { Playback } from "../lib/playback";
import {
  RaceTelemetry,
  speedText,
  carLength,
  scaleFactor,
} from "./RaceTelemetry";
import { Shadow } from "./Lesson";
import { loadLineup, saveLineup } from "../lib/raceLineup";
import { CarTuning, axleGeometry, setupText } from "./CarTuning";
import { raceLesson, raceChange } from "../lib/raceSummary";
import "./race.css";

export type RaceRequest = { entries: Entry[]; speeds: number[] };

const shapeObservations: Record<string, string> = {
  Parachute:
    "The open bowl faces the oncoming air. Turn on Surface pressure at the start of the flat and compare the inside of the bowl with the other racer's nose.",
  "Uncut block":
    "The block presents a broad, flat face to the air. In the wind tunnel, compare its front shadow with a lower design.",
  Wedge:
    "The wedge starts with a low nose and rises toward the rear. In the wind tunnel, look at how much of that ramp faces the incoming air.",
  "Curved racer":
    "The curved racer gives the air a smoother path around its fenders. In the wind tunnel, look for the path the air takes past the wheels.",
  "Dream car":
    "Look at the dream car's enclosed body and the spaces around its wheels. Compare where the air has to turn around the two racers.",
  "Kit racer":
    "The kit racer has exposed wheels. In the wind tunnel, look for disturbed air around and behind each wheel.",
  Sneaker:
    "The low toe is only part of the shape the wind meets. Look at how far the heel sticks up behind it.",
  "Rubber duck":
    "Look past the duck's pointy beak to its wide belly. In the wind tunnel, compare the whole front shadow with the other racer.",
  "Sprinkle donut":
    "The race donut lies flat with its hole pointing up. In the wind tunnel, turn the hole toward the wind and see how the airflow changes.",
  "Beach ball":
    "The ball has a rounded nose and a wide middle. Use the side view in the wind tunnel to look for slow air behind it.",
};

function shapeObservation(winner: Entry, runnerUp: Entry) {
  const match = [runnerUp, winner].find(
    (entry) => entry.builtIn && Object.hasOwn(shapeObservations, entry.name),
  );
  return match && shapeObservations[match.name];
}

const cameras: RaceCamera[] = [
  "Chase",
  "Trackside",
  "Grandstand",
  "Photo finish",
];
const trackSides: TrackSide[] = ["left", "right"];
const laneSides: TrackSide[] = ["right", "left"];
const rates = [0.125, 0.25, 0.5, 1, 2];
const rateLabels = ["⅛×", "¼×", "½×", "1×", "2×"];

function Track({
  entries,
  lanes,
  playback,
  camera,
  side,
  flow,
  overlay,
  tipped,
}: {
  entries: TrackRacer[];
  tipped: boolean[];
  lanes: Lane[];
  playback: Playback;
  camera: RaceCamera;
  side: TrackSide;
  flow: (Result | null)[];
  overlay: { airflow: boolean; pressure: boolean; lane: string };
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof raceScene>>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    try {
      scene.current = raceScene(host.current!, entries);
      fail(false);
    } catch {
      fail(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [entries]);
  useEffect(() => {
    scene.current?.loadOverlay(flow);
  }, [flow, entries]);
  useEffect(
    () =>
      playback.subscribe((t, seeking) => {
        scene.current?.setOverlay({
          ...overlay,
          speeds: lanes.map((l) => l.at(t).v),
        });
        scene.current?.draw(
          lanes.length ? lanes.map((l) => l.position(t)) : entries.map(() => 0),
          camera,
          !seeking,
          side,
          tipped,
        );
      }),
    [entries, lanes, playback, camera, side, flow, overlay, tipped],
  );
  return (
    <div className="track-window" ref={host}>
      {failed && (
        <p>
          3D view unavailable. Follow the race using the timers and telemetry.
        </p>
      )}
    </div>
  );
}

const emptyFlow: (Result | null)[] = [];

function VideoButton({
  label,
  path,
  onClick,
  disabled,
}: {
  label: string;
  path: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      className="video-button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
type Phase = "ready" | "loading" | "countdown" | "running" | "done";
export function Race({
  uploads,
  active,
  request,
}: {
  uploads: File[];
  active: boolean;
  request: RaceRequest | null;
}) {
  const [options, setOptions] = useState(entrants);
  const builtins = useRef(options).current;
  const [ids, pick] = useState<Partial<Record<TrackName, number>>>({
    Red: 0,
    Blue: 4,
  });
  const selected = useMemo(
    () =>
      trackNames.flatMap((track) => {
        const id = ids[track];
        return id === undefined ? [] : [{ ...options[id], track }];
      }),
    [options, ids],
  );
  const [settings, setSettings] = useState<Partial<Record<TrackName, Tuning>>>(
    {},
  );
  const tuning = (track: TrackName) => settings[track] ?? defaults;
  const canRace = selected.some(({ track }) => tuning(track).balance >= 0);
  const tipped = useMemo(
    () =>
      selected.map(({ track }) => (settings[track] ?? defaults).balance < 0),
    [selected, settings],
  );
  const lineupState = useRef({ ids, options, request });
  const lineupTouched = useRef(false);
  lineupState.current = { ids, options, request };
  const [lineupLoaded, setLineupLoaded] = useState(false);
  const [lineupMessage, setLineupMessage] = useState("");
  useEffect(() => {
    let active = true;
    let restoreFailed = false;
    const initial = lineupState.current;
    if (initial.request) {
      setLineupLoaded(true);
      return;
    }
    void loadLineup(builtins)
      .then((saved) => {
        const current = lineupState.current;
        if (
          !active ||
          !saved?.length ||
          lineupTouched.current ||
          current.ids !== initial.ids ||
          current.options !== initial.options ||
          current.request
        )
          return;
        const restored = [...initial.options];
        const choices: Partial<Record<TrackName, number>> = {};
        setSettings(
          Object.fromEntries(saved.map((car) => [car.track, car.tuning])),
        );
        saved.forEach(({ track, tuning: _tuning, ...entry }) => {
          let index = restored.findIndex((item) => item.model === entry.model);
          if (index < 0) index = restored.push(entry) - 1;
          choices[track] = index;
        });
        setOptions(restored);
        pick(choices);
      })
      .catch(() => {
        restoreFailed = true;
        if (active)
          setLineupMessage(
            "The saved lineup could not be restored. Keep this page open while you race, then try refreshing.",
          );
      })
      .finally(() => {
        if (active && !restoreFailed) setLineupLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!lineupLoaded) return;
    let active = true;
    void saveLineup(selected, builtins, settings)
      .then(() => {
        if (active) setLineupMessage("");
      })
      .catch(() => {
        if (active)
          setLineupMessage(
            "The lineup could not be saved in this browser. Keep this page open while you race.",
          );
      });
    return () => {
      active = false;
    };
  }, [lineupLoaded, selected, builtins, settings]);
  const freeTracks = trackNames.filter((track) => ids[track] === undefined);
  const nextTrack =
    freeTracks.includes("Blue") && selected.length === 1
      ? "Blue"
      : freeTracks[0];
  const sideLabels =
    selected.length === 1
      ? { left: "Left side", right: "Right side" }
      : {
          left: selected.at(-1)!.track + " Track",
          right: selected[0].track + " Track",
        };
  const [phase, setPhase] = useState<Phase>("ready");
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [playback] = useState(() => new Playback());
  const [camera, selectCamera] = useState<RaceCamera>("Chase");
  const [cameraSides, setCameraSides] = useState<
    Record<Exclude<RaceCamera, "Photo finish">, TrackSide>
  >({ Chase: "right", Trackside: "left", Grandstand: "right" });
  const side = camera === "Photo finish" ? "left" : cameraSides[camera];
  const [metric, setMetric] = useState(false);
  const [scaleSpeed, setScaleSpeed] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const speedFactors = useMemo(
    () => selected.map((car) => (scaleSpeed ? scaleFactor(carLength(car)) : 1)),
    [selected, scaleSpeed],
  );
  const loopFromFinish = useRef(false);
  const [loop, setLoop] = useState<[number, number]>();
  const [graph, setGraph] = useState(0);
  const [referenceDrag, setReferenceDrag] = useState<number[]>([]);
  const [previousRace, setPreviousRace] = useState<
    {
      track: TrackName;
      name: string;
      model: Entry["model"];
      tuning: Tuning;
      time: number;
      drag: number;
    }[]
  >([]);
  const grid = useRef<HTMLDivElement>(null);
  const racePanel = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [count, countdown] = useState(3);
  const [complete, setComplete] = useState(false);
  const [rate, setRate] = useState(1);
  const [paused, pause] = useState(false);
  const [airflow, setAirflow] = useState(false);
  const [pressure, setPressure] = useState(false);
  const [overlayLane, setOverlayLane] = useState("all");
  const [showSlice, setShowSlice] = useState(false);
  const slicePanel = useRef<HTMLElement>(null);
  const revealSlices = useRef(false);
  const [overlayTime, setOverlayTime] = useState(0);
  const [flowResult, setFlow] = useState<{
    racers: TrackRacer[];
    data: (Result | null)[];
  }>();
  const compareButton = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const [flowAttempt, retryFlow] = useState(0);
  const [reading, read] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const flow = flowResult?.racers === selected ? flowResult.data : emptyFlow;
  const visibleTrack = selected.some((entry) => entry.track === overlayLane)
    ? overlayLane
    : "all";
  const overlay = useMemo(
    () => ({ airflow, pressure, lane: visibleTrack }),
    [airflow, pressure, visibleTrack],
  );
  const lineupLocked = reading || phase !== "ready";
  const standings = lanes
    .map((lane, i) => ({ lane, i }))
    .filter(({ lane }) => !lane.failed)
    .sort((a, b) => a.lane.time - b.lane.time);
  const finishers = useMemo(() => lanes.filter((l) => !l.failed), [lanes]);
  const racingCars = useMemo(
    () => selected.filter((_, i) => !lanes[i]?.failed),
    [selected, lanes],
  );
  const winner = standings[0]?.i ?? 0;
  const runnerUp = standings[1]?.i;
  const first = standings[0]?.lane.time ?? 0;
  const last = standings.at(-1)?.lane.time ?? 0;
  const photo = phase === "done";
  const runner = runnerUp === undefined ? undefined : lanes[runnerUp];
  const tie = !!runner && first.toFixed(3) === runner.time.toFixed(3);
  const narrow = !!runner && !tie && runner.time - first < 0.001;
  const winnerSetup = tuning(selected[winner].track);
  const otherSetup =
    runnerUp === undefined ? winnerSetup : tuning(selected[runnerUp].track);
  const differentSetup =
    winnerSetup.balance !== otherSetup.balance ||
    winnerSetup.ounces !== otherSetup.ounces;
  const lesson =
    photo && runnerUp !== undefined
      ? raceLesson(
          selected[winner],
          selected[runnerUp],
          winnerSetup,
          otherSetup,
          axleGeometry(selected[winner].model).wheelbase !==
            axleGeometry(selected[runnerUp].model).wheelbase,
        )
      : undefined;
  const observation =
    photo &&
    runnerUp !== undefined &&
    selected[winner].model !== selected[runnerUp].model
      ? shapeObservation(selected[winner], selected[runnerUp])
      : undefined;
  const gap = runner ? Math.max(0, finish - runner.position(first)) : 0;
  const firstFinishSpeed = lanes[winner]?.at(first).v;
  const runnerSpeed = runner?.at(first).v;
  const changedCars = photo
    ? selected.flatMap((entry, i) => {
        const previous = previousRace.find((car) => car.track === entry.track);
        const now = tuning(entry.track);
        return previous &&
          !lanes[i].failed &&
          (previous.model !== entry.model ||
            previous.tuning.ounces !== now.ounces ||
            previous.tuning.balance !== now.balance)
          ? [
              {
                entry,
                previous,
                time: lanes[i].time,
                drag: referenceDrag[i],
                changes: [
                  previous.model !== entry.model &&
                    "changed from " + previous.name + " to " + entry.name,
                  previous.tuning.ounces !== now.ounces &&
                    "changed weight from " +
                      previous.tuning.ounces.toFixed(1) +
                      " to " +
                      now.ounces.toFixed(1) +
                      " oz",
                  previous.tuning.balance !== now.balance &&
                    "moved the balance point " +
                      (now.balance > previous.tuning.balance
                        ? "forward"
                        : "back"),
                ].filter(Boolean),
              },
            ]
          : [];
      })
    : [];
  function shadowLabel({ name, model }: Pick<Entry, "name" | "model">) {
    const { min, max } = model.geometry.boundingBox!;
    return `Front shadow of ${name}, ${(max.y - min.y).toFixed(1)} millimeters wide and ${(max.z - min.z).toFixed(1)} millimeters tall.`;
  }
  const shadowScale = Math.min(
    4,
    ...[...selected, ...changedCars.map((c) => c.previous)].map(({ model }) => {
      const bounds = model.geometry.boundingBox!;
      return Math.min(
        300 / Math.max(1, bounds.max.y - bounds.min.y),
        130 / Math.max(1, bounds.max.z - bounds.min.z),
      );
    }),
  );

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!active) {
      if (phase === "running") {
        pause(true);
        setLoop(undefined);
      }
      if (phase === "countdown" || phase === "loading") reset();
    }
  }, [active, phase]);
  function rememberRace() {
    if (!lanes.length || (phase !== "done" && phase !== "running")) return;
    setPreviousRace(
      selected
        .map(({ track, name, model }, i) => ({
          tuning: tuning(track),
          track,
          name,
          model,
          time: lanes[i].time,
          drag: referenceDrag[i],
        }))
        .filter((_, i) => !lanes[i].failed),
    );
  }
  async function newRace() {
    reset();
    setRate(1);
    if (document.fullscreenElement === stage.current && stage.current) {
      await document.exitFullscreen();
    }
    requestAnimationFrame(() => {
      grid.current?.querySelector("select")?.focus({ preventScroll: true });
      racePanel.current?.scrollIntoView({ block: "start" });
    });
  }
  function reset() {
    lineupTouched.current = true;
    rememberRace();
    abort.current?.abort();
    abort.current = null;
    pause(false);
    setLoop(undefined);
    playback.stop();
    playback.seek(0);
    setLanes([]);
    setRecorded(false);
    setGraph(0);
    setPhase("ready");
    setMessage("");
  }
  function placeCars(carIds: number[]) {
    const slots = [...selected.map(({ track }) => track), ...freeTracks];
    pick({
      ...ids,
      ...Object.fromEntries(
        slots.slice(0, carIds.length).map((track, i) => [track, carIds[i]]),
      ),
    });
  }
  const lastRequest = useRef<RaceRequest | null>(null);
  const [carriedTuning, setCarriedTuning] = useState(false);
  const hasCustomTuning = selected.some(({ track }) => {
    const value = tuning(track);
    return (
      value.ounces !== defaults.ounces || value.balance !== defaults.balance
    );
  });
  useEffect(() => {
    if (!active || !request || request === lastRequest.current || lineupLocked)
      return;
    lastRequest.current = request;
    reset();
    const entries = [...options];
    const next = request.entries.map((entry) => {
      const existing = entries.findIndex(
        (other) => other.model === entry.model,
      );
      if (existing >= 0) return existing;
      entries.push(entry);
      return entries.length - 1;
    });
    setOptions(entries);
    if (next.length > 1) {
      const tracks = next.length === 2 ? ["Red", "Blue"] : trackNames;
      const nextIds = Object.fromEntries(next.map((id, i) => [tracks[i], id]));
      pick(nextIds);
      setSettings(
        Object.fromEntries(
          Object.entries(settings).filter(([track]) => track in nextIds),
        ),
      );
    } else placeCars(next);
    setCarriedTuning(next.length > 1 && hasCustomTuning);
  }, [active, request, lineupLocked]);

  const needFlow = airflow || pressure;
  const preparing = selected[flow.length];
  const missing = selected.filter(
    (_, i) =>
      (airflow && !flow[i]?.streamlines?.length) ||
      (pressure && !flow[i]?.pressure),
  );
  const flowStatus = preparing
    ? `Preparing airflow for ${preparing.track} Track · car ${flow.length + 1} of ${selected.length}`
    : missing.length
      ? `Overlay data unavailable for ${missing.map((e) => e.track).join(", ")}.`
      : "";
  useEffect(() => {
    setFlow(undefined);
    if (!active || !needFlow || !selected.length) return;
    const job = new AbortController();

    void (async () => {
      const results: (Result | null)[] = [];
      for (const entry of selected) {
        try {
          results.push(
            await simulation.simulate(
              {
                model: entry.model,
                units: "mm",
                rotation: { x: 0, y: 0, z: 0 },
                speed: "1",
                density: "1.225",
                flow: true,
                replay: false,
              },
              job.signal,
            ),
          );
        } catch {
          results.push(null);
        }
        if (job.signal.aborted) return;
        setFlow({ racers: selected, data: [...results] });
      }
    })();
    return () => job.abort();
  }, [active, needFlow, selected, flowAttempt]);
  useEffect(() => {
    if (!pressure || !showSlice) return;
    let previous = -Infinity;
    return playback.subscribe((time, seeking) => {
      if (
        seeking ||
        Math.abs(time - previous) > 0.1 ||
        time === 0 ||
        time === playback.duration
      ) {
        setOverlayTime(time);
        previous = time;
      }
    });
  }, [pressure, showSlice, playback]);

  useEffect(() => {
    if (
      revealSlices.current &&
      showSlice &&
      pressure &&
      !preparing &&
      slicePanel.current
    ) {
      slicePanel.current.scrollIntoView({ block: "nearest" });
      revealSlices.current = false;
    }
  }, [showSlice, pressure, preparing, fullscreen]);

  async function load(files: File[]) {
    if (!files.length || lineupLocked) return;
    read(true);
    const added: Entry[] = [];
    const failures: string[] = [];
    for (const file of files) {
      try {
        if (
          !file.name.toLowerCase().endsWith(".stl") ||
          file.size > 25 * 1024 ** 2
        )
          throw Error("Choose an STL up to 25 MB.");
        const data = await file.arrayBuffer();
        let raw;
        try {
          raw = parse(data, file.name);
        } catch {
          throw Error(
            "Could not read the model. Export it again as an STL and retry.",
          );
        }
        if (!Number.isFinite(raw.size) || raw.size <= 0)
          throw Error("Check the shape of the STL.");
        const model = customCar(raw, complete);
        if (model.file.size > 25 * 1024 ** 2)
          throw Error("Simplify the STL to leave room for the wheels.");
        added.push({
          model,
          name: file.name.replace(/\.stl$/i, ""),
          mounted: !complete,
        });
      } catch (e) {
        failures.push(
          file.name +
            " — " +
            (e instanceof Error ? e.message : "Could not load"),
        );
      }
    }
    if (added.length) {
      reset();
      setOptions([...options, ...added]);
      placeCars(added.map((_, i) => options.length + i));
    }
    setMessage(failures.join(" "));
    read(false);
  }
  async function race() {
    if (lineupLocked || !canRace) return;
    setCarriedTuning(false);
    lineupTouched.current = true;
    const job = (abort.current = new AbortController());
    setMessage("");
    playback.seek(0);
    pause(false);
    setPhase("loading");
    requestAnimationFrame(() => {
      stage.current?.focus({ preventScroll: true });
      stage.current?.scrollIntoView({ block: "start" });
      stage.current?.scrollTo(0, 0);
    });
    const timeout = setTimeout(
      () => job.abort(),
      Math.max(30000, selected.length * 15000),
    );
    try {
      const drag = [];
      for (const [index, entry] of selected.entries()) {
        setProgress(
          `Estimating drag for ${entry.track} Track · car ${index + 1} of ${selected.length}`,
        );
        drag.push(entry.drag ?? (await resistance(entry.model, job.signal)));
      }
      setProgress("Calculating finish times…");
      const data = await recordRace(
        drag.map((d, i) => ({
          drag: d,
          tuning: tuning(selected[i].track),
          ...axleGeometry(selected[i].model),
        })),
        job.signal,
      );
      if (job.signal.aborted) throw Error();
      playback.duration = Math.max(...data.map((l) => l.time));
      setReferenceDrag(drag.map((d) => airDrag(d, 4) * 1000));
      setRecorded(false);
      setLanes(data);
      countdown(3);
      setPhase("countdown");
    } catch (e) {
      if (job !== abort.current) return;
      setPhase("ready");
      setMessage(
        job.signal.aborted
          ? "Race setup timed out. Try again."
          : e instanceof Error
            ? e.message
            : "Race unavailable.",
      );
    } finally {
      clearTimeout(timeout);
      if (abort.current === job) abort.current = null;
    }
  }
  useEffect(() => {
    if (phase !== "countdown") return;
    const timer = setTimeout(() => {
      if (count === 1) setPhase("running");
      else countdown(count - 1);
    }, 600);
    return () => clearTimeout(timer);
  }, [count, phase]);
  useEffect(() => {
    playback.rate = rate;
    if (phase !== "running" || paused || !active) return;
    playback.play(() => {
      setRecorded(true);
      setPhase("done");
    }, loop);
    return () => playback.stop();
  }, [playback, phase, paused, rate, active, loop]);
  useEffect(() => {
    if (!active) return;
    return playback.subscribe((time) => {
      if (readout.current) readout.current.textContent = time.toFixed(3) + " s";
      if (slider.current) slider.current.value = String(time);
      hud.current?.querySelectorAll(".timers > div").forEach((el, i) => {
        const lane = lanes[i];
        const distance = lane?.position(time) ?? 0;
        const remaining =
          Math.max(0, finish - distance) * (metric ? 100 : 12 / foot);
        el.querySelector("b")!.textContent = lane?.failed
          ? "DNF"
          : lane && time >= lane.time
            ? lane.time.toFixed(3) + (lanes.length > 2 ? " s" : " s · Finished")
            : lane && time >= first
              ? (remaining < 0.01 ? "<0.01" : remaining.toFixed(2)) +
                (metric ? " cm left" : " in left")
              : time.toFixed(3) + " s";
        el.querySelector("small")!.textContent =
          lane?.failed ??
          speedText((lane?.at(time).v ?? 0) * speedFactors[i], metric) +
            (scaleSpeed
              ? " (scale) · " +
                speedText(lane?.at(time).v ?? 0, metric) +
                " actual"
              : "") +
            (lanes.length > 2 && lane && time >= lane.time
              ? " · Finished"
              : "");
        el.querySelector("i")!.style.width =
          Math.min(100, (100 * distance) / finish) + "%";
      });
    });
  }, [active, playback, lanes, first, metric, speedFactors, scaleSpeed]);
  useEffect(() => {
    const change = () =>
      setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  const playing = phase === "running" && !paused;
  const available =
    !!lanes.length && phase !== "loading" && phase !== "countdown";
  function seek(time: number) {
    if (loop && loopFromFinish.current) setPhase("done");
    setLoop(undefined);
    playback.stop();
    pause(true);
    playback.seek(time);
  }
  function loopSelection(start: number, end: number) {
    loopFromFinish.current = phase === "done";
    playback.seek(start);
    setLoop([start, end]);
    pause(false);
    setPhase("running");
    requestAnimationFrame(() => {
      stage.current?.scrollIntoView({ block: "start" });
      stage.current?.scrollTo(0, 0);
    });
  }
  function play() {
    if (phase === "ready") {
      void race();
      return;
    }
    if (!available) return;
    setLoop(undefined);
    if (playback.time >= last) playback.seek(0);
    pause(false);
    setPhase("running");
  }
  const events = lanes.length
    ? [
        { name: "Starting gate", time: 0 },
        {
          name: "Curved transition",
          time: Math.min(...finishers.map((l) => l.timeAt(slope + l.noseToCG))),
        },
        {
          name: "Flat section",
          time: Math.min(...finishers.map((l) => l.timeAt(flat + l.noseToCG))),
        },
        ...lanes.flatMap((lane, i) =>
          lane.failed
            ? []
            : [
                {
                  name: `${selected[i].track} Track peak speed`,
                  time: lane.peak.t,
                },
                { name: `${selected[i].track} Track finish`, time: lane.time },
              ],
        ),
      ]
    : [];
  function shortcuts(e: React.KeyboardEvent) {
    if (
      (!available && phase !== "ready") ||
      (e.target as HTMLElement).closest("button,input,select,a,summary")
    )
      return;
    if (e.key === " ") {
      e.preventDefault();
      if (phase === "running" && !paused) seek(playback.time);
      else play();
    } else if (available && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      seek(
        playback.time +
          (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 2 : 1 / 60),
      );
    }
  }

  if (!active) return null;
  const queued =
    lineupLocked && request && request !== lastRequest.current
      ? request.entries.map((e) => e.name).join(" + ")
      : "";
  const tunnel = lastRequest.current;
  const tunnelSpeeds = tunnel
    ? [
        ...new Set(
          tunnel.speeds.filter((_, i) =>
            selected.some((car) => car.model === tunnel.entries[i].model),
          ),
        ),
      ]
    : [];
  const parachute = selected.some(
    (e) =>
      (visibleTrack === "all" || visibleTrack === e.track) &&
      e.mounted &&
      e.model.demo &&
      e.name === "Parachute",
  );
  return (
    <section ref={racePanel} className="race" onKeyDown={shortcuts}>
      <div className="race-title">
        <div>
          <h2>Race Simulator</h2>
        </div>
        <span>
          {metric
            ? finish.toFixed(2) + " m race · " + drop.toFixed(2) + " m drop"
            : "28 ft 4 in race · " +
              ((drop * 12) / foot).toFixed(1) +
              " in drop"}{" "}
          · {((pitch * 180) / Math.PI).toFixed(1)}° start
        </span>
      </div>
      <div className="race-setup">
        <p>
          Drag the balance marker toward the rear (left) or front (right).
          Distances start at the rear axle.
        </p>
        <button
          className="tool"
          disabled={lineupLocked || !nextTrack}
          onClick={() => {
            if (!nextTrack) return;
            reset();
            const unused = options.findIndex(
              (_, id) => !Object.values(ids).includes(id),
            );
            pick({ ...ids, [nextTrack]: Math.max(0, unused) });
          }}
        >
          Add a car
        </button>
      </div>
      {lineupMessage && <p role="status">{lineupMessage}</p>}
      <div
        className="race-stage"
        role="region"
        ref={stage}
        tabIndex={0}
        aria-label="Race playback. Space plays or pauses. Left and right step. Hold Shift to seek two seconds."
      >
        {fullscreen && (
          <small className="balance-key">
            Balance · Rear on the left, front on the right · Distance from rear
            axle
          </small>
        )}
        {carriedTuning && hasCustomTuning && !lineupLocked && (
          <div className="race-tools tuning-notice">
            <span role="status">
              These lanes kept their previous weight and balance settings.
            </span>
            <button
              onClick={() => {
                setSettings({});
                setCarriedTuning(false);
              }}
            >
              Set all to 5 oz{metric && " (141.7 g)"} and center
            </button>
            <button onClick={() => setCarriedTuning(false)}>
              Keep settings
            </button>
          </div>
        )}
        <div className="starting-grid" aria-disabled={lineupLocked} ref={grid}>
          {selected.map((entry) => {
            const { track } = entry;
            return (
              <div
                className="driver"
                key={track}
                style={{ "--lane": trackPaint[track] } as CSSProperties}
              >
                <label>
                  <span>{track} Track</span>
                  <select
                    aria-label={track + " Track"}
                    value={ids[track]}
                    disabled={lineupLocked}
                    onChange={(e) => {
                      reset();
                      pick({ ...ids, [track]: +e.target.value });
                    }}
                  >
                    {["Derby cars", "On wheels", "My STLs"].map((group, k) => {
                      const start = [0, 5, 10][k],
                        end = [5, 10, options.length][k];
                      return end > start ? (
                        <optgroup key={group} label={group}>
                          {options.slice(start, end).map((o, j) => (
                            <option key={j} value={j + start}>
                              {o.name}
                              {k === 2 ? " · " + (j + 1) : ""}
                            </option>
                          ))}
                        </optgroup>
                      ) : null;
                    })}
                  </select>
                </label>
                <CarTuning
                  entry={entry}
                  value={tuning(track)}
                  locked={lineupLocked}
                  metric={metric}
                  change={(value) => {
                    lineupTouched.current = true;
                    setSettings({ ...settings, [track]: value });
                  }}
                />

                {selected.length > 1 && (
                  <button
                    className="remove-car"
                    title={`Remove car from ${track} Track`}
                    aria-label={`Remove car from ${track} Track`}
                    disabled={lineupLocked}
                    onClick={() => {
                      reset();
                      const next = { ...ids };
                      delete next[track];
                      setSettings({ ...settings, [track]: undefined });
                      pick(next);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="camera-bar">
          <div className="race-tools" role="group" aria-label="Camera">
            {cameras.map((value) => (
              <button
                key={value}
                aria-pressed={camera === value}
                onClick={() => selectCamera(value)}
              >
                {value}
              </button>
            ))}
          </div>
          {lineupLocked && (
            <small className="unlock-hint" role="status">
              {queued
                ? "New Race loads " + queued
                : "New Race unlocks the cars"}
            </small>
          )}
          {camera !== "Photo finish" && (
            <div className="race-tools" role="group" aria-label="Track side">
              <span>View from</span>
              {(selected.length === 1 ? trackSides : laneSides).map((value) => (
                <button
                  key={value}
                  aria-pressed={side === value}
                  onClick={() =>
                    setCameraSides((sides) => ({
                      ...sides,
                      [camera]: value,
                    }))
                  }
                >
                  {sideLabels[value]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div role="status">
          {reading
            ? "Fitting models…"
            : phase === "loading" && (
                <span className="race-announcement">{progress}</span>
              )}
          {photo && (
            <span className="race-announcement">
              {tie
                ? "Simulated tie"
                : "Simulated finish for " +
                  selected[winner].track +
                  " Track, " +
                  selected[winner].name}
              {" at " +
                first.toFixed(3) +
                " seconds. We haven’t checked these drag estimates against a real race."}
            </span>
          )}
        </div>
        {message && <p role="alert">{message}</p>}
        <div className="track-wrap" ref={hud}>
          <Track
            entries={selected}
            tipped={tipped}
            lanes={lanes}
            playback={playback}
            camera={camera}
            side={side}
            flow={flow}
            overlay={overlay}
          />

          <div className="race-hud">
            <span>
              {phase === "ready"
                ? "Starting gate"
                : phase === "loading"
                  ? progress
                  : phase === "countdown"
                    ? "Get ready"
                    : photo
                      ? "Race recorded · " +
                        (tie
                          ? "Photo tie!"
                          : runner
                            ? selected[winner].track +
                              " wins · " +
                              selected[winner].name
                            : first.toFixed(3) + " s")
                      : paused
                        ? "Paused"
                        : loop
                          ? "Looping"
                          : rate < 1
                            ? "Slow motion"
                            : "Live"}
            </span>
            <b aria-label="Elapsed time" ref={readout}>
              0.000 s
            </b>
          </div>
          {document.fullscreenEnabled && (
            <button
              className="tool fullscreen-toggle"
              aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              onClick={() => {
                const action = fullscreen
                  ? document.exitFullscreen()
                  : stage.current?.requestFullscreen();
                void action?.catch(() =>
                  setMessage("Fullscreen is unavailable in this window."),
                );
              }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path
                  d={
                    fullscreen
                      ? "M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5"
                      : "M8 3H3v5m18 0V3h-5M3 16v5h5m8 0h5v-5"
                  }
                />
              </svg>
            </button>
          )}
          {phase === "countdown" && (
            <strong className="countdown">{count}</strong>
          )}
          <div
            className={selected.length > 2 ? "timers timers-multi" : "timers"}
          >
            {selected.map((e) => (
              <div
                key={e.track}
                style={{ "--lane": trackPaint[e.track] } as CSSProperties}
              >
                <div>
                  <strong>
                    {e.track} · {e.name}
                  </strong>
                  <b>0.000 s</b>
                </div>
                <small>{speedText(0, metric)}</small>
                <div className="meter">
                  <i />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="race-timeline">
          <div className="timeline-marks" aria-hidden="true">
            {events.map((event) => (
              <i
                key={event.name}
                style={{ left: (100 * event.time) / last + "%" }}
              />
            ))}
          </div>
          <input
            ref={slider}
            type="range"
            min="0"
            max={last || 1}
            step="any"
            defaultValue={playback.time}
            disabled={!available}
            aria-label="Race playhead"
            onChange={(e) => seek(+e.target.value)}
          />
          <div className="timeline-labels">
            <span>Starting gate</span>
            <span>Finish</span>
          </div>
        </div>
        <div className="transport">
          <div className="race-tools" role="group" aria-label="Playback">
            <VideoButton
              label="Replay from start"
              disabled={!available}
              onClick={() => {
                playback.seek(0);
                play();
              }}
              path="M5 10a8 8 0 1 1 0 5M5 4v6h6"
            />
            <VideoButton
              label="Back two seconds"
              disabled={!available}
              onClick={() => seek(playback.time - 2)}
              path="M11 5v14L2 12zM22 5v14l-9-7z"
            />
            <VideoButton
              label="Previous frame"
              disabled={!available}
              onClick={() => seek(playback.time - 1 / 60)}
              path="M6 5v14M18 5v14L8 12z"
            />
            <VideoButton
              label={
                playing ? "Pause" : phase === "running" ? "Resume" : "Play"
              }
              disabled={
                phase === "ready" ? lineupLocked || !canRace : !available
              }
              onClick={() => (playing ? seek(playback.time) : play())}
              path={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M6 4v16l13-8z"}
            />
            <VideoButton
              label="Next frame"
              disabled={!available}
              onClick={() => seek(playback.time + 1 / 60)}
              path="M18 5v14M6 5v14l10-7z"
            />
            <VideoButton
              label="Forward two seconds"
              disabled={!available}
              onClick={() => seek(playback.time + 2)}
              path="M13 5v14l9-7zM2 5v14l9-7z"
            />
          </div>
          <div className="race-tools" role="group" aria-label="Playback speed">
            {rates.map((r, i) => (
              <button
                key={r}
                aria-pressed={r === rate}
                onClick={() => setRate(r)}
              >
                {rateLabels[i]}
              </button>
            ))}
          </div>
          <select
            disabled={!available}
            aria-label="Jump to race event"
            value=""
            onChange={(e) => seek(events[+e.target.value].time)}
          >
            <option value="" disabled>
              Jump to event
            </option>
            {events.map((event, i) => (
              <option key={event.name} value={i}>
                {event.name} · {event.time.toFixed(3)} s
              </option>
            ))}
          </select>
          <div className="race-tools finish-tools">
            <button
              disabled={!available}
              onClick={() => {
                selectCamera("Photo finish");
                seek(first);
              }}
            >
              Show first finish
            </button>
            <button
              disabled={!available}
              onClick={() => {
                selectCamera("Photo finish");
                playback.seek(Math.max(0, first - 0.2));
                setRate(0.125);
                play();
              }}
            >
              Slow replay
            </button>
            {photo && !fullscreen && (
              <button
                ref={compareButton}
                onClick={() => {
                  resultHeading.current?.focus({ preventScroll: true });
                  resultHeading.current?.scrollIntoView({ block: "start" });
                }}
              >
                Compare results
              </button>
            )}
          </div>
          <button
            className="tool reset-race"
            disabled={phase === "ready"}
            onClick={newRace}
            title="Unlock the lineup to change cars"
          >
            New Race
          </button>
        </div>
        {queued && (
          <p className="queued-lineup">
            Choose New Race to load {queued} from the wind tunnel.
          </p>
        )}
        <div className="race-options">
          <label>
            Units{" "}
            <select
              value={metric ? "metric" : "us"}
              onChange={(e) => setMetric(e.target.value === "metric")}
            >
              <option value="us">US</option>
              <option value="metric">Metric</option>
            </select>
          </label>
          <div className="race-tools" role="group" aria-label="Race overlays">
            <button aria-pressed={airflow} onClick={() => setAirflow(!airflow)}>
              Airflow
            </button>
            <button
              aria-pressed={pressure}
              onClick={() => setPressure(!pressure)}
            >
              Surface pressure
            </button>
            <button
              aria-pressed={scaleSpeed}
              onClick={() => setScaleSpeed(!scaleSpeed)}
            >
              Speed scaled to a {metric ? "4.27 m" : "14 ft"} car
            </button>
          </div>
          {needFlow && (
            <label>
              Show in{" "}
              <select
                value={visibleTrack}
                onChange={(e) => setOverlayLane(e.target.value)}
              >
                <option value="all">
                  {selected.length === 2
                    ? "Both tracks"
                    : "All occupied tracks"}
                </option>
                {selected.map(({ track }) => (
                  <option key={track} value={track}>
                    {track} Track
                  </option>
                ))}
              </select>
            </label>
          )}
          {pressure && !fullscreen && (
            <label>
              <input
                type="checkbox"
                checked={showSlice}
                onChange={(e) => {
                  setShowSlice(e.target.checked);
                  revealSlices.current = e.target.checked;
                }}
              />{" "}
              Pressure slices
            </label>
          )}
          {pressure && fullscreen && (
            <button
              className="link"
              onClick={() => {
                revealSlices.current = true;
                setShowSlice(true);
                void document.exitFullscreen();
              }}
            >
              Exit to pressure slices
            </button>
          )}
        </div>
        {needFlow && (
          <div className="overlay-feedback race-tools">
            {flowStatus && (
              <>
                <span role="status">{flowStatus}</span>
                {flow.length === selected.length && (
                  <button onClick={() => retryFlow((n) => n + 1)}>
                    Retry overlays
                  </button>
                )}
                <button
                  onClick={() => {
                    setPressure(false);
                    setAirflow(false);
                  }}
                >
                  Stop overlays
                </button>
              </>
            )}
            {airflow && (
              <span>
                Airflow · Blue is slower, green matches the wind, yellow and red
                are faster.
              </span>
            )}
            {pressure && <PressureLegend race />}
            {pressure && !flowStatus && (
              <span className="pressure-tip">
                At rest, 0 Pa. Faster cars push harder.{" "}
                {parachute
                  ? "Watch inside the parachute."
                  : "Watch the nose turn orange."}
              </span>
            )}
          </div>
        )}
        <span className="stage-keys">
          Race focused · Space plays or pauses · ← → step · Shift + ← → skip 2 s
        </span>
      </div>
      <div className="race-analysis">
        {pressure && showSlice && !fullscreen && (
          <section className="slice-panel" ref={slicePanel}>
            <div className="slice-heading">
              <strong>Center slices · {overlayTime.toFixed(3)} s</strong>
              <span>
                {overlayTime === 0
                  ? "The cars are still. Press Play to see the air push against them."
                  : "The blue line traces the car. Orange means a harder push, purple a weaker one."}
              </span>
            </div>
            <div className="race-slices">
              {flow.map(
                (result, i) =>
                  result?.pressure &&
                  (visibleTrack === "all" ||
                    visibleTrack === selected[i].track) && (
                    <div key={i}>
                      <strong style={{ color: trackPaint[selected[i].track] }}>
                        {selected[i].track} Track · {selected[i].name}
                      </strong>
                      <PressureSlice
                        field={result.pressure}
                        raceGeometry={selected[i].model.geometry}
                        speed={lanes[i]?.at(overlayTime).v ?? 0}
                        density={1.225}
                      />
                    </div>
                  ),
              )}
            </div>
          </section>
        )}
        <div id="race-data" role="region" aria-label="Race telemetry">
          <RaceTelemetry
            lanes={available ? finishers : []}
            racers={racingCars}
            playback={playback}
            metric={metric}
            seek={seek}
            loopSelection={loopSelection}
            looping={!!loop}
            scaleSpeed={scaleSpeed}
            recorded={recorded}
            graph={graph}
            setGraph={setGraph}
          />
        </div>
        {photo && (
          <div className="race-result">
            <>
              <div>
                <div className="row">
                  <h2 ref={resultHeading} tabIndex={-1}>
                    {tie
                      ? "Photo tie!"
                      : runner
                        ? "Simulation · " +
                          selected[winner].track +
                          " Track wins · " +
                          selected[winner].name
                        : selected[winner].name +
                          " · " +
                          first.toFixed(3) +
                          " s"}
                  </h2>
                  <button
                    className="link"
                    onClick={() => {
                      compareButton.current?.focus({ preventScroll: true });
                      hud.current?.scrollIntoView({ block: "start" });
                    }}
                  >
                    Back to replay
                  </button>
                </div>
                <p>
                  {tie
                    ? `${selected[winner].track} and ${selected[runnerUp!].track} matched to the nearest millisecond.`
                    : narrow
                      ? `${selected[winner].track} finished less than one millisecond ahead of ${selected[runnerUp!].track}.`
                      : runnerUp === undefined
                        ? lanes.length > 1
                          ? selected[winner].track + " Track finished alone."
                          : "Add another car to compare performance."
                        : `${selected[winner].track} finished ${((runner!.time - first) * 1000).toFixed(2)} ms ahead of ${selected[runnerUp].track}. ${selected[runnerUp].track} had ${(gap * (metric ? 100 : 12 / foot)).toFixed(2)} ${metric ? "cm" : "in"} to go when the winner crossed.`}
                </p>
                {selected.map(
                  ({ track }, i) =>
                    tuning(track).ounces > 5 && (
                      <p className="warning" key={track}>
                        {i === winner && !tie ? "Experimental win · " : ""}
                        {track} weighs {tuning(track).ounces.toFixed(1)} oz,
                        over the 5 oz derby limit.
                      </p>
                    ),
                )}
                <p className="race-assumptions">
                  {(!runner || tie) && "Simulated race · "}We haven’t checked
                  these drag estimates against a real race. Results can differ.
                </p>
                {!lesson && (
                  <>
                    <p>
                      Gravity speeds the car up on the ramp. Air drag and axle
                      friction slow it down on the flat.
                    </p>
                    <p className="race-question-prompt">
                      {lanes.length > 1
                        ? "Can you move the balance forward so every car finishes?"
                        : "Where on the track does the car reach its top speed?"}
                    </p>
                  </>
                )}
                {lesson && (
                  <>
                    {selected.length > 2 && runnerUp !== undefined && (
                      <h3>
                        Top two · {selected[winner].track} and{" "}
                        {selected[runnerUp].track}
                      </h3>
                    )}
                    <p>{lesson.why}</p>
                    {observation && !differentSetup && <p>{observation}</p>}
                    <p className="race-question-prompt">{lesson.question}</p>
                  </>
                )}
                {lanes.map(
                  (lane, i) =>
                    lane.failed && (
                      <p key={i}>
                        {selected[i].track} Track · DNF · {lane.failed}. Choose
                        New Race and move the balance point ahead of the rear
                        axle.
                      </p>
                    ),
                )}
                <details className="race-reason">
                  <summary>What affected the finish?</summary>
                  {runner && !tie && !narrow && !differentSetup && (
                    <p>
                      By the first finish, {selected[winner].track} lost{" "}
                      {lanes[winner].at(first).airLoss <
                      runner.at(first).airLoss
                        ? "less energy to air drag than"
                        : "at least as much energy to air drag as"}{" "}
                      {selected[runnerUp!].track}.
                    </p>
                  )}

                  {runner &&
                    firstFinishSpeed !== undefined &&
                    runnerSpeed !== undefined && (
                      <p>
                        At the first finish, {selected[winner].track} was moving{" "}
                        {speedText(firstFinishSpeed, metric)} and{" "}
                        {selected[runnerUp!].track} was moving{" "}
                        {speedText(runnerSpeed, metric)}.
                      </p>
                    )}
                  {runner && (tie || narrow) && (
                    <p>
                      Compare their speeds and estimated air drag along the
                      track. Can you spot a gap on the graph?
                    </p>
                  )}
                  {runner &&
                    runnerUp !== undefined &&
                    !tie &&
                    !narrow &&
                    (() => {
                      const flatSpeed = runner.at(
                        runner.timeAt(flat + runner.noseToCG),
                      ).v;
                      return (
                        flatSpeed - runner.at(runner.time).v > 0.02 && (
                          <p>
                            On the flat, {selected[runnerUp].track} slowed from{" "}
                            {speedText(flatSpeed, metric)} to{" "}
                            {speedText(runner.at(runner.time).v, metric)}. Air
                            drag and axle friction both take energy away.
                          </p>
                        )
                      );
                    })()}
                  {!runner && (
                    <p className="race-question-prompt">
                      Watch how this car’s speed changes on the flat. Add a
                      second car to compare their shapes.
                    </p>
                  )}
                </details>
              </div>
            </>
          </div>
        )}
        {photo && (
          <section
            className="race-comparison"
            aria-labelledby="race-comparison-title"
          >
            <h2 id="race-comparison-title">Compare the cars</h2>
            <p>
              All noses start at the same gate. Drag is the push from the air,
              measured in millinewtons (mN). Drag changes with speed, so we
              compare every car at 4 m/s
              {metric ? " (14.4 km/h)" : " (8.95 mph)"}.
              {tunnelSpeeds.length > 0 && (
                <> Tunnel setting: {tunnelSpeeds.join(" and ")} m/s. </>
              )}{" "}
              Faster wind pushes harder. Doubling the wind speed gives about
              four times the drag on the same shape.
            </p>
            <div className="standings">
              <table aria-label="Simulated finish order">
                <thead>
                  <tr>
                    <th scope="col">Place</th>
                    <th scope="col">Track and car</th>
                    <th scope="col">Front shadow</th>
                    <th scope="col">Finish</th>
                    <th scope="col">Drag at 4 m/s</th>
                    <th scope="col">Speed at first finish</th>
                    <th scope="col">Drag at first finish</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map(({ lane, i }) => {
                    const entry = selected[i];
                    const sample = lane.at(first);
                    const time = lane.time.toFixed(3);
                    const rank =
                      standings.findIndex(
                        (other) => other.lane.time.toFixed(3) === time,
                      ) + 1;
                    const shared =
                      standings[rank]?.lane.time.toFixed(3) === time;
                    return (
                      <tr key={entry.track}>
                        <td>
                          {rank}
                          {shared && " (tie)"}
                        </td>
                        <th
                          scope="row"
                          style={{ color: trackPaint[entry.track] }}
                        >
                          {entry.track} · {entry.name}
                          <br />
                          <small>
                            {setupText(
                              entry.model,
                              tuning(entry.track),
                              metric,
                            )}
                          </small>
                        </th>
                        <td>
                          <Shadow
                            car={{
                              model: entry.model,
                              color: trackPaint[entry.track],
                            }}
                            scale={shadowScale}
                            label={shadowLabel(entry)}
                          />
                        </td>
                        <td>{time} s</td>
                        <td>{referenceDrag[i].toFixed(2)} mN</td>
                        <td>{speedText(sample.v, metric)}</td>
                        <td>{(sample.air * 1000).toFixed(2)} mN</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p>
              Shadows share one scale. At the first finish, each car has its own
              speed.
            </p>
            {changedCars.length > 0 && (
              <div className="race-previous">
                <h3>Since the previous race</h3>
                {changedCars.map(({ entry, previous, time, drag, changes }) => (
                  <div key={entry.track} className="standings">
                    <p>
                      {entry.track} Track {changes.join(" and ")}.{" "}
                      {changes.length > 1 &&
                        "We changed more than one thing, so we can’t tell how much each change mattered."}
                    </p>
                    <strong>{raceChange(previous, time, drag)}</strong>
                    <table aria-label={entry.track + " Track before and after"}>
                      <thead>
                        <tr>
                          <th scope="col">Run</th>
                          <th scope="col">Car</th>
                          <th scope="col">Front shadow</th>
                          <th scope="col">Finish</th>
                          <th scope="col">Drag at 4 m/s</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          previous,
                          { ...entry, time, drag, tuning: tuning(entry.track) },
                        ].map((car, index) => (
                          <tr key={index}>
                            <th scope="row">{index ? "Now" : "Before"}</th>
                            <td>
                              {car.name}
                              <br />
                              <small>
                                {setupText(car.model, car.tuning, metric)}
                              </small>
                            </td>
                            <td>
                              <Shadow
                                car={{
                                  model: car.model,
                                  color: trackPaint[entry.track],
                                }}
                                scale={shadowScale}
                                label={
                                  index
                                    ? undefined
                                    : "Previous " + shadowLabel(car)
                                }
                              />
                            </td>
                            <td>{car.time.toFixed(3)} s</td>
                            <td>{car.drag.toFixed(2)} mN</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {needFlow && (
          <p>
            Each car’s airflow is calculated separately and scaled to its speed.
            Cars do not change one another’s airflow. Drag comes from a separate
            estimate.
          </p>
        )}
        {needFlow && (
          <details>
            <summary>What the overlays represent</summary>
            <p>
              Each car gets its own wind test. A car in front can’t block the
              wind for another car. The wheels and road stay still during the
              test.
            </p>
            <p>
              We speed up or slow down the same wind pattern to match the car.
              The trail of air behind it keeps the same shape even when the car
              speeds up. Colors estimate the push of nearby air where we have
              enough detail. The race uses a separate estimate of drag from the
              car’s shape.
            </p>
          </details>
        )}
      </div>
      <div
        className="race-files"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void load(Array.from(e.dataTransfer.files));
        }}
      >
        <div>
          <h2>Race anything</h2>
          <p>
            {lineupLocked
              ? "Choose New Race to add or change cars."
              : complete
                ? "Bring a complete car, nose pointing along −X and roof up along Z. We scale its length to 7 inches."
                : "Drop in an STL. The shape becomes the car. We scale it to fit the lane and attach four wheels directly to its sides."}
          </p>
          <label className="check">
            <input
              disabled={lineupLocked}
              type="checkbox"
              checked={complete}
              onChange={(e) => setComplete(e.target.checked)}
            />
            My next uploads already have wheels
          </label>
        </div>
        <div>
          <label className="file">
            <input
              aria-label="Race STLs"
              disabled={lineupLocked}
              type="file"
              accept=".stl"
              multiple
              onChange={(e) => {
                void load(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            Add STLs
          </label>
          {!!uploads.length && (
            <button
              className="link"
              disabled={lineupLocked}
              onClick={() => load(uploads)}
            >
              Use tunnel uploads
            </button>
          )}
        </div>
      </div>
      <details>
        <summary>What makes it a fair race?</summary>
        <p>
          The{" "}
          <a
            href="https://scoutingevent.com/Download/216174101/OR/KAC_Pinewood_Derby_Rules_2026.pdf"
            target="_blank"
            rel="noreferrer"
          >
            2026 Katahdin rules
          </a>{" "}
          allow up to 5 oz{metric && " (141.7 g)"} total, including wheels,
          nails and body. Try 3.0 to 6.0 oz here. A real build still needs
          inspection. Some of these shapes would only work in a pretend race.
        </p>
        <p>
          The balance point is where the whole car would balance on a pencil.
          The default is halfway between the axles. We assume a 4⅜-inch
          wheelbase for uploads without axle data. Right over the rear axle, the
          car can race but its front wheels carry no weight on the flat. Behind
          the axle, the front lifts and the car stays at the gate. We don’t
          simulate flips.
        </p>
        <p>
          We modeled the{" "}
          <a
            href="https://filestore.scouting.org/filestore/cubscouts/adventure-resources/webelos/Webelos%20Race%20Time%20PWD%20Track.pdf"
            target="_blank"
            rel="noreferrer"
          >
            Scouting America track plan
          </a>
          . The 32 ft deck includes room behind the gate and a braking area. We
          estimated the slope and curve from the supports.
        </p>
        <p>
          All cars use the same four 2.65 g wheels and dry axle friction from{" "}
          <a
            href="https://doi.org/10.5194/ms-3-73-2012"
            target="_blank"
            rel="noreferrer"
          >
            Duke’s study
          </a>
          . Real cars with lubricated axles may run faster.
        </p>
        <p>
          Jump to the first finish to see how far apart the noses were at that
          instant.
        </p>
      </details>
    </section>
  );
}
