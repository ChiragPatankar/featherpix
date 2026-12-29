import "./styles/main.css";
import { track } from "./lib/analytics";
import { type ItemStatus, describeSummary, summarize } from "./lib/batch";
import { debounce } from "./lib/debounce";
import { outputFilename } from "./lib/filename";
import { formatBytes } from "./lib/format";
import { describeRemovedMetadata } from "./lib/metadata";
import { describeSavings } from "./lib/savings";
import {
  MAX_DIMENSION_SETTING,
  type Settings,
  effectiveMaxSize,
  loadSettings,
  parseSettings,
  saveSettings,
} from "./lib/settings";
import { checkFile } from "./lib/validate";
import { setupCompare } from "./ui/compare";
import { $ } from "./ui/dom";
import { type FileRow, createFileRow } from "./ui/fileRow";
import type { CompressResult } from "./workers/client";
import { CompressorPool, isAbortError } from "./workers/pool";
import { OUTPUT_FORMATS } from "./workers/protocol";

// ------------------------------------------------------------------ elements

const ui = {
  dropzone: $("#dropzone", HTMLLabelElement),
  fileInput: $("#file-input", HTMLInputElement),
  settings: $("#settings", HTMLFormElement),
  qualityField: $("#quality-field", HTMLDivElement),
  quality: $("#quality", HTMLInputElement),
  qualityValue: $("#quality-value", HTMLOutputElement),
  qualityHint: $("#quality-hint", HTMLParagraphElement),
  resizeEnabled: $("#resize-enabled", HTMLInputElement),
  maxWidth: $("#max-width", HTMLInputElement),
  maxHeight: $("#max-height", HTMLInputElement),
  suffix: $("#suffix", HTMLInputElement),
  message: $("#message", HTMLParagraphElement),
  batch: $("#batch", HTMLElement),
  summary: $("#batch-summary", HTMLParagraphElement),
  bar: $("#batch-bar", HTMLProgressElement),
  downloadAll: $("#download-all", HTMLButtonElement),
  downloadAllLabel: $("#download-all-label", HTMLSpanElement),
  clearAll: $("#clear-all", HTMLButtonElement),
  list: $("#file-list", HTMLUListElement),
  rowTemplate: $("#file-row-template", HTMLTemplateElement),
};

const openCompare = setupCompare();

// --------------------------------------------------------------------- state

/** One file in the batch. */
interface Item {
  readonly id: number;
  readonly file: File;
  readonly row: FileRow;
  /** False if the quick pre-check rejected it; such files are never sent. */
  readonly accepted: boolean;
  status: ItemStatus;
  result: CompressResult | null;
  error: string | null;
  /** Object URL for the compressed Blob (download link + thumbnail). */
  outputUrl: string | null;
  /** Object URL for the original, created only when comparing. */
  originalUrl: string | null;
  /** Cancels this item's current job when settings change or it's removed. */
  controller: AbortController | null;
}

const pool = new CompressorPool();
const items: Item[] = [];
let nextId = 1;
let settings: Settings = withPagePreset(loadSettings());

/**
 * Landing pages (e.g. /png-to-webp) preselect an output format through
 * `<body data-preset-format="webp">`. It applies to this visit only; it's
 * saved like any other setting once the user changes something.
 */
function withPagePreset(saved: Settings): Settings {
  const preset = OUTPUT_FORMATS.find((f) => f === document.body.dataset.presetFormat);
  return preset ? { ...saved, format: preset } : saved;
}

// ------------------------------------------------------------------ settings

function applySettingsToForm(s: Settings): void {
  for (const radio of ui.settings.querySelectorAll<HTMLInputElement>('input[name="format"]')) {
    radio.checked = radio.value === s.format;
  }
  ui.quality.value = String(s.quality);
  ui.suffix.checked = s.addSuffix;
  ui.resizeEnabled.checked = s.resizeEnabled;
  ui.maxWidth.value = s.maxWidth === null ? "" : String(s.maxWidth);
  ui.maxHeight.value = s.maxHeight === null ? "" : String(s.maxHeight);
}

function readSettingsFromForm(): Settings {
  const dimension = (input: HTMLInputElement) => {
    const value = input.valueAsNumber;
    return Number.isInteger(value) && value >= 1 && value <= MAX_DIMENSION_SETTING ? value : null;
  };
  // parseSettings validates everything, the same as data from localStorage.
  return parseSettings({
    format: new FormData(ui.settings).get("format"),
    quality: Number(ui.quality.value),
    addSuffix: ui.suffix.checked,
    resizeEnabled: ui.resizeEnabled.checked,
    maxWidth: dimension(ui.maxWidth),
    maxHeight: dimension(ui.maxHeight),
  });
}

function syncSettingsUi(): void {
  ui.qualityValue.value = String(settings.quality);
  const lossless = settings.format === "png";
  ui.quality.disabled = lossless;
  ui.qualityField.classList.toggle("is-disabled", lossless);
  ui.qualityHint.textContent = lossless
    ? "PNG is lossless, so quality doesn't apply."
    : "Lower quality means a smaller file.";
  ui.maxWidth.disabled = !settings.resizeEnabled;
  ui.maxHeight.disabled = !settings.resizeEnabled;
}

