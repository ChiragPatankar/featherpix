# Featherpix architecture

Featherpix is a static web app. All image processing happens in the user's
browser: a Rust engine compiled to WebAssembly runs inside Web Workers.
There is no backend.

```mermaid
flowchart TB
  subgraph Browser
    subgraph Main["Main thread"]
      UI["UI (plain TypeScript)<br/>dropzone · settings · file rows · compare dialog"]
      Pool["CompressorPool<br/>queue · cancellation · warm-up"]
      Zip["ZIP builder (fflate, lazy chunk)"]
    end
    subgraph W["Web Workers (1–4)"]
      Worker["compress.worker.ts"]
      Glue["wasm-bindgen JS glue"]
      Core["featherpix-core.wasm (Rust)"]
      Canvas["OffscreenCanvas<br/>(browser libwebp)"]
    end
    SW["Service worker (Workbox precache)"]
  end
  CDN["Cloudflare Workers static assets<br/>files + _headers (CSP)"]

  UI -->|File| Pool
  Pool -->|"postMessage(ArrayBuffer, transfer)"| Worker
  Worker --> Glue --> Core
  Worker -->|"WebP: RGBA pixels"| Canvas
  Worker -->|"result ArrayBuffer (transfer)"| Pool
  Pool --> UI
  UI --> Zip
  CDN -->|first visit| SW
  SW -->|offline / repeat visits| Main
  SW --> W
```

## Repository layout

```
core/                     Rust crate `featherpix-core` (compiled to WASM)
  src/lib.rs              public API re-exports
  src/compress.rs         pipeline: decode → resize → encode
  src/decode.rs           format sniffing, pixel limit, EXIF orientation
  src/metadata.rs         panic-free EXIF/XMP scan ("what did we remove?")
  src/resize.rs           fit-within resizing (fast_image_resize)
  src/encode/             jpeg.rs · png.rs · webp.rs
  src/options.rs          Options (builder), OutputFormat
  src/error.rs            Error enum with user-facing messages
  src/wasm.rs             the only #[wasm_bindgen] code
  examples/make_fixtures  deterministic test images
web/
  index.html              page template (SEO markers filled at build time)
  site.config.ts          site URL, repo URL, analytics: one place
  build/                  Vite plugins: SEO pages + sitemap, security headers
  src/main.ts             app state, events, rendering
  src/workers/            protocol.ts · compress.worker.ts · client.ts · pool.ts
  src/lib/                pure logic with unit tests (settings, zip, savings…)
  src/ui/                 DOM helpers (file rows, compare dialog)
  scripts/                benchmark, icon/social-image generation
  tests/unit · tests/e2e  Vitest · Playwright (+ axe-core)
docs/                     this file, decisions (ADRs), benchmarks, deployment
```

## 1. The Rust core

### Pipeline

```rust
pub fn compress(input: &[u8], options: &Options) -> Result<Output, Error> {
    let Decoded { image, format, metadata } = decode(input)?;      // borrow input
    let image = resize::resize_to_fit(image, max_w, max_h);         // move pixels
    let bytes = encode(image, options)?;                            // move pixels
    Ok(Output { bytes, /* sizes, formats, removed metadata */ })
}
```

- **Decode** (`decode.rs`): the format is detected from magic bytes, never from
  the file name. The decoder reads the header first, and images over
  50 megapixels are rejected **before** pixel memory is allocated (a
  decompression-bomb defense); `image::Limits` caps decoder allocations at
  512 MiB. EXIF orientation is applied to the pixels, because metadata is
  dropped on re-encode. Before decoding the pixels, `metadata.rs` scans the
  EXIF/XMP blocks for GPS coordinates, camera make/model and capture date.
- **Resize** (`resize.rs`): fit within optional max width/height, never
  upscale, Lanczos3 via `fast_image_resize` with premultiplied alpha (no dark
  fringes on transparent edges).
- **Encode** (`encode/`):
  - JPEG: `jpeg-encoder`, baseline, optimized Huffman, ImageMagick quantization
    tables (ADR 0004); alpha is composited onto white.
  - PNG: `oxipng` from raw pixels (`RawImage`), effort preset scaled by image
    size; lossless.
  - WebP: in the browser path the worker uses `OffscreenCanvas` (libwebp);
    `image-webp` is the Rust fallback (ADR 0001).

