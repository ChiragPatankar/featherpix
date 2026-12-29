import { describe, expect, it } from "vitest";
import { outputFilename } from "../../src/lib/filename";

describe("outputFilename", () => {
  it("adds the suffix and new extension", () => {
    expect(outputFilename("photo.png", "webp", true)).toBe("photo.featherpix.webp");
  });
  it("can omit the suffix", () => {
    expect(outputFilename("photo.png", "webp", false)).toBe("photo.webp");
  });
  it("only replaces the last extension", () => {
    expect(outputFilename("my.holiday.photo.jpeg", "jpg", true)).toBe(
      "my.holiday.photo.featherpix.jpg",
    );
  });
  it("handles names without an extension", () => {
    expect(outputFilename("scan", "png", false)).toBe("scan.png");
  });
  it("treats a leading dot as part of the name", () => {
    expect(outputFilename(".hidden", "webp", false)).toBe(".hidden.webp");
  });
  it("falls back for empty names", () => {
    expect(outputFilename("  ", "jpg", true)).toBe("image.featherpix.jpg");
  });
});
