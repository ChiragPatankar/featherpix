/**
 * The messages exchanged between the main thread and the compression worker.
 *
 * Both sides import these types, so TypeScript checks that every message sent
 * matches what the receiver expects. Each union member has a literal `type`
 * field (a "discriminated union"): after `switch (msg.type)`, TypeScript knows
 * exactly which fields exist in each branch.
 */

import type { MetadataReport } from "../lib/metadata";

export const OUTPUT_FORMATS = ["jpeg", "png", "webp"] as const;

/** `"jpeg" | "png" | "webp"`, derived from the array so the two never drift apart. */
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export interface CompressOptions {
  readonly format: OutputFormat;
  /** 1–100; ignored for PNG. */
  readonly quality: number;
  /** Downscale to fit within this width (keeps aspect ratio); null = no limit. */
  readonly maxWidth: number | null;
  /** Downscale to fit within this height (keeps aspect ratio); null = no limit. */
  readonly maxHeight: number | null;
}

/** Main thread → worker. */
export interface CompressRequest {
  readonly type: "compress";
  readonly id: number;
  /** Transferred (moved) to the worker, not copied. */
  readonly input: ArrayBuffer;
  readonly options: CompressOptions;
}

/** Main thread → worker: load the WASM engine now, ahead of the first job. */
export interface WarmupRequest {
  readonly type: "warmup";
}

export type WorkerRequest = CompressRequest | WarmupRequest;

/** Worker → main thread, on success. */
export interface CompressSuccess {
  readonly type: "result";
  readonly id: number;
  /** Transferred back to the main thread. */
  readonly output: ArrayBuffer;
  readonly mimeType: string;
  readonly extension: string;
  readonly inputFormat: string;
  readonly width: number;
  readonly height: number;
  /** Input size before resizing (after EXIF rotation). */
  readonly originalWidth: number;
  readonly originalHeight: number;
  /** Metadata found in the input; none of it is in the output. */
  readonly removedMetadata: MetadataReport;
  /** The library that produced the output, e.g. "oxipng (Rust)". */
  readonly encoder: string;
  /** Time spent decoding and encoding, in milliseconds. */
  readonly durationMs: number;
}

/** Worker → main thread, on failure. */
export interface CompressFailure {
  readonly type: "error";
  readonly id: number;
  /** A user-facing message. */
  readonly message: string;
  /**
   * True if the WASM instance is unusable afterwards (it trapped, e.g. ran out
   * of memory). The client must replace the worker.
   */
  readonly fatal: boolean;
}

export type WorkerResponse = CompressSuccess | CompressFailure;
