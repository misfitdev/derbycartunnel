import { useEffect, useMemo, useRef } from "react";
import type { BufferGeometry } from "three";
import { origin } from "../lib/airfield";
import {
  dynamicPressure,
  pressureColor,
  pressureLimit,
  racePressureLimit,
} from "../lib/pressure";
import type { PressureField } from "../lib/types";

export function PressureLegend({ race = false }: { race?: boolean }) {
  const limit = race ? racePressureLimit : pressureLimit;
  return (
    <div
      className="pressure-legend"
      aria-label="Pressure difference scale in pascals"
    >
      <span>Less push · −{limit} Pa or less</span>
      <i />
      <span>0 Pa · incoming air</span>
      <i />
      <span>More push · +{limit} Pa or more</span>
    </div>
  );
}

export function PressureSlice({
  field,
  speed,
  density,
  frame = 0,
  raceGeometry,
  onClose,
}: {
  field: PressureField;
  speed: number;
  density: number;
  frame?: number;
  raceGeometry?: BufferGeometry;
  onClose?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, height] = field.sliceSize;
  const outline = useMemo(() => {
    if (!raceGeometry) return;
    const position = raceGeometry.getAttribute("position");
    const index = raceGeometry.getIndex();
    const [centerX, centerY, centerZ] = field.center;
    const [originX, , originZ] = field.origin ?? origin;
    // The race mesh uses millimetres. The field samples the center of each cell.
    const scale = field.scale / 1000;
    const planeY = centerY * 1000 + 0.5 / scale;
    const path = new Path2D();
    const count = index?.count ?? position.count;
    for (let triangle = 0; triangle < count; triangle += 3) {
      let first = true;
      for (let edge = 0; edge < 3; edge++) {
        const from = triangle + edge;
        const to = triangle + ((edge + 1) % 3);
        const a = index?.getX(from) ?? from;
        const b = index?.getX(to) ?? to;
        const ay = position.getY(a);
        const by = position.getY(b);
        if (ay < planeY === by < planeY) continue;
        const fraction = (planeY - ay) / (by - ay);
        const ax = position.getX(a),
          az = position.getZ(a);
        const x = ax + fraction * (position.getX(b) - ax);
        const z = az + fraction * (position.getZ(b) - az);
        const column = originX + (x - centerX * 1000) * scale;
        const row = height - (originZ + (z - centerZ * 1000) * scale);
        if (first) path.moveTo(column, row);
        else path.lineTo(column, row);
        first = false;
      }
    }
    return path;
  }, [field, height, raceGeometry]);
  const resolution = outline ? 6 : 1;
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
    const bytes = atob(field.slice);
    const q = dynamicPressure(density, speed);
    const start =
      Math.min(frame, bytes.length / (width * height) - 1) * width * height;
    for (let i = 0; i < width * height; i++) {
      const n = bytes.charCodeAt(start + i);
      ctx.fillStyle = n
        ? pressureColor(
            (q * (n - 128) * 4) / 127,
            outline ? racePressureLimit : pressureLimit,
          )
        : "#101721";
      ctx.fillRect(i % width, Math.floor(i / width), 1, 1);
    }
    if (outline) {
      ctx.lineCap = "round";
      ctx.strokeStyle = "#101721";
      ctx.lineWidth = 0.5;
      ctx.stroke(outline);
      ctx.strokeStyle = "#37e5e3";
      ctx.lineWidth = 0.25;
      ctx.stroke(outline);
    }
  }, [width, height, field, speed, density, frame, outline, resolution]);
  return (
    <section className="flow pressure-slice">
      {!outline && (
        <div className="row">
          <h2 tabIndex={-1}>Air pressure · center slice</h2>
          {onClose && (
            <button className="link" onClick={onClose}>
              Back to model
            </button>
          )}
        </div>
      )}
      <canvas
        ref={canvas}
        width={width * resolution}
        height={height * resolution}
        aria-label={
          outline
            ? "Car cross-section and estimated air pressure"
            : "Estimated pressure difference from incoming flow"
        }
      />
      {!outline && (
        <>
          <PressureLegend />
          <p>
            Orange means air pushes harder than the incoming air. Purple means
            it pushes less. The dark shape shows where the slice cuts through
            the model.
          </p>
        </>
      )}
    </section>
  );
}
