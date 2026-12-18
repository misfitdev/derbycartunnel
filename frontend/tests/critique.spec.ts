import { test, expect } from "@playwright/test";
import { raceLesson, raceChange } from "../src/lib/raceSummary";
import { cars } from "../src/lib/garage";

test("lessons isolate changes and deltas agree with the rounded table", () => {
  const red = { ...cars[0], track: "Red" as const };
  const blue = { ...cars[0], track: "Blue" as const };
  const center = { ounces: 5, balance: 50 };
  expect(raceLesson(red, blue, center, center).why).toContain(
    "identical setups",
  );
  expect(
    raceLesson(red, blue, center, { ...center, balance: 10 }).why,
  ).toContain("Blue’s");
  expect(
    raceLesson(red, { ...blue, model: cars[1].model }, center, {
      ounces: 4,
      balance: 10,
    }).why,
  ).toContain("model, weight and balance point");
  expect(raceChange({ time: 2.7611, drag: 5.971 }, 2.7629, 5.972)).toBe(
    "2 ms slower · same drag to 0.01 mN",
  );
  expect(raceChange({ time: 2.7611, drag: 5.971 }, 2.759, 5.933)).toBe(
    "2 ms faster · 0.04 mN less drag",
  );
});

test("a pinned block never replaces the visible Dream and Kit pair", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Run simulation").click();
  await button("Save as baseline").click();
  await button("Save experiment").click();
  const saved = page.getByLabel("Saved experiments");
  await saved.selectOption({ index: 1 });
  await button("Remove").click();
  await expect(saved).toHaveCount(0);
  await button("Undo").click();
  await expect(saved).not.toHaveValue("");
  await button("Compare the pair").click();
  await expect(button("Race baseline vs current model")).toBeVisible();
  await button("Race Dream car vs Kit racer").click();
  const models = page.locator(".driver option:checked");
  await expect(models).toHaveText(["Dream car", "Kit racer"]);
  await button("Play").click();
  await expect(button("Compare results")).toBeVisible({ timeout: 15000 });
  await button("Show first finish").click();
  const clocks = page.locator(".timers b");
  await expect(clocks.first()).toContainText("Finished");
  await expect(clocks.last()).toContainText("in left");
  await page.locator(".race-options select").first().selectOption("metric");
  await expect(clocks.last()).toContainText("cm left");
  await expect(page.locator(".grams").first()).toHaveText("141.7 g");
  await button("Compare results").click();
  await button("Back to replay").click();
  await expect(button("Compare results")).toBeFocused();
  await expect(page.locator(".track-window")).toBeInViewport();
  await expect(page.locator(".race-comparison")).toContainText(
    "Tunnel setting: 10 m/s",
  );
  await page.getByRole("link", { name: "Wind Tunnel" }).click();
  await button("Race baseline vs current model").click();
  await expect(page.locator(".queued-lineup")).toContainText(
    "Uncut block + Uncut block",
  );
  await expect(models).toHaveText(["Dream car", "Kit racer"]);
  await button("New Race").click();
  await expect(models).toHaveText(["Uncut block", "Uncut block"]);
});

test("the weight experiment explains the finishing gap and both warnings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#race");
  await page
    .getByLabel("Red Track", { exact: true })
    .selectOption({ label: "Kit racer" });
  const track = await page.locator(".track-window").boundingBox();
  expect(
    (await page.locator(".timers").boundingBox())!.y,
  ).toBeGreaterThanOrEqual(track!.y + track!.height);
  for (const name of ["Red", "Blue"]) {
    await page
      .getByLabel(name + " weight")
      .press(name === "Red" ? "Home" : "End");
    const balance = page.getByLabel(name + " balance point");
    await balance.press("Home");
    for (let i = 0; i < 10; i++) await balance.press("ArrowRight");
  }
  const blue = page.locator(".driver").last();
  await expect(blue).toContainText("No weight on front wheels");
  await expect(blue).toContainText("Over the 5 oz derby limit");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Compare results" }).click();
  const result = page.locator(".race-result");
  await expect(result.locator("h2")).toBeFocused();
  const gap = await page.getByText(/First to second ·/).innerText();
  expect(gap).toMatch(/31\.\d+ ms/);
  await expect(result).toContainText(
    "Blue finished " + gap.split(" · ")[1] + " ahead of Red",
  );
  await expect(result).toContainText("Blue (6.0 oz) and Red (3.0 oz)");
  await expect(result).toContainText(
    "Experimental win · Blue weighs 6.0 oz, over the 5 oz derby limit.",
  );
  await expect(result).toContainText(
    "What happens if both cars weigh the same?",
  );
  await expect(result).not.toContainText("Look at the cars’ shapes");
  await expect(page.locator(".race-comparison")).toContainText("8.95 mph");
});

