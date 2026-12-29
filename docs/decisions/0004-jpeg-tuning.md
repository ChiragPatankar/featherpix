# ADR 0004 — JPEG: baseline mode with ImageMagick quantization tables

- **Status:** Accepted (Phase 3), supersedes the "progressive" choice from Phase 1
- **Date:** 2026-12-28

## Context

Phase 1 chose progressive JPEG with optimized Huffman tables, assuming (from
general experience with libjpeg) that progressive files are smaller. The first
Phase 3 benchmark against the browser's own canvas JPEG encoder (libjpeg-turbo
in Chromium) showed Featherpix JPEGs were **6 % larger with slightly lower
PSNR** at quality 75. The assumption had never been measured for this encoder.

## Measurement

Native sweep over the 24 Kodak photos, quality 50–95, median PSNR, PSNR
interpolated at the canvas baseline's total size (1.52 MB):

| Quantization table | Progressive | Size at q75 | PSNR at 1.52 MB |
|---|---|---|---|
| Default (JPEG spec) | yes | 1.61 MB | 34.31 dB |
| Default (JPEG spec) | no | 1.51 MB | 34.63 dB |
| **ImageMagick (Robidoux)** | **no** | **1.38 MB** | **35.04 dB** |
| ImageMagick (Robidoux) | yes | 1.48 MB | 34.71 dB |
| MS-SSIM tuned | no | 1.43 MB | 35.02 dB |
| PSNR-HVS tuned | no | 1.52 MB | 34.71 dB |
| Klein–Silverstein–Carney | no | 1.42 MB | 34.94 dB |

Progressive mode made every table ~6–7 % larger with this encoder.

## Decision

Baseline JPEG, optimized Huffman tables, ImageMagick quantization tables for
luma and chroma (also mozjpeg's default table).

## Result (in-browser benchmark, docs/BENCHMARKS.md)

| | Before (progressive, default tables) | After |
|---|---|---|
| Total size at q75 | 1.61 MB | **1.38 MB (−14 %)** |
| vs canvas JPEG at equal size | ≈ −0.3 dB (worse) | **+0.34 dB (better)** |

## Consequences

- ✅ Smaller and better than the browser's JPEG encoder at equal size.
- ⚠️ Baseline JPEGs load top-to-bottom instead of blurry-to-sharp.
- ⚠️ The meaning of the "quality" number changed: q75 now produces smaller
  files than before at nearly the same PSNR.
- Lesson: measure encoder settings on real images; don't carry assumptions
  over from other encoders.
