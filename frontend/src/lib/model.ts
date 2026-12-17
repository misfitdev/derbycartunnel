import * as T from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import type { Model, Rotation } from "./types";

export function euler(r: Rotation) {
  return new T.Euler(
    ...([r.x, r.y, r.z].map(T.MathUtils.degToRad) as [number, number, number]),
    "XYZ",
  );
}
export function dimensions(model: Model, r: Rotation) {
  const p = model.geometry.getAttribute("position"),
    box = new T.Box3(),
    v = new T.Vector3(),
    matrix = new T.Matrix4().makeRotationFromEuler(euler(r));
  for (let i = 0; i < p.count; i++)
    box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(matrix));
  return box.getSize(v).toArray();
}
export function binary(object: T.Object3D) {
  object.updateMatrixWorld(true);
  return new STLExporter().parse(object, { binary: true })
    .buffer as ArrayBuffer;
}
export function parse(
  data: ArrayBuffer,
  name: string,
  demo = false,
  format: "upload" | "centered-replay" = "upload",
): Model {
  if (data.byteLength < 84) throw Error("Incomplete STL");
  const count = new DataView(data).getUint32(80, true);
  if (
    data.byteLength !== 84 + count * 50 &&
    (format === "centered-replay" ||
      !/^solid/.test(new TextDecoder().decode(data.slice(0, 8))))
  )
    throw Error("Invalid header");
  const geometry = new STLLoader().parse(data);
  const p = geometry.getAttribute("position");
  if (!p.count || p.count % 3 || !p.array.every(Number.isFinite))
    throw Error("Invalid vertices");
  if (format === "upload") geometry.center();
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const size = Math.max(
    ...geometry.boundingBox!.getSize(new T.Vector3()).toArray(),
  );
  if (!Number.isFinite(size) || size <= 0) throw Error("Empty model");
  // Use exactly the triangles on screen, even for multi-solid ASCII files.
  const file = new File(
    [format === "upload" ? binary(new T.Mesh(geometry)) : data],
    name,
    {
      type: "model/stl",
    },
  );
  return { file, geometry, size, demo };
}
