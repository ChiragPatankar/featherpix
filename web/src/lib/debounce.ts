/**
 * Returns a function that delays calling `fn` until `waitMs` have passed
 * without another call. Used for the quality slider: dragging it fires dozens
 * of events, but we only want to re-compress once the user pauses.
 */
export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number,
): (...args: Args) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: Args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fn(...args);
    }, waitMs);
  };
}
