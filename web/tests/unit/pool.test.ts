import { describe, expect, it, vi } from "vitest";
import type { CompressResult } from "../../src/workers/client";
import { CompressorPool, defaultPoolSize, isAbortError } from "../../src/workers/pool";
import type { CompressorLike } from "../../src/workers/pool";

const OPTIONS = { format: "webp", quality: 75, maxWidth: null, maxHeight: null } as const;

/** A fake compressor whose jobs finish only when the test says so. */
class FakeCompressor implements CompressorLike {
  readonly running: { resolve: (r: CompressResult) => void; reject: (e: Error) => void }[] = [];
  compress(): Promise<CompressResult> {
    return new Promise((resolve, reject) => this.running.push({ resolve, reject }));
  }
  warmed = 0;
  warmUp(): void {
    this.warmed++;
  }
  dispose(): void {}
}

const result = { width: 1 } as CompressResult;
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(size: number) {
  const fakes: FakeCompressor[] = [];
  const pool = new CompressorPool(size, () => {
    const fake = new FakeCompressor();
    fakes.push(fake);
    return fake;
  });
  const running = () => fakes.reduce((n, f) => n + f.running.length, 0);
  const finishFirst = () => {
    const fake = fakes.find((f) => f.running.length > 0);
    fake?.running.shift()?.resolve(result);
  };
  return { pool, fakes, running, finishFirst };
}

describe("defaultPoolSize", () => {
  it("leaves a core for the UI and caps at 4", () => {
    expect(defaultPoolSize(1)).toBe(1);
    expect(defaultPoolSize(2)).toBe(1);
    expect(defaultPoolSize(4)).toBe(3);
    expect(defaultPoolSize(16)).toBe(4);
    expect(defaultPoolSize(Number.NaN)).toBe(1);
  });
});

describe("CompressorPool", () => {
  it("runs at most `size` jobs at once and starts the next when one finishes", async () => {
    const { pool, running, finishFirst } = setup(2);
    const load = vi.fn(() => Promise.resolve(new ArrayBuffer(1)));
    const jobs = [1, 2, 3, 4].map(() => pool.compress(load, OPTIONS));
    await flush();
    expect(running()).toBe(2);
    expect(load).toHaveBeenCalledTimes(2); // inputs are read lazily
    finishFirst();
    await flush();
    expect(running()).toBe(2);
    expect(load).toHaveBeenCalledTimes(3);
    finishFirst();
    finishFirst();
    await flush();
    finishFirst();
    await expect(Promise.all(jobs)).resolves.toHaveLength(4);
  });

  it("drops cancelled jobs from the queue without reading them", async () => {
    const { pool, finishFirst } = setup(1);
    const load = vi.fn(() => Promise.resolve(new ArrayBuffer(1)));
    const first = pool.compress(load, OPTIONS);
    const controller = new AbortController();
    const second = pool.compress(load, OPTIONS, { signal: controller.signal });
    await flush();
    controller.abort();
    await expect(second).rejects.toSatisfy(isAbortError);
    finishFirst();
    await expect(first).resolves.toBe(result);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("discards the result of a job cancelled while running", async () => {
    const { pool, finishFirst } = setup(1);
    const controller = new AbortController();
    const job = pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS, {
      signal: controller.signal,
    });
    await flush();
    controller.abort();
    finishFirst();
    await expect(job).rejects.toSatisfy(isAbortError);
  });

  it("rejects immediately if already cancelled", async () => {
    const { pool } = setup(1);
    const job = pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS, {
      signal: AbortSignal.abort(),
    });
    await expect(job).rejects.toSatisfy(isAbortError);
  });

  it("keeps going after a failed job", async () => {
    const { pool, fakes, finishFirst } = setup(1);
    const bad = pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS);
    const good = pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS);
    await flush();
    fakes[0]?.running.shift()?.reject(new Error("This file is empty."));
    await expect(bad).rejects.toThrow("This file is empty.");
    await flush();
    finishFirst();
    await expect(good).resolves.toBe(result);
  });

  it("calls onStart when a worker picks the job up", async () => {
    const { pool } = setup(1);
    const started: string[] = [];
    void pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS, {
      onStart: () => started.push("a"),
    });
    void pool.compress(() => Promise.resolve(new ArrayBuffer(1)), OPTIONS, {
      onStart: () => started.push("b"),
    });
    await flush();
    expect(started).toEqual(["a"]); // "b" is still waiting for the only worker
  });

  it("warms up only the first worker", () => {
    const { pool, fakes } = setup(3);
    pool.warmUp();
    expect(fakes.map((f) => f.warmed)).toEqual([1, 0, 0]);
  });

  it("reports read errors for that job only", async () => {
    const { pool } = setup(1);
    const job = pool.compress(() => Promise.reject(new Error("NotReadableError")), OPTIONS);
    await expect(job).rejects.toThrow("NotReadableError");
  });
});
