import { windTrails } from "./wind";
import { decodePressure, dynamicPressure, racePressureLimit } from "./pressure";
import type { Result } from "./types";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  track,
  finish,
  flat,
  foot,
  gateInset,
  brakeLength,
} from "./racePhysics";
import { wheelHardware } from "./garage";
import { trackPaint, type TrackName, type TrackRacer } from "./raceTracks";

export type RaceCamera = "Chase" | "Trackside" | "Grandstand" | "Photo finish";
export type TrackSide = "left" | "right";

const trackSpacing = 0.2;
const railOffset = 0.073;
const railWidth = 0.009;

function markings(color: string) {
  const c = document.createElement("canvas");
  c.width = 4096;
  c.height = 256;
  const g = c.getContext("2d")!;
  const wood = g.createLinearGradient(0, 0, 0, 256);
  wood.addColorStop(0, "#c28b56");
  wood.addColorStop(0.54, "#f0c98e");
  wood.addColorStop(1, "#d1a069");
  g.fillStyle = wood;
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 200; i++) {
    g.fillStyle = "rgba(89,43,15,.07)";
    g.fillRect((i * 379) % 4096, (i * 67) % 256, 320 + i * 2, 1);
  }
  g.fillStyle = "#23354a";
  g.fillRect(0, 0, 4096, 18);
  g.fillRect(0, 238, 4096, 18);
  g.fillStyle = color;
  g.fillRect(0, 4, 4096, 10);
  g.fillRect(0, 242, 4096, 10);
  g.fillStyle = "#935930";
  for (let x = 0; x < 4096; x += 128) {
    g.fillRect(x, 18, 2, 24);
    g.fillRect(x, 214, 2, 24);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Build strips in track coordinates so rails, lane edges and painted lines
// follow exactly the same transition as the motion integrator.
export function raceScene(host: HTMLDivElement, entries: TrackRacer[]) {
  const tracks = entries.map(({ track }) => track);
  function trackY(name: TrackName) {
    return (tracks.indexOf(name) - (tracks.length - 1) / 2) * trackSpacing;
  }
  const trackSpan = (tracks.length - 1) * trackSpacing;
  const trackEdge = trackSpan / 2 + railOffset + railWidth / 2;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  const pixelLimit = Math.min(1.5, window.devicePixelRatio);
  renderer.setPixelRatio(pixelLimit);
  host.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const closeFog = new T.FogExp2(0x101c29, 0.52);
  scene.fog = closeFog;
  const sun = new T.DirectionalLight(0xffeed9, 2.1);
  sun.position.set(-2, -3, 6);
  scene.add(sun, new T.HemisphereLight(0xffffff, 0x8997bd, 1.7));
  const textures = tracks.map((name) => markings(trackPaint[name]));
  function strip(
    y: number,
    w: number,
    h: number,
    paint: string,
    start = -gateInset,
    end = finish + brakeLength,
    texture?: T.Texture,
  ) {
    const xyz: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    const n = Math.ceil((end - start) / 0.018);
    for (let i = 0; i <= n; i++) {
      const s = start + ((end - start) * i) / n;
      const { x, z, angle } = track(s);
      for (const side of [-1, 1]) {
        xyz.push(
          x + h * Math.sin(angle),
          y + (side * w) / 2,
          z + h * Math.cos(angle),
        );
        uv.push(s / (8 * foot), (side + 1) / 2);
      }
      const k = i * 2;
      if (i) idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(idx);
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({ color: paint, map: texture ?? null }),
    );
    scene.add(m);
  }
  for (const [i, name] of tracks.entries()) {
    const y = trackY(name);
    strip(y, 0.144, 0, "#ffffff", undefined, undefined, textures[i]);
    strip(y, 0.037, 0.005, "#b58a57");
    strip(y, 0.033, 0.0052, "#f2cd96");
    for (const sign of [-1, 1]) {
      strip(y + sign * railOffset, railWidth, 0.006, "#8793ae");
      strip(y + sign * 0.064, 0.018, -0.012, "#263950");
    }
  }
  function box(
    w: number,
    d: number,
    h: number,
    color: string,
    x: number,
    y: number,
    z: number,
  ) {
    const m = new T.Mesh(
      new T.BoxGeometry(w, d, h),
      new T.MeshStandardMaterial({ color }),
    );
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  }
  const end = track(finish);
  const staticMarkings: T.Mesh[] = [];
  for (const name of tracks) {
    const y = trackY(name);
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 3; j++)
        staticMarkings.push(
          box(
            0.016,
            0.016,
            0.001,
            (i + j) % 2 ? "#182331" : "#ffffff",
            end.x + (j - 1) * 0.016,
            y + (i - 4) * 0.016,
            0.006,
          ),
        );
    for (let k = 0; k * foot < finish; k += 2) {
      const pos = track(k * foot);
      const flag = box(
        0.032,
        0.014,
        0.025,
        trackPaint[name],
        pos.x,
        y + railOffset,
        pos.z,
      );
      flag.rotation.y = pos.angle;
      staticMarkings.push(flag);
    }
  }
  const start = track(0);
  const gates = entries.map(({ track }) => {
    const gate = box(
      0.004,
      0.006,
      0.054,
      trackPaint[track],
      start.x,
      trackY(track),
      start.z,
    );
    gate.rotation.y = start.angle;
    gate.translateZ(0.024);
    gate.translateX(0.002);
    return gate;
  });
  const markingGeometry = staticMarkings.map((mesh) => {
    mesh.updateMatrix();
    const geometry = mesh.geometry.applyMatrix4(mesh.matrix);
    const color = (mesh.material as T.MeshStandardMaterial).color;
    const positions = geometry.getAttribute("position");
    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    return geometry;
  });
  const combined = mergeGeometries(markingGeometry);
  staticMarkings.forEach((mesh) => {
    scene.remove(mesh);
    mesh.geometry.dispose();
    (mesh.material as T.Material).dispose();
  });
  scene.add(
    new T.Mesh(combined!, new T.MeshStandardMaterial({ vertexColors: true })),
  );
  const ticks: { mesh: T.Mesh; lane: number; axle: number; radius: number }[] =
    [];
  const baseMeshes: T.Mesh[] = [];
  const vehicles = entries.map(({ model, track }, i) => {
    const group = new T.Group();
    const m = new T.Mesh(
      model.geometry,
      new T.MeshStandardMaterial({
        color: model.demo ? 0xffffff : 0xff7846,
        vertexColors: model.demo,
        side: T.DoubleSide,
      }),
    );
    m.scale.setScalar(0.001);
    m.rotation.z = Math.PI;
    m.position.z = -model.geometry.boundingBox!.min.z * 0.001;
    group.add(m);
    baseMeshes.push(m);
    // Flat paint marks on the circular wheel faces show rolling in slow
    // motion. Never assume where the wheels of a complete upload are.
    const hardware = wheelHardware(model);
    if (hardware) {
      const radius = hardware.radius / 1000;
      const outside = hardware.outside / 1000;
      for (const x of hardware.axles) {
        const axle = -x / 1000;
        const tick = new T.Mesh(
          new T.CircleGeometry(0.0011, 12),
          new T.MeshBasicMaterial({ color: trackPaint[track] }),
        );
        tick.rotation.x = Math.PI / 2;
        tick.position.y = -outside - 0.0001;
        group.add(tick);
        ticks.push({ mesh: tick, lane: i, axle, radius });
      }
    }
    // Project the actual outline onto the track. A ring casts a ring.
    const shadow = new T.Mesh(
      model.geometry,
      new T.MeshBasicMaterial({ color: 0x916a4b, side: T.DoubleSide }),
    );
    shadow.scale.set(0.001, 0.001, 0.000001);
    shadow.rotation.z = Math.PI;
    shadow.position.z = 0.0062;
    group.add(shadow);
    group.position.y = trackY(track);
    scene.add(group);
    return group;
  });
  const markers = vehicles.map((car, i) => {
    const marker = new T.Mesh(
      new T.ConeGeometry(0.012, 0.028, 3),
      new T.MeshBasicMaterial({
        color: trackPaint[entries[i].track],
        depthTest: false,
      }),
    );
    marker.rotation.x = -Math.PI / 2;
    const body = baseMeshes[i].geometry.boundingBox!;
    marker.position.z = (body.max.z - body.min.z) * 0.001 + 0.034;
    marker.renderOrder = 5;
    car.add(marker);
    return marker;
  });
  const noses = entries.map(
    (e) => -e.model.geometry.boundingBox!.min.x * 0.001,
  );
  const showBowl = entries.some(
    (e) => e.mounted && e.model.demo && e.name === "Parachute",
  );
  const camera = new T.PerspectiveCamera(36, 1, 0.005, 60);
  camera.up.set(0, 0, 1);
  const overhead = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 8);
  // A spectator stands one foot past the transition with eyes four feet up.
  const rampExit = track(flat + foot);
  const tracksideEye = new T.Vector3(
    rampExit.x,
    trackEdge + 10 * foot,
    rampExit.z + 4 * foot,
  );
  const grandstandEye = new T.Vector3(
    end.x + 8 * foot,
    trackEdge + 5 * foot,
    end.z + 5 * foot,
  );
  const aim = new T.Vector3();
  const point = new T.Vector3();
  const bodyCorners = baseMeshes.map((mesh) => {
    mesh.updateMatrix();
    const { min, max } = mesh.geometry.boundingBox!;
    const corners = [];
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z])
          corners.push(new T.Vector3(x, y, z).applyMatrix4(mesh.matrix));
    return corners;
  });

  // Keep the eye fixed and swivel toward the pack. Fit the lens to the
  // projected cars, so distance up the ramp doesn't shrink them to dots.
  let frameHeight = 1;
  function frameSpectators() {
    camera.updateMatrixWorld();
    let left = Infinity,
      right = -Infinity,
      top = -Infinity,
      bottom = Infinity;
    function include(local: T.Vector3, car: T.Group) {
      point
        .copy(local)
        .applyMatrix4(car.matrix)
        .applyMatrix4(camera.matrixWorldInverse);
      const x = point.x / -point.z,
        y = point.y / -point.z;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.max(top, y);
      bottom = Math.min(bottom, y);
    }
    for (const [i, car] of vehicles.entries()) {
      if (lifted[i] && distances.some((d) => d > 0)) continue;
      car.updateMatrix();
      for (const corner of bodyCorners[i]) include(corner, car);
      if (markers[i].visible) include(markers[i].position, car);
    }
    // The timer strip overlays the lower edge for one or two lanes.
    const inset = entries.length <= 2 ? Math.min(0.42, 87 / frameHeight) : 0;
    const available = 1 - inset;
    const depth = camera.position.distanceTo(aim);
    // From the grandstand the cars are nearly head-on at the gate.
    // Ease in the extra track margin as they come down the ramp.
    const margin =
      view === "Grandstand"
        ? 0.15 * T.MathUtils.smoothstep(Math.max(...distances), 0, flat)
        : 0.15;
    const height =
      (1 + margin) *
      Math.max(
        (view === "Grandstand" ? 0.3 : 0.36) / depth,
        (right - left) / (camera.aspect * 0.78),
        (top - bottom) / (available * 0.72),
      );
    camera.zoom = (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2))) / height;
    // Shift the crop into the clear area above the timers.
    const width = frameHeight * camera.aspect;
    camera.setViewOffset(
      width,
      frameHeight,
      (frameHeight * (left + right)) / (2 * height),
      frameHeight * (inset / 2 - (top + bottom) / (2 * height)),
      width,
      frameHeight,
    );
    renderer.render(scene, camera);
  }

  // Look perpendicular to the track under the pack. A world-vertical
  // view foreshortens cars on the ramp and makes them grow on the flat.
  function framePhotoFinish(angle: number) {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const aspect = camera.aspect;
    let framing = Math.max(0.29 / aspect, trackEdge + Math.abs(aim.y));
    for (const [lane, car] of vehicles.entries()) {
      if (lifted[lane]) continue;
      car.updateMatrix();
      for (const corner of bodyCorners[lane]) {
        point.copy(corner).applyMatrix4(car.matrix).sub(aim);
        // Fit along the camera’s horizontal axis, tangent to the track.
        const horizontal =
          Math.abs(point.x * cos - point.z * sin) / (aspect * 0.84);
        const vertical =
          Math.abs(point.y) / (vehicles.length > 2 ? 0.82 : 0.69);
        framing = Math.max(framing, horizontal, vertical);
      }
    }
    // Multi-lane timers sit outside the camera, so use the extra vertical space.
    framing *= vehicles.length > 2 ? 1.04 : 1.25;
    overhead.left = -framing * aspect;
    overhead.right = -overhead.left;
    overhead.top = framing;
    overhead.bottom = -framing;
    overhead.updateProjectionMatrix();
    overhead.position.set(aim.x + 3 * sin, aim.y, aim.z + 3 * cos);
    overhead.lookAt(aim);
    renderer.render(scene, overhead);
  }
  const overlayGroups = vehicles.map((car, i) => {
    const overlay = new T.Group();
    overlay.rotation.z = Math.PI;
    overlay.position.z = baseMeshes[i].position.z;
    car.add(overlay);
    return overlay;
  });
  const trails: (ReturnType<typeof windTrails> | undefined)[] = [];
  const resultsScale: number[] = [];
  const surfaces: (T.Mesh<T.BufferGeometry, T.ShaderMaterial> | undefined)[] =
    [];
  function disposeOverlay() {
    overlayGroups.forEach((group, i) => {
      group.traverse((object) => {
        if (object instanceof T.Mesh || object instanceof T.Points) {
          // Pressure shares the car mesh. Wind trails own their geometry.
          if (object.geometry !== baseMeshes[i].geometry)
            object.geometry.dispose();
          object.material.dispose();
        }
      });
      group.clear();
    });
    trails.length = 0;
    surfaces.length = 0;
  }
  function loadOverlay(results: (Result | null)[]) {
    disposeOverlay();
    results.forEach((result, i) => {
      if (!result) return;
      resultsScale[i] = result.pressure?.scale ?? 0;
      if (result.streamlines?.length) {
        const wind = windTrails(result.streamlines, 1);
        overlayGroups[i].add(wind);
        trails[i] = wind;
      }
      if (!result.pressure) return;
      const { bytes, cellsPerMM, offset } = decodePressure(result.pressure);
      const [width, height, depth] = result.pressure.size;
      const volume = new T.Data3DTexture(bytes, width, height, depth);
      volume.format = T.RedFormat;
      volume.needsUpdate = true;
      const material = new T.ShaderMaterial({
        side: T.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          q: { value: 0 },
          limit: { value: racePressureLimit },
          volume: { value: volume },
          cellsPerMM: { value: cellsPerMM },
          offset: { value: new T.Vector3().fromArray(offset) },
        },
        vertexShader: `
          uniform float cellsPerMM;
          uniform vec3 offset;
          varying vec3 gridPoint;
          varying vec3 surfaceNormal;
          void main() {
            gridPoint = position * cellsPerMM + offset;
            surfaceNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          }`,
        fragmentShader: `
          uniform float q, limit;
          uniform highp sampler3D volume;
          varying vec3 gridPoint;
          varying vec3 surfaceNormal;
          void main() {
            // Interpolate position, not pressure. A box has no vertices
            // near the high-pressure center of its nose.
            ivec3 cell = ivec3(floor(gridPoint));
            ivec3 size = textureSize(volume, 0);
            float sum = 0., weight = 0.;
            for (int z = -1; z <= 1; z++)
            for (int y = -1; y <= 1; y++)
            for (int x = -1; x <= 1; x++) {
              ivec3 at = cell + ivec3(x,y,z);
              if (any(lessThan(at, ivec3(0))) || any(greaterThanEqual(at, size))) continue;
              vec3 d = vec3(at) + .5 - gridPoint;
              float r2 = dot(d,d);
              if (r2 > 1.65 * 1.65) continue;
              float code = round(texelFetch(volume, at, 0).r * 255.);
              if (code == 0.) continue; // Solid or unresolved cell.
              float w = 1. / max(r2, .08);
              sum += w * (code - 128.) * (4. / 127.);
              weight += w;
            }
            if (weight == 0.) discard;
            float delta = clamp(q * (sum / weight) / limit, -1., 1.);
            vec3 tint = delta < 0. ? vec3(.6,.37,.82) : vec3(.9,.4,.17);
            vec3 color = mix(vec3(.94,.90,.86),tint,abs(delta));
            float light = .81 + .19 * abs(dot(normalize(surfaceNormal),normalize(vec3(-.2,-.4,1.))));
            gl_FragColor = vec4(color * light, 1.);
          }`,
      });
      material.addEventListener("dispose", () => volume.dispose());
      const mesh = new T.Mesh(baseMeshes[i].geometry, material);
      mesh.scale.setScalar(0.001);
      surfaces[i] = mesh;
      overlayGroups[i].add(mesh);
    });
  }
  let overlay = {
    airflow: false,
    pressure: false,
    lane: "all",
    speeds: entries.map(() => 0),
  };
  function setOverlay(settings: typeof overlay) {
    overlay = settings;
  }

  const rearPivots = entries.map(({ model }) => {
    const hardware = wheelHardware(model);
    return (hardware ? Math.max(...hardware.axles) : 55.5625) / 1000;
  });
  let lifted = entries.map(() => false);
  let distances = entries.map(() => 0),
    view: RaceCamera = "Chase",
    viewSide: TrackSide = "right";
  let lastFrame = 0;
  let frameAverage = 16.7;
  let samples = 0;
  function fitResolution(playing: boolean) {
    if (!playing) {
      lastFrame = 0;
      return;
    }
    const now = performance.now();
    const delta = now - lastFrame;
    if (lastFrame && delta < 250) {
      frameAverage = frameAverage * 0.9 + delta * 0.1;
      if (++samples % 15 === 0) {
        const current = renderer.getPixelRatio();
        const next =
          frameAverage > 27
            ? Math.max(0.55, current * 0.8)
            : frameAverage < 17.5
              ? Math.min(pixelLimit, current * 1.08)
              : current;
        if (next !== current) renderer.setPixelRatio(next);
      }
    }
    lastFrame = now;
  }
  function draw(
    s = distances,
    mode = view,
    playing = false,
    side = viewSide,
    tipped = lifted,
  ) {
    lifted = tipped;
    fitResolution(playing);
    distances = s;
    view = mode;
    viewSide = side;
    markers.forEach((marker) => {
      marker.visible = mode === "Grandstand";
    });
    scene.fog = mode === "Chase" ? closeFog : null;
    for (const [i, car] of vehicles.entries()) {
      const visible =
        overlay.lane === "all" || overlay.lane === entries[i].track;
      const speed = overlay.speeds[i] ?? 0;
      const trail = trails[i];
      if (trail) {
        trail.visible = visible && overlay.airflow && speed > 0.01;
        trail.material.uniforms.strength.value = Math.min(1, speed / 3);
        trail.material.uniforms.clock.value =
          s[i] / (0.6 / (resultsScale[i] || 200));
        trail.material.uniforms.viewport.value.set(
          host.clientWidth,
          host.clientHeight,
        );
      }
      const surface = surfaces[i];
      if (surface) {
        surface.visible = visible && overlay.pressure;
        surface.material.uniforms.q.value = dynamicPressure(1.225, speed);
      }
      const p = track(s[i] - noses[i]);
      car.position.x = p.x;
      car.position.z = p.z;
      car.rotation.y = p.angle;
      if (lifted[i]) {
        // Illustrate loss of support about the rear contact point.
        car.rotation.y -= 0.18;
        car.position.x +=
          rearPivots[i] * (Math.cos(car.rotation.y) - Math.cos(p.angle));
        car.position.z +=
          rearPivots[i] * (Math.sin(p.angle) - Math.sin(car.rotation.y));
      }
      gates[i].visible = s[i] === 0;
    }
    for (const { mesh, lane, axle, radius } of ticks) {
      const angle = s[lane] / radius;
      mesh.position.x = axle + radius * 0.93 * Math.sin(angle);
      mesh.position.z = radius * (1 + 0.93 * Math.cos(angle));
    }
    const lead = Math.max(0, ...s);
    const tail = Math.min(
      lead,
      ...s.flatMap((d, i) => (d === 0 && lead > 0 ? [] : [d - 2 * noses[i]])),
    );
    const gap = lead - tail;
    const mid = track((lead + tail) / 2);
    const sideDirection = side === "left" ? 1 : -1;
    if (mode === "Photo finish") {
      // Follow the cars until the stripe is about to enter the close shot.
      const approaching = T.MathUtils.smoothstep(
        lead,
        finish - 0.72,
        finish - 0.24,
      );
      const finishAim = end.x - 0.11;
      aim.set(T.MathUtils.lerp(mid.x, finishAim, approaching), -0.028, mid.z);
      framePhotoFinish(mid.angle);
    } else if (mode === "Grandstand" || mode === "Trackside") {
      camera.position.copy(
        mode === "Grandstand" ? grandstandEye : tracksideEye,
      );
      camera.position.y *= sideDirection;
      aim.set(mid.x, 0, mid.z + 0.04);
      camera.lookAt(aim);
      frameSpectators();
    } else {
      if (camera.zoom !== 0.8 || camera.view?.enabled) {
        camera.zoom = 0.8;
        camera.clearViewOffset();
      }
      const zoom = Math.max(
        1 + 1.7 * trackSpan,
        (gap + 0.22 + trackSpan * 0.55) / (0.55 * camera.aspect),
      );
      camera.position.set(
        mid.x + (showBowl ? 0.32 : 0.13) * zoom,
        sideDirection * 0.39 * zoom,
        mid.z + (showBowl ? 0.34 : 0.42) * zoom,
      );
      camera.lookAt(mid.x, sideDirection * 0.024, mid.z + 0.014);
      renderer.render(scene, camera);
    }
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    frameHeight = h;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  return {
    draw,
    loadOverlay,
    setOverlay,
    dispose() {
      observer.disconnect();
      disposeOverlay();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          if (!entries.some((e) => e.model.geometry === o.geometry))
            o.geometry.dispose();
          o.material.dispose();
        }
      });
      textures.forEach((tex) => tex.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