// ---------------------------------------------------------------- processing

function addFiles(files: Iterable<File>): void {
  hideMessage();
  let added = 0;
  for (const file of files) {
    const check = checkFile(file);
    const item: Item = {
      id: nextId++,
      file,
      row: createFileRow(ui.rowTemplate),
      accepted: check.ok,
      status: check.ok ? "queued" : "error",
      result: null,
      error: check.ok ? null : check.error,
      outputUrl: null,
      originalUrl: null,
      controller: null,
    };
    wireRow(item);
    items.push(item);
    ui.list.append(item.row.root);
    if (item.accepted) process(item);
    else renderItem(item);
    added++;
  }
  if (added === 0) showMessage("No files found. Try dropping PNG, JPEG or WebP images.");
  renderBatch();
}

/** (Re)compresses one item with the current settings. */
function process(item: Item): void {
  item.controller?.abort();
  const controller = new AbortController();
  item.controller = controller;
  setOutput(item, null);
  item.status = "queued";
  item.error = null;
  renderItem(item);

  pool
    .compress(
      () => item.file.arrayBuffer(),
      { format: settings.format, quality: settings.quality, ...effectiveMaxSize(settings) },
      {
        signal: controller.signal,
        onStart: () => {
          item.status = "working";
          renderItem(item);
        },
      },
    )
    .then((result) => {
      item.status = "done";
      setOutput(item, result);
      track("image_compressed", { format: settings.format, resized: settings.resizeEnabled });
    })
    .catch((error: unknown) => {
      if (isAbortError(error)) return; // superseded by a newer job or removed
      item.status = "error";
      item.error = error instanceof Error ? error.message : String(error);
    })
    .finally(() => {
      if (controller.signal.aborted) return;
      renderItem(item);
      renderBatch();
    });
}

function reprocessAll(): void {
  for (const item of items) if (item.accepted) process(item);
  renderBatch();
}

/** Replaces an item's result, releasing the previous Blob URL. */
function setOutput(item: Item, result: CompressResult | null): void {
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
  item.result = result;
  item.outputUrl = result ? URL.createObjectURL(result.blob) : null;
}

function removeItem(item: Item): void {
  item.controller?.abort();
  setOutput(item, null);
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
  item.row.root.remove();
  items.splice(items.indexOf(item), 1);
  renderBatch();
}

function downloadName(item: Item, result: CompressResult): string {
  return outputFilename(item.file.name, result.extension, settings.addSuffix);
}

async function downloadAll(): Promise<void> {
  const done = items.filter((i) => i.result !== null);
  if (done.length === 0) return;
  ui.downloadAll.disabled = true;
  ui.downloadAllLabel.textContent = "Zipping…";
  try {
    // Loaded on demand: most visits never need the ZIP code (fflate).
    const { buildZip } = await import("./lib/zip");
    const zip = await buildZip(
      done.map((item) => ({
        name: item.result ? downloadName(item, item.result) : item.file.name,
        blob: item.result?.blob ?? new Blob(),
      })),
    );
    const url = URL.createObjectURL(zip);
    const link = document.createElement("a");
    link.href = url;
    link.download = "featherpix-images.zip";
    link.click();
    track("zip_downloaded", { count: done.length });
    // Give the browser a moment to start the download before freeing the Blob.
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  } catch (error) {
    console.error("Featherpix: failed to build the ZIP", error);
    showMessage("Couldn't create the ZIP file. Try downloading the images one by one.");
  } finally {
    renderBatch();
  }
}

// ----------------------------------------------------------------- rendering

function renderItem(item: Item): void {
  const { row, file, result } = item;
  row.root.dataset.status = item.status;
  row.name.textContent = file.name;
  row.name.title = file.name;
  row.remove.setAttribute("aria-label", `Remove ${file.name}`);
  row.compare.setAttribute("aria-label", `Compare ${file.name} before and after`);

  if (item.status === "done" && result && item.outputUrl) {
    const resized = result.width !== result.originalWidth;
    const size = `${String(result.width)}×${String(result.height)}`;
    row.detail.textContent = resized
      ? `${String(result.originalWidth)}×${String(result.originalHeight)} → ${size} · ${result.extension.toUpperCase()}`
      : `${size} · ${result.extension.toUpperCase()}`;
    const privacy = describeRemovedMetadata(result.removedMetadata);
    row.privacy.hidden = privacy === null;
    row.privacy.textContent = privacy ?? "";

    const savings = describeSavings(file.size, result.blob.size);
    row.sizeLine.textContent = `${formatBytes(file.size)} → ${formatBytes(result.blob.size)}`;
    row.savings.hidden = false;
    row.savings.textContent = savings.label;
    row.savings.dataset.kind = savings.kind;
    row.savings.title =
      savings.kind === "larger"
        ? "Larger than the original. Try a lower quality or another format."
        : "Size reduction";

    row.thumb.src = item.outputUrl;
    row.thumb.hidden = false;
    const name = downloadName(item, result);
    row.download.href = item.outputUrl;
    row.download.download = name;
    row.download.setAttribute("aria-label", `Download ${name}`);
    row.download.removeAttribute("aria-disabled");
    row.compare.disabled = false;
    return;
  }

  row.detail.textContent =
    item.status === "error"
      ? (item.error ?? "Something went wrong.")
      : item.status === "working"
        ? "Compressing…"
        : "Waiting…";
  row.privacy.hidden = true;
  row.sizeLine.textContent = formatBytes(file.size);
  row.savings.hidden = true;
  row.thumb.hidden = true;
  row.thumb.removeAttribute("src");
  row.download.removeAttribute("href");
  row.download.setAttribute("aria-disabled", "true");
  row.download.setAttribute("aria-label", `Download ${file.name} (not ready)`);
  row.compare.disabled = true;
}

