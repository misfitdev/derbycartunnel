import { Race, type RaceRequest } from "./components/Race";
import {
  deleteExperiment,
  storeExperiment,
  saveExperiment,
  savedExperiments,
  type SavedExperiment,
} from "./lib/replayCache";
import { prepareRacer, type Entry } from "./lib/garage";
import { openExperiment, shareExperiment, sharingEnabled } from "./lib/sharing";
import { PressureSlice } from "./components/PressureSlice";
import { useEffect, useMemo, useRef, useState } from "react";
import { airRGB, ramp, fastLimit } from "./lib/airColors";
import { UploadPanel, zero } from "./components/UploadPanel";
import { ViewerCanvas } from "./components/ViewerCanvas";
import { simulation, submitSimulation } from "./lib/simulation";
import { parse, dimensions } from "./lib/model";
import { mm, type Setup, type Result } from "./lib/types";

import { objects } from "./lib/objects";
import { racers } from "./lib/racers";
import { samples } from "./lib/samples";
import { Garage, Lesson } from "./components/Lesson";

type Run = {
  setup: Setup;
  racer?: Entry;
  label: string;
  result: Result;
  speed: number;
  density: number;
};

const builtIns = [...samples, ...racers, ...objects];

function trialLabel({ setup, result }: SavedExperiment) {
  const { file, rotation, speed, density, units, flow, replay } = setup;
  const angles = Object.values(rotation);
  const tilt = angles.some(Boolean) ? " · XYZ " + angles.join("/") + "°" : "";
  const mode = !flow ? "Drag only" : replay ? "Replay" : "Snapshot";
  return [
    file.name.replace(/\.stl$/i, ""),
    speed + " m/s",
    density + " kg/m³",
    (result.drag_force_newtons * 1000).toPrecision(4) + " mN",
    mode,
    units + tilt,
  ].join(" · ");
}

async function restoreModel(file: File) {
  const data = await file.arrayBuffer();
  // Older saves also contain the exact STL. Never infer identity from a filename alone.
  const source = builtIns.find(
    ({ model }) =>
      model.file.name === file.name && model.file.size === file.size,
  );
  if (source) {
    const bytes = new Uint8Array(await source.model.file.arrayBuffer());
    if (new Uint8Array(data).every((byte, i) => byte === bytes[i]))
      return source.model;
  }
  return parse(data, file.name);
}

