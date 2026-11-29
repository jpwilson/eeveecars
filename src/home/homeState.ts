// Browser side of the home-views experiment: the assignment for this browser, kept in
// localStorage `evl.home` (in memory when storage throws), and the PostHog super properties.
// `initHomeExperiment()` runs once in main.tsx, on any page, before React renders, so the
// assignment and the super properties exist before the first `$pageview`.
import {
  EXPERIMENT,
  HomeState,
  HomeView,
  INTERNAL_KEY,
  STORAGE_KEY,
  cryptoRandom,
  internalFlagFromParam,
  parseStored,
  resolveState,
  safeStore,
  weightsLabel,
} from "./experiment";
import { register, track, unregister } from "../utils/analytics";

const store = safeStore(() => (typeof window !== "undefined" ? window.localStorage : null));

let state: HomeState | null = null;
let initialView: HomeView = "lineup";
let initialized = false;

declare global {
  interface Window {
    /**
     * TEST ONLY. Headless browsers report `navigator.webdriver = true`, and the experiment
     * sends nothing for them. A test that wants to see the events sets this flag in an init
     * script before the app loads. Never set by the app.
     */
    __EVL_TEST_ALLOW_WEBDRIVER_TRACKING__?: boolean;
  }
}

/** False for automated browsers (`navigator.webdriver`), unless the test-only flag is set. */
export function trackingAllowed(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if (!navigator.webdriver) return true;
  return window.__EVL_TEST_ALLOW_WEBDRIVER_TRACKING__ === true;
}

export function isInternal(): boolean {
  return store.getItem(INTERNAL_KEY) === "1";
}

function save() {
  if (state) store.setItem(STORAGE_KEY, JSON.stringify(state));
}

function registerSuperProperties() {
  if (!trackingAllowed()) return;
  if (isInternal()) register({ internal: true });
  else unregister("internal");
  if (!state || !EXPERIMENT.enabled) return;
  register({
    home_exp: state.exp,
    home_view_assigned: state.assigned,
    home_assignment_source: state.source,
    home_view_current: state.current,
  });
}

/**
 * Once per page load. Reads `?evl_internal=` (sets or clears `evl.internal`) and `?view=`
 * (counts only on `/`), assigns a view if this browser has none for this experiment, saves,
 * registers the super properties and fires `home_view_assigned` for a new assignment.
 * Returns the view `/` should show when the current page is `/`, else null.
 */
export function initHomeExperiment(): HomeView | null {
  const onHome = window.location.pathname === "/";
  if (initialized) return onHome ? currentView() : null;
  initialized = true;
  const params = new URLSearchParams(window.location.search);

  const internal = internalFlagFromParam(params.get("evl_internal"));
  if (internal === true) store.setItem(INTERNAL_KEY, "1");
  if (internal === false) store.removeItem(INTERNAL_KEY);

  const result = resolveState({
    stored: parseStored(store.getItem(STORAGE_KEY)),
    param: params.get("view"),
    onHome,
    exp: EXPERIMENT,
    random: cryptoRandom,
    now: new Date(),
  });
  state = result.state;
  initialView = result.view;
  if (result.changed) save();

  registerSuperProperties();
  if (result.created && state && trackingAllowed()) {
    track("home_view_assigned", {
      view: state.assigned,
      source: state.source,
      weights: weightsLabel(EXPERIMENT.weights),
      exp: state.exp,
    });
  }
  return onHome ? initialView : null;
}

export function getHomeState(): HomeState | null {
  return state;
}

/** What bare `/` shows now: the remembered view (Lineup when the experiment is off). */
export function currentView(): HomeView {
  if (!EXPERIMENT.enabled) return "lineup";
  return state?.current ?? initialView;
}

/** A tab click or a `?view=` link: `current` follows it; `assigned` never changes. */
export function setCurrentView(view: HomeView) {
  if (!state || !EXPERIMENT.enabled || state.current === view) return;
  state = { ...state, current: view };
  save();
  if (trackingAllowed()) register({ home_view_current: view });
}

/** Records the first `home_view_shown` for this browser; true the first time only. */
export function markFirstExposure(): boolean {
  if (!state) return false;
  if (state.first_shown_at) return false;
  state = { ...state, first_shown_at: new Date().toISOString() };
  save();
  return true;
}

/** sessionStorage, never throwing (tab-switch counter, last home click). */
export const sessionStore = safeStore(() => (typeof window !== "undefined" ? window.sessionStorage : null));
