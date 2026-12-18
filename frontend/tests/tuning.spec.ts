import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { runLane, track, mass, finish } from "../src/lib/race";

import { referenceEnergy } from "./referenceEnergy";
import {
  trackProfile,
  dynamics,
  motion,
  pitch,
  slope,
  flat,
  gateInset,
  deckLength,
  brakeLength,
} from "../src/lib/racePhysics";

test("Scouting America deck, supports and timed section", () => {
  expect(deckLength / 0.0254).toBeCloseTo(384, 9);
  expect(gateInset / 0.0254).toBeCloseTo(8, 9);
  expect(brakeLength / 0.0254).toBeCloseTo(36, 9);
  expect(finish / 0.0254).toBeCloseTo(340, 9);
  for (const [inches, height] of [
    [0, 48],
    [11, 43],
    [87, 12],
    [348, 0],
  ]) {
    expect(track(inches * 0.0254 - gateInset).z / 0.0254).toBeCloseTo(
      height,
      9,
    );
  }
  expect((pitch * 180) / Math.PI).toBeCloseTo(27.036, 2);
  for (const join of [slope, flat]) {
    const a = track(join - 1e-6),
      b = track(join + 1e-6);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(2e-6, 11);
    expect(a.angle).toBeCloseTo(b.angle, 5);
  }
});

test("Duke Table 2 reproduces the inclined and horizontal analytic solutions", () => {
  // Eqs. 12, 17 and 18, using the paper's car, air and straight lengths.
  const m = 0.191,
    q = 0.5 * 1.2041 * 1.1 * 0.00146;
  const M = m + 4 * 0.00265 * (0.0107 / 0.0151) ** 2;
  const gamma = q / M;
  for (const [degrees, length, initial] of [
    [26, 2.16, 0],
    [0, 4.21, 4.3],
  ]) {
    const theta = (degrees * Math.PI) / 180;
    const eta =
      (9.81 *
        (m * Math.sin(theta) -
          ((2 * 0.167 * 0.00254) / 0.0151) * (m - 0.0106) * Math.cos(theta))) /
      M;
    const a = (v: number) =>
      dynamics(m).straight.forces(theta, v, { quadratic: q, skin: 0 })
        .acceleration;
    let s = 0,
      v = initial,
      t = 0;
    while (s < length && t < 3) {
      const mid = v + 0.0005 * a(v);
      s += 0.001 * mid;
      v += 0.001 * a(mid);
      t += 0.001;
    }
    const exact = degrees
      ? Math.sqrt(eta / gamma) * Math.tanh(Math.sqrt(eta * gamma) * t)
      : Math.sqrt(-eta / gamma) *
        Math.tan(
          Math.atan(initial * Math.sqrt(gamma / -eta)) -
            Math.sqrt(-eta * gamma) * t,
        );
    expect(v).toBeCloseTo(exact, 7);
    if (degrees)
      expect(s).toBeCloseTo(
        Math.log(Math.cosh(Math.sqrt(eta * gamma) * t)) / gamma,
        7,
      );
    expect(s).toBeGreaterThanOrEqual(length);
  }
  // Check Eq. 20 in angular coordinates and Eq. 22 in downhill direction.
  const R =
    (1.17 - 2.16 * Math.sin((26 * Math.PI) / 180)) /
    (1 - Math.cos((26 * Math.PI) / 180));
  const { curve } = dynamics(m, R);
  const J =
    m * (R - 0.013) ** 2 +
    4 * 0.00265 * ((0.0107 / 0.0151) * R) ** 2 +
    0.00025205;
  expect(curve.effective * R * R).toBeCloseTo(J, 12);
  const angle = 0.3,
    w = 1.8;
  const torque =
    m * 9.81 * (R - 0.013) * Math.sin(angle) -
    q * R ** 3 * w * w -
    ((2 * 0.167 * 0.00254) / 0.0151) *
      R *
      (m - 0.0106) *
      (9.81 * Math.cos(angle) + (R - 0.013) * w * w);
  expect(
    curve.forces(angle, R * w, { quadratic: q, skin: 0 }).acceleration,
  ).toBeCloseTo((R * torque) / J, 10);
});

