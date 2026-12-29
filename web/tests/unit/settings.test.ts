import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  effectiveMaxSize,
  loadSettings,
  parseSettings,
  saveSettings,
} from "../../src/lib/settings";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    data,
  };
}

describe("parseSettings", () => {
  it("returns defaults for missing or non-object data", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("webp")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid fields and replaces only invalid ones", () => {
    const parsed = parseSettings({
      format: "png",
      quality: 500, // invalid
      addSuffix: false,
      resizeEnabled: "yes", // invalid
      maxWidth: 1280,
      maxHeight: null,
    });
    expect(parsed).toEqual({
      ...DEFAULT_SETTINGS,
      format: "png",
      addSuffix: false,
      maxWidth: 1280,
      maxHeight: null,
    });
  });

  it("rejects unknown formats and non-integer numbers", () => {
    const parsed = parseSettings({ format: "gif", quality: 50.5, maxWidth: -4 });
    expect(parsed.format).toBe(DEFAULT_SETTINGS.format);
    expect(parsed.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(parsed.maxWidth).toBe(DEFAULT_SETTINGS.maxWidth);
  });
});

describe("loadSettings / saveSettings", () => {
  it("round-trips through storage", () => {
    const storage = memoryStorage();
    const custom = { ...DEFAULT_SETTINGS, format: "jpeg" as const, quality: 60 };
    saveSettings(custom, storage);
    expect(loadSettings(storage)).toEqual(custom);
  });

  it("survives corrupt JSON and unavailable storage", () => {
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "{not json" }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(() => {
      saveSettings(DEFAULT_SETTINGS, throwing);
    }).not.toThrow();
  });
});

describe("effectiveMaxSize", () => {
  it("only applies limits when resizing is enabled", () => {
    const s = { ...DEFAULT_SETTINGS, maxWidth: 800, maxHeight: 600 };
    expect(effectiveMaxSize(s)).toEqual({ maxWidth: null, maxHeight: null });
    expect(effectiveMaxSize({ ...s, resizeEnabled: true })).toEqual({
      maxWidth: 800,
      maxHeight: 600,
    });
  });
});
