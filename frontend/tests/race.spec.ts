import { entrants, fittings, fitWheels } from "../src/lib/garage";
import { objects } from "../src/lib/objects";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { test, expect, type Page } from "@playwright/test";
import {
  BoxGeometry,
  Mesh,
  DoubleSide,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
} from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { finish, foot, mass, runLane, track } from "../src/lib/race";

test("equal mass, measured distance, coasting and deterministic finish", () => {
  expect(mass).toBeCloseTo(0.141747615625, 10);
  expect(track(0).z - track(finish).z).toBeCloseTo(
    ((48 - (8 * 5) / 11) * foot) / 12,
    10,
  );
  expect(track(finish).angle).toBe(0);
  const a = runLane({ quadratic: 0.0004, skin: 0.00005 });
  const b = runLane({ quadratic: 0.001, skin: 0.00005 });
  expect(a.time).toBeLessThan(b.time);
  expect(a.position(0)).toEqual(0);
  expect(a.position(a.time)).toBeCloseTo(finish, 7);
  expect(a.position(2.5) - a.position(2.4)).toBeLessThan(
    a.position(1.7) - a.position(1.6),
  );
});
test("start, pause, slow replay and repeat a photo finish", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.goto("/");
  await page.getByRole("link", { name: "Race Simulator", exact: true }).click();
  await expect(page.locator(".track-window canvas")).toBeVisible();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Play").click();
  await button("Pause").click();
  const timer = page.locator(".race-hud b");
  const paused = await timer.innerText();
  await page.waitForTimeout(140);
  expect(await timer.innerText()).toBe(paused);
  await button("Resume").click();
  await expect(page.locator(".race-result h2")).toContainText("Kit racer", {
    timeout: 12000,
  });
  const results = await page.locator(".timers b").allTextContents();
  expect(parseFloat(results[0])).toBeGreaterThan(parseFloat(results[1]));
  await button("Replay from start").click();
  await button("Pause").click();
  expect(parseFloat(await timer.innerText())).toBeLessThan(1.5);
  await expect(page.locator(".graph-traces")).toHaveCSS("clip-path", "none");
  await button("Slow replay").click();
  await expect(page.locator(".race-hud")).toContainText("Slow motion");
  await expect(page.locator(".race-hud")).toContainText("Race recorded", {
    timeout: 10000,
  });
  expect(await page.locator(".timers b").allTextContents()).toEqual(results);
  await button("Play").click();
  await button("Pause").click();
  expect(parseFloat(await timer.innerText())).toBeLessThan(1.5);
  await button("New Race").click();
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Kit racer" });
  await button("Play").click();
  await expect(page.getByRole("heading", { name: "Photo tie!" })).toBeVisible({
    timeout: 12000,
  });
  await expect(page.locator(".race-result")).toContainText(
    "Compare their speeds and estimated air drag",
  );
});
test("custom bodies get wheels, scale independently and persist across tabs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#race");
  function file(name: string, k: number) {
    const box = new STLExporter().parse(
      new Mesh(new BoxGeometry(18 * k, 8 * k, 4 * k)),
    );
    return { name, mimeType: "model/stl", buffer: Buffer.from(box) };
  }
  await page
    .getByLabel("Race STLs")
    .setInputFiles([file("tiny.stl", 0.001), file("big.stl", 100)]);
  await expect(page.locator(".driver small").first()).toContainText(
    "Wheels fitted to body",
  );
  await expect(page.getByLabel("Red Track", { exact: true })).toHaveValue("10");
  await expect(page.getByLabel("Blue Track", { exact: true })).toHaveValue(
    "11",
  );
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Photo tie!" })).toBeVisible({
    timeout: 12000,
  });
  await page.getByRole("link", { name: "Wind Tunnel", exact: true }).click();
  await page.getByRole("link", { name: "Race Simulator", exact: true }).click();
  await page.getByRole("button", { name: "New Race", exact: true }).click();
  await expect(page.getByLabel("Blue Track", { exact: true })).toHaveValue(
    "11",
  );
  await page.getByLabel("My next uploads already have wheels").check();
  await page.getByLabel("Race STLs").setInputFiles(file("whole.stl", 2));
  await expect(page.locator(".driver small").first()).toContainText(
    "Wheels & axles included",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("novelty racers are the original object plus four direct wheel assemblies", async () => {
  const models = entrants().filter((e) => e.mounted);
  expect(models).toHaveLength(5);
  const material = new MeshBasicMaterial({ side: DoubleSide });
  for (const { model, name } of models) {
    const original = objects.find((o) => o.name === name)!.model;
    const bodyCount = original.geometry.attributes.position.count;
    const exported = new STLLoader().parse(await model.file.arrayBuffer());
    const p = exported.attributes.position;
    // Cylinder sides and caps give four triangles per radial segment.
    const tireCount = 48 * 4 * 3,
      nailCount = 20 * 4 * 3;
    const wheelCount = tireCount + 2 * nailCount;
    expect(p.count).toBe(bodyCount + 4 * wheelCount);
    const { axles, radius, outside } = fittings.get(model)!;
    expect(axles[1] - axles[0]).toBeGreaterThan(2 * radius);
    const bottom = model.geometry.boundingBox!.min.z;
    const mesh = new Mesh(exported, material);
    if (name === "Parachute") {
      // Wind travels along +X in the STL. It should meet the rim first
      // and reach deeper into the canopy near the center, clear of the vent.
      const surface = (y: number) => {
        const ray = new Raycaster(
          new Vector3(-120, y, bottom + 48.4),
          new Vector3(1, 0, 0),
        );
        return ray.intersectObject(mesh).find((hit) => hit.point.x > 0)!.point
          .x;
      };
      expect(surface(10)).toBeGreaterThan(surface(38) + 12);
      expect(axles[0]).toBeLessThan(-40);
      expect(axles[1]).toBeGreaterThan(30);
    }
    if (name === "Sprinkle donut") {
      const vertical = new Raycaster(
        new Vector3(0, 0, 120),
        new Vector3(0, 0, -1),
      );
      expect(vertical.intersectObject(mesh)).toHaveLength(0);
      expect(model.size).toBeLessThan(110);
      expect(
        fitWheels({ ...original }).geometry.boundingBox!.max.z,
      ).toBeLessThan(22);
    }
    exported.setDrawRange(0, bodyCount);
    for (let j = 0; j < 4; j++) {
      const start = bodyCount + j * wheelCount;
      let floor = Infinity;
      for (let k = start; k < start + tireCount; k++)
        floor = Math.min(floor, p.getZ(k));
      expect(floor).toBeCloseTo(bottom, 4);
      const side = j % 2 ? 1 : -1;
      const hub = new Vector3(
        axles[Math.floor(j / 2)],
        side * outside,
        bottom + radius,
      );
      let reach = 0;
      for (let k = start + tireCount; k < start + tireCount + nailCount; k++)
        reach = Math.max(reach, outside - side * p.getY(k));
      const ray = new Raycaster(hub, new Vector3(0, -side, 0), 0, reach);
      expect(
        ray.intersectObject(mesh).length,
        name + " axle " + j,
      ).toBeGreaterThan(0);
    }
  }
});

test("the playhead, wheel distance and exact crossings come from the recorded run", () => {
  const first = runLane({ quadratic: 0.0004, skin: 0.00005 });
  const second = runLane({ quadratic: 0.002, skin: 0.00005 });
  expect(first.at(first.time).s).toBeCloseTo(finish, 7);
  expect(second.at(second.time).s).toBeCloseTo(finish, 7);
  expect(second.at(first.time).s).toBeLessThan(finish);
  expect(first.at(second.time).s).toBeGreaterThan(finish);
  const mid = first.at(1.284);
  expect(first.at(0.9).s).toBeLessThan(mid.s);
  expect(first.at(1.284)).toEqual(mid);
  const end = first.at(first.time);
  expect(end.energy + end.airLoss + end.rollingLoss).toBeCloseTo(
    first.history[0].energy,
    2,
  );
});

test("camera, graph and event controls stay in sync while paused", async ({
  page,
}) => {
  await page.goto("/#race");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const hud = page.locator(".race-hud b");
  const playhead = page.getByRole("slider", { name: "Race playhead" });
  await page.getByLabel("Jump to race event").selectOption("2");
  const trace = page.locator(".graph-traces");
  const clip = () => trace.evaluate((el) => getComputedStyle(el).clipPath);
  const partial = await clip();
  expect(partial).toContain("inset");
  const before = parseFloat(await hud.innerText());
  const blue = page.getByRole("button", { name: "Blue Track", exact: true });
  const red = page.getByRole("button", { name: "Red Track", exact: true });
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await blue.click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  const sideControls = page.getByRole("group", { name: "Track side" });
  const chaseBounds = await sideControls.boundingBox();
  await page.getByRole("button", { name: "Grandstand", exact: true }).click();
  expect(await sideControls.boundingBox()).toEqual(chaseBounds);
  await expect(page.getByLabel("Lane markers")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Grandstand", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await blue.click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Trackside", exact: true }).click();
  expect(await sideControls.boundingBox()).toEqual(chaseBounds);
  await red.click();
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Grandstand", exact: true }).click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Trackside", exact: true }).click();
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Chase", exact: true }).click();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
  await expect(hud).toContainText(before.toFixed(3));
  await page.getByRole("button", { name: "Next frame" }).click();
  expect(parseFloat(await playhead.inputValue())).toBeCloseTo(
    before + 1 / 60,
    2,
  );
  expect(await clip()).not.toBe(partial);
  const svg = page.getByRole("img", { name: /Race graph/ });
  await svg.click({ position: { x: 45, y: 30 } });
  expect(parseFloat(await playhead.inputValue())).toBeLessThan(before);
  await expect(page.getByRole("row", { name: /Finish time/ })).toBeVisible();
});

