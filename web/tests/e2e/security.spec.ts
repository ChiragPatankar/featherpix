import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test("runs every feature under the strict Content Security Policy", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("'wasm-unsafe-eval'");

  // WebP (canvas path), JPEG and PNG (WASM in the worker), compare, ZIP.
  for (const format of ["WebP", "JPEG", "PNG"]) {
    await page.getByRole("radio", { name: format }).check();
    await page.setInputFiles("#file-input", fixture("transparent.png"));
  }
  await expect(page.locator('.file-row[data-status="done"]')).toHaveCount(3, { timeout: 20_000 });
  await page
    .getByRole("button", { name: /^Compare/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10_000 }),
    page.getByRole("button", { name: /Download ZIP/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("featherpix-images.zip");
  expect(violations).toEqual([]);
});
