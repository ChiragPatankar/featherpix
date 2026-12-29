// Featherpix benchmark: real photos, real browser.
//
//   cd web && npm run build:wasm && npm run bench
//   (set PW_CHROMIUM_PATH to reuse an installed Chromium)
//
// Downloads the 24 Kodak test photos (768×512, released by Kodak for
// unrestricted use) into bench-images/ (git-ignored), then compresses each in
// headless Chromium, comparing Featherpix with the browser's built-in canvas
// encoders, the typical "baseline" approach for in-browser compression.
// Writes the results to ../docs/BENCHMARKS.md.
import { mkdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const KODAK_COMMIT = "dd2e1105fe8d9afe1120cd7e4c0e5e41f509a81b";
const KODAK_BASE = `https://raw.githubusercontent.com/MohamedBakrAli/Kodak-Lossless-True-Color-Image-Suite/${KODAK_COMMIT}/PhotoCD_PCD0992`;
const NAMES = Array.from({ length: 24 }, (_, i) => `${String(i + 1).padStart(2, "0")}.png`);
const QUALITY = 75;
const imageDir = new URL("../bench-images/", import.meta.url);

async function downloadImages() {
  await mkdir(imageDir, { recursive: true });
  for (const name of NAMES) {
    const target = new URL(name, imageDir);
    try {
      if ((await stat(target)).size > 0) continue;
    } catch {
      // not downloaded yet
    }
    const response = await fetch(`${KODAK_BASE}/${name}`);
    if (!response.ok) throw new Error(`Download failed for ${name}: ${response.status}`);
    await writeFile(target, new Uint8Array(await response.arrayBuffer()));
    process.stdout.write(".");
  }
  console.log(" images ready");
}

/** Runs inside the page: everything here executes in Chromium. */
async function benchInPage({ names, quality, sizeMatch }) {
  const { Compressor } = await import("/src/workers/client.ts");
  const compressor = new Compressor();

  async function pixels(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  }
  function psnr(a, b) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const d = a[i + c] - b[i + c];
        sum += d * d;
        n++;
      }
    }
    return 10 * Math.log10((255 * 255) / (sum / n));
  }
  async function featherpix(bytes, format, q = quality) {
    const start = performance.now();
    const result = await compressor.compress(bytes.slice().buffer, {
      format,
      quality: q,
      maxWidth: null,
      maxHeight: null,
    });
    return { blob: result.blob, ms: performance.now() - start };
  }
  async function canvas(original, type) {
    const start = performance.now();
    const bitmap = await createImageBitmap(original);
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    c.getContext("2d").drawImage(bitmap, 0, 0);
    const blob = await c.convertToBlob({ type, quality: quality / 100 });
    return { blob, ms: performance.now() - start };
  }

  // Warm up the worker and WASM so the first image isn't penalized.
  const first = new Uint8Array(await (await fetch(`/bench-images/${names[0]}`)).arrayBuffer());
  await featherpix(first, "jpeg");

  const rows = [];
  for (const name of names) {
    const bytes = new Uint8Array(await (await fetch(`/bench-images/${name}`)).arrayBuffer());
    const original = new Blob([bytes], { type: "image/png" });
    const reference = await pixels(original);
    const entry = { name, original: bytes.length };
    for (const [key, run] of [
      ["fpJpeg", () => featherpix(bytes, "jpeg")],
      ["cvJpeg", () => canvas(original, "image/jpeg")],
      ["fpWebp", () => featherpix(bytes, "webp")],
      ["fpPng", () => featherpix(bytes, "png")],
      ["cvPng", () => canvas(original, "image/png")],
    ]) {
      const { blob, ms } = await run();
      entry[key] = { size: blob.size, ms, psnr: psnr(reference, await pixels(blob)) };
    }
    rows.push(entry);
  }
  // Equal-size comparison: quality settings mean different things in
  // different encoders, so find the Featherpix JPEG quality whose total size
  // matches the canvas JPEG total, and compare PSNR there (interpolated).
  let matched = null;
  if (sizeMatch) {
    const target = rows.reduce((n, r) => n + r.cvJpeg.size, 0);
    const images = [];
    for (const name of names) {
      const bytes = new Uint8Array(await (await fetch(`/bench-images/${name}`)).arrayBuffer());
      images.push({ bytes, reference: await pixels(new Blob([bytes], { type: "image/png" })) });
    }
    let previous = null;
    for (let q = quality; q <= 95; q++) {
      let size = 0;
      const scores = [];
      for (const { bytes, reference } of images) {
        const { blob } = await featherpix(bytes, "jpeg", q);
        size += blob.size;
        scores.push(psnr(reference, await pixels(blob)));
      }
      scores.sort((a, b) => a - b);
      const point = { q, size, psnr: (scores[11] + scores[12]) / 2 };
      if (size >= target && previous) {
        const t = (target - previous.size) / (size - previous.size);
        matched = {
          size: target,
          psnr: previous.psnr + t * (point.psnr - previous.psnr),
          q: `${String(previous.q)}–${String(q)}`,
        };
        break;
      }
      previous = point;
    }
  }
  compressor.dispose();
  return { rows, matched, userAgent: navigator.userAgent };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
