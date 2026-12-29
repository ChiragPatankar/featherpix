//! # featherpix-core
//!
//! The image-compression engine behind Featherpix.
//!
//! This crate is deliberately split in two layers:
//!
//! * **Pure Rust logic** ([`compress()`], [`decode()`], [`encode()`], …). It knows nothing about
//!   JavaScript, so it can be unit-tested natively with `cargo test`.
//! * **A thin binding layer** in [`wasm`], the only place that uses
//!   `#[wasm_bindgen]`. It converts between JS values and Rust types and then
//!   calls into the pure layer.

pub mod compress;
pub mod decode;
pub mod encode;
pub mod error;
pub mod metadata;
pub mod options;
pub mod resize;
pub mod wasm;

#[cfg(test)]
mod test_util;

pub use compress::{Output, compress};
pub use decode::{
    Decoded, DecodedRgba, InputFormat, MAX_PIXELS, decode, decode_rgba, detect_format,
};
pub use encode::{encode, encode_webp_rgba};
pub use error::Error;
pub use metadata::MetadataReport;
pub use options::{Options, OutputFormat};

/// Returns the version of `featherpix-core`, taken from `Cargo.toml` at compile time.
///
/// `env!` is a macro that reads an environment variable *while compiling*;
/// Cargo sets `CARGO_PKG_VERSION` for us. The result is a `&'static str`: a
/// string slice baked into the binary that lives for the whole program, so no
/// allocation or ownership transfer is needed.
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_matches_cargo_toml() {
        assert_eq!(version(), "0.1.0");
    }
}
