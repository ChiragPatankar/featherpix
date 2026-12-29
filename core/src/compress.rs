//! The top-level pipeline: decode → encode.

use crate::{
    Decoded, Error, InputFormat, MetadataReport, Options, OutputFormat, decode, encode, resize,
};

/// The result of a successful compression.
#[derive(Debug)]
pub struct Output {
    /// The encoded file bytes, ready to save.
    pub bytes: Vec<u8>,
    /// Output width in pixels (after EXIF rotation and resizing).
    pub width: u32,
    /// Output height in pixels (after EXIF rotation and resizing).
    pub height: u32,
    /// Width of the decoded input (after EXIF rotation, before resizing).
    pub original_width: u32,
    /// Height of the decoded input (after EXIF rotation, before resizing).
    pub original_height: u32,
    /// The detected input format.
    pub input_format: InputFormat,
    /// The output format.
    pub format: OutputFormat,
    /// Metadata found in the input; none of it is in the output.
    pub removed_metadata: MetadataReport,
}

/// Compresses/converts an image file held in memory.
///
/// This is the main entry point of the crate. It borrows the input bytes,
/// decodes them, optionally downsizes, and moves the pixels into the encoder. All metadata
/// (EXIF, GPS location, camera model, …) is dropped, because only pixels
/// survive the decode → encode round trip.
///
/// ```
/// use featherpix_core::{compress, Options, OutputFormat};
///
/// let not_an_image = b"hello";
/// let err = compress(not_an_image, &Options::new(OutputFormat::WebP, 75)).unwrap_err();
/// assert!(err.to_string().contains("isn't supported"));
/// ```
pub fn compress(input: &[u8], options: &Options) -> Result<Output, Error> {
    // Destructuring moves the fields out of `Decoded`.
    let Decoded {
        image,
        format: input_format,
        metadata,
    } = decode(input)?;
    let (original_width, original_height) = (image.width(), image.height());
    let image = resize::resize_to_fit(image, options.max_width(), options.max_height());
    let (width, height) = (image.width(), image.height());
    let bytes = encode(image, options)?; // `image` is moved here
    Ok(Output {
        bytes,
        width,
        height,
        original_width,
        original_height,
        input_format,
        format: options.format(),
        removed_metadata: metadata,
    })
}

#[cfg(test)]
mod tests {
    use image::{DynamicImage, GenericImageView, ImageFormat, Rgba, RgbaImage};

    use super::*;
    use crate::encode::{JPEG_MAX_DIMENSION, WEBP_MAX_DIMENSION};
    use crate::test_util::{encode_with_image_crate, gradient_rgba, photo_like};

    const INPUTS: [ImageFormat; 3] = [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP];

    fn run(img: &DynamicImage, input: ImageFormat, format: OutputFormat, quality: u8) -> Output {
        let bytes = encode_with_image_crate(img, input);
        compress(&bytes, &Options::new(format, quality))
            .unwrap_or_else(|e| panic!("{input:?} -> {format:?}: {e:?}"))
    }

    fn decode_output(out: &Output) -> DynamicImage {
        image::load_from_memory(&out.bytes).unwrap()
    }

    #[test]
    fn every_input_converts_to_every_output() {
        let img = photo_like(96, 64);
        for input in INPUTS {
            for format in OutputFormat::ALL {
                let out = run(&img, input, format, 75);
                let expected = match format {
                    OutputFormat::Jpeg => ImageFormat::Jpeg,
                    OutputFormat::Png => ImageFormat::Png,
                    OutputFormat::WebP => ImageFormat::WebP,
                };
                assert_eq!(image::guess_format(&out.bytes).unwrap(), expected);
                assert_eq!((out.width, out.height), (96, 64));
                assert_eq!(decode_output(&out).dimensions(), (96, 64));
                assert_eq!(out.format, format);
            }
        }
    }

    #[test]
    fn lower_quality_gives_smaller_files() {
        let img = photo_like(256, 256);
        for format in [OutputFormat::Jpeg, OutputFormat::WebP] {
            let low = run(&img, ImageFormat::Png, format, 20).bytes.len();
            let high = run(&img, ImageFormat::Png, format, 95).bytes.len();
            assert!(low < high, "{format:?}: q20={low} q95={high}");
        }
    }

    #[test]
    fn png_output_is_lossless() {
        let img = gradient_rgba(50, 40);
        let out = run(&img, ImageFormat::Png, OutputFormat::Png, 75);
        assert_eq!(decode_output(&out).to_rgba8(), img.to_rgba8());
    }

    #[test]
    fn png_optimization_shrinks_simple_images() {
        // A flat-colored image should compress to almost nothing.
        let img =
            DynamicImage::ImageRgba8(RgbaImage::from_pixel(512, 512, Rgba([10, 20, 30, 255])));
        let input = encode_with_image_crate(&img, ImageFormat::Png);
        let out = compress(&input, &Options::new(OutputFormat::Png, 75)).unwrap();
        assert!(out.bytes.len() < 1_000, "got {} bytes", out.bytes.len());
    }