test("adding and removing cars keeps one to four occupied tracks", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/#race");
  const add = page.getByRole("button", { name: "Add a car", exact: true });
  const start = () => page.getByRole("button", { name: "Play", exact: true });
  await page.getByRole("button", { name: "Remove car from Red Track" }).click();
  await expect(page.locator(".starting-grid select")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: /Remove car from/ }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Blue Track", { exact: true })).toHaveValue("4");
  await start().click();
  await expect(
    page.getByRole("heading", { name: /^Kit racer · .* s$/ }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".race-result")).toContainText(
    "Add a second car to compare their shapes.",
  );

  await page.getByRole("button", { name: "New Race", exact: true }).click();
  await add.click();
  await add.click();
  await expect(page.locator(".starting-grid select")).toHaveCount(3);
  await add.click();
  await expect(page.locator(".starting-grid select")).toHaveCount(4);
  await expect(add).toBeDisabled();
  const sides = page.getByRole("group", { name: "Track side" });
  await expect(
    sides.getByRole("button", { name: "Green Track" }),
  ).toBeVisible();
  await expect(sides.getByRole("button", { name: "Red Track" })).toBeVisible();
  await page
    .getByLabel("Yellow Track", { exact: true })
    .selectOption({ label: "Wedge" });
  await page
    .getByLabel("Green Track", { exact: true })
    .selectOption({ label: "Curved racer" });
  await start().click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.locator(".timers > div")).toHaveCount(4);
  const events = page.getByLabel("Jump to race event");
  const greenFinish = events.getByRole("option", {
    name: /^Green Track finish/,
  });
  await events.selectOption((await greenFinish.getAttribute("value"))!);
  await page.getByRole("button", { name: "Photo finish", exact: true }).click();
  await page
    .getByRole("combobox", { name: /Graph/ })
    .selectOption({ label: "Gap to leader" });
  await expect(
    page.getByRole("columnheader", { name: "Green Track" }),
  ).toBeVisible();
  await expect(page.locator(".race-graph polyline")).toHaveCount(4);
});

