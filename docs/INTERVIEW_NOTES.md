# Featherpix: interview notes

Likely questions about Featherpix, with answers grounded in what was actually
built and measured. Numbers come from `docs/BENCHMARKS.md` and the ADRs; keep
them up to date if you re-run the benchmarks.

---

## The pitch

**30 seconds:** "Featherpix is an image compressor that runs entirely in the
browser. The engine is Rust compiled to WebAssembly, running in a pool of Web
Workers, so files never leave the user's device and it works offline. On a
standard 24-photo benchmark its WebP output is 26% smaller than the browser's
own JPEG encoder at higher quality, and I tuned the Rust JPEG encoder until it
beat the browser's at equal file size."

**Two minutes:** add the architecture (decode → resize → encode pipeline in
Rust; wasm-bindgen bridge; worker pool with transferable buffers and
cancellation; hybrid WebP path), the privacy angle (metadata stripping with a
per-file report, strict CSP), and one debugging story (pick from below).

---

## Rust

**Q: Why Rust for this instead of JavaScript?**
Predictable performance for tight pixel loops, mature codec crates (`image`,
`oxipng`, `jpeg-encoder`), and memory safety without a garbage collector,
which matters when you're handling untrusted files. Rust also compiles cleanly
to WebAssembly with good tooling (`wasm-bindgen`, `wasm-pack`). And I could keep
the logic platform-independent: the core is tested natively with `cargo test`,
and only `wasm.rs` knows about JavaScript.

**Q: Show me ownership in your code.**
- `decode(input: &[u8])` borrows the file bytes; it only reads them.
- `encode(image: DynamicImage, ...)` takes ownership. That lets
  `image.into_rgb8()` reuse the existing buffer when it's already RGB instead
  of copying, which is ~48 MB for a 12 MP photo. After the call the compiler
  prevents the caller from using `image`.
- `std::mem::take(&mut self.bytes)` moves the output out of a struct by
  swapping in an empty `Vec`, with no clone.
- `TiffReader<'a>` holds a borrowed slice; the lifetime guarantees it can't
  outlive the EXIF bytes it reads.

**Q: How do you handle errors?**
One `Error` enum. Each variant carries data (dimensions, format, detail), and
`Display` produces the exact sentence the UI shows. `?` propagates errors;
at the WASM boundary, `?` converts them to JS exceptions through
`From<E: std::error::Error> for JsError`. The crate never panics on user input:
in WASM a panic aborts the instance, and the worker would have to be replaced.

**Q: How do you make parsing untrusted files safe?**
- `#![forbid(unsafe_code)]` via workspace lints.
- Format detection from magic bytes, not names.
- Image dimensions checked from the header **before** allocating pixels
  (decompression bombs), plus `image::Limits` on decoder allocations.
- My own EXIF scanner uses `slice.get(range)?` and `checked_add` everywhere;
  a test feeds every truncation of a valid block plus wrapping offsets.

**Q: Anything surprising about Rust on WebAssembly?**
`std::time::Instant::now()` panics on `wasm32-unknown-unknown` because there's
no OS clock. `oxipng` only calls it if you set a timeout, so the code
explicitly never does, with a comment explaining why. Also `strip = true` in the
release profile removed the `target_features` section that wasm-bindgen reads;
I switched to `strip = "debuginfo"` and let `wasm-opt` strip the rest.

---

## WebAssembly and wasm-bindgen

**Q: How does data move between JS and WASM?**
WASM functions only exchange numbers. A WASM module has one linear memory (an
`ArrayBuffer`). To pass a `Uint8Array`, the generated glue allocates space in
that memory, copies the bytes in, and passes `(pointer, length)`. Rust sees a
`&[u8]`. Returning a `Vec<u8>` is the reverse: the glue copies the bytes into a
new JS array and frees the Rust allocation. You can see this in the generated
types: `compress: (a, b, c, d, e) => [number, number, number]`.

**Q: What's the catch with returning a Rust struct to JS?**
A `#[wasm_bindgen] struct` stays in WASM memory; JS only holds a handle.
JS must call `.free()` (or rely on `FinalizationRegistry`, which is not
guaranteed to run promptly). The worker frees results in `finally` blocks.

