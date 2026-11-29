// Car Finder filtering: pure functions, type-only imports (node strip-types runs the tests in
// tests/home/finderFilter.test.ts). Contract: _catalog_work/FEATURES_BRIEF_3.md section 4.
//
// Rules:
// - Missing data never matches. With a filter on, a car without that figure is left out and
//   counted in `missing`, so the view can say so ("15 cars have no US price on file ...").
// - A chip's count is computed with that chip's own filter skipped (what you would get if you
//   picked it), all other filters applied.
// - Values are used as the API gives them: US dollars as published (no basis conversion),
//   EPA miles only. Nothing is converted.
import type { CatalogModelCard } from "../../../types/catalog";

export type SeatsFilter = "any" | "5" | "6plus";
export type SortKey = "price" | "range" | "quick";
export type FilterKey = "budget" | "body" | "seats" | "minRange";

export interface FinderState {
  /** results must cost less than this (USD); null = any price */
  budget: number | null;
  /** a `body_style` from the data; null = any */
  body: string | null;
  seats: SeatsFilter;
  /** minimum EPA range in miles; null = any */
  minRange: number | null;
  sort: SortKey;
}

export const DEFAULT_STATE: FinderState = { budget: null, body: null, seats: "any", minRange: null, sort: "price" };

export const BUDGET_MIN = 30000;
export const BUDGET_MAX = 100000; // the slider's top stop = any price
export const BUDGET_STEP = 2500;
export const BUDGET_CHIPS = [35000, 50000, 65000] as const;
export const RANGE_CHIPS = [250, 300, 350, 400] as const;
export const SEAT_CHIPS: SeatsFilter[] = ["any", "5", "6plus"];
export const FILTER_KEYS: FilterKey[] = ["budget", "body", "seats", "minRange"];

/** One car as the finder sees it: the figures it filters and sorts on, or null when not on file. */
export interface FinderCar {
  model: CatalogModelCard;
  /** order in the feed's popularity sort: the tie-breaker everywhere */
  order: number;
  /** US list price in USD as published (`from_price`), else null */
  price: number | null;
  priceIsEstimate: boolean;
  /** EPA range in miles (`max_range`), else null */
  range: number | null;
  /** quickest 0-60 mph in seconds, else null */
  accel: number | null;
  /** distinct seat counts; empty = not on file */
  seats: number[];
  body: string | null;
}

const positive = (v: number | null | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

/** Reads the figures off a model card. `order` is its index in popularity order. */
export function toFinderCar(model: CatalogModelCard, order: number): FinderCar {
  const p = model.from_price;
  const usd = p && p.currency === "USD" && (!p.market || p.market === "US") ? positive(p.value) : null;
  const r = model.max_range;
  const epaMiles = r && r.unit === "mi" && r.cycle === "EPA" && (!r.market || r.market === "US") ? positive(r.value) : null;
  const a = model.quickest_0_60;
  const accel = a && (!a.unit || a.unit === "s") ? positive(a.value) : null;
  const seats = [...new Set((model.seats ?? []).filter((n): n is number => typeof n === "number" && n > 0))].sort((x, y) => x - y);
  return {
    model,
    order,
    price: usd,
    priceIsEstimate: usd != null && !!p?.is_estimate,
    range: epaMiles,
    accel,
    seats,
    body: model.body_style || null,
  };
}

export const isActive = (s: FinderState, key: FilterKey): boolean => {
  switch (key) {
    case "budget":
      return s.budget != null;
    case "body":
      return s.body != null;
    case "seats":
      return s.seats !== "any";
    case "minRange":
      return s.minRange != null;
  }
};

export const activeFilters = (s: FinderState): FilterKey[] => FILTER_KEYS.filter((k) => isActive(s, k));

/** Does the car have the figure this filter needs? (Only asked when the filter is on.) */
export function hasFigure(car: FinderCar, key: FilterKey): boolean {
  switch (key) {
    case "budget":
      return car.price != null;
    case "body":
      return car.body != null;
    case "seats":
      return car.seats.length > 0;
    case "minRange":
      return car.range != null;
  }
}

export function seatsMatch(seats: number[], f: SeatsFilter): boolean {
  if (f === "any") return true;
  if (f === "5") return seats.includes(5);
  return seats.some((n) => n >= 6);
}

/** One filter's test. Off → true. On and the figure is missing → false. */
export function passes(car: FinderCar, s: FinderState, key: FilterKey): boolean {
  if (!isActive(s, key)) return true;
  if (!hasFigure(car, key)) return false;
  switch (key) {
    case "budget":
      return (car.price as number) < (s.budget as number);
    case "body":
      return car.body === s.body;
    case "seats":
      return seatsMatch(car.seats, s.seats);
    case "minRange":
      return (car.range as number) >= (s.minRange as number);
  }
}

/** All filters, except `skip` when given. */
export const matches = (car: FinderCar, s: FinderState, skip?: FilterKey): boolean =>
  FILTER_KEYS.every((k) => k === skip || passes(car, s, k));

const nullsLast = (a: number | null, b: number | null, dir: 1 | -1): number => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (a - b) * dir;
};

