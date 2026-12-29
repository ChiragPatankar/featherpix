//! Lossy WebP output via the pure-Rust `image-webp` crate.

use image::DynamicImage;
use image_webp::{ColorType, EncoderParams, WebPEncoder};

use super::{check_dimensions, encode_error};
use crate::{Error, OutputFormat};

/// WebP stores dimensions as 14-bit numbers (max 16383).
pub const MAX_DIMENSION: u32 = 16_383;

/// Encodes a lossy (VP8) WebP, keeping the alpha channel if there is one.
///
/// The `image` crate's own WebP encoder is lossless-only, so we call
/// `image-webp` directly to get lossy compression with a quality setting.
pub(super) fn encode(image: DynamicImage, quality: u8) -> Result<Vec<u8>, Error> {
    check_dimensions(&image, OutputFormat::WebP, MAX_DIMENSION)?;
    let (width, height) = (image.width(), image.height());

    // `EncoderParams` is `#[non_exhaustive]`, so code outside its crate can't
    // build it with a struct literal; we start from the default and modify it.
    let mut params = EncoderParams::default();
    params.use_lossy = true;
    params.lossy_quality = quality;

    let mut out = Vec::new();
    let mut encoder = WebPEncoder::new(&mut out);
    encoder.set_params(params);

    let result = if image.color().has_alpha() {
        let rgba = image.into_rgba8();
        encoder.encode(rgba.as_raw(), width, height, ColorType::Rgba8)
    } else {
        let rgb = image.into_rgb8();
        encoder.encode(rgb.as_raw(), width, height, ColorType::Rgb8)
    };
    result.map_err(|e| encode_error(OutputFormat::WebP, e))?;
    Ok(out)
}
