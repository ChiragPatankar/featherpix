//! JPEG output via the pure-Rust `jpeg-encoder` crate.

use image::{DynamicImage, RgbImage};
use jpeg_encoder::{ColorType, Encoder, QuantizationTableType};

use super::{check_dimensions, encode_error};
use crate::{Error, OutputFormat};

/// JPEG stores width and height as 16-bit numbers.
pub const MAX_DIMENSION: u32 = 65_535;

/// Encodes a baseline JPEG with optimized Huffman tables and the
/// "ImageMagick" (N. Robidoux) quantization tables.
///
/// Choices measured on the 24-photo Kodak suite (ADR 0004):
/// * **Quantization tables** decide how coarsely each frequency band is
///   stored. The ImageMagick tables (also mozjpeg's default) give ~9 % smaller
///   files than the classic JPEG-spec tables at the same PSNR.
/// * **Baseline, not progressive**: with this encoder, progressive files were
///   6–7 % *larger*, so we don't use it.
/// * **Optimized Huffman tables** are computed for this specific image instead
///   of using the generic tables from the JPEG spec, which saves more bytes.
/// * Chroma subsampling (the crate's default) stores color at half resolution
///   below quality 90; human eyes are far less sensitive to color detail than
///   to brightness, so this saves a lot of space almost invisibly.
pub(super) fn encode(image: DynamicImage, quality: u8) -> Result<Vec<u8>, Error> {
    check_dimensions(&image, OutputFormat::Jpeg, MAX_DIMENSION)?;
    let rgb = flatten_on_white(image);
    let (width, height) = rgb.dimensions();

    let mut out = Vec::new();
    let mut encoder = Encoder::new(&mut out, quality);
    encoder.set_optimized_huffman_tables(true);
    encoder.set_quantization_tables(
        QuantizationTableType::ImageMagick,
        QuantizationTableType::ImageMagick,
    );
    encoder
        // The casts can't truncate: check_dimensions guaranteed both fit in u16.
        .encode(rgb.as_raw(), width as u16, height as u16, ColorType::Rgb)
        .map_err(|e| encode_error(OutputFormat::Jpeg, e))?;
    Ok(out)
}

/// JPEG has no transparency, so transparent pixels are composited onto white.
///
/// Without this, fully transparent pixels would show whatever (often black)
/// color values happen to be hidden behind alpha = 0.
fn flatten_on_white(image: DynamicImage) -> RgbImage {
    if !image.color().has_alpha() {
        return image.into_rgb8();
    }
    let rgba = image.into_rgba8();
    RgbImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let [r, g, b, a] = rgba.get_pixel(x, y).0;
        let a = u16::from(a);
        // Alpha blending in integer math: out = color·α + white·(1−α).
        let blend = |c: u8| ((u16::from(c) * a + 255 * (255 - a) + 127) / 255) as u8;
        image::Rgb([blend(r), blend(g), blend(b)])
    })
}
