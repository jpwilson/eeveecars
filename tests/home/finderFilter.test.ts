// npm run test:finder (also picked up by npm run test:home)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STATE,
  applyFinder,
  applyPreset,
  bodyStyles,
  budgetFromSlider,
  chipCounts,
  comparePath,
  countMatching,
  presetIsOn,
  relaxations,
  sliderFromBudget,
  toFinderCar,
} from "../../src/home/views/finder/finderFilter.ts";
import type { FinderCar, FinderState } from "../../src/home/views/finder/finderFilter.ts";
import type { CatalogModelCard } from "../../src/types/catalog.ts";

interface Spec {
  key: string;
  price?: number | null;
  currency?: string;
  estimate?: boolean;
  range?: number | null;
  unit?: string;
  cycle?: string;
  accel?: number | null;
  seats?: number[] | null;
  body?: string | null;
}

function card(s: Spec): CatalogModelCard {
  const [make, model] = s.key.split("/");
  return {
    slug: `${make}-${model}`,
    key: s.key,
    url_slug: model,
    path: `/make/${make}/${model}`,
    name: model,
    make: { slug: make, name: make, path: `/make/${make}`, status: "active", brand_status: "active", status_date: null },
    status: "current",
    own_status: "current",
    brand_status: "active",
    body_style: s.body === undefined ? "suv" : s.body,
    is_commercial: false,
    aliases: [],
    years: { start: 2024, end: null },
    markets: ["US"],
    default_generation: null,
    image: null,
    headline_market: "US",
    variant_count: 1,
    seats: s.seats === undefined ? [5] : s.seats,
    market_status: "current",
    from_price:
      s.price == null
        ? null
        : { value: s.price, currency: s.currency ?? "USD", basis: "msrp_excl_destination", market: "US", model_year: 2026, is_estimate: !!s.estimate, variant: null },
    max_range:
      s.range == null
        ? null
        : { value: s.range, unit: s.unit ?? "mi", cycle: s.cycle ?? "EPA", market: "US", model_year: 2026, is_estimate: false, variant: null },
    quickest_0_60: s.accel == null ? null : { value: s.accel, unit: "s", variant: null },
    quickest_0_100: null,
  };
}

const SPECS: Spec[] = [
  { key: "chevy/bolt", price: 28995, range: 262, accel: null, seats: [5], body: "hatchback" },
  { key: "kia/ev3", price: 29890, range: 321, seats: [5] },
  { key: "kia/ev9", price: 54990, range: 305, accel: 5.0, seats: [6, 7] },
  { key: "tesla/model-3", price: 38380, range: 363, accel: 2.9, seats: [5], body: "sedan" },
  { key: "lucid/air", price: 70900, range: 520, accel: 1.89, seats: [5], body: "sedan" },
  { key: "rivian/r1t", price: 71700, range: 410, accel: 2.6, seats: [5], body: "pickup" },
  { key: "ford/f150", price: null, range: 320, seats: [5], body: "pickup" }, // no price
  { key: "vw/buzz", price: 59995, range: null, seats: [6, 7], body: "minivan" }, // no range
  { key: "mystery/one", price: 33000, range: 410, seats: [], body: null }, // no seats, no body
  { key: "estimate/one", price: 31000, estimate: true, range: 300, seats: [7] },
];
const CARS: FinderCar[] = SPECS.map((s, i) => toFinderCar(card(s), i));
const st = (p: Partial<FinderState>): FinderState => ({ ...DEFAULT_STATE, ...p });
const keys = (list: FinderCar[]) => list.map((c) => c.model.key);

test("no filters: every car, missing figures included, cheapest first and no-price last", () => {
  const r = applyFinder(CARS, DEFAULT_STATE);
  assert.equal(r.count, CARS.length);
  assert.equal(r.results[0].model.key, "chevy/bolt");
  assert.equal(r.results.at(-1)!.model.key, "ford/f150");
  assert.deepEqual(r.missing, {});
});

test("figures: only USD prices and EPA miles count; others are 'not on file'", () => {
  const eur = toFinderCar(card({ key: "x/eur", price: 40000, currency: "EUR", range: 500, unit: "km", cycle: "WLTP" }), 0);
  assert.equal(eur.price, null);
  assert.equal(eur.range, null);
  const zero = toFinderCar(card({ key: "x/zero", price: 0, range: 0 }), 0);
  assert.equal(zero.price, null);
  assert.equal(zero.range, null);
  assert.equal(CARS[9].priceIsEstimate, true);
});

test("budget: strictly under; cars with no price are excluded and counted", () => {
  const r = applyFinder(CARS, st({ budget: 35000 }));
  assert.deepEqual(keys(r.results), ["chevy/bolt", "kia/ev3", "estimate/one", "mystery/one"]);
  assert.equal(r.missing.budget, 1); // ford/f150
  assert.equal(countMatching(CARS, st({ budget: 28995 })), 0); // equal is not under
});

