import { describe, expect, it, vi } from "vitest";
import { track } from "../../src/lib/analytics";

describe("track", () => {
  it("does nothing when analytics is not configured", () => {
    const plausible = vi.fn();
    track("image_compressed", { format: "webp" }, null, { plausible });
    expect(plausible).not.toHaveBeenCalled();
  });

  it("sends Plausible custom events with props", () => {
    const plausible = vi.fn();
    track(
      "image_compressed",
      { format: "webp" },
      { provider: "plausible", domain: "x.app" },
      { plausible },
    );
    expect(plausible).toHaveBeenCalledWith("image_compressed", { props: { format: "webp" } });
  });

  it("sends Umami events", () => {
    const umami = { track: vi.fn() };
    track(
      "zip_downloaded",
      { count: 3 },
      { provider: "umami", websiteId: "id", scriptSrc: "s" },
      { umami },
    );
    expect(umami.track).toHaveBeenCalledWith("zip_downloaded", { count: 3 });
  });

  it("is safe when the script is blocked or throws", () => {
    expect(() => {
      track("compare_opened", {}, { provider: "plausible", domain: "x.app" }, {});
    }).not.toThrow();
    const plausible = vi.fn(() => {
      throw new Error("blocked");
    });
    expect(() => {
      track("compare_opened", {}, { provider: "plausible", domain: "x.app" }, { plausible });
    }).not.toThrow();
  });
});
