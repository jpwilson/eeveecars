// Exposure and engagement timing for the home views (module singleton, browser only).
//
//  home_view_shown    once per showing of a view on `/`, when the view reports ready
//                     (or after READY_TIMEOUT_MS, or when it is left first: ready_ms null)
//  home_view_switched a tab click (from the NavBar on any page)
//  home_view_engaged  when the view is left: tab switch, route change, tab hidden, pagehide;
//                     PostHog sendBeacon; engaged_ms = visible time of that stretch
//
// React StrictMode mounts effects twice in development: `leave()` waits one task before
// ending, and a `show()` of the same view in between cancels it, so nothing doubles.
import { track } from "../utils/analytics";
import { HomeView } from "./experiment";
import { currentView, markFirstExposure, sessionStore, setCurrentView, trackingAllowed } from "./homeState";

export type ShowEntry = "assigned" | "remembered" | "link" | "tab";
type EndReason = "switch" | "route" | "hidden" | "pagehide";

const ENGAGED_CAP_MS = 30 * 60 * 1000;
const READY_TIMEOUT_MS = 15000;
const SWITCH_INDEX_KEY = "evl.home.switches";

interface Showing {
  view: HomeView;
  entry: ShowEntry;
  requestedAt: number;
  shownFired: boolean;
  readyTimer: ReturnType<typeof setTimeout> | null;
  // whole showing (for home_view_switched)
  totalVisibleMs: number;
  totalMaxScroll: number;
  // current visible stretch (for home_view_engaged)
  segSince: number | null;
  segVisibleMs: number;
  segMaxScroll: number;
  segInteractions: number;
  segOpen: boolean;
}

let showing: Showing | null = null;
let pendingLeave: { view: HomeView; timer: ReturnType<typeof setTimeout> } | null = null;
let pendingTab: { view: HomeView; at: number } | null = null;
let listening = false;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const viewport = (): "mobile" | "desktop" => {
  try {
    return window.matchMedia("(min-width: 62em)").matches ? "desktop" : "mobile";
  } catch {
    return window.innerWidth >= 992 ? "desktop" : "mobile";
  }
};

function scrollPct(): number {
  const doc = document.documentElement;
  const h = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  if (!h) return 0;
  return Math.min(100, Math.round(((window.scrollY + window.innerHeight) / h) * 100));
}

function visibleNow(s: Showing): number {
  return s.segVisibleMs + (s.segSince !== null ? now() - s.segSince : 0);
}

function sampleScroll() {
  if (!showing) return;
  const p = scrollPct();
  if (p > showing.segMaxScroll) showing.segMaxScroll = p;
  if (p > showing.totalMaxScroll) showing.totalMaxScroll = p;
}

let scrollQueued = false;
function onScroll() {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    sampleScroll();
  });
}

function onInteraction(e: Event) {
  if (!showing) return;
  const t = e.target as Element | null;
  if (t && typeof t.closest === "function" && t.closest("[data-home-view]")) showing.segInteractions++;
}

function onVisibility() {
  if (!showing) return;
  if (document.visibilityState === "hidden") {
    endStretch("hidden");
  } else if (!showing.segOpen) {
    startStretch(showing);
  }
}