test("a staged race can start in fullscreen", async ({ page }) => {
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const graph = page.locator(".race-graph");
  await expect(graph.locator("polyline, .graph-focus")).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Graph" })
    .selectOption({ label: "Gap between racers" });
  await button("Fullscreen").click();
  const stage = page.locator(".race-stage:fullscreen");
  await expect(stage.locator(".starting-grid")).toBeInViewport({ ratio: 1 });
  await expect(stage.locator(".race-graph,table")).toHaveCount(0);
  await expect(stage.locator(".race-options")).toBeInViewport({ ratio: 1 });
  const track = stage.locator(".track-window");
  const bounds = await track.boundingBox();
  expect(bounds!.height).toBeGreaterThan(360);
  await button("Play").click();
  await expect(stage.locator(".countdown")).toBeVisible({ timeout: 15000 });
  await button("Pause").click();
  await expect(stage.locator(".starting-grid")).toHaveCSS("opacity", "0.62");
  expect(await track.boundingBox()).toEqual(bounds);
  await button("Exit fullscreen").click();
  await expect(button("Resume")).toBeVisible();
  await expect(graph).toBeVisible();
  await expect(graph.locator("polyline")).toHaveCount(1);
  await button("New Race").click();
  await expect(page.locator(".starting-grid")).toHaveCSS("opacity", "1");
  await expect(graph.locator("polyline, .graph-focus")).toHaveCount(0);
  await expect(button("Reset zoom")).toBeDisabled();
});