test("fullscreen keeps the keys and can recover from missing overlay data", async ({
  page,
}) => {
  await page.route("**/engine/**", (route) => route.abort());
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Fullscreen").click();
  await expect(page.locator(".balance-key")).toBeVisible();
  await button("Airflow").click();
  await button("Surface pressure").click();
  await expect(page.locator(".race-stage .pressure-legend")).toBeVisible();
  await expect(page.locator(".overlay-feedback")).toContainText(
    "Blue is slower",
  );
  await expect(button("Retry overlays")).toBeVisible({ timeout: 10000 });
  await page.unroute("**/engine/**");
  await button("Retry overlays").click();
  await expect(button("Stop overlays")).toHaveCount(0, { timeout: 10000 });
  await expect(button("Airflow")).toHaveAttribute("aria-pressed", "true");
});

test("saved wind trials keep their settings, sample identity and pressure key", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByText("Wind and model settings").click();
  const saved = page.getByLabel("Saved experiments");
  for (const [i, speed] of ["10", "12"].entries()) {
    await page.getByLabel(/Speed ·/).fill(speed);
    await page.locator(".primary").click();
    await button("Save experiment").click();
    await expect(saved.locator("option")).toHaveCount(i + 2);
  }
  await expect(saved.locator("option")).toHaveText([
    "Choose an experiment",
    /Uncut block · 10 m\/s · 1.225 kg\/m³ · 102.8 mN/,
    /Uncut block · 12 m\/s · 1.225 kg\/m³ · 147.1 mN/,
  ]);
  await page.reload();
  await button("Wedge").click();
  await saved.selectOption({ index: 2 });
  await button("Open").click();
  await expect(page.locator(".lesson h2")).toHaveText("Uncut block");
  await expect(button("Uncut block")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".completed-test")).toContainText("12 m/s");
  await button("Pressure slice").click();
  await expect(page.locator(".pressure-legend")).toContainText(
    "0 Pa · incoming air",
  );
  await expect(page.locator("#tunnel-pressure")).toBeInViewport();
  await expect(page.locator("#tunnel-pressure h2")).toBeFocused();
  await expect(page.locator(".pressure-legend")).toContainText("+25 Pa");
  await button("Back to model").click();
  await expect(button("Pressure slice")).toBeFocused();
});

test("race the trio, choose matched tuning, and scrub visible pressure slices", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#race");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Blue weight").press("Home");
  await page.getByRole("link", { name: "Wind Tunnel" }).click();
  await button("Compare all three").click();
  await button("Race these three").click();
  await expect(page.locator(".driver option:checked")).toHaveText([
    "Uncut block",
    "Wedge",
    "Curved racer",
  ]);
  await expect(page.getByLabel("Blue weight")).toHaveValue("3");
  await button("Set all to 5 oz and center").click();
  await expect(page.getByLabel("Blue weight")).toHaveValue("5");
  await expect(
    page.getByRole("group", { name: "Track side" }).getByRole("button"),
  ).toHaveText(["Red Track", "Blue Track"]);
  await button("Surface pressure").click();
  await button("Play").click();
  await expect(page.locator(".unlock-hint")).toBeVisible();
  await expect(button("Compare results")).toBeVisible({ timeout: 20000 });
  await page.getByLabel("Pressure slices").check();
  await expect(page.locator(".race-slices canvas")).toHaveCount(3);
  await expect(page.locator(".pressure-legend")).toContainText("+15 Pa");
  await expect(page.getByText(/inside the parachute/)).toHaveCount(0);
  await expect(page.locator(".race-slices")).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Race playhead")).toBeInViewport();
  await page.getByLabel("Race playhead").fill("1.56");
  await expect(page.locator(".slice-heading")).toContainText("1.560 s");
  await button("Compare results").click();
  await expect(page.locator(".race-result")).toContainText(
    "Top two · Yellow and Blue",
  );
});

test("equal balance percentages explain unequal distances", () => {
  const red = { ...cars[0], track: "Red" as const };
  const blue = { ...cars[4], track: "Blue" as const };
  const a = { ounces: 5, balance: 50 };
  expect(raceLesson(red, blue, a, a, true).why).toContain(
    "halfway between the axles",
  );
  expect(raceLesson(red, blue, a, a, true).why).toContain(
    "wheels are spaced differently",
  );
  const rear = { ...a, balance: 25 };
  expect(raceLesson(red, blue, rear, rear, true).why).toContain(
    "25% of the way",
  );
});

test("replacing a named baseline is reversible beside the result", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".first-look")).toBeInViewport();
  await button("Run simulation").click();
  await button("Save as baseline").click();
  await button("Wedge").click();
  await button("Run simulation").click();
  const context = page.locator(".result-context");
  await expect(context).toContainText("Uncut block (102.8 mN)");
  await button("Save as baseline").click();
  await expect(context).toContainText("Baseline set");
  await expect(context).not.toContainText("about the same");
  await expect(button("Clear baseline")).toBeVisible();
  await button("Undo baseline change").click();
  await expect(context).toContainText("Uncut block (102.8 mN)");
});
