import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, WARN_FILE_BYTES, checkFile } from "../../src/lib/validate";

describe("checkFile", () => {
  it("accepts supported images", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      expect(checkFile({ size: 1000, type })).toEqual({ ok: true });
    }
  });
  it("lets files with an unknown MIME type through to the engine", () => {
    expect(checkFile({ size: 1000, type: "" }).ok).toBe(true);
  });
  it("rejects known unsupported types", () => {
    expect(checkFile({ size: 1000, type: "image/gif" })).toMatchObject({ ok: false });
    expect(checkFile({ size: 1000, type: "application/pdf" })).toMatchObject({ ok: false });
  });
  it("rejects empty and oversized files", () => {
    expect(checkFile({ size: 0, type: "image/png" })).toMatchObject({ ok: false });
    expect(checkFile({ size: MAX_FILE_BYTES + 1, type: "image/png" })).toMatchObject({
      ok: false,
    });
  });
  it("warns about large files", () => {
    const result = checkFile({ size: WARN_FILE_BYTES + 1, type: "image/jpeg" });
    expect(result.ok && result.warning).toMatch(/Large file/);
  });
});