    #[test]
    fn webp_keeps_transparency() {
        let img = gradient_rgba(64, 64);
        let out = run(&img, ImageFormat::Png, OutputFormat::WebP, 80);
        let decoded = decode_output(&out);
        assert!(decoded.color().has_alpha());
        // Left edge is nearly opaque, right edge about half transparent.
        let left = decoded.get_pixel(0, 32).0[3];
        let right = decoded.get_pixel(63, 32).0[3];
        assert!(
            left > 230 && (115..=145).contains(&right),
            "alpha {left} / {right}"
        );
    }

    #[test]
    fn jpeg_flattens_transparency_onto_white() {
        let img = DynamicImage::ImageRgba8(RgbaImage::from_pixel(16, 16, Rgba([0, 0, 0, 0])));
        let out = run(&img, ImageFormat::Png, OutputFormat::Jpeg, 90);
        let [r, g, b, _] = decode_output(&out).get_pixel(8, 8).0;
        assert!(
            r > 250 && g > 250 && b > 250,
            "expected white, got {r},{g},{b}"
        );
    }

    #[test]
    fn one_pixel_images_work_for_every_output() {
        let img = gradient_rgba(1, 1);
        for format in OutputFormat::ALL {
            let out = run(&img, ImageFormat::Png, format, 75);
            assert_eq!(decode_output(&out).dimensions(), (1, 1), "{format:?}");
        }
    }

    #[test]
    fn grayscale_and_16_bit_inputs_work() {
        let gray = DynamicImage::ImageLuma8(image::GrayImage::from_fn(32, 32, |x, _| {
            image::Luma([(x * 8) as u8])
        }));
        let deep = DynamicImage::ImageRgba16(gradient_rgba(32, 32).to_rgba16());
        for img in [gray, deep] {
            for format in OutputFormat::ALL {
                let out = run(&img, ImageFormat::Png, format, 75);
                assert_eq!(decode_output(&out).dimensions(), (32, 32));
            }
        }
    }

    #[test]
    fn rejects_dimensions_beyond_format_limits() {
        // Long thin strips keep these tests cheap while exceeding the limits.
        let wide_jpeg = gradient_rgba(JPEG_MAX_DIMENSION + 1, 1);
        let wide_webp = gradient_rgba(WEBP_MAX_DIMENSION + 1, 1);
        let input = encode_with_image_crate(&wide_jpeg, ImageFormat::Png);
        assert_eq!(
            compress(&input, &Options::new(OutputFormat::Jpeg, 75)).unwrap_err(),
            Error::DimensionsTooLargeForFormat {
                format: OutputFormat::Jpeg,
                max: JPEG_MAX_DIMENSION
            }
        );
        let input = encode_with_image_crate(&wide_webp, ImageFormat::Png);
        assert_eq!(
            compress(&input, &Options::new(OutputFormat::WebP, 75)).unwrap_err(),
            Error::DimensionsTooLargeForFormat {
                format: OutputFormat::WebP,
                max: WEBP_MAX_DIMENSION
            }
        );
        // PNG has no such limit.
        assert!(compress(&input, &Options::new(OutputFormat::Png, 75)).is_ok());
    }

    #[test]
    fn handles_a_large_photo() {
        // 12 megapixels, typical of a phone camera.
        let img = photo_like(4000, 3000);
        let input = encode_with_image_crate(&img, ImageFormat::Jpeg);
        for format in [OutputFormat::Jpeg, OutputFormat::WebP] {
            let out = compress(&input, &Options::new(format, 75)).unwrap();
            assert_eq!((out.width, out.height), (4000, 3000));
            assert!(out.bytes.len() < input.len() * 2, "{format:?}");
        }
    }

    #[test]
    fn resizes_before_encoding() {
        let input = encode_with_image_crate(&photo_like(400, 300), ImageFormat::Png);
        for format in OutputFormat::ALL {
            let options = Options::new(format, 75).with_max_size(Some(200), None);
            let out = compress(&input, &options).unwrap();
            assert_eq!((out.width, out.height), (200, 150), "{format:?}");
            assert_eq!((out.original_width, out.original_height), (400, 300));
            assert_eq!(decode_output(&out).dimensions(), (200, 150));
        }
    }

    #[test]
    fn errors_have_friendly_messages() {
        let err = compress(b"", &Options::default()).unwrap_err();
        assert_eq!(err.to_string(), "This file is empty.");
        let png = encode_with_image_crate(&gradient_rgba(8, 8), ImageFormat::Png);
        let err = compress(&png[..30], &Options::default()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "This PNG file couldn't be read. It may be corrupted or incomplete."
        );
    }
}
