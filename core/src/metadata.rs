//! Detecting privacy-sensitive metadata in the input.
//!
//! Featherpix always drops metadata: decoding to pixels and re-encoding keeps
//! only the pixels. This module looks at what was there *before* so the UI can
//! tell users concretely what was removed ("GPS location, camera, date").

/// Which kinds of metadata the input contained. All of it is removed.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MetadataReport {
    /// Any EXIF or XMP block at all.
    pub any: bool,
    /// GPS coordinates (latitude/longitude): where the photo was taken.
    pub gps: bool,
    /// Camera or phone make/model.
    pub camera: bool,
    /// When the photo was taken.
    pub date: bool,
}

impl MetadataReport {
    /// Builds a report from the raw EXIF and XMP blocks a decoder returned.
    pub fn from_blocks(exif: Option<&[u8]>, xmp: Option<&[u8]>) -> Self {
        let mut report = exif.map(scan_exif).unwrap_or_default();
        if let Some(xmp) = xmp {
            // XMP is XML. A substring check is enough to know a field exists.
            let has = |needle: &[u8]| xmp.windows(needle.len()).any(|w| w == needle);
            report.any = true;
            report.gps |= has(b"GPSLatitude") || has(b"GPSLongitude");
            report.camera |= has(b"tiff:Model") || has(b"tiff:Make");
            report.date |= has(b"DateTimeOriginal") || has(b"xmp:CreateDate");
        }
        report
    }
}

// EXIF tag numbers we care about (from the EXIF 2.3 / TIFF 6.0 specs).
const TAG_MAKE: u16 = 0x010F;
const TAG_MODEL: u16 = 0x0110;
const TAG_DATE_TIME: u16 = 0x0132;
const TAG_EXIF_IFD: u16 = 0x8769;
const TAG_GPS_IFD: u16 = 0x8825;
const TAG_DATE_TIME_ORIGINAL: u16 = 0x9003;
const TAG_GPS_LATITUDE: u16 = 0x0002;
const TAG_GPS_LONGITUDE: u16 = 0x0004;

/// Scans an EXIF block (a TIFF structure) for GPS, camera and date tags.
///
/// The input comes from untrusted files, so every read is bounds-checked with
/// `get()` and returns `None` instead of panicking. A malformed block simply
/// reports what could be read.
fn scan_exif(data: &[u8]) -> MetadataReport {
    let mut report = MetadataReport {
        any: true,
        ..MetadataReport::default()
    };
    // JPEG APP1 segments start with "Exif\0\0"; PNG/WebP chunks usually don't.
    let tiff = data.strip_prefix(b"Exif\0\0").unwrap_or(data);
    let Some(reader) = TiffReader::new(tiff) else {
        return report;
    };
    let Some(ifd0) = reader.u32(4).and_then(|o| reader.entries(o)) else {
        return report;
    };

    for &(tag, value) in &ifd0 {
        match tag {
            TAG_MAKE | TAG_MODEL => report.camera = true,
            TAG_DATE_TIME => report.date = true,
            TAG_EXIF_IFD => {
                // Pointer to the "Exif" sub-directory, where the capture date lives.
                if let Some(sub) = reader.entries(value) {
                    report.date |= sub.iter().any(|&(t, _)| t == TAG_DATE_TIME_ORIGINAL);
                }
            }
            TAG_GPS_IFD => {
                // Some cameras write an empty GPS directory; only count real coordinates.
                if let Some(gps) = reader.entries(value) {
                    report.gps = gps
                        .iter()
                        .any(|&(t, _)| t == TAG_GPS_LATITUDE || t == TAG_GPS_LONGITUDE);
                }
            }
            _ => {}
        }
    }
    report
}

/// Minimal, panic-free reader for TIFF directories.
struct TiffReader<'a> {
    data: &'a [u8],
    big_endian: bool,
}

impl<'a> TiffReader<'a> {
    /// `'a` is a *lifetime*: it says the reader borrows `data` and cannot
    /// outlive it. The compiler enforces that the bytes stay alive (and
    /// unchanged) for as long as the reader exists.
    fn new(data: &'a [u8]) -> Option<Self> {
        let big_endian = match data.get(0..2)? {
            b"MM" => true,  // Motorola byte order
            b"II" => false, // Intel byte order
            _ => return None,
        };
        Some(Self { data, big_endian })
    }

    fn u16(&self, offset: usize) -> Option<u16> {
        let bytes: [u8; 2] = self
            .data
            .get(offset..offset.checked_add(2)?)?
            .try_into()
            .ok()?;
        Some(if self.big_endian {
            u16::from_be_bytes(bytes)
        } else {
            u16::from_le_bytes(bytes)
        })
    }

    fn u32(&self, offset: usize) -> Option<u32> {
        let bytes: [u8; 4] = self
            .data
            .get(offset..offset.checked_add(4)?)?
            .try_into()
            .ok()?;
        Some(if self.big_endian {
            u32::from_be_bytes(bytes)
        } else {
            u32::from_le_bytes(bytes)
        })
    }

