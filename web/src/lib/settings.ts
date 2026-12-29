import { OUTPUT_FORMATS, type OutputFormat } from "../workers/protocol";

/** Everything the user can configure; remembered between visits. */
export interface Settings {
  readonly format: OutputFormat;
  readonly quality: number;
  readonly addSuffix: boolean;
  readonly resizeEnabled: boolean;
  /** Kept even while resizing is off, so toggling it back restores the values. */
  readonly maxWidth: number | null;
  readonly maxHeight: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  format: "webp",
  quality: 75,
  addSuffix: true,
  resizeEnabled: false,
  maxWidth: 1920,
  maxHeight: null,
};

/** Versioned so a future format change can migrate or ignore old data. */
export const SETTINGS_KEY = "featherpix:settings:v1";

/** Largest accepted max-width/height value. */
export const MAX_DIMENSION_SETTING = 50_000;

/**
 * Validates untrusted data (from localStorage, which users and old versions
 * can leave in any state). Each field is checked separately and falls back to
 * its default, so one bad value doesn't reset everything.
 */
export function parseSettings(raw: unknown): Settings {
  const data: Record<string, unknown> =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    format: OUTPUT_FORMATS.find((f) => f === data.format) ?? d.format,
    quality: isIntegerInRange(data.quality, 1, 100) ? data.quality : d.quality,
    addSuffix: typeof data.addSuffix === "boolean" ? data.addSuffix : d.addSuffix,
    resizeEnabled: typeof data.resizeEnabled === "boolean" ? data.resizeEnabled : d.resizeEnabled,
    maxWidth: parseDimension(data.maxWidth, d.maxWidth),
    maxHeight: parseDimension(data.maxHeight, d.maxHeight),
  };
}

/** The resize limits to send to the engine, honoring the on/off toggle. */
export function effectiveMaxSize(settings: Settings): {
  maxWidth: number | null;
  maxHeight: number | null;
} {
  return settings.resizeEnabled
    ? { maxWidth: settings.maxWidth, maxHeight: settings.maxHeight }
    : { maxWidth: null, maxHeight: null };
}

/**
 * Loads saved settings. Never throws: storage can be unavailable (some
 * private-browsing modes, sandboxed iframes) or contain invalid JSON.
 */
export function loadSettings(storage: Pick<Storage, "getItem"> | null = getStorage()): Settings {
  try {
    const json = storage?.getItem(SETTINGS_KEY);
    return parseSettings(json ? JSON.parse(json) : null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Saves settings; silently does nothing if storage is unavailable or full. */
export function saveSettings(
  settings: Settings,
  storage: Pick<Storage, "setItem"> | null = getStorage(),
): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Quota exceeded or storage disabled: settings just won't persist.
  }
}

function getStorage(): Storage | null {
  try {
    return window.localStorage; // merely reading this property can throw
  } catch {
    return null;
  }
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function parseDimension(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  return isIntegerInRange(value, 1, MAX_DIMENSION_SETTING) ? value : fallback;
}