/** Lowest price / longest range / quickest; cars without the figure go last; ties by popularity. */
export function compareCars(sort: SortKey) {
  return (a: FinderCar, b: FinderCar): number => {
    const d =
      sort === "price" ? nullsLast(a.price, b.price, 1) : sort === "range" ? nullsLast(a.range, b.range, -1) : nullsLast(a.accel, b.accel, 1);
    return d || a.order - b.order;
  };
}

export const SORT_LABELS: Record<SortKey, string> = { price: "Lowest price", range: "Longest range", quick: "Quickest" };

export interface FinderSummary {
  cheapest: FinderCar | null;
  longest: FinderCar | null;
  makes: number;
}

export interface FinderResult {
  results: FinderCar[];
  count: number;
  /** per active filter: cars that pass every OTHER filter but have no figure for this one */
  missing: Partial<Record<FilterKey, number>>;
  /** the top result has no figure for the current sort (so "Top match" would be misleading) */
  sortFigureMissingOnTop: boolean;
  summary: FinderSummary;
}

/** Filter + sort + the missing-data counts and the summary of the results. */
export function applyFinder(cars: FinderCar[], s: FinderState): FinderResult {
  const results = cars.filter((c) => matches(c, s)).sort(compareCars(s.sort));
  const missing: Partial<Record<FilterKey, number>> = {};
  for (const k of activeFilters(s)) {
    const n = cars.filter((c) => !hasFigure(c, k) && matches(c, s, k)).length;
    if (n > 0) missing[k] = n;
  }
  const top = results[0];
  const sortFig = top ? (s.sort === "price" ? top.price : s.sort === "range" ? top.range : top.accel) : null;
  return {
    results,
    count: results.length,
    missing,
    sortFigureMissingOnTop: !!top && sortFig == null,
    summary: summarise(results),
  };
}

export function summarise(list: FinderCar[]): FinderSummary {
  let cheapest: FinderCar | null = null;
  let longest: FinderCar | null = null;
  for (const c of list) {
    if (c.price != null && (!cheapest || compareCars("price")(c, cheapest) < 0)) cheapest = c;
    if (c.range != null && (!longest || compareCars("range")(c, longest) < 0)) longest = c;
  }
  return { cheapest, longest, makes: new Set(list.map((c) => c.model.make?.slug ?? c.model.key.split("/")[0])).size };
}

export const countMatching = (cars: FinderCar[], s: FinderState): number => cars.reduce((n, c) => n + (matches(c, s) ? 1 : 0), 0);

export interface ChipCounts {
  /** key = budget in USD, or "any" */
  budget: Record<string, number>;
  /** key = body_style, or "any"; every body style present in `cars` is listed */
  body: Record<string, number>;
  seats: Record<SeatsFilter, number>;
  /** key = minimum miles, or "any" */
  minRange: Record<string, number>;
}