**Q: How big is the WASM and how did you optimize it?**
Default release build: 1,440 KB raw / 329 KB brotli. With `opt-level="s"`, LTO,
one codegen unit, `panic="abort"` and `wasm-opt -O`: 894 KB / 280 KB
(−38% raw, −15% brotli). I measured `opt-level="z"` too: only 1 KB smaller
compressed but decoding and resizing got ~2× slower, so I rejected it. twiggy
showed the JPEG decoder is the largest chunk (23%). More importantly, the WASM
isn't on the critical path: the page loads 11 KB, and the engine is fetched on
first use (warmed up on hover) and cached by the service worker.

**Q: Why not use WASM threads?**
Threads need `SharedArrayBuffer`, which requires cross-origin isolation headers
(COOP/COEP) and complicates hosting and third-party embeds. Parallelism across
*files* with a worker pool gives most of the benefit for batch use with none of
that complexity. Per-image parallelism would be the next step for very large images.

---

## Web Workers and concurrency

**Q: Why Web Workers?**
The main thread also runs input handling and painting. Optimizing a 3 MP PNG
takes ~2–3 s; on the main thread the page would freeze. In a worker it stayed
responsive: I measured a 16 ms timer on the main thread firing normally during
the job. Workers also isolate crashes: if WASM traps, only that worker dies.