test("Duke track reconstruction matches Eq. 5 and full dissipative work balance", () => {
  // Table 2 does not state R. Infer a tangent arc from the gate height,
  // slope and inclined length. The flat section ends at the timer.
  const m = 0.191,
    top = 1.17,
    angle = (26 * Math.PI) / 180,
    ramp = 2.16,
    x = 0.098;
  const q = 0.5 * 1.2041 * 1.1 * 0.00146;
  const profile = trackProfile(top, angle, ramp);
  const end = profile.flat + 4.21;
  const model = motion(m, x, { quadratic: q, skin: 0 }, profile);
  const start = model.sample(0, 0);
  const M = m + 4 * 0.00265 * (0.0107 / 0.0151) ** 2;
  // Fig. 2 and Eq. 5 give v² without losses, in m²/s².
  expect((2 * start.energy) / M).toBeCloseTo(23.12796785869, 9);
  const reference = referenceEnergy(m, x, q, 0, {
    top,
    pitch: angle,
    ramp,
    finish: end,
  });
  let s = 0,
    u = 0;
  for (let i = 0; i < 3000; i++) {
    const dt = Math.min(0.001, reference.time - i * 0.001);
    if (dt <= 0) break;
    ({ s, u } = model.step(s, u, dt));
  }
  expect(s).toBeCloseTo(end, 5);
  expect(model.sample(s, u).v).toBeCloseTo(reference.v, 5);
});

test("15 shape fixtures agree with independent work and energy integration", () => {
  const fixtures = JSON.parse(
    readFileSync("../docs/reference/solver-fixtures.json", "utf8"),
  );
  const path = "public/engine/replays/";
  const files = readdirSync(path);
  expect(fixtures).toHaveLength(15);
  for (const fixture of fixtures) {
    const file = files.find(
      (name) =>
        name.includes(fixture.geometryHash) &&
        name.endsWith("_geometry.json.gz"),
    );
    const result = JSON.parse(gunzipSync(readFileSync(path + file)).toString());
    const quadratic =
      (result.dragTerms.shape * result.frontal_area_m2 * 1.225) / 2;
    const skin = result.drag_force_newtons - quadratic;
    const standardCars = [
      "Uncut block",
      "Wedge",
      "Curved racer",
      "Dream car",
      "Kit racer",
    ];
    const standard = standardCars.includes(fixture.name);
    const longBase = standardCars.slice(0, 3).includes(fixture.name);
    const wheelbase = longBase ? 120 : 111.125;
    const rear = longBase ? 148.9 : 152.4;
    // The ten object fixtures supply drag only. Use nominal kit axles.
    const cases = standard
      ? [0, 1, 25, 50, 75, 100].flatMap((balance) =>
          Array.from({ length: 31 }, (_, i) => [(i + 30) / 10, balance]),
        )
      : [
          [3, 100],
          [5, 50],
          [6, 0],
        ];
    for (const [ounces, balance] of cases) {
      const lane = runLane(
        { quadratic, skin },
        { ounces, balance },
        wheelbase,
        rear,
      );
      const reference = referenceEnergy(
        ounces * 0.028349523125,
        (rear - (wheelbase * balance) / 100) / 1000,
        quadratic,
        skin,
      );
      const label = fixture.name + " at " + ounces + " oz and " + balance + "%";
      expect(lane.time, label).toBeCloseTo(reference.time, standard ? 6 : 5);
      const end = lane.at(lane.time);
      expect(end.v, label).toBeCloseTo(reference.v, standard ? 6 : 5);
      expect(end.energy + end.airLoss + end.rollingLoss).toBeCloseTo(
        lane.at(0).energy,
        5,
      );
    }
  }
});

const drag = { quadratic: 0.0004, skin: 0.00005 };
test("weight steps and balance change energy and times independently", () => {
  let last = Infinity;
  for (let i = 30; i <= 60; i++) {
    const lane = runLane(drag, { ounces: i / 10, balance: 50 });
    expect(lane.time).toBeLessThan(last);
    last = lane.time;
  }
  for (const ounces of [2.9, 6.1, 5.05, NaN])
    expect(() => runLane(drag, { ounces, balance: 50 })).toThrow();
  const centered = runLane(drag, undefined, 120);
  for (const balance of [0, 1, 25, 75, 100]) {
    const lane = runLane(drag, { ounces: 5, balance }, 120);
    const energy =
      mass * 9.81 * (50 - balance) * 0.0012 * Math.sin(track(0).angle);
    expect(lane.at(0).energy - centered.at(0).energy).toBeCloseTo(energy, 10);
    expect(lane.at(0.5).v).toBe(centered.at(0.5).v);
    expect(Math.sign(centered.time - lane.time)).toBe(Math.sign(energy));
    const end = lane.at(lane.time);
    expect(end.s).toBeCloseTo(finish, 7);
    const base = centered.at(centered.time);
    expect(
      end.energy +
        end.airLoss +
        end.rollingLoss -
        base.energy -
        base.airLoss -
        base.rollingLoss,
    ).toBeCloseTo(energy, 3);
  }
  for (const balance of [-10, -1]) {
    const lane = runLane(drag, { ounces: 6, balance });
    expect(lane.failed).toBe("Front lifted");
    expect(lane.position(3)).toBe(0);
  }
});

