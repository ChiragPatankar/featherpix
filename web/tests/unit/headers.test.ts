import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, headersFile } from "../../build/headers";

describe("contentSecurityPolicy", () => {
  it("is strict by default and allows WebAssembly without eval", () => {
    const csp = contentSecurityPolicy(null);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toMatch(/'unsafe-eval'/);
  });
  it("adds only the analytics origin when analytics is configured", () => {
    const csp = contentSecurityPolicy({ provider: "plausible", domain: "x.app" });
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval' https://plausible.io");
    expect(csp).toContain("connect-src 'self' https://plausible.io");
  });
});

describe("contentSecurityPolicy with Umami Cloud", () => {
  it("allows the script host and the separate event gateway", () => {
    const csp = contentSecurityPolicy({
      provider: "umami",
      websiteId: "x",
      scriptSrc: "https://cloud.umami.is/script.js",
      hostUrl: "https://gateway.umami.is",
    });
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval' https://cloud.umami.is;");
    expect(csp).toContain("connect-src 'self' https://gateway.umami.is;");
  });
});

describe("headersFile", () => {
  it("caches hashed assets forever and the service worker never", () => {
    const file = headersFile();
    expect(file).toMatch(/\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
    expect(file).toMatch(/\/sw\.js\n\s+Cache-Control: no-cache/);
  });
});
