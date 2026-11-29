// The home-views experiment: which of the four home views a browser sees on `/`.
// Pure (no runtime imports, no DOM), so `node --test --experimental-strip-types`
// can load it directly (npm run test:home). The browser side lives in homeState.ts.
//
// Contract: _catalog_work/FEATURES_BRIEF_3.md section 2.

export type HomeView = "lineup" | "magazine" | "finder" | "showroom";
export type AssignmentSource = "random" | "link";

/** Tab order, left to right. */
export const HOME_VIEWS: readonly HomeView[] = ["lineup", "magazine", "finder", "showroom"];

/** `label` on desktop and in the drawer; `short` in the 390 px segmented control. */
export const VIEW_LABELS: Record<HomeView, { label: string; short: string }> = {
  lineup: { label: "Lineup", short: "Lineup" },
  magazine: { label: "Magazine", short: "Magazine" },
  finder: { label: "Car Finder", short: "Finder" },
  showroom: { label: "Showroom", short: "Showroom" },
};

export interface Experiment {
  id: string;
  enabled: boolean;
  weights: Record<HomeView, number>;
}

/**
 * `enabled: false` → `/` shows Lineup, the tabs are hidden, `?view=` still works,
 * nothing is assigned or registered.
 */
export const EXPERIMENT: Experiment = {
  id: "home_views_v1",
  enabled: true,
  weights: { lineup: 25, magazine: 25, finder: 25, showroom: 25 },
};

/** localStorage key of the assignment; `evl.internal` marks the owner's own browsers. */
export const STORAGE_KEY = "evl.home";
export const INTERNAL_KEY = "evl.internal";

/**
 * What is stored under `evl.home`. `assigned` never changes for an experiment id;
 * `current` follows every tab click and `?view=` link and is what bare `/` shows next.
 * `first_shown_at` (beyond the brief's five fields) records the first `home_view_shown`,
 * so `is_first_exposure` survives reloads.
 */
export interface HomeState {
  exp: string;
  assigned: HomeView;
  source: AssignmentSource;
  assigned_at: string;
  current: HomeView;
  first_shown_at: string | null;
}

export function parseView(value: unknown): HomeView | null {
  return typeof value === "string" && (HOME_VIEWS as readonly string[]).includes(value) ? (value as HomeView) : null;
}

/** "25/25/25/25" in tab order. */
export function weightsLabel(weights: Record<HomeView, number>): string {
  return HOME_VIEWS.map((v) => weights[v] ?? 0).join("/");
}

/**
 * Weighted pick from `r` in [0, 1). Negative or non-finite weights count as 0; if every
 * weight is 0 the first view (Lineup) is returned.
 */
export function pickWeighted(weights: Record<HomeView, number>, r: number): HomeView {
  const w = HOME_VIEWS.map((v) => {
    const x = weights[v];
    return typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0;
  });
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return HOME_VIEWS[0];
  const target = Math.min(Math.max(r, 0), 0.999999999) * total;
  let acc = 0;
  for (let i = 0; i < HOME_VIEWS.length; i++) {
    acc += w[i];
    if (target < acc) return HOME_VIEWS[i];
  }
  // floating-point edge: the last view with a weight
  for (let i = HOME_VIEWS.length - 1; i >= 0; i--) if (w[i] > 0) return HOME_VIEWS[i];
  return HOME_VIEWS[0];
}

/** A stored value that is a complete state (any experiment id). */
export function isHomeState(x: unknown): x is HomeState {
  if (!x || typeof x !== "object") return false;
  const s = x as Record<string, unknown>;
  return (
    typeof s.exp === "string" &&
    parseView(s.assigned) !== null &&
    (s.source === "random" || s.source === "link") &&
    typeof s.assigned_at === "string" &&
    parseView(s.current) !== null &&
    (s.first_shown_at === undefined || s.first_shown_at === null || typeof s.first_shown_at === "string")
  );
}

