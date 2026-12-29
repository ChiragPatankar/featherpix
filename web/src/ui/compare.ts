import { $ } from "./dom";

export interface CompareView {
  readonly title: string;
  readonly beforeUrl: string;
  readonly afterUrl: string;
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly footer: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Wires up the before/after comparison dialog and returns its `open` function.
 *
 * Both images are stacked in the same box; the compressed one is clipped with
 * `clip-path: inset(0 0 0 var(--split))`, so only the part right of the divider
 * shows. An invisible full-size `<input type="range">` drives `--split`, which
 * gives mouse, touch *and* keyboard (arrow keys) control for free, and is
 * announced properly by screen readers.
 *
 * `<dialog>` with `showModal()` traps focus, closes on Escape and returns focus
 * to the button that opened it, with no extra code.
 */
export function setupCompare(): (view: CompareView) => void {
  const dialog = $("#compare", HTMLDialogElement);
  const title = $("#compare-title", HTMLHeadingElement);
  const stage = $("#compare-stage", HTMLDivElement);
  const before = $("#compare-before", HTMLImageElement);
  const after = $("#compare-after", HTMLImageElement);
  const beforeLabel = $("#compare-label-before", HTMLSpanElement);
  const afterLabel = $("#compare-label-after", HTMLSpanElement);
  const slider = $("#compare-slider", HTMLInputElement);
  const footer = $("#compare-footer", HTMLParagraphElement);

  const setSplit = () => {
    stage.style.setProperty("--split", `${slider.value}%`);
  };
  slider.addEventListener("input", setSplit);

  $("#compare-close", HTMLButtonElement).addEventListener("click", () => {
    dialog.close();
  });
  // A click on the backdrop lands on the <dialog> element itself.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    // Drop the image references so the browser can free the decoded pixels.
    before.removeAttribute("src");
    after.removeAttribute("src");
  });

  return (view) => {
    title.textContent = view.title;
    before.src = view.beforeUrl;
    after.src = view.afterUrl;
    beforeLabel.textContent = view.beforeLabel;
    afterLabel.textContent = view.afterLabel;
    footer.textContent = view.footer;
    stage.style.aspectRatio = `${String(view.width)} / ${String(view.height)}`;
    slider.value = "50";
    setSplit();
    dialog.showModal();
    slider.focus();
  };
}
