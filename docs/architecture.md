# How the tunnel works

## Coordinates and geometry

Three.js parses an upload, centers the triangles and exports those same triangles as binary STL for the browser solver. The samples are generated locally in the same format. Orbit controls move the camera. Sliders rotate the model with intrinsic XYZ Euler angles in degrees, using Three.js XYZ. Length, width and height are oriented extents along X, Y and Z. Wind travels from negative X toward positive X. Front is an orthographic silhouette viewed from upstream.

The browser accepts STL files up to 25 MiB. A Web Worker converts the selected units to meters and verifies that the longest side is 5–500 mm before rotation.

## Geometry estimate

For each of three axes, the WebAssembly module projects triangles onto a 512 × 512 grid spanning the other two extents. Barycentric depth tests retain the nearest and farthest faces for each pixel center. Occupied YZ pixels give the approximate frontal area A, including gaps and occlusion. Pixel dimensions are in physical units. Features smaller than a pixel may disappear.

For airflow along X, N and T are the respective means of squared X normal components at the first and last hits. A face square to the flow contributes 1, a nearly parallel face approaches 0. The leading face carries more weight than the trailing face. The exposed surface estimate S sums projected pixel areas times the absolute normal component for each near and far hit across all three views. For a convex body this recovers surface area up to sampling error because the squared normal components sum to one. Sealed faces are hidden. Deep recesses and gaps between parts can be undercounted.

```text
Re = density × speed × length / 0.0000181
Cd = 0.08 + 0.65 N + 0.12 T + (1.328 / sqrt(Re)) × S / A
drag in newtons = 0.5 × density × speed² × Cd × A
```

The first three coefficients are design assumptions with no wind-tunnel calibration. The final term borrows a laminar flat-plate friction approximation. The displayed Reynolds number uses the selected air conditions and a fixed dynamic viscosity in Pa·s. The formula misses separation, pressure recovery, rotating wheels, transition and ground effects. Differences in the last digits are not meaningful. Compare identical conditions. Physical testing is needed to establish an accurate ranking.

## Optional flow illustration

The C++ solver uses a 3D D3Q19 lattice Boltzmann scheme with a single relaxation time. Rays along all three axes mark surfaces and an exterior flood fill identifies sealed interiors. The grid is 84 × 38 × 38. The body spans at most 28 cells longitudinally and 14 across either transverse direction. A fixed equilibrium inlet, copied outlet, periodic transverse boundaries and halfway bounce-back approximate a body in a stream. The run starts with uniform flow and stops after 500 steps. The WebAssembly solver returns relative velocity vectors and a fluid mask. The map shows a vertical slice at the central Y index, with speed divided by inlet speed. Negative values mark solid cells.

Lattice speed is 0.065 and relaxation time is 0.59, giving kinematic viscosity 0.03 and length-based lattice Reynolds number at most about 61. This is a transient, dimensionless demonstration. It does not follow changes to physical speed or density, compute drag, or establish convergence. Small features and open shells can be poorly resolved. If the grid cannot resolve the body, the worker returns the estimate with a warning instead of a flow map.

### Animated air paths

The browser worker traces streamlines in the final velocity snapshot using trilinear interpolation and second-order midpoint integration. Seeds span the inlet and the slow region behind the model. Additional paths start near the flanks and inside the model bounds in open fluid and trace both upstream and downstream. The Wind detail slider selects a subset of up to 226 paths and adjusts pulse spacing without changing the flow grid or rerunning the solver. Interior traces use a lower speed cutoff to capture slow motion. Path counts do not measure flux. Tracing stops at the grid boundary, a solid voxel, near stagnation or the step limit. The worker returns XYZ coordinates in meters relative to the original model center, plus speed relative to the inlet at equal time intervals. The browser applies the same visual scale as the STL. The coordinates already include the simulation rotation.