/** The count each chip would give if picked: its own filter replaced, the others kept. */
export function chipCounts(cars: FinderCar[], s: FinderState): ChipCounts {
  const withValue = <K extends keyof FinderState>(key: K, v: FinderState[K]) => countMatching(cars, { ...s, [key]: v });
  const budget: Record<string, number> = { any: withValue("budget", null) };
  for (const b of BUDGET_CHIPS) budget[String(b)] = withValue("budget", b);
  if (s.budget != null) budget[String(s.budget)] = withValue("budget", s.budget);
  const body: Record<string, number> = { any: withValue("body", null) };
  for (const b of bodyStyles(cars)) body[b] = withValue("body", b);
  const seats = { any: withValue("seats", "any"), "5": withValue("seats", "5"), "6plus": withValue("seats", "6plus") } as Record<SeatsFilter, number>;
  const minRange: Record<string, number> = { any: withValue("minRange", null) };
  for (const r of RANGE_CHIPS) minRange[String(r)] = withValue("minRange", r);
  return { budget, body, seats, minRange };
}

/** Body styles present in the data, most common first (ties alphabetical). */
export function bodyStyles(cars: FinderCar[]): string[] {
  const n = new Map<string, number>();
  for (const c of cars) if (c.body) n.set(c.body, (n.get(c.body) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([b]) => b);
}

/** For an empty (or thin) result: how many cars each single active filter is holding back. */
export function relaxations(cars: FinderCar[], s: FinderState): { key: FilterKey; count: number }[] {
  return activeFilters(s)
    .map((key) => ({ key, count: countMatching(cars, clearFilter(s, key)) }))
    .sort((a, b) => b.count - a.count);
}

export function clearFilter(s: FinderState, key: FilterKey): FinderState {
  switch (key) {
    case "budget":
      return { ...s, budget: null };
    case "body":
      return { ...s, body: null };
    case "seats":
      return { ...s, seats: "any" };
    case "minRange":
      return { ...s, minRange: null };
  }
}

/** Slider value ↔ budget: the top stop means any price. */
export const budgetFromSlider = (v: number): number | null => (v >= BUDGET_MAX ? null : v);
export const sliderFromBudget = (b: number | null): number => (b == null ? BUDGET_MAX : Math.min(Math.max(b, BUDGET_MIN), BUDGET_MAX));

/** `/compare/{a}-vs-{b}`: the two model slugs in alphabetical order (the compare page's canonical form). */
export function comparePath(slugA: string, slugB: string): string {
  const [a, b] = [slugA, slugB].sort();
  return `/compare/${a}-vs-${b}`;
}

/** Quick starts: each sets one filter (toggling it off again when it is already set). */
export type PresetKey = "under35" | "range400" | "seats6" | "pickup";
export const PRESETS: { key: PresetKey; filter: FilterKey }[] = [
  { key: "under35", filter: "budget" },
  { key: "range400", filter: "minRange" },
  { key: "seats6", filter: "seats" },
  { key: "pickup", filter: "body" },
];

export function presetIsOn(s: FinderState, p: PresetKey): boolean {
  switch (p) {
    case "under35":
      return s.budget === 35000;
    case "range400":
      return s.minRange === 400;
    case "seats6":
      return s.seats === "6plus";
    case "pickup":
      return s.body === "pickup";
  }
}

export function applyPreset(s: FinderState, p: PresetKey): FinderState {
  if (presetIsOn(s, p)) return clearFilter(s, PRESETS.find((x) => x.key === p)!.filter);
  switch (p) {
    case "under35":
      return { ...s, budget: 35000 };
    case "range400":
      return { ...s, minRange: 400 };
    case "seats6":
      return { ...s, seats: "6plus" };
    case "pickup":
      return { ...s, body: "pickup" };
  }
}
