//! Encoding decoded pixels into the requested output format.

mod jpeg;
mod png;
mod webp;

use image::DynamicImage;

use crate::{Error, Options, OutputFormat};

pub use jpeg::MAX_DIMENSION as JPEG_MAX_DIMENSION;
pub use webp::{MAX_DIMENSION as WEBP_MAX_DIMENSION, encode_rgba as encode_webp_rgba};

/// Encodes `image` according to `options`.
///
/// Note that `image` is taken **by value**: the caller *moves* ownership of the
/// pixel buffer into this function. That lets encoders convert it in place
/// (e.g. `into_rgb8()` reuses the buffer when it's already RGB) instead of
/// copying potentially hundreds of megabytes. After the call, the caller can no
/// longer use `image`; the compiler enforces this.
pub fn encode(image: DynamicImage, options: &Options) -> Result<Vec<u8>, Error> {
    match options.format() {
        OutputFormat::Jpeg => jpeg::encode(image, options.quality()),
        OutputFormat::WebP => webp::encode(image, options.quality()),
        OutputFormat::Png => png::encode(image),
    }
}

/// Returns an error if either side exceeds `max` for `format`.
fn check_dimensions(image: &DynamicImage, format: OutputFormat, max: u32) -> Result<(), Error> {
    if image.width() > max || image.height() > max {
        Err(Error::DimensionsTooLargeForFormat { format, max })
    } else {
        Ok(())
    }
}

fn encode_error(format: OutputFormat, error: impl std::fmt::Display) -> Error {
    Error::Encode {
        format,
        detail: error.to_string(),
    }
}
