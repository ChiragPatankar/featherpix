import "./styles/main.css";
import { debounce } from "./lib/debounce";
import { outputFilename } from "./lib/filename";
import { formatBytes } from "./lib/format";
import { describeSavings } from "./lib/savings";
import { checkFile } from "./lib/validate";
import { $ } from "./ui/dom";
import { Compressor, type CompressResult } from "./workers/client";
import { OUTPUT_FORMATS, type OutputFormat } from "./workers/protocol";

interface Settings {
  readonly format: OutputFormat;
  readonly quality: number;
  readonly addSuffix: boolean;
}

const ui = {
  dropzone: $("#dropzone", HTMLLabelElement),
  fileInput: $("#file-input", HTMLInputElement),
  settings: $("#settings", HTMLFormElement),
  qualityField: $("#quality-field", HTMLDivElement),
  quality: $("#quality", HTMLInputElement),
  qualityValue: $("#quality-value", HTMLOutputElement),
  qualityHint: $("#quality-hint", HTMLParagraphElement),
  suffix: $("#suffix", HTMLInputElement),
  message: $("#message", HTMLParagraphElement),
  result: $("#result", HTMLElement),
  resultName: $("#result-name", HTMLParagraphElement),
  savings: $("#result-savings", HTMLSpanElement),
  statOriginal: $("#stat-original", HTMLElement),
  statOutput: $("#stat-output", HTMLElement),
  statDimensions: $("#stat-dimensions", HTMLElement),
  statTime: $("#stat-time", HTMLElement),
  engine: $("#result-engine", HTMLParagraphElement),
  note: $("#result-note", HTMLParagraphElement),
  download: $("#download", HTMLAnchorElement),
  downloadLabel: $("#download-label", HTMLSpanElement),
  another: $("#another", HTMLButtonElement),
};

const compressor = new Compressor();

/** The file currently shown; re-compressed whenever settings change. */
let currentFile: File | null = null;
/** The last finished result, kept so the suffix toggle can rename it. */
let currentResult: CompressResult | null = null;
/** Object URL of the current download; must be revoked to free the Blob. */
let downloadUrl: string | null = null;
/**
 * Increments for every job. When a job finishes we compare its number with
 * the latest; if the user changed settings meanwhile, the stale result is
 * dropped instead of overwriting the newer one.
 */
let latestJob = 0;

function readSettings(): Settings {
  const data = new FormData(ui.settings);
  const format = data.get("format");
  return {
    format: OUTPUT_FORMATS.find((f) => f === format) ?? "webp",
    quality: Number(ui.quality.value),
    addSuffix: ui.suffix.checked,
  };
}

/** Compresses `currentFile` with the current settings and shows the outcome. */
async function compressCurrent(): Promise<void> {
  const file = currentFile;
  if (!file) return;
  const job = ++latestJob;
  const settings = readSettings();
  showBusy(file);

  try {
    // Read a fresh copy each time: the buffer is transferred to the worker.
    const input = await file.arrayBuffer();
    const result = await compressor.compress(input, {
      format: settings.format,
      quality: settings.quality,
      maxWidth: null,
      maxHeight: null,
    });
    if (job !== latestJob) return;
    currentResult = result;
    showResult(file, result, settings);
  } catch (error) {
    if (job !== latestJob) return;
    showError(error instanceof Error ? error.message : String(error));
  }
}

function selectFile(file: File): void {
  const check = checkFile(file);
  if (!check.ok) {
    showError(check.error);
    return;
  }
  currentFile = file;
  currentResult = null;
  hideMessage();
  setNote(check.warning ?? null);
  void compressCurrent();
}

// ---------------------------------------------------------------- rendering

