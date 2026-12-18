import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ramp, fastLimit } from "../lib/airColors";
import { windTrails } from "../lib/wind";
import type { Model, Rotation, Streamlines } from "../lib/types";
import { euler } from "../lib/model";

const snapshotCycle = 120; // A full cycle at every particle-detail setting.

const views = {
  Orbit: [-1.6, -3.3, 1.45],
  Side: [0, -4, 0],
  Front: [-4, 0, 0],
  Top: [0, -0.0001, 4],
};
export function ViewerCanvas({
  model,
  rotation,
  paths,
  metersPerSceneUnit,
  speed,
  busy,
  disabled,
  onWind,
  pressureControl,
  births,
  frame,
  onFrame,
}: {
  model: Model;
  rotation: Rotation;
  paths?: Streamlines | null;
  metersPerSceneUnit: number;
  speed: number;
  busy: string;
  disabled: boolean;
  onWind: () => void;
  pressureControl: React.ReactNode;
  births?: number[] | null;
  frame: number;
  onFrame: (frame: number) => void;
}) {
  const replay = !!births;
  const host = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<number | string>(0);
  const [failed, fail] = useState(false);
  const [view, setView] = useState<keyof typeof views>("Orbit");
  const [paused, pause] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [detail, setDetail] = useState(2);
  const [rate, setRate] = useState(1);
  const [hidden, hide] = useState(false);
  const [cutaway, setCutaway] = useState(false);
  const active = !!paths?.length && !hidden && !failed;
  const sceneRef = useRef<{
    scene: T.Scene;
    wind: T.Group;
    mesh: T.Mesh;
    grid: T.GridHelper;
    draw: () => void;
    reset: (view: keyof typeof views) => void;
  }>();
  useEffect(() => {
    const el = host.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      fail(true);
      return;
    }
    fail(false);
    const canvas = renderer.domElement;
    const lost = () => fail(true);
    const restored = () => {
      fail(false);
      draw();
    };
    canvas.addEventListener("webglcontextrestored", restored);
    canvas.addEventListener("webglcontextlost", lost);
    el.append(canvas);
    renderer.localClippingEnabled = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const shadow = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
    shadow.up.set(0, 0, 1);
    shadow.position.set(-5, 0, 0);
    shadow.lookAt(0, 0, 0);
    const silhouette = new T.MeshBasicMaterial({
      color: 0x79e5e9,
      side: T.DoubleSide,
    });
    const camera = new T.PerspectiveCamera(36, 1, 0.05, 60);
    camera.up.set(0, 0, 1);
    const scene = new T.Scene();
    const material = new T.MeshStandardMaterial({
      color: model.demo ? 0xffffff : 0xff693d,
      vertexColors: model.demo,
      side: T.DoubleSide,
      roughness: 0.5,
    });
    const mesh: T.Mesh = new T.Mesh(model.geometry, material);
    mesh.scale.setScalar(2 / model.size);
    scene.add(mesh);
    const key = new T.DirectionalLight(0xfff2db, 2.4);
    key.position.set(-2, -3, 6);
    const rim = new T.DirectionalLight(0xbdeaff, 2);
    rim.position.set(1, 4, 3);
    scene.add(key, rim, new T.HemisphereLight(0xffffff, 0x899fbc, 1.45));
    const grid = new T.GridHelper(12, 60, 0x386077, 0x25394a);
    grid.material.transparent = true;
    grid.material.opacity = 0.65;
    grid.material.depthWrite = false;
    grid.rotation.x = Math.PI / 2;
    scene.add(grid);
    const wind = new T.Group();
    for (const y of [-0.68, 0, 0.68])
      wind.add(
        new T.ArrowHelper(
          new T.Vector3(1, 0, 0),
          new T.Vector3(-1.65, y, 0),
          0.48,
          0x66e0ec,
          0.11,
          0.08,
        ),
      );
    scene.add(wind);
    camera.position.set(...(views.Orbit as [number, number, number]));
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = 1.5;
    controls.maxDistance = 10;
    function draw() {
      if (!controls.enabled) {
        const bound = new T.Box3().setFromObject(mesh, true);
        const extent = Math.max(
          0.56,
          1.5 *
            Math.max(
              -bound.min.z,
              bound.max.z,
              -bound.min.y / camera.aspect,
              bound.max.y / camera.aspect,
            ),
        );
        shadow.top = extent;
        shadow.bottom = -extent;
        shadow.right = extent * camera.aspect;
        shadow.left = -shadow.right;
        shadow.updateProjectionMatrix();
        renderer.render(scene, shadow);
      } else renderer.render(scene, camera);
    }
    const fit = Math.max(
      3.9,
      (model.geometry.boundingBox!.getSize(new T.Vector3()).z / model.size) *
        5.7,
    );
    function updateDirection() {
      // The first column maps the tunnel’s +X axis into camera space.
      const [x, y, z] = (controls.enabled ? camera : shadow).matrixWorldInverse
        .elements;
      setDirection(
        Math.hypot(x, y) < 0.15
          ? z < 0
            ? "Wind blows away from you"
            : "Wind blows toward you"
          : Math.round((Math.atan2(-y, x) * 180) / Math.PI),
      );
    }
    const reset = (v: keyof typeof views) => {
      controls.enabled = grid.visible = v !== "Front";
      mesh.material = v === "Front" ? silhouette : material;
      camera.position
        .fromArray(views[v])
        .normalize()
        .multiplyScalar(fit / Math.min(1, camera.aspect / 1.2));
      controls.update();
      draw();
      updateDirection();
    };
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw();
    };
    resize();
    reset(view);
    controls.addEventListener("change", () => {
      draw();
      updateDirection();
    });
    controls.addEventListener("start", () => setView("Orbit"));
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    sceneRef.current = { scene, wind, mesh, grid, draw, reset };
    return () => {
      observer.disconnect();
      controls.dispose();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      grid.dispose();
      wind.children.forEach((a) => (a as T.ArrowHelper).dispose());
      model.geometry.dispose();
      material.dispose();
      silhouette.dispose();
      renderer.dispose();
      canvas.remove();
      sceneRef.current = undefined;
    };
  }, [model]);
  useEffect(() => {
    const s = sceneRef.current;
    if (s) {
      s.mesh.rotation.copy(euler(rotation));
      s.grid.position.z = new T.Box3().setFromObject(s.mesh, true).min.z - 0.01;
      s.draw();
    }
  }, [rotation, model]);
  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    const material = s.mesh.material as T.Material;
    const center = new T.Box3()
      .setFromObject(s.mesh, true)
      .getCenter(new T.Vector3());
    material.clippingPlanes =
      cutaway && view !== "Front"
        ? [new T.Plane(new T.Vector3(0, 1, 0), -center.y)]
        : [];
    material.needsUpdate = true;
    s.draw();
  }, [cutaway, view, model, rotation]);
  const animation = useRef<ReturnType<typeof windTrails>>();
  const snapshotPlayhead = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const s = sceneRef.current;
    hide(false);
    if (!s || !paths?.length) return;
    const trails = windTrails(paths, metersPerSceneUnit, births);
    onFrame(replay ? 2 : 0);
    if (snapshotPlayhead.current) snapshotPlayhead.current.value = "0";
    animation.current = trails;
    s.scene.add(trails);
    return () => {
      animation.current = undefined;
      s.scene.remove(trails);
      trails.disposeMarkers();
      trails.geometry.dispose();
      trails.material.dispose();
    };
  }, [model, paths, metersPerSceneUnit, replay, births, onFrame]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    const trails = animation.current;
    s.grid.visible = view !== "Front" && !active;
    s.wind.visible = view !== "Front" && !active;
    if (trails) trails.visible = active;
    trails?.setFrontView(view === "Front");
    if (!trails || !active) {
      s.draw();
      return;
    }
    const el = host.current!;
    trails.setDetail(detail);
    const { clock, viewport, cut } = trails.material.uniforms;
    const axis = view === "Side" ? "y" : view === "Top" ? "z" : null;
    cut.value.set(0, 0, 0, 0);
    if (axis) {
      const bounds = new T.Box3().setFromObject(s.mesh, true);
      const half = (bounds.max[axis] - bounds.min[axis]) / 2;
      cut.value[axis] = 1 / half;
      cut.value.w = -(bounds.max[axis] + bounds.min[axis]) / (2 * half);
    }
    const playback =
      (replay ? 0.022 : 0.034) *
      T.MathUtils.clamp(speed / 10, 0.25, 2.5) *
      rate;

    const size = () => {
      viewport.value.set(
        Math.max(1, el.clientWidth),
        Math.max(1, el.clientHeight),
      );
      s.draw();
    };
    size();
    if (snapshotPlayhead.current)
      snapshotPlayhead.current.value = String(clock.value);
    const observer = new ResizeObserver(size);
    observer.observe(el);
    let frame = 0,
      last = 0;
    const tick = (now: number) => {
      if (now - last >= 1000 / 45) {
        clock.value =
          (clock.value + Math.min(65, now - last) * playback) %
          (replay ? 161 : snapshotCycle);
        if (replay) onFrame(Math.round(clock.value / 5));
        else if (snapshotPlayhead.current)
          snapshotPlayhead.current.value = String(clock.value);
        last = now;
        s.draw();
      }
      frame = requestAnimationFrame(tick);
    };
    const visibility = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry.isIntersecting && !paused) frame = requestAnimationFrame(tick);
    });
    visibility.observe(el);
    return () => {
      visibility.disconnect();
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [
    rate,
    model,
    active,
    paths,
    view,
    paused,
    metersPerSceneUnit,
    speed,
    detail,
    replay,
    onFrame,
  ]);
  return (
    <>
      <div className="viewer">
        <div className="canvas" ref={host} />
        <div className="views">
          {Object.keys(views).map((k) => (
            <button
              key={k}
              aria-pressed={view === k}
              onClick={() => {
                const v = k as keyof typeof views;
                setView(v);
                sceneRef.current?.reset(v);
              }}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="wind-buttons">
          {!failed && (
            <>
              {active && (
                <button onClick={() => pause(!paused)}>
                  {paused ? "Play wind" : "Pause wind"}
                </button>
              )}
              <button
                disabled={!!busy || disabled}
                onClick={() => {
                  if (paths?.length) hide(active);
                  else onWind();
                }}
              >
                {active ? "Hide wind" : busy || "Show wind"}
              </button>
            </>
          )}
          {pressureControl}
        </div>
        {failed && (
          <p role="alert">
            3D preview unavailable. You can still run the estimate.
          </p>
        )}
        <div className="legend">
          {!failed && (
            <span className="wind-direction">
              {typeof direction === "number" ? (
                <>
                  Wind direction
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 32 32"
                    role="img"
                    aria-label={
                      [
                        "right",
                        "down and right",
                        "down",
                        "down and left",
                        "left",
                        "up and left",
                        "up",
                        "up and right",
                      ][(Math.round(direction / 45) + 8) % 8]
                    }
                    style={{ transform: `rotate(${direction}deg)` }}
                  >
                    <path
                      d="M3 16H29M21 8L29 16L21 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </>
              ) : (
                direction
              )}
            </span>
          )}
          {active && (
            <span className="wind-key">
              Slower <i style={{ background: ramp(0, 1) }} /> Incoming speed
              <i style={{ background: ramp(1, fastLimit) }} /> Faster
            </span>
          )}
          {view === "Front" ? (
            <span>Front shadow</span>
          ) : active ? (
            view === "Orbit" ? (
              "3D air paths"
            ) : (
              "Center air paths"
            )
          ) : (
            <>
              <span className="viewer-pointer-help">
                Drag to orbit · Scroll to zoom
              </span>
              <span className="viewer-touch-help">
                Drag to orbit · Pinch to zoom
              </span>
            </>
          )}
        </div>
      </div>
      {active && (
        <p className="wind-tip">
          <strong>Follow one dot.</strong> Blue is slower than the wind, green
          matches it, and yellow or red is faster. Look for slower air behind
          the car.
        </p>
      )}
      {!failed && (view !== "Front" || active) && (
        <div
          className="inspect"
          role="group"
          aria-label="Visualization and playback"
        >
          {active && (
            <button
              onClick={() => {
                if (animation.current)
                  animation.current.material.uniforms.clock.value = 0;
                onFrame(0);
                if (snapshotPlayhead.current)
                  snapshotPlayhead.current.value = "0";
                sceneRef.current?.draw();
              }}
            >
              Restart wind
            </button>
          )}
          {active && (
            <label>
              Playback speed
              <select value={rate} onChange={(e) => setRate(+e.target.value)}>
                <option value="0.25">¼×</option>
                <option value="0.5">½×</option>
                <option value="1">1×</option>
                <option value="2">2×</option>
              </select>
            </label>
          )}
          {view !== "Front" && (
            <button
              aria-pressed={cutaway}
              onClick={() => {
                if (!cutaway) {
                  setView("Side");
                  sceneRef.current?.reset("Side");
                }
                setCutaway(!cutaway);
              }}
            >
              {cutaway ? "Whole model" : "Cutaway"}
            </button>
          )}
          {active && replay && (
            <label>
              Replay
              <input
                type="range"
                min="0"
                max="32"
                value={frame}
                aria-label="Replay frame"
                onChange={(e) => {
                  const n = +e.target.value;
                  pause(true);
                  onFrame(n);
                  if (animation.current)
                    animation.current.material.uniforms.clock.value = n * 5;
                  sceneRef.current?.draw();
                }}
              />
              <output>{frame + 1} / 33</output>
            </label>
          )}
          {active && !replay && (
            <label>
              Particle timeline
              <input
                ref={snapshotPlayhead}
                type="range"
                min="0"
                max={snapshotCycle}
                defaultValue="0"
                aria-label="Snapshot playhead"
                onChange={(e) => {
                  pause(true);
                  if (animation.current)
                    animation.current.material.uniforms.clock.value =
                      +e.target.value;
                  sceneRef.current?.draw();
                }}
              />
            </label>
          )}
          {cutaway && <small>Near half removed · airflow unchanged</small>}
        </div>
      )}
      {active && (
        <label className="wind-detail">
          Wind detail
          <input
            type="range"
            min="1"
            max="5"
            step="1"
            value={detail}
            aria-label="Wind detail"
            onChange={(e) => setDetail(+e.target.value)}
          />
          <output>
            {["Sparse", "Normal", "More", "Dense", "Max"][detail - 1]}
          </output>
          <small>
            {replay ? "More particles" : "More paths and closer dots"}
          </small>
        </label>
      )}
    </>
  );
}
