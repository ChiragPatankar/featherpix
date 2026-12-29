import { describe, expect, it } from "vitest";
import { analyticsHtml, renderPage, verificationHtml } from "../../build/seo";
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
  it("renders the Umami script and escapes attribute values", () => {
    expect(
      analyticsHtml({ provider: "umami", websiteId: 'a"b', scriptSrc: "https://u.example/s.js" }),
    ).toBe('<script defer data-website-id="a&#34;b" src="https://u.example/s.js"></script>');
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
