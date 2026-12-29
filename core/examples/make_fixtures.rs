//! Generates the small sample images used by the web tests.
//!
//! Run from the repo root: `cargo run -p featherpix-core --example make_fixtures`
//! The images are synthetic (no licensing questions) and deterministic.

use std::{fs, io::Cursor, path::Path};

use image::{DynamicImage, ImageFormat, Rgb, RgbImage, Rgba, RgbaImage};

fn photo_like(width: u32, height: u32) -> DynamicImage {
    let mut state: u32 = 0x1234_5678;
    DynamicImage::ImageRgb8(RgbImage::from_fn(width, height, |x, y| {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        let noise = (state % 9) as f32 - 4.0;
        let (fx, fy) = (x as f32 / width as f32, y as f32 / height as f32);
        let r = 120.0 + 90.0 * (fx * 6.0).sin() * (fy * 3.0).cos() + noise;
        let g = 90.0 + 80.0 * fy + 30.0 * ((fx + fy) * 12.0).sin() + noise;
        let b = 160.0 - 100.0 * fx + noise;
        Rgb([r as u8, g as u8, b as u8])
    }))
}

/// A soft circle that fades to fully transparent: exercises alpha handling.
fn transparent_circle(size: u32) -> DynamicImage {
    let c = size as f32 / 2.0;
    DynamicImage::ImageRgba8(RgbaImage::from_fn(size, size, |x, y| {
        let d = ((x as f32 - c).powi(2) + (y as f32 - c).powi(2)).sqrt() / c;
        let alpha = ((1.0 - d) * 2.0).clamp(0.0, 1.0);
        Rgba([47, 111, 143, (alpha * 255.0) as u8])
    }))
}

/// Minimal big-endian EXIF block: camera make + a GPS directory with lat/long.
/// The values are dummies; only the tags' presence matters for our tests.
fn fake_gps_exif() -> Vec<u8> {
    let mut t = b"Exif\0\0MM\0\x2a\0\0\0\x08".to_vec();
    let entry = |t: &mut Vec<u8>, tag: u16, kind: u16, value: u32| {
        t.extend_from_slice(&tag.to_be_bytes());
        t.extend_from_slice(&kind.to_be_bytes());
        t.extend_from_slice(&1u32.to_be_bytes());
        t.extend_from_slice(&value.to_be_bytes());
    };
    t.extend_from_slice(&2u16.to_be_bytes()); // IFD0: 2 entries
    entry(&mut t, 0x010F, 3, 0); // Make
    entry(&mut t, 0x8825, 4, 8 + 2 + 2 * 12 + 4); // GPS IFD pointer
    t.extend_from_slice(&0u32.to_be_bytes());
    t.extend_from_slice(&2u16.to_be_bytes()); // GPS IFD: 2 entries
    entry(&mut t, 0x0002, 3, 52); // GPSLatitude
    entry(&mut t, 0x0004, 3, 13); // GPSLongitude
    t.extend_from_slice(&0u32.to_be_bytes());
    t
}

/// Inserts an APP1 segment right after the JPEG SOI marker.
fn with_app1(jpeg: &[u8], payload: &[u8]) -> Vec<u8> {
    let mut out = jpeg[..2].to_vec();
    out.extend_from_slice(&[0xFF, 0xE1]);
    out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(payload);
    out.extend_from_slice(&jpeg[2..]);
    out
}

fn write(dir: &Path, name: &str, img: &DynamicImage, format: ImageFormat) -> Vec<u8> {
    let mut bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut bytes), format).unwrap();
    fs::write(dir.join(name), &bytes).unwrap();
    println!("{name}: {} bytes", bytes.len());
    bytes
}

fn main() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/tests/fixtures");
    fs::create_dir_all(&dir).unwrap();
    let jpeg = write(&dir, "photo.jpg", &photo_like(640, 480), ImageFormat::Jpeg);
    fs::write(
        dir.join("gps-photo.jpg"),
        with_app1(&jpeg, &fake_gps_exif()),
    )
    .unwrap();
    write(&dir, "photo.webp", &photo_like(320, 240), ImageFormat::WebP);
    let png = write(
        &dir,
        "transparent.png",
        &transparent_circle(200),
        ImageFormat::Png,
    );
    fs::write(dir.join("corrupt.png"), &png[..png.len() / 3]).unwrap();
    fs::write(
        dir.join("not-an-image.txt"),
        b"Featherpix only accepts images.\n",
    )
    .unwrap();
    println!("wrote fixtures to {}", dir.display());
}
