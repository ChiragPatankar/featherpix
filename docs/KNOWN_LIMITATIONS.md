# Known limitations

Honest notes on what Featherpix doesn't do (yet), and why.

| Limitation | Why | Possible fix |
|---|---|---|
| **Color profiles (ICC) are dropped.** Wide-gamut photos (e.g. iPhone "Display P3") can look slightly less saturated. | Re-encoding keeps only pixels; we don't yet carry the ICC profile over or convert to sRGB. | Embed the profile (`jpeg-encoder` and `oxipng` support it; the canvas WebP path would need a VP8X/ICCP chunk added), or convert to sRGB with a pure-Rust CMS such as `moxcms`. |
| **WebP quality differs in Safari.** | Safari's canvas can't encode WebP, so the weaker pure-Rust encoder is used (ADR 0001). | Compile libwebp to WASM. |
| **A running job can't be interrupted.** Changing settings mid-job waits for that one image to finish (its result is discarded). | WASM calls are synchronous inside the worker. | Terminate and replace the worker on cancel (costs a WASM re-instantiation). |
| **Each worker has its own WASM memory**, which grows for large images and is never returned. Up to 4 workers. | How WebAssembly memory works. | Recycle a worker after very large jobs; share one compiled `WebAssembly.Module`. |
| **No real percentage progress per file**, only waiting/compressing/done. | The engine is one synchronous call. | Report progress from Rust via a callback (adds complexity across the boundary). |
| **Animated WebP/PNG become still images** (first frame). | Out of scope for Phase 1–2. | Detect animation and warn. |