**Q: Walk me through the worker pool.**
`min(cores − 1, 4)` workers (one core for the UI; capped because each worker
has its own WASM memory that never shrinks). Jobs queue FIFO. Each job provides
a `load()` function, so files are read only when a worker is free (dropping 200
photos doesn't read 200 files at once). The input `ArrayBuffer` is
*transferred*, not copied. Cancellation uses `AbortSignal`: changing settings
aborts queued jobs without reading them; a running job can't be interrupted
mid-WASM-call, so its result is discarded. 20 photos compress in ~0.5 s.

**Q: How do the two sides agree on messages?**
A shared `protocol.ts` with discriminated unions
(`{type: "compress"} | {type: "warmup"}` and `{type: "result"} | {type: "error"}`).
TypeScript narrows on `type` in a `switch`, so a new message kind can't be
forgotten. A request `id` maps responses back to promises.

**Q: What happens if the WASM crashes?**
A `WebAssembly.RuntimeError` is reported as `fatal`. The client terminates that
worker, rejects its pending jobs with a clear message, and the next job starts
a fresh worker. Unit tests cover this with a fake worker.

---

## Performance and measurement

**Q: How do you know Featherpix is actually good?**
A reproducible benchmark (`npm run bench`): the 24 Kodak photos in headless
Chromium, compared with the browser's built-in canvas encoders, which is what
most in-browser tools use. I report size and PSNR, and compare JPEG
encoders at *equal file size*, because "quality 75" means different things in
different encoders.

| | Size | PSNR |
|---|---|---|
| Featherpix WebP | 1.13 MB | 35.12 dB |
| Canvas JPEG | 1.52 MB | 34.74 dB |
| Featherpix JPEG at equal size | 1.52 MB | 35.08 dB |
| Featherpix PNG vs canvas PNG | 31% smaller (lossless) | |

**Q: Tell me about a time data changed your mind.** *(strong story)*
Twice:
1. **WebP:** I planned to use the pure-Rust `image-webp` encoder. Before
   shipping I compared it with libwebp on real photos: 4–7 dB lower PSNR, and
   visible blur and color shift in zoomed crops. I switched to a hybrid: Rust
   still decodes (validation, size limits, rotation), and the browser's libwebp
   encodes via `OffscreenCanvas`, with feature detection and a Rust fallback
   for Safari. Documented in ADR 0001.
2. **JPEG:** my first benchmark showed my Rust JPEGs were 6% *larger* than the
   browser's. I had enabled progressive mode assuming it saves space. A sweep
   showed that with this encoder progressive costs 6–7%, and switching the
   quantization tables to ImageMagick's saves ~9%. Result: 14% smaller at q75
   and better than the browser at equal size. Lesson: measure on real data;
   don't carry assumptions across encoders.

**Q: Another performance win?**
Resizing with the `image` crate took ~540 ms for a 3 MP image in WASM. I
benchmarked `fast_image_resize`: ~25 ms (~20×), and the WASM even got 4 KB
smaller. And engine warm-up on hover cut time-to-first-result from 3.9 s to
0.8 s on a throttled connection.

---

## Privacy and security

**Q: How do you strip metadata, and why does it matter?**
Decoding to pixels and re-encoding keeps only pixels, so EXIF/XMP (GPS
location, camera serials, capture time) can't survive. Before discarding it,
I scan it and tell the user ("Removed GPS location and camera details"). A
test re-compresses the output and confirms no metadata remains. EXIF rotation is
applied to the pixels first, or portrait phone photos would turn sideways.

**Q: How can users trust "files never leave your device"?**
There's no backend, and a strict Content Security Policy enforces it:
`default-src 'self'`, `connect-src 'self'`, no inline scripts, and
`'wasm-unsafe-eval'` (which allows compiling WASM but not `eval`). Even injected
script couldn't send data elsewhere. The e2e suite runs under the same CSP
headers as production, and I verified the test fails if the policy breaks WASM.

**Q: Analytics without compromising privacy?**
Off by default; one config value enables Plausible or Umami (cookieless, no
personal data). Events carry only format and batch size, never file names or
sizes. The CSP adds the analytics origin only when it's configured.

---

## Frontend

**Q: Why no React/Vue/Svelte?**
One page, a handful of controls and a list. A framework would add bundle size
and abstraction without solving a real problem here. Plain TypeScript keeps
the page at 16 KB of JS and makes the code easy to explain. I'd reach for a
framework if the UI grew multiple views or complex shared state.

**Q: How did you approach accessibility?**
Native elements first (`<label>` for the file input, radio group for formats,
`<dialog>`, `<details>`), visible focus styles, 44 px touch targets on touch
devices, live regions for progress and errors, and a keyboard-operable compare
slider (a real range input). axe-core runs WCAG 2.2 AA audits in light and dark
mode in CI. It caught one real bug: an `<a>` without `href` has no role, so its
`aria-label` and `aria-disabled` were invalid. I fixed it with `role="link"`.

**Q: A CSS bug you fixed?**
After "Clear all", an empty panel stayed visible: my `.batch { display: grid }`
overrode the `hidden` attribute, because author styles beat the browser's
built-in `[hidden] { display: none }`. One global rule fixed it. And on mobile,
long text overflowed the card because grid items default to
`min-width: auto`; `minmax(0, 1fr)` fixed that.

---

## Testing and process

**Q: How is it tested?**
- Rust: 45 unit tests plus a doctest, covering every input×output pair, edge
  cases (1×1, 12 MP, transparency, corrupt and truncated files, limits) and the
  metadata parser.
- Vitest: 78 tests, some against the *real* `.wasm` in Node, catching
  WASM-only problems.
- Playwright: 18 end-to-end tests (batch, ZIP contents, keyboard compare,
  settings persistence, offline PWA, SEO pages, CSP) plus axe audits.
- For key tests I removed the protected behavior and confirmed the test fails.

**Q: Ever had a flaky test?**
Yes: one cold CI-style run reported 10 of 11 tests after ~35 s, which meant a
test had hit the 30 s timeout. It never reproduced (77 later runs passed). The
only unbounded wait was `navigator.serviceWorker.ready`, so I replaced it with
an explicit, bounded wait for the controller. If it recurs, it fails fast
with a clear message, and CI retries once.

**Q: What would you do next?**
- Carry ICC color profiles through, or convert to sRGB (wide-gamut iPhone
  photos currently lose a little saturation).
- AVIF output as a lazily loaded module.
- Compile libwebp to WASM for consistent WebP quality in Safari.
- Cancel running jobs by recycling workers.
- See `docs/KNOWN_LIMITATIONS.md`.

**Q: What did you learn?**
Measure before believing: three of my initial technical assumptions
(pure-Rust WebP quality, progressive JPEG savings, resize speed) were wrong,
and benchmarks caught each one. Also: designing the Rust core to be
platform-independent made it fast to test and easy to reason about.

---

## Behavioral (STAR) story: the WebP decision

- **Situation:** Featherpix's selling point is "private compression powered
  by Rust", and the plan was pure-Rust WebP.
- **Task:** confirm the encoder produced competitive quality before shipping.
- **Action:** built a comparison harness: four real photos, libwebp via
  Chromium versus `image-webp`, PSNR plus zoomed visual crops. Found 4–7 dB
  worse quality. Designed a hybrid: Rust keeps validation and decoding, the
  browser's libwebp encodes, Rust is the fallback, and the UI discloses which
  encoder ran. Wrote an ADR with the data.
- **Result:** WebP output 26% smaller than canvas JPEG at higher quality on the
  24-photo benchmark, and an honest product story instead of a weaker one.
