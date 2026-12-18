import { gunzipSync } from "node:zlib";
import { test, expect, type Response } from "@playwright/test";
import { BoxGeometry, Mesh } from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";

async function replayData(response: Response) {
  const data = await response.body();
  const json = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
  return JSON.parse(json.toString());
}

test("wind settings are available without obscuring the first test", async ({
  page,
}) => {
  await page.goto("/");
  const settings = page.locator(".advanced-settings");
  await expect(settings).not.toHaveAttribute("open");
  await expect(
    page.getByRole("button", { name: "Run simulation" }),
  ).toBeVisible();
  await settings.getByText("Wind and model settings").click();
  await expect(page.getByLabel("X rotation")).toBeVisible();
  await expect(page.getByLabel(/Speed ·/)).toBeVisible();
});

test("local resources, same origin and stale results", async ({
  page,
  baseURL,
}) => {
  const foreign: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== new URL(baseURL!).origin)
      foreign.push(r.url());
  });
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const start = page.locator(".primary"),
    save = page.getByText("Save as baseline");
  await start.click();
  await expect(page.locator(".flow canvas")).toBeVisible({ timeout: 15000 });
  expect(foreign).toEqual([]);
  await save.click();
  await page.getByLabel(/Speed ·/).fill("12");
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: /Animate wind/ }).uncheck();
  await start.click();
  await expect(page.locator(".baseline")).toContainText("Match");
  await page.getByRole("checkbox", { name: /Animate wind/ }).check();
  await page.locator("#objects").selectOption({ label: "Sneaker" });
  let release: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/engine/replays/*snapshot.json.gz", async (r) => {
    const response = await r.fetch();
    await wait;
    await r.fulfill({ response });
  });
  const request = page.waitForRequest("**/engine/replays/*snapshot.json.gz");
  await start.click();
  await request;
  await page.getByLabel(/Speed ·/).fill("11");
  release!();
  await page.unrouteAll({ behavior: "wait" });
  await expect(save).toBeDisabled();
});
test("STL upload, units, rotation and mobile layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const input = page.getByLabel("Upload STL");
  await input.setInputFiles({
    name: "broken.stl",
    mimeType: "model/stl",
    buffer: Buffer.from("x"),
  });
  await expect(page.getByRole("alert")).toContainText("Could not read");
  await expect(page.getByLabel("My STLs")).toHaveCount(0);
  const box = new STLExporter().parse(
    new Mesh(new BoxGeometry(0.18, 0.04, 0.03)),
  );
  await input.setInputFiles({
    name: "box.stl",
    mimeType: "model/stl",
    buffer: Buffer.from(box),
  });
  await expect(page.getByText("box.stl", { exact: true })).toBeVisible();
  await expect(page.locator(".primary")).toBeDisabled();
  await page.getByLabel("STL units").selectOption("m");
  for (const axis of ["X", "Z"])
    await page.getByLabel(axis + " rotation").fill("90");
  await expect(page.locator(".dims b")).toHaveText([
    "40.00 mm",
    "30.00 mm",
    "180.00 mm",
  ]);
  await page.getByRole("checkbox", { name: /Animate wind/ }).uncheck();
  await page.locator(".primary").click();
  await expect(page.locator(".metrics")).toContainText("54.00");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("three comparable samples, matching individual runs and front shadows", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  await page.getByText("Compare all three").click();
  const bars = page.locator(".bar");
  await expect(bars).toHaveCount(3);
  const values = await bars.locator("span").allTextContents();
  const [block, wedge, curved] = values.map(parseFloat);
  expect(block).toBeGreaterThan(curved);
  expect(curved).toBeGreaterThan(wedge);
  await page.getByRole("button", { name: "Front" }).click();
  for (const [i, name] of ["Uncut block", "Wedge", "Curved racer"].entries()) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByText("Front shadow", { exact: true })).toBeVisible();
    await expect(page.locator(".lesson")).toContainText(
      ["flat", "ramp", "fenders"][i],
    );
    await expect(page.locator(".lesson .derby")).toContainText("On race day");
    await expect(page.locator(".dims b").first()).toHaveText("177.80 mm");
    await page.locator(".primary").click();
    await expect(page.locator(".flow canvas")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".metrics strong").first()).toHaveText(values[i]);
  }
  await page.getByLabel("Z rotation").fill("90");
  await expect(page.locator(".lesson")).toContainText("turned");
  await page.getByLabel(/Speed ·/).fill("4");
  await expect(bars).toHaveCount(0);
});

test("no WebGL still allows estimates", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  await expect(page.getByText(/3D preview unavailable/)).toBeVisible();
  await page.getByRole("checkbox", { name: /Animate wind/ }).uncheck();
  await page.locator(".primary").click();
  await expect(page.getByText("Save as baseline")).toBeEnabled();
});

test("3D airflow moves, pauses, survives view changes and clears on rotation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const frame = () => page.locator(".canvas canvas").screenshot();
  await button("Show wind").click();
  await expect(button("Pause wind")).toBeVisible({ timeout: 15000 });
  await button("Side").click();
  const moving = await frame();
  await page.waitForTimeout(300);
  expect((await frame()).equals(moving)).toBe(false);
  await button("Pause wind").click();
  await expect(button("Play wind")).toBeVisible();
  const still = await frame();
  await page.waitForTimeout(300);
  expect((await frame()).equals(still)).toBe(true);
  const playhead = page.getByRole("slider", { name: "Snapshot playhead" });
  await playhead.fill("14");
  const early = await frame();
  const centerSlice = () =>
    page
      .locator(".flow canvas")
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const slice = await centerSlice();
  await playhead.fill("37");
  expect((await frame()).equals(early)).toBe(false);
  expect(await centerSlice()).toBe(slice);
  await playhead.fill("14");
  await expect.poll(async () => (await frame()).equals(early)).toBe(true);
  await button("Restart wind").click();
  await expect(playhead).toHaveValue("0");
  await button("Hide wind").click();
  expect((await frame()).equals(still)).toBe(false);
  await button("Show wind").click();
  await button("Play wind").click();
  await button("Front").click();
  await expect(button("Pause wind")).toBeVisible();
  await expect(button("Front")).toHaveAttribute("aria-pressed", "true");
  await button("Top").click();
  await expect(button("Pause wind")).toBeVisible();
  await page.getByLabel("Y rotation").fill("25");
  await expect(button("Pause wind")).toHaveCount(0);
  await expect(button("Show wind")).toBeEnabled();
});

test("front view can show and scrub wind without changing the view", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const front = page.getByRole("button", { name: "Front", exact: true });
  const direction = page.locator(".wind-direction");
  await expect(direction).toContainText("Wind direction");
  await front.click();
  await expect(direction).toHaveText("Wind blows away from you");
  const canvas = page.locator(".canvas canvas");
  const withoutWind = await canvas.screenshot();
  await page.getByRole("button", { name: "Show wind", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Hide wind", exact: true }),
  ).toBeVisible({
    timeout: 20000,
  });
  await expect(front).toHaveAttribute("aria-pressed", "true");
  await expect(direction).toHaveText("Wind blows away from you");
  await expect(page.locator(".wind-key")).toBeVisible();
  await page.getByRole("slider", { name: "Snapshot playhead" }).fill("14");
  const withWind = await canvas.screenshot();
  expect(withWind.equals(withoutWind)).toBe(false);
  await page.getByRole("slider", { name: "Snapshot playhead" }).fill("37");
  expect((await canvas.screenshot()).equals(withWind)).toBe(false);
  await page.getByRole("button", { name: "Hide wind", exact: true }).click();
  await expect(front).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Show wind", exact: true }).click();
  await page.getByRole("button", { name: "Orbit", exact: true }).click();
  await expect(direction.getByRole("img")).toBeVisible();
  const orbitWithWind = await canvas.screenshot();
  await page.getByRole("button", { name: "Hide wind", exact: true }).click();
  expect((await canvas.screenshot()).equals(orbitWithWind)).toBe(false);
});

test("weird objects use the same wind, color scale and live detail control", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const source = /\/engine\/replays\/.*snapshot\.json\.gz$/;
  let calls = 0;
  page.on("request", (r) => {
    if (source.test(r.url())) calls++;
  });
  for (const name of [
    "Parachute",
    "Sneaker",
    "Rubber duck",
    "Sprinkle donut",
    "Beach ball",
  ]) {
    await page.locator("#objects").selectOption({ label: name });
    await expect(page.locator(".lesson h2")).toHaveText(name);
    await expect(page.locator(".lesson")).toContainText("Try it");
    await expect(page.locator(".lesson .derby")).toContainText("On race day");
    await expect(page.getByLabel(/Speed ·/)).toHaveValue("10");
    const response = page.waitForResponse(source);
    await page.getByText("Show wind").click();
    const replay = await response;
    const result = await replayData(replay);
    expect(result.streamlines.length).toBeGreaterThan(58);
    const normal: number[][][] = result.streamlines;
    await expect(page.locator(".result-context")).toContainText(
      "Test complete",
    );
    if (name === "Sprinkle donut") {
      expect(result.flow_slice[19][29]).toBeGreaterThan(0);
      const through = normal.filter((path) =>
        [-0.015, 0.015].every((plane) =>
          path.some(
            ([x, y, z]) =>
              Math.abs(x - plane) < 0.003 && Math.hypot(y, z) < 0.025,
          ),
        ),
      );
      expect(through.length).toBeGreaterThan(1);
    }
    if (name === "Parachute") {
      // The mouth is at x ≈ 20 mm. Check slow air well inside the bowl.
      expect(
        normal.some((path) =>
          path.some(
            ([x, y, z, speed]) =>
              x > 0.03 &&
              x < 0.06 &&
              Math.hypot(y, z) < 0.04 &&
              speed > 0 &&
              speed < 0.2,
          ),
        ),
      ).toBe(true);
    }
    await expect(page.locator(".scale")).toContainText("1.13×+");
    await expect(page.locator(".flow canvas")).toBeVisible();
  }
  await page.getByText("Pause wind").click();
  const detail = page.getByRole("slider", { name: "Wind detail" });
  const canvas = page.locator(".canvas canvas");
  await detail.fill("1");
  const sparse = await canvas.screenshot();
  await detail.fill("5");
  await expect(page.locator(".wind-detail output")).toHaveText("Max");
  expect((await canvas.screenshot()).equals(sparse)).toBe(false);
  expect(calls).toBe(5);
  await page.getByRole("button", { name: "Wedge" }).click();
  await expect(page.locator(".lesson h2")).toHaveText("Wedge");
  await expect(page.locator(".metrics")).toContainText("—");
});

test("switch between local STLs and samples without mixing units", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const exportBox = (size: number) =>
    Buffer.from(
      new STLExporter().parse(
        new Mesh(new BoxGeometry(size, size / 3, size / 5)),
      ),
    );
  await page.getByLabel("Upload STL").setInputFiles([
    { name: "bad.stl", mimeType: "model/stl", buffer: Buffer.from("x") },
    { name: "one.stl", mimeType: "model/stl", buffer: exportBox(180) },
    { name: "two.stl", mimeType: "model/stl", buffer: exportBox(7) },
  ]);
  await expect(page.locator(".filename")).toHaveText("one.stl");
  await expect(page.getByRole("alert")).toContainText("bad.stl");
  await expect(page.getByLabel("My STLs").locator("option")).toHaveCount(3);
  await page.getByLabel("STL units").selectOption("mm");
  await page.getByLabel("My STLs").selectOption("1");
  await expect(page.locator(".filename")).toHaveText("two.stl");
  await expect(page.locator(".primary")).toBeDisabled();
  await page.getByLabel("STL units").selectOption("in");
  await page.getByRole("button", { name: "Wedge" }).click();
  await page.getByLabel("My STLs").selectOption("0");
  await expect(page.locator(".filename")).toHaveText("one.stl");
  await expect(page.getByLabel("STL units")).toHaveValue("mm");
});

test("precomputed replay follows the changing wake and scrubs the slice", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  await page.locator("#objects").selectOption({ label: "Parachute" });
  await page.getByLabel("Airflow mode").selectOption("dynamic");
  const pending = page.waitForResponse("**/engine/replays/*dynamic.json.gz");
  await page.getByText("Show wind").click();
  const result = await replayData(await pending);
  expect(result.replay).toBe(true);
  expect(result.births.length).toBe(result.streamlines.length);
  expect(Math.max(...result.births)).toBeGreaterThan(140);
  expect(
    result.streamlines.some((line: number[][]) =>
      line.some(
        ([x, y, z], i) =>
          i > 0 && x > 0.095 && x < line[i - 1][0] && Math.hypot(y, z) < 0.045,
      ),
    ),
  ).toBe(true);
  await page.getByText("Pause wind").click();
  await page.getByRole("button", { name: "Cutaway" }).click();
  await expect(page.getByText("Whole model")).toBeVisible();
  const slider = page.getByLabel("Replay frame");
  const slice = page.locator(".flow canvas");
  const view = page.locator(".canvas canvas");
  await slider.fill("4");
  const early = await slice.screenshot(),
    air = await view.screenshot();
  await slider.fill("32");
  expect((await slice.screenshot()).equals(early)).toBe(false);
  expect((await view.screenshot()).equals(air)).toBe(false);
  const vectors = await slice.screenshot();
  await page.getByLabel("Arrows").uncheck();
  expect((await slice.screenshot()).equals(vectors)).toBe(false);
});

test("dream and kit designs compare at matching scale and wind", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByText("Wind and model settings").click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Compare the pair").click();
  const bars = page.locator(".bar");
  await expect(bars).toHaveCount(2);
  const drag = await bars.locator("span").allTextContents();
  expect(parseFloat(drag[0])).toBeLessThan(parseFloat(drag[1]));
  for (const [i, name] of ["Dream car", "Kit racer"].entries()) {
    await button(name + (i ? " Kit wheels" : " Any wheels")).click();
    await expect(page.locator(".lesson h2")).toHaveText(name);
    await expect(page.locator(".dims b")).toHaveText([
      "177.80 mm",
      i ? "67.00 mm" : "53.00 mm",
      i ? "30.00 mm" : "22.00 mm",
    ]);
    await button("Show wind").click();
    await expect(page.locator(".flow canvas")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".metrics strong").first()).toHaveText(drag[i]);
  }
  await page.locator(".lesson summary").click();
  await expect(page.locator(".lesson .kit-rules")).toContainText("4⅜");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await button("Compare all three").click();
  await expect(bars).toHaveCount(3);
  await expect(bars.first()).toContainText("Uncut block");
});
