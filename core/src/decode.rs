//! Detecting, validating and decoding input images.

use std::io::Cursor;

use image::{
    DynamicImage, ImageDecoder, ImageError, ImageFormat, ImageReader, Limits, metadata::Orientation,
};

use crate::{Error, MetadataReport};

/// The largest image we accept, in pixels (50 megapixels, e.g. 8660×5773).
///
/// Decoded images are stored uncompressed: 50 MP × 4 bytes (RGBA) = 200 MB,
/// and encoding needs extra working copies. WebAssembly memory is limited
/// (typically 2–4 GB per tab), so this keeps us well clear of crashing it.
pub const MAX_PIXELS: u64 = 50_000_000;

/// The most memory the decoder itself may allocate (512 MiB).
const MAX_DECODER_ALLOC: u64 = 512 * 1024 * 1024;

/// An image format Featherpix can read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum InputFormat {
    /// Portable Network Graphics.
    Png,
    /// JPEG / JFIF.
    Jpeg,
    /// WebP (lossy or lossless).
    WebP,
}

impl InputFormat {
    /// A human-readable name for messages.
    pub const fn name(self) -> &'static str {
        match self {
            InputFormat::Png => "PNG",
            InputFormat::Jpeg => "JPEG",
            InputFormat::WebP => "WebP",
        }
    }

    const fn to_image_format(self) -> ImageFormat {
        match self {
            InputFormat::Png => ImageFormat::Png,
            InputFormat::Jpeg => ImageFormat::Jpeg,
            InputFormat::WebP => ImageFormat::WebP,
        }
    }
}

/// A successfully decoded image plus the format it came from.
#[derive(Debug)]
pub struct Decoded {
    /// The pixels, already rotated according to EXIF orientation.
    pub image: DynamicImage,
    /// The detected input format.
    pub format: InputFormat,
    /// Which privacy-sensitive metadata the file contained (all of it is dropped).
    pub metadata: MetadataReport,
}

/// Detects the format from the file's first bytes ("magic numbers").
///
/// We never trust the file name or the browser-reported MIME type: a file
/// called `cat.png` can contain anything. Every PNG starts with the bytes
/// `89 50 4E 47`, every JPEG with `FF D8 FF`, and every WebP with `RIFF....WEBP`.
pub fn detect_format(input: &[u8]) -> Result<InputFormat, Error> {
    if input.is_empty() {
        return Err(Error::EmptyInput);
    }
    match image::guess_format(input) {
        Ok(ImageFormat::Png) => Ok(InputFormat::Png),
        Ok(ImageFormat::Jpeg) => Ok(InputFormat::Jpeg),
        Ok(ImageFormat::WebP) => Ok(InputFormat::WebP),
        _ => Err(Error::UnsupportedInput),
    }
}

/// Decodes a PNG, JPEG or WebP file into pixels, applying EXIF orientation.
///
/// `input` is *borrowed* (`&[u8]`): this function only reads the bytes and
/// never needs to own or free them. The returned [`Decoded`] *owns* its new
/// pixel buffer, which the caller can move into an encoder.
pub fn decode(input: &[u8]) -> Result<Decoded, Error> {
    decode_with_limit(input, MAX_PIXELS)
}

/// Decodes to 8-bit RGBA, the pixel layout browsers use for `ImageData`.
///
/// Used when the browser's own encoder produces the output (see the web
/// worker): Rust still handles format detection, size limits, orientation and
/// resizing. Also returns the size before resizing.
pub fn decode_rgba(
    input: &[u8],
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> Result<DecodedRgba, Error> {
    let Decoded {
        image,
        format,
        metadata,
    } = decode(input)?;
    let original_size = (image.width(), image.height());
    let image = crate::resize::resize_to_fit(image, max_width, max_height);
    Ok(DecodedRgba {
        pixels: image.into_rgba8(),
        format,
        original_size,
        metadata,
    })
}

/// The result of [`decode_rgba`].
#[derive(Debug)]
pub struct DecodedRgba {
    /// 8-bit RGBA pixels, rotated and resized.
    pub pixels: image::RgbaImage,
    /// The detected input format.
    pub format: InputFormat,
    /// (width, height) before resizing.
    pub original_size: (u32, u32),
    /// Which metadata the file contained.
    pub metadata: MetadataReport,
}

/// Like [`decode`] but with a custom pixel limit (used by tests).
pub(crate) fn decode_with_limit(input: &[u8], max_pixels: u64) -> Result<Decoded, Error> {
    let format = detect_format(input)?;
    let corrupt = |e: ImageError| map_decode_error(format, e);

    // `Cursor` adapts an in-memory byte slice to the `Read + Seek` traits that
    // decoders expect, so the same decoder code works for files and memory.
    let mut reader = ImageReader::with_format(Cursor::new(input), format.to_image_format());
    let mut limits = Limits::default();
    limits.max_alloc = Some(MAX_DECODER_ALLOC);
    reader.limits(limits);

    let mut decoder = reader.into_decoder().map_err(corrupt)?;

    // Decoders read the header first, so we can reject huge images *before*
    // allocating memory for their pixels (a "decompression bomb" defense: a
    // tiny file can claim to be 100,000 × 100,000 pixels).
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > max_pixels {
        return Err(Error::TooLarge {
            width,
            height,
            max_pixels,
        });
    }

    // Phones store photos in the sensor's orientation plus an EXIF tag saying
    // "rotate 90°". Since we drop metadata when re-encoding, we must apply the
    // rotation to the pixels, or portrait photos would come out sideways.
    // A broken EXIF block shouldn't make the whole image unreadable, so on
    // error we fall back to "no rotation".
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);

    // Look at the metadata before it's discarded, to tell the user what was
    // removed. Unreadable metadata is treated as absent.
    // TODO(you): optional "keep metadata" output. See docs/EXERCISES.md #2.
    let exif = decoder.exif_metadata().ok().flatten();
    let xmp = decoder.xmp_metadata().ok().flatten();
    let metadata = MetadataReport::from_blocks(exif.as_deref(), xmp.as_deref());

    let mut image = DynamicImage::from_decoder(decoder).map_err(corrupt)?;
    image.apply_orientation(orientation);
    Ok(Decoded {
        image,
        format,
        metadata,
    })
}

