//! Lossy WebP output via the pure-Rust `image-webp` crate.

use image::{DynamicImage, RgbaImage};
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

/// Encodes raw RGBA pixels (e.g. from a browser `ImageData`) as lossy WebP.
///
/// If every pixel is fully opaque, the alpha channel is dropped first so the
/// file doesn't carry a useless transparency layer.
pub fn encode_rgba(rgba: RgbaImage, quality: u8) -> Result<Vec<u8>, Error> {
    let opaque = rgba.pixels().all(|p| p.0[3] == u8::MAX);
    let image = if opaque {
        DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(rgba).into_rgb8())
    } else {
        DynamicImage::ImageRgba8(rgba)
    };
    encode(image, quality)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_alpha_chunk(webp: &[u8]) -> bool {
        // Lossy WebP with transparency stores it in an "ALPH" chunk.
        webp.windows(4).any(|w| w == b"ALPH")
    }

    #[test]
    fn drops_alpha_for_opaque_pixels() {
        let rgba = RgbaImage::from_pixel(8, 8, image::Rgba([10, 20, 30, 255]));
        assert!(!has_alpha_chunk(&encode_rgba(rgba, 75).unwrap()));
    }

    #[test]
    fn keeps_alpha_when_needed() {
        let rgba = RgbaImage::from_pixel(8, 8, image::Rgba([10, 20, 30, 128]));
        assert!(has_alpha_chunk(&encode_rgba(rgba, 75).unwrap()));
    }
}