test("race settings persist, lock during replay and isolate a lifted car", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/#race");
  const play = page.getByRole("button", { name: "Play", exact: true });
  const weight = page.getByLabel("Blue weight");
  const red = page.getByLabel("Red balance point");
  const blue = page.getByLabel("Blue balance point");
  await weight.press("End");
  await expect(weight).toHaveValue("6");
  await expect(page.getByText("Over the 5 oz derby limit")).toBeVisible();
  await weight.press("ArrowLeft");
  await red.press("Home");
  await blue.press("Home");
  await expect(play).toBeDisabled();
  for (let i = 0; i < 9; i++) await blue.press("ArrowRight");
  await expect(play).toBeDisabled();
  await blue.press("ArrowRight");
  await expect(blue).toHaveValue("0");
  await expect(page.getByText("No weight on front wheels")).toBeVisible();
  await expect(play).toBeEnabled();
  await play.click();
  await expect(weight).toBeDisabled();
  await expect(page.locator(".race-result")).toContainText(
    "Red Track · DNF · Front lifted",
    { timeout: 20000 },
  );
  await expect(page.locator(".timers b").first()).toHaveText("DNF");
  await expect(page.locator(".timers b").last()).toHaveText(/^[23]\./);
  await expect(page.locator(".race-comparison")).toContainText("5.9 oz");
  await page.getByRole("button", { name: "New Race" }).click();
  await expect(weight).toBeEnabled();
  await weight.press("Home");
  await play.click();
  await expect(page.locator(".race-previous")).toContainText("3.0 oz", {
    timeout: 20000,
  });
  await expect(page.locator(".race-previous")).toContainText("5.9 oz");
  await page.reload();
  await expect(weight).toHaveValue("3");
  await expect(red).toHaveValue("-10");
  await expect(blue).toHaveValue("0");
});

test("balance marker and pointer align with the physical axles", async ({
  page,
}) => {
  await page.goto("/#race");
  const slider = page.getByLabel("Blue balance point");
  const car = page.locator(".balance-car").filter({ has: slider });
  for (const [name, rear, front] of [
    ["Kit racer", 25.4, 136.525],
    ["Uncut block", 28.9, 148.9],
  ] as const) {
    await page
      .getByLabel("Blue Track", { exact: true })
      .selectOption({ label: name });
    await slider.scrollIntoViewIfNeeded();
    const box = (await car.boundingBox())!;
    const x = (mm: number) => box.x + (box.width * mm) / 177.8;
    const marker = async () => {
      const pin = (await car.locator(".balance-marker").boundingBox())!;
      return pin.x + pin.width / 2;
    };
    await slider.press("End");
    expect(Math.abs((await marker()) - x(front))).toBeLessThan(0.5);
    await page.mouse.move(await marker(), box.y + 10);
    await page.mouse.down();
    await page.mouse.move(x(rear), box.y + 10, { steps: 5 });
    await page.mouse.up();
    await expect(slider).toHaveValue("0");
    expect(Math.abs((await marker()) - x(rear))).toBeLessThan(0.5);
    await slider.press("Home");
    expect(await marker()).toBeLessThan(x(rear));
  }
});

test("Reset restores only its car and locks during a race", async ({
  page,
}) => {
  await page.goto("/#race");
  const reset = page.getByRole("button", { name: "Reset Red car" });
  const red = page.getByLabel("Red Track", { exact: true });
  await red.selectOption({ label: "Kit racer" });
  for (const name of ["Red", "Blue"]) {
    await page.getByLabel(name + " weight").press("End");
    await page.getByLabel(name + " balance point").press("Home");
  }
  await reset.click();
  await expect(red).toHaveValue("4");
  await expect(page.getByLabel("Red weight")).toHaveValue("5");
  await expect(page.getByLabel("Red balance point")).toHaveValue("50");
  await expect(page.getByLabel("Blue weight")).toHaveValue("6");
  await expect(page.getByLabel("Blue balance point")).toHaveValue("-10");
  const card = page.locator(".driver").first();
  const edges = await card
    .locator("select,.tune-row input[type=range],.balance-car")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  expect(edges[0]).toBeCloseTo(edges[1], 1);
  expect(edges[0]).toBeCloseTo(edges[2], 1);
  await expect(red).toHaveCSS("border-top-width", "1px");
  await red.focus();
  await expect(red).toHaveCSS("outline-style", "none");
  await expect(red).toHaveCSS("border-color", "rgb(54, 74, 94)");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(reset).toBeDisabled();
  await page.getByRole("button", { name: "New Race" }).click();
  await expect(reset).toBeEnabled();
  await page
    .getByRole("button", { name: "Remove car from Blue Track" })
    .click();
  await expect(reset).toBeVisible();
  await expect(page.locator(".remove-car")).toHaveCount(0);
});
