/** Which privacy-sensitive metadata an input contained (Featherpix removes all of it). */
export interface MetadataReport {
  readonly any: boolean;
  readonly gps: boolean;
  readonly camera: boolean;
  readonly date: boolean;
}

/**
 * Unpacks the bit set returned by the Rust engine (`removedMetadata`):
 * 1 = any metadata, 2 = GPS location, 4 = camera make/model, 8 = date taken.
 */
export function metadataFromBits(bits: number): MetadataReport {
  return {
    any: (bits & 1) !== 0,
    gps: (bits & 2) !== 0,
    camera: (bits & 4) !== 0,
    date: (bits & 8) !== 0,
  };
}

/**
 * A short sentence for the UI, e.g. "Removed GPS location, camera details and
 * date taken." Returns null when the file had no metadata.
 */
export function describeRemovedMetadata(report: MetadataReport): string | null {
  if (!report.any) return null;
  const items = [
    report.gps && "GPS location",
    report.camera && "camera details",
    report.date && "date taken",
  ].filter((item): item is string => typeof item === "string");
  if (items.length === 0) return "Removed hidden metadata.";
  const list =
    items.length === 1
      ? items.join("")
      : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
  return `Removed ${list}.`;
}
