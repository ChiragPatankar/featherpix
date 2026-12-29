# ADR 0002 — Resize with fast_image_resize

- **Status:** Accepted (Phase 2)
- **Date:** 2026-12-28

## Context

Phase 2 adds "resize to fit within W×H". The `image` crate we already depend
on can resize (`imageops::resize`, Lanczos3), so the first implementation used
it, with a hand-written 16-bit premultiplied-alpha path to avoid dark fringes
around transparent edges.

## Measurement (WASM in Node, 2048×1536 → 1024×768, Lanczos3)

| Implementation | decode + resize | resize alone (approx.) |
|---|---|---|
| `image::imageops` | ~605 ms | ~540 ms |
| `fast_image_resize` 6.2.0 (`only_u8x4`) | ~85 ms | ~25 ms |

WASM SIMD (`+simd128`) made no measurable difference, so it stays off (avoids a
browser-compatibility question). The `.wasm` file got slightly *smaller*
(917 KB → 913 KB), because fast_image_resize with `only_u8x4` compiles less
code than image's generic resizer.

## Decision

Use `fast_image_resize` with `default-features = false, features = ["std",
"only_u8x4"]`. All images are resized as RGBA8; images without alpha are
converted back to RGB afterwards so encoders don't write an alpha channel. Its
default `ResizeOptions` premultiply alpha, which replaced our manual code. The
"no dark fringe" unit test was kept and still passes (with straight alpha the
edge pixel measured `[238, 0, 0]` instead of red).

## Consequences

- ✅ ~20× faster resizing; a 12 MP photo resizes in ~100 ms instead of ~2 s.
- ✅ Less of our own code to maintain.
- ⚠️ One more dependency (pure Rust, actively maintained, ~9.5 M downloads / 90 days).
- ⚠️ Resizing happens in gamma-encoded sRGB, not linear light (the common
  default in image tools); very fine high-contrast detail can darken slightly.
