import { describe, expect, it } from "vitest";
import { describeRemovedMetadata, metadataFromBits } from "../../src/lib/metadata";

describe("metadataFromBits", () => {
  it("unpacks each flag", () => {
    expect(metadataFromBits(0)).toEqual({ any: false, gps: false, camera: false, date: false });
    expect(metadataFromBits(1 | 2 | 8)).toEqual({
      any: true,
      gps: true,
      camera: false,
      date: true,
    });
  });
});

describe("describeRemovedMetadata", () => {
  it("returns null when there was nothing", () => {
    expect(describeRemovedMetadata(metadataFromBits(0))).toBeNull();
  });
  it("is generic for metadata without sensitive fields", () => {
    expect(describeRemovedMetadata(metadataFromBits(1))).toBe("Removed hidden metadata.");
  });
  it("lists what was found in plain English", () => {
    expect(describeRemovedMetadata(metadataFromBits(1 | 2))).toBe("Removed GPS location.");
    expect(describeRemovedMetadata(metadataFromBits(1 | 2 | 4))).toBe(
      "Removed GPS location and camera details.",
    );
    expect(describeRemovedMetadata(metadataFromBits(15))).toBe(
      "Removed GPS location, camera details and date taken.",
    );
  });
});
