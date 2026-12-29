export interface Savings {
  /** Whole-number percentage change; positive means smaller. */
  readonly percent: number;
  readonly kind: "smaller" | "larger" | "same";
  /** Short badge text, e.g. "−68%" or "+12%". */
  readonly label: string;
}

/**
 * Describes how much smaller (or larger) the output is than the input.
 *
 * Compression can make a file *bigger*, e.g. re-encoding an already optimized
 * JPEG at high quality. We report that honestly instead of hiding it.
 */
export function describeSavings(originalBytes: number, outputBytes: number): Savings {
  if (originalBytes <= 0) return { percent: 0, kind: "same", label: "—" };
  const percent = Math.round((1 - outputBytes / originalBytes) * 100);
  if (percent > 0) return { percent, kind: "smaller", label: `−${String(percent)}%` };
  if (percent < 0) return { percent, kind: "larger", label: `+${String(-percent)}%` };
  return { percent: 0, kind: "same", label: "±0%" };
}
