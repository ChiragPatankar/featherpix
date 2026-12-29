//! JavaScript bindings, generated with `wasm-bindgen`.
//!
//! Every function marked `#[wasm_bindgen]` is exported from the `.wasm` module,
//! and `wasm-bindgen` generates matching JS/TypeScript wrappers that handle the
//! conversion of arguments and return values across the JS ⇄ WASM boundary.

use wasm_bindgen::prelude::*;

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
