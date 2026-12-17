import { airRGB } from "./airColors";
import * as T from "three";
import type { Streamlines } from "./types";

// One mesh for all trails. Each pair of vertices expands into a camera-facing
// ribbon. Sample number is elapsed simulation time, not distance along the line.
export function windTrails(
  paths: Streamlines,
  metersPerSceneUnit: number,
  births?: number[] | null,
) {
  const replay = !!births;
  const positions: number[] = [],
    tangents: number[] = [],
    colors: number[] = [],
    samples: number[] = [],
    indices: number[] = [];
  // Show a distributed subset of the original rake at the sparsest setting.
  const order = paths.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
  function rank(i: number) {
    return i < 58 ? (i % 2) * 29 + Math.floor(i / 2) : i;
  }
  const ends: number[] = [];
  const slow: number[] = [],
    slowEnds: number[] = [];
  const frontSamples: number[] = [],
    frontEnds: number[] = [];
  order.forEach((id) => {
    const path = paths[id];
    const phase = ((id * 0.61803398875) % 1) * 40;
    path.forEach(([x, y, z, speed], i) => {
      const prev = path[Math.max(0, i - 1)],
        next = path[Math.min(path.length - 1, i + 1)];
      const start = positions.length / 3;
      frontSamples.push(start);
      if (speed < 0.18) slow.push(start);
      const rgb = airRGB(speed).map((c) => c / 255);
      for (const side of [-1, 1]) {
        colors.push(...rgb);
        positions.push(x, y, z);
        tangents.push(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
        samples.push(
          side,
          births ? i + births[id] : i + phase,
          replay ? 1 : Math.min(1, i / 6, (path.length - 1 - i) / 6),
        );
      }
      if (i)
        indices.push(start - 2, start - 1, start, start, start - 1, start + 1);
    });
    ends.push(indices.length);
    slowEnds.push(slow.length);
    frontEnds.push(frontSamples.length);
  });
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("direction", new T.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute("trail", new T.Float32BufferAttribute(samples, 3));
  geometry.setAttribute("airColor", new T.Float32BufferAttribute(colors, 3));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      cut: { value: new T.Vector4(0, 0, 0, 0) },
      strength: { value: 1 },
      clock: { value: replay ? 10 : 0 },
      replay: { value: replay },
      period: { value: 40 },
      viewport: { value: new T.Vector2() },
    },
    vertexShader: `
    attribute vec3 direction;
    attribute vec3 trail;
    attribute vec3 airColor;
    uniform vec2 viewport;
    uniform vec4 cut;
    varying vec3 v;
    varying vec3 ink;
    void main(){
      v=trail; ink=airColor;
      // In profile views fade out paths in front of and behind the car.
      float layer=abs(dot(modelMatrix*vec4(position,1.),cut));
      v.z*=1.-smoothstep(.45,1.05,layer);
      vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);
      vec4 t=projectionMatrix*modelViewMatrix*vec4(direction,0.);
      vec2 axis=(t.xy*p.w-p.xy*t.w)*viewport;
      vec2 normal=vec2(-axis.y,axis.x)/max(length(axis),0.00001);
      p.xy+=normal*trail.x*6.0*p.w/viewport;
      gl_Position=p;
    }`,
    fragmentShader: `
    uniform float clock,period,strength;
    uniform bool replay;
    varying vec3 v;
    varying vec3 ink;
    void main(){
      float age=replay ? clock-v.y : mod(clock-v.y,period);
      if(replay && (age<-.8 || age>15.)) discard;
      float pulse=(1.-smoothstep(0.,min(10.,period*.42),age))*smoothstep(0.,0.9,age);
      float head=1.-smoothstep(0.,1.4,abs(age-1.));
      float width=abs(v.x);
      float core=1.-smoothstep(0.,.37+.36*head,width);
      float glow=1.-smoothstep(.0,1.,width);
      float alpha=(core*(.39*min(1.,period/40.)+.61*pulse)+glow*.23*pulse)*v.z;
      if(replay) alpha=(core*.95+glow*.52)*(1.-smoothstep(1.,15.,age))*v.z;
      gl_FragColor=vec4(mix(ink,vec3(1.),.24*head),alpha * strength);
    }`,
  });
  const mesh = new T.Mesh(geometry, material);
  // At low speeds a ribbon can be shorter than a pixel. Give its head
  // a fixed-size marker at the actual sample, using the same clock and cut.
  const markers = new T.BufferGeometry();
  markers.setIndex(slow);
  for (const attr of ["position", "trail", "airColor"])
    markers.setAttribute(attr, geometry.getAttribute(attr));
  const dots = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: material.uniforms,
    vertexShader: `
      attribute vec3 trail, airColor;
      uniform float clock, period;
      uniform bool replay;
      uniform vec4 cut;
      varying vec4 colorDot;
      void main(){
        float age=clock-trail.y;
        if(!replay) age=mod(age,period);
        float layer=abs(dot(modelMatrix*vec4(position,1.),cut));
        colorDot=vec4(airColor,trail.z*(1.-smoothstep(.45,1.05,layer)));
        gl_PointSize=6.;
        gl_Position=(age>=0. && age<1.) ? projectionMatrix*modelViewMatrix*vec4(position,1.) : vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      uniform float strength;
      varying vec4 colorDot;
      void main(){
        float r=length(gl_PointCoord-.5);
        vec3 ink=mix(colorDot.rgb,vec3(.72,.92,1.),smoothstep(.26,.39,r));
        gl_FragColor=vec4(ink,(1.-smoothstep(.38,.5,r))*colorDot.a * strength);
      }`,
  });
  const slowDots = new T.Points(markers, dots);
  mesh.add(slowDots);
  let frontMarkers: T.BufferGeometry | undefined;
  let frontDots: T.Points | undefined;
  let detailCount = paths.length;
  mesh.scale.setScalar(1 / metersPerSceneUnit);
  return Object.assign(mesh, {
    disposeMarkers() {
      markers.dispose();
      frontMarkers?.dispose();
      dots.dispose();
    },
    setFrontView(front: boolean) {
      if (front && !frontDots) {
        frontMarkers = new T.BufferGeometry();
        frontMarkers.setIndex(frontSamples);
        for (const attr of ["position", "trail", "airColor"])
          frontMarkers.setAttribute(attr, geometry.getAttribute(attr));
        frontMarkers.setDrawRange(0, frontEnds[detailCount - 1]);
        frontDots = new T.Points(frontMarkers, dots);
        mesh.add(frontDots);
      }
      material.visible = !front;
      slowDots.visible = !front;
      if (frontDots) frontDots.visible = front;
    },
    setDetail(level: number) {
      const count = replay
        ? [180, 430, 650, 860, paths.length][level - 1]
        : [29, 58, 98, 150, paths.length][level - 1];
      detailCount = Math.min(count, paths.length);
      markers.setDrawRange(0, slowEnds[detailCount - 1]);
      frontMarkers?.setDrawRange(0, frontEnds[detailCount - 1]);
      geometry.setDrawRange(0, ends[detailCount - 1]);
      material.uniforms.period.value = [60, 40, 30, 20, 15][level - 1];
    },
  });
}
