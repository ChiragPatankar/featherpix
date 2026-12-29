# Featherpix — Phase 0 Plan

> Featherpix — private image compression powered by Rust.

Status: approved and implemented. This is the original Phase 0 plan, kept as a
historical record; later measurements changed some choices (see `docs/decisions/`).

---

## 1. What I verified (and how)

I didn't rely on memory for the crate choices. I queried crates.io and npm for current
versions, downloaded the crate sources to read the real public APIs, and ran a throwaway
**feasibility spike** (in a scratch folder, not in this repo) that compiled the proposed
Rust dependency set to `wasm32-unknown-unknown` and benchmarked the encoders.

### Rust crates

| Crate | Pinned version | Last release | Purpose | WASM? | Findings |
|---|---|---|---|---|---|
| `image` | `=0.25.10` | Mar 2026 | Decode PNG/JPEG/WebP, pixel buffers, resize, EXIF orientation | ✅ pure Rust | We use `default-features = false` + `jpeg,png,webp` only, which drops rayon, AVIF, TIFF and other unused codecs. Its built-in WebP encoder is **lossless only** (its docs still say so). It has `apply_orientation()` and `Limits` (to protect against decompression bombs). |
| `image-webp` | `=0.2.5` | **Dec 2026** | WebP encoding | ✅ pure Rust, no `unsafe` | **Now supports LOSSY (VP8) encoding** via `EncoderParams { use_lossy, lossy_quality }`. The `image` crate doesn't expose this yet, so we call `image-webp` directly. Caveat from its README: the encoder is "relatively basic… doesn't get as good compression ratios as libwebp". |
| `jpeg-encoder` | `=0.7.1` | Jul 2026 | JPEG encoding with quality control | ✅ pure Rust | Supports quality 1–100, **progressive** mode, **optimized Huffman tables** and chroma subsampling. These give smaller files than `image`'s built-in baseline JPEG encoder. |
| `oxipng` | `=10.2.1` | Sep 2026 | Lossless PNG optimization | ✅ **verified** | Depends on `libdeflater` (C code). With `default-features = false, features = ["freestanding"]` it **compiled to wasm32 in the spike**, and the `.wasm` file imports nothing except wasm-bindgen glue (no leftover C/`env` symbols). The Ubuntu image's clang 18 has the wasm32 target, and CI will need clang too. We disable `parallel` (rayon) and `zopfli` (too slow). |
| `wasm-bindgen` | `=0.2.131` | Dec 2026 | JS ⇄ Rust bridge | ✅ | Now maintained by the new `wasm-bindgen` GitHub org (the old `rustwasm` org was sunset in 2025). |
| `wasm-pack` (CLI) | `0.15.2` | Dec 2026 | Build tool: cargo build → wasm-bindgen → wasm-opt | ✅ | Also moved to the `wasm-bindgen` org and actively maintained. |

**Considered and rejected for now:**

| Option | Why not (yet) |
|---|---|
| `webp` / `libwebp-sys` (C libwebp) | Better compression than `image-webp`, but cross-compiling libwebp to `wasm32-unknown-unknown` needs libc headers and a fragile build. We can revisit it if `image-webp` quality turns out to be poor. |
| `mozjpeg` (C) | Best JPEG ratios, but it's C with a hard WASM build. `jpeg-encoder` gets most of the benefit (progressive + optimized Huffman) in pure Rust. |
| `ravif` / `rav1e` (AVIF) | Pure Rust, but AV1 encoding in single-threaded WASM takes seconds to minutes per photo and adds 1 MB+ to the bundle. Browsers can't encode AVIF through `<canvas>` either. **Deferred.** It could come later as an optional, lazy-loaded "experimental" module. |
| `imagequant` (lossy PNG) | **GPL-3.0**, which conflicts with the planned MIT license. If we add lossy PNG later, we'd use `color_quant` (MIT, already an optional `image` feature). |
| `fast_image_resize` 6.2.0 | Faster SIMD resizing, but one more dependency. We start with `image::imageops` (Lanczos3) and only switch if benchmarks say we should. |
| `zip` crate in Rust | It would grow the WASM. Zipping happens on the JS side (see below). |

### Spike results (native build, 2048×1536 synthetic "photo", 6.4 MB PNG input)

| Encoder | Output | Time (native) |
|---|---|---|
| JPEG q75 (`jpeg-encoder`) | 321 KB | 97 ms |
| WebP lossy q75 (`image-webp`) | 35 KB | 174 ms |
| PNG + `oxipng` preset 2 | 3.5 MB | 2,284 ms |

- **WASM size, unoptimized** (`opt-level="s"`, LTO, before `wasm-opt`): **1.40 MB raw / 425 KB gzip**. That's our "before" number for Phase 3.
- ⚠️ The WebP result is *suspiciously* small next to JPEG. That suggests heavy smoothing of the synthetic noise. Phase 1 includes a visual-quality check on real photos. If it looks bad, the **fallback** is the browser's native `OffscreenCanvas.convertToBlob({type: "image/webp", quality})` inside the worker (works in Chromium/Firefox; Safari's WebP canvas encoding is unreliable, which is one reason a Rust encoder is valuable).
- ⚠️ oxipng takes ~2.3 s natively on a 3 MP image, so 2–4× that in WASM. That's exactly why it runs in a Web Worker. We'll also pick a lighter preset for big images.