test("the selected lineup, including an uploaded car, survives refresh", async ({
  page,
}) => {
  await page.goto("/#race");
  const box = new STLExporter().parse(new Mesh(new BoxGeometry(18, 8, 4)));
  await page.getByLabel("Race STLs").setInputFiles({
    name: "my-car.stl",
    mimeType: "model/stl",
    buffer: Buffer.from(box),
  });
  await expect(page.getByLabel("Red Track", { exact: true })).toContainText(
    "my-car",
  );
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const request = indexedDB.open("will-it-race-lineup", 1);
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const get = db
            .transaction("lineup")
            .objectStore("lineup")
            .get("current");
          return await new Promise<boolean>((resolve, reject) => {
            get.onsuccess = () =>
              resolve(
                get.result?.some(
                  (car: { name: string }) => car.name === "my-car",
                ),
              );
            get.onerror = () => reject(get.error);
          });
        } finally {
          db.close();
        }
      }),
    )
    .toBe(true);
  await page.reload();
  await expect(page.getByLabel("Red Track", { exact: true })).toHaveValue("10");
  await expect(page.getByLabel("Red Track", { exact: true })).toContainText(
    "my-car",
  );
  await expect(page.getByLabel("Blue Track", { exact: true })).toHaveValue("4");
});

test("Play reuses the recording until New Race returns to the lineup", async ({
  page,
}) => {
  await page.goto("/#race");
  const play = page.getByRole("button", { name: "Play", exact: true });
  const reset = page.getByRole("button", { name: "New Race", exact: true });
  await expect(reset).toBeDisabled();
  await expect(
    page.getByText(/Make a prediction|Who will win|Start race|Race again/),
  ).toHaveCount(0);
  const red = page.getByLabel("Red Track", { exact: true });
  await expect(red).toBeEnabled();
  await play.click();
  const result = page.locator(".race-result h2");
  await expect(result).toBeVisible({ timeout: 20000 });
  await expect(red).toBeDisabled();
  await page.locator(".race-comparison").scrollIntoViewIfNeeded();
  await expect(red).not.toBeInViewport();
  await page
    .locator(".race-stage")
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect(red).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Add a car" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Remove car from Red Track" }),
  ).toBeDisabled();
  const times = await page.locator(".timers b").allTextContents();
  let requests = 0;
  await page.route("**/*race.worker*", (route) => {
    requests++;
    return route.abort();
  });
  await play.click();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeEnabled();
  await expect(result).toBeVisible({ timeout: 15000 });
  expect(requests).toBe(0);
  expect(await page.locator(".timers b").allTextContents()).toEqual(times);
  await reset.click();
  await expect(red).toBeEnabled();
  await play.click();
  await expect(page.getByRole("alert")).toContainText("race engine", {
    timeout: 15000,
    ignoreCase: true,
  });
  await expect(play).toBeEnabled();
  await expect(page.getByLabel("Blue Track", { exact: true })).toHaveValue("4");
});

