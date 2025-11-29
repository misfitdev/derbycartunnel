import { ApiSimulationResponse, Rotation, SimulationResponse } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000/api";

export async function submitSimulation(
  file: File,
  rotation: Rotation,
  windSpeed: number,
  airDensity: number
): Promise<SimulationResponse> {
  const payload = new FormData();
  payload.append("file", file);
  payload.append("rotation", JSON.stringify(rotation));
  payload.append("wind_speed", String(windSpeed));
  payload.append("air_density", String(airDensity));

  const response = await fetch(`${API_BASE}/simulations/`, {
    method: "POST",
    body: payload
  });

  if (!response.ok) {
    let message = "Simulation failed";
    try {
      const errorPayload = (await response.json()) as { detail?: string };
      if (typeof errorPayload.detail === "string") {
        message = errorPayload.detail;
      }
    } catch {
      const text = await response.text();
      if (text) message = text;
    }
    throw new Error(message);
  }

  const data = (await response.json()) as ApiSimulationResponse;
  return {
    result: {
      dragCoefficient: data.result.drag_coefficient,
      dragForceNewtons: data.result.drag_force_newtons,
      frontalAreaM2: data.result.frontal_area_m2,
      referenceLengthM: data.result.reference_length_m,
      reynoldsNumber: data.result.reynolds_number,
      meshDimensionsM: data.result.mesh_dimensions_m,
      summary: data.result.summary
    },
    windSpeed: data.wind_speed,
    airDensity: data.air_density
  };
}
