// npm run test:home  (node --test --experimental-strip-types "tests/home/*.test.ts")
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPERIMENT,
  HOME_VIEWS,
  internalFlagFromParam,
  parseStored,
  parseView,
  pickWeighted,
  resolveState,
  safeStore,
  weightsLabel,
} from "../../src/home/experiment.ts";
import type { Experiment, HomeState, KeyValueStore } from "../../src/home/experiment.ts";

const NOW = new Date("2026-11-29T12:00:00Z");
const EXP: Experiment = { id: "home_views_v1", enabled: true, weights: { lineup: 25, magazine: 25, finder: 25, showroom: 25 } };

/** A random source that fails the test if it is called. */
const noRandom = () => {
  throw new Error("random() must not be called");
};

function memoryStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function throwingStorage(): KeyValueStore {
  return {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
}

test("the shipped experiment: four views, 25/25/25/25, enabled", () => {
  assert.equal(EXPERIMENT.id, "home_views_v1");
  assert.equal(EXPERIMENT.enabled, true);
  assert.deepEqual([...HOME_VIEWS], ["lineup", "magazine", "finder", "showroom"]);
  assert.equal(weightsLabel(EXPERIMENT.weights), "25/25/25/25");
});

test("parseView accepts only the four views", () => {
  assert.equal(parseView("finder"), "finder");
  assert.equal(parseView("FINDER"), null);
  assert.equal(parseView("bogus"), null);
  assert.equal(parseView(""), null);
  assert.equal(parseView(null), null);
  assert.equal(parseView(undefined), null);
});

test("weights: equal quarters map to the four views in tab order", () => {
  assert.equal(pickWeighted(EXP.weights, 0), "lineup");
  assert.equal(pickWeighted(EXP.weights, 0.2499), "lineup");
  assert.equal(pickWeighted(EXP.weights, 0.25), "magazine");
  assert.equal(pickWeighted(EXP.weights, 0.5), "finder");
  assert.equal(pickWeighted(EXP.weights, 0.75), "showroom");
  assert.equal(pickWeighted(EXP.weights, 0.999999), "showroom");
  assert.equal(pickWeighted(EXP.weights, 1), "showroom"); // out of range is clamped
});

test("weights: zero, negative and uneven weights", () => {
  const onlyFinder = { lineup: 0, magazine: 0, finder: 10, showroom: 0 };
  for (const r of [0, 0.3, 0.7, 0.9999]) assert.equal(pickWeighted(onlyFinder, r), "finder");
  const allZero = { lineup: 0, magazine: 0, finder: 0, showroom: 0 };
  assert.equal(pickWeighted(allZero, 0.6), "lineup");
  const negative = { lineup: -5, magazine: 1, finder: 0, showroom: 1 };
  assert.equal(pickWeighted(negative, 0.1), "magazine");
  assert.equal(pickWeighted(negative, 0.6), "showroom");
  const uneven = { lineup: 70, magazine: 10, finder: 10, showroom: 10 };
  assert.equal(pickWeighted(uneven, 0.69), "lineup");
  assert.equal(pickWeighted(uneven, 0.71), "magazine");
  assert.equal(weightsLabel(uneven), "70/10/10/10");
});

test("weights: a uniform sweep lands within 1% of each weight", () => {
  const counts: Record<string, number> = { lineup: 0, magazine: 0, finder: 0, showroom: 0 };
  const n = 10000;
  for (let i = 0; i < n; i++) counts[pickWeighted(EXP.weights, (i + 0.5) / n)]++;
  for (const v of HOME_VIEWS) assert.ok(Math.abs(counts[v] / n - 0.25) < 0.01, `${v}: ${counts[v]}`);
});

test("first visit on bare / gets a random assignment (source random)", () => {
  const r = resolveState({ stored: null, param: null, onHome: true, exp: EXP, random: () => 0.6, now: NOW });
  assert.equal(r.created, true);
  assert.equal(r.changed, true);
  assert.equal(r.view, "finder");
  assert.deepEqual(r.state, {
    exp: "home_views_v1",
    assigned: "finder",
    source: "random",
    assigned_at: "2026-11-29T12:00:00.000Z",
    current: "finder",
    first_shown_at: null,
  });
});

test("first visit on another page is assigned too (the view param only counts on /)", () => {
  const r = resolveState({ stored: null, param: "magazine", onHome: false, exp: EXP, random: () => 0.9, now: NOW });
  assert.equal(r.created, true);
  assert.equal(r.state?.assigned, "showroom");
  assert.equal(r.state?.source, "random");
});

test("stickiness: a stored assignment is kept and random() is never called", () => {
  const first = resolveState({ stored: null, param: null, onHome: true, exp: EXP, random: () => 0.3, now: NOW });
  const again = resolveState({ stored: first.state, param: null, onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(again.created, false);
  assert.equal(again.changed, false);
  assert.equal(again.view, "magazine");
  assert.deepEqual(again.state, first.state);
});

test("a link visit (/?view=x) on the first visit: assigned = x, source link", () => {
  const r = resolveState({ stored: null, param: "showroom", onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(r.created, true);
  assert.equal(r.view, "showroom");
  assert.equal(r.state?.assigned, "showroom");
  assert.equal(r.state?.source, "link");
  assert.equal(r.state?.current, "showroom");
});

test("a later ?view= moves current, never assigned", () => {
  const stored: HomeState = {
    exp: "home_views_v1",
    assigned: "lineup",
    source: "random",
    assigned_at: "2026-11-01T00:00:00.000Z",
    current: "lineup",
    first_shown_at: "2026-11-01T00:00:01.000Z",
  };
  const r = resolveState({ stored, param: "finder", onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(r.created, false);
  assert.equal(r.changed, true);
  assert.equal(r.view, "finder");
  assert.equal(r.state?.assigned, "lineup");
  assert.equal(r.state?.source, "random");
  assert.equal(r.state?.current, "finder");
  assert.equal(r.state?.first_shown_at, "2026-11-01T00:00:01.000Z");
  // bare / next time shows the remembered current view
  const next = resolveState({ stored: r.state, param: null, onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(next.view, "finder");
  assert.equal(next.changed, false);
});

test("an invalid ?view= is ignored: new visitors are assigned at random, others keep current", () => {
  const fresh = resolveState({ stored: null, param: "bogus", onHome: true, exp: EXP, random: () => 0.1, now: NOW });
  assert.equal(fresh.view, "lineup");
  assert.equal(fresh.state?.source, "random");
  const stored = { ...fresh.state!, current: "showroom" as const };
  const r = resolveState({ stored, param: "<script>", onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(r.view, "showroom");
  assert.equal(r.changed, false);
});

test("a different experiment id re-assigns", () => {
  const old: HomeState = {
    exp: "home_views_v0",
    assigned: "showroom",
    source: "link",
    assigned_at: "2026-10-01T00:00:00.000Z",
    current: "showroom",
    first_shown_at: "2026-10-01T00:00:00.000Z",
  };
  const r = resolveState({ stored: old, param: null, onHome: true, exp: EXP, random: () => 0.0, now: NOW });
  assert.equal(r.created, true);
  assert.equal(r.state?.exp, "home_views_v1");
  assert.equal(r.state?.assigned, "lineup");
  assert.equal(r.state?.source, "random");
  assert.equal(r.state?.first_shown_at, null);
});

test("disabled experiment: / shows Lineup, ?view= still works, nothing is assigned", () => {
  const off = { ...EXP, enabled: false };
  const bare = resolveState({ stored: null, param: null, onHome: true, exp: off, random: noRandom, now: NOW });
  assert.equal(bare.view, "lineup");
  assert.equal(bare.state, null);
  assert.equal(bare.created, false);
  assert.equal(bare.changed, false);
  const link = resolveState({ stored: null, param: "magazine", onHome: true, exp: off, random: noRandom, now: NOW });
  assert.equal(link.view, "magazine");
  assert.equal(link.state, null);
});

test("stored text: parse, junk and incomplete states", () => {
  const good: HomeState = {
    exp: "home_views_v1",
    assigned: "finder",
    source: "random",
    assigned_at: "2026-11-29T12:00:00.000Z",
    current: "magazine",
    first_shown_at: null,
  };
  assert.deepEqual(parseStored(JSON.stringify(good)), good);
  // an older record without first_shown_at is still valid
  const { first_shown_at: _omit, ...noShown } = good;
  assert.deepEqual(parseStored(JSON.stringify(noShown)), good);
  assert.equal(parseStored(null), null);
  assert.equal(parseStored("not json"), null);
  assert.equal(parseStored(JSON.stringify({ ...good, assigned: "home" })), null);
  assert.equal(parseStored(JSON.stringify({ ...good, source: "cookie" })), null);
  assert.equal(parseStored("null"), null);
});

test("storage failure: a throwing store falls back to memory for the session", () => {
  const store = safeStore(() => throwingStorage());
  assert.equal(store.getItem("evl.home"), null);
  const first = resolveState({ stored: parseStored(store.getItem("evl.home")), param: null, onHome: true, exp: EXP, random: () => 0.8, now: NOW });
  store.setItem("evl.home", JSON.stringify(first.state));
  assert.equal(store.memoryOnly(), true);
  // the same session reads its own assignment back, so it stays sticky
  const again = resolveState({ stored: parseStored(store.getItem("evl.home")), param: null, onHome: true, exp: EXP, random: noRandom, now: NOW });
  assert.equal(again.view, "showroom");
  assert.equal(again.created, false);
  store.removeItem("evl.home");
  assert.equal(store.getItem("evl.home"), null);
});

test("storage failure: no storage at all (getter throws or returns null)", () => {
  const a = safeStore(() => {
    throw new Error("localStorage is not available");
  });
  a.setItem("k", "v");
  assert.equal(a.getItem("k"), "v");
  const b = safeStore(() => null);
  assert.equal(b.getItem("k"), null);
  b.setItem("k", "w");
  assert.equal(b.getItem("k"), "w");
});

test("storage: a working store writes through", () => {
  const mem = memoryStorage();
  const store = safeStore(() => mem);
  store.setItem("evl.home", "x");
  assert.equal(mem.data.get("evl.home"), "x");
  assert.equal(store.getItem("evl.home"), "x");
  assert.equal(store.memoryOnly(), false);
  store.removeItem("evl.home");
  assert.equal(mem.data.has("evl.home"), false);
});

test("evl_internal param", () => {
  assert.equal(internalFlagFromParam("1"), true);
  assert.equal(internalFlagFromParam("0"), false);
  assert.equal(internalFlagFromParam("yes"), null);
  assert.equal(internalFlagFromParam(null), null);
});