### Error design

`Error` is an enum whose `Display` text is the exact sentence the UI shows
("This PNG file couldn't be read. It may be corrupted or incomplete.").
Technical details stay in fields for `Debug`. The crate never panics on user
input: parsing uses `slice.get(..)?` and checked arithmetic, and `unsafe` is
forbidden crate-wide. One WASM-specific trap: `std::time::Instant::now()`
panics on `wasm32-unknown-unknown`, so oxipng's timeout option is never set.

### Ownership choices worth noticing

| Code | Why |
|---|---|
| `decode(input: &[u8])` | Only reads the file → borrows it. |
| `encode(image: DynamicImage, …)` | Takes ownership so `into_rgb8()` can reuse the buffer instead of copying ~48 MB for a 12 MP photo. |
| `Options::new(..).with_max_size(..)` | Builder taking `self` by value; private fields guarantee `quality ∈ 1..=100`. |
| `std::mem::take(&mut self.bytes)` | Moves the output out of the WASM-side struct without cloning. |
| `TiffReader<'a>` | Borrows the EXIF bytes; the lifetime stops it from outliving them. |

## 2. The JS ⇄ WASM bridge

`wasm-pack build --target web` compiles the crate and runs `wasm-bindgen`,
which generates `featherpix_core.js` (glue) and `.d.ts` types.

```mermaid
sequenceDiagram
  participant W as Worker (JS)
  participant G as wasm-bindgen glue
  participant M as WASM linear memory
  participant R as Rust
  W->>G: compress(Uint8Array, "jpeg", 75, null, null)
  G->>M: malloc(len) + copy bytes in
  G->>R: compress(ptr, len, …)
  R->>M: allocate output Vec, CompressResult struct
  R-->>G: pointer to CompressResult (or error)
  G-->>W: CompressResult wrapper (holds pointer)
  W->>G: result.takeBytes()
  G->>M: read (ptr, len), copy into a JS Uint8Array, free Vec
  W->>G: result.free()
  G->>M: free the struct
```

- WebAssembly functions only exchange numbers. Strings and byte arrays cross
  as **(pointer, length)** pairs into the module's linear memory; the glue does
  the copying.
- `&[u8]` parameters are copied in and freed after the call; returned
  `Vec<u8>` are copied out and freed. A parameter typed `Vec<u8>`
  (`encodeWebpRgba`) hands Rust *ownership* of the copy.
- `#[wasm_bindgen] struct`s (`CompressResult`, `DecodedImage`) live in WASM
  memory; JS holds a handle and must call `.free()`. The worker does this in
  `finally` blocks.
- Rust `Result::Err` becomes a thrown JS `Error`: `?` converts any
  `std::error::Error` into `JsError`.
- Metadata flags cross as a bit set (1 any, 2 GPS, 4 camera, 8 date).

## 3. Concurrency

- **Why workers:** the main thread also handles input and painting. A 3 MP PNG
  optimization takes ~2–3 s; in a worker the page stays responsive (measured:
  a 16 ms timer kept firing throughout).
- **Protocol** (`protocol.ts`): discriminated unions (`compress` / `warmup`
  requests; `result` / `error` responses) shared by both sides, so TypeScript
  checks every message.
- **Transfer, not copy:** `postMessage(msg, [buffer])` moves the
  `ArrayBuffer` to the other thread; the sender's copy becomes empty, much like
  a Rust move.
- **Pool** (`pool.ts`): `min(cores − 1, 4)` workers, FIFO queue, inputs read
  lazily (`file.arrayBuffer()` only when a worker is free), `AbortSignal`
  cancellation when settings change, `onStart` for honest per-file status.
  Each `Compressor` starts its worker lazily.
- **Crash recovery** (`client.ts`): a `WebAssembly.RuntimeError` (trap/OOM)
  is reported as fatal; the client terminates that worker, rejects its
  pending jobs and starts a fresh one on the next job.
