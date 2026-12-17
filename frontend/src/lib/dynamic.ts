/// <reference types="@webgpu/types" />
import shader from "./dynamic.wgsl?raw";
import { cells, nx, ny, nz } from "./airfield";

// The reduced-resolution GPU port uses the same collision model and
// boundary treatment as Metal, with a shorter lattice warm-up and cadence.
export async function dynamicAdapter() {
  const adapter = await navigator.gpu?.requestAdapter();
  return adapter &&
    adapter.limits.maxStorageBufferBindingSize >= cells * 19 * 4 &&
    adapter.limits.maxStorageBuffersPerShaderStage >= 5
    ? adapter
    : null;
}

export async function recordDynamic(
  fluid: Uint8Array,
  progress: (fraction: number) => void,
) {
  const adapter = await dynamicAdapter();
  if (!adapter)
    throw Error("Dynamic airflow is unavailable. Try an airflow snapshot.");
  const device = await adapter.requestDevice();
  const storage = GPUBufferUsage.STORAGE;
  const frameCount = 33,
    warmup = 600,
    interval = 20;
  const last = warmup + (frameCount - 1) * interval;
  const stride = device.limits.minUniformBufferOffsetAlignment;
  try {
    const make = (size: number, usage: number) =>
      device.createBuffer({ size, usage });
    const module = device.createShaderModule({ code: shader });
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "advance" },
    });
    const a = make(cells * 19 * 4, storage),
      b = make(cells * 19 * 4, storage);
    const mask = make(cells * 4, storage | GPUBufferUsage.COPY_DST);
    const snapshot = make(cells * 32, storage | GPUBufferUsage.COPY_SRC);
    const failed = make(4, storage | GPUBufferUsage.COPY_SRC);
    const params = make(
      stride * (last + 1),
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    const staging = make(
      cells * 32 + 4,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    );
    device.queue.writeBuffer(mask, 0, Uint32Array.from(fluid));
    const steps = new Uint32Array((stride * (last + 1)) / 4);
    for (let i = 0; i <= last; i++) {
      steps[(i * stride) / 4] = i;
      steps[(i * stride) / 4 + 1] = Number(
        i >= warmup && (i - warmup) % interval === 0,
      );
    }
    device.queue.writeBuffer(params, 0, steps);
    const frames: Float32Array[] = [];
    const cp = new Float32Array(cells);
    const pressureSlices: Float32Array[] = [];
    for (let i = 0; i <= last;) {
      const end = i === 0 ? 0 : Math.min(i + interval - 1, last);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      for (; i <= end; i++) {
        const [from, to] = i % 2 ? [b, a] : [a, b];
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              ...[from, to, mask, snapshot].map((buffer, binding) => ({
                binding,
                resource: { buffer },
              })),
              {
                binding: 4,
                resource: { buffer: params, offset: stride * i, size: 8 },
              },
              { binding: 5, resource: { buffer: failed } },
            ],
          }),
        );
        pass.dispatchWorkgroups(Math.ceil(cells / 128));
      }
      pass.end();
      const record = end >= warmup;
      if (record)
        encoder.copyBufferToBuffer(snapshot, 0, staging, 0, cells * 32);
      encoder.copyBufferToBuffer(failed, 0, staging, cells * 32, 4);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const memory = staging.getMappedRange();
      if (new Uint32Array(memory, cells * 32, 1)[0])
        throw Error("The wake became unstable. Try an airflow snapshot.");
      if (record) {
        const raw = new Float32Array(memory);
        const velocity = new Float32Array(cells * 4);
        for (let j = 0; j < cells; j++) {
          const k = j * 8,
            p = j * 4;
          velocity[p] = raw[k];
          velocity[p + 1] = raw[k + 1];
          velocity[p + 2] = raw[k + 2];
          velocity[p + 3] = raw[k + 3];
          cp[j] = raw[k + 4];
        }
        frames.push(velocity);
        const middle = new Float32Array(nx * nz);
        for (let z = 0; z < nz; z++) {
          const start = ((nz - 1 - z) * ny + Math.floor(ny / 2)) * nx;
          middle.set(cp.subarray(start, start + nx), z * nx);
        }
        pressureSlices.push(middle);
      }
      staging.unmap();
      progress(end / last);
    }
    return { frames, cp, pressureSlices };
  } finally {
    device.destroy();
  }
}
