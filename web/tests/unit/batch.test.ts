import { describe, expect, it } from "vitest";
import { describeSummary, summarize } from "../../src/lib/batch";

describe("summarize / describeSummary", () => {
  it("counts finished files and totals only their sizes", () => {
    const s = summarize([
      { status: "done", originalBytes: 4000, outputBytes: 1000 },
      { status: "done", originalBytes: 6000, outputBytes: 1500 },
      { status: "working", originalBytes: 9999, outputBytes: null },
      { status: "error", originalBytes: 10, outputBytes: null },
    ]);
    expect(s).toEqual({ total: 4, done: 2, failed: 1, originalBytes: 10000, outputBytes: 2500 });
    expect(describeSummary(s)).toBe("2 of 4 done · 9.8 KB → 2.4 KB (−75%) · 1 failed");
  });
  it("is short before anything finishes", () => {
    expect(
      describeSummary(summarize([{ status: "queued", originalBytes: 1, outputBytes: null }])),
    ).toBe("0 of 1 done");
  });
});
