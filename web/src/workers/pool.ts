import { Compressor, type CompressResult } from "./client";
import type { CompressOptions } from "./protocol";

/** What the pool needs from a compressor (lets tests use a fake). */
export interface CompressorLike {
  compress(input: ArrayBuffer, options: CompressOptions): Promise<CompressResult>;
  warmUp(): void;
  dispose(): void;
}

/**
 * How many workers to use: one per spare CPU core, between 1 and 4.
 *
 * One core is left for the main thread (the UI). The cap of 4 is about memory:
 * every worker has its own WebAssembly memory, which can grow to hundreds of
 * megabytes for a large photo and is never returned to the browser.
 */
export function defaultPoolSize(
  hardwareConcurrency: number = navigator.hardwareConcurrency,
): number {
  const cores = Number.isFinite(hardwareConcurrency) ? hardwareConcurrency : 2;
  return Math.min(4, Math.max(1, cores - 1));
}

/** The error a cancelled job rejects with (same shape as `fetch` aborts). */
export function abortError(): DOMException {
  return new DOMException("The job was cancelled.", "AbortError");
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Optional per-job controls. */
export interface JobControls {
  /** Cancels the job (see the class docs). */
  readonly signal?: AbortSignal;
  /** Called when a worker picks the job up, e.g. to show "Compressing…". */
  readonly onStart?: () => void;
}

interface QueuedJob {
  readonly load: () => Promise<ArrayBuffer>;
  readonly options: CompressOptions;
  readonly signal: AbortSignal | undefined;
  readonly onStart: (() => void) | undefined;
  resolve(result: CompressResult): void;
  reject(error: unknown): void;
}

interface Slot {
  readonly compressor: CompressorLike;
  busy: boolean;
}

/**
 * Runs compression jobs on a fixed number of workers, in arrival order.
 *
 * * **Lazy input:** each job supplies a `load()` function, called only when a
 *   worker is free. Dropping 200 photos doesn't read 200 files into memory.
 * * **Lazy workers:** `Compressor` starts its worker on first use, so a
 *   single file only ever spins up one worker.
 * * **Cancellation:** pass an `AbortSignal`. Queued jobs are dropped without
 *   being read; a job already running can't be interrupted (WASM calls are
 *   synchronous inside the worker), so its result is discarded instead.
 */
export class CompressorPool {
  readonly #slots: Slot[];
  readonly #queue: QueuedJob[] = [];

  constructor(
    size: number = defaultPoolSize(),
    createCompressor: () => CompressorLike = () => new Compressor(),
  ) {
    this.#slots = Array.from({ length: Math.max(1, size) }, () => ({
      compressor: createCompressor(),
      busy: false,
    }));
  }

  get size(): number {
    return this.#slots.length;
  }

  /** Queues a job; resolves with its result or rejects (AbortError if cancelled). */
  compress(
    load: () => Promise<ArrayBuffer>,
    options: CompressOptions,
    { signal, onStart }: JobControls = {},
  ): Promise<CompressResult> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise<CompressResult>((resolve, reject) => {
      const job: QueuedJob = { load, options, signal, onStart, resolve, reject };
      this.#queue.push(job);
      signal?.addEventListener(
        "abort",
        () => {
          const index = this.#queue.indexOf(job);
          if (index !== -1) {
            this.#queue.splice(index, 1); // still waiting: drop it now
            reject(abortError());
          }
        },
        { once: true },
      );
      this.#pump();
    });
  }

  /**
   * Warms up the first worker only. Single-file use needs just one, and other
   * workers start (and compile from the browser's cache) when a batch needs them.
   */
  warmUp(): void {
    this.#slots[0]?.compressor.warmUp();
  }

  /** Stops all workers. Pending jobs reject. */
  dispose(): void {
    for (const job of this.#queue.splice(0)) job.reject(abortError());
    for (const slot of this.#slots) slot.compressor.dispose();
  }

  /** Starts queued jobs on free slots. */
  #pump(): void {
    for (const slot of this.#slots) {
      if (slot.busy) continue;
      const job = this.#queue.shift();
      if (!job) return;
      slot.busy = true;
      void this.#run(slot, job).finally(() => {
        slot.busy = false;
        this.#pump();
      });
    }
  }

  async #run(slot: Slot, job: QueuedJob): Promise<void> {
    try {
      job.onStart?.();
      const input = await job.load();
      if (job.signal?.aborted) throw abortError();
      const result = await slot.compressor.compress(input, job.options);
      if (job.signal?.aborted) throw abortError();
      job.resolve(result);
    } catch (error) {
      job.reject(error);
    }
  }
}
