// Renders the Featherpix app icons and the social preview image (PNG) from
// HTML/SVG with headless Chromium, so they can be regenerated any time:
//   cd web && npm run icons   (or PW_CHROMIUM_PATH=/path/to/chrome npm run icons)
// (PW_CHROMIUM_PATH is optional; Playwright's own Chromium is used otherwise.)
import { mkdir, readFile, writeFile } from "node:fs/promises";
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

/** The 1200×630 Open Graph / Twitter card image. */
function socialHtml() {
  return `<!doctype html><html><body style="margin:0">
  <div style="width:1200px;height:630px;box-sizing:border-box;padding:80px 90px;position:relative;overflow:hidden;
    font-family:'Inter','Segoe UI',system-ui,sans-serif;color:#1b2a35;
    background:radial-gradient(900px 500px at 85% 10%,#d7ebf3,transparent 70%),linear-gradient(160deg,#f7fafc,#e6f1f6)">
    <svg width="520" height="520" viewBox="0 0 24 24" fill="none" stroke="#2f6f8f" stroke-opacity="0.08"
      stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"
      style="position:absolute;right:-60px;bottom:-90px">${FEATHER}</svg>
    <div style="display:flex;align-items:center;gap:28px">
      <div style="width:120px;height:120px;border-radius:30px;display:grid;place-items:center;
        background:linear-gradient(160deg,#eaf4f8,#cfe5ee);box-shadow:0 10px 30px rgba(27,42,53,.12)">
        <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="#2f6f8f" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round">${FEATHER}</svg>
      </div>
      <div style="font-size:96px;font-weight:700;letter-spacing:-3px">Featherpix</div>
    </div>
    <div style="margin-top:44px;font-size:52px;font-weight:600;letter-spacing:-1px;line-height:1.15;max-width:900px">
      Private image compression powered by Rust.</div>
    <div style="margin-top:22px;font-size:30px;color:#566672">PNG · JPEG · WebP, right in your browser.</div>
    <div style="position:absolute;left:90px;bottom:70px;display:flex;gap:16px;font-size:26px;font-weight:600">
      <span style="padding:12px 22px;border-radius:999px;background:#e3f4ec;color:#1f7a52">🔒 No uploads</span>
      <span style="padding:12px 22px;border-radius:999px;background:#e2eff5;color:#235a75">Rust + WebAssembly</span>
      <span style="padding:12px 22px;border-radius:999px;background:#e2eff5;color:#235a75">Works offline</span>
    </div>
  </div></body></html>`;
}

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
const social = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await social.setContent(socialHtml());
await social.screenshot({ path: new URL("../public/og-image.png", import.meta.url).pathname });
console.log("wrote og-image.png");
await browser.close();

// Shrink the PNGs losslessly with Featherpix's own engine (oxipng), if built.
try {
  const wasmDir = new URL("../src/wasm/", import.meta.url);
  const glue = await import(new URL("featherpix_core.js", wasmDir).href);
  await glue.default({
    module_or_path: await readFile(new URL("featherpix_core_bg.wasm", wasmDir)),
  });
  const files = [
    ...ICONS.map((i) => new URL(i.file, outDir)),
    new URL("../public/og-image.png", import.meta.url),
  ];
  for (const file of files) {
    const input = await readFile(file);
    const result = glue.compress(new Uint8Array(input), "png", 100);
    const output = result.takeBytes();
    result.free();
    if (output.length < input.length) await writeFile(file, output);
    console.log(
      `optimized ${file.pathname.split("/").pop()}: ${input.length} → ${Math.min(input.length, output.length)} bytes`,
    );
  }
} catch {
  console.log("(skipped PNG optimization: run `npm run build:wasm` first)");
}
