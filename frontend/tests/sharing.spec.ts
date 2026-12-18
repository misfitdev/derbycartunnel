import { test, expect } from "@playwright/test";
import { gunzipSync } from "node:zlib";
import { entrants } from "../src/lib/garage";

test("private sharing is opt-in and reopens encrypted airflow without recalculating", async ({
  page,
  browser,
}) => {
  test.skip(
    process.env.SHARING_WORKER !== "1",
    "Requires the local sharing Worker",
  );
  await page.goto("/");
  await page
    .getByLabel("What else can we test?")
    .selectOption({ label: "Parachute" });
  await page.getByRole("button", { name: /Run simulation/ }).click();
  const share = page.getByRole("button", {
    name: "Share experiment",
    exact: true,
  });
  await share.click();
  await expect(
    page.getByText(/inspect or reconstruct the model/),
  ).toBeVisible();
  expect(await page.getByLabel("Share link").count()).toBe(0);
  const post = page.waitForResponse(
    (r) => r.url().endsWith("/api/share") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create private link" }).click();
  const response = await post;
  expect(response.status()).toBe(201);
  const { id, expires } = await response.json();
  const ninetyDays = 90 * 24 * 60 * 60 * 1000;
  const serverNow = Date.parse(
    response.headers()["date"] ?? new Date().toUTCString(),
  );
  expect(Math.abs(expires - serverNow - ninetyDays)).toBeLessThan(60_000);
  const linkField = page.getByLabel("Share link");
  await expect(linkField).toBeVisible();
  const link = await linkField.inputValue();
  expect(new URL(link).hash).toMatch(/^#share=[a-f0-9]{64}\.[\w-]{43}$/);

  const publicResponse = await page.request.get("/api/share/" + id);
  expect(publicResponse.headers()["cache-control"]).toContain("no-store");
  const cipher = await publicResponse.body();
  expect(cipher.subarray(0, 2).toString("hex")).not.toBe("1f8b");
  expect(cipher.includes("Parachute")).toBe(false);

  const fragmentKey = Buffer.from(
    new URL(link).hash.split(".")[1],
    "base64url",
  );
  const key = await crypto.subtle.importKey(
    "raw",
    fragmentKey,
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const decoded = gunzipSync(
    new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: cipher.subarray(0, 12) },
        key,
        cipher.subarray(12),
      ),
    ),
  );
  const headerEnd = decoded.indexOf(10);
  const metadata = JSON.parse(decoded.subarray(0, headerEnd).toString());
  const fitted = entrants().find(({ name }) => name === "Parachute")!.model
    .file;
  expect(metadata.racer).toMatchObject({
    name: "Parachute",
    mounted: true,
    sameGeometry: false,
  });
  expect(decoded.subarray(headerEnd + 1 + metadata.modelBytes)).toEqual(
    Buffer.from(await fitted.arrayBuffer()),
  );

  const recipient = await browser.newPage();
  await recipient.route("**/engine/**", (route) => route.abort());
  await recipient.goto(link);
  await expect(recipient.locator(".flow canvas")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    recipient.getByRole("button", { name: "Pressure slice", exact: true }),
  ).toBeVisible();
  await recipient
    .getByRole("button", { name: "Race this model", exact: true })
    .click();
  await expect(recipient.locator(".driver small").first()).toContainText(
    "Wheels fitted",
  );
  const received = await recipient
    .getByLabel("Red Track", { exact: true })
    .inputValue();
  await recipient
    .getByLabel("Blue Track", { exact: true })
    .selectOption(received);
  await recipient.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    recipient.getByRole("heading", { name: "Photo tie!" }),
  ).toBeVisible({ timeout: 15_000 });
  await recipient.close();
});

test("sharing rejects cross-origin writes and missing replays", async ({
  request,
}) => {
  test.skip(
    process.env.SHARING_WORKER !== "1",
    "Requires the local sharing Worker",
  );
  const response = await request.post("/api/share", {
    data: Buffer.alloc(60),
    headers: {
      Origin: "https://example.org",
      "Content-Type": "application/octet-stream",
    },
  });
  expect(response.status()).toBe(403);
  expect((await request.get("/api/share/" + "f".repeat(64))).status()).toBe(
    404,
  );
});
