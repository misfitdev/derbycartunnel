# Will It Race?

Compare pinewood derby cars in a browser. Three built-in models share the same 177.8 mm length, wheels and axle placement. No files or accounts are needed to try them.

## Try it with kids

1. Choose **Uncut block**. Imagine holding your palm flat against the wind.
2. Select **Front** to see the shadow facing the air. Switch to **Wedge**, then **Curved racer**. Which one has the smallest shadow?
3. Choose **Compare all three**. The app runs each car straight ahead at the same air speed and density. Shorter bars mean less estimated drag. Look at how a rounded nose and fenders change the result.
4. Click **Show wind** in the viewer. Watch the dots turn around the nose and slow down behind the car. **Orbit** shows the paths in 3D. **Side** and **Top** focus on paths near the middle. **Front** keeps the shadow clear. Use **Pause wind** or **Hide wind** to inspect the car. The optional flow map shows air in a vertical slice through the middle of the car. Blue indicates slower air. Green marks inlet speed. Yellow, orange and red show faster air. The scale tops out at 1.13× inlet speed and stays the same across runs. The grid under the car is a visual guide.
5. Turn the car sideways with Yaw and click **Show wind** again. Orbiting the camera alone leaves the result unchanged. Save a run as a baseline to compare another design. Use **Save experiment** when you want to open a run after refreshing.
6. Try **Top** and slide **Wind detail** toward Max to follow more paths around the wheels. This only changes the display. **Air density** is the mass of air in a cubic meter and affects the drag estimate.
7. Open **What else can we test?** to try a parachute, sneaker, rubber duck, sprinkle donut or beach ball. Each is a small rigid model. Compare their shadows and wakes. The parachute cannot collapse, and fine details such as laces and cords can be smaller than the grid.

The shadow area comes from the actual mesh. Drag is an uncalibrated estimate. The separate low-Reynolds-number flow solver illustrates patterns. Neither calculation predicts a race winner. See [the numerical model and limitations](docs/architecture.md).

## Run locally

Use Node.js 22.12 or newer and npm. The browser runs the simulation in a Web Worker using the included WebAssembly solver. WebGPU enables dynamic airflow for custom models. Unrotated built-in models include precomputed replays.

```sh
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. To serve a static build with Docker instead, run `docker compose up --build` at the repository root and open http://localhost:3000.

## Use your own design

Choose or drop a binary or ASCII STL up to 25 MiB. Choose the units used in your CAD export. The longest side before rotation must be 5–500 mm. Models are processed locally in your browser. Save an experiment to keep its geometry, settings and replay in this browser.

## Check the web app

With the development server running, open a second terminal in `frontend` and run `npx playwright install chromium`, then `npm test`. Run `npm run build` for static assets. Private sharing requires the Worker preview below.

## Race up to four models

Choose **Race Simulator** or open `/#race`. Choose one to four cars or objects and press **Play** below the track. Press **Play** at the finish to watch the recording again. **New Race** unlocks the lineup with your choices intact. Use **Slow replay** to see a close finish. Try the same car in both lanes to see a tie.

**Race anything** accepts multiple STL files. Bare shapes become the car body. The app scales them to fit the lane and finds two places to attach four wheels directly with nail axles. The donut lies flat with the icing up. If the fitter cannot find two mounting points, try a different orientation. Check **My next uploads already have wheels** for complete cars oriented nose toward −X and roof toward +Z. Select **Use tunnel uploads** to bring over files already selected in the wind tunnel. Each car starts at 5 oz with its balance point halfway between the axles. Set the total weight from 3.0 to 6.0 oz in 0.1 oz steps. Drag the white marker on the car toward the rear (left) or front (right). Try racing two copies of the same car and change one setting at a time. See the [race model](docs/architecture.md#race-simulator) for assumptions.

## Local Worker preview

To test private links, run these commands from the repository root. Wrangler uses local R2 and Durable Object storage.

```sh
VITE_PRIVATE_SHARING=true npm --prefix frontend run build
wrangler dev --local --ip 127.0.0.1 --port 18787
```

In another terminal run `TUNNEL_URL=http://127.0.0.1:18787 SHARING_WORKER=1 npm --prefix frontend test` to include sharing tests.

Choose **Sprinkle donut** and **Parachute** in Race Simulator. Watch the graph draw as the cars race. Use **Air pressure** to see how air pushes on each car or **Relative speed** to compare car lengths per second with a 14-foot car. Drag across the graph and choose **Loop selection** to watch the lead-up to the finish. The curved arrow replays the whole race at the selected speed. Focus the race stage and use Space to play or pause, arrow keys to step, or Shift with the arrow keys to seek by two seconds.

In the wind tunnel, use **Particle timeline** to scrub motion through an airflow snapshot. Dynamic airflow uses **Replay** to scrub both the particles and the changing flow field. A private experiment link includes the fitted racer and its stored drag coefficients when the model can be assembled. Use **Race this model** on the received experiment to load that configuration.

To rebuild the browser solver, install Emscripten and run `sh engine/build.sh`. Run `sh engine/generate-replays.sh` to rebuild geometry and snapshot records. The high-resolution dynamic replays ship separately as compressed assets.

See [release verification and deployment](docs/release-verification.md) for numerical results, local Worker checks, and the Cloudflare release gate.
