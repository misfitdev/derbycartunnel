import { ChangeEvent } from "react";
import type { Rotation } from "../lib/types";

export type UploadPanelProps = {
  file: File | null;
  rotation: Rotation;
  windSpeed: number;
  airDensity: number;
  isSubmitting: boolean;
  onFileChange: (file: File | null) => void;
  onRotationChange: (rotation: Rotation) => void;
  onWindSpeedChange: (value: number) => void;
  onAirDensityChange: (value: number) => void;
  onSubmit: () => void;
};

export function UploadPanel({
  file,
  rotation,
  windSpeed,
  airDensity,
  isSubmitting,
  onFileChange,
  onRotationChange,
  onWindSpeedChange,
  onAirDensityChange,
  onSubmit
}: UploadPanelProps) {
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    onFileChange(selected ?? null);
  };

  const updateRotation = (axis: keyof Rotation, value: number) => {
    onRotationChange({ ...rotation, [axis]: value } as Rotation);
  };

  const slider = (axis: keyof Rotation) => (
    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
      {axis.toUpperCase()} Rotation ({rotation[axis].toFixed(0)}°)
      <input
        type="range"
        min={-180}
        max={180}
        step={1}
        value={rotation[axis]}
        onChange={(event: ChangeEvent<HTMLInputElement>) => updateRotation(axis, Number(event.target.value))}
      />
    </label>
  );

  return (
    <section style={{ background: "#1e293b", padding: "1rem", borderRadius: "0.75rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div>
        <label style={{ fontWeight: 600 }}>Pinewood Derby STL</label>
        <input type="file" accept=".stl" onChange={handleFile} style={{ marginTop: "0.5rem" }} />
        {file && <p style={{ fontSize: "0.875rem", color: "#94a3b8" }}>Loaded: {file.name}</p>}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <span style={{ fontWeight: 600 }}>Align to Wind</span>
        {slider("x")}
        {slider("y")}
        {slider("z")}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "1rem" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          Wind Speed (m/s)
          <input
            type="number"
            min={0}
            step={0.5}
            value={windSpeed}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onWindSpeedChange(Number(event.target.value))}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          Air Density (kg/m³)
          <input
            type="number"
            min={0.1}
            step={0.01}
            value={airDensity}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onAirDensityChange(Number(event.target.value))}
          />
        </label>
      </div>

      <p style={{ margin: 0, fontSize: "0.8rem", color: "#94a3b8" }}>
        Wind flows along the +X axis (see viewer badge). Rotate the car until its nose points directly into that direction.
      </p>

      <button
        type="button"
        onClick={onSubmit}
        disabled={!file || isSubmitting}
        style={{
          padding: "0.75rem",
          borderRadius: "0.5rem",
          border: "none",
          background: isSubmitting ? "#475569" : "#22d3ee",
          color: "#0f172a",
          fontWeight: 700,
          transition: "opacity 0.2s"
        }}
      >
        {isSubmitting ? "Running Simulation..." : "Run Simulation"}
      </button>
    </section>
  );
}
