/**
 * The compression worker: runs the Rust/WASM engine off the main thread.
 *
 * JavaScript in a page runs on one main thread, which also handles input,
 * layout and painting. Compressing a 12-megapixel photo can take seconds; done
 * on the main thread, the page would freeze for that long. A Web Worker is a
 * separate thread with its own event loop, so the UI stays responsive.
 */
import init, { compress } from "../wasm/featherpix_core.js";
import type { CompressRequest, WorkerRequest, WorkerResponse } from "./protocol";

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

// There is only one request type today. If more are added to WorkerRequest,
// this becomes a `switch (event.data.type)` and TypeScript will check every case.
scope.onmessage = (event) => {
  void handleCompress(event.data);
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
    const result = compress(new Uint8Array(input), options.format, options.quality);
    const durationMs = performance.now() - start;
    try {
      // takeBytes() returns a fresh Uint8Array that owns its whole buffer, so
      // we can transfer that buffer to the main thread without copying.
      const output = result.takeBytes().buffer as ArrayBuffer;
      scope.postMessage(
        {
          type: "result",
          id,
          output,
          mimeType: result.mimeType,
          extension: result.extension,
          inputFormat: result.inputFormat,
          width: result.width,
          height: result.height,
          durationMs,
        },
        [output],
      );
    } finally {
      result.free(); // free the Rust struct living in WASM memory
    }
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
