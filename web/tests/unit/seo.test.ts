import { describe, expect, it } from "vitest";
import { analyticsHtml, analyticsNoteHtml, renderPage, verificationHtml } from "../../build/seo";
import { HOME, LANDING_PAGES } from "../../build/pages";

const TEMPLATE = `<!doctype html><html><head><!-- seo:head --><title>x</title><!-- /seo:head --></head>
<body><!-- seo:intro --><h1>x</h1><!-- /seo:intro --><!-- seo:content --><footer><!-- seo:tools --><a href="__REPO_URL__">src</a></footer></body></html>`;

describe("analyticsHtml", () => {
  it("is empty when analytics is off", () => {
    expect(analyticsHtml(null)).toBe("");
  });
  it("renders the Plausible script with the domain", () => {
    expect(analyticsHtml({ provider: "plausible", domain: "featherpix.app" })).toBe(
      '<script defer data-domain="featherpix.app" src="https://plausible.io/js/script.js"></script>',
    );
  });
  it("renders the Umami script, limited to the site's domain, escaping values", () => {
    const html = analyticsHtml({
      provider: "umami",
      websiteId: 'a"b',
      scriptSrc: "https://u.example/s.js",
      hostUrl: "https://g.example",
    });
    expect(html).toContain('data-website-id="a&#34;b"');
    expect(html).toMatch(/data-domains="[a-z0-9.-]+"/);
    expect(html).toContain('data-host-url="https://g.example"');
    expect(html).toContain('src="https://u.example/s.js"');
  });
});

describe("analyticsNoteHtml", () => {
  it("discloses analytics only when it is enabled", () => {
    expect(analyticsNoteHtml(null)).toBe("");
    expect(
      analyticsNoteHtml({ provider: "umami", websiteId: "x", scriptSrc: "https://u/s.js" }),
    ).toContain("no cookies");
  });
});

describe("verificationHtml", () => {
  it("is empty without a token and escapes the token", () => {
    expect(verificationHtml(null)).toBe("");
    expect(verificationHtml('abc"123')).toBe(
      '<meta name="google-site-verification" content="abc&#34;123" />',
    );
  });
});

describe("renderPage", () => {
  it("fills every marker and sets the preset format", () => {
    const page = LANDING_PAGES[0];
    if (!page) throw new Error("no landing pages");
    const html = renderPage(TEMPLATE, page);
    expect(html).not.toMatch(/seo:|__REPO_URL__/);
    expect(html).toContain(`<body data-preset-format="${page.presetFormat ?? ""}">`);
    expect(html).toContain("Frequently asked questions");
  });
  it("has no preset or FAQ on the home page", () => {
    const html = renderPage(TEMPLATE, HOME);
    expect(html).toContain("<body>");
    expect(html).not.toContain("FAQPage");
  });
  it("fails loudly when a marker is missing", () => {
    expect(() => renderPage("<html><body></body></html>", HOME)).toThrow(/seo:head/);
  });
});
