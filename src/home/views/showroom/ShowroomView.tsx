// The Showroom home view: the photo is the star. Wide Archivo display type, huge numbers,
// one big featured car, "On the floor" grid, longest range, brands and a compare band.
// Every car, number and count comes from the API (FEATURES_BRIEF_3.md section 4).
import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import type { CatalogBestItem, CatalogModelCard } from "../../../types/catalog";
import {
  Figure,
  HomeCardLink,
  HomePhoto,
  bodyStyleLabel,
  formatMoney,
  priceFigure,
  rangeFigure,
  useCatalogBest,
  useCatalogMeta,
  useHomeSearchTracking,
  useHomeTrack,
  useHomeViewReady,
  usePopularOnSale,
} from "../../kit";
import { bodyTabs, brandCounts, matchesQuery, pickFeatured, plural } from "./showroomData";
import { useHeroTone } from "./useHeroTone";
import "./showroom.css";

const FLOOR_SIZE = 12;
const SEARCH_CAP = 24;

type Feed = ReturnType<typeof usePopularOnSale>;

export default function ShowroomView() {
  // consumer = US on sale, not commercial, in popularity order
  const feed = usePopularOnSale();
  useHomeViewReady(!feed.isLoading);
  const [query, setQuery] = useState("");

  return (
    <div className="v-showroom evl-view">
      <Hero feed={feed} query={query} setQuery={setQuery} />
      <Floor feed={feed} query={query} setQuery={setQuery} />
      <LongestRange />
      <Brands feed={feed} />
      <CompareBand />
    </div>
  );
}

// ---------------------------------------------------------------------------- hero

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
}

function scrollToFloor() {
  const el = document.getElementById("sr-floor");
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

function Hero({ feed, query, setQuery }: { feed: Feed; query: string; setQuery: (q: string) => void }) {
  const featured = useMemo(() => pickFeatured(feed.models), [feed.models]);
  const popular = feed.models.slice(0, 4);
  const onSaleCount = feed.onSale.length;
  const price = featured?.from_price ? formatMoney(featured.from_price.value, featured.from_price.currency) : null;
  const range = featured?.max_range?.value ? Math.round(featured.max_range.value).toLocaleString("en-US") : null;
  const name = featured ? `${featured.make?.name ?? ""} ${featured.name ?? ""}`.trim() : "";
  const searchId = useId();
  const tone = useHeroTone(featured?.image?.url);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    scrollToFloor();
  };

  return (
    <section className="sr-hero" aria-labelledby="sr-h1">
      <div className="sr-hero-media" data-tone={tone} data-empty={!feed.isLoading && !featured ? true : undefined}>
        <div className="sr-hero-photo sr-fill" data-loading={feed.isLoading || undefined}>
          {featured ? (
            <HomePhoto image={featured.image} eager sizes="100vw" fallbackAlt={name} />
          ) : null}
        </div>
        <div className="sr-hero-scrim" aria-hidden="true" />
        <div className="sr-hero-copy">
          <p className="sr-eyebrow">
            {onSaleCount ? (
              <>
                <span className="evl-num">{onSaleCount}</span> electric cars on sale in the US
              </>
            ) : (
              "Electric cars on sale in the US"
            )}
            <span className="sr-eyebrow-more"> · US prices · EPA range</span>
          </p>
          <h1 id="sr-h1">
            Every EV.
            <br />
            One showroom.
          </h1>
        </div>
        {featured ? (
          <HomeCardLink
            className="sr-feature"
            to={featured.path}
            section="hero"
            position={1}
            modelKey={featured.key}
            aria-label={`Featured: ${name}${price ? `, from ${price}` : ""}${range ? `, ${range} ${featured.max_range?.unit ?? ""} ${featured.max_range?.cycle ?? ""}` : ""}`}
          >
            <small>Featured</small>
            <b>{name}</b>
            <span className="sr-feature-n">
              {price ? (
                <>
                  From <strong className="evl-num">{price}</strong>
                </>
              ) : null}
              {price && range ? " · " : null}
              {range ? (
                <>
                  <strong className="evl-num">{range}</strong> {featured.max_range?.unit} {featured.max_range?.cycle}
                </>
              ) : null}
            </span>
            <span className="sr-feature-go" aria-hidden="true">
              <Arrow />
            </span>
          </HomeCardLink>
        ) : null}
      </div>

      <div className="sr-search-wrap">
        <form className="sr-search" role="search" onSubmit={onSubmit}>
          <svg className="sr-search-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>
          <label htmlFor={searchId} className="sr-vh">
            Search the EVs on sale in the US by make or model
          </label>
          <input
            id={searchId}
            type="search"
            autoComplete="off"
            placeholder="Search a make or model"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="evl-btn sr-search-btn" type="submit">
            Find your EV
          </button>
        </form>
      </div>
      {popular.length ? (
        <p className="sr-popular">
          <span>Popular:</span>
          {popular.map((m, i) => (
            <HomeCardLink key={m.key} to={m.path} section="popular" position={i + 1} modelKey={m.key}>
              {m.make?.name} {m.name}
            </HomeCardLink>
          ))}
        </p>
      ) : (
        <p className="sr-popular" aria-hidden="true">
          &nbsp;
        </p>
      )}
    </section>
  );
}

