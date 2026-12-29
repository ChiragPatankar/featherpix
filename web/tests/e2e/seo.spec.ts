import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ALL_PAGES, LANDING_PAGES } from "../../build/pages";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const path = (slug: string) => (slug ? `/${slug}` : "/");

test("every page has a unique title, description, canonical URL and H1", async ({ page }) => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const def of ALL_PAGES) {
    await page.goto(path(def.slug));
    await expect(page).toHaveTitle(def.title);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(def.h1);
    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description).toBe(def.description);
    expect(def.description.length).toBeLessThanOrEqual(160);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`${path(def.slug).replace("/", "\\/")}$`),
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /og-image\.png$/,
    );
    titles.add(def.title);
    descriptions.add(description ?? "");
  }
  expect(titles.size).toBe(ALL_PAGES.length);
  expect(descriptions.size).toBe(ALL_PAGES.length);
});

test("landing pages preselect their format and run the tool", async ({ page }) => {
  await page.goto("/compress-png");
  await expect(page.getByRole("radio", { name: "PNG" })).toBeChecked();
  await page.setInputFiles("#file-input", fixture("transparent.png"));
  await expect(page.locator('.file-row[data-status="done"] .file-detail')).toHaveText(/PNG$/);

  await page.goto("/png-to-webp");
  await expect(page.getByRole("radio", { name: "WebP" })).toBeChecked();
  await expect(
    page.getByRole("navigation", { name: "Tools" }).getByRole("link", { name: "PNG to WebP" }),
  ).toHaveAttribute("aria-current", "page");
});

test("a landing page passes the accessibility audit", async ({ page }) => {
  await page.goto("/jpg-to-webp");
  await page.locator(".faq-item summary").first().click();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("sitemap.xml lists every page and robots.txt points to it", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const def of ALL_PAGES) {
    expect(sitemap).toContain(`${path(def.slug)}</loc>`);
  }
  expect(sitemap.match(/<url>/g)).toHaveLength(LANDING_PAGES.length + 1);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/^Sitemap: https:\/\/.+\/sitemap\.xml$/m);
});

test("serves the 1200×630 social preview image", async ({ page }) => {
  await page.goto("/og-image.png");
  const size = await page.evaluate(() => {
    const img = document.querySelector("img");
    return img ? [img.naturalWidth, img.naturalHeight] : null;
  });
  expect(size).toEqual([1200, 630]);
});

test("structured data is valid JSON", async ({ page }) => {
  await page.goto("/png-to-jpg");
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const types = blocks.map((b) => (JSON.parse(b) as { "@type": string })["@type"]);
  expect(types).toEqual(["WebApplication", "FAQPage"]);
});
