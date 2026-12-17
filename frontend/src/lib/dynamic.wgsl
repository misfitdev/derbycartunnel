const X = 84;
const Y = 38;
const N = X * Y * Y;
const U = 0.065;
const tau = 0.512;
const directions = array<vec3i, 19>(
  vec3i(0,0,0), vec3i(1,0,0), vec3i(-1,0,0), vec3i(0,1,0), vec3i(0,-1,0), vec3i(0,0,1), vec3i(0,0,-1),
  vec3i(1,1,0), vec3i(-1,-1,0), vec3i(1,-1,0), vec3i(-1,1,0), vec3i(1,0,1), vec3i(-1,0,-1),
  vec3i(1,0,-1), vec3i(-1,0,1), vec3i(0,1,1), vec3i(0,-1,-1), vec3i(0,1,-1), vec3i(0,-1,1)
);
struct Cell { velocity: vec4f, cp: f32, pad1: f32, pad2: f32, pad3: f32 };
struct Parameters { step: u32, record: u32 };
@group(0) @binding(0) var<storage, read> f: array<f32>;
@group(0) @binding(1) var<storage, read_write> g: array<f32>;
@group(0) @binding(2) var<storage, read> fluid: array<u32>;
@group(0) @binding(3) var<storage, read_write> snapshot: array<Cell>;
@group(0) @binding(4) var<uniform> parameters: Parameters;
@group(0) @binding(5) var<storage, read_write> failure: atomic<u32>;

fn weight(k: i32) -> f32 {
  return select(select(1.0 / 36.0, 1.0 / 18.0, k < 7), 1.0 / 3.0, k == 0);
}

fn equilibrium(k: i32, rho: f32, u: vec3f) -> f32 {
  let a = dot(vec3f(directions[k]), u);
  return rho * weight(k) * (1.0 - 1.5 * dot(u,u) + a * (3.0 + 4.5 * a));
}

@compute @workgroup_size(128)
fn advance(@builtin(global_invocation_id) gid: vec3u) {
  let id = i32(gid.x);
  if (id >= N || fluid[id] == 0u) { return; }
  let x = id % X;
  let y = id / X % Y;
  let z = id / (X * Y);
  let init = parameters.step == 0u;
  let inlet = vec3f(U * min(1.0, f32(parameters.step) / 290.0), 0.0, 0.0);
  var h: array<f32, 19>;
  var rho = 1.0;
  var u = inlet;
  if (!init) {
    rho = 0;
    u = vec3f(0);
    let i = id - i32(x == X-1) + i32(x == 0);
    for (var k = 0; k < 19; k++) {
      let d = directions[k];
      let p = i - d.x + X * ((Y+y-d.y)%Y-y+Y*((Y+z-d.z)%Y-z));
      let reverse = select(((k-1)^1)+1, 0, k == 0);
      let value = select(f[reverse*N+i], f[k*N+p], fluid[p] != 0u);
      h[k] = value;
      rho += value;
      u += vec3f(d) * value;
    }
    if (!(rho > 0.7 && rho < 1.3)) { atomicStore(&failure, 1u); return; }
    u /= rho;
  }
  let targetVelocity = select(u, inlet, x == 0);
  let density = select(rho, 1.0 + 1.73205 * (u.x - U), x == X-1);
  if (parameters.record != 0u) {
    snapshot[id].velocity = vec4f(targetVelocity/U, 1.0);
    snapshot[id].cp = 2.0 * (density - 1.0) / (3.0 * U * U);
  }
  var diag = vec3f(0);
  var off = vec3f(0);
  var neq: array<f32, 19>;
  for (var k = 0; k < 19; k++) {
    let d = vec3f(directions[k]);
    let eq = equilibrium(k, rho, u);
    if (init) { h[k] = eq; }
    let q = h[k] - eq;
    if (x == 0 || x == X-1) { h[k] = q + equilibrium(k, density, targetVelocity); }
    neq[k] = q;
    diag += q * d * d;
    off += q * d * d.yzx;
  }
  let stress = sqrt(2.0 * (dot(diag, diag) + 2.0 * dot(off, off)));
  let omega = 2.0 / (tau + sqrt(tau*tau + 18.0*0.16*0.16*stress/rho));
  for (var k = 0; k < 19; k++) { g[k*N+id] = h[k] - omega*neq[k]; }
}
