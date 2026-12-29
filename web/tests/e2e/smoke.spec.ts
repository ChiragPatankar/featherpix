import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

/** Collects console errors so each test can assert there were none. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

/** Waits until no row is waiting or compressing. */
async function waitForBatch(page: Page) {
  await expect(
    page.locator('.file-row[data-status="queued"], .file-row[data-status="working"]'),
  ).toHaveCount(0, {
    timeout: 20_000,
  });
}

test("compresses a JPEG to a smaller WebP and downloads it", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(page).toHaveTitle(/Featherpix/);

  await page.setInputFiles("#file-input", fixture("photo.jpg"));
  await waitForBatch(page);
  const photo = row(page, "photo.jpg");
  await expect(photo.locator(".savings")).toHaveText(/^−\d+%$/);
  await expect(photo.locator(".file-detail")).toHaveText("640×480 · WEBP");

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10_000 }),
    photo.getByRole("link", { name: /^Download/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("photo.featherpix.webp");
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP");
  expect(bytes.length).toBeLessThan((await stat(fixture("photo.jpg"))).size);
  expect(errors).toEqual([]);
});

test("processes a mixed batch, reports removed metadata and zips the results", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await page.setInputFiles("#file-input", [
    fixture("gps-photo.jpg"),
    fixture("transparent.png"),
    fixture("corrupt.png"),
  ]);
  await waitForBatch(page);

  await expect(page.getByRole("status").filter({ hasText: "done" })).toHaveText(
    /^2 of 3 done · .* · 1 failed$/,
  );
  await expect(row(page, "gps-photo.jpg")).toContainText(
    "Removed GPS location and camera details.",
  );
  await expect(row(page, "corrupt.png")).toContainText("couldn't be read");

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10_000 }),
    page.getByRole("button", { name: /Download ZIP/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("featherpix-images.zip");
  const entries = unzipSync(new Uint8Array(await readFile(await download.path())));
  expect(Object.keys(entries).sort()).toEqual([
    "gps-photo.featherpix.webp",
    "transparent.featherpix.webp",
  ]);

  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("region", { name: "Your images" })).toBeHidden();
  expect(errors).toEqual([]);
});

test("compares before and after with the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "PNG" }).check();
  await expect(page.locator("#quality")).toBeDisabled();
  await page.setInputFiles("#file-input", fixture("transparent.png"));
  await waitForBatch(page);

  await row(page, "transparent.png")
    .getByRole("button", { name: /^Compare/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Encoded with oxipng (Rust)");
  const slider = dialog.getByRole("slider");
  await expect(slider).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("51");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("resizes and remembers settings after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "JPEG" }).check();
  await page.getByLabel("Resize to fit within").check();
  await page.getByLabel("Maximum width in pixels").fill("320");
  await page.setInputFiles("#file-input", fixture("photo.jpg"));
  await waitForBatch(page);
  await expect(row(page, "photo.jpg").locator(".file-detail")).toHaveText(
    "640×480 → 320×240 · JPG",
  );

  await page.reload();
  await expect(page.getByRole("radio", { name: "JPEG" })).toBeChecked();
  await expect(page.getByLabel("Resize to fit within")).toBeChecked();
  await expect(page.getByLabel("Maximum width in pixels")).toHaveValue("320");
});
