//! Lossless PNG output, optimized with `oxipng`.

use image::DynamicImage;
use oxipng::{BitDepth, ColorType, Options, RawImage, StripChunks};

use super::encode_error;
use crate::{Error, OutputFormat};

/// Encodes an optimized PNG.
///
/// We hand oxipng the raw pixels directly. It then tries several things
/// losslessly and keeps whatever is smallest: reducing the color type
/// (RGBA → RGB if fully opaque, → grayscale, → palette if ≤ 256 colors),
/// different row filters, and different DEFLATE settings.
///
/// 16-bit images are reduced to 8 bits per channel, which is visually identical
/// on normal displays and halves the data.
pub(super) fn encode(image: DynamicImage) -> Result<Vec<u8>, Error> {
    let (width, height) = (image.width(), image.height());
    let (color_type, data) = if image.color().has_alpha() {
        (ColorType::RGBA, image.into_rgba8().into_raw())
    } else {
        (
            ColorType::RGB {
                transparent_color: None,
            },
            image.into_rgb8().into_raw(),
        )
    };

    let raw = RawImage::new(width, height, color_type, BitDepth::Eight, data)
        .map_err(|e| encode_error(OutputFormat::Png, e))?;

    let mut options = Options::from_preset(preset_for(u64::from(width) * u64::from(height)));
    options.strip = StripChunks::Safe;
    // IMPORTANT: never set `options.timeout`. oxipng measures it with
    // `std::time::Instant::now()`, which panics on wasm32-unknown-unknown
    // because there is no OS clock. Instead we bound the work with `preset_for`.
    raw.create_optimized_png(&options)
        .map_err(|e| encode_error(OutputFormat::Png, e))
}

/// Picks oxipng's effort level (0 = fastest … 6 = slowest) from the image size.
///
/// Optimization time grows with pixel count, and WebAssembly is single-threaded
/// here, so big images get a cheaper preset to keep the wait reasonable.
fn preset_for(pixels: u64) -> u8 {
    match pixels {
        0..=1_000_000 => 3,
        1_000_001..=4_000_000 => 2,
        _ => 1,
    }
}

#[cfg(test)]
mod tests {
    use super::preset_for;

    #[test]
    fn bigger_images_get_cheaper_presets() {
        assert_eq!(preset_for(500 * 500), 3);
        assert_eq!(preset_for(2_000 * 1_500), 2);
        assert_eq!(preset_for(6_000 * 4_000), 1);
    }
}