test("seats: 5 matches a car offered with 5; 6+ any seat count of 6 or more; unknown seats never match", () => {
  assert.deepEqual(keys(applyFinder(CARS, st({ seats: "6plus" })).results).sort(), ["estimate/one", "kia/ev9", "vw/buzz"]);
  const five = applyFinder(CARS, st({ seats: "5" }));
  assert.ok(!keys(five.results).includes("mystery/one"));
  assert.equal(five.missing.seats, 1);
});

test("min range: unknown range excluded and counted", () => {
  const r = applyFinder(CARS, st({ minRange: 400 }));
  assert.deepEqual(keys(r.results).sort(), ["lucid/air", "mystery/one", "rivian/r1t"]);
  assert.equal(r.missing.minRange, 1); // vw/buzz
});

test("missing counts only cars that pass the other filters", () => {
  // pickups under $80k: the F-150 has no price (missing budget); mystery/one is under $80k but
  // has no body style (missing body); the buzz has a body and a price, so it is simply not a pickup
  const r = applyFinder(CARS, st({ body: "pickup", budget: 80000 }));
  assert.deepEqual(keys(r.results), ["rivian/r1t"]);
  assert.equal(r.missing.budget, 1);
  assert.equal(r.missing.body, 1);
  assert.equal(applyFinder(CARS, st({ budget: 80000 })).missing.body, undefined); // body filter off
  const b = applyFinder(CARS, st({ body: "suv" }));
  assert.equal(b.missing.body, 1); // mystery/one has no body style
});

test("chip counts skip their own filter and keep the others", () => {
  const s = st({ budget: 35000, body: "sedan" });
  const c = chipCounts(CARS, s);
  assert.equal(c.body.any, 4); // the four under $35k
  assert.equal(c.body.sedan, 0);
  assert.equal(c.body.hatchback, 1);
  assert.equal(c.budget.any, 2); // the two sedans
  assert.equal(c.budget["50000"], 1);
  assert.equal(c.seats.any, 0);
  assert.deepEqual(Object.keys(c.minRange).sort(), ["250", "300", "350", "400", "any"]);
  assert.ok(bodyStyles(CARS).includes("minivan"));
  assert.ok(!bodyStyles(CARS).includes(null as unknown as string));
});

test("all four quick starts at once: zero results, and relaxations say what each filter holds back", () => {
  let s = DEFAULT_STATE;
  for (const p of ["under35", "range400", "seats6", "pickup"] as const) s = applyPreset(s, p);
  const r = applyFinder(CARS, s);
  assert.equal(r.count, 0);
  assert.equal(r.summary.cheapest, null);
  const rel = relaxations(CARS, s);
  assert.equal(rel.length, 4);
  for (const x of rel) assert.equal(x.count, 0); // no single change rescues this one
  const two = st({ budget: 35000, minRange: 400 });
  const rel2 = relaxations(CARS, two);
  assert.deepEqual(rel2.map((x) => [x.key, x.count]), [["budget", 3], ["minRange", 4]].sort((a, b) => (b[1] as number) - (a[1] as number)));
});

test("presets toggle", () => {
  const on = applyPreset(DEFAULT_STATE, "pickup");
  assert.equal(on.body, "pickup");
  assert.ok(presetIsOn(on, "pickup"));
  assert.equal(applyPreset(on, "pickup").body, null);
});

test("sorts: range and quickest put unknown figures last; ties by popularity order", () => {
  const range = applyFinder(CARS, st({ sort: "range" }));
  assert.equal(range.results[0].model.key, "lucid/air");
  assert.equal(range.results.at(-1)!.model.key, "vw/buzz");
  const quick = applyFinder(CARS, st({ sort: "quick" }));
  assert.equal(quick.results[0].model.key, "lucid/air");
  assert.equal(quick.results.at(-1)!.accel, null);
  const ties = [toFinderCar(card({ key: "a/a", price: 1000 }), 1), toFinderCar(card({ key: "b/b", price: 1000 }), 0)];
  assert.deepEqual(keys(applyFinder(ties, DEFAULT_STATE).results), ["b/b", "a/a"]);
});

test("top match flag when the top result lacks the sort figure", () => {
  const r = applyFinder(CARS, st({ sort: "quick", body: "minivan" }));
  assert.equal(r.sortFigureMissingOnTop, true);
});

test("summary: cheapest, longest range and makes of the results", () => {
  const r = applyFinder(CARS, DEFAULT_STATE);
  assert.equal(r.summary.cheapest!.model.key, "chevy/bolt");
  assert.equal(r.summary.longest!.model.key, "lucid/air");
  assert.equal(r.summary.makes, 9);
});

test("slider ↔ budget and the compare path", () => {
  assert.equal(budgetFromSlider(100000), null);
  assert.equal(budgetFromSlider(42500), 42500);
  assert.equal(sliderFromBudget(null), 100000);
  assert.equal(comparePath("tesla-model-3", "kia-ev3"), "/compare/kia-ev3-vs-tesla-model-3");
  assert.equal(comparePath("kia-ev3", "tesla-model-3"), "/compare/kia-ev3-vs-tesla-model-3");
});
