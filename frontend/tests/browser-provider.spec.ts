import { test, expect } from "@playwright/test";
import { dynamicPressure } from "../src/lib/pressure";
import { relative, runLane } from "../src/lib/race";

test("pressure scales with the square of speed, and a leader can travel slower", () => {
  expect(dynamicPressure(1.225, 8)).toBeCloseTo(4 * dynamicPressure(1.225, 4));
  const lane = runLane({ quadratic: 0.001, skin: 0.0001 });
  const a = lane.at(1.1),
    b = lane.at(0.9);
  expect(relative({ ...a, v: 2 }, { ...b, v: 3 })).toEqual({
    gap: a.s - b.s,
    speed: -1,
  });
});

test("the browser races built-in models without a simulation API", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("/#race");
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Sprinkle donut" });
  await page
    .getByLabel("Blue Track", { exact: true })
    .selectOption({ label: "Parachute" });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /wins · Sprinkle donut/ }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText(/The open bowl faces the oncoming air/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Surface pressure", exact: true })
    .click();
  await page.getByLabel("Pressure slices").check();
  await expect(page.locator(".pressure-slice canvas")).toHaveCount(2, {
    timeout: 20_000,
  });
  expect(requests.some((url) => url.includes("/api/simulations"))).toBe(false);
  expect(requests.some((url) => url.includes("/engine/replays/"))).toBe(true);
});

test("a custom STL uses WASM and keeps results after reload through IndexedDB", async ({
  page,
}) => {
  const request = await page.request.get("/");
  expect(request.ok()).toBe(true);
  await page.goto("/");
  const buffer = Buffer.from(`solid model
facet normal 0 0 -1
outer loop
vertex 0 0 0
vertex 0 50 0
vertex 70 0 0
endloop
endfacet
facet normal 0 -1 0
outer loop
vertex 0 0 0
vertex 70 0 0
vertex 0 0 40
endloop
endfacet
facet normal -1 0 0
outer loop
vertex 0 0 0
vertex 0 0 40
vertex 0 50 0
endloop
endfacet
facet normal 1 1 1
outer loop
vertex 70 0 0
vertex 0 50 0
vertex 0 0 40
endloop
endfacet
endsolid model`);
  async function run() {
    await page
      .getByLabel("Upload STL")
      .setInputFiles({ name: "tetra.stl", mimeType: "model/stl", buffer });
    await page.getByLabel("STL units").selectOption("mm");
    await page.getByRole("button", { name: /Run simulation/ }).click();
    await expect(page.locator(".pressure-slice canvas")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Pressure slice", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
  }
  await run();
  await page.reload();
  await page.route("**/engine/tunnel.wasm", (route) => route.abort());
  await run();
});

test("saved experiments reopen after refresh without solving again", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Run simulation/ }).click();
  await page
    .getByRole("button", { name: "Save experiment", exact: true })
    .click();
  await expect(
    page.getByText("Experiment saved on this browser."),
  ).toBeVisible();
  await page.reload();
  await page.route("**/engine/**", (route) => route.abort());
  await page.getByLabel("Saved experiments").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pressure slice", exact: true }),
  ).toBeVisible();
});

test("a failed upload or rerun keeps the previous wind-tunnel result", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: /Run simulation/ }).click();
  const drag = page.locator(".metrics strong").first();
  await expect(drag).not.toContainText("—", { timeout: 20000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(drag).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Save as baseline" }),
  ).toBeInViewport({ ratio: 1 });
  const previous = await drag.innerText();
  await page.getByLabel("Upload STL").setInputFiles({
    name: "broken.stl",
    mimeType: "model/stl",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "Previous model retained",
  );
  await expect(page.getByRole("alert")).toContainText("Export it again");
  await expect(drag).toHaveText(previous);
  await page.evaluate(async () => {
    const request = indexedDB.open("will-it-race", 2);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("experiments", "readwrite");
      tx.objectStore("experiments").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.route("**/engine/replays/**", (route) => route.abort());
  await page.route("**/*simulation.worker*", (route) => route.abort());
  await page.getByRole("button", { name: /Run simulation/ }).click();
  await expect(page.getByRole("alert")).toContainText("browser solver", {
    timeout: 15000,
  });
  await expect(drag).toHaveText(previous);
});

test("canceling a tunnel computation leaves the model ready to retry", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/");
  await page.route(
    "**/engine/replays/**",
    async (route) => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await route.abort();
    },
    { times: 1 },
  );
  await page.locator(".primary").click();
  await expect(page.locator(".tunnel-test")).toContainText("Test canceled", {
    timeout: 15000,
  });
  await page.locator(".primary").click();
  await expect(page.locator(".result-context")).toContainText("Test complete", {
    timeout: 20000,
  });
  await expect(page.locator(".metrics strong")).toHaveCount(2);
  await page.getByText("Cd and Reynolds number", { exact: true }).click();
  await expect(page.locator(".metrics details")).toContainText("Estimated Cd");
});
