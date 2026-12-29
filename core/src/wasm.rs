//! JavaScript bindings, generated with `wasm-bindgen`.
//!
//! Every item marked `#[wasm_bindgen]` is exported from the `.wasm` module,
//! and `wasm-bindgen` generates matching JS/TypeScript wrappers that handle the
//! conversion of arguments and return values across the JS ⇄ WASM boundary.
//!
//! This module only *translates*; all real work happens in the pure Rust layer.

use wasm_bindgen::prelude::*;

use image::RgbaImage;

use crate::{Error, MetadataReport, Options, OutputFormat};

/// Returns the core library version to JavaScript.
///
/// WASM functions can only pass numbers natively. To return a string,
/// `wasm-bindgen` writes the UTF-8 bytes into WASM linear memory, hands JS a
/// pointer and length, and the generated JS glue decodes them into a JS string
/// and frees the Rust allocation. We return an owned `String` so that the glue
/// code has something it is allowed to free.
#[wasm_bindgen(js_name = coreVersion)]
pub fn core_version() -> String {
    crate::version().to_owned()
}

/// Compresses an image. Exposed to JS as `compress(input, format, quality)`.
///
/// * `input`: the file's bytes. On the JS side you pass a `Uint8Array`; the glue
///   code allocates space inside WASM memory, **copies** the bytes in, and gives
///   Rust a borrowed `&[u8]` view of them. The copy is freed after the call.
/// * `format`: `"jpeg"`, `"png"` or `"webp"`.
/// * `quality`: 1–100. Taken as `u32` rather than `u8` because a JS number like
///   300 would silently *wrap* to 44 when converted to `u8`; we clamp instead.
/// * `max_width` / `max_height`: optional size limits. `Option<u32>` becomes
///   `number | null | undefined` in TypeScript; `null`, omitted or 0 = no limit.
///
/// On failure this throws a JS `Error` whose message is the friendly text from
/// [`crate::Error`]. The `?` operator does the conversion: wasm-bindgen
/// implements `From<E: std::error::Error> for JsError`.
#[wasm_bindgen]
pub fn compress(
    input: &[u8],
    format: &str,
    quality: u32,
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> Result<CompressResult, JsError> {
    let format: OutputFormat = format.parse()?;
    let quality = quality.clamp(1, 100) as u8;
    let options = Options::new(format, quality).with_max_size(max_width, max_height);
    let output = crate::compress(input, &options)?;
    Ok(CompressResult {
        bytes: output.bytes,
        width: output.width,
        height: output.height,
        original_width: output.original_width,
        original_height: output.original_height,
        mime_type: output.format.mime_type(),
        extension: output.format.extension(),
        input_format: output.input_format.name(),
        encoder: output.format.rust_encoder(),
        metadata: output.removed_metadata,
    })
}

/// The result of [`compress`], as seen from JavaScript.
///
/// A `#[wasm_bindgen]` struct stays in **WASM memory**; JS only holds a small
/// wrapper object containing a pointer to it. That means JS must call `.free()`
/// when done (or rely on the garbage collector's `FinalizationRegistry`, which
/// is not guaranteed to run promptly). The worker calls `free()` explicitly.
#[wasm_bindgen]
pub struct CompressResult {
    bytes: Vec<u8>,
    width: u32,
    height: u32,
    original_width: u32,
    original_height: u32,
    mime_type: &'static str,
    extension: &'static str,
    input_format: &'static str,
    encoder: &'static str,
    metadata: MetadataReport,
}

#[wasm_bindgen]
impl CompressResult {
    /// Output width in pixels.
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Output height in pixels.
    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Input width before resizing (after EXIF rotation).
    #[wasm_bindgen(getter, js_name = originalWidth)]
    pub fn original_width(&self) -> u32 {
        self.original_width
    }

    /// Input height before resizing (after EXIF rotation).
    #[wasm_bindgen(getter, js_name = originalHeight)]
    pub fn original_height(&self) -> u32 {
        self.original_height
    }

    /// MIME type of the output, e.g. `"image/webp"`.
    #[wasm_bindgen(getter, js_name = mimeType)]
    pub fn mime_type(&self) -> String {
        self.mime_type.to_owned()
    }

    /// File extension of the output without the dot, e.g. `"webp"`.
    #[wasm_bindgen(getter)]
    pub fn extension(&self) -> String {
        self.extension.to_owned()
    }

    /// Detected input format, e.g. `"PNG"`.
    #[wasm_bindgen(getter, js_name = inputFormat)]
    pub fn input_format(&self) -> String {
        self.input_format.to_owned()
    }

    /// The library that produced the output, e.g. `"oxipng (Rust)"`.
    #[wasm_bindgen(getter)]
    pub fn encoder(&self) -> String {
        self.encoder.to_owned()
    }

    /// Which metadata was removed, as a bit set (see [`metadata_bits`]).
    #[wasm_bindgen(getter, js_name = removedMetadata)]
    pub fn removed_metadata(&self) -> u32 {
        metadata_bits(self.metadata)
    }

    /// Moves the encoded bytes out to JS as a `Uint8Array`.
    ///
    /// `std::mem::take` swaps an empty `Vec` into the struct and gives us the
    /// old one: we transfer ownership without cloning inside Rust. wasm-bindgen
    /// then copies the bytes into a JS-owned `Uint8Array` and frees the Rust
    /// buffer. Calling this a second time returns an empty array.
    #[wasm_bindgen(js_name = takeBytes)]
    pub fn take_bytes(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.bytes)
    }
}

