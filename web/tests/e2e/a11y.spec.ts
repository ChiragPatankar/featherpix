import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  // Readable failure output: rule id, impact and the offending elements.
  return violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    targets: v.nodes.map((n) => n.target.join(" ")),
  }));
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("has no WCAG 2.2 AA violations, empty and with a batch", async ({ page }) => {
      await page.goto("/");
      expect(await audit(page)).toEqual([]);

      await page.setInputFiles("#file-input", [
        fixture("gps-photo.jpg"),
        fixture("transparent.png"),
        fixture("corrupt.png"),
      ]);
      await expect(page.locator('.file-row[data-status="done"]')).toHaveCount(2);
      await page.locator("details.privacy-note summary").click(); // expanded text too
      expect(await audit(page)).toEqual([]);
    });

    test("has no violations with the comparison dialog open", async ({ page }) => {
      await page.goto("/");
      await page.setInputFiles("#file-input", fixture("photo.jpg"));
      await page.getByRole("button", { name: /^Compare/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await audit(page)).toEqual([]);
    });
  });
}

test("is usable with the keyboard alone", async ({ page }) => {
  await page.goto("/");
  // First Tab stops: brand link, then the file input inside the dropzone.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Featherpix home" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#file-input")).toBeFocused();

  // Space on the focused input opens the system file picker.
  const chooserPromise = page.waitForEvent("filechooser");
  await page.keyboard.press("Space");
  const chooser = await chooserPromise;
  await chooser.setFiles(fixture("photo.jpg"));

  // Format radios: Tab into the group, arrow keys move between options.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "WebP" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "JPEG" })).toBeChecked();

  // The row's actions are reachable and labelled.
  const download = page.getByRole("link", { name: "Download photo.featherpix.jpg" });
  await expect(download).toBeVisible();
  await download.focus();
  await expect(download).toBeFocused();
});