test("changing a car compares its finish time with the previous race", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#race");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".race-result h2")).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "New Race", exact: true }).click();
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Wedge" });
  await page.getByLabel("Red weight").fill("4.9");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Since the previous race")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator(".race-previous")).toContainText(
    "Red Track changed from Uncut block to Wedge",
  );
  await expect(page.locator(".race-previous")).toContainText(
    "changed weight from 5.0 to 4.9 oz",
  );
  await expect(page.locator(".race-previous")).toContainText(
    "more than one thing",
  );
  await expect(
    page.getByRole("img", { name: /Front shadow of Wedge/ }),
  ).toBeVisible();
});

test("the four-car finish fits and ranks cars at a shared speed", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Add a car").click();
  await button("Add a car").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator(".race-hud")).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("slider", { name: "Race playhead" }),
  ).toBeDisabled();
  await expect(button("Play")).toBeInViewport({ ratio: 1 });
  await expect(button("New Race")).toBeInViewport({ ratio: 1 });
  const playBox = (await button("Play").boundingBox())!;
  const resetBox = (await button("New Race").boundingBox())!;
  expect(resetBox.y).toBeCloseTo(playBox.y, 0);
  expect(resetBox.x).toBeGreaterThan(playBox.x);
  await page.setViewportSize({ width: 1440, height: 900 });
  await button("Play").press("Enter");
  const stage = page.locator(".race-stage");
  await expect(stage).toBeFocused();
  await expect(button("Pause")).toBeEnabled({ timeout: 20000 });
  await stage.press("Space");
  await expect(button("Resume")).toBeEnabled();
  await stage.press("ArrowRight");
  await stage.press("Space");
  await expect(page.locator(".race-result h2")).toBeVisible({ timeout: 15000 });
  for (const fullscreen of [false, true]) {
    if (fullscreen) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await button("Fullscreen").click();
      await expect(button("Exit fullscreen")).toBeVisible();
    }
    for (const element of [
      page.locator(".starting-grid"),
      page.locator(".race-hud"),
      fullscreen ? page.locator(".race-options") : page.locator(".race-graph"),
      button("Slow replay"),
      button("Show first finish"),
    ]) {
      await expect(element).toBeInViewport({ ratio: 1 });
    }
  }
  await expect(stage.locator("table,.race-graph")).toHaveCount(0);
  await button("Exit fullscreen").click();
  const rows = page
    .getByRole("table", { name: "Simulated finish order" })
    .locator("tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Kit racer");
  const times = (await rows.locator("td:nth-child(4)").allTextContents()).map(
    parseFloat,
  );
  expect(times).toEqual([...times].sort((a, b) => a - b));
  await expect(rows.first().locator("td:nth-child(5)")).toHaveText("5.97 mN");
  await expect(page.getByRole("img", { name: /Race graph/ })).toBeInViewport();
  await button("New Race").press("Enter");
  await expect(button("Fullscreen")).toBeVisible();
  await expect(page.getByLabel("Red Track", { exact: true })).toBeFocused();
});

