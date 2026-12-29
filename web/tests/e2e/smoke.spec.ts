import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

/** Fails the test if the page logs any error. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function waitForResult(page: Page) {
  await expect(page.locator("#result")).toBeVisible();
  await expect(page.locator("#result")).not.toHaveClass(/is-busy/, { timeout: 20_000 });
}

test("compresses a JPEG to a smaller WebP and downloads it", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(page).toHaveTitle(/Featherpix/);

  await page.setInputFiles("#file-input", fixture("photo.jpg"));
  await waitForResult(page);

  await expect(page.locator("#result-savings")).toHaveText(/^−\d+%$/);
  await expect(page.locator("#stat-dimensions")).toHaveText("640 × 480");
  await expect(page.locator("#result-engine")).toContainText("libwebp");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#download").click(),
  ]);
  expect(download.suggestedFilename()).toBe("photo.featherpix.webp");
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("RIFF");
  expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP");
  expect(bytes.length).toBeLessThan((await stat(fixture("photo.jpg"))).size);

  expect(errors).toEqual([]);
});

test("converts a transparent PNG losslessly to an optimized PNG", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "PNG" }).check();
  await expect(page.locator("#quality")).toBeDisabled();

  await page.setInputFiles("#file-input", fixture("transparent.png"));
  await waitForResult(page);
  await expect(page.locator("#result-engine")).toContainText("oxipng");
  await expect(page.locator("#download")).toHaveAttribute("download", "transparent.featherpix.png");
  expect(errors).toEqual([]);
});

test("explains corrupted and unsupported files", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("#file-input", fixture("corrupt.png"));
  await expect(page.getByRole("alert")).toHaveText(/couldn't be read/);
  await page.setInputFiles("#file-input", fixture("not-an-image.txt"));
  await expect(page.getByRole("alert")).toHaveText(/isn't supported/);

  // And it recovers with a good file.
  await page.setInputFiles("#file-input", fixture("photo.webp"));
  await waitForResult(page);
  await expect(page.getByRole("alert")).toBeHidden();
});
