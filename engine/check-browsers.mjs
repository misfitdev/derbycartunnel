import {
  chromium,
  firefox,
  webkit,
} from "../frontend/node_modules/playwright/index.mjs";

const url = process.env.TUNNEL_URL ?? "http://127.0.0.1:18787";
const matrix = [
  ["Chromium", chromium, process.env.PW_EXE],
  ["Firefox", firefox, process.env.FIREFOX_EXE],
  ["WebKit", webkit, process.env.WEBKIT_EXE],
];
for (const [name, launcher, executablePath] of matrix) {
  if (process.env.ONLY_ENGINE && process.env.ONLY_ENGINE !== name) continue;
  const browser = await launcher.launch({ executablePath });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.goto(url + "/#race");
    await page
      .getByLabel("Red Track", { exact: true })
      .selectOption({ label: "Sprinkle donut" });
    await page
      .getByLabel("Blue Track", { exact: true })
      .selectOption({ label: "Parachute" });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page
      .getByRole("heading", { name: /wins · Sprinkle donut/ })
      .waitFor({ timeout: 15_000 });
    await page
      .getByRole("button", { name: "Air pressure", exact: true })
      .click();
    await page.getByLabel("Pressure slices").check();
    await page
      .locator(".pressure-slice canvas")
      .last()
      .waitFor({ timeout: 10_000 });
    await page.getByRole("img", { name: /Race graph/ }).waitFor();
    console.log(
      JSON.stringify({
        engine: name,
        version: browser.version(),
        overflow: await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        webglRendered: Boolean(
          await page.locator(".track-window canvas").count(),
        ),
      }),
    );
  } finally {
    await browser.close();
  }
}