test("New Race cancels staging and preserves the lineup", async ({ page }) => {
  await page.goto("/#race");
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Wedge" });
  await page.route("**/*race.worker*", async (route) => {
    await page.getByRole("button", { name: "New Race" }).click();
    await route.abort();
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByLabel("Red Track", { exact: true })).toBeFocused({
    timeout: 15000,
  });
  await expect(page.getByLabel("Red Track", { exact: true })).toHaveValue("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

async function kitBody(page: Page, fraction: number) {
  const shot = await page.locator(".track-window canvas").screenshot();
  // Measure the green kit body, excluding the timing overlay.
  return page.evaluate(
    async ({ png, fraction }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = document.createElement("canvas");
      const w = (canvas.width = img.width),
        h = (canvas.height = Math.floor(img.height * fraction));
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, w, h);
      let pixels = 0,
        left = w,
        right = -1;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 1] > data[i] + 25 && data[i + 1] > data[i + 2] + 25) {
          pixels++;
          const x = (i / 4) % w;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      return { width: right - left + 1, pixels };
    },
    { png: shot.toString("base64"), fraction },
  );
}

test("spectator cameras keep the kit racer visible above the timers", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Play").click();
  await button("Pause").click();
  for (const mode of ["Trackside", "Grandstand"]) {
    await button(mode).click();
    for (const time of ["0", "1.115", "1.929", "2.718"]) {
      await page.getByLabel("Race playhead").fill(time);
      const body = await kitBody(page, 0.67);
      expect(body.width, mode + " at " + time).toBeGreaterThan(55);
      expect(body.pixels, mode + " at " + time).toBeGreaterThan(500);
    }
  }
});

test("photo finish keeps the kit racer's projected length through the ramp transition", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#race");
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Dream car" });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Photo finish").click();
  await button("Play").click();
  await expect(page.locator(".race-result")).toBeVisible({ timeout: 20000 });
  const lengths: number[] = [];
  for (const time of ["0.580", "1.115", "1.750"]) {
    await page.getByLabel("Race playhead").fill(time);
    lengths.push((await kitBody(page, 0.5)).width);
  }
  expect(Math.min(...lengths)).toBeGreaterThan(60);
  expect(
    Math.max(...lengths) / Math.min(...lengths),
    lengths.join(", "),
  ).toBeLessThan(1.02);
});

test("telemetry highlights, zooms the selected interval and estimates full-size speed", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#race");
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Dream car" });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Play").click();
  await expect(page.locator(".race-result")).toBeVisible({ timeout: 20000 });
  await expect(
    page.getByRole("button", {
      name: /Telemetry|Compare speeds|Inspect in wind tunnel|Restart/,
    }),
  ).toHaveCount(0);
  const graph = page.locator(".race-graph");
  await graph.scrollIntoViewIfNeeded();
  const axis = page.locator(".graph-scale span");
  await expect(axis.last()).toHaveText("0.00 mph");
  expect((await axis.last().boundingBox())!.y).toBeGreaterThan(
    (await axis.first().boundingBox())!.y,
  );
  const speed = page.locator(".graph-readout strong").first();
  const duration = Number(
    await page.getByLabel("Race playhead").getAttribute("max"),
  );
  await expect(speed).toContainText("8.033 mph");
  const box = (await graph.boundingBox())!;
  const move = (fraction: number) =>
    page.mouse.move(box.x + box.width * fraction, box.y + 55);
  await move(1 - 0.001);
  await page.mouse.down();
  await move(0.75);
  await expect(graph.locator("rect")).toBeVisible();
  await page.mouse.up();
  await expect(button("Reset zoom")).toBeEnabled();
  expect(parseFloat(await axis.last().innerText())).toBeGreaterThan(7);
  const start = parseFloat(
    await page.locator(".graph-time span").first().innerText(),
  );
  expect(start).toBeCloseTo(duration * 0.75, 2);
  const plot = (await graph.boundingBox())!;
  await graph.click({ position: { x: plot.width / 2, y: 55 } });
  expect(
    parseFloat(await page.getByLabel("Race playhead").inputValue()),
  ).toBeCloseTo(duration * 0.8745, 2);
  await page.mouse.move(0, 0);
  const value = async () =>
    parseFloat((await speed.innerText()).match(/[0-9]+\.[0-9]+/)![0]);
  const derby = await value();
  const relativeSpeed = page.getByRole("button", { name: /Speed scaled to/ });
  await relativeSpeed.click();
  await expect(relativeSpeed).toHaveAttribute("aria-pressed", "true");
  const hudSpeed = await page.locator(".timers small").first().innerText();
  expect(parseFloat(hudSpeed)).toBeCloseTo(derby * 24, 1);
  expect(hudSpeed).toContain("(scale)");
  expect(await value()).toBeCloseTo(derby * 24, 1);
  await expect(page.locator(".scale-note")).toContainText("240 mph");
  await expect(
    page.getByRole("row", { name: /Car lengths per second/ }),
  ).toBeVisible();
  await expect(axis.first()).toContainText("scale mph");
  await page
    .getByRole("combobox", { name: "Graph" })
    .selectOption({ label: "Distance" });
  await expect(speed).toContainText("ft");
  await expect(page.locator(".scale-note")).toHaveCount(0);
  await button("Reset zoom").click();
  await expect(page.locator(".graph-time span").first()).toHaveText("0.000 s");
  await page
    .getByRole("combobox", { name: "Graph" })
    .selectOption({ label: "Gap between racers" });
  await expect(axis.first()).toContainText(" in");
  await expect(speed).toContainText(" in");
  const inches = await value();
  await page
    .getByRole("combobox", { name: "Units", exact: true })
    .selectOption("metric");
  await expect(axis.first()).toContainText(" mm");
  await expect(speed).toContainText(" mm");
  expect(await value()).toBeCloseTo(inches * 25.4, 1);

  await relativeSpeed.click();
  await expect(relativeSpeed).toHaveAttribute("aria-pressed", "false");
});

