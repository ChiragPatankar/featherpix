# Exercises: features left for you to build

Two small features are intentionally unimplemented so you can build them
yourself and explain them confidently. Search the code for `TODO(you)` to find
the starting points. Hints only, no solutions. 🙂

---

## 1. Paste from clipboard (TypeScript, ~20 lines)

**Goal:** pressing Ctrl/Cmd+V anywhere on the page adds the copied image(s) to
the batch, e.g. a screenshot.

**Where:** `web/src/main.ts`, in the events section (look for `TODO(you)`).

**Hints**
- Listen for the `paste` event on `window`. The event is a `ClipboardEvent`;
  look at `event.clipboardData?.files`.
- You already have the function that does the rest: `addFiles(files)`.
- Don't break normal pasting: if the user is typing in the width/height number
  inputs, let the paste through (check `event.target`).
- Screenshots usually arrive named `image.png`. What does `outputFilename()`
  produce for several of them in one ZIP? (Look at `uniqueNames()` in
  `web/src/lib/zip.ts`.)
- Tell users it exists: a short hint in the dropzone text, e.g. "…or paste".

**Test it:** add a Playwright test that dispatches a paste event. In
`page.evaluate`, build a `DataTransfer`, add a `File`, and dispatch
`new ClipboardEvent("paste", { clipboardData: dt })` on `window`.

**Interview angle:** event delegation, the Clipboard API, and why the app
doesn't need clipboard *permissions* for paste events.

---

## 2. "Keep metadata" option (Rust + TypeScript, ~60 lines)

**Goal:** an opt-in setting that copies the original EXIF block into JPEG and
WebP output (useful for photographers' copyright info), with a clear warning
that location data will be kept.

**Where:** `core/src/decode.rs` (look for `TODO(you)`), `core/src/encode/`,
`core/src/options.rs`, `core/src/wasm.rs`, and the settings UI.

**Hints**
- Reading: `decode_with_limit` already calls `decoder.exif_metadata()`. Keep
  the bytes in `Decoded` instead of only scanning them.
- Options: add a `keep_metadata: bool` to `Options` with a builder method,
  mirroring `with_max_size`.
- JPEG: `jpeg_encoder::Encoder::add_app_segment(1, data)` writes an APP1
  segment; EXIF in JPEG must start with `b"Exif\0\0"`.
- WebP (Rust fallback): `image_webp::WebPEncoder::set_exif_metadata(data)`.
  The **browser** (canvas) WebP path can't embed EXIF, so decide: fall back to
  the Rust encoder when keeping metadata, or document the limitation.
- ⚠️ The pixels are already rotated (`apply_orientation`). If you copy EXIF as
  is, viewers will rotate the image *again*. Find the Orientation tag (0x0112)
  in IFD0 and set it to 1. `metadata.rs` shows how to walk the TIFF structure
  safely.
- UI: add a checkbox under "Hidden metadata is always removed", change that
  text when the option is on, and persist it via `web/src/lib/settings.ts`
  (add a validated field).

**Test it:** a Rust test that compresses `gps-photo`-style input with the
option on and asserts `MetadataReport::from_blocks` finds GPS in the output,
and that orientation is 1 for an input tagged with orientation 6.

**Interview angle:** privacy-by-default with an informed opt-out, EXIF/TIFF
structure, and why double rotation happens.