// -------------------------------------------------------------------- on the floor

function CarCard({ m, position, section }: { m: CatalogModelCard; position: number; section: string }) {
  const price = priceFigure(m.from_price);
  const range = rangeFigure(m.max_range);
  return (
    <HomeCardLink className="sr-car" to={m.path} section={section} position={position} modelKey={m.key}>
      <div className="sr-car-img">
        <HomePhoto image={m.image} fallbackAlt={`${m.make?.name ?? ""} ${m.name ?? ""}`.trim()} sizes="(max-width: 720px) 100vw, (max-width: 980px) 50vw, 420px" />
        <span className="sr-car-go" aria-hidden="true">
          View <Arrow />
        </span>
      </div>
      <div className="sr-car-meta">
        <div className="sr-car-name">
          <span className="sr-make">{m.make?.name}</span>
          <h3>{m.name}</h3>
        </div>
        <div className="sr-nums">
          <div>
            <small>From</small>
            {price ? <Figure value={price.value} label="Starting price" /> : <span className="sr-nof">Not on file</span>}
          </div>
          <div>
            <small>{m.max_range?.cycle ? `${m.max_range.cycle} range` : "Range"}</small>
            {range ? <Figure value={range.value} unit={range.unit} label="Range" /> : <span className="sr-nof">Not on file</span>}
          </div>
        </div>
      </div>
      {price?.caption ? <p className="sr-car-cap">From: {price.caption}</p> : null}
    </HomeCardLink>
  );
}

function SkeletonCard() {
  return (
    <div className="sr-car sr-skel" aria-hidden="true">
      <div className="sr-car-img">
        <div className="sr-skel-photo" />
      </div>
      <div className="sr-car-meta">
        <div className="sr-car-name">
          <span className="sr-skel-line" style={{ width: 70 }} />
          <span className="sr-skel-line sr-skel-line--big" style={{ width: 140 }} />
        </div>
      </div>
    </div>
  );
}

/**
 * What the floor shows. No query: the top 12 consumer models with a photo in popularity
 * order (body filter applied); `total` = every US on-sale model of that body style. With a
 * query: every US on-sale model (commercial too) that matches, consumer models first in
 * popularity order, capped at 24; `total` = all matches.
 */
function selectFloor(feed: Feed, body: string, q: string) {
  const inBody = (m: CatalogModelCard) => body === "all" || m.body_style === body;
  if (q) {
    const consumer = feed.models.filter((m) => inBody(m) && matchesQuery(m, q));
    const consumerKeys = new Set(feed.models.map((m) => m.key));
    const commercial = feed.onSale.filter((m) => !consumerKeys.has(m.key) && inBody(m) && matchesQuery(m, q));
    const ranked = [...consumer, ...commercial];
    return { shown: ranked.slice(0, SEARCH_CAP), total: ranked.length };
  }
  // total counts every US on-sale model of that body style (commercial too), like "See all N"
  const shown = feed.models.filter((m) => inBody(m) && !!m.image?.url).slice(0, FLOOR_SIZE);
  return { shown, total: feed.onSale.filter(inBody).length };
}