### Frontend packages (npm)

| Package | Version | Why |
|---|---|---|
| `vite` | 8.4.6 | Dev server + bundler. Handles workers and `.wasm` URLs natively, so **no** `vite-plugin-wasm` is needed. |
| `typescript` | **6.0.3** (not 7.x) | `typescript-eslint` 8.77 requires `typescript < 6.1`. TS 7 (the new Go-based compiler) isn't supported by the linter yet. |
| `vitest` | 5.1.2 | Unit tests. Supports Vite 8. |
| `@playwright/test` | 1.66.1 | One end-to-end smoke test. |
| `eslint` + `typescript-eslint` | 10.17.0 + 8.77.0 | Linting (flat config). |
| `prettier` | 3.10.3 | Formatting. |
| `fflate` | 0.8.4 | Client-side ZIP in Phase 2. Zero dependencies, tiny. We use STORE mode (no re-compression), because images are already compressed. |
| `vite-plugin-pwa` | 2.0.0 | Phase 3 offline support. It generates the precache list of hashed assets. Hand-writing that is error-prone. |

**No frontend framework.** The UI is one page with a dropzone, a few controls and a file list.
Plain TypeScript + DOM APIs is enough, keeps the bundle small, and leaves nothing "magic"
to explain in interviews.

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Main["Main thread (UI)"]
    UI[Dropzone + controls] --> Pool[Worker pool]
    Pool --> Results[Result list, compare slider, download / ZIP]
  end
  subgraph W["Web Worker(s)"]
    Glue[wasm-bindgen JS glue] --> Core
    subgraph Core["featherpix-core (Rust → WASM)"]
      D[decode + EXIF orientation] --> T[resize] --> E[encode: JPEG / WebP / PNG+oxipng]
    end
  end
  Pool -- "postMessage(ArrayBuffer, options)<br/>buffer is transferred, not copied" --> Glue
  Glue -- "Uint8Array result (transferred)" --> Pool
```

**How one image flows through:**

1. The user drops a file. The main thread reads it with `file.arrayBuffer()`.
2. The main thread sends the bytes to a worker with `postMessage`, **transferring** the
   `ArrayBuffer` (zero-copy: ownership moves to the worker).
3. The worker lazily initializes the WASM module the first time it's needed, then calls
   `compress(bytes, options)`. wasm-bindgen copies the bytes into WASM linear memory.
4. Rust decodes → applies EXIF orientation → optionally resizes → encodes. Decoding to
   pixels and re-encoding naturally **drops all metadata (EXIF/GPS)**.
5. The result `Vec<u8>` is copied out as a `Uint8Array` and transferred back to the main thread.
6. The main thread wraps it in a `Blob`, creates an object URL, and shows the sizes and a download link.

**Key design choices:**

- **Pure core, thin binding layer.** The Rust logic (`decode`, `resize`, `encode`) has no
  wasm types in it, so `cargo test` runs natively and fast. A small `wasm.rs` module is the
  only place `#[wasm_bindgen]` appears.
- **Worker pool:** `min(navigator.hardwareConcurrency - 1, 4)` workers, which makes batch
  mode parallel. If a worker crashes on a giant image, the tab survives.
- **Typed message protocol:** a discriminated union in TS (`{type: "compress"...} |
  {type: "result"...} | {type: "error"...}`) gives exhaustive type checking on both sides.
- **Safety limits:** warn above ~25 MB per file or ~50 megapixels, and set `image::Limits`
  so a malicious file can't allocate unbounded memory.
