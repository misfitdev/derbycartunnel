import type { BufferGeometry } from "three";
export type Rotation = { x: number; y: number; z: number };
export const mm = { mm: 1, cm: 10, in: 25.4, m: 1000 };
export type Units = keyof typeof mm;
export type Model = {
  file: File;
  geometry: BufferGeometry;
  size: number;
  demo: boolean;
};
export type Setup = {
  model: Model;
  units: Units | "";
  rotation: Rotation;
  speed: string;
  density: string;
  flow: boolean;
  replay: boolean;
  assembled?: boolean;
};
export type Streamlines = [number, number, number, number][][];
export type Result = {
  replay: boolean;
  births: number[] | null;
  slice_data: string | null;
  streamlines: Streamlines | null;
  drag_coefficient: number;
  drag_force_newtons: number;
  frontal_area_m2: number;
  reynolds_number: number;
  mesh_dimensions_m: Record<string, number>;
  flow_warning: string | null;
  flow_slice: number[][] | null;
  pressure?: PressureField | null;
  dragTerms?: { shape: number; friction: number };
};

export type PressureField = {
  center: number[];
  scale: number;
  low: number[];
  size: number[];
  data: string;
  slice: string;
  sliceSize: number[];
  origin?: number[];
};