The viewer moves bright pulses along those paths. Their spacing reflects local speed. The speed control adjusts playback relative to 10 m/s, limited to 0.25–2.5× for visibility. This is slowed playback of a fixed flow field, not a time-resolved prediction. Side and top views fade paths away from the central plane. The front view can show paths around the silhouette. The trails and center map share a fixed, nonlinear speed scale that stretches the range from 1× to 1.13× inlet speed. Red is the top of the scale. It does not measure turbulence, pressure or drag. The viewer honors reduced motion at startup and stops the animation loop offscreen or while paused.

## Comparison lifecycle

Each change cancels pending browser work and clears the individual run. A saved baseline lives in this tab and retains its inputs. A percentage requires matching speed and density. The three-sample comparison uses zero angles, shared air settings and independent calls without flow. Changing air settings clears the chart.

## Precomputed dynamic replays

Built-in models include compressed recordings generated with Metal. Playback reads the recorded fields in the browser.

The 168 × 80 × 80 lattice uses the same surface mask and sealed-cavity treatment as the snapshot solver. The body spans at most 56 longitudinal and 28 transverse cells. The GPU streams D3Q19 populations, bounces back at solid links and collides with a local Smagorinsky correction (Cs = 0.16). With base relaxation time 0.512, base viscosity 0.004 and inlet speed 0.065, a 28-cell diameter corresponds to nominal Re = 455 before eddy viscosity. The physical Reynolds number on the dashboard belongs to the drag estimate. Changing speed changes playback and the estimate. The replay uses the same dimensionless conditions across runs.

Velocity ramps from rest over 580 steps. The inlet imposes velocity and the outlet uses a linear acoustic density condition with non-equilibrium extrapolation. Side boundaries are periodic. This finite domain can affect blockage and wake development. Density outside 0.7–1.3 aborts the recording. The 33 fields at steps 1200 through 2480 are 40 steps apart, covering about three diameters of inlet travel for a 28-cell object. They capture a developing flow. The replay restarts after the last frame. No periodicity or statistical convergence is assumed.

Particles use midpoint integration with trilinear spatial and linear temporal interpolation every eight steps. The births array gives each path's first sample index. Tracers start throughout the fluid and continue entering upstream. The center slice uses the nearest positive-Y cell plane, half a cell off center. Each slice_data frame is a row-major raster from top to bottom, base64 encoded together. Three bytes per pixel encode 128 + 60 u, 128 + 60 w, and 60 times speed, in inlet units, rounded and clamped. A speed byte of 255 marks solid. The final speed field is also available as flow_slice. The cutaway clips the rendered model at the center Y plane and leaves the simulated obstacle intact.

### Reference measurement