const pct = (part, whole) => `${Math.round((1 - part / whole) * 100)}%`;

function report({ rows, matched, userAgent }) {
  const total = (key) => sum(rows.map((r) => r[key].size));
  const med = (key, field) => median(rows.map((r) => r[key][field]));
  const original = sum(rows.map((r) => r.original));
  const line = (label, key, lossless) =>
    `| ${label} | ${mb(total(key))} | ${pct(total(key), original)} | ${
      lossless ? "lossless" : `${med(key, "psnr").toFixed(2)} dB`
    } | ${Math.round(med(key, "ms"))} ms |`;
  const chromeVersion = /Chrome\/([\d.]+)/.exec(userAgent)?.[1] ?? "unknown";
  return `# Benchmarks

Generated by \`web/scripts/benchmark.mjs\` (\`npm run bench\`) on ${new Date()
    .toISOString()
    .slice(0, 10)}.

- **Images:** the 24 photos of the Kodak test suite (768×512, lossless PNG,
  ${mb(original)} in total).
- **Browser:** headless Chromium ${chromeVersion}, ${os.cpus().length} CPU cores
  (${os.cpus()[0]?.model.trim() ?? "unknown CPU"}).
- **Quality setting:** ${QUALITY} for every lossy encoder.
- **Baseline:** the browser's built-in \`canvas.convertToBlob()\` encoders, the
  usual approach of in-browser JavaScript compressors.
- **PSNR** is measured against the original pixels (higher = closer to the
  original; +3 dB ≈ half the error). Times are medians per image, including
  worker messaging for Featherpix.

| Encoder | Total size | Saved | Median PSNR | Median time |
|---|---|---|---|---|
${line("**Featherpix JPEG** (jpeg-encoder, ImageMagick tables)", "fpJpeg", false)}
${line("Baseline JPEG (canvas)", "cvJpeg", false)}
${line("**Featherpix WebP** (Rust decode + libwebp)", "fpWebp", false)}
${line("**Featherpix PNG** (oxipng, lossless)", "fpPng", true)}
${line("Baseline PNG (canvas, lossless)", "cvPng", true)}

${
  matched
    ? `**Equal-size comparison (JPEG):** at the same total size as the canvas JPEGs
(${mb(matched.size)}, Featherpix quality ≈ ${matched.q}), Featherpix JPEG reaches a median
PSNR of **${matched.psnr.toFixed(2)} dB** vs **${median(rows.map((r) => r.cvJpeg.psnr)).toFixed(2)} dB** for the canvas encoder.
`
    : ""
}
### Per image

| Image | Original | FP JPEG | Canvas JPEG | FP WebP | FP PNG | Canvas PNG |
|---|---|---|---|---|---|---|
${rows
  .map((r) => {
    const kb = (n) => `${Math.round(n / 1024)} KB`;
    const lossy = (k) => `${kb(r[k].size)} · ${r[k].psnr.toFixed(1)} dB`;
    return `| ${r.name} | ${kb(r.original)} | ${lossy("fpJpeg")} | ${lossy("cvJpeg")} | ${lossy("fpWebp")} | ${kb(r.fpPng.size)} | ${kb(r.cvPng.size)} |`;
  })
  .join("\n")}
`;
}

await downloadImages();
const server = await createServer({
  root: new URL("..", import.meta.url).pathname,
  server: { port: 5199, strictPort: true },
  logLevel: "error",
});
await server.listen();
const executablePath = process.env.PW_CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
try {
  const page = await browser.newPage();
  await page.goto("http://localhost:5199/");
  const results = await page.evaluate(benchInPage, {
    names: NAMES,
    quality: QUALITY,
    sizeMatch: true,
  });
  const markdown = report(results);
  await writeFile(new URL("../../docs/BENCHMARKS.md", import.meta.url), markdown);
  console.log(markdown.split("### Per image")[0]);
} finally {
  await browser.close();
  await server.close();
}
