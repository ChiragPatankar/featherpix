const UNITS = ["B", "KB", "MB", "GB"] as const;

/**
 * Formats a byte count for humans, e.g. `1536` → `"1.5 KB"`.
 *
 * Uses base 1024 (what operating systems show for file sizes) and one decimal
 * place for KB and above. Invalid input (negative, NaN, Infinity) returns "—"
 * so the UI never shows a nonsensical number.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit] ?? "B"}`;
}