- **Errors:** Rust returns `Result<_, JsError>` with human-readable messages ("This file
  isn't a valid PNG — it may be corrupted"), never panics, and the UI shows them inline.

---

## 3. Folder structure

```
featherpix/
├── Cargo.toml                # Cargo workspace (members: core)
├── rust-toolchain.toml       # pins Rust 1.100.1 + wasm32 target + clippy/rustfmt
├── core/                     # crate `featherpix-core`
│   ├── Cargo.toml
│   ├── src/
│   │   ├── lib.rs            # public API: compress(input, &Options) -> Result<Output, Error>
│   │   ├── options.rs        # Options, OutputFormat, ResizeOptions
│   │   ├── error.rs          # Error enum with user-friendly messages
│   │   ├── decode.rs         # format sniffing, decode, orientation, limits
│   │   ├── resize.rs
│   │   ├── encode/{mod,jpeg,webp,png}.rs
│   │   └── wasm.rs           # #[wasm_bindgen] bindings only
│   └── tests/                # integration tests (all conversion paths, edge cases)
├── web/
│   ├── package.json, vite.config.ts, tsconfig.json, eslint.config.js
│   ├── index.html            # + SEO landing pages in Phase 4
│   ├── public/               # icons, manifest assets, robots.txt
│   ├── src/
│   │   ├── main.ts
│   │   ├── ui/               # dropzone, controls, file list, compare slider
│   │   ├── lib/              # pure logic: formatBytes, filename, settings, zip
│   │   ├── workers/
│   │   │   ├── compress.worker.ts   # loads + calls WASM
│   │   │   ├── pool.ts              # job queue across workers
│   │   │   └── protocol.ts          # message types
│   │   └── styles/
│   └── tests/{unit,e2e}/
├── scripts/                  # build-wasm.sh, bench
├── docs/                     # PLAN.md, ARCHITECTURE.md, INTERVIEW_NOTES.md, screenshots/
├── .github/workflows/        # ci.yml, deploy.yml
├── README.md, CONTRIBUTING.md, LICENSE (MIT)
```

wasm-pack writes its output to `web/src/wasm/`. That folder is git-ignored and rebuilt by
`npm run build:wasm`.

---

## 4. Phase breakdown

Each step ends with build → run → test → commit (conventional commits), and every phase
ends with a summary, a "Learning Mode" explanation, and a stop for your go-ahead.

**Phase 0.5 — Scaffolding** (right after approval)
1. `chore:` Cargo workspace, `rust-toolchain.toml`, `.gitignore`, MIT license
2. `chore:` empty `featherpix-core` with one passing test; fmt + clippy clean
3. `chore:` Vite + TS app (hello page), ESLint/Prettier/Vitest wired up
4. `ci:` GitHub Actions: Rust fmt/clippy/test + wasm build + web lint/test/build

**Phase 1 — MVP**
1. `feat(core):` decode (PNG/JPEG/WebP) + EXIF orientation + error types, with tests
2. `feat(core):` encoders (JPEG / WebP lossy / PNG+oxipng), with tests for each path plus
   tiny (1×1), transparency, corrupted, truncated and oversized inputs
3. `feat(core):` wasm-bindgen API + wasm-pack build script
4. `feat(web):` worker + typed protocol + lazy WASM init
5. `feat(web):` single-file UI: dropzone, format picker, quality slider, sizes / % saved,
   download as `photo.featherpix.webp` (suffix toggle)
6. `test:` Playwright smoke test (drop file → download has the right type and is smaller)
7. Visual-quality check of WebP → keep Rust encoder or switch to the canvas fallback

**Phase 2 — Better than competitors:** batch + per-file progress, worker pool, ZIP
download, before/after slider, resize, metadata-stripping explanation, localStorage settings.

**Phase 3 — Polish & performance:** responsive, dark mode, accessibility pass, WASM size
optimization (report before/after), lazy loading, PWA, benchmarks in README.

**Phase 4 — Growth:** SEO landing pages (Vite multi-page build from one template), OG/Twitter
cards + social image, sitemap/robots, Plausible/Umami behind one config value (off by
default, no cookies), privacy badge, "How Featherpix works", GitHub star link.

**Finally:** `ARCHITECTURE.md`, `INTERVIEW_NOTES.md`, README, deploy walkthrough, launch
posts, resume bullets.

### "TODO for me" candidates (you implement them, I give hints)
1. **Paste from clipboard** (Ctrl/Cmd+V adds an image). Frontend only, small. Hints:
   the `paste` event and `clipboardData.files`.
2. **"Keep metadata" toggle.** Copy EXIF into the output. Rust side. Hints: the
   `ImageDecoder::exif_metadata()`, `image_webp::WebPEncoder::set_exif_metadata()` and
   `jpeg_encoder::Encoder::add_app_segment()` APIs. Interview-worthy because of the privacy trade-off.

---

## 5. Hosting & CI

- **Recommended: Cloudflare Pages.** It supports a `_headers` file (long-term caching for
  hashed assets and the correct `application/wasm` MIME type), clean URLs for
  `/png-to-webp` and friends, and generous free bandwidth. Deployed from GitHub Actions
  with `cloudflare/wrangler-action`. Needs a Cloudflare account + API token (I'll walk you
  through it).
- **Alternative: GitHub Pages.** No extra account, but less control over headers and caching.
- CI runs on every push/PR: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`,
  `wasm-pack build`, `eslint`, `prettier --check`, `vitest`, `vite build`, Playwright.
  Deploy runs only on `main`.

---

## 6. Open decisions for you

1. **Where the code lives.** This session runs in a cloud container, so this "Desktop"
   folder is temporary and will be deleted when the session ends. We need a GitHub repo to
   push to. Please create an **empty** repo named `featherpix` on your GitHub account and
   tell me `your-username/featherpix`.
2. **Commit author.** Commits currently show as "Claude". For a resume project you
   probably want your own name and email on them. Tell me what to use.
3. **Hosting:** Cloudflare Pages (recommended) or GitHub Pages?
4. **ZIP:** `fflate` (recommended) or a hand-written ~80-line store-only ZIP writer
   (a nice learning exercise, zero dependencies)?
