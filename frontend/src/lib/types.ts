export type Rotation = {
  x: number;
  y: number;
  z: number;
};

export type SimulationResult = {
  dragCoefficient: number;
  dragForceNewtons: number;
  frontalAreaM2: number;
  referenceLengthM: number;
  reynoldsNumber: number;
  meshDimensionsM: Record<string, number>;
  summary: string;
};

export type SimulationResponse = {
  result: SimulationResult;
  windSpeed: number;
  airDensity: number;
};

export type ApiSimulationResponse = {
  result: {
    drag_coefficient: number;
    drag_force_newtons: number;
    frontal_area_m2: number;
    reference_length_m: number;
    reynolds_number: number;
    mesh_dimensions_m: Record<string, number>;
    summary: string;
  };
  wind_speed: number;
  air_density: number;
};