- **Warm-up:** when the pointer enters the dropzone (or a drag enters the
  window), the first worker loads the engine. On a throttled 1.6 Mbps link,
  time-to-first-result fell from 3.9 s to 0.8 s.

## 4. Frontend

- **No framework.** One page, a few controls, a list. Plain TypeScript with a
  small `$()` helper that checks element types at runtime (`instanceof`).
- **State** lives in `main.ts` (`items[]`, `settings`); `renderItem` /
  `renderBatch` update the DOM from state. Rows are cloned from a `<template>`;
  file names are only ever set via `textContent` (no HTML injection).
- **Settings** persist in `localStorage` (versioned key, per-field
  validation, never throws). Landing pages preset the format via
  `<body data-preset-format>`.
- **Compare dialog:** two stacked `<img>`s, the top one clipped with
  `clip-path: inset(0 0 0 var(--split))`, driven by an invisible full-size
  `<input type="range">`, which gives mouse, touch, keyboard and screen readers
  in one element. Native `<dialog>` handles focus trapping and Escape.
- **ZIP:** `fflate` in store mode, loaded on first click (separate chunk);
  case-insensitive unique names; path separators stripped (zip-slip).
- **Theming:** CSS custom properties; dark palette under
  `prefers-color-scheme`. Accessibility is audited with axe-core in both themes.
- **Analytics:** `track()` is a no-op unless configured; it only sends coarse
  props (format, batch size).

## 5. Build and delivery

- **WASM build:** release profile `opt-level="s"`, LTO, `codegen-units=1`,
  `panic="abort"`, then `wasm-opt -O`: 894 KB raw / 280 KB brotli (ADR 0003).
- **Vite 8** bundles the page (16 KB JS), the worker and the WASM.
- **`build/seo.ts`** generates one HTML entry per landing page from
  `index.html` and fills titles, descriptions, canonical URLs, Open Graph
  tags, JSON-LD, page copy and the preset format; emits `sitemap.xml` and
  `robots.txt`.
- **`build/headers.ts`** defines a strict CSP (`'self'` +
  `'wasm-unsafe-eval'`) and caching rules, written to `_headers` and applied
  to `vite preview`, so e2e tests run under the production policy.
- **PWA:** `vite-plugin-pwa` precaches all assets including the WASM; workers
  inherit the page's service worker, so compression works offline.
- **CI/CD:** GitHub Actions runs Rust (fmt, clippy, tests, wasm32 build) and
  web (WASM build, Prettier, ESLint, tsc, Vitest, build, Playwright) jobs,
  then deploys the tested artifact to Cloudflare (`wrangler deploy`) on `main`.

## 6. Testing strategy

| Layer | Tool | Examples |
|---|---|---|
| Rust unit tests | `cargo test` | every input×output, transparency, 1×1, 12 MP, corrupt/truncated files, pixel limits, EXIF orientation, metadata parser fuzz-style truncation, resize halo test |
| Real WASM | Vitest in Node | the actual `.wasm`: errors, clamping, metadata removal round-trip |
| TS units | Vitest | pool (fake compressors), client (fake worker), settings, ZIP, filenames |
| End-to-end | Playwright | batch, ZIP contents, compare via keyboard, settings persistence, offline PWA, SEO pages, CSP |
| Accessibility | axe-core | WCAG 2.2 AA, light + dark, dialog open, landing page |
| Benchmark | `npm run bench` | 24 Kodak photos vs canvas encoders |

Several tests were verified to fail when the protected behavior is removed
(premultiplied alpha, CSP `wasm-unsafe-eval`).

## 7. Decision records and limitations

- [ADR 0001](decisions/0001-webp-encoder.md): WebP via browser libwebp, Rust fallback
- [ADR 0002](decisions/0002-resize-library.md): fast_image_resize (~20× faster)
- [ADR 0003](decisions/0003-wasm-size.md): WASM size tuning
- [ADR 0004](decisions/0004-jpeg-tuning.md): JPEG baseline + ImageMagick tables
- [Known limitations](KNOWN_LIMITATIONS.md): ICC profiles dropped, Safari WebP, …
