/**
 * Integration tests against the REAL compiled WebAssembly module (run
 * `npm run build:wasm` first). Native `cargo test` can't catch WASM-only
 * problems, e.g. code that panics on wasm32 because there's no OS clock.
 */
import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import init, {
  compress,
  coreVersion,
  decodeToRgba,
  encodeWebpRgba,
} from "../../src/wasm/featherpix_core.js";

const fixture = async (name: string) =>
  new Uint8Array(await readFile(new URL(`../fixtures/${name}`, import.meta.url)));

beforeAll(async () => {
  // In the browser, init() fetches the .wasm by URL. In Node we hand it bytes.
  const wasm = await readFile(new URL("../../src/wasm/featherpix_core_bg.wasm", import.meta.url));
  await init({ module_or_path: wasm });
});

describe("featherpix-core (wasm)", () => {
  it("reports its version", () => {
    expect(coreVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each([
    ["photo.jpg", "webp", "image/webp", [0x52, 0x49, 0x46, 0x46]], // "RIFF"
    ["photo.jpg", "jpeg", "image/jpeg", [0xff, 0xd8, 0xff]],
    ["transparent.png", "png", "image/png", [0x89, 0x50, 0x4e, 0x47]],
    ["photo.webp", "jpeg", "image/jpeg", [0xff, 0xd8, 0xff]],
  ])("converts %s to %s", async (file, format, mime, magic) => {
    const input = await fixture(file);
    const result = compress(input, format, 75);
    try {
      expect(result.mimeType).toBe(mime);
      expect(result.width).toBeGreaterThan(0);
      const bytes = result.takeBytes();
      expect([...bytes.subarray(0, magic.length)]).toEqual(magic);
      expect(result.takeBytes()).toHaveLength(0); // ownership moved out
    } finally {
      result.free(); // release the Rust-side struct
    }
  });

  it("makes the photo smaller as WebP", async () => {
    const input = await fixture("photo.jpg");
    const result = compress(input, "webp", 75);
    expect(result.takeBytes().length).toBeLessThan(input.length);
    result.free();
  });

  it("throws friendly errors", async () => {
    expect(() => compress(new Uint8Array(), "webp", 75)).toThrow("This file is empty.");
    expect(() => compress(Uint8Array.from([1, 2, 3, 4]), "webp", 75)).toThrow(/isn't supported/);
    const corrupt = await fixture("corrupt.png");
    expect(() => compress(corrupt, "webp", 75)).toThrow(/PNG file couldn't be read/);
    const ok = await fixture("photo.jpg");
    expect(() => compress(ok, "gif", 75)).toThrow(/Unknown output format "gif"/);
  });

  it("clamps out-of-range quality instead of wrapping", async () => {
    const input = await fixture("photo.jpg");
    const q100 = compress(input, "jpeg", 100);
    const q300 = compress(input, "jpeg", 300); // would wrap to 44 as a u8
    expect(q300.takeBytes().length).toBe(q100.takeBytes().length);
    q100.free();
    q300.free();
  });

  it("keeps working after an error (no corrupted state)", async () => {
    expect(() => compress(new Uint8Array([0]), "png", 75)).toThrow();
    const result = compress(await fixture("transparent.png"), "png", 75);
    expect(result.width).toBe(200);
    result.free();
  });

  it("downsizes while keeping the aspect ratio", async () => {
    const result = compress(await fixture("photo.jpg"), "jpeg", 75, 320, null);
    expect([result.width, result.height]).toEqual([320, 240]);
    expect([result.originalWidth, result.originalHeight]).toEqual([640, 480]);
    result.free();
    const decoded = decodeToRgba(await fixture("photo.jpg"), null, 120);
    expect([decoded.width, decoded.height]).toEqual([160, 120]);
    decoded.free();
  });

  it("reports which metadata it removed", async () => {
    const plain = compress(await fixture("photo.jpg"), "webp", 75);
    expect(plain.removedMetadata).toBe(0);
    plain.free();
    const tagged = compress(await fixture("gps-photo.jpg"), "jpeg", 75);
    expect(tagged.removedMetadata).toBe(1 | 2 | 4); // any + GPS + camera
    const output = tagged.takeBytes();
    tagged.free();
    // And the output really is clean: re-compressing it finds nothing.
    const again = compress(output, "jpeg", 75);
    expect(again.removedMetadata).toBe(0);
    again.free();
  });

  it("decodes to RGBA pixels for the browser encoder", async () => {
    const decoded = decodeToRgba(await fixture("transparent.png"));
    try {
      expect([decoded.width, decoded.height, decoded.inputFormat]).toEqual([200, 200, "PNG"]);
      const pixels = decoded.takePixels();
      expect(pixels).toHaveLength(200 * 200 * 4);
      expect(pixels[3]).toBe(0); // corner of the soft circle is transparent
    } finally {
      decoded.free();
    }
  });

  it("encodes RGBA pixels as WebP in Rust (fallback path)", () => {
    const pixels = new Uint8Array(16 * 16 * 4).fill(200);
    const webp = encodeWebpRgba(pixels, 16, 16, 75);
    expect(new TextDecoder().decode(webp.subarray(8, 12))).toBe("WEBP");
    expect(() => encodeWebpRgba(pixels, 17, 16, 75)).toThrow(/WebP file/);
  });
});
