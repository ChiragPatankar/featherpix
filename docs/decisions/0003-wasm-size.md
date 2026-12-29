# ADR 0003 — WASM size: tune the release profile, keep opt-level "s"

- **Status:** Accepted (Phase 3)
- **Date:** 2026-12-28

## Measurements

All builds of the same code (Rust 1.100.1, wasm-bindgen 0.2.131, Binaryen 130).
Sizes in KiB; brotli at quality 11 is what a CDN typically serves. Timings are
the best of 3 runs in Node 22 (V8) on a 2048×1536 PNG.

| Variant | raw | gzip | brotli | JPEG q75 | decode | decode + resize | PNG (oxipng) |
|---|---|---|---|---|---|---|---|
| **A. Default release** (opt-level 3, no LTO, 16 codegen units, no wasm-opt) | 1,440 | 446 | 329 | 83 ms | 36 ms | 58 ms | 2,166 ms |
| B. Our profile, no wasm-opt | 1,338 | 401 | 304 | 94 ms | 37 ms | 57 ms | 2,343 ms |
| **C. Our profile + wasm-opt -O (chosen)** | **894** | **364** | **280** | 91 ms | 37 ms | 59 ms | 2,360 ms |
| D. Our profile + wasm-opt -Oz | 888 | 365 | 280 | 91 ms | 37 ms | 58 ms | 2,376 ms |
| E. opt-level "z" + wasm-opt -Oz | 867 | 360 | 279 | 129 ms | 59 ms | 124 ms | 2,397 ms |
| F. opt-level 3 + LTO + wasm-opt -O3 | 1,053 | 413 | 311 | 81 ms | 35 ms | 54 ms | 2,001 ms |

"Our profile" = `opt-level = "s"`, `lto = true`, `codegen-units = 1`,
`panic = "abort"`, `strip = "debuginfo"`.

**Result: A → C is −38 % raw, −18 % gzip, −15 % brotli**, at a ~10 % cost on
JPEG encoding and essentially no cost elsewhere. `opt-level = "z"` saves only
1 KiB more after compression but makes decoding and resizing ~2× slower, so we
rejected it. (For reference, the Phase 0 spike was 1.40 MB raw / 425 KB gzip.)

## Where the bytes are (twiggy, before wasm-opt)

| Crate | Share |
|---|---|
| zune-jpeg (JPEG decoder) | 23 % |
| data segments (lookup tables) | 13 % |
| image-webp (WebP decoder + both encoders) | 12 % |
| core + alloc (Rust standard library) | 13 % |
| jpeg-encoder | 7 % |
| oxipng + libdeflate (C) | 9 % |
| image, png, fdeflate | 12 % |
| fast_image_resize | 3 % |

## Options considered for later

- **Decode JPEG with the browser** (`createImageBitmap` in the worker) instead
  of zune-jpeg: would drop ~23 % of the code, but loses the "Rust decodes
  everything" design and needs our own header parsing for the size limit.
- **Split PNG optimization into a second, lazily loaded module**: oxipng +
  libdeflate are only needed when PNG output is chosen (~9 %).
- image-webp links its lossless encoder because lossy/lossless is chosen at
  runtime; it can't be dropped without changing that crate.

The engine is already loaded only when the first image is added, and the PWA
service worker caches it, so first-visit page load doesn't include it at all.
