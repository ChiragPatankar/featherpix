//! Compression options shared by the Rust API and the WASM bindings.

use std::str::FromStr;

use crate::Error;

/// An image format Featherpix can write.
///
/// `Copy` means values are duplicated bit-for-bit on assignment instead of
/// being *moved*, which is cheap and convenient for a small enum like this:
/// you can pass an `OutputFormat` to a function and keep using it afterwards.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum OutputFormat {
    /// JPEG: lossy, no transparency. Best for photos.
    Jpeg,
    /// PNG: lossless, keeps transparency. Best for screenshots and graphics.
    Png,
    /// WebP: lossy here, keeps transparency. Usually the smallest.
    WebP,
}

impl OutputFormat {
    /// All formats, in the order the UI shows them.
    pub const ALL: [OutputFormat; 3] = [OutputFormat::Jpeg, OutputFormat::Png, OutputFormat::WebP];

    /// The conventional file extension, without a dot (`"jpg"`, `"png"`, `"webp"`).
    pub const fn extension(self) -> &'static str {
        match self {
            OutputFormat::Jpeg => "jpg",
            OutputFormat::Png => "png",
            OutputFormat::WebP => "webp",
        }
    }

    /// The MIME type, used by the browser to label the downloaded `Blob`.
    pub const fn mime_type(self) -> &'static str {
        match self {
            OutputFormat::Jpeg => "image/jpeg",
            OutputFormat::Png => "image/png",
            OutputFormat::WebP => "image/webp",
        }
    }

    /// A human-readable name for messages (`"JPEG"`, `"PNG"`, `"WebP"`).
    pub const fn name(self) -> &'static str {
        match self {
            OutputFormat::Jpeg => "JPEG",
            OutputFormat::Png => "PNG",
            OutputFormat::WebP => "WebP",
        }
    }

    /// The Rust library that encodes this format (shown in the UI for transparency).
    pub const fn rust_encoder(self) -> &'static str {
        match self {
            OutputFormat::Jpeg => "jpeg-encoder (Rust)",
            OutputFormat::Png => "oxipng (Rust)",
            OutputFormat::WebP => "image-webp (Rust)",
        }
    }

    /// Whether the `quality` option has any effect for this format.
    pub const fn is_lossy(self) -> bool {
        !matches!(self, OutputFormat::Png)
    }
}

/// Parses `"jpeg"`, `"jpg"`, `"png"` or `"webp"` (case-insensitive).
///
/// Implementing the standard `FromStr` trait is what makes
/// `"webp".parse::<OutputFormat>()` work.
impl FromStr for OutputFormat {
    type Err = Error;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.to_ascii_lowercase().as_str() {
            "jpeg" | "jpg" => Ok(OutputFormat::Jpeg),
            "png" => Ok(OutputFormat::Png),
            "webp" => Ok(OutputFormat::WebP),
            _ => Err(Error::UnknownOutputFormat(s.to_owned())),
        }
    }
}

/// Settings for one compression job.
///
/// The fields are private so the only way to build `Options` is through
/// [`Options::new`], which guarantees `quality` is always within `1..=100`.
/// This "make invalid states unrepresentable" pattern means the encoders never
/// need to re-validate their input.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    format: OutputFormat,
    quality: u8,
    max_width: Option<u32>,
    max_height: Option<u32>,
}

impl Options {
    /// The default quality: a good balance of size and visual quality for photos.
    pub const DEFAULT_QUALITY: u8 = 75;

    /// Creates options. `quality` is clamped to `1..=100`.
    pub fn new(format: OutputFormat, quality: u8) -> Self {
        Self {
            format,
            quality: quality.clamp(1, 100),
            max_width: None,
            max_height: None,
        }
    }

    /// Returns these options with a maximum output size (keeps aspect ratio,
    /// never upscales). `None` or `0` means no limit on that side.
    ///
    /// This is the *builder* pattern: `self` is taken by value and returned,
    /// so calls chain: `Options::new(f, 80).with_max_size(Some(1920), None)`.
    #[must_use]
    pub fn with_max_size(mut self, max_width: Option<u32>, max_height: Option<u32>) -> Self {
        self.max_width = max_width.filter(|&w| w > 0);
        self.max_height = max_height.filter(|&h| h > 0);
        self
    }

    /// The output format.
    pub fn format(&self) -> OutputFormat {
        self.format
    }

    /// The quality, always in `1..=100`. Ignored for lossless formats.
    pub fn quality(&self) -> u8 {
        self.quality
    }

    /// The maximum output width, if any.
    pub fn max_width(&self) -> Option<u32> {
        self.max_width
    }

    /// The maximum output height, if any.
    pub fn max_height(&self) -> Option<u32> {
        self.max_height
    }
}

impl Default for Options {
    fn default() -> Self {
        Self::new(OutputFormat::WebP, Self::DEFAULT_QUALITY)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_format_names_case_insensitively() {
        assert_eq!("jpeg".parse::<OutputFormat>(), Ok(OutputFormat::Jpeg));
        assert_eq!("JPG".parse::<OutputFormat>(), Ok(OutputFormat::Jpeg));
        assert_eq!("Png".parse::<OutputFormat>(), Ok(OutputFormat::Png));
        assert_eq!("webp".parse::<OutputFormat>(), Ok(OutputFormat::WebP));
    }

    #[test]
    fn rejects_unknown_format() {
        assert_eq!(
            "gif".parse::<OutputFormat>(),
            Err(Error::UnknownOutputFormat("gif".into()))
        );
    }

    #[test]
    fn quality_is_clamped() {
        assert_eq!(Options::new(OutputFormat::Jpeg, 0).quality(), 1);
        assert_eq!(Options::new(OutputFormat::Jpeg, 255).quality(), 100);
        assert_eq!(Options::new(OutputFormat::Jpeg, 80).quality(), 80);
    }

    #[test]
    fn zero_max_size_means_no_limit() {
        let o = Options::new(OutputFormat::Png, 75).with_max_size(Some(0), Some(500));
        assert_eq!((o.max_width(), o.max_height()), (None, Some(500)));
    }

    #[test]
    fn format_metadata_is_consistent() {
        for f in OutputFormat::ALL {
            assert!(f.mime_type().ends_with(if f == OutputFormat::Jpeg {
                "jpeg"
            } else {
                f.extension()
            }));
        }
        assert!(!OutputFormat::Png.is_lossy());
        assert!(OutputFormat::Jpeg.is_lossy() && OutputFormat::WebP.is_lossy());
    }
}
