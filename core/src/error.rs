//! The error type for everything that can go wrong in Featherpix.

use std::fmt;

use crate::{InputFormat, OutputFormat};

/// Everything that can go wrong while compressing an image.
///
/// The `Display` implementation produces short, friendly sentences that the
/// UI shows as-is. Technical details are kept in fields (visible via `Debug`)
/// for developers.
///
/// `#[non_exhaustive]` tells other crates that new variants may be added later,
/// so they must include a catch-all `_` arm when matching.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Error {
    /// The input contained zero bytes.
    EmptyInput,
    /// The input isn't a PNG, JPEG or WebP file.
    UnsupportedInput,
    /// The input looked like a supported format but couldn't be decoded.
    CorruptInput {
        /// The format detected from the file's magic bytes.
        format: InputFormat,
        /// The decoder's own error message.
        detail: String,
    },
    /// The image has more pixels than we allow (protects the browser's memory).
    TooLarge {
        /// Image width in pixels.
        width: u32,
        /// Image height in pixels.
        height: u32,
        /// The configured pixel limit.
        max_pixels: u64,
    },
    /// The decoder needed more memory than the configured allocation limit.
    ExceedsMemoryLimit,
    /// The image is too wide or tall for the chosen output format.
    DimensionsTooLargeForFormat {
        /// The requested output format.
        format: OutputFormat,
        /// The largest width/height that format supports.
        max: u32,
    },
    /// An output format name that isn't `jpeg`, `png` or `webp`.
    UnknownOutputFormat(String),
    /// The encoder failed unexpectedly.
    Encode {
        /// The requested output format.
        format: OutputFormat,
        /// The encoder's own error message.
        detail: String,
    },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::EmptyInput => write!(f, "This file is empty."),
            Error::UnsupportedInput => write!(
                f,
                "This file type isn't supported. Featherpix accepts PNG, JPEG and WebP images."
            ),
            Error::CorruptInput { format, .. } => write!(
                f,
                "This {} file couldn't be read. It may be corrupted or incomplete.",
                format.name()
            ),
            Error::TooLarge {
                width,
                height,
                max_pixels,
            } => write!(
                f,
                "This image is {width}×{height} pixels ({:.0} megapixels). The limit is {:.0} \
                 megapixels, so your browser doesn't run out of memory.",
                (u64::from(*width) * u64::from(*height)) as f64 / 1e6,
                *max_pixels as f64 / 1e6
            ),
            Error::ExceedsMemoryLimit => write!(
                f,
                "This image needs too much memory to process in the browser."
            ),
            Error::DimensionsTooLargeForFormat { format, max } => write!(
                f,
                "{} images can be at most {max} pixels wide or tall. Please choose another format.",
                format.name()
            ),
            Error::UnknownOutputFormat(name) => write!(
                f,
                "Unknown output format \"{name}\". Use jpeg, png or webp."
            ),
            Error::Encode { format, .. } => write!(
                f,
                "Something went wrong while creating the {} file.",
                format.name()
            ),
        }
    }
}

// Implementing the standard `Error` trait lets our type work with `?` in code
// that returns `Box<dyn std::error::Error>` and with error-reporting libraries.
impl std::error::Error for Error {}