test("graph preview leaves replay markers and measurements alone until a click", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Race STLs").setInputFiles({
    name: "broken.stl",
    mimeType: "model/stl",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText("Export it again");
  await button("Play").click();
  await expect(page.locator(".race-result")).toContainText("Blue Track wins", {
    timeout: 20000,
  });
  await expect(page.getByLabel("Race STLs")).toBeDisabled();
  await expect(page.locator(".race-graph")).toBeVisible();
  const graph = page.locator(".race-graph");
  const point = page.locator(".graph-point").first();
  const line = page.locator(".graph-focus");
  const caption = page.locator(".race-telemetry caption");
  const main = page.getByLabel("Race playhead");
  await expect(page.locator(".race-telemetry table")).toContainText(
    "past finish",
  );
  await expect(page.locator(".race-telemetry table")).toContainText("mN");
  await expect(page.locator(".graph-readout")).toContainText("Uncut block");
  await main.fill("1.2");
  await expect(caption).toContainText("1.200 s");
  await graph.scrollIntoViewIfNeeded();
  const box = (await graph.boundingBox())!;
  const move = (fraction: number) =>
    page.mouse.move(box.x + box.width * fraction, box.y + 40);
  await page.mouse.move(0, 0);
  const x = () => line.getAttribute("x1");
  const before = await x();
  const marker = await point.getAttribute("style");
  await move(0.7);
  await expect(page.locator(".graph-readout")).toContainText("Preview");
  expect(await x()).not.toBe(before);
  expect(await point.getAttribute("style")).toBe(marker);
  await expect(caption).toContainText("1.200 s");
  await page.mouse.move(0, 0);
  await expect(line).toHaveAttribute("x1", before!);
  await move(0.7);
  await page.mouse.down();
  await page.mouse.up();
  expect(await point.getAttribute("style")).not.toBe(marker);
  await expect(caption).toContainText(
    (+(await main.inputValue())).toFixed(3) + " s",
  );
  await move(0.4);
  await page.mouse.down();
  await move(0.5);
  await page.mouse.up();
  await expect(
    page.locator(".race-stage input[type=range]:not(.car-tuning input)"),
  ).toHaveCount(1);
  await expect(
    page.locator(".track-wrap + .race-timeline input"),
  ).toBeVisible();
  const bounds = page.locator(".graph-time span");
  const low = parseFloat(await bounds.first().innerText()),
    high = parseFloat(await bounds.last().innerText());
  expect(high - low).toBeCloseTo(
    Number(await main.getAttribute("max")) * 0.1,
    2,
  );
  await button("Zoom in").click();
  await button("Zoom out").click();
  expect(parseFloat(await bounds.first().innerText())).toBe(low);
  await button("¼×").click();
  await button("Loop selection").click();
  await expect(page.locator(".race-hud")).toContainText("Looping");
  await button("2×").click();
  const frames = await page.evaluate(async () => {
    const times: number[] = [];
    for (let i = 0; i < 32; i++) {
      await new Promise(requestAnimationFrame);
      const time = Number(
        document.querySelector<HTMLInputElement>(".race-timeline input")!.value,
      );
      times.push(time);
      if (
        !document
          .querySelector(".race-telemetry caption")!
          .textContent!.includes(time.toFixed(3))
      )
        throw Error("Replay and table disagree at " + time);
    }
    return times;
  });
  expect(frames.every((t) => t >= low - 0.0005 && t < high + 0.0005)).toBe(
    true,
  );
  expect(frames.some((t, i) => i > 0 && t < frames[i - 1])).toBe(true);
  await button("Stop loop").click();
  const stopped = await main.inputValue();
  await page.waitForTimeout(140);
  expect(await main.inputValue()).toBe(stopped);
  await main.press(+stopped > (low + high) / 2 ? "ArrowLeft" : "ArrowRight");
  expect(await main.inputValue()).not.toBe(stopped);
  await main.fill("0.5");
  await expect(button("Reset zoom")).toBeDisabled();
  await expect(caption).toContainText("0.500 s");
});