function showBusy(file: File): void {
  hideMessage();
  ui.result.hidden = false;
  ui.result.classList.add("is-busy");
  ui.result.setAttribute("aria-busy", "true");
  ui.resultName.textContent = file.name;
  ui.statOriginal.textContent = formatBytes(file.size);
  ui.downloadLabel.textContent = "Compressing…";
  ui.download.setAttribute("aria-disabled", "true");
  ui.download.removeAttribute("href");
}

function showResult(file: File, result: CompressResult, settings: Settings): void {
  const savings = describeSavings(file.size, result.blob.size);
  ui.result.classList.remove("is-busy");
  ui.result.removeAttribute("aria-busy");
  ui.savings.textContent = savings.label;
  ui.savings.dataset.kind = savings.kind;
  ui.savings.title =
    savings.kind === "larger" ? "The new file is larger than the original" : "Size reduction";
  ui.statOutput.textContent = formatBytes(result.blob.size);
  ui.statDimensions.textContent = `${String(result.width)} × ${String(result.height)}`;
  ui.statTime.textContent = `${String(Math.round(result.durationMs))} ms`;
  ui.engine.textContent = `Decoded by Featherpix's Rust engine · encoded with ${result.encoder}`;

  setNote(
    savings.kind === "larger"
      ? `The ${result.extension.toUpperCase()} is larger than your original ${result.inputFormat}. Try a lower quality or a different format.`
      : null,
  );

  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = URL.createObjectURL(result.blob);
  ui.download.href = downloadUrl;
  ui.download.removeAttribute("aria-disabled");
  updateDownloadName(file, result, settings);
}

function updateDownloadName(file: File, result: CompressResult, settings: Settings): void {
  const name = outputFilename(file.name, result.extension, settings.addSuffix);
  ui.download.download = name;
  ui.downloadLabel.textContent = `Download ${result.extension.toUpperCase()}`;
  ui.download.title = name;
}

function showError(text: string): void {
  ui.message.textContent = text;
  ui.message.hidden = false;
  ui.result.hidden = true;
  currentFile = null;
}

function hideMessage(): void {
  ui.message.hidden = true;
}

function setNote(text: string | null): void {
  ui.note.hidden = text === null;
  ui.note.textContent = text ?? "";
}

function syncQualityField(): void {
  const { format, quality } = readSettings();
  ui.qualityValue.value = String(quality);
  const lossless = format === "png";
  ui.quality.disabled = lossless;
  ui.qualityField.classList.toggle("is-disabled", lossless);
  ui.qualityHint.textContent = lossless
    ? "PNG is lossless, so quality doesn't apply."
    : "Lower quality means a smaller file.";
}

// ------------------------------------------------------------------- events

ui.fileInput.addEventListener("change", () => {
  const file = ui.fileInput.files?.[0];
  if (file) selectFile(file);
  ui.fileInput.value = ""; // allow choosing the same file again
});

// Drag-and-drop. `dragover` must call preventDefault() to allow dropping.
ui.dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  ui.dropzone.classList.add("is-dragging");
});
ui.dropzone.addEventListener("dragleave", () => {
  ui.dropzone.classList.remove("is-dragging");
});
ui.dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  ui.dropzone.classList.remove("is-dragging");
  const file = event.dataTransfer?.files[0];
  if (file) selectFile(file);
});
// A file dropped *outside* the zone would make the browser navigate away to
// open it. Swallow those drops.
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (event) => {
    event.preventDefault();
  });
}

const recompressSoon = debounce(() => void compressCurrent(), 250);

ui.settings.addEventListener("input", (event) => {
  syncQualityField();
  if (event.target === ui.suffix) {
    // Renaming needs no re-compression.
    if (currentFile && currentResult) {
      updateDownloadName(currentFile, currentResult, readSettings());
    }
  } else if (event.target === ui.quality) {
    recompressSoon();
  } else {
    void compressCurrent();
  }
});
ui.settings.addEventListener("submit", (event) => {
  event.preventDefault();
});

ui.another.addEventListener("click", () => {
  ui.fileInput.click();
});

syncQualityField();
