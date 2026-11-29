// Event helpers for the home views. Every home event goes through `track()` in
// src/utils/analytics.ts (GA4 + PostHog) and is skipped for automated browsers
// (`trackingAllowed()`). Event dictionary: POSTHOG_SETUP.md.
import { track } from "../utils/analytics";
import { HomeView } from "./experiment";
import { sessionStore, trackingAllowed } from "./homeState";

export type CardTarget = "model" | "make" | "changes" | "best" | "compare" | "cars";
export type CardCta = "card" | "check_price" | "see_all";

export interface HomeCardClick {
  view: HomeView;
  /** where on the view, e.g. "hero", "on_the_floor", "price_watch", "results", "grid" */
  section: string;
  /** 1-based position inside the section (null when not a list) */
  position?: number | null;
  /** the model's catalog key ("tesla/model-y"), null for links that are not one model */
  model_key?: string | null;
  target: CardTarget;
  cta?: CardCta;
}

export const LAST_HOME_CLICK_KEY = "evl.lastHomeClick";
/** BuyBlock credits a click to a home view for this long. */
export const ATTRIBUTION_MS = 30 * 60 * 1000;

export interface LastHomeClick {
  view: HomeView;
  section: string;
  model_key: string | null;
  ts: number;
}

/** Fires `home_card_clicked` and remembers it in sessionStorage for the BuyBlock. */
export function trackHomeCardClick(c: HomeCardClick) {
  const props = {
    view: c.view,
    section: c.section,
    position: c.position ?? null,
    model_key: c.model_key ?? null,
    target: c.target,
    cta: c.cta ?? "card",
  };
  const last: LastHomeClick = { view: c.view, section: c.section, model_key: c.model_key ?? null, ts: Date.now() };
  sessionStore.setItem(LAST_HOME_CLICK_KEY, JSON.stringify(last));
  if (!trackingAllowed()) return;
  track("home_card_clicked", props, { vercel: { view: c.view, section: c.section } });
}

/** The last home click for `modelKey`, when it is under 30 minutes old. */
export function homeAttribution(modelKey: string | null | undefined, now = Date.now()): LastHomeClick | null {
  if (!modelKey) return null;
  try {
    const raw = sessionStore.getItem(LAST_HOME_CLICK_KEY);
    if (!raw) return null;
    const last = JSON.parse(raw) as LastHomeClick;
    if (!last || last.model_key !== modelKey || typeof last.ts !== "number") return null;
    if (now - last.ts > ATTRIBUTION_MS || now < last.ts) return null;
    return last;
  } catch {
    return null;
  }
}

/**
 * `filter_used` with the home fields. `filter` names the control ("budget", "body_style",
 * "seats", "min_range", "preset", "sort", "make", "market", ...), `value` the chosen value,
 * `result_count` the number of cars shown after it applied. Extra keys are passed through.
 */
export function trackHomeFilter(
  p: { view: HomeView; filter: string; value: string | number | boolean | null; result_count: number | null } & Record<
    string,
    unknown
  >
) {
  if (!trackingAllowed()) return;
  track("filter_used", p);
}

/** `home_search_used`; never the query text. Prefer `useHomeSearchTracking` (debounced). */
export function trackHomeSearch(p: { view: HomeView; query_length: number; result_count: number }) {
  if (!trackingAllowed()) return;
  track("home_search_used", p);
}

/** `home_compare_used`: `count` = cars selected after the action. */
export function trackHomeCompare(p: { view: HomeView; action: "add" | "remove" | "open"; count: number }) {
  if (!trackingAllowed()) return;
  track("home_compare_used", p);
}
