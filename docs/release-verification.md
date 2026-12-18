# Will It Race? verification

The original local app is preserved by the annotated `derby-local-baseline-v1` tag at `98a9da8`. The [baseline screenshots and early previews](reference) record the transition to the revised race workspace.

## Numerical results

| Check | Result |
| --- | --- |
| Native versus browser geometry and drag | Across 15 models at 1 m/s and 1.225 kg/m³, projected area agreed at the reported precision. The maximum relative drag difference was 2.275 × 10⁻⁸, below the 1% target. |
| Native sphere wake at nominal Re 100 | L/D = 0.9814, about 11% above the published steady-flow midpoint of 0.885. |
| Race integration | The [race tests](../frontend/tests/tuning.spec.ts) check the Scouting America geometry, Duke’s incline and flat solutions, bend torque and energy, and a distance-based calculation for 930 combinations across the five car fixtures plus 30 cases using the ten object drag fixtures. The historical `finishSeconds` entries in `solver-fixtures.json` used the earlier track and friction model. Only their aerodynamic inputs apply to current races. |
| Reduced WebGPU dynamic airflow | Both solvers show reverse flow behind the sphere and the parachute and a jet through the upright donut. Center-slice wake lengths were 0.929 versus 0.964 sphere diameters and 0.935 versus 0.971 parachute lengths. WebGPU gave weaker reverse velocities and slower post-opening flow downstream of the donut. |
| Pressure | The reference-density test and stagnation sample distinguish the front of a sphere from its shoulder. Doubling physical speed quadruples the modeled pressure difference. |

Sources and measurements are in [solver-fixtures.json](reference/solver-fixtures.json), [dynamic-comparison.json](reference/dynamic-comparison.json), and [the numerical architecture](architecture.md). The dynamic centerline comparison uses the standard dynamic parameters on each engine. It is separate from the native nominal Re 100 benchmark. The wake extent reported here is the last reversed centerline sample inside the one-body-length window behind the model. The pressure and wake results support qualitative exploration.

### WASM selection

Keep C++/WASM for the shipping solver. The [bounded benchmark](reference/wasm-benchmark.json) measured 1.095 ms in C++ and 0.935 ms in Rust for the reference projection. The synthetic population collision was faster in Rust (0.429 ms versus 1.656 ms) with identical reported populations and face IDs. Peak allocated WASM memory was 16.0 MiB for C++ and 16.1 MiB for Rust. The gzip sizes were about 9.7 kB for the C++ module and 7.7 kB for the Rust prototype. The C++ module includes voxelization and the complete fluid solve. The Rust prototype has projection and an isolated fixed-velocity collision operation, so the module sizes and collision timing cannot predict a full Rust port's cost or speed. The C++ engine shares the native implementation and avoids supporting two complete solvers.

Run `sh engine/benchmark.sh` with Rust's `wasm32-unknown-unknown` target installed.

## Browser and playback checks

The donut-versus-parachute race, its pressure slices and its speed graph ran in Chromium, Firefox and WebKit on macOS at a 390 px viewport. Chromium also ran the browser-worker and encrypted-sharing regression suites against the local Worker. At a 1440 × 900 viewport, an isolated Chromium run sampled 60 rendered frame callbacks per second during ordinary Chase playback. This sample covers the test Mac and excludes physical tablet performance and hosted traffic. The race renderer batches static track markers and adapts its drawing resolution during playback.

[Phone workspace](reference/race-workspace/390x844-full.png) · [Desktop pressure and telemetry](reference/race-workspace/pressure-and-telemetry.png)

The snapshot playback test seeks backward and forward to the same particle image and verifies that the center slice stays fixed. The encrypted sharing test compares the received bare-model bundle's fitted STL with the source racer byte for byte, then races the received configuration with solver assets blocked. The donut-versus-parachute test checks the result explanation tied to the measured drag loss.

## Cloudflare deployment

### Static baseline preview

The [hosted baseline](https://will-it-race-preview.tucker-abf.workers.dev) runs on Workers Static Assets. Version `b2f9ebf5-c522-412f-86a1-0681434b174e` was deployed on 2026-12-16 using Wrangler OAuth with Workers access. That version served the browser solver, built-in replays, and race workspace with sharing disabled and zero storage bindings.

```sh
VITE_PRIVATE_SHARING=false npm --prefix frontend run build -- --outDir .wrangler/baseline
wrangler deploy --config wrangler.baseline.jsonc
```

The hosted donut-versus-parachute smoke test passed in Chromium, Firefox, and WebKit. The hosted Chromium suite also passed custom STL calculation and IndexedDB replay after refresh. Cloudflare served the solver as `application/wasm`, and the share endpoint returned HTTP 404.

### Static production release

The approved static build was promoted to [pinewood.dadcave.net](https://pinewood.dadcave.net) on 2026-12-16 as Cloudflare Worker version `327e881e-40c7-48de-8d9a-364708a12534`. That version uses the custom domain with zero storage bindings and returns HTTP 404 for the share endpoint. The iPad, Chromebook, and classroom projector checks were skipped with the owner's approval. The production HTTPS smoke test covered the donut-versus-parachute race, pressure and telemetry, and a custom STL snapshot with a cached reload.

### Private sharing rollout

On 2026-12-16, private sharing was enabled on the hosted preview as version `7772ab38-fa4a-49a4-bbc2-f9463dcdfef6` and [production](https://pinewood.dadcave.net) as version `a14eb53b-fb51-46ed-9bc6-9196085ceabb`. Each stores encrypted replay bundles in a separate Standard R2 bucket with public bucket access disabled.

| Deployment | R2 bucket | Application storage cap |
| --- | --- | ---: |
| Preview | `will-it-race-preview-replays` | 100 MB |
| Production | `will-it-race-replays` | 8 GB |

Both buckets have a 90-day lifecycle rule. The Worker enforces the expiration timestamp on every read. A Durable Object reserves storage before accepting a write, and each upload is limited to 5 MB. The account's other buckets reported about 11 MB of stored data when the caps were set. The combined app caps fit within the account's 10 GB-month R2 Standard free storage allocation at that usage. Request and Durable Object usage have separate quotas. [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)

The preview test recovered the exact fitted racer in a fresh browser with solver assets blocked. It checked the server's 90-day expiration timestamp and rejected oversized uploads over HTTPS. A local Worker with a 64-byte cap accepted the first 40-byte upload and rejected a second one without reserving more storage.

The production check created a private link, fetched the ciphertext with cache disabled, reopened the replay and pressure view in a fresh browser, and raced the copied configuration with solver assets blocked. Cloudflare published the production address in public DNS. The test used that address while the local resolver still held a negative cache entry.

```sh
VITE_PRIVATE_SHARING=true npm --prefix frontend run build
wrangler deploy --config wrangler.jsonc
# After the hosted preview passes:
wrangler deploy --config wrangler.production.jsonc
```
