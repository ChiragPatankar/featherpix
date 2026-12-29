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
  /**
   * Google Search Console "HTML tag" verification token: the `content` value
   * of the `<meta name="google-site-verification">` tag Google shows you.
   * `null` = no tag. (Not a secret: it is public in the page's HTML.)
   */
  readonly googleSiteVerification: string | null;
}

export const SITE: SiteConfig = {
  name: "Featherpix",
  tagline: "Private image compression powered by Rust.",
  // Change to your custom domain if you add one (docs/DEPLOYMENT.md, step 5).
  url: "https://featherpix.officialchiragp1605.workers.dev",
  repoUrl: "https://github.com/ChiragPatankar/featherpix",
  // To enable analytics, e.g.:
  // analytics: { provider: "plausible", domain: "featherpix.app" },
  analytics: null,
  googleSiteVerification: "pvntRlgDT-gtfFgr9zgYMnOi5fzrirWzV1wrekVAaAM",
};
