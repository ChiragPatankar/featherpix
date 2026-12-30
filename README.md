<div align="center">

<img src="web/public/icons/icon-192.png" width="96" height="96" alt="Featherpix feather logo" />

# Featherpix

**Private image compression powered by Rust.**

Compress, resize and convert PNG, JPEG and WebP right in your browser.
Your files never leave your device.

[**Try it live →**](https://featherpix.officialchiragp1605.workers.dev) &nbsp;·&nbsp; [Benchmarks](docs/BENCHMARKS.md) &nbsp;·&nbsp; [Architecture](docs/ARCHITECTURE.md)

[![Live usage stats](https://img.shields.io/badge/usage-live%20stats-2f6f8f)](https://cloud.umami.is/share/YOUR-SHARE-ID/featherpix)
<!-- TODO: replace with a real recording (e.g. a 15 s screen capture as GIF/WebP, ~1 MB) -->
<img src="docs/screenshots/featherpix-demo.gif" width="720" alt="Featherpix demo: four photos compressed from 2.5 MB to 236 KB, then compared with a before/after slider" />

</div>

---

## Why Featherpix?

Most online compressors upload your photos to a server. Featherpix does all the
work **on your own device**, with an image engine written in Rust and compiled to
WebAssembly. No uploads, no account, no ads, and it keeps working **offline**
once it has loaded.

## Features

- 🔒 **Private by design:** files are processed locally in a Web Worker and never uploaded.
- 🛡️ **Strips hidden metadata,** and tells you what it removed ("GPS location, camera details").
- 🪶 **WebP, JPEG and PNG output** with a quality slider; PNGs are optimized losslessly with oxipng.
- 📦 **Batch mode:** drop dozens of images, processed in parallel, then **download all as a ZIP**.
- ↔️ **Before/after comparison slider** to check quality before you download.
- 📐 **Resize** to fit within a maximum width/height (never upscales).
- ⚡ **Fast:** Rust/WASM in a worker pool; the 11 KB page loads instantly and fetches the engine only when you need it.
- 📴 **Works offline** as an installable PWA.
- 🌗 **Light and dark mode,** responsive, keyboard and screen-reader friendly (axe-checked, WCAG 2.2 AA).
- 🔎 **Dedicated tools:** [PNG→WebP](https://featherpix.officialchiragp1605.workers.dev/png-to-webp), [JPG→WebP](https://featherpix.officialchiragp1605.workers.dev/jpg-to-webp), [Compress JPG](https://featherpix.officialchiragp1605.workers.dev/compress-jpg), [Compress PNG](https://featherpix.officialchiragp1605.workers.dev/compress-png), [WebP→JPG](https://featherpix.officialchiragp1605.workers.dev/webp-to-jpg), [PNG→JPG](https://featherpix.officialchiragp1605.workers.dev/png-to-jpg).

## Benchmarks

24 photos from the Kodak test suite (768×512, 14.68 MB as PNG), headless Chromium,
quality 75. Baseline = the browser's built-in `canvas` encoders, which most
in-browser compressors use. Full details and per-image results:
[docs/BENCHMARKS.md](docs/BENCHMARKS.md) (reproduce with `npm run bench`).

| Encoder | Total size | Saved | Median PSNR | Median time / image |
|---|---|---|---|---|
| **Featherpix WebP** (Rust decode + libwebp) | **1.13 MB** | **92%** | **35.12 dB** | 51 ms |
| **Featherpix JPEG** (Rust, tuned tables) | 1.38 MB | 91% | 34.59 dB | 14 ms |
| Baseline JPEG (canvas) | 1.52 MB | 90% | 34.74 dB | 10 ms |
| **Featherpix PNG** (oxipng, lossless) | 14.03 MB | 4% | lossless | 705 ms |
| Baseline PNG (canvas, lossless) | 20.26 MB | −38% | lossless | 27 ms |

- Featherpix **WebP is 26% smaller than the canvas JPEG at higher quality.**
- At **equal file size**, Featherpix JPEG scores **35.08 dB vs 34.74 dB** for the canvas encoder.
- Featherpix PNGs are **31% smaller** than the canvas PNG encoder's (both lossless).

## How it works

```mermaid
flowchart LR
  subgraph Page["Main thread (UI)"]
    Drop[Drop / pick files] --> Pool["Worker pool<br/>min(cores − 1, 4)"]
    Pool --> List[Results · compare · ZIP]
  end
  subgraph Workers["Web Workers"]
    Glue[wasm-bindgen glue] --> Engine
    subgraph Engine["featherpix-core (Rust → WASM)"]
      D[Detect format<br/>size limit<br/>EXIF rotation<br/>metadata report] --> R[Resize<br/>fast_image_resize] --> E[Encode]
    end
    E -->|JPEG| J[jpeg-encoder]
    E -->|PNG| O[oxipng]
    E -->|WebP| C["OffscreenCanvas libwebp<br/>fallback: image-webp"]
  end
  Pool -- "ArrayBuffer (transferred, zero-copy)" --> Glue
  Glue -- "compressed bytes (transferred)" --> Pool
  SW[("Service worker<br/>precache")] -.offline.-> Page
```

1. Your browser reads the file; its bytes are **transferred** (not copied) to a Web Worker.
2. The Rust engine detects the real format from the file's magic bytes, rejects
   decompression bombs before allocating, applies EXIF rotation and notes which
   metadata it is about to drop.
3. It resizes if asked, then encodes. JPEG and PNG are pure Rust; WebP uses the
   browser's libwebp because it measured clearly better than the pure-Rust encoder
   ([ADR 0001](docs/decisions/0001-webp-encoder.md)).
4. The result comes back to the page as a `Blob` you can compare and download.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the
[decision records](docs/decisions/).

## Tech stack

| Area | Choice |
|---|---|
| Engine | Rust 1.100, `image`, `jpeg-encoder`, `oxipng`, `image-webp`, `fast_image_resize` |
| JS ⇄ WASM | `wasm-bindgen` + `wasm-pack` (`--target web`), `wasm-opt` |
| Frontend | Plain TypeScript (strict) + Vite, no framework; CSS with custom properties |
| Concurrency | Web Worker pool with typed messages, transferable buffers, `AbortSignal` |
| Offline | `vite-plugin-pwa` (Workbox) |
| Quality | `cargo test`/clippy/fmt, Vitest, Playwright (+ axe-core), ESLint, Prettier |
| CI/CD | GitHub Actions → Cloudflare Workers (static assets) |

WASM size: **280 KB brotli** (894 KB raw), down from 329 KB / 1.44 MB for a default
release build ([ADR 0003](docs/decisions/0003-wasm-size.md)).

## Local development

Prerequisites: [Rust via rustup](https://rustup.rs) (the pinned toolchain installs
itself), [`wasm-pack`](https://github.com/wasm-bindgen/wasm-pack) 0.15, **clang**
(oxipng bundles C code), and Node.js 22+.

```bash
git clone https://github.com/ChiragPatankar/featherpix.git
cd featherpix/web
npm ci
npm run build:wasm     # compile the Rust engine to WebAssembly (web/src/wasm/)
npm run dev            # http://localhost:5173
```

| Command (in `web/`) | What it does |
|---|---|
| `npm run build` | Type-check and build the production site into `web/dist/` |
| `npm test` | Unit tests (Vitest), including tests against the real `.wasm` |
| `npm run test:e2e` | End-to-end tests in Chromium (`npx playwright install chromium` first) |
| `npm run lint` / `npm run format` | ESLint / Prettier |
| `npm run bench` | Run the benchmark and rewrite `docs/BENCHMARKS.md` |
| `npm run icons` | Re-render the PNG app icons from the feather SVG |

Rust (from the repo root): `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt`.

## Deployment

Pushes to `main` are tested and then deployed to Cloudflare by GitHub
Actions. One-time setup (accounts, API token, custom domain, optional
privacy-friendly analytics) is walked through in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). All site-wide settings live in
[`web/site.config.ts`](web/site.config.ts).

**Privacy promise:** images never leave your device, and a strict Content
Security Policy only allows requests back to the site itself plus the analytics
host. The public site counts visits with cookieless [Umami](https://umami.is)
(no personal data, nothing about your images); the code ships with analytics
off (`analytics: null`) for anyone self-hosting.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for the
workflow, code style and how to run the checks.

### Good first issues

- **Paste from clipboard:** Ctrl/Cmd+V to add a copied screenshot.
- **Keep-metadata option:** let photographers keep EXIF (copyright), with a clear privacy warning.
- **Warn about animated images:** animated WebP/PNG currently become their first frame.
- **Remember the comparison zoom:** add a 1:1 zoom toggle to the compare dialog.
- **AVIF output** (experimental, lazily loaded module).

See also [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## License

[MIT](LICENSE). Feather icon glyph adapted from [Feather Icons](https://feathericons.com) (MIT).
