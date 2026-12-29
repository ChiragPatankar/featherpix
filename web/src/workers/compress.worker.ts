/**
 * The compression worker: runs the Rust/WASM engine off the main thread.
 *
 * JavaScript in a page runs on one main thread, which also handles input,
 * layout and painting. Compressing a 12-megapixel photo can take seconds; done
 * on the main thread, the page would freeze for that long. A Web Worker is a
 * separate thread with its own event loop, so the UI stays responsive.
 */
import { metadataFromBits } from "../lib/metadata";
import init, { compress, decodeToRgba, encodeWebpRgba } from "../wasm/featherpix_core.js";
import type {
  CompressOptions,
  CompressRequest,
  CompressSuccess,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";

/**
 * The parts of the worker global scope we use.
 *
 * Our tsconfig uses the DOM type library, where `self` is a `Window`. The
 * WebWorker library describes `self` correctly but conflicts with DOM when both
 * are loaded, so we describe just the two members we need.
 */
interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

/** What an encoding path produces; the handler adds `type`, `id` and timing. */
type Encoded = Omit<CompressSuccess, "type" | "id" | "durationMs">;

let engine: Promise<unknown> | null = null;

/**
 * Loads the WASM engine on first use and caches the promise.
 *
 * `init()` downloads, compiles and instantiates the `.wasm` file. Caching the
 * *promise* (not the result) means concurrent first requests share one load.
 */
function loadEngine(): Promise<unknown> {
  engine ??= init().catch((error: unknown) => {
    engine = null; // let the next request retry, e.g. after a network blip
    throw error;
  });
  return engine;
}

scope.onmessage = (event) => {
  const request = event.data;
  // A switch over the discriminant: TypeScript narrows `request` in each case.
  switch (request.type) {
    case "warmup":
      // Errors are reported to the first real job, which retries the load.
      loadEngine().catch(() => undefined);
      break;
    case "compress":
      void handleCompress(request);
      break;
  }
};

/** Compresses one image and posts back either a result or an error. */
async function handleCompress({ id, input, options }: CompressRequest): Promise<void> {
  try {
    await loadEngine();
  } catch (error) {
    console.error("Featherpix: failed to load the WASM engine", error);
    scope.postMessage({
      type: "error",
      id,
      message: "Couldn't load the compression engine. Check your connection and try again.",
      fatal: false,
    });
    return;
  }

  try {
    const start = performance.now();
    const bytes = new Uint8Array(input);
    const encoded =
      options.format === "webp"
        ? await compressToWebp(bytes, options)
        : compressInRust(bytes, options);
    const durationMs = performance.now() - start;
    scope.postMessage({ type: "result", id, durationMs, ...encoded }, [encoded.output]);
  } catch (error) {
    // A RuntimeError means the WASM code trapped (a Rust panic, or memory
    // exhausted). Its memory may be inconsistent, so the instance is dead.
    const fatal = error instanceof WebAssembly.RuntimeError;
    if (fatal) console.error("Featherpix: the WASM engine crashed", error);
    scope.postMessage({
      type: "error",
      id,
      message: fatal
        ? "The compression engine ran out of memory or crashed on this image."
        : error instanceof Error
          ? error.message // friendly text produced by the Rust Error type
          : String(error),
      fatal,
    });
  }
}

/** JPEG and PNG: decode and encode entirely in Rust. */
function compressInRust(input: Uint8Array, options: CompressOptions): Encoded {
  const result = compress(
    input,
    options.format,
    options.quality,
    options.maxWidth,
    options.maxHeight,
  );
  try {
    return {
      // takeBytes() returns a fresh Uint8Array that owns its whole buffer, so
      // the buffer can be transferred to the main thread without copying.
      output: result.takeBytes().buffer as ArrayBuffer,
      mimeType: result.mimeType,
      extension: result.extension,
      inputFormat: result.inputFormat,
      width: result.width,
      height: result.height,
      originalWidth: result.originalWidth,
      originalHeight: result.originalHeight,
      removedMetadata: metadataFromBits(result.removedMetadata),
      encoder: result.encoder,
    };
  } finally {
    result.free(); // free the Rust struct living in WASM memory
  }
}

/**
 * WebP: decode in Rust, encode with the browser's libwebp when available.
 *
 * We measured the pure-Rust `image-webp` lossy encoder against libwebp (which
 * Chromium and Firefox use for canvas encoding): at the same file size libwebp
 * scored 4–6 dB higher PSNR and was visibly sharper. So Rust still does
 * detection, limits and EXIF rotation, and libwebp does the encoding. Browsers
 * that can't encode WebP fall back to the Rust encoder on the same pixels.
 */
async function compressToWebp(input: Uint8Array, options: CompressOptions): Promise<Encoded> {
  const decoded = decodeToRgba(input, options.maxWidth, options.maxHeight);
  let pixels: Uint8Array;
  let width: number;
  let height: number;
  let originalWidth: number;
  let originalHeight: number;
  let inputFormat: string;
  let metadataBits: number;
  try {
    ({ width, height, originalWidth, originalHeight, inputFormat } = decoded);
    metadataBits = decoded.removedMetadata;
    pixels = decoded.takePixels();
  } finally {
    decoded.free();
  }

  const common = {
    mimeType: "image/webp",
    extension: "webp",
    inputFormat,
    width,
    height,
    originalWidth,
    originalHeight,
    removedMetadata: metadataFromBits(metadataBits),
  };
  const native = await encodeWebpWithCanvas(pixels, width, height, options.quality);
  if (native) return { ...common, output: native, encoder: "libwebp (your browser)" };

  const output = encodeWebpRgba(pixels, width, height, options.quality);
  return { ...common, output: output.buffer as ArrayBuffer, encoder: "image-webp (Rust)" };
}

/** Whether this browser's canvas can encode WebP; `null` until first tried. */
let canvasWebpSupported: boolean | null = null;

/**
 * Encodes RGBA pixels to WebP with `OffscreenCanvas`, or returns `null` if the
 * browser can't (no OffscreenCanvas, image too large for a canvas, or a canvas
 * that silently returns PNG instead, as Safari has historically done).
 *
 * Detecting the feature by checking the result's type, rather than sniffing
 * the user agent, keeps this correct as browsers change.
 *
 * Caveat: canvases store premultiplied alpha, so colors of nearly transparent
 * pixels lose a little precision. Fully opaque pixels are unaffected.
 */
async function encodeWebpWithCanvas(
  pixels: Uint8Array,
  width: number,
  height: number,
  quality: number,
): Promise<ArrayBuffer | null> {
  if (canvasWebpSupported === false || typeof OffscreenCanvas === "undefined") return null;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) return null;
    // A Uint8ClampedArray *view* over the same memory: no copy.
    const view = new Uint8ClampedArray(
      pixels.buffer as ArrayBuffer,
      pixels.byteOffset,
      pixels.byteLength,
    );
    context.putImageData(new ImageData(view, width, height), 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: quality / 100 });
    canvasWebpSupported = blob.type === "image/webp";
    return canvasWebpSupported ? await blob.arrayBuffer() : null;
  } catch (error) {
    // e.g. the image exceeds the browser's canvas size limit. The Rust
    // fallback then either encodes it or reports a clear error.
    console.warn("Featherpix: canvas WebP encoding failed, using Rust fallback", error);
    return null;
  }
}