function renderBatch(): void {
  ui.batch.hidden = items.length === 0;
  const summary = summarize(
    items.map((i) => ({
      status: i.status,
      originalBytes: i.file.size,
      outputBytes: i.result?.blob.size ?? null,
    })),
  );
  ui.summary.textContent = describeSummary(summary);
  ui.bar.max = Math.max(1, summary.total);
  ui.bar.value = summary.done + summary.failed;
  ui.downloadAll.disabled = summary.done === 0;
  ui.downloadAllLabel.textContent =
    summary.done > 1 ? `Download ZIP (${String(summary.done)})` : "Download ZIP";
}

function renameDownloads(): void {
  for (const item of items) if (item.status === "done") renderItem(item);
}

function showMessage(text: string): void {
  ui.message.textContent = text;
  ui.message.hidden = false;
}

function hideMessage(): void {
  ui.message.hidden = true;
}

function wireRow(item: Item): void {
  item.row.remove.addEventListener("click", () => {
    removeItem(item);
  });
  item.row.compare.addEventListener("click", () => {
    const { result, outputUrl } = item;
    if (!result || !outputUrl) return;
    item.originalUrl ??= URL.createObjectURL(item.file);
    track("compare_opened");
    openCompare({
      title: item.file.name,
      beforeUrl: item.originalUrl,
      afterUrl: outputUrl,
      beforeLabel: `Original · ${formatBytes(item.file.size)}`,
      afterLabel: `${result.extension.toUpperCase()} · ${formatBytes(result.blob.size)}`,
      footer: `Encoded with ${result.encoder} · drag the divider or use the arrow keys`,
      width: result.width,
      height: result.height,
    });
  });
}

// -------------------------------------------------------------------- events

// TODO(you): paste images from the clipboard (Ctrl/Cmd+V). See docs/EXERCISES.md #1.

ui.fileInput.addEventListener("change", () => {
  if (ui.fileInput.files) addFiles(ui.fileInput.files);
  ui.fileInput.value = ""; // allow choosing the same files again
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
  if (event.dataTransfer) addFiles(event.dataTransfer.files);
});
// A file dropped *outside* the zone would make the browser navigate away to
// open it. Swallow those drops.
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (event) => {
    event.preventDefault();
  });
}

const reprocessSoon = debounce(reprocessAll, 300);

ui.settings.addEventListener("input", (event) => {
  const previous = settings;
  settings = readSettingsFromForm();
  saveSettings(settings);
  syncSettingsUi();

  if (event.target === ui.suffix) {
    renameDownloads(); // a name change needs no recompression
    return;
  }
  const sizeChanged =
    JSON.stringify(effectiveMaxSize(previous)) !== JSON.stringify(effectiveMaxSize(settings));
  const changed =
    previous.format !== settings.format ||
    (previous.quality !== settings.quality && settings.format !== "png") ||
    sizeChanged;
  if (!changed) return;
  // Sliders and number fields fire on every step; wait for a pause.
  if (
    event.target === ui.quality ||
    event.target === ui.maxWidth ||
    event.target === ui.maxHeight
  ) {
    reprocessSoon();
  } else {
    reprocessAll();
  }
});
ui.settings.addEventListener("submit", (event) => {
  event.preventDefault();
});

// Warm up the engine as soon as the user shows intent to add images, so the
// first result isn't delayed by downloading and compiling the WASM. Visitors
// who never interact don't pay for it.
const warmUp = () => {
  pool.warmUp();
  for (const [target, type] of intentEvents) target.removeEventListener(type, warmUp);
};
const intentEvents: [EventTarget, string][] = [
  [ui.dropzone, "pointerenter"],
  [ui.dropzone, "touchstart"],
  [ui.fileInput, "focus"],
  [window, "dragenter"],
];
for (const [target, type] of intentEvents) {
  target.addEventListener(type, warmUp, { passive: true });
}

ui.downloadAll.addEventListener("click", () => void downloadAll());
ui.clearAll.addEventListener("click", () => {
  for (const item of [...items]) removeItem(item);
  hideMessage();
});

applySettingsToForm(settings);
syncSettingsUi();