test("the uncut block shows pressure inside its flat nose at the finish", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page
    .getByLabel("Blue Track", { exact: true })
    .selectOption({ label: "Curved racer" });
  await button("Grandstand").click();
  await button("Fullscreen").click();
  await button("Surface pressure").click();
  await expect(button("Stop overlays")).toHaveCount(0, { timeout: 15000 });
  await button("Play").click();
  await expect(page.locator(".race-hud")).toContainText(/Race recorded/i, {
    timeout: 15000,
  });
  const image = await page.locator(".track-window canvas").screenshot();
  const warmth = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = "data:image/png;base64," + png;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    // In this fixed Grandstand shot the front face spans x=594..651.
    // Red minus green is ~52 at the center, versus ~22 if only the
    // corners are sampled. Average a patch clear of the track and wheels.
    const { data } = ctx.getImageData(611, 272, 20, 12);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] - data[i + 1];
    return sum / (data.length / 4);
  }, image.toString("base64"));
  expect(warmth).toBeGreaterThan(40);
});

test("a detailed STL leaves Photo finish responsive when the results appear", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.goto("/#race");
  // 95,052 triangles, comparable to a detailed 3D-print export.
  const body = new Mesh(new BoxGeometry(170, 45, 34, 89, 89, 89));
  const stl = new STLExporter().parse(body, { binary: true });
  await page.getByLabel("Race STLs").setInputFiles({
    name: "detailed.stl",
    mimeType: "model/stl",
    buffer: Buffer.from(stl.buffer),
  });
  await expect(page.getByLabel("Red Track", { exact: true })).toHaveValue("10");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Play").click();
  await button("Pause").waitFor();
  // Measure event-loop stalls separately from solver and playback duration.
  await page.evaluate(() => {
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      if (now - last > 2000) document.body.dataset.stall = String(now - last);
      last = now;
      if (document.querySelector(".race-result")) clearInterval(timer);
    }, 50);
  });
  await button("Compare results").waitFor();
  await button("Photo finish").click();
  await expect(button("Photo finish")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).not.toHaveAttribute("data-stall", /.+/);
  const shadow = page.getByRole("img", { name: /Front shadow of detailed/ });
  await expect
    .poll(() =>
      shadow.evaluate(
        (canvas: HTMLCanvasElement) =>
          canvas.getContext("2d")!.getImageData(160, 80, 1, 1).data[3],
      ),
    )
    .toBeGreaterThan(0);
});