function onPageHide() {
  if (showing) endStretch("pagehide");
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("pointerdown", onInteraction, { capture: true, passive: true });
  document.addEventListener("keydown", onInteraction, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
}

function startStretch(s: Showing) {
  s.segOpen = true;
  s.segVisibleMs = 0;
  s.segInteractions = 0;
  s.segMaxScroll = scrollPct();
  if (s.segMaxScroll > s.totalMaxScroll) s.totalMaxScroll = s.segMaxScroll;
  s.segSince = document.visibilityState === "visible" ? now() : null;
}

function fireShown(s: Showing, readyMs: number | null) {
  if (s.shownFired) return;
  s.shownFired = true;
  if (s.readyTimer) clearTimeout(s.readyTimer);
  s.readyTimer = null;
  const first = markFirstExposure();
  if (!trackingAllowed()) return;
  track(
    "home_view_shown",
    {
      view: s.view,
      entry: s.entry,
      is_first_exposure: first,
      viewport: viewport(),
      ready_ms: readyMs,
    },
    { vercel: { view: s.view, entry: s.entry } }
  );
}

/** Ends the current visible stretch and sends `home_view_engaged` for it. */
function endStretch(reason: EndReason) {
  const s = showing;
  if (!s || !s.segOpen) return;
  sampleScroll();
  const ms = visibleNow(s);
  s.totalVisibleMs += ms;
  s.segOpen = false;
  s.segSince = null;
  if (!s.shownFired) fireShown(s, null);
  if (!trackingAllowed()) return;
  track(
    "home_view_engaged",
    {
      view: s.view,
      engaged_ms: Math.min(Math.round(ms), ENGAGED_CAP_MS),
      max_scroll_pct: s.segMaxScroll,
      interactions: s.segInteractions,
      ended_by: reason,
    },
    { beacon: true }
  );
}

function end(reason: EndReason) {
  if (!showing) return;
  endStretch(reason);
  if (showing.readyTimer) clearTimeout(showing.readyTimer);
  showing = null;
}

/**
 * A view became visible on `/`. Called by HomeShell for every view change and mount.
 * `requestedAt` is a performance.now() time: 0 (navigation start) on the first load,
 * the click time for a tab.
 */
export function show(view: HomeView, entry: ShowEntry, requestedAt: number) {
  listen();
  if (pendingLeave) {
    clearTimeout(pendingLeave.timer);
    const same = pendingLeave.view === view;
    pendingLeave = null;
    if (same && showing?.view === view) return; // StrictMode remount
    if (showing) end("route");
  }
  if (showing?.view === view) return;
  if (showing) end("route");
  const s: Showing = {
    view,
    entry,
    requestedAt,
    shownFired: false,
    readyTimer: null,
    totalVisibleMs: 0,
    totalMaxScroll: 0,
    segSince: null,
    segVisibleMs: 0,
    segMaxScroll: 0,
    segInteractions: 0,
    segOpen: false,
  };
  showing = s;
  startStretch(s);
  s.readyTimer = setTimeout(() => {
    if (showing === s) fireShown(s, null);
  }, READY_TIMEOUT_MS);
}

/** The view's first screen is on the page (see `useHomeViewReady`). */
export function ready(view: HomeView) {
  const s = showing;
  if (!s || s.view !== view || s.shownFired) return;
  fireShown(s, Math.max(0, Math.round(now() - s.requestedAt)));
}

/** HomeShell unmounted or changed view: end it unless the same view shows again at once. */
export function leave(view: HomeView) {
  if (pendingLeave) clearTimeout(pendingLeave.timer);
  pendingLeave = {
    view,
    timer: setTimeout(() => {
      pendingLeave = null;
      if (showing?.view === view) end("route");
    }, 0),
  };
}

/**
 * A view tab was clicked (NavBar, any page). Fires `home_view_switched`, ends the current
 * view's engagement with "switch", and makes `to` the remembered view.
 */
export function switchTo(to: HomeView, sourcePage: "home" | "other") {
  const from = sourcePage === "home" && showing ? showing.view : currentView();
  if (sourcePage === "home" && from === to) return;
  let seconds: number | null = null;
  let maxScroll: number | null = null;
  if (sourcePage === "home" && showing) {
    sampleScroll();
    seconds = Math.round((showing.totalVisibleMs + (showing.segOpen ? visibleNow(showing) : 0)) / 100) / 10;
    maxScroll = showing.totalMaxScroll;
  }
  const index = (Number(sessionStore.getItem(SWITCH_INDEX_KEY)) || 0) + 1;
  sessionStore.setItem(SWITCH_INDEX_KEY, String(index));
  if (trackingAllowed()) {
    track(
      "home_view_switched",
      {
        from,
        to,
        seconds_on_from: seconds,
        max_scroll_pct_from: maxScroll,
        switch_index: index,
        source_page: sourcePage,
      },
      { vercel: { from, to } }
    );
  }
  if (sourcePage === "home") end("switch");
  pendingTab = { view: to, at: now() };
  setCurrentView(to);
}

/** The tab click that led to showing `view`, if any (consumed). */
export function takePendingTab(view: HomeView): { at: number } | null {
  const t = pendingTab;
  pendingTab = null;
  return t && t.view === view ? { at: t.at } : null;
}
