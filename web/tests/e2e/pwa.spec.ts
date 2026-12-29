import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test("compresses images offline after the first visit", async ({ page, context }) => {
  await page.goto("/");
  // Wait until the service worker has installed (precached everything) and
  // controls this page. An explicit timeout gives a clear failure instead of
  // hanging until the test timeout if installation ever stalls.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 15_000,
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // The worker's WASM fetch must also come from the cache.
  await page.setInputFiles("#file-input", fixture("photo.jpg"));
  await expect(page.locator('.file-row[data-status="done"]')).toHaveCount(1, { timeout: 20_000 });
  await context.setOffline(false);
});

test("serves a valid web app manifest with icons", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const manifest = (await (await request.get(href ?? "")).json()) as {
    name: string;
    short_name: string;
    display: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(manifest).toMatchObject({
    name: "Featherpix",
    short_name: "Featherpix",
    display: "standalone",
  });
  expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons) {
    const response = await request.get(icon.src);
    expect(response.headers()["content-type"]).toBe("image/png");
  }
});