function Floor({ feed, query, setQuery }: { feed: Feed; query: string; setQuery: (q: string) => void }) {
  const track = useHomeTrack();
  const reportSearch = useHomeSearchTracking();
  const [body, setBody] = useState("all");
  const tabs = useMemo(() => bodyTabs(feed.models), [feed.models]);
  const q = query.trim();

  const select = (b: string) => selectFloor(feed, b, q);
  const { shown, total } = useMemo(() => selectFloor(feed, body, q), [feed, body, q]);

  useEffect(() => {
    if (!feed.isLoading) reportSearch(query, total);
  }, [query, total, feed.isLoading, reportSearch]);

  const pickBody = (value: string) => {
    setBody(value);
    track.filter("body_style", value === "all" ? "any" : value, select(value).shown.length);
  };

  const onSale = feed.onSale.length;
  const bodyName = body === "all" ? "EVs" : plural(bodyStyleLabel(body) ?? body);
  let summary: string;
  if (feed.isLoading) summary = "Loading the EVs on sale in the US…";
  else if (feed.isError) summary = "The car list could not be loaded. Please try again in a moment.";
  else if (q)
    summary =
      total === 0
        ? `No ${body === "all" ? "car" : bodyStyleLabel(body)} on sale in the US matches “${q}”.`
        : total > shown.length
          ? `Showing ${shown.length} of the ${total} ${bodyName} on sale in the US that match “${q}”.`
          : `${total} of the ${onSale} EVs on sale in the US ${total === 1 ? "matches" : "match"} “${q}”.`;
  else
    summary = `${shown.length} of the ${total} ${body === "all" ? "EVs" : bodyName} on sale in the US. Open any car for every version, price and spec.`;

  return (
    <section className="sr-block evl-wrap" id="sr-floor" aria-labelledby="sr-floor-h">
      <div className="sr-sec-head">
        <div>
          <h2 id="sr-floor-h">On the floor</h2>
          <p className="sr-summary" aria-live="polite">{summary}</p>
          {feed.isError ? (
            <button type="button" className="evl-btn evl-btn--ghost sr-retry" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          ) : null}
        </div>
        {feed.isLoading ? <div className="sr-tabs sr-tabs--skel" aria-hidden="true" /> : null}
        {tabs.length ? (
          <div className="sr-tabs" role="group" aria-label="Body style">
            {[{ value: "all", count: 0 }, ...tabs].map((t) => (
              <button key={t.value} type="button" aria-pressed={body === t.value} onClick={() => pickBody(t.value)}>
                {t.value === "all" ? "All" : plural(bodyStyleLabel(t.value) ?? t.value)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="sr-grid">
        {feed.isLoading
          ? Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} />)
          : shown.map((m, i) => <CarCard key={m.key} m={m} position={i + 1} section={q ? "search" : "on_the_floor"} />)}
        {!feed.isLoading && !feed.isError && shown.length === 0 ? (
          <div className="sr-empty">
            <p>Try another make or model.</p>
            <button
              type="button"
              className="evl-btn evl-btn--ghost"
              onClick={() => {
                setQuery("");
                setBody("all");
                track.filter("body_style", "any", Math.min(FLOOR_SIZE, feed.models.length));
              }}
            >
              Show the most popular EVs
            </button>
          </div>
        ) : null}
      </div>

      {onSale ? (
        <div className="sr-center">
          <HomeCardLink className="sr-btn-dark" to="/cars" section="on_the_floor" target="cars" cta="see_all">
            See all {onSale} electric cars <Arrow />
          </HomeCardLink>
        </div>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------- longest range

function LongestRange() {
  const best = useCatalogBest("longest-range-evs", 5);
  const items = (best.data?.items ?? []).filter((it): it is CatalogBestItem & { value: number } => it.rank != null && !!it.value);
  if (best.isError || (!best.isLoading && items.length < 3)) return null;
  if (best.isLoading) return <section className="sr-band sr-band--loading" aria-hidden="true" />;

  const top = items[0];
  const listPath = best.data?.path ?? "/best/longest-range-evs";
  const ranked = best.data?.ranked;
  const topName = top.name ?? `${top.model.make?.name ?? ""} ${top.model.name ?? ""}`.trim();

  return (
    <section className="sr-band" aria-labelledby="sr-range-h">
      <div className="evl-wrap sr-range">
        <div className="sr-range-lead">
          <p className="sr-eyebrow sr-eyebrow--g">Longest range on sale</p>
          <HomeCardLink className="sr-lead-link" to={top.model.path} section="longest_range" position={1} modelKey={top.model.key}>
            <span className="sr-big evl-num">
              {Math.round(top.value).toLocaleString("en-US")}
              <i>{top.unit}</i>
            </span>
            <h2 id="sr-range-h">
              {topName}
              {top.variant?.name ? ` ${top.variant.name}` : ""}
            </h2>
            <span className="sr-q">
              {[top.qualifier, ranked ? `Number 1 of the ${ranked} EVs on sale in the US ranked by range` : null].filter(Boolean).join(". ")}.
            </span>
            <span className="sr-lead-photo">
              <HomePhoto image={top.model.image} fallbackAlt={topName} sizes="(max-width: 1100px) 100vw, 620px" />
            </span>
          </HomeCardLink>
        </div>
        <div>
          <ol className="sr-rank">
            {items.map((it) => {
              const name = it.name ?? `${it.model.make?.name ?? ""} ${it.model.name ?? ""}`.trim();
              const pct = Math.max(4, Math.round((it.value / top.value) * 1000) / 10);
              return (
                <li key={it.model.key}>
                  <HomeCardLink to={it.model.path} section="longest_range" position={it.rank} modelKey={it.model.key}>
                    <span className="sr-rk evl-num">
                      <span className="sr-vh">Number </span>
                      {it.rank}
                    </span>
                    <span className="sr-thumb">
                      <HomePhoto image={it.model.image} fallbackAlt={name} sizes="160px" />
                    </span>
                    <span className="sr-rk-body">
                      <span className="sr-rk-top">
                        <b>{name}</b>
                        <span className="sr-rk-val evl-num">
                          {Math.round(it.value).toLocaleString("en-US")}
                          <i> {it.unit}</i>
                        </span>
                      </span>
                      <span className="sr-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                      <small>{[it.variant?.name, it.qualifier].filter(Boolean).join(" · ")}</small>
                    </span>
                  </HomeCardLink>
                </li>
              );
            })}
          </ol>
          <HomeCardLink className="sr-more" to={listPath} section="longest_range" target="best" cta="see_all">
            See the full range ranking <Arrow />
          </HomeCardLink>
          {best.data?.excluded?.reason ? <p className="sr-note">{best.data.excluded.reason}</p> : null}
        </div>
      </div>
    </section>
  );
}

// -------------------------------------------------------------------------- brands

function Brands({ feed }: { feed: Feed }) {
  const meta = useCatalogMeta();
  const brands = useMemo(() => brandCounts(feed.onSale), [feed.onSale]);
  if (feed.isError || (!feed.isLoading && brands.length < 4)) return null;
  const makes = meta.data?.counts?.makes;
  const models = meta.data?.counts?.models;

  return (
    <section className="sr-block evl-wrap" aria-labelledby="sr-brands-h">
      <div className="sr-sec-head">
        <div>
          <h2 id="sr-brands-h">Shop by brand</h2>
          <p>
            {makes && models
              ? `${makes} brands and ${models} models in the catalog, today’s cars and the older ones.`
              : "The brands with the most EVs on sale in the US."}
          </p>
        </div>
        <HomeCardLink className="evl-btn evl-btn--ghost sr-btn-outline" to="/make" section="brands" target="make" cta="see_all">
          All brands
        </HomeCardLink>
      </div>
      <div className="sr-brands">
        {feed.isLoading
          ? Array.from({ length: 12 }, (_, i) => <span key={i} className="sr-brand sr-skel" aria-hidden="true" />)
          : brands.map((b, i) => (
              <HomeCardLink key={b.slug} className="sr-brand" to={b.path} section="brands" position={i + 1} target="make">
                <b>{b.name}</b>
                <span>
                  <span className="evl-num">{b.count}</span> on sale
                </span>
              </HomeCardLink>
            ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------- compare

function CompareBand() {
  return (
    <section className="sr-cta" aria-labelledby="sr-cta-h">
      <div>
        <h2 id="sr-cta-h">Two cars in mind?</h2>
        <p>Put them side by side: price, range, 0–60, charging and every version.</p>
      </div>
      <HomeCardLink className="evl-btn sr-cta-btn" to="/compare" section="compare_cta" target="compare">
        Compare side by side
      </HomeCardLink>
    </section>
  );
}
