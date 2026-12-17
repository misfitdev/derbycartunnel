use std::alloc::{alloc, dealloc, Layout};
use std::slice;

#[no_mangle]
pub extern "C" fn reserve(bytes: usize) -> *mut u8 {
    unsafe { alloc(Layout::from_size_align(bytes, 8).unwrap()) }
}

#[no_mangle]
pub unsafe extern "C" fn release(address: *mut u8, bytes: usize) {
    dealloc(address, Layout::from_size_align(bytes, 8).unwrap());
}

#[no_mangle]
pub unsafe extern "C" fn raster(mesh: *const f64, count: usize, axis: usize, output: *mut i32) -> i32 {
    const N: usize = 512;
    let vertices = slice::from_raw_parts(mesh, count * 9);
    let ids = slice::from_raw_parts_mut(output, 2 * N * N);
    ids.fill(-1);
    let mut near = vec![513.0; N * N];
    let mut far = vec![-1.0; N * N];
    let u = (axis + 1) % 3;
    let v = (axis + 2) % 3;
    let mut budget = 150_000_000;
    for (face, triangle) in vertices.chunks_exact(9).enumerate() {
        if triangle.iter().any(|&p| !(-1e-6..=512.000001).contains(&p)) {
            return 1;
        }
        let (a, b, c) = (&triangle[..3], &triangle[3..6], &triangle[6..]);
        let (du, dv, eu, ev) = (b[u] - a[u], b[v] - a[v], c[u] - a[u], c[v] - a[v]);
        let det = du * ev - dv * eu;
        if det.abs() < 1e-14 {
            continue;
        }
        let lo = |k: usize| a[k].min(b[k]).min(c[k]) as usize;
        let hi = |k: usize| (a[k].max(b[k]).max(c[k]) as usize).min(N - 1);
        let (x0, x1, y0, y1) = (lo(u), hi(u), lo(v), hi(v));
        budget -= ((x1 - x0 + 1) * (y1 - y0 + 1)) as i32;
        if budget < 0 {
            return 1;
        }
        for y in y0..=y1 {
            for x in x0..=x1 {
                let p = x as f64 + 0.5 - a[u];
                let q = y as f64 + 0.5 - a[v];
                let s = (p * ev - q * eu) / det;
                let r = (q * du - p * dv) / det;
                if s >= -1e-10 && r >= -1e-10 && s + r <= 1.0 + 1e-10 {
                    let i = y * N + x;
                    let depth = a[axis] + s * (b[axis] - a[axis]) + r * (c[axis] - a[axis]);
                    if depth < near[i] {
                        near[i] = depth;
                        ids[i] = face as i32;
                    }
                    if depth > far[i] {
                        far[i] = depth;
                        ids[N * N + i] = face as i32;
                    }
                }
            }
        }
    }
    0
}

#[no_mangle]
pub unsafe extern "C" fn collision(populations: *mut f32, count: usize) {
    const DX: [i32; 19] = [0,1,-1,0,0,0,0,1,-1,1,-1,1,-1,1,-1,0,0,0,0];
    const SPEED: f32 = 0.065;
    const OMEGA: f32 = 1.0 / 0.59;
    let base = 1.0 - 1.5 * (SPEED * SPEED);
    for f in slice::from_raw_parts_mut(populations, count * 19).chunks_exact_mut(19) {
        for k in 0..19 {
            let weight = if k == 0 { 1.0 / 3.0 } else if k < 7 { 1.0 / 18.0 } else { 1.0 / 36.0 };
            let dot = DX[k] as f32 * SPEED;
            f[k] += OMEGA * (weight * (base + dot * (3.0 + 4.5 * dot)) - f[k]);
        }
    }
}
