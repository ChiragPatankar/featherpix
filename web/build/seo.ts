/**
 * Vite plugin: SEO landing pages, meta tags, sitemap and robots.txt.
 *
 * `index.html` is the single template. For every landing page (e.g.
 * `png-to-webp`) the plugin writes a copy named `png-to-webp.html` (git-ignored)
 * so Vite treats it as an extra entry point. Its HTML transform then fills the
 * marked regions per page: title, description, canonical URL, Open Graph and
 * Twitter tags, structured data, the intro, page-specific help text, the
 * footer's tool links and the preset output format.
 *
 * Cloudflare serves `png-to-webp.html` at the clean URL `/png-to-webp`
 * (`html_handling` in wrangler.jsonc).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Plugin } from "vite";
import { type AnalyticsConfig, SITE } from "../site.config.ts";
import { ALL_PAGES, HOME, LANDING_PAGES, type PageDefinition } from "./pages.ts";

const GENERATED_NOTE =
  "<!-- Generated from index.html by build/seo.ts. Edit index.html instead. -->";
export const OG_IMAGE = { path: "/og-image.png", width: 1200, height: 630 };

export function pageUrl(page: PageDefinition): string {
  return page.slug ? `${SITE.url}/${page.slug}` : `${SITE.url}/`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);
}

/** JSON for a <script> block; `<` is escaped so text can't close the tag. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function structuredData(page: PageDefinition): unknown[] {
  const app = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: SITE.name,
    url: pageUrl(HOME),
    description: HOME.description,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Any (runs in a web browser)",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
  if (page.faq.length === 0) return [app];
  return [
    app,
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faq.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ];
}

function headHtml(page: PageDefinition): string {
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const url = pageUrl(page);
  const image = `${SITE.url}${OG_IMAGE.path}`;
  const imageAlt = escapeHtml(`${SITE.name}: ${SITE.tagline}`);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="${String(OG_IMAGE.width)}" />`,
    `<meta property="og:image:height" content="${String(OG_IMAGE.height)}" />`,
    `<meta property="og:image:alt" content="${imageAlt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<meta name="twitter:image:alt" content="${imageAlt}" />`,
    verificationHtml(),
    ...structuredData(page).map(
      (data) => `<script type="application/ld+json">${jsonForScript(data)}</script>`,
    ),
    analyticsHtml(),
  ]
    .filter(Boolean)
    .join("\n    ");
}

/** Footer disclosure, shown only when analytics is enabled. */
export function analyticsNoteHtml(a: AnalyticsConfig | null = SITE.analytics): string {
  if (!a) return "";
  const name = a.provider === "plausible" ? "Plausible" : "Umami";
  return `<p class="analytics-note">We count visits with ${name}: no cookies, no personal data, and never anything about your images.</p>`;
}

/** Google Search Console verification tag, only when configured. */
export function verificationHtml(token: string | null = SITE.googleSiteVerification): string {
  return token ? `<meta name="google-site-verification" content="${escapeHtml(token)}" />` : "";
}

/** The analytics <script>, only when configured in site.config.ts. */
export function analyticsHtml(a: AnalyticsConfig | null = SITE.analytics): string {
  if (!a) return "";
  if (a.provider === "plausible") {
    const src = a.scriptSrc ?? "https://plausible.io/js/script.js";
    return `<script defer data-domain="${escapeHtml(a.domain)}" src="${escapeHtml(src)}"></script>`;
  }
  // data-domains: only track on the real site, never on localhost or in CI.
  const domains = new URL(SITE.url).hostname;
  const host = a.hostUrl ? ` data-host-url="${escapeHtml(a.hostUrl)}"` : "";
  return `<script defer data-website-id="${escapeHtml(a.websiteId)}" data-domains="${escapeHtml(domains)}"${host} src="${escapeHtml(a.scriptSrc)}"></script>`;
}

function introHtml(page: PageDefinition): string {
  return `<section class="intro">
          <h1>${escapeHtml(page.h1)}</h1>
          <p>${escapeHtml(page.lead)}</p>
        </section>`;
}

function contentHtml(page: PageDefinition): string {
  if (page.paragraphs.length === 0 && page.faq.length === 0) return "";
  const paragraphs = page.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n          ");
  const faq = page.faq
    .map(
      (item) =>
        `<details class="faq-item"><summary>${escapeHtml(item.question)}</summary><p>${escapeHtml(item.answer)}</p></details>`,
    )
    .join("\n          ");
  return `<section class="page-content" aria-labelledby="page-content-heading">
          <h2 id="page-content-heading">About the ${escapeHtml(page.navLabel)} tool</h2>
          ${paragraphs}
          <h3>Frequently asked questions</h3>
          ${faq}
        </section>`;
}

function toolsNavHtml(current: PageDefinition): string {
  const links = ALL_PAGES.map((page) => {
    const href = page.slug ? `/${page.slug}` : "/";
    const currentAttr = page === current ? ` aria-current="page"` : "";
    return `<li><a href="${href}"${currentAttr}>${escapeHtml(page.navLabel)}</a></li>`;
  }).join("");
  return `<nav class="tools-nav" aria-label="Tools"><ul>${links}</ul></nav>`;
}

/** Replaces `<!-- seo:NAME -->…<!-- /seo:NAME -->` (or a single marker). */
function fill(html: string, name: string, content: string): string {
  const region = new RegExp(`<!-- seo:${name} -->[\\s\\S]*?<!-- /seo:${name} -->`);
  if (region.test(html)) return html.replace(region, () => content);
  const marker = `<!-- seo:${name} -->`;
  if (!html.includes(marker)) throw new Error(`index.html is missing the ${marker} marker`);
  return html.replace(marker, () => content);
}

export function renderPage(template: string, page: PageDefinition): string {
  let html = template.replace(GENERATED_NOTE + "\n", "");
  html = fill(html, "head", headHtml(page));
  html = fill(html, "intro", introHtml(page));
  html = fill(html, "content", contentHtml(page));
  html = fill(html, "tools", toolsNavHtml(page));
  html = html.replaceAll("__REPO_URL__", escapeHtml(SITE.repoUrl));
  html = html.replace("<!-- seo:analytics-note -->", () => analyticsNoteHtml());
  const preset = page.presetFormat ? ` data-preset-format="${page.presetFormat}"` : "";
  return html.replace("<body>", `<body${preset}>`);
}

function sitemapXml(): string {
  const today = new Date().toISOString().slice(0, 10);
  const urls = ALL_PAGES.map(
    (page) => `  <url><loc>${pageUrl(page)}</loc><lastmod>${today}</lastmod></url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

function robotsTxt(): string {
  return `User-agent: *
Allow: /

Sitemap: ${SITE.url}/sitemap.xml
`;
}

export function featherpixSeo(): Plugin {
  return {
    name: "featherpix-seo",
    config(config) {
      const root = config.root ? resolve(config.root) : process.cwd();
      const template = readFileSync(join(root, "index.html"), "utf8");
      const input: Record<string, string> = { index: join(root, "index.html") };
      for (const page of LANDING_PAGES) {
        const file = join(root, `${page.slug}.html`);
        writeFileSync(file, `${GENERATED_NOTE}\n${template}`);
        input[page.slug] = file;
      }
      return { build: { rolldownOptions: { input } } };
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const name = basename(ctx.filename, ".html");
        const page = name === "index" ? HOME : LANDING_PAGES.find((p) => p.slug === name);
        return page ? renderPage(html, page) : html;
      },
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml() });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt() });
    },
  };
}