/** JSON text from storage → a state, or null when missing, unparseable or incomplete. */
export function parseStored(text: string | null | undefined): HomeState | null {
  if (!text) return null;
  try {
    const x = JSON.parse(text);
    if (!isHomeState(x)) return null;
    return { ...x, first_shown_at: x.first_shown_at ?? null };
  } catch {
    return null;
  }
}

export interface ResolveInput {
  /** what storage holds (already parsed), or null */
  stored: HomeState | null;
  /** the raw `?view=` value of the current URL (null when absent) */
  param: string | null;
  /** `?view=` only counts on `/` */
  onHome: boolean;
  exp: Experiment;
  /** uniform [0, 1); called at most once, and only for a new random assignment */
  random: () => number;
  now: Date;
}

export interface ResolveResult {
  /** null only when the experiment is disabled and nothing was stored */
  state: HomeState | null;
  /** a new assignment was made on this load (fire `home_view_assigned`) */
  created: boolean;
  /** the state differs from `stored` and should be saved */
  changed: boolean;
  /** the view `/` shows on this load */
  view: HomeView;
}

/**
 * Runs once per page load, on any page. A browser with no state for this experiment id
 * (or a different id) is assigned: `?view=x` on `/` → `x` with source "link", else a
 * weighted random pick. An existing assignment never changes; a valid `?view=` on `/`
 * moves `current`. Unknown `view` values are ignored.
 */
export function resolveState(input: ResolveInput): ResolveResult {
  const param = input.onHome ? parseView(input.param) : null;
  const stored = input.stored && isHomeState(input.stored) ? input.stored : null;

  if (!input.exp.enabled) {
    return { state: stored, created: false, changed: false, view: param ?? "lineup" };
  }

  if (stored && stored.exp === input.exp.id) {
    if (param && param !== stored.current) {
      const state = { ...stored, current: param };
      return { state, created: false, changed: true, view: param };
    }
    return { state: stored, created: false, changed: false, view: param ?? stored.current };
  }

  const assigned = param ?? pickWeighted(input.exp.weights, input.random());
  const state: HomeState = {
    exp: input.exp.id,
    assigned,
    source: param ? "link" : "random",
    assigned_at: input.now.toISOString(),
    current: assigned,
    first_shown_at: null,
  };
  return { state, created: true, changed: true, view: assigned };
}

/** `?evl_internal=1` → true, `?evl_internal=0` → false, anything else → null (no change). */
export function internalFlagFromParam(value: string | null | undefined): boolean | null {
  if (value === "1") return true;
  if (value === "0") return false;
  return null;
}

// ------------------------------------------------------------------ storage

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * A store that never throws: reads and writes go to `get()` (e.g. localStorage) and fall
 * back to an in-memory map for the rest of the session when it is missing or throws
 * (private mode, blocked storage, quota).
 */
export function safeStore(get: () => KeyValueStore | null | undefined): KeyValueStore & { memoryOnly(): boolean } {
  const memory = new Map<string, string | null>();
  let failed = false;
  const backing = () => {
    if (failed) return null;
    try {
      const s = get();
      if (!s) failed = true;
      return s ?? null;
    } catch {
      failed = true;
      return null;
    }
  };
  return {
    getItem(key) {
      if (memory.has(key)) return memory.get(key) ?? null;
      const s = backing();
      if (!s) return null;
      try {
        return s.getItem(key);
      } catch {
        failed = true;
        return null;
      }
    },
    setItem(key, value) {
      memory.set(key, value);
      const s = backing();
      if (!s) return;
      try {
        s.setItem(key, value);
        memory.delete(key);
      } catch {
        failed = true;
      }
    },
    removeItem(key) {
      memory.set(key, null);
      const s = backing();
      if (!s) return;
      try {
        s.removeItem(key);
        memory.delete(key);
      } catch {
        failed = true;
      }
    },
    memoryOnly: () => failed,
  };
}

/** Uniform [0, 1) from `crypto.getRandomValues`, falling back to Math.random. */
export function cryptoRandom(): number {
  try {
    const a = new Uint32Array(1);
    globalThis.crypto.getRandomValues(a);
    return a[0] / 4294967296;
  } catch {
    return Math.random();
  }
}