    /// Reads a directory: a count, then 12-byte entries of
    /// (tag u16, type u16, count u32, value-or-offset u32).
    /// Returns (tag, value-or-offset) pairs.
    fn entries(&self, offset: u32) -> Option<Vec<(u16, u32)>> {
        let offset = usize::try_from(offset).ok()?;
        let count = usize::from(self.u16(offset)?);
        (0..count)
            .map(|i| {
                let entry = offset.checked_add(2)?.checked_add(i.checked_mul(12)?)?;
                Some((self.u16(entry)?, self.u32(entry.checked_add(8)?)?))
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a big- or little-endian TIFF block with the given IFD0 tags and,
    /// optionally, a GPS sub-directory with the given tags.
    fn tiff(big_endian: bool, ifd0: &[u16], gps: Option<&[u16]>) -> Vec<u8> {
        let u16b = |v: u16| {
            if big_endian {
                v.to_be_bytes()
            } else {
                v.to_le_bytes()
            }
        };
        let u32b = |v: u32| {
            if big_endian {
                v.to_be_bytes()
            } else {
                v.to_le_bytes()
            }
        };
        let mut out = if big_endian {
            b"MM".to_vec()
        } else {
            b"II".to_vec()
        };
        out.extend_from_slice(&u16b(42));
        out.extend_from_slice(&u32b(8));
        let n = ifd0.len() + usize::from(gps.is_some());
        let gps_offset = (8 + 2 + n * 12 + 4) as u32;
        out.extend_from_slice(&u16b(n as u16));
        for &tag in ifd0 {
            out.extend_from_slice(&u16b(tag));
            out.extend_from_slice(&u16b(3)); // SHORT
            out.extend_from_slice(&u32b(1));
            out.extend_from_slice(&u32b(0));
        }
        if gps.is_some() {
            out.extend_from_slice(&u16b(TAG_GPS_IFD));
            out.extend_from_slice(&u16b(4)); // LONG
            out.extend_from_slice(&u32b(1));
            out.extend_from_slice(&u32b(gps_offset));
        }
        out.extend_from_slice(&u32b(0)); // no next IFD
        if let Some(tags) = gps {
            out.extend_from_slice(&u16b(tags.len() as u16));
            for &tag in tags {
                out.extend_from_slice(&u16b(tag));
                out.extend_from_slice(&u16b(5));
                out.extend_from_slice(&u32b(3));
                out.extend_from_slice(&u32b(0));
            }
            out.extend_from_slice(&u32b(0));
        }
        out
    }

    #[test]
    fn no_metadata_reports_nothing() {
        assert_eq!(
            MetadataReport::from_blocks(None, None),
            MetadataReport::default()
        );
    }

    #[test]
    fn detects_gps_camera_and_date_in_both_byte_orders() {
        for big_endian in [true, false] {
            let exif = tiff(
                big_endian,
                &[TAG_MAKE, TAG_DATE_TIME],
                Some(&[TAG_GPS_LATITUDE, TAG_GPS_LONGITUDE]),
            );
            let report = MetadataReport::from_blocks(Some(&exif), None);
            assert_eq!(
                report,
                MetadataReport {
                    any: true,
                    gps: true,
                    camera: true,
                    date: true
                },
                "big_endian={big_endian}"
            );
        }
    }

    #[test]
    fn handles_the_jpeg_exif_prefix() {
        let mut exif = b"Exif\0\0".to_vec();
        exif.extend(tiff(true, &[TAG_MODEL], None));
        assert!(MetadataReport::from_blocks(Some(&exif), None).camera);
    }

    #[test]
    fn empty_gps_directory_is_not_a_location() {
        let exif = tiff(true, &[], Some(&[0x0000])); // only GPSVersionID
        let report = MetadataReport::from_blocks(Some(&exif), None);
        assert!(report.any && !report.gps);
    }

    #[test]
    fn reads_xmp() {
        let xmp =
            br#"<x:xmpmeta><rdf:Description exif:GPSLatitude="52,1N" tiff:Model="X"/></x:xmpmeta>"#;
        let report = MetadataReport::from_blocks(None, Some(xmp));
        assert!(report.any && report.gps && report.camera && !report.date);
    }

    #[test]
    fn never_panics_on_malformed_or_truncated_exif() {
        let full = tiff(false, &[TAG_MAKE, TAG_EXIF_IFD], Some(&[TAG_GPS_LATITUDE]));
        for len in 0..full.len() {
            let _ = MetadataReport::from_blocks(Some(&full[..len]), None);
        }
        // Offsets pointing far outside the block, or wrapping around.
        let mut evil = tiff(true, &[], Some(&[TAG_GPS_LATITUDE]));
        let n = evil.len();
        evil[n - 20..n - 16].copy_from_slice(&u32::MAX.to_be_bytes());
        let _ = MetadataReport::from_blocks(Some(&evil), None);
        let _ = MetadataReport::from_blocks(Some(b"MM\0*\xff\xff\xff\xff"), None);
    }
}
