import { mm, type Setup, type Units } from "../lib/types";
import type { ReactNode } from "react";
export const zero = { x: 0, y: 0, z: 0 };
export function UploadPanel({
  setup: s,
  change,
  load,
  files,
  remember,
  children,
}: {
  setup: Setup;
  files: File[];
  remember: (files: File[]) => void;
  change: (patch: Partial<Setup>) => void;
  load: (file: File) => void;
  children: ReactNode;
}) {
  function pick(list: FileList) {
    const batch = Array.from(list);
    if (!batch.length) return;
    remember([...files, ...batch]);
    load(batch[0]);
  }
  return (
    <aside>
      <div className="row">
        <h2>Model</h2>
      </div>
      <label
        className="file"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files);
        }}
      >
        <input
          aria-label="Upload STL"
          type="file"
          accept=".stl"
          multiple
          onChange={(e) => {
            if (e.target.files) pick(e.target.files);
            e.target.value = "";
          }}
        />
        <b>↑</b>
        <span>
          Upload STL<small>or drop one or more files</small>
        </span>
      </label>
      {files.length > 0 && (
        <select
          className="my-files"
          aria-label="My STLs"
          value=""
          onChange={(e) => load(files[+e.target.value])}
        >
          <option disabled value="">
            My STLs ({files.length})
          </option>
          {files.map((file, i) => (
            <option value={i} key={i}>
              {i + 1}. {file.name}
            </option>
          ))}
        </select>
      )}
      <div className="row">
        <strong className="filename">{s.model.file.name}</strong>
        <select
          disabled={s.model.demo}
          aria-label="STL units"
          value={s.units}
          onChange={(e) => change({ units: e.target.value as Units })}
        >
          <option disabled value="">
            Units
          </option>
          {Object.keys(mm).map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <details className="advanced-settings">
        <summary>Wind and model settings</summary>
        <hr />
        <div className="row">
          <h2>Orientation</h2>
          <button className="link" onClick={() => change({ rotation: zero })}>
            Reset
          </button>
        </div>
        <p>Wind blows from −X toward +X.</p>
        {(["x", "y", "z"] as const).map((axis, i) => (
          <label className="axis" key={axis}>
            {["Roll", "Pitch", "Yaw"][i]}
            <input
              aria-label={axis.toUpperCase() + " rotation"}
              type="range"
              min={-180}
              max={180}
              value={s.rotation[axis]}
              onChange={(e) =>
                change({ rotation: { ...s.rotation, [axis]: +e.target.value } })
              }
            />
            <output>{s.rotation[axis]}°</output>
          </label>
        ))}
        <hr />
        <h2>Environment</h2>
        <div className="conditions">
          <label>
            Speed · m/s
            <input
              type="number"
              min=".1"
              max="100"
              step="any"
              value={s.speed}
              onChange={(e) => change({ speed: e.target.value })}
            />
          </label>
          <label>
            Air density · kg/m³
            <input
              type="number"
              min=".1"
              max="3"
              step="any"
              value={s.density}
              onChange={(e) => change({ density: e.target.value })}
            />
          </label>
        </div>
        <hr />
        <h2>Visualization</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={s.flow}
            onChange={(e) => change({ flow: e.target.checked })}
          />
          Animate wind and show flow slice
        </label>
        {children}
      </details>
    </aside>
  );
}
