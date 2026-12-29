# ADR 0001 — Encode WebP with the browser's libwebp, fall back to Rust

- **Status:** Accepted (Phase 1)
- **Date:** 2026-12-28

## Context

Featherpix wants to do all processing on the user's device. For WebP output we
had two options that work in the browser:

1. **`image-webp` 0.2.5** — pure Rust, compiles to WASM, added lossy (VP8)
   encoding in late 2026. Its README warns the encoder is "relatively basic"
   and compresses less well than libwebp.
2. **The browser's native encoder** — `OffscreenCanvas.convertToBlob({ type:
   "image/webp" })`, which uses Google's **libwebp** in Chromium and Firefox.
   Safari has historically returned PNG instead of WebP from canvas encoding.

## Measurement

Four real photos (OpenCV sample images), encoded at the same quality setting.
PSNR is measured against the decoded source (higher is better; +3 dB is
roughly "half the error").

| Photo (q75) | image-webp (Rust) | libwebp (browser) |
|---|---|---|
| fruits 512×480 | 17.5 KB · 29.9 dB | 23.3 KB · 33.7 dB |
| baboon 512×512 | 61.6 KB · 26.2 dB | 77.1 KB · 29.2 dB |
| building 868×600 | 59.1 KB · 32.1 dB | **49.1 KB · 36.9 dB** |
| board 640×480 | 103.7 KB · 27.5 dB | **92.5 KB · 33.0 dB** |

At q50 and q90 the gap was similar (4–7 dB). Even where `image-webp` produced a
smaller file, it was because it threw away much more detail: zoomed crops show
visible blurring, lost texture and a color shift. On two photos libwebp was
**both smaller and better**.

## Decision

- Rust still **decodes** (magic-byte detection, decompression-bomb limit, EXIF
  orientation) and returns RGBA pixels (`decodeToRgba`).
- The worker **encodes WebP with `OffscreenCanvas`** (libwebp).
- If the canvas can't encode WebP (it returns a different MIME type, throws,
  or `OffscreenCanvas` is missing), the worker falls back to the Rust encoder
  on the same pixels (`encodeWebpRgba`). Support is **feature-detected** from
  the result, never guessed from the user agent.
- **JPEG and PNG stay fully in Rust** (`jpeg-encoder`, `oxipng`).
- The UI states which encoder produced each file.

## Consequences

- ✅ Much better WebP quality per byte in Chromium and Firefox.
- ✅ Still private: the browser's encoder runs locally too; nothing is uploaded.
- ⚠️ WebP output can differ slightly between browsers.
- ⚠️ Canvas uses premultiplied alpha, so colors of nearly transparent pixels
  lose a little precision. Opaque pixels are unaffected.
- ⚠️ Safari users get the weaker Rust encoder until Safari supports canvas WebP
  encoding, or until we compile libwebp itself to WASM (possible future work:
  it needs a libc for `wasm32`, e.g. via Emscripten or wasi-libc).
