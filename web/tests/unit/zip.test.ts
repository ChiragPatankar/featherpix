import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildZip, uniqueNames } from "../../src/lib/zip";

describe("uniqueNames", () => {
  it("numbers duplicates before the extension, ignoring case", () => {
    expect(uniqueNames(["a.webp", "A.webp", "a.webp", "b.jpg"])).toEqual([
      "a.webp",
      "A (2).webp",
      "a (3).webp",
      "b.jpg",
    ]);
  });
  it("does not collide with a name that already looks numbered", () => {
    expect(uniqueNames(["a (2).png", "a.png", "a.png"])).toEqual([
      "a (2).png",
      "a.png",
      "a (3).png",
    ]);
  });
  it("neutralizes path tricks", () => {
    expect(uniqueNames(["../../evil.png", "dir\\x.png", "..."])).toEqual([
      "_.._evil.png",
      "dir_x.png",
      "image",
    ]);
  });
});

describe("buildZip", () => {
  it("creates an archive that unzips to the same bytes", async () => {
    const zip = await buildZip([
      { name: "one.webp", blob: new Blob([new Uint8Array([1, 2, 3])]) },
      { name: "one.webp", blob: new Blob([new Uint8Array([4, 5])]) },
    ]);
    expect(zip.type).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["one.webp", "one (2).webp"]);
    expect([...(files["one (2).webp"] ?? [])]).toEqual([4, 5]);
  });
});
