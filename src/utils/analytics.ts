import ReactGA from "react-ga4";
import posthog from "posthog-js";
import { track as vercelTrack } from "@vercel/analytics";

/**
 * Unified analytics helper that sends events to both GA4 and PostHog.
 * Business events we optimize against:
 *  - signed_up             (account creation, key conversion metric)
 *  - newsletter_subscribe  (audience building)
 *  - advertise_contact_click (sponsorship pipeline)
 *  - sponsor_spot_click    (advertiser interest in the featured slot)
 *  - featured_card_click   (does the featured slot earn its placement?)
 *  - compare_mode_toggled  (core engagement loop)
 *  - model_viewed          (engagement)
 *  - filter_used           (engagement)
 *  - external_link_clicked (conversion tracking)
 * Home-views experiment events (home_view_*, home_card_clicked, home_search_used,
 * home_compare_used, check_price_clicked): see POSTHOG_SETUP.md, sent via src/home/track.ts.
 * Never throws — analytics must not break the product.
 */
export interface TrackOptions {
  /** Send to PostHog immediately with `sendBeacon` (events fired while the page is being left). */
  beacon?: boolean;
  /**
   * Also send to Vercel Web Analytics with these properties (at most two strings: the
   * plan's limit). PostHog stays the source of truth.
   */
  vercel?: Record<string, string>;
}

export const track = (name: string, params?: Record<string, unknown>, options?: TrackOptions) => {
  try {
    ReactGA.event(name, params);
  } catch {
    /* no-op */
  }

  try {
    if (options?.beacon) posthog.capture(name, params, { transport: "sendBeacon", send_instantly: true });
    else posthog.capture(name, params);
  } catch {
    /* no-op */
  }

  if (options?.vercel) {
    try {
      vercelTrack(name, options.vercel);
    } catch {
      /* no-op */
    }
  }
};

/**
 * Super properties: sent with every later PostHog event from this browser. Never person
 * properties (the project uses `person_profiles: "identified_only"`).
 */
export const register = (properties: Record<string, unknown>) => {
  try {
    posthog.register(properties);
  } catch {
    /* no-op */
  }
};

export const unregister = (property: string) => {
  try {
    posthog.unregister(property);
  } catch {
    /* no-op */
  }
};

/**
 * Identify a user in analytics. Call this once when a user signs up or signs in.
 * @param userId - The internal user ID (not email, for privacy)
 * @param properties - Optional user properties (avoid PII)
 */
export const identifyUser = (userId: string, properties?: Record<string, unknown>) => {
  try {
    posthog.identify(userId, properties);
  } catch {
    /* no-op */
  }
};

/**
 * Track a successful signup. Call this ONCE when a new account is created.
 * @param userId - The internal user ID
 * @param method - How they signed up (e.g., 'email', 'google', 'twitter')
 */
export const trackSignup = (userId: string, method: string) => {
  try {
    posthog.identify(userId);
    posthog.capture("signed_up", { method });
  } catch {
    /* no-op */
  }
};
