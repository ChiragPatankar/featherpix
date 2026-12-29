import { describe, expect, it } from "vitest";
import { Compressor, type WorkerLike } from "../../src/workers/client";
import type { CompressSuccess, WorkerRequest, WorkerResponse } from "../../src/workers/protocol";

/** A fake worker that records requests and lets the test reply manually. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly requests: { message: WorkerRequest; transfer: Transferable[] }[] = [];
  terminated = false;

  postMessage(message: WorkerRequest, transfer: Transferable[]): void {
    this.requests.push({ message, transfer });
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(response: WorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
  }
  crash(): void {
    this.onerror?.({ message: "boom", preventDefault() {} } as ErrorEvent);
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const compressor = new Compressor(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  return { compressor, workers };
}

const OPTS = { format: "png", quality: 75, maxWidth: null, maxHeight: null } as const;

const success = (id: number): CompressSuccess => ({
  type: "result",
  id,
  output: new Uint8Array([1, 2, 3]).buffer,
  mimeType: "image/webp",
  extension: "webp",
  inputFormat: "PNG",
  width: 10,
  height: 20,
  originalWidth: 10,
  originalHeight: 20,
  removedMetadata: { any: false, gps: false, camera: false, date: false },
  encoder: "oxipng (Rust)",
  durationMs: 5,
});

describe("Compressor", () => {
  it("creates the worker lazily", () => {
    const { workers } = setup();
    expect(workers).toHaveLength(0);
  });

  it("sends the input as a transferable and resolves with a Blob", async () => {
    const { compressor, workers } = setup();
    const input = new ArrayBuffer(8);
    const promise = compressor.compress(input, {
      format: "webp",
      quality: 70,
      maxWidth: null,
      maxHeight: null,
    });

    const [worker] = workers;
    if (!worker) throw new Error("worker not created");
    const [request] = worker.requests;
    expect(request?.message).toMatchObject({ type: "compress", id: 1, options: { quality: 70 } });
    expect(request?.transfer).toEqual([input]);

    worker.reply(success(1));
    const result = await promise;
    expect(result.blob.type).toBe("image/webp");
    expect(result.blob.size).toBe(3);
    expect(result).toMatchObject({ width: 10, height: 20, extension: "webp" });
  });

  it("matches out-of-order responses to the right request", async () => {
    const { compressor, workers } = setup();
    const a = compressor.compress(new ArrayBuffer(1), OPTS);
    const b = compressor.compress(new ArrayBuffer(1), OPTS);
    workers[0]?.reply({ ...success(2), width: 222 });
    workers[0]?.reply({ ...success(1), width: 111 });
    expect((await a).width).toBe(111);
    expect((await b).width).toBe(222);
  });

  it("rejects with the engine's message on a normal error and keeps the worker", async () => {
    const { compressor, workers } = setup();
    const promise = compressor.compress(new ArrayBuffer(1), OPTS);
    workers[0]?.reply({ type: "error", id: 1, message: "This file is empty.", fatal: false });
    await expect(promise).rejects.toThrow("This file is empty.");
    expect(workers[0]?.terminated).toBe(false);
  });

  it("replaces the worker after a fatal error", async () => {
    const { compressor, workers } = setup();
    const first = compressor.compress(new ArrayBuffer(1), OPTS);
    workers[0]?.reply({ type: "error", id: 1, message: "crashed", fatal: true });
    await expect(first).rejects.toThrow("crashed");
    expect(workers[0]?.terminated).toBe(true);

    void compressor.compress(new ArrayBuffer(1), OPTS);
    expect(workers).toHaveLength(2);
  });

  it("warm-up starts the worker and asks it to load the engine", () => {
    const { compressor, workers } = setup();
    compressor.warmUp();
    expect(workers).toHaveLength(1);
    expect(workers[0]?.requests[0]?.message).toEqual({ type: "warmup" });
  });

  it("rejects all pending jobs if the worker crashes", async () => {
    const { compressor, workers } = setup();
    const a = compressor.compress(new ArrayBuffer(1), OPTS);
    const b = compressor.compress(new ArrayBuffer(1), OPTS);
    workers[0]?.crash();
    await expect(a).rejects.toThrow(/stopped unexpectedly/);
    await expect(b).rejects.toThrow(/stopped unexpectedly/);
  });
});
