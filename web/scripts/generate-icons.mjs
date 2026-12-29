// Renders the Featherpix app icons (PNG) from the feather SVG with headless
// Chromium, so they can be regenerated any time:
//   cd web && npm run icons   (or PW_CHROMIUM_PATH=/path/to/chrome npm run icons)
// (PW_CHROMIUM_PATH is optional; Playwright's own Chromium is used otherwise.)
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const FEATHER = `
  <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/>
  <line x1="16" y1="8" x2="2" y2="22"/>
  <line x1="17.5" y1="15" x2="9" y2="15"/>`;

/**
 * @param size   output size in px
 * @param glyph  feather size as a fraction of the icon
 * @param radius corner radius as a fraction (0 = square, for maskable icons,
 *               which the OS crops into its own shape)
 */
function iconHtml(size, glyph, radius) {
  const g = Math.round(size * glyph);
  return `<!doctype html><html><body style="margin:0">
    <div style="width:${size}px;height:${size}px;display:grid;place-items:center;
      border-radius:${size * radius}px;background:linear-gradient(160deg,#eaf4f8,#cfe5ee)">
      <svg width="${g}" height="${g}" viewBox="0 0 24 24" fill="none" stroke="#2f6f8f"
        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FEATHER}</svg>
    </div></body></html>`;
}

const ICONS = [
  { file: "icon-192.png", size: 192, glyph: 0.62, radius: 0.22 },
  { file: "icon-512.png", size: 512, glyph: 0.62, radius: 0.22 },
  // Maskable: full-bleed background, glyph inside the central 80% "safe zone".
  { file: "icon-maskable-512.png", size: 512, glyph: 0.5, radius: 0 },
  // iOS adds its own rounded corners.
  { file: "apple-touch-icon.png", size: 180, glyph: 0.62, radius: 0 },
];

const outDir = new URL("../public/icons/", import.meta.url);
await mkdir(outDir, { recursive: true });
const executablePath = process.env.PW_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
for (const icon of ICONS) {
  const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
  await page.setContent(iconHtml(icon.size, icon.glyph, icon.radius));
  await page.screenshot({ path: new URL(icon.file, outDir).pathname, omitBackground: true });
  await page.close();
  console.log(`wrote ${icon.file}`);
}
await browser.close();
