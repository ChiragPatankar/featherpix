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
    write(&dir, "photo.jpg", &photo_like(640, 480), ImageFormat::Jpeg);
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