const demo = samples[0].model;
const initial: Setup = {
  model: demo,
  units: "mm",
  rotation: zero,
  speed: "10",
  density: "1.225",
  flow: true,
  replay: false,
};
const palette = Array.from(
  { length: 255 },
  (_, i) => "rgb(" + airRGB(i / 60).join(",") + ")",
);
function Flow({ result, frame }: { result: Result; frame: number }) {
  const field = result.flow_slice!;
  const ref = useRef<HTMLCanvasElement>(null);
  const bytes = useMemo(() => atob(result.slice_data ?? ""), [result]);
  const [arrows, toggle] = useState(true);
  const scale = result.replay ? 8 : 16;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const w = field[0].length,
      h = field.length;
    const start = (result.replay ? frame : 0) * w * h * 3;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    for (let i = 0; i < w * h; i++) {
      const v = bytes.charCodeAt(start + i * 3 + 2);
      ctx.fillStyle = palette[v] ?? "#101721";
      ctx.fillRect(i % w, Math.floor(i / w), 1, 1);
    }
    if (!arrows) return;
    const stride = result.replay ? 4 : 3;
    ctx.lineWidth = 2 / scale;
    ctx.lineCap = "round";
    for (let z = 2; z < h; z += stride)
      for (let x = 2; x < w; x += stride) {
        const offset = start + (z * w + x) * 3;
        const u = bytes.charCodeAt(offset) - 128,
          v = 128 - bytes.charCodeAt(offset + 1);
        const speed = bytes.charCodeAt(offset + 2);
        if (speed === 255 || Math.hypot(u, v) < 2) continue;
        ctx.save();
        ctx.translate(x + 0.5, z + 0.5);
        ctx.rotate(Math.atan2(v, u));
        ctx.strokeStyle = speed < 26 ? "#f1ffff" : "#102339";
        const r = stride * 0.32;
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.lineTo(r, 0);
        ctx.moveTo(0.3 * r, -0.52 * r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0.3 * r, 0.52 * r);
        ctx.stroke();
        ctx.restore();
      }
  }, [bytes, frame, field, arrows, scale, result]);
  return (
    <section className="flow">
      <div className="row">
        <h2>Air speed · center slice</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={arrows}
            onChange={() => toggle(!arrows)}
          />
          Arrows
        </label>
      </div>
      <canvas
        aria-label="Relative air speed through the center of the model"
        ref={ref}
        width={field[0].length * scale}
        height={field.length * scale}
      />
      <div className="scale">
        <span>Still</span>
        <i style={{ background: ramp(0, 1) }} />
        <span>1× inlet</span>
        <i style={{ background: ramp(1, fastLimit) }} />
        <span>{fastLimit}×+</span>
      </div>
      <p>
        Wind comes in from the left. The dark shape is the model. Follow the
        arrows. If one points left, the air there is moving back toward the
        wind.
      </p>
      <p>
        <strong>Is a blue patch good?</strong> Some slow air at the nose is
        normal. A big, slow wake behind a car often means more drag. Air pushes
        hard on the front and less on the back, so the car loses speed. Try to
        leave a smaller wake.
      </p>
      <details>
        <summary>How does the tunnel work?</summary>
        <p>
          {result.replay
            ? "Dynamic airflow plays back 33 moments in a row. Watch the wake change before the movie starts again."
            : "The dots follow the paths in one recorded airflow field. You can scrub their motion through that field."}{" "}
          The picture is a close-up of one thin slice. Tiny swirls can be too
          small to see. We draw extra dots in openings, so counting dots won’t
          tell you how much air goes through. Red starts at{" "}
          {Math.round((fastLimit - 1) * 100)}% above the incoming speed. Speed
          changes how fast the dots play. We use the shape and air settings to
          estimate drag separately.
        </p>
      </details>
    </section>
  );
}
function Metrics({ run }: { run: Run | null }) {
  const r = run?.result;
  return (
    <section className="metrics">
      {[
        ["Drag force", r && (r.drag_force_newtons * 1000).toPrecision(4), "mN"],
        [
          "Frontal area (front shadow)",
          r && (r.frontal_area_m2 * 1e4).toPrecision(4),
          "cm²",
        ],
      ].map(([label, value, unit]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>
            {value ?? "—"} <em>{unit}</em>
          </strong>
        </div>
      ))}
      {r && (
        <details>
          <summary>Cd and Reynolds number</summary>
          <p>Estimated Cd · {r.drag_coefficient.toPrecision(3)}</p>
          <p>
            Reynolds number · {Math.round(r.reynolds_number).toLocaleString()}
          </p>
        </details>
      )}
    </section>
  );
}
export default function App() {
  const [s, set] = useState(initial),
    [error, setError] = useState(""),
    [cancelNotice, setCancelNotice] = useState(""),
    [busy, setBusy] = useState(""),
    [run, show] = useState<Run | null>(null),
    [saved, pin] = useState<Run | null>(null);
  const [capabilities, setCapabilities] =
    useState<Awaited<ReturnType<typeof simulation.capabilities>>>();
  const [frame, setFrame] = useState(2);
  useEffect(() => {
    void simulation
      .capabilities()
      .then(setCapabilities)
      .catch(() => {});
  }, []);
  const [racing, setRacing] = useState(location.hash === "#race");
  const [visited, visit] = useState(racing);
  const [previousBaseline, setPreviousBaseline] = useState<Run | null>(null);
  const [raceRequest, setRaceRequest] = useState<RaceRequest | null>(null);
  const [pressure, setPressure] = useState(false);
  const pressureButton = useRef<HTMLButtonElement>(null);
  const [uploads, setUploads] = useState<File[]>([]);
  useEffect(() => {
    const route = () => {
      if (location.hash === "#race") visit(true);
      setRacing(location.hash === "#race");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  const [savedRuns, setSavedRuns] = useState<SavedExperiment[]>([]);
  const [removed, setRemoved] = useState<SavedExperiment>();
  const [undoError, setUndoError] = useState("");
  const [savedId, selectSaved] = useState("");
  const [libraryMessage, setLibraryMessage] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  useEffect(() => {
    void savedExperiments()
      .then(setSavedRuns)
      .catch(() =>
        setLibraryMessage(
          "Saved experiments are unavailable. Check browser storage and reload.",
        ),
      );
  }, []);
  const [shareForm, setShareForm] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<{ url: string; expires: Date } | null>(
    null,
  );
  const request = useRef<AbortController | null>(null);
  const [shareError, setShareError] = useState("");
  useEffect(() => {
    if (!sharingEnabled) return;
    let opening: AbortController | undefined;
    function open() {
      opening?.abort();
      if (opening && request.current === opening) {
        request.current = null;
        setBusy("");
      }
      if (!location.hash.startsWith("#share=")) return;
      request.current?.abort();
      const job = new AbortController();
      opening = job;
      request.current = job;
      setCancelNotice("");
      setBusy("Opening private experiment…");
      setError("");
      void openExperiment(location.hash, job.signal)
        .then(({ setup, result, racer }) => {
          if (job.signal.aborted) return;
          set(setup);
          show({
            setup,
            racer,
            result,
            label: setup.model.file.name,
            speed: +setup.speed,
            density: +setup.density,
          });
        })
        .catch(() => {
          if (!job.signal.aborted)
            setError(
              "This private replay is expired, unavailable, or incomplete.",
            );
        })
        .finally(() => {
          if (request.current === job) {
            request.current = null;
            setBusy("");
          }
        });
    }
    open();
    window.addEventListener("hashchange", open);
    return () => {
      opening?.abort();
      window.removeEventListener("hashchange", open);
    };
  }, []);
  useEffect(() => {
    setSaveMessage("");
    setShareForm(false);
    setShared(null);
    setShareError("");
  }, [run]);
  const [results, compare] = useState<Result[]>([]);
  const fileUnits = useRef(new WeakMap<File, Setup["units"]>());
  const selectedFile = useRef<File | null>(null);
  function cancelTest() {
    request.current?.abort();
    request.current = null;
    setBusy("");
    setCancelNotice(
      run
        ? "Test canceled. Previous result retained."
        : "Test canceled. You can try again.",
    );
  }
  function invalidate() {
    setLibraryMessage("");
    setCancelNotice("");
    request.current?.abort();
    request.current = null;
    show(null);
    setBusy("");
    setError("");
  }
  function change(patch: Partial<Setup>) {
    invalidate();
    if (patch.model || patch.rotation) {
      if (!capabilities?.dynamic) patch.replay = false;
    }
    if (patch.speed !== undefined || patch.density !== undefined) compare([]);
    if (!patch.model && patch.units && selectedFile.current && !s.model.demo)
      fileUnits.current.set(selectedFile.current, patch.units);
    set((old) => ({
      ...old,
      ...patch,
      assembled: patch.model ? patch.assembled : old.assembled,
    }));
  }
  function enterRace(setups: Setup[]) {
    try {
      const entries = setups.map((setup) => {
        const previous = [run, saved].find(
          (experiment) =>
            experiment?.racer &&
            experiment.setup.model === setup.model &&
            experiment.setup.units === setup.units &&
            (Object.keys(setup.rotation) as (keyof Setup["rotation"])[]).every(
              (axis) =>
                setup.rotation[axis] === experiment.setup.rotation[axis],
            ),
        );
        return previous?.racer ?? prepareRacer(setup);
      });
      setRaceRequest({ entries, speeds: setups.map((setup) => +setup.speed) });
      location.hash = "#race";
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not assemble the racer.",
      );
    }
  }

  async function load(files: File[]) {
    request.current?.abort();
    setError("");
    setLibraryMessage("");
    const job = (request.current = new AbortController());
    setCancelNotice("");
    setBusy("Reading model…");
    const valid: File[] = [];
    const rejected: string[] = [];
    let first: Setup["model"] | undefined;
    for (const file of files) {
      try {
        if (
          !file.name.toLowerCase().endsWith(".stl") ||
          file.size > 25 * 1024 ** 2
        )
          throw Error();
        const data = await file.arrayBuffer();
        if (job.signal.aborted) break;
        const model = parse(data, file.name);
        if (first) model.geometry.dispose();
        else first = model;
        valid.push(file);
      } catch {
        const reason = !file.name.toLowerCase().endsWith(".stl")
          ? "Choose an STL file."
          : file.size > 25 * 1024 ** 2
            ? "This file exceeds 25 MB. Export a smaller STL."
            : "Could not read the model. Export it again as an STL and retry.";
        rejected.push(file.name + " — " + reason);
      }
      if (job.signal.aborted) break;
    }
    if (job.signal.aborted) {
      first?.geometry.dispose();
      return;
    }
    if (first) {
      setUploads((previous) => Array.from(new Set([...previous, ...valid])));
      selectedFile.current = valid[0];
      compare([]);
      change({
        model: first,
        rotation: zero,
        units: fileUnits.current.get(valid[0]) ?? "",
      });
    }
    setBusy("");
    if (rejected.length)
      setError(rejected.join(" ") + (first ? "" : " Previous model retained."));
  }
  const dims = useMemo(
    () =>
      dimensions(s.model, s.rotation).map(
        (n) => n * (s.units ? mm[s.units] : 1),
      ),
    [s.model, s.units, s.rotation],
  );
  const length = s.model.size * (s.units ? mm[s.units] : 1);
  const problem = !s.units
    ? "Choose the units used to export your STL."
    : length < 5 || length > 500
      ? "Check units. Longest original side must be 5–500 mm."
      : +s.speed < 0.1 || +s.speed > 100
        ? "Speed must be 0.1–100 m/s."
        : +s.density < 0.1 || +s.density > 3
          ? "Density must be 0.1–3 kg/m³."
          : "";
  async function simulate(all = false, forceWind = false, pair = false) {
    setLibraryMessage("");
    setCancelNotice("");
    const group = pair ? racers : samples;
    if (all && results.length === group.length) {
      compare([]);
      return;
    }
    if (all) {
      setError("");
      compare([]);
    } else {
      request.current?.abort();
      setError("");
    }
    const job = (request.current = new AbortController());
    setBusy(
      all
        ? "Comparing…"
        : s.replay && (s.flow || forceWind)
          ? "Recording wake…"
          : "Running…",
    );
    const timeout = setTimeout(() => {
      if (request.current === job) {
        request.current = null;
        job.abort();
        setBusy("");
        setError("Run timed out. Try again.");
      }
    }, 45000);
    try {
      if (all) {
        const batch: Result[] = [];
        for (const car of group) {
          setBusy(
            `Comparing ${car.model.file.name} · ${batch.length + 1} of ${group.length}`,
          );
          if (job.signal.aborted) return;
          batch.push(
            await submitSimulation(
              {
                ...s,
                model: car.model,
                rotation: zero,
                units: "mm",
                flow: false,
              },
              job.signal,
            ),
          );
        }
        if (!job.signal.aborted) compare(batch);
        return;
      }
      if (forceWind) set((old) => ({ ...old, flow: true }));
      const result = await submitSimulation(
        forceWind ? { ...s, flow: true } : s,
        job.signal,
        (fraction) => {
          if (!job.signal.aborted)
            setBusy(
              s.replay
                ? "Recording wake… " + Math.floor(fraction * 100) + "%"
                : "Calculating airflow…",
            );
        },
      );
      if (!job.signal.aborted)
        show({
          result,
          setup: forceWind ? { ...s, flow: true } : s,
          label:
            s.model.file.name +
            " · " +
            s.units +
            " · XYZ " +
            Object.values(s.rotation).join(" / ") +
            "°",
          speed: +s.speed,
          density: +s.density,
        });
    } catch (e) {
      if (!job.signal.aborted)
        setError(e instanceof Error ? e.message : "Run failed. Try again.");
    } finally {
      clearTimeout(timeout);
      if (request.current === job) {
        setBusy("");
        request.current = null;
      }
    }
  }
  const width = run?.result.flow_slice?.[0]?.length;
  const engineDescription = width
    ? width === 168
      ? "Precomputed Metal"
      : run?.result.replay
        ? "WebGPU"
        : "C++ / WebAssembly"
    : (capabilities?.engine ?? "Detecting engine");
  const resolutionDescription =
    width === 168
      ? "168 × 80 × 80"
      : width === 84
        ? "84 × 38 × 38"
        : capabilities?.resolution;
  function clearBaseline() {
    setPreviousBaseline(null);
    pin(null);
  }
  const same =
    run && saved && run.speed === saved.speed && run.density === saved.density;
  const dragChange =
    same && saved.result.drag_force_newtons > 0
      ? (run.result.drag_force_newtons / saved.result.drag_force_newtons - 1) *
        100
      : null;
  return (
    <main>
      <header>
        <svg
          width="44"
          height="32"
          viewBox="0 0 44 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          aria-hidden="true"
        >
          <path d="M1 7h30l6 9-6 9H1M7 16h20M22 11l5 5-5 5" />
        </svg>
        <h1>Will It Race?</h1>
        <nav className="workspace-nav" aria-label="Workspace">
          <a href="#tunnel" aria-current={!racing ? "page" : undefined}>
            Wind Tunnel
          </a>
          <a href="#race" aria-current={racing ? "page" : undefined}>
            Race Simulator
          </a>
        </nav>
      </header>
      {visited && (
        <Race uploads={uploads} active={racing} request={raceRequest} />
      )}
      <div hidden={racing}>
        <p className="race-question">
          <strong>What makes a Pinewood Derby car fast?</strong> Gravity pulls
          it down the hill. Air pushes back. Which car do you think gets the
          smallest push?
        </p>
        <Garage
          model={s.model}
          select={(model) => {
            if (objects.some((o) => o.model === model)) compare([]);
            change({ model, units: "mm", rotation: zero });
          }}
          compare={(pair) => simulate(true, false, pair)}
          disabled={
            !!busy ||
            +s.speed < 0.1 ||
            +s.speed > 100 ||
            +s.density < 0.1 ||
            +s.density > 3
          }
          raceGroup={(group) =>
            enterRace(
              group.map((model) => ({
                ...s,
                model,
                units: "mm",
                rotation: zero,
                assembled: undefined,
              })),
            )
          }
          results={results}
          speed={s.speed}
          density={s.density}
        />
        {savedRuns.length > 0 && (
          <div className="race-tools saved-runs">
            <label>
              Saved experiments{" "}
              <select
                value={savedId}
                onChange={(e) => {
                  selectSaved(e.target.value);
                  setLibraryMessage("");
                }}
              >
                <option value="">Choose an experiment</option>
                {savedRuns.map((experiment) => (
                  <option key={experiment.id} value={experiment.id}>
                    {trialLabel(experiment)}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={!savedId}
              onClick={async () => {
                const experiment = savedRuns.find(
                  (item) => item.id === savedId,
                );
                if (!experiment) return;
                try {
                  const { file, ...settings } = experiment.setup;
                  const model = await restoreModel(file);
                  const setup = { ...settings, model };
                  change(setup);
                  show({
                    setup,
                    label: experiment.label,
                    result: experiment.result,
                    speed: +setup.speed,
                    density: +setup.density,
                  });
                  setLibraryMessage("Experiment opened.");
                } catch {
                  setLibraryMessage(
                    "Could not open this trial. Choose another or try Open again.",
                  );
                }
              }}
            >
              Open
            </button>
            <button
              disabled={!savedId}
              onClick={async () => {
                try {
                  const item = savedRuns.find((item) => item.id === savedId);
                  if (!item) return;
                  await deleteExperiment(savedId);
                  setRemoved(item);
                  setUndoError("");
                  selectSaved("");
                  setSavedRuns(await savedExperiments());
                  setLibraryMessage("");
                } catch {
                  setLibraryMessage(
                    "Could not remove this trial. Try Remove again.",
                  );
                }
              }}
            >
              Remove
            </button>
          </div>
        )}
        {libraryMessage && (
          <p className="library-notice" role="status">
            {libraryMessage}
          </p>
        )}
        {removed && (
          <div className="race-tools saved-runs">
            <span role="status">
              {undoError || trialLabel(removed) + " removed."}
            </span>
            <button
              onClick={async () => {
                try {
                  await storeExperiment(removed, true);
                  setSavedRuns(await savedExperiments());
                  selectSaved(removed.id);
                  setRemoved(undefined);
                  setLibraryMessage("Experiment restored.");
                } catch (error) {
                  setUndoError(
                    error instanceof Error &&
                      error.message.startsWith("Remove a saved")
                      ? "Your library is full. Free a slot to restore this experiment."
                      : "Could not restore the experiment. Try Undo again.",
                  );
                }
              }}
            >
              Undo
            </button>
            <button onClick={() => setRemoved(undefined)}>Dismiss</button>
          </div>
        )}
        <div className="layout">
          <div className="controls">
            {run && (
              <div className="completed-test">
                <div className="row results">
                  <h2>Drag estimate</h2>
                </div>
                <div aria-live="polite">
                  <p className="result-context">
                    {error || cancelNotice
                      ? "Previous result"
                      : busy
                        ? "Last test"
                        : "Test complete"}{" "}
                    · {run.speed} m/s · {run.density} kg/m³.
                    {saved === run &&
                      " Baseline set. Change one thing and test again."}
                    {saved && saved !== run && dragChange !== null && (
                      <>
                        {" "}
                        Baseline ·{" "}
                        {builtIns.find(
                          (item) => item.model === saved.setup.model,
                        )?.name ?? saved.setup.model.file.name}{" "}
                        (
                        {(saved.result.drag_force_newtons * 1000).toPrecision(
                          4,
                        )}{" "}
                        mN). Drag is{" "}
                        {Math.abs(dragChange) < 0.05
                          ? "about the same"
                          : `${Math.abs(dragChange).toFixed(1)}% ${dragChange < 0 ? "lower" : "higher"}`}
                        .
                      </>
                    )}
                    {saved && !same && (
                      <> Match the baseline wind settings to compare drag.</>
                    )}
                  </p>

                  <Metrics run={run} />
                </div>
                <div className="trial-actions">
                  {" "}
                  <button
                    className="link"
                    disabled={!run || !!busy || !!error || !!cancelNotice}
                    onClick={() => {
                      if (saved === run) clearBaseline();
                      else {
                        setPreviousBaseline(saved);
                        pin(run);
                      }
                    }}
                  >
                    {saved === run ? "Clear baseline" : "Save as baseline"}
                  </button>
                  {previousBaseline && (
                    <button
                      className="link"
                      onClick={() => {
                        pin(previousBaseline);
                        setPreviousBaseline(null);
                      }}
                    >
                      Undo baseline change
                    </button>
                  )}
                  <button
                    className="link"
                    disabled={!!busy}
                    onClick={async () => {
                      try {
                        const id = await saveExperiment(
                          run.setup,
                          run.label,
                          run.result,
                        );
                        selectSaved(id);
                        setLibraryMessage("");
                        setSavedRuns(await savedExperiments());
                        setSaveMessage("Experiment saved on this browser.");
                      } catch (error) {
                        setSaveMessage(
                          error instanceof Error
                            ? error.message
                            : "Could not save this experiment.",
                        );
                      }
                    }}
                  >
                    Save experiment
                  </button>
                </div>
                {saveMessage && <p role="status">{saveMessage}</p>}
              </div>
            )}
            <UploadPanel setup={s} change={change} load={load} files={uploads}>
              <label className="mode">
                Airflow mode
                <select
                  value={s.replay ? "dynamic" : "snapshot"}
                  onChange={(e) =>
                    change({ replay: e.target.value === "dynamic", flow: true })
                  }
                >
                  <option value="snapshot">Airflow snapshot</option>
                  <option
                    value="dynamic"
                    disabled={
                      !capabilities?.dynamic &&
                      !(
                        s.model.demo && !Object.values(s.rotation).some(Boolean)
                      )
                    }
                  >
                    Dynamic airflow
                  </option>
                </select>
                <small>
                  {s.replay
                    ? "Watch the airflow and wake change over time."
                    : "Follow particles through one recorded flow field."}
                </small>
              </label>
              <details>
                <summary>Technical information</summary>
                <p>
                  {engineDescription}
                  {resolutionDescription && " · " + resolutionDescription}
                </p>
              </details>
            </UploadPanel>
            {s.model.demo ? null : <p>Check the dimensions before running.</p>}
            <div className="tunnel-test">
              <button
                className="primary"
                disabled={!!problem || !!busy}
                onClick={() => simulate()}
              >
                {busy
                  ? "Working…"
                  : run
                    ? "Run simulation again"
                    : "Run simulation"}
              </button>
              <div role="status">{busy || cancelNotice}</div>
              {busy && (
                <button className="tool" onClick={cancelTest}>
                  Cancel
                </button>
              )}
              {run && !busy && !error && !cancelNotice && (
                <p>
                  {saved
                    ? "Change one thing and test again to compare with your baseline."
                    : "Save a baseline, then change one thing and test again."}
                </p>
              )}
            </div>
            {(problem || error) && (
              <p className="error" role="alert">
                {error || problem}
              </p>
            )}
            {!run && (
              <>
                <div className="row results">
                  <h2>Drag estimate</h2>
                  <button className="link" disabled>
                    Save as baseline
                  </button>
                </div>
                <p className="result-context">
                  Run a simulation to see how much the air pushes back.
                </p>
                <Metrics run={null} />
              </>
            )}
          </div>
          <article>
            <div className="panel">
              {!run &&
                s.model === samples[0].model &&
                !Object.values(s.rotation).some(Boolean) && (
                  <p className="first-look">
                    Choose <strong>Front</strong>, then <strong>Wedge</strong>.
                    Which shape blocks more wind?
                  </p>
                )}
              <ViewerCanvas
                model={s.model}
                rotation={s.rotation}
                paths={run?.result.streamlines}
                births={run?.result.births}
                frame={frame}
                onFrame={setFrame}
                metersPerSceneUnit={length / 2000}
                speed={+s.speed}
                busy={busy}
                disabled={!!problem}
                onWind={() => simulate(false, true)}
                pressureControl={
                  run?.result.pressure && (
                    <button
                      ref={pressureButton}
                      aria-expanded={pressure}
                      aria-controls="tunnel-pressure"
                      onClick={() => {
                        setPressure(!pressure);
                        if (!pressure)
                          requestAnimationFrame(() => {
                            const panel =
                              document.getElementById("tunnel-pressure");
                            panel
                              ?.querySelector("h2")
                              ?.focus({ preventScroll: true });
                            panel?.scrollIntoView({ block: "nearest" });
                          });
                      }}
                    >
                      Pressure slice
                    </button>
                  )
                }
              />
              <div className="dims">
                {["Length", "Width", "Height"].map((k, i) => (
                  <span key={k}>
                    {k}{" "}
                    <b>
                      {dims[i].toFixed(2)} {s.units ? "mm" : "units"}
                    </b>
                  </span>
                ))}
              </div>
            </div>
            {run?.result.pressure && (
              <div id="tunnel-pressure" hidden={!pressure}>
                {pressure && (
                  <PressureSlice
                    onClose={() => {
                      setPressure(false);
                      pressureButton.current?.focus();
                    }}
                    field={run.result.pressure}
                    speed={run.speed}
                    density={run.density}
                    frame={frame}
                  />
                )}
              </div>
            )}
            <Lesson
              model={s.model}
              tilted={Object.values(s.rotation).some(Boolean)}
            />
            <div className="race-tools tunnel-actions">
              <button
                disabled={!!problem}
                onClick={() => {
                  enterRace([s]);
                }}
              >
                Race this model
              </button>
              <a className="link" href="#race">
                View current lineup
              </a>
              {sharingEnabled && run?.result.streamlines?.length && (
                <button
                  aria-expanded={shareForm}
                  onClick={() => setShareForm(!shareForm)}
                >
                  Share experiment
                </button>
              )}
            </div>

            {shareForm && run && (
              <section className="baseline">
                <h2>Private replay link</h2>
                <p>
                  Anyone with the link can replay the airflow and inspect or
                  reconstruct the model. The link expires 90 days after
                  creation.
                </p>
                {shared ? (
                  <>
                    <label>
                      Share link{" "}
                      <input
                        readOnly
                        value={shared.url}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </label>
                    <p>Expires {shared.expires.toLocaleDateString()}</p>
                  </>
                ) : (
                  <div className="race-tools">
                    <button
                      disabled={sharing}
                      onClick={async () => {
                        setSharing(true);
                        setShareError("");
                        try {
                          setShared(
                            await shareExperiment(
                              run.setup,
                              run.result,
                              run.racer,
                            ),
                          );
                        } catch (error) {
                          setShareError(
                            error instanceof Error
                              ? error.message
                              : "Could not create the link.",
                          );
                        } finally {
                          setSharing(false);
                        }
                      }}
                    >
                      {sharing ? "Creating link…" : "Create private link"}
                    </button>
                  </div>
                )}
                {shareError && <p role="alert">{shareError}</p>}
              </section>
            )}
            <p>
              Drag is the force of air slowing a car down. Less drag helps it
              keep its speed. This estimate uses the model’s shape. A real race
              also depends on the wheels, the weight and the track.
            </p>
            <details className="metric-help">
              <summary>What do these measurements mean?</summary>
              <dl>
                <dt>Drag force · mN</dt>
                <dd>
                  The estimated push from the air. In the same wind, a smaller
                  number means less air resistance. Compare the cars’ bars to
                  see the difference.
                </dd>
                <dt>Frontal area · cm²</dt>
                <dd>
                  The area of the model’s shadow facing the incoming air. Choose
                  Front on the model to see that shadow.
                </dd>
                <dt>Estimated Cd</dt>
                <dd>
                  A number describing drag relative to frontal area and air
                  conditions. It helps compare shapes alongside their front
                  shadows and drag forces.
                </dd>
                <dt>Reynolds number</dt>
                <dd>
                  A number based on air speed, density, the model’s length and
                  the air’s viscosity. It helps describe the flow conditions.
                </dd>
              </dl>
            </details>
            {saved && (
              <section className="baseline">
                <div className="row">
                  <h2>Baseline</h2>
                  <button className="link" onClick={clearBaseline}>
                    Clear
                  </button>
                </div>
                <p>
                  {saved.label} · {saved.speed} m/s · {saved.density} kg/m³
                </p>
                <strong>
                  {(saved.result.drag_force_newtons * 1000).toPrecision(4)} mN
                </strong>
                {run &&
                  saved !== run &&
                  (same
                    ? " · Current drag change " +
                      (
                        (run.result.drag_force_newtons /
                          saved.result.drag_force_newtons -
                          1) *
                        100
                      ).toFixed(1) +
                      "%"
                    : " · Match the baseline air conditions to compare.")}
                <div className="race-tools">
                  <button
                    disabled={!!problem}
                    onClick={() => enterRace([saved.setup, s])}
                  >
                    Race baseline vs current model
                  </button>
                </div>
              </section>
            )}
            {run?.result.flow_warning && (
              <p role="status">{run.result.flow_warning}</p>
            )}
            {run?.result.flow_slice && (
              <Flow result={run.result} frame={frame} />
            )}
          </article>
        </div>
      </div>
    </main>
  );
}
