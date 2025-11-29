import { useEffect, useMemo, useState } from "react";
import { UploadPanel } from "./components/UploadPanel";
import { ViewerCanvas } from "./components/ViewerCanvas";
import { submitSimulation } from "./lib/api";
import type { Rotation, SimulationResponse } from "./lib/types";

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState<Rotation>({ x: 0, y: 0, z: 0 });
  const [windSpeed, setWindSpeed] = useState(10);
  const [airDensity, setAirDensity] = useState(1.225);
  const [result, setResult] = useState<SimulationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!file) {
      setFileUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleSubmit = async () => {
    if (!file) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const response = await submitSimulation(file, rotation, windSpeed, airDensity);
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const resultCards = useMemo(() => {
    if (!result) return null;
    const entries: [string, string][] = [
      ["Drag Coefficient", result.result.dragCoefficient.toFixed(3)],
      ["Drag Force", `${result.result.dragForceNewtons.toFixed(2)} N`],
      ["Frontal Area", `${result.result.frontalAreaM2.toFixed(4)} m²`],
      ["Reynolds #", result.result.reynoldsNumber.toLocaleString(undefined, { maximumFractionDigits: 0 })],
      ["Reference Length", `${result.result.referenceLengthM.toFixed(3)} m`]
    ];
    return entries.map(([label, value]) => (
      <article key={label} style={{ background: "#1e293b", padding: "1rem", borderRadius: "0.75rem" }}>
        <p style={{ color: "#94a3b8", fontSize: "0.875rem" }}>{label}</p>
        <p style={{ fontSize: "1.5rem", fontWeight: 700 }}>{value}</p>
      </article>
    ));
  }, [result]);

  return (
    <main style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1.5rem", maxWidth: "1200px", margin: "0 auto" }}>
      <header>
        <h1 style={{ margin: 0 }}>Pinewood CFD Lab</h1>
        <p style={{ color: "#94a3b8" }}>Upload, orient, and estimate drag on your pinewood derby design.</p>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem" }}>
        <UploadPanel
          file={file}
          rotation={rotation}
          windSpeed={windSpeed}
          airDensity={airDensity}
          isSubmitting={isSubmitting}
          onFileChange={setFile}
          onRotationChange={setRotation}
          onWindSpeedChange={setWindSpeed}
          onAirDensityChange={setAirDensity}
          onSubmit={handleSubmit}
        />
        <ViewerCanvas fileUrl={fileUrl} rotation={rotation} onRotationChange={setRotation} />
      </div>

      {error && (
        <div style={{ background: "#f87171", color: "#0f172a", padding: "1rem", borderRadius: "0.75rem" }}>{error}</div>
      )}

      {result && (
        <section style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <h2 style={{ margin: 0 }}>Simulation Output</h2>
          <p style={{ color: "#94a3b8", maxWidth: "60ch" }}>{result.result.summary}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem" }}>{resultCards}</div>
        </section>
      )}
    </main>
  );
}