fn map_decode_error(format: InputFormat, error: ImageError) -> Error {
    match error {
        ImageError::Limits(_) => Error::ExceedsMemoryLimit,
        other => Error::CorruptInput {
            format,
            detail: other.to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::{encode_with_image_crate, gradient_rgba, jpeg_with_exif_orientation};

    #[test]
    fn detects_formats_from_magic_bytes() {
        let img = gradient_rgba(8, 8);
        for (fmt, expected) in [
            (ImageFormat::Png, InputFormat::Png),
            (ImageFormat::Jpeg, InputFormat::Jpeg),
            (ImageFormat::WebP, InputFormat::WebP),
        ] {
            let bytes = encode_with_image_crate(&img, fmt);
            assert_eq!(detect_format(&bytes), Ok(expected));
        }
    }

    #[test]
    fn empty_input_is_rejected() {
        assert_eq!(decode(&[]).unwrap_err(), Error::EmptyInput);
    }

    #[test]
    fn random_bytes_are_unsupported() {
        assert_eq!(
            decode(b"definitely not an image").unwrap_err(),
            Error::UnsupportedInput
        );
    }

    #[test]
    fn known_but_unsupported_formats_are_rejected() {
        // A GIF header: recognized by magic bytes, but not a format we accept.
        assert_eq!(
            decode(b"GIF89a\x01\x00\x01\x00\x00\x00\x00;").unwrap_err(),
            Error::UnsupportedInput
        );
    }

    #[test]
    fn truncated_files_are_reported_as_corrupt() {
        let img = gradient_rgba(64, 64);
        for fmt in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
            let bytes = encode_with_image_crate(&img, fmt);
            for cut in [16, bytes.len() / 2] {
                let err = decode(&bytes[..cut]).unwrap_err();
                assert!(
                    matches!(err, Error::CorruptInput { .. }),
                    "{fmt:?} cut at {cut}: got {err:?}"
                );
            }
        }
    }

    #[test]
    fn decodes_all_supported_formats() {
        let img = gradient_rgba(33, 17);
        for fmt in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
            let decoded = decode(&encode_with_image_crate(&img, fmt)).unwrap();
            assert_eq!(
                (decoded.image.width(), decoded.image.height()),
                (33, 17),
                "{fmt:?}"
            );
        }
    }

    #[test]
    fn decodes_a_one_pixel_image() {
        let bytes = encode_with_image_crate(&gradient_rgba(1, 1), ImageFormat::Png);
        let decoded = decode(&bytes).unwrap();
        assert_eq!((decoded.image.width(), decoded.image.height()), (1, 1));
    }

    #[test]
    fn rejects_images_over_the_pixel_limit_before_decoding() {
        let bytes = encode_with_image_crate(&gradient_rgba(20, 20), ImageFormat::Png);
        assert_eq!(
            decode_with_limit(&bytes, 399).unwrap_err(),
            Error::TooLarge {
                width: 20,
                height: 20,
                max_pixels: 399
            }
        );
        assert!(decode_with_limit(&bytes, 400).is_ok());
    }

    #[test]
    fn decode_rgba_returns_four_bytes_per_pixel() {
        let bytes = encode_with_image_crate(&gradient_rgba(5, 3), ImageFormat::Jpeg);
        let decoded = decode_rgba(&bytes, None, None).unwrap();
        assert_eq!(decoded.format, InputFormat::Jpeg);
        assert_eq!(decoded.original_size, (5, 3));
        assert_eq!(decoded.pixels.as_raw().len(), 5 * 3 * 4);
    }

    #[test]
    fn applies_exif_orientation() {
        // A 4×2 landscape JPEG tagged "rotate 90° clockwise" (orientation 6)
        // must come out as 2×4 portrait.
        let bytes = jpeg_with_exif_orientation(4, 2, 6);
        let decoded = decode(&bytes).unwrap();
        assert_eq!((decoded.image.width(), decoded.image.height()), (2, 4));
        // The EXIF block is noticed (it only holds orientation: no GPS etc.).
        assert!(decoded.metadata.any && !decoded.metadata.gps);
    }

    #[test]
    fn images_without_metadata_report_none() {
        let bytes = encode_with_image_crate(&gradient_rgba(4, 4), ImageFormat::Png);
        assert_eq!(decode(&bytes).unwrap().metadata, MetadataReport::default());
    }
}