A 16-cell sphere uses base relaxation time 0.5312 to give nominal Re = 100. Average the four cells around the downstream axis and interpolate the first axial velocity zero crossing behind the sphere. The M5 run measured L/D = 0.9814 at the last frame. The [MFIX-Exa sphere benchmark, Table 8](https://mfix.netl.doe.gov/doc/mfix-exa/guide/latest/tutorials/fluid/steady-flow-around-sphere.html) cites 0.88–0.89 for steady flow. This developing wake was about 11% longer than the reference midpoint. The 20% regression tolerance catches large changes. This single comparison does not establish accuracy for other shapes, drag, turbulence or full-scale Reynolds numbers.

## Race simulator

Open `/#race`. One to four entries start at rest with their noses on the same line. Each assembled car defaults to 5 avoirdupois ounces (141.747615625 g), adjustable from 3.0 to 6.0 oz in 0.1 oz increments. The [2026 Katahdin Area Council rules](https://scoutingevent.com/Download/216174101/OR/KAC_Pinewood_Derby_Rules_2026.pdf) set 5 oz as a maximum. An arbitrary mesh can race here even if a physical build would be too heavy or ineligible.

The car samples retain their modeled hardware. Novelty objects and body-only uploads are uniformly scaled within 177.8 × 82 × 106 mm before adding hardware. The sprinkle donut lies flat and the parachute opens toward the oncoming air with the bridle lowered to the front axle. For custom shapes the fitter tries to place the longest horizontal dimension along the track, laying thin discs on their broad side. It intersects the mesh with a row of 101 lateral rays at candidate axle heights. Front and rear positions favor wide sections near opposite ends. Each nail reaches the outer skin on its own side. Tires sit beyond the widest part of the body and clear the guide rail. If two separated pairs cannot fit, the fitter tries alternative orientations and then reports a fit error. The assembled bounding box sets the nose offset so different lengths all start and finish at the same line. Complete-car uploads instead scale to 177.8 mm along X. Use nose toward negative X and Z up. Uploaded geometry is treated as a rigid model. The mesh does not determine mass or balance.

### Track geometry

We use Scouting America’s [Webelos Race Time track drawing](https://filestore.scouting.org/filestore/cubscouts/adventure-resources/webelos/Webelos%20Race%20Time%20PWD%20Track.pdf). The council rules address cars and leave track construction unspecified. The drawing is a build plan. Actual track profiles vary.

| Quantity | Source or calculation |
| --- | --- |
| Deck | Four 96 in sections. The high end is 48 in above the floor. |
| Timed distance | Use the 8 in gate offset and put the finish at the start of the illustrated 36 in brake. That leaves 340 in (28 ft 4 in, 8.636 m). |
| Initial incline | Estimate 27.04° from asin((48 − 43)/11). This treats the 43 in leg as the nominal deck elevation 11 in down the surface. |
| Gate drop | 48 − 8 sin(θ) ≈ 44.36 in (1.127 m). This is the surface drop at the pin. |
| Transition | Interpret the 12 in support as 9 in uphill from the first joint. Fit a straight incline and a circular arc through this support ending tangent to the flat. The arc starts 0.852 m after the gate, has radius 6.768 m and ends at 4.045 m. |

The plan does not specify the exact angle, arc or pin-to-timer distance. The fit ignores the thickness of the deck, hinges and braces, and the flex of the plywood. The rendered lanes and solver use the same surface profile. The simulated brake area is visual runout only.

### Race equations

We use [Mann, Gibbs & Sah, Mechanical Sciences 3, 73–84 (2012)](https://ms.copernicus.org/articles/3/73/2012/ms-3-73-2012.pdf), especially Table 2 and equations 3–8, 11–12 and 20–26. All cars share the following physical parameters even if their rendered wheels differ.

| Quantity | Value |
| --- | --- |
| Wheel mass, rolling radius, radius of gyration | 2.65 g per wheel, 15.1 mm, 10.7 mm |
| Inner radius and kinetic friction coefficient | 2.54 mm and 0.167, dry axles. Section 4.2 reports no graphite. |
| Fixed center height and pitch inertia | 13 mm and 2.5205 × 10⁻⁴ kg·m² |
| Gravity | 9.81 m/s² |

Use the Table 2 radii and the paper’s radius-of-gyration equation. The rounded tabulated wheel inertia differs slightly from the calculated value. Wheels contribute to the total gravitational mass m exactly once. Rotation contributes an additional effective mass of 4 mᵥ (k/rₒ)². With curvature c equal to zero on straights and 1/R on the bend, let h be center height and p = 1 − hc. The effective mass for surface speed v is m p² + 4 mᵥ (k/rₒ)² + Iɢ c². The downhill force is m g p sin(θ). The opposing axle force is 2 μ (rᵢ/rₒ) (m − 4 mᵥ) [g cos(θ) + p c v²]. We use the paper’s factor of two and choose the sign so friction always dissipates energy. This replaces the old constant rolling coefficient. The air force uses the app’s shape-specific estimate below.

Balance is measured from the rear axle, from −10% through 100% of the wheelbase in 1% steps. Use modeled axle positions when available and a 111.125 mm wheelbase with the rear axle 152.4 mm from the nose for complete uploads without hardware data. Let x be the nose-to-balance distance. For nose travel s, evaluate the track at s − x. This puts the center of mass farther uphill at release and delays its arrival at the bend as balance moves rearward. Its starting height above its final height is gate drop + x sin(θ) − h (1 − cos(θ)). The model neglects finite wheelbase effects in the bend and holds pitch inertia fixed across builds.

The integrator uses midpoint steps of 1 ms, splitting steps at the tangent joins and carrying kinetic energy continuously across changes in effective mass. Nose crossings are interpolated between recorded samples. See [physics tests](../frontend/tests/tuning.spec.ts) for the analytical checks and [the separate work calculation](../frontend/tests/referenceEnergy.ts) for an independent integration over distance.

The simplified support check uses the static front load fraction on level ground (balance divided by 100). At zero the front wheels are unloaded and the car can race on the ideal smooth track. Only negative values leave the car at the gate with the front lifted and exclude it from timed results. The raised nose indicates this condition. It does not predict dynamic tipping or flips on a real track.

At standard air density (1.225 kg/m³), the current tunnel estimate has the form F(v) = A v² + B v^1.5. Evaluations at 1 and 4 m/s recover A and B for the assembled mesh. Revisit this fit if the drag model changes. The race uses this uncalibrated estimate independently of the displayed air paths. No lane bias, steering, axle misalignment or random variation is applied. Crossing times use linear interpolation and a tie is called if both timers round to the same millisecond. Replay and the finish image sample the same recorded distance histories.

## Browser simulation

Emscripten compiles the C++ projection and snapshot kernels to WebAssembly. The browser uses a Web Worker for STL analysis, drag and flow. It calculates drag from the frontal projection, the orientation of visible faces and a skin-friction term. Local and built-in records key by mesh SHA-256, STL units, XYZ angles, solver version and simulation mode. Speed and density rescale the cached drag and the visualizations. IndexedDB retains up to 64 reusable results and 12 experiments explicitly saved with their model and settings.

The precomputed Metal replay uses a 168 × 80 × 80 grid. WebGPU uses 84 × 38 × 38, half the inlet ramp and half the number of steps between frames. It uses the same boundary conditions and Smagorinsky collision model. Unrotated built-ins and their assembled race models include baked high-resolution Metal replays. A device without WebGPU can play those records and use WASM snapshots for its own STLs. Race timers, events, and graphs work when the 3D context is unavailable.

Pressure coefficients use the lattice equation of state, with reference lattice density 1, sound speed squared 1/3 and inlet speed 0.065. The pressure difference uses the visitor's air density and the instantaneous speed, Δp = Cₚρv²/2. Uniform air maps to zero pressure difference. Masked samples identify solids and unresolved surface regions. Race surfaces and slices use a fixed −15 to +15 Pa scale across all lanes and playback times. The faster wind tunnel uses −25 to +25 Pa. Colors saturate beyond each range. The race renderer maps each visible surface pixel to the 3D pressure grid and averages nearby fluid cells by inverse squared distance. Sampling inside each triangle preserves pressure changes across broad flat faces, including the center of the uncut block’s nose. Pressure contributes no force to the race model.

One playback clock reads the recorded millisecond histories. Distance determines both wheel angle and elapsed inlet travel for the streamline particles. Camera, layer and transport choices affect rendering only. Both cars continue through their individual finish crossings. The first crossing time drives the photo finish. The overlay models each car independently and omits drafting, lane interaction, coupled moving ground and rotating wheels, and acceleration-dependent wakes. Pressure illustrates where the air pushes harder and is unsuitable for predicting real-world surface pressures.

## Private sharing

The private link puts its AES-GCM key in the URL fragment. The browser compresses the geometry, settings, and replay before encryption. R2 holds ciphertext in a private bucket. Access requires an unguessable object ID and the fragment key. Recipients can inspect the geometry and reconstruct a copy. The user must explicitly create the link.

The Worker enforces a 5 MB ciphertext limit and rate limits writes and reads per client. A SQLite Durable Object reserves bytes and one of 2,000 slots before each write. The ceiling is at most 8 GB and can be lowered using the verified account capacity. Reads stop exactly 90 days after creation. They do not update expiration. The Durable Object deletes expired R2 objects and releases their reservations. If an R2 delete fails, it retries while retaining the reservation. Built-in data is served as static assets.

At the target of 2,000 records averaging 3 MB, storage is 6 GB. The 8 GB limit leaves 2 GB of headroom under R2 Standard's 10 GB-month free allowance if the account has no other usage. R2 request allocations and Worker and Durable Object quotas also apply. [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
