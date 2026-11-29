// Car Finder home view (`/?view=finder`). Contract: _catalog_work/FEATURES_BRIEF_3.md
// section 4 and handover/home-shell.md. The approved mock's home part, built on the US
// on-sale feed: every number, name and photo comes from the catalog API; the filtering
// is the pure, tested finderFilter.ts.
import { ChangeEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CatalogImage from "../../../components/catalog/CatalogImage";
import {
  Figure,
  HomeCardLink,
  HomePhoto,
  bodyStyleLabel,
  byPopularity,
  checkPriceHref,
  formatMoney,
  priceFigure,
  rangeFigure,
  useHomeTrack,
  useHomeViewReady,
  useUsOnSaleFeed,
} from "../../kit";
import {
  BUDGET_CHIPS,
  BUDGET_MAX,
  BUDGET_MIN,
  BUDGET_STEP,
  DEFAULT_STATE,
  FilterKey,
  FinderCar,
  FinderState,
  PRESETS,
  PresetKey,
  RANGE_CHIPS,
  SEAT_CHIPS,
  SORT_LABELS,
  SeatsFilter,
  SortKey,
  activeFilters,
  applyFinder,
  applyPreset,
  bodyStyles,
  budgetFromSlider,
  chipCounts,
  clearFilter,
  comparePath,
  countMatching,
  presetIsOn,
  relaxations,
  sliderFromBudget,
  toFinderCar,
} from "./finderFilter";
import { BodyIcon } from "./BodyIcon";
import "./finder.css";

const PAGE = 12;
const COMPARE_MAX = 2;

const usd = (n: number) => formatMoney(n, "USD") ?? `$${Math.round(n).toLocaleString("en-US")}`;
const kUsd = (n: number) => `$${Math.round(n / 1000)}k`;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const evs = (n: number) => `${n} ${plural(n, "EV", "EVs")}`;

const SEAT_LABELS: Record<SeatsFilter, string> = { any: "Any", "5": "5 seats", "6plus": "6+ seats" };
const PRESET_LABEL: Record<PresetKey, [string, string]> = {
  under35: ["Under", "$35k"],
  range400: ["Goes", "400+ mi"],
  seats6: ["6+", "seats"],
  pickup: ["Pickup", "trucks"],
};
const PRESET_VALUE: Record<PresetKey, string> = { under35: "under_35k", range400: "range_400", seats6: "seats_6plus", pickup: "pickup" };
const FILTER_EVENT: Record<FilterKey, string> = { budget: "budget", body: "body_style", seats: "seats", minRange: "min_range" };

/** The words for one active filter ("Under $35,000", "Pickup", "6+ seats", "400+ mi"). */
function filterLabel(s: FinderState, key: FilterKey): string {
  switch (key) {
    case "budget":
      return s.budget != null ? `Under ${usd(s.budget)}` : "Any price";
    case "body":
      return bodyStyleLabel(s.body) ?? "Any body";
    case "seats":
      return SEAT_LABELS[s.seats];
    case "minRange":
      return s.minRange != null ? `${s.minRange}+ mi` : "Any range";
  }
}

const MISSING_WHAT: Record<FilterKey, string> = {
  budget: "no US price",
  body: "no body style",
  seats: "no seat count",
  minRange: "no EPA range",
};

const filterValue = (s: FinderState, key: FilterKey): string | number => {
  switch (key) {
    case "budget":
      return s.budget ?? "any";
    case "body":
      return s.body ?? "any";
    case "seats":
      return s.seats;
    case "minRange":
      return s.minRange ?? "any";
  }
};

const prefersReducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

export default function FinderView() {
  const feed = useUsOnSaleFeed();
  useHomeViewReady(!feed.isLoading);
  const track = useHomeTrack();
  const queryClient = useQueryClient();

  const cars = useMemo(() => [...feed.consumer].sort(byPopularity).map(toFinderCar), [feed.consumer]);
  const byKey = useMemo(() => new Map(cars.map((c) => [c.model.key, c])), [cars]);
  const bodies = useMemo(() => bodyStyles(cars), [cars]);
  const maxRange = useMemo(() => cars.reduce((m, c) => Math.max(m, c.range ?? 0), 0), [cars]);

  const [s, setS] = useState<FinderState>(DEFAULT_STATE);
  const result = useMemo(() => applyFinder(cars, s), [cars, s]);
  const counts = useMemo(() => chipCounts(cars, s), [cars, s]);
  const ready = !feed.isLoading && !feed.isError;

  // ---- filter changes (event fired from the handler, with the count the change gives)
  const latest = useRef({ cars, s });
  latest.current = { cars, s };

  const change = useCallback(
    (next: FinderState, filter: string, value: string | number) => {
      setS(next);
      track.filter(filter, value, countMatching(latest.current.cars, next));
    },
    [track]
  );

  const setFilter = (key: FilterKey, next: FinderState) => change(next, FILTER_EVENT[key], filterValue(next, key));

  // the slider sends one event 600 ms after it stops moving
  const sliderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (sliderTimer.current) clearTimeout(sliderTimer.current);
  }, []);
  const onSlider = (e: ChangeEvent<HTMLInputElement>) => {
    const budget = budgetFromSlider(Number(e.target.value));
    setS((prev) => ({ ...prev, budget }));
    if (sliderTimer.current) clearTimeout(sliderTimer.current);
    sliderTimer.current = setTimeout(() => {
      const { cars: c, s: cur } = latest.current;
      track.filter("budget", cur.budget ?? "any", countMatching(c, cur), { input: "slider" });
    }, 600);
  };

  const setSort = (sort: SortKey) => {
    if (sort === s.sort) return;
    change({ ...s, sort }, "sort", sort);
  };

  const reset = () => change({ ...DEFAULT_STATE, sort: s.sort }, "clear", "all");

  // ---- results paging: the first PAGE, "Show all" expands for the current filters only
  const [expandedFor, setExpandedFor] = useState<FinderState | null>(null);
  const expanded = expandedFor === s;
  const visible = expanded ? result.results : result.results.slice(0, PAGE);

  // ---- compare tray (two cars)
  const [picked, setPicked] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);
  const say = (msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  };
  const togglePick = (key: string) => {
    if (picked.includes(key)) {
      const next = picked.filter((k) => k !== key);
      setPicked(next);
      track.compare("remove", next.length);
      return;
    }
    if (picked.length >= COMPARE_MAX) {
      say("You can compare two cars at a time. Remove one first.");
      return;
    }
    const next = [...picked, key];
    setPicked(next);
    track.compare("add", next.length);
  };
  const pickedCars = picked.map((k) => byKey.get(k)).filter((c): c is FinderCar => !!c);

  // ---- scrolling to the results (count panel button, the mobile pill)
  const resultsRef = useRef<HTMLElement | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement | null>(null);
  const showResults = () => {
    resultsRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    resultsHeading.current?.focus({ preventScroll: true });
  };
  // the mobile pill shows only while the filters are on screen: not over the count panel
  // (it says the same thing) and not once the results are reached
  const countRef = useRef<HTMLElement | null>(null);
  const [atResults, setAtResults] = useState(false);
  const [countInView, setCountInView] = useState(false);
  useEffect(() => {
    const res = resultsRef.current;
    const cnt = countRef.current;
    if (!res || !cnt || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === res) setAtResults(e.isIntersecting || e.boundingClientRect.top < 0);
        else setCountInView(e.isIntersecting);
      }
    });
    io.observe(res);
    io.observe(cnt);
    return () => io.disconnect();
  }, []);

  // the big number bumps when it changes
  const [bump, setBump] = useState(false);
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (prevCount.current != null && prevCount.current !== result.count) {
      setBump(true);
      const t = setTimeout(() => setBump(false), 180);
      prevCount.current = result.count;
      return () => clearTimeout(t);
    }
    prevCount.current = result.count;
  }, [ready, result.count]);

  const n = result.count;
  const top = result.results[0];
  const also = result.results.slice(1, 4);
  const active = activeFilters(s);
  const missingNotes = (Object.entries(result.missing) as [FilterKey, number][]).map(
    ([k, m]) => `${m} ${plural(m, "car has", "cars have")} ${MISSING_WHAT[k]} on file and ${plural(m, "is", "are")} not shown.`
  );
  const sliderValue = sliderFromBudget(s.budget);
  const sliderPct = ((sliderValue - BUDGET_MIN) / (BUDGET_MAX - BUDGET_MIN)) * 100;
  const budgetText = s.budget == null ? "Any price" : `Under ${usd(s.budget)}`;
  const countText = ready ? String(n) : "–";

  return (
    <div className="v-finder evl-view">
      {/* ======================= the finder panel ======================= */}
      <section className="fv-finder-wrap" aria-labelledby="fv-title">
        <div className="evl-wrap">
          <div className="fv-finder">
            <div className="fv-main">
              <p className="fv-eyebrow">
                <i aria-hidden="true" />
                Car finder
              </p>
              <h1 id="fv-title">What are you looking for?</h1>
              <p className="fv-lede">
                Tap what matters to you. The cars below update straight away.{" "}
                <span className="fv-lede__us">US prices · EPA range</span>
              </p>

              <div className="fv-presets" role="group" aria-label="Quick starts">
                <span aria-hidden="true">Quick starts</span>
                {PRESETS.map((p) => {
                  const on = presetIsOn(s, p.key);
                  const [a, b] = PRESET_LABEL[p.key];
                  return (
                    <button
                      key={p.key}
                      type="button"
                      className="fv-preset"
                      aria-pressed={on}
                      disabled={!ready}
                      onClick={() => change(applyPreset(s, p.key), "preset", on ? `${PRESET_VALUE[p.key]}_off` : PRESET_VALUE[p.key])}
                    >
                      {p.key === "pickup" ? (
                        `${a} ${b}`
                      ) : p.key === "seats6" ? (
                        <>
                          <b>{a}</b> {b}
                        </>
                      ) : (
                        <>
                          {a} <b>{b}</b>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Budget */}
              <div className="fv-group">
                <div className="fv-ghead">
                  <h2 id="fv-budget">Budget</h2>
                  <output className="evl-num" htmlFor="fv-budget-range">
                    {budgetText}
                  </output>
                </div>
                <input
                  id="fv-budget-range"
                  className="fv-range"
                  type="range"
                  min={BUDGET_MIN}
                  max={BUDGET_MAX}
                  step={BUDGET_STEP}
                  value={sliderValue}
                  onChange={onSlider}
                  aria-labelledby="fv-budget"
                  aria-valuetext={budgetText}
                  disabled={!ready}
                  style={{ ["--p" as string]: `${sliderPct}%` }}
                />
                <div className="fv-range-scale evl-num" aria-hidden="true">
                  <span>{kUsd(BUDGET_MIN)}</span>
                  <span>{kUsd((BUDGET_MIN + BUDGET_MAX) / 2)}</span>
                  <span>{kUsd(BUDGET_MAX)}+</span>
                </div>
                <div className="fv-chips fv-chips--scroll" role="group" aria-labelledby="fv-budget">
                  {BUDGET_CHIPS.map((b) => (
                    <Chip
                      key={b}
                      pressed={s.budget === b}
                      count={ready ? counts.budget[String(b)] : null}
                      onClick={() => setFilter("budget", { ...s, budget: s.budget === b ? null : b })}
                    >
                      Under {kUsd(b)}
                    </Chip>
                  ))}
                  <Chip pressed={s.budget == null} count={ready ? counts.budget.any : null} onClick={() => setFilter("budget", { ...s, budget: null })}>
                    Any price
                  </Chip>
                </div>
              </div>

              {/* Body style */}
              <div className="fv-group">
                <div className="fv-ghead">
                  <h2 id="fv-body">Body style</h2>
                  <output>{s.body ? bodyStyleLabel(s.body) : "Any"}</output>
                </div>
                <div className="fv-chips fv-chips--scroll" role="group" aria-labelledby="fv-body">
                  <Chip pressed={s.body == null} count={ready ? counts.body.any : null} onClick={() => setFilter("body", { ...s, body: null })}>
                    Any
                  </Chip>
                  {ready
                    ? bodies.map((b) => (
                        <Chip
                          key={b}
                          icon={<BodyIcon body={b} />}
                          pressed={s.body === b}
                          count={counts.body[b] ?? 0}
                          onClick={() => setFilter("body", { ...s, body: s.body === b ? null : b })}
                        >
                          {bodyStyleLabel(b)}
                        </Chip>
                      ))
                    : [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <span key={i} className="fv-chip fv-chip--body fv-chip--ghost" aria-hidden="true" />)}
                </div>
              </div>

              <div className="fv-grow">
                {/* Seats */}
                <div className="fv-group">
                  <div className="fv-ghead">
                    <h2 id="fv-seats">Seats</h2>
                  </div>
                  <div className="fv-chips" role="group" aria-labelledby="fv-seats">
                    {SEAT_CHIPS.map((v) => (
                      <Chip key={v} pressed={s.seats === v} count={ready ? counts.seats[v] : null} onClick={() => setFilter("seats", { ...s, seats: v })}>
                        {SEAT_LABELS[v]}
                      </Chip>
                    ))}
                  </div>
                </div>
                {/* Minimum range */}
                <div className="fv-group">
                  <div className="fv-ghead">
                    <h2 id="fv-range">Minimum range</h2>
                  </div>
                  <div className="fv-chips" role="group" aria-labelledby="fv-range">
                    <Chip pressed={s.minRange == null} count={ready ? counts.minRange.any : null} onClick={() => setFilter("minRange", { ...s, minRange: null })}>
                      Any
                    </Chip>
                    {RANGE_CHIPS.map((r) => (
                      <Chip
                        key={r}
                        pressed={s.minRange === r}
                        count={ready ? counts.minRange[String(r)] : null}
                        onClick={() => setFilter("minRange", { ...s, minRange: s.minRange === r ? null : r })}
                      >
                        {r}+ mi
                      </Chip>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* ---------- the live count ---------- */}
            <aside className="fv-count" aria-label="Your matches" ref={countRef}>
              <div className="fv-cnt" aria-live="polite" aria-atomic="true">
                <div className={`fv-big evl-num${bump ? " is-bump" : ""}${ready ? "" : " is-loading"}`}>{countText}</div>
                <div className="fv-fit">
                  <span>{ready ? plural(n, "EV fits", "EVs fit") : "EVs fit"}</span>
                  <small>your search</small>
                </div>
              </div>

              <div className="fv-topslot">
                {top ? (
                  <HomeCardLink
                    to={top.model.path}
                    section="top_match"
                    position={1}
                    modelKey={top.model.key}
                    className="fv-topm"
                  >
                    <div className="fv-topm__ph">
                      <CatalogImage image={top.model.image} ratio={16 / 9} fallbackAlt={carName(top)} placeholder="No photo yet" sizes="340px" />
                      <span className="fv-topm__tag">
                        {result.sortFigureMissingOnTop ? "Top match" : `Top match: ${SORT_LABELS[s.sort].toLowerCase()}`}
                      </span>
                    </div>
                    <div className="fv-topm__tb">
                      <div>
                        <small>{top.model.make?.name}</small>
                        <b>{top.model.name}</b>
                      </div>
                      <em className="evl-num">
                        {top.price != null ? usd(top.price) : "Price not on file"}
                        <span>{top.range != null ? `${Math.round(top.range)} mi EPA` : "Range not on file"}</span>
                      </em>
                    </div>
                  </HomeCardLink>
                ) : ready ? (
                  <div className="fv-topm fv-topm--none">
                    <p>Nothing fits all of that.</p>
                    <small>Loosen a filter or start over.</small>
                  </div>
                ) : (
                  <div className="fv-topm fv-topm--skel" aria-hidden="true" />
                )}
              </div>

              {also.length > 0 && (
                <div className="fv-alsofit">
                  <small>Also fits</small>
                  {also.map((c, i) => (
                    <HomeCardLink key={c.model.key} to={c.model.path} section="also_fits" position={i + 1} modelKey={c.model.key} className="fv-also">
                      <span className="fv-also__img">
                        <CatalogImage image={c.model.image} ratio={64 / 42} placeholder="No photo yet" sizes="64px" />
                      </span>
                      <b>{carName(c)}</b>
                      <em className="evl-num">{c.price != null ? usd(c.price) : "No price"}</em>
                    </HomeCardLink>
                  ))}
                </div>
              )}

              <ul className="fv-sum evl-num">
                <li>
                  Cheapest <b>{result.summary.cheapest?.price != null ? usd(result.summary.cheapest.price) : "–"}</b>
                </li>
                <li>
                  Longest range <b>{result.summary.longest?.range != null ? `${Math.round(result.summary.longest.range)} mi` : "–"}</b>
                </li>
                <li>
                  Makes <b>{ready && n ? result.summary.makes : "–"}</b>
                </li>
              </ul>
              <button type="button" className="evl-btn fv-show" onClick={showResults} disabled={!ready}>
                {feed.isError ? "Cars could not be loaded" : !ready ? "Loading cars…" : n ? `Show ${evs(n)}` : "Nothing fits yet"}
              </button>
              {active.length > 0 && (
                <button type="button" className="fv-reset" onClick={reset}>
                  Start over
                </button>
              )}
            </aside>
          </div>
        </div>
      </section>

      {/* ======================= results ======================= */}
      <section className="fv-results" id="results" ref={resultsRef} aria-labelledby="fv-results-title">
        <div className="evl-wrap">
          <div className="fv-res-head">
            <h2 id="fv-results-title" ref={resultsHeading} tabIndex={-1}>
              {ready ? (
                <>
                  <span className="evl-num">{n}</span> {plural(n, "EV fits", "EVs fit")} your search
                </>
              ) : feed.isError ? (
                "Cars could not be loaded"
              ) : (
                "Loading cars…"
              )}
            </h2>
            <div className="fv-sortseg" role="group" aria-label="Sort by">
              {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                <button key={k} type="button" aria-pressed={s.sort === k} onClick={() => setSort(k)} disabled={!ready}>
                  {SORT_LABELS[k]}
                </button>
              ))}
            </div>
          </div>

          {active.length > 0 && (
            <div className="fv-tokens" role="group" aria-label="Active filters">
              {active.map((k) => (
                <button key={k} type="button" className="fv-token" aria-label={`Remove filter: ${filterLabel(s, k)}`} onClick={() => setFilter(k, clearFilter(s, k))}>
                  {filterLabel(s, k)} <i aria-hidden="true">×</i>
                </button>
              ))}
            </div>
          )}

          {ready && (missingNotes.length > 0 || n > 0) && (
            <div className="fv-notes">
              {missingNotes.map((t) => (
                <p key={t} className="fv-note fv-note--missing">
                  {t}
                </p>
              ))}
              {n > 0 && <p className="fv-note">List prices as each maker publishes them: some include destination and some do not, and each card says which.</p>}
            </div>
          )}

          {feed.isError ? (
            <div className="fv-empty">
              <h3>The car list did not load</h3>
              <p>Check your connection and try again.</p>
              <button type="button" className="evl-btn fv-btn-lg" onClick={() => queryClient.refetchQueries({ queryKey: ["catalog", "models"] })}>
                Try again
              </button>
            </div>
          ) : !ready ? (
            <div className="fv-cards" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="fv-card fv-card--skel" />
              ))}
            </div>
          ) : n === 0 ? (
            <EmptyState cars={cars} s={s} onClear={(k) => setFilter(k, clearFilter(s, k))} onReset={reset} />
          ) : (
            <>
              <div className="fv-cards">
                {visible.map((c, i) => (
                  <Card
                    key={c.model.key}
                    car={c}
                    position={i + 1}
                    isLongest={maxRange > 0 && c.range === maxRange}
                    maxRange={maxRange}
                    picked={picked.includes(c.model.key)}
                    onPick={() => togglePick(c.model.key)}
                    animate={i < PAGE}
                  />
                ))}
              </div>
              {!expanded && n > PAGE && (
                <div className="fv-more">
                  <button type="button" className="fv-btn-line" onClick={() => setExpandedFor(s)}>
                    Show all {evs(n)}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ======================= how it works ======================= */}
      <section className="fv-band" aria-labelledby="fv-how">
        <div className="evl-wrap">
          <h2 id="fv-how" className="fv-sr">
            How the car finder works
          </h2>
          <div className="fv-steps">
            <div className="fv-step">
              <div className="fv-step__n">1</div>
              <h3>Tell us what you need</h3>
              <p>
                Budget, body style, seats and range.
                {ready && feed.consumer.length > 0 ? (
                  <>
                    {" "}
                    <span className="evl-num">{feed.consumer.length}</span> passenger EVs on sale in the US are in the catalog.
                  </>
                ) : null}
              </p>
            </div>
            <div className="fv-step">
              <div className="fv-step__n">2</div>
              <h3>Compare two side by side</h3>
              <p>Tap “+ Compare” on two cars to see their price, range and speed on one page.</p>
            </div>
            <div className="fv-step">
              <div className="fv-step__n">3</div>
              <h3>Check the real price</h3>
              <p>“Check price” opens the model page, with a link to the maker’s own site for today’s price and stock.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ======================= compare tray ======================= */}
      <div className={`fv-tray${pickedCars.length ? " is-shown" : ""}`} role="region" aria-label="Compare" hidden={!pickedCars.length}>
        <div className="fv-tray__tl">
          <span className="evl-num">{pickedCars.length}</span> of {COMPARE_MAX} picked
          <small>{pickedCars.length < COMPARE_MAX ? "Pick one more" : "Ready to compare"}</small>
        </div>
        <div className="fv-slots">
          {pickedCars.map((c) => (
            <div key={c.model.key} className="fv-slot">
              <span className="fv-slot__img">
                <CatalogImage image={c.model.image} ratio={64 / 40} placeholder="No photo yet" sizes="64px" />
              </span>
              <span className="fv-slot__name">
                {c.model.make?.name}
                <br />
                {c.model.name}
              </span>
              <button type="button" aria-label={`Remove ${carName(c)} from compare`} onClick={() => togglePick(c.model.key)}>
                ×
              </button>
            </div>
          ))}
          {pickedCars.length < COMPARE_MAX && <div className="fv-slot fv-slot--empty">Add one more</div>}
        </div>
        {pickedCars.length === COMPARE_MAX ? (
          <HomeCardLink
            to={comparePath(pickedCars[0].model.slug, pickedCars[1].model.slug)}
            section="compare_tray"
            position={null}
            modelKey={null}
            target="compare"
            className="evl-btn fv-tray__go"
            onClick={() => track.compare("open", pickedCars.length)}
          >
            Compare 2
          </HomeCardLink>
        ) : (
          <button type="button" className="evl-btn fv-tray__go" disabled>
            Pick one more
          </button>
        )}
      </div>

      {/* mobile: "18 EVs fit · Show" until the results are on screen */}
      {ready && !atResults && !countInView && !pickedCars.length && (
        <button type="button" className="fv-fitpill" onClick={showResults}>
          <b className="evl-num">{n}</b> {plural(n, "EV fits", "EVs fit")} <span>Show</span>
        </button>
      )}

      <div className={`fv-toast${notice ? " is-shown" : ""}`} role="status" aria-live="polite">
        {notice}
      </div>
    </div>
  );
}

function carName(c: FinderCar) {
  return [c.model.make?.name, c.model.name].filter(Boolean).join(" ");
}

function Chip({
  pressed,
  count,
  icon,
  onClick,
  children,
}: {
  pressed: boolean;
  count: number | null;
  /** a body-style silhouette: the chip stacks it above the label */
  icon?: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`fv-chip${icon ? " fv-chip--body" : ""}${count === 0 && !pressed ? " is-zero" : ""}`}
      aria-pressed={pressed}
      disabled={count == null}
      onClick={onClick}
    >
      {icon}
      <span className="fv-chip__lbl">
        <span>{children}</span>
        {/* while loading, a placeholder of the same width keeps the layout from jumping */}
        {count != null ? <small className="evl-num">{count}</small> : <small aria-hidden="true">–</small>}
      </span>
    </button>
  );
}

function Card({
  car,
  position,
  isLongest,
  maxRange,
  picked,
  onPick,
  animate,
}: {
  car: FinderCar;
  position: number;
  isLongest: boolean;
  maxRange: number;
  picked: boolean;
  onPick: () => void;
  animate: boolean;
}) {
  const m = car.model;
  const name = carName(car);
  const price = car.price != null ? priceFigure(m.from_price) : null;
  const range = car.range != null ? rangeFigure(m.max_range) : null;
  const seatsText = car.seats.length ? car.seats.join(" or ") : null;
  const body = bodyStyleLabel(m.body_style);
  const delay = animate ? Math.min(position - 1, 8) * 35 : 0;
  return (
    <article className={`fv-card${picked ? " is-picked" : ""}`} style={animate ? { animationDelay: `${delay}ms` } : { animation: "none" }}>
      <HomeCardLink to={m.path} section="results" position={position} modelKey={m.key} className="fv-card__ph" tabIndex={-1} aria-hidden="true">
        <HomePhoto image={m.image} fallbackAlt={name} sizes="(max-width: 720px) 100vw, (max-width: 1100px) 50vw, 400px" />
        <span className="fv-badges">
          {body && <span className="fv-badge">{body}</span>}
          {isLongest && <span className="fv-badge fv-badge--sun">Longest US range on file</span>}
        </span>
        {picked && <span className="fv-picked-flag">In compare</span>}
      </HomeCardLink>
      <div className="fv-card__body">
        <p className="fv-card__mk">{m.make?.name}</p>
        <h3>
          <HomeCardLink to={m.path} section="results" position={position} modelKey={m.key}>
            {m.name}
          </HomeCardLink>
        </h3>
        <div className="fv-pr">
          <small>From</small>
          {price ? (
            <>
              <Figure className="fv-pr__fig" label={`${name} starting price`} value={price.value} caption={price.caption} />
              {car.priceIsEstimate && <em>Est.</em>}
            </>
          ) : (
            <p className="fv-pr__none">Price not on file for the US</p>
          )}
        </div>
        <div className="fv-facts evl-num">
          <div className="fv-fact">
            {range ? (
              <>
                <b>
                  {range.value} {range.unit}
                </b>
                <div className="fv-meter" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, Math.round(((car.range ?? 0) / (maxRange || 1)) * 100))}%` }} />
                </div>
                <span>EPA range</span>
              </>
            ) : (
              <>
                <b className="fv-fact__none">Not on file</b>
                <span>EPA range</span>
              </>
            )}
          </div>
          {car.accel != null ? (
            <div className="fv-fact">
              <b>{car.accel} s</b>
              <span>0–60 mph</span>
            </div>
          ) : (
            <div className="fv-fact">
              <b className={seatsText ? undefined : "fv-fact__none"}>{seatsText ?? "Not on file"}</b>
              <span>seats</span>
            </div>
          )}
          {car.accel != null ? (
            <div className="fv-fact">
              <b className={seatsText ? undefined : "fv-fact__none"}>{seatsText ?? "Not on file"}</b>
              <span>seats</span>
            </div>
          ) : (
            <div className="fv-fact">
              <b className={m.years?.start ? undefined : "fv-fact__none"}>{m.years?.start ?? "Not on file"}</b>
              <span>first year</span>
            </div>
          )}
        </div>
        <div className="fv-acts">
          <button type="button" className={`fv-btn-line${picked ? " is-on" : ""}`} aria-pressed={picked} aria-label={`${picked ? "Remove" : "Add"} ${name} ${picked ? "from" : "to"} compare`} onClick={onPick}>
            {picked ? "✓ Added" : "+ Compare"}
          </button>
          <HomeCardLink
            to={checkPriceHref(m.path)}
            section="results"
            position={position}
            modelKey={m.key}
            cta="check_price"
            className="evl-btn fv-check"
            aria-label={`Check price: ${name}`}
          >
            Check price
          </HomeCardLink>
        </div>
      </div>
    </article>
  );
}

function EmptyState({
  cars,
  s,
  onClear,
  onReset,
}: {
  cars: FinderCar[];
  s: FinderState;
  onClear: (k: FilterKey) => void;
  onReset: () => void;
}) {
  const rel = relaxations(cars, s).filter((r) => r.count > 0);
  return (
    <div className="fv-empty">
      <h3>Nothing fits all of that</h3>
      {rel.length ? (
        <>
          <p>Drop one filter and see what turns up:</p>
          <div className="fv-relax">
            {rel.map((r) => (
              <button key={r.key} type="button" className="fv-relax__btn" onClick={() => onClear(r.key)}>
                Without “{filterLabel(s, r.key)}”: <b className="evl-num">{evs(r.count)}</b>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>No single change finds a car with all of these. Start over and pick the one that matters most.</p>
      )}
      <button type="button" className="evl-btn fv-btn-lg" onClick={onReset}>
        Start over
      </button>
    </div>
  );
}
