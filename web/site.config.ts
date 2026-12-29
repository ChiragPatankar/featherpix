/**
 * Site-wide settings: the single place to configure a deployment.
 *
 * Imported by the Vite config (SEO pages, sitemap, analytics script) and by
 * the app itself (analytics events, links).
 */

/** Privacy-friendly, cookieless analytics. `null` = no analytics at all. */
export type AnalyticsConfig =
  | {
      readonly provider: "plausible";
      /** The domain registered in Plausible, e.g. "featherpix.app". */
      readonly domain: string;
      /** Script URL; defaults to Plausible's hosted script. */
      readonly scriptSrc?: string;
    }
  | {
      readonly provider: "umami";
      /** The website ID from your Umami dashboard. */
      readonly websiteId: string;
      /** Script URL of your Umami instance, e.g. "https://cloud.umami.is/script.js". */
      readonly scriptSrc: string;
    };

export interface SiteConfig {
  readonly name: string;
  readonly tagline: string;
  /** Public origin without trailing slash; used for canonical URLs and the sitemap. */
  readonly url: string;
  readonly repoUrl: string;
  readonly analytics: AnalyticsConfig | null;
}

export const SITE: SiteConfig = {
  name: "Featherpix",
  tagline: "Private image compression powered by Rust.",
  // TODO(deploy): set to your real domain, e.g. "https://featherpix.app".
  url: "https://featherpix.pages.dev",
  // TODO(deploy): set to your repository.
  repoUrl: "https://github.com/OWNER/featherpix",
  // To enable analytics, e.g.:
  // analytics: { provider: "plausible", domain: "featherpix.app" },
  analytics: null,
};
