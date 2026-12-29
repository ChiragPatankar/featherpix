//! Downscaling images to fit within a maximum width and/or height.

use fast_image_resize::{
    FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer, images::Image as FirImage,
};
use image::{DynamicImage, RgbaImage};

/// Computes the size that fits within the limits while keeping the aspect ratio.
///
/// * `None` for a limit means "no limit on that side".
/// * Images are **never upscaled**: enlarging adds no detail, only bytes.
/// * Each side is at least 1 pixel, so extreme aspect ratios can't round to 0.
pub fn fit_within(
    width: u32,
    height: u32,
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> (u32, u32) {
    let scale_w = max_width.map_or(1.0, |m| f64::from(m) / f64::from(width));
    let scale_h = max_height.map_or(1.0, |m| f64::from(m) / f64::from(height));
    let scale = scale_w.min(scale_h).min(1.0);
    if scale >= 1.0 {
        return (width, height);
    }
    let fit = |side: u32| ((f64::from(side) * scale).round() as u32).max(1);
    (fit(width), fit(height))
}

/// Resizes `image` to fit within the limits, or returns it unchanged.
///
/// Takes ownership so an image that needs no resizing is passed through
/// without any copying.
///
/// Uses a Lanczos3 filter (sharp, standard for downscaling) via the
/// `fast_image_resize` crate, which also handles **alpha premultiplication**:
/// a fully transparent pixel still stores a color (often black), and a filter
/// that averages neighbours would bleed that hidden black into visible edge
/// pixels, leaving a dark halo. Multiplying colors by alpha before filtering
/// (and dividing after) makes invisible pixels contribute nothing.
pub fn resize_to_fit(
    image: DynamicImage,
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> DynamicImage {
    let (width, height) = (image.width(), image.height());
    let (new_width, new_height) = fit_within(width, height, max_width, max_height);
    if (new_width, new_height) == (width, height) {
        return image;
    }

    let had_alpha = image.color().has_alpha();
    let resized = resize_rgba(image.into_rgba8(), new_width, new_height);
    if had_alpha {
        DynamicImage::ImageRgba8(resized)
    } else {
        // Keep opaque images opaque so encoders don't write an alpha channel.
        DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(resized).into_rgb8())
    }
}

fn resize_rgba(source: RgbaImage, width: u32, height: u32) -> RgbaImage {
    let (src_width, src_height) = source.dimensions();
    // Both conversions move the pixel Vec between the two crates' types;
    // nothing is copied. The `expect`s can't fire: the buffer sizes always
    // match the dimensions we pass.
    let src = FirImage::from_vec_u8(src_width, src_height, source.into_raw(), PixelType::U8x4)
        .expect("RGBA buffer matches its dimensions");
    let mut dst = FirImage::new(width, height, PixelType::U8x4);
    let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    Resizer::new()
        .resize(&src, &mut dst, &options)
        .expect("source and destination are both U8x4");
    RgbaImage::from_raw(width, height, dst.into_vec()).expect("buffer matches dimensions")
}

#[cfg(test)]
mod tests {
    use image::Rgba;

    use super::*;
    use crate::test_util::{gradient_rgba, photo_like};

    #[test]
    fn fits_within_both_limits_keeping_aspect_ratio() {
        assert_eq!(fit_within(4000, 3000, Some(2000), None), (2000, 1500));
        assert_eq!(fit_within(4000, 3000, None, Some(600)), (800, 600));
        assert_eq!(fit_within(4000, 3000, Some(1000), Some(1000)), (1000, 750));
        assert_eq!(fit_within(3000, 4000, Some(1000), Some(1000)), (750, 1000));
    }

    #[test]
    fn never_upscales() {
        assert_eq!(fit_within(800, 600, Some(2000), Some(2000)), (800, 600));
        assert_eq!(fit_within(800, 600, None, None), (800, 600));
    }

    #[test]
    fn never_rounds_a_side_to_zero() {
        assert_eq!(fit_within(10_000, 2, Some(100), None), (100, 1));
    }

    #[test]
    fn unchanged_images_pass_through() {
        let img = photo_like(64, 48);
        let out = resize_to_fit(img.clone(), Some(100), None);
        assert_eq!(out.as_bytes(), img.as_bytes());
    }

    #[test]
    fn resizes_opaque_images_and_keeps_them_opaque() {
        let out = resize_to_fit(photo_like(400, 300), Some(100), None);
        assert_eq!((out.width(), out.height()), (100, 75));
        assert!(!out.color().has_alpha());
    }

    #[test]
    fn keeps_the_alpha_channel_of_transparent_images() {
        let out = resize_to_fit(gradient_rgba(400, 300), Some(100), None);
        assert!(out.color().has_alpha());
    }

    #[test]
    fn transparent_edges_do_not_get_dark_halos() {
        // Left half: opaque red. Right half: fully transparent *black*.
        let img = RgbaImage::from_fn(64, 8, |x, _| {
            if x < 32 {
                Rgba([255, 0, 0, 255])
            } else {
                Rgba([0, 0, 0, 0])
            }
        });
        let out = resize_to_fit(DynamicImage::ImageRgba8(img), Some(16), None).into_rgba8();
        for pixel in out.pixels() {
            let [r, _, _, a] = pixel.0;
            // Every visible pixel must stay red; with straight alpha the edge
            // pixels would be dragged toward black (r around 128).
            if a > 10 {
                assert!(r > 240, "dark fringe: {:?}", pixel.0);
            }
        }
    }
}