/// Decodes (and optionally downsizes) an image to 8-bit RGBA pixels.
/// Exposed to JS as `decodeToRgba(input, maxWidth?, maxHeight?)`.
///
/// The worker uses this when the *browser's* encoder will produce the output
/// (WebP via `OffscreenCanvas`): Rust still does format detection, the
/// decompression-bomb check and EXIF rotation, then JS gets plain pixels.
#[wasm_bindgen(js_name = decodeToRgba)]
pub fn decode_to_rgba(
    input: &[u8],
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> Result<DecodedImage, JsError> {
    let max_width = max_width.filter(|&w| w > 0);
    let max_height = max_height.filter(|&h| h > 0);
    let decoded = crate::decode_rgba(input, max_width, max_height)?;
    let (original_width, original_height) = decoded.original_size;
    Ok(DecodedImage {
        width: decoded.pixels.width(),
        height: decoded.pixels.height(),
        original_width,
        original_height,
        input_format: decoded.format.name(),
        metadata: decoded.metadata,
        pixels: decoded.pixels.into_raw(),
    })
}

/// Encodes RGBA pixels as lossy WebP in Rust. Exposed as `encodeWebpRgba(...)`.
///
/// The fallback for browsers whose canvas can't encode WebP. Note `pixels` is
/// an owned `Vec<u8>`, not `&[u8]`: wasm-bindgen copies the JS array into WASM
/// memory and hands Rust *ownership* of that copy, so we can wrap it in an
/// `RgbaImage` without a second copy.
#[wasm_bindgen(js_name = encodeWebpRgba)]
pub fn encode_webp_rgba(
    pixels: Vec<u8>,
    width: u32,
    height: u32,
    quality: u32,
) -> Result<Vec<u8>, JsError> {
    let rgba = RgbaImage::from_raw(width, height, pixels).ok_or_else(|| Error::Encode {
        format: OutputFormat::WebP,
        detail: "pixel buffer length doesn't match width × height × 4".into(),
    })?;
    Ok(crate::encode_webp_rgba(rgba, quality.clamp(1, 100) as u8)?)
}

/// Decoded pixels, as seen from JavaScript. Call `.free()` when done.
#[wasm_bindgen]
pub struct DecodedImage {
    pixels: Vec<u8>,
    width: u32,
    height: u32,
    original_width: u32,
    original_height: u32,
    input_format: &'static str,
    metadata: MetadataReport,
}

#[wasm_bindgen]
impl DecodedImage {
    /// Width in pixels (after EXIF rotation).
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Height in pixels (after EXIF rotation).
    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Detected input format, e.g. `"JPEG"`.
    #[wasm_bindgen(getter, js_name = inputFormat)]
    pub fn input_format(&self) -> String {
        self.input_format.to_owned()
    }

    /// Width before resizing.
    #[wasm_bindgen(getter, js_name = originalWidth)]
    pub fn original_width(&self) -> u32 {
        self.original_width
    }

    /// Height before resizing.
    #[wasm_bindgen(getter, js_name = originalHeight)]
    pub fn original_height(&self) -> u32 {
        self.original_height
    }

    /// Which metadata the input contained, as a bit set (see [`metadata_bits`]).
    #[wasm_bindgen(getter, js_name = removedMetadata)]
    pub fn removed_metadata(&self) -> u32 {
        metadata_bits(self.metadata)
    }

    /// Moves the RGBA pixels out to JS (`width × height × 4` bytes).
    #[wasm_bindgen(js_name = takePixels)]
    pub fn take_pixels(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.pixels)
    }
}

/// Packs a [`MetadataReport`] into bits: 1 = any, 2 = GPS, 4 = camera, 8 = date.
///
/// One number crosses the JS boundary more cheaply than an object, and the TS
/// side unpacks it in `web/src/lib/metadata.ts`.
fn metadata_bits(report: MetadataReport) -> u32 {
    u32::from(report.any)
        | u32::from(report.gps) << 1
        | u32::from(report.camera) << 2
        | u32::from(report.date) << 3
}
