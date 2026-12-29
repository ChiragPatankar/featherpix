import { formatBytes } from "./format";
import { describeSavings } from "./savings";

export type ItemStatus = "queued" | "working" | "done" | "error";

export interface BatchItemLike {
  readonly status: ItemStatus;
  readonly originalBytes: number;
  /** Only meaningful when status is "done". */
  readonly outputBytes: number | null;
}

export interface BatchSummary {
  readonly total: number;
  readonly done: number;
  readonly failed: number;
  /** Totals over finished files only, so the savings figure is honest. */
  readonly originalBytes: number;
  readonly outputBytes: number;
}

export function summarize(items: readonly BatchItemLike[]): BatchSummary {
  let done = 0;
  let failed = 0;
  let originalBytes = 0;
  let outputBytes = 0;
  for (const item of items) {
    if (item.status === "error") failed++;
    if (item.status === "done" && item.outputBytes !== null) {
      done++;
      originalBytes += item.originalBytes;
      outputBytes += item.outputBytes;
    }
  }
  return { total: items.length, done, failed, originalBytes, outputBytes };
}

/** E.g. "3 of 5 done · 4.2 MB → 1.1 MB (−74%) · 1 failed". */
export function describeSummary(s: BatchSummary): string {
  const parts = [`${String(s.done)} of ${String(s.total)} done`];
  if (s.done > 0) {
    const savings = describeSavings(s.originalBytes, s.outputBytes);
    parts.push(
      `${formatBytes(s.originalBytes)} → ${formatBytes(s.outputBytes)} (${savings.label})`,
    );
  }
  if (s.failed > 0) parts.push(`${String(s.failed)} failed`);
  return parts.join(" · ");
}
