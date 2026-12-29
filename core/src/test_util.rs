//! Helpers that generate test images in memory, so tests need no fixture files.

use std::io::Cursor;

use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};

/// A smooth RGBA gradient with alpha varying left to right.
pub fn gradient_rgba(width: u32, height: u32) -> DynamicImage {
    let img = RgbaImage::from_fn(width, height, |x, y| {
        let fx = x * 255 / width.max(1);
        let fy = y * 255 / height.max(1);
        Rgba([fx as u8, fy as u8, 128, 255 - (fx as u8) / 2])
    });
    DynamicImage::ImageRgba8(img)
}

/// An opaque, photo-like image with texture, so lossy encoders have real work.
pub fn photo_like(width: u32, height: u32) -> DynamicImage {
    let mut state: u32 = 0x1234_5678;
    let img = image::RgbImage::from_fn(width, height, |x, y| {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        let noise = (state % 9) as f32 - 4.0;
        let (fx, fy) = (x as f32 / width as f32, y as f32 / height as f32);
        let r = 120.0 + 90.0 * (fx * 6.0).sin() * (fy * 3.0).cos() + noise;
        let g = 90.0 + 80.0 * fy + 30.0 * ((fx + fy) * 12.0).sin() + noise;
        let b = 160.0 - 100.0 * fx + noise;
        image::Rgb([r as u8, g as u8, b as u8])
    });
    DynamicImage::ImageRgb8(img)
}

/// Encodes with the `image` crate's own encoders (an independent reference).
pub fn encode_with_image_crate(img: &DynamicImage, format: ImageFormat) -> Vec<u8> {
    let img = if format == ImageFormat::Jpeg {
        DynamicImage::ImageRgb8(img.to_rgb8()) // JPEG has no alpha
    } else {
        img.clone()
    };
    let mut out = Vec::new();
    img.write_to(&mut Cursor::new(&mut out), format).unwrap();
    out
}

/// A JPEG with an EXIF APP1 segment containing only an Orientation tag.
pub fn jpeg_with_exif_orientation(width: u32, height: u32, orientation: u16) -> Vec<u8> {
    let jpeg = encode_with_image_crate(&gradient_rgba(width, height), ImageFormat::Jpeg);

    // Minimal big-endian TIFF structure: header, one IFD with one entry.
    let mut exif = b"Exif\0\0MM\0\x2a\0\0\0\x08".to_vec();
    exif.extend_from_slice(&1u16.to_be_bytes()); // number of entries
    exif.extend_from_slice(&0x0112u16.to_be_bytes()); // tag: Orientation
    exif.extend_from_slice(&3u16.to_be_bytes()); // type: SHORT
    exif.extend_from_slice(&1u32.to_be_bytes()); // count
    exif.extend_from_slice(&orientation.to_be_bytes());
    exif.extend_from_slice(&[0, 0]); // padding to 4 bytes
    exif.extend_from_slice(&0u32.to_be_bytes()); // no next IFD

    // Splice an APP1 (0xFFE1) segment right after the SOI marker (0xFFD8).
    let mut out = jpeg[..2].to_vec();
    out.extend_from_slice(&[0xFF, 0xE1]);
    out.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(&exif);
    out.extend_from_slice(&jpeg[2..]);
    out
}
