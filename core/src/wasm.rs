//! JavaScript bindings, generated with `wasm-bindgen`.
//!
//! Every item marked `#[wasm_bindgen]` is exported from the `.wasm` module,
//! and `wasm-bindgen` generates matching JS/TypeScript wrappers that handle the
//! conversion of arguments and return values across the JS ⇄ WASM boundary.
//!
//! This module only *translates*; all real work happens in the pure Rust layer.

use wasm_bindgen::prelude::*;

use crate::{Options, OutputFormat};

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
///
/// On failure this throws a JS `Error` whose message is the friendly text from
/// [`crate::Error`]. The `?` operator does the conversion: wasm-bindgen
/// implements `From<E: std::error::Error> for JsError`.
#[wasm_bindgen]
pub fn compress(input: &[u8], format: &str, quality: u32) -> Result<CompressResult, JsError> {
    let format: OutputFormat = format.parse()?;
    let quality = quality.clamp(1, 100) as u8;
    let output = crate::compress(input, &Options::new(format, quality))?;
    Ok(CompressResult {
        bytes: output.bytes,
        width: output.width,
        height: output.height,
        mime_type: output.format.mime_type(),
        extension: output.format.extension(),
        input_format: output.input_format.name(),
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
    mime_type: &'static str,
    extension: &'static str,
    input_format: &'static str,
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
