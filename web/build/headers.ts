/**
 * HTTP security and caching headers, defined once and used twice:
 * written to `dist/_headers` for Cloudflare, and applied to
 * `vite preview` so the end-to-end tests run under the real policy.
 */
import type { Plugin } from "vite";
import { type AnalyticsConfig, SITE } from "../site.config.ts";

function analyticsOrigin(analytics: AnalyticsConfig | null): string | null {
  if (!analytics) return null;
  const src =
    analytics.provider === "plausible"
      ? (analytics.scriptSrc ?? "https://plausible.io/js/script.js")
      : analytics.scriptSrc;
  return new URL(src).origin;
}

/**
 * A strict Content Security Policy. Only code from this origin runs, and
 * network requests can only go back to this origin (plus the analytics host,
 * if configured), so even injected script couldn't upload a user's images.
 *
 * - `'wasm-unsafe-eval'` allows compiling WebAssembly, without allowing `eval`.
 * - `blob:` images are the compressed results shown as thumbnails/previews.
 */
export function contentSecurityPolicy(analytics: AnalyticsConfig | null = SITE.analytics): string {
  const extra = analyticsOrigin(analytics);
  const withExtra = (sources: string) => (extra ? `${sources} ${extra}` : sources);
  return [
    "default-src 'self'",
    withExtra("script-src 'self' 'wasm-unsafe-eval'"),
    "worker-src 'self'",
    withExtra("connect-src 'self'"),
    "img-src 'self' blob: data:",
    "style-src 'self'",
    "font-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

/** Cloudflare `_headers` file (supported by Workers static assets). */
export function headersFile(): string {
  const lines = (headers: Record<string, string>) =>
    Object.entries(headers)
      .map(([name, value]) => `  ${name}: ${value}`)
      .join("\n");
  return `/*
${lines(securityHeaders())}

# Hashed build assets never change: cache them for a year.
/assets/*
  Cache-Control: public, max-age=31536000, immutable

# The service worker must always be revalidated so updates roll out.
/sw.js
  Cache-Control: no-cache
`;
}

export function featherpixHeaders(): Plugin {
  return {
    name: "featherpix-headers",
    config() {
      return { preview: { headers: securityHeaders() } };
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: headersFile() });
    },
  };
}
