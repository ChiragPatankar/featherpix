import type { MetadataReport } from "../lib/metadata";
import type { CompressOptions, WorkerRequest, WorkerResponse } from "./protocol";

/** A finished compression, ready to show and download. */
export interface CompressResult {
  readonly blob: Blob;
  readonly mimeType: string;
  readonly extension: string;
  readonly inputFormat: string;
  readonly width: number;
  readonly height: number;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly removedMetadata: MetadataReport;
  readonly encoder: string;
  readonly durationMs: number;
}

/** The minimal Worker surface the client relies on (lets tests use a fake). */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerRequest, transfer: Transferable[]): void;
  terminate(): void;
}

interface Pending {
  resolve(result: CompressResult): void;
  reject(error: Error): void;
}

function createCompressionWorker(): WorkerLike {
  // Vite recognizes this exact `new Worker(new URL(..., import.meta.url))`
  // pattern and bundles the worker file (and the WASM it imports) separately.
  return new Worker(new URL("./compress.worker.ts", import.meta.url), { type: "module" });
}

/**
 * Main-thread API for compressing images in a Web Worker.
 *
 * Workers only talk through `postMessage`, which is fire-and-forget. This class
 * turns that into `await compressor.compress(...)`: each request gets an `id`,
 * and the matching promise is stored until a response with that `id` arrives.
 *
 * The worker is created lazily on the first job, so the WASM engine isn't
 * downloaded until it's actually needed.
 */
export class Compressor {
  readonly #createWorker: () => WorkerLike;
  readonly #pending = new Map<number, Pending>();
  #worker: WorkerLike | null = null;
  #nextId = 1;

  constructor(createWorker: () => WorkerLike = createCompressionWorker) {
    this.#createWorker = createWorker;
  }

  /**
   * Compresses an image.
   *
   * **The `input` buffer is transferred to the worker** and becomes unusable
   * (detached, length 0) here, much like a value *moved* in Rust. Transferring
   * avoids copying a potentially large file between threads. Read the file
   * again (e.g. `await file.arrayBuffer()`) to compress it a second time.
   */
  compress(input: ArrayBuffer, options: CompressOptions): Promise<CompressResult> {
    const id = this.#nextId++;
    const worker = this.#getWorker();
    return new Promise<CompressResult>((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      worker.postMessage({ type: "compress", id, input, options }, [input]);
    });
  }

  /**
   * Starts the worker and loads the WASM engine without compressing anything,
   * so the first real job doesn't wait for the download and compilation.
   */
  warmUp(): void {
    this.#getWorker().postMessage({ type: "warmup" }, []);
  }

  /** Stops the worker and rejects any jobs still in flight. */
  dispose(): void {
    this.#reset(new Error("The compressor was stopped."));
  }

  #getWorker(): WorkerLike {
    if (this.#worker) return this.#worker;
    const worker = this.#createWorker();
    worker.onmessage = (event) => {
      this.#handleResponse(event.data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      console.error("Featherpix: worker error", event.message);
      this.#reset(new Error("The compression engine stopped unexpectedly. Please try again."));
    };
    this.#worker = worker;
    return worker;
  }

  #handleResponse(response: WorkerResponse): void {
    const pending = this.#pending.get(response.id);
    if (!pending) return;
    this.#pending.delete(response.id);

    switch (response.type) {
      case "result":
        pending.resolve({
          blob: new Blob([response.output], { type: response.mimeType }),
          mimeType: response.mimeType,
          extension: response.extension,
          inputFormat: response.inputFormat,
          width: response.width,
          height: response.height,
          originalWidth: response.originalWidth,
          originalHeight: response.originalHeight,
          removedMetadata: response.removedMetadata,
          encoder: response.encoder,
          durationMs: response.durationMs,
        });
        break;
      case "error":
        pending.reject(new Error(response.message));
        // A trapped WASM instance can't be trusted again: start fresh next time.
        if (response.fatal) this.#reset(new Error(response.message));
        break;
    }
  }

  #reset(reason: Error): void {
    this.#worker?.terminate();
    this.#worker = null;
    for (const pending of this.#pending.values()) pending.reject(reason);
    this.#pending.clear();
  }
}
