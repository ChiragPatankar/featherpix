import { type AnalyticsConfig, SITE } from "../../site.config";

/**
 * Privacy-friendly usage analytics, off unless `analytics` is set in
 * `site.config.ts`.
 *
 * Plausible and Umami are cookieless and collect no personal data, so no
 * consent banner is needed. We only ever send coarse, non-identifying
 * properties (output format, batch size): never file names, sizes, image
 * contents or anything derived from them.
 */
export type AnalyticsEvent = "image_compressed" | "zip_downloaded" | "compare_opened";
export type EventProps = Readonly<Record<string, string | number | boolean>>;

declare global {
  interface Window {
    plausible?: (event: string, options?: { props?: EventProps }) => void;
    umami?: { track: (event: string, data?: EventProps) => void };
  }
}

/** Sends an event to the configured provider; a silent no-op otherwise. */
export function track(
  event: AnalyticsEvent,
  props: EventProps = {},
  config: AnalyticsConfig | null = SITE.analytics,
  target: Pick<Window, "plausible" | "umami"> = window,
): void {
  if (!config) return;
  try {
    if (config.provider === "plausible") target.plausible?.(event, { props });
    else target.umami?.track(event, props);
  } catch {
    // Analytics must never break the app (e.g. blocked by an extension).
  }
}
