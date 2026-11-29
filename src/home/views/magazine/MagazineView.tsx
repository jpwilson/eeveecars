// The Magazine home view: a serif "EV Lineup" masthead, a lead "what changed" story, price
// watch, brands that went under, the charts and a browse grid. Every headline, deck, caption
// and car comes from the API (FEATURES_BRIEF_3.md section 4); the templates are in
// magazineText.ts. Each section hides itself when its query fails or has too few items.
import { MouseEvent, ReactNode, useId, useMemo, useState } from "react";
import type {
  CatalogBestItem,
  CatalogBestResponse,
  CatalogMakeSummary,
  CatalogModelCard,
  ChangesIndexItem,
  PriceChangeItem,
} from "../../../types/catalog";
import {
  Figure,
  HomeCardLink,
  HomePhoto,
  bodyStyleLabel,
  checkPriceHref,
  formatMoney,
  formatYears,
  isPressPhoto,
  priceBasisLabel,
  priceFigure,
  statusLabel,
  useCatalogBest,
  useCatalogChangesIndex,
  useCatalogMakes,
  useCatalogMeta,
  useCatalogPriceChanges,
  useHomeSearchTracking,
  useHomeTrack,
  useHomeViewReady,
  usePopularOnSale,
} from "../../kit";
import {
  changesDeck,
  changesHeadline,
  changesKicker,
  changesSubject,
  cutAmount,
  cutPercent,
  defunctMakes,
  deltaRows,
  goneDeck,
  goneHeadline,
  goneCountLine,
  partialDate,
  plural,
  priceDeck,
  priceHeadline,
  secNo,
  splitDate,
  yearSpan,
} from "./magazineText";
import "./magazine.css";

type Feed = ReturnType<typeof usePopularOnSale>;
type BestQuery = { data?: CatalogBestResponse; isError: boolean; isLoading: boolean };

const MIN_ITEMS = 3;
const BROWSE_FIRST = 16;
const OBITS = 8;

/** The items of a list query, or [] when it failed or is still loading. */
const bestItems = (q: BestQuery) => (q.isError ? [] : q.data?.items?.filter((i) => i.model && i.value !== null) ?? []);
/** The catalog key ("tesla/model-y") from a model path ("/make/tesla/model-y"). */
const keyFromPath = (path: string | null | undefined) => {
  const m = /^\/make\/([^/]+)\/([^/#?]+)/.exec(path ?? "");
  return m ? `${m[1]}/${m[2]}` : null;
};
const carName = (m: CatalogModelCard) => {
  const mk = m.make?.name ?? "";
  const md = m.name ?? "";
  return mk && md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`.trim();
};

export default function MagazineView() {
  const feed = usePopularOnSale();
  const meta = useCatalogMeta();
  const changes = useCatalogChangesIndex({ market: "US", limit: 6 });
  const prices = useCatalogPriceChanges({ market: "US", direction: "down" });
  const makes = useCatalogMakes();
  const under40 = useCatalogBest("evs-under-40k", 10);
  const fastest = useCatalogBest("fastest-evs", 5);
  const cheapest = useCatalogBest("cheapest-evs", 5);
  const longest = useCatalogBest("longest-range-evs", 5);

  // The first screen: masthead, lead story and the two side stories.
  useHomeViewReady(!feed.isLoading && !meta.isLoading && !changes.isLoading && !prices.isLoading && !makes.isLoading);

  const cuts = prices.isError ? [] : prices.data?.items ?? [];
  const gone = useMemo(() => (makes.isError ? [] : defunctMakes(makes.data?.makes)), [makes.isError, makes.data]);
  const lists = { under40: bestItems(under40), fastest: bestItems(fastest), cheapest: bestItems(cheapest), longest: bestItems(longest) };
  const changeItems = changes.isError ? [] : changes.data?.items ?? [];
  const hasLead = changeItems.some((c) => isPressPhoto(c.newer?.image));
  const leadLoading = changes.isLoading || prices.isLoading || makes.isLoading;
  const chartCols = [lists.longest, lists.fastest, lists.cheapest].filter((l) => l.length >= MIN_ITEMS).length;

  // Numbered sections, in page order; a section that hides itself takes no number.
  const sections: { id: string; nav: string; show: boolean }[] = [
    { id: "mag-range40", nav: "Rankings", show: lists.under40.length >= MIN_ITEMS },
    { id: "mag-price", nav: "Price watch", show: cuts.length >= MIN_ITEMS },
    { id: "mag-gone", nav: "Brands that went under", show: gone.length >= MIN_ITEMS },
    { id: "mag-charts", nav: "The charts", show: chartCols >= 2 },
    { id: "mag-browse", nav: "Every EV", show: !feed.isError && feed.models.length > 0 },
  ];
  const shown = sections.filter((s) => s.show);
  const no = (id: string) => secNo(shown.findIndex((s) => s.id === id));

  return (
    <div className="v-magazine evl-view">
      <Masthead
        feed={feed}
        makesOnFile={meta.data?.counts?.makes ?? null}
        dataAsOf={meta.data?.dataAsOf ?? null}
        nav={shown}
        top={leadLoading || hasLead ? "What changed" : cuts.length || gone.length >= MIN_ITEMS ? "Top stories" : null}
      />
      <main className="mag-wrap">
        <Lead
          changes={changeItems}
          loading={leadLoading}
          cuts={cuts}
          cutsCount={prices.data?.count ?? cuts.length}
          priceSectionShown={cuts.length >= MIN_ITEMS}
          gone={gone}
          feed={feed}
        />
        <Numbers lists={lists} />
        {lists.under40.length >= MIN_ITEMS && <Range40 no={no("mag-range40")} list={under40.data!} items={lists.under40} />}
        {cuts.length >= MIN_ITEMS && <PriceWatch no={no("mag-price")} items={cuts} rule={prices.data?.rule ?? null} notes={prices.data?.notes ?? []} />}
        {gone.length >= MIN_ITEMS && <Gone no={no("mag-gone")} gone={gone} feed={feed} />}
        {chartCols >= 2 && (
          <Charts
            no={no("mag-charts")}
            cols={[
              { kicker: "EPA range", title: "Goes furthest", list: longest.data, items: lists.longest, section: "chart_range" },
              { kicker: "0–60 mph", title: "Quickest", list: fastest.data, items: lists.fastest, section: "chart_quickest" },
              { kicker: "List price", title: "Cheapest", list: cheapest.data, items: lists.cheapest, section: "chart_cheapest" },
            ]}
          />
        )}
        {!feed.isError && feed.models.length > 0 && <Browse no={no("mag-browse")} feed={feed} />}
      </main>
    </div>
  );
}

// ------------------------------------------------------------------------- helpers

/** In-page jump: scroll and move focus, without touching the URL (the view lives on `/`). */
function jumpTo(id: string) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  };
}

/** `hidden`: a duplicate link (a photo next to its headline link): out of the tab order and the accessibility tree. */
function InPage({ to, className, children, hidden }: { to: string; className?: string; children: ReactNode; hidden?: boolean }) {
  return (
    <a
      href={`#${to}`}
      className={className}
      onClick={jumpTo(to)}
      {...(hidden ? { tabIndex: -1, "aria-hidden": true } : {})}
    >
      {children}
    </a>
  );
}

function SecHead({ no, title, children, id }: { no: string; title: string; children?: ReactNode; id: string }) {
  return (
    <header className="sec-head">
      <span className="sec-no" aria-hidden="true">
        {no}
      </span>
      <h2 id={`${id}-h`}>{title}</h2>
      {children ? <p>{children}</p> : null}
    </header>
  );
}

/** "363" + small "mi", or "$28,995" (no unit), from a ranked list item. */
function bestValue(it: CatalogBestItem): { value: string; unit: string | null } {
  const unit = it.unit ?? null;
  if (unit && /^[A-Z]{3}$/.test(unit)) return { value: formatMoney(it.value, unit) ?? it.display ?? "", unit: null };
  const v = it.value !== null ? Number(it.value.toFixed(2)).toLocaleString("en-US") : it.display ?? "";
  return { value: v, unit };
}

// ------------------------------------------------------------------------ masthead

function Masthead({
  feed,
  makesOnFile,
  dataAsOf,
  nav,
  top,
}: {
  feed: Feed;
  makesOnFile: number | null;
  dataAsOf: string | null;
  nav: { id: string; nav: string }[];
  /** the first nav item: "What changed" (lead story), "Top stories" (side stories only) or none */
  top: string | null;
}) {
  const onSale = feed.isLoading || feed.isError ? null : feed.onSale.length;
  const asOf = partialDate(dataAsOf);
  const facts = [onSale !== null ? `${onSale.toLocaleString("en-US")} on sale in the US` : null, makesOnFile ? `${makesOnFile.toLocaleString("en-US")} brands on file` : null].filter(Boolean);
  return (
    <header className="mast">
      <div className="mag-wrap mast-top">
        {asOf ? <span>Data as of {asOf}</span> : <span className="mast-skel" aria-hidden="true" />}
        <span>US edition</span>
        <span className="sp" />
        <span className="mast-basis">US prices · EPA range</span>
      </div>
      <div className="mag-wrap mast-main">
        <h1 className="logo">
          EV <em>Lineup</em>
        </h1>
        <div className="mast-side">
          <p>
            Every electric car, old and new.
            {facts.length ? <> {facts.join(", ")}.</> : null}
          </p>
          <div className="row">
            <HomeCardLink to="/compare" section="masthead" position={1} target="compare" cta="see_all" className="evl-btn">
              Compare cars
            </HomeCardLink>
            <HomeCardLink to="/cars" section="masthead" position={2} target="cars" cta="see_all" className="evl-btn evl-btn--ghost">
              Every EV
            </HomeCardLink>
          </div>
        </div>
      </div>
      <nav className="mag-wrap sections" aria-label="Magazine sections">
        {top ? (
          <InPage to="mag-lead" className="now">
            {top}
          </InPage>
        ) : null}
        {nav.map((s) => (
          <InPage key={s.id} to={s.id}>
            {s.nav}
          </InPage>
        ))}
      </nav>
    </header>
  );
}

// ---------------------------------------------------------------------------- lead

function Lead({
  changes,
  loading,
  cuts,
  cutsCount,
  priceSectionShown,
  gone,
  feed,
}: {
  changes: ChangesIndexItem[];
  loading: boolean;
  cuts: PriceChangeItem[];
  cutsCount: number;
  priceSectionShown: boolean;
  gone: CatalogMakeSummary[];
  feed: Feed;
}) {
  // The lead needs a press photo (never a legacy PNG in the hero): the newest pair that has one.
  const leadIdx = changes.findIndex((c) => isPressPhoto(c.newer?.image));
  const lead = leadIdx >= 0 ? changes[leadIdx] : null;
  const more = changes.filter((_, i) => i !== leadIdx).slice(0, 4);
  // The side story is a car you can still buy, with a proper photo, when there is one.
  const cut =
    cuts.find((c) => c.still_sold !== false && isStoryPhoto(c.model.image)) ??
    cuts.find((c) => c.still_sold !== false) ??
    cuts[0] ??
    null;
  const goneStory = gone.length >= MIN_ITEMS;

  if (loading) {
    return (
      <section className="lead" id="mag-lead" tabIndex={-1} aria-busy="true" aria-label="Loading the lead stories">
        <div className="story-lead">
          <div className="skel skel-photo" />
          <div className="skel skel-line" style={{ width: "40%", marginTop: 22 }} />
          <div className="skel skel-head" />
          <div className="skel skel-head" style={{ width: "70%" }} />
        </div>
        <div className="lead-side">
          <div className="story">
            <div className="skel skel-photo" />
            <div className="skel skel-line" style={{ width: "30%", marginTop: 16 }} />
            <div className="skel skel-head-s" />
          </div>
        </div>
      </section>
    );
  }
  if (!lead && !cut && !goneStory) return null;

  return (
    <>
      <section className={lead ? "lead" : "lead lead--side-only"} id="mag-lead" tabIndex={-1} aria-labelledby={lead ? "mag-lead-h" : undefined} aria-label={lead ? undefined : "Top stories"}>
        {lead ? <LeadStory item={lead} /> : null}
        {(cut || goneStory) && (
          <aside className="lead-side" aria-label="More stories">
            {cut ? (
              <article className="story">
                {isStoryPhoto(cut.model.image) ? (
                  <HomeCardLink to={cut.model.path} section="side_price_watch" position={1} modelKey={cut.model.key} className="photo-hover" tabIndex={-1} aria-hidden="true">
                    <HomePhoto image={cut.model.image} fallbackAlt={cut.model.display_name ?? ""} sizes="(max-width: 1100px) 50vw, 400px" />
                  </HomeCardLink>
                ) : null}
                <p className="kicker">Price watch</p>
                <HomeCardLink to={cut.model.path} section="side_price_watch" position={1} modelKey={cut.model.key} className="hl">
                  <h3 className="h-l">{priceHeadline(cut)}</h3>
                </HomeCardLink>
                <p className="deck">{priceDeck(cut, priceSectionShown ? cutsCount - 1 : 0)}</p>
                {priceSectionShown ? (
                  <InPage to="mag-price" className="link">
                    Read the list
                  </InPage>
                ) : null}
              </article>
            ) : null}
            {goneStory ? <GoneStory gone={gone} feed={feed} /> : null}
          </aside>
        )}
      </section>
      {more.length >= 2 ? (
        <section className="more" aria-labelledby="mag-more-h">
          <h2 className="kicker ink" id="mag-more-h">
            More on what changed
          </h2>
          <ol>
            {more.map((c, i) => (
              <li key={c.path}>
                <HomeCardLink to={c.path} section="more_changes" position={i + 1} modelKey={keyFromPath(c.model.path)} target="changes">
                  <span className="more-car">{changesSubject(c)}</span>
                  <span className="more-vs">
                    {c.older?.name} ({c.older?.years_text}) vs {c.newer?.name} ({c.newer?.years_text})
                  </span>
                </HomeCardLink>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}

function LeadStory({ item }: { item: ChangesIndexItem }) {
  const key = keyFromPath(item.model.path);
  const rows = deltaRows(item);
  const deck = changesDeck(item);
  return (
    <article className="story story-lead">
      <HomeCardLink to={item.path} section="lead_story" position={1} modelKey={key} target="changes" className="photo-hover" tabIndex={-1} aria-hidden="true">
        <HomePhoto image={item.newer.image} eager fallbackAlt={changesSubject(item)} sizes="(max-width: 1100px) 100vw, 860px" />
      </HomeCardLink>
      <p className="kicker">{changesKicker(item)}</p>
      <HomeCardLink to={item.path} section="lead_story" position={1} modelKey={key} target="changes" className="hl">
        <h2 className="h-xl" id="mag-lead-h">
          {changesHeadline(item)}
        </h2>
      </HomeCardLink>
      {deck ? <p className="deck">{deck}</p> : null}
      {rows.length ? (
        <dl className="deltas">
          {rows.map(({ row, older, newer }) => (
            <div key={row.key}>
              <dt className="lab">
                {row.label}
                {row.qualifier ? <span className="lab-q"> · {row.qualifier}</span> : null}
              </dt>
              <dd className="val evl-num">
                {row.status === "unchanged" ? (
                  <>
                    {newer!.value}
                    {newer!.unit ? <small>{newer!.unit}</small> : null}
                    <span className="same">unchanged</span>
                  </>
                ) : (
                  <>
                    <s aria-label={`was ${older!.value}${older!.unit ? ` ${older!.unit}` : ""}`}>{older!.value}</s>
                    <span className="to" aria-hidden="true">
                      →
                    </span>
                    <span className="visually-hidden">now </span>
                    {newer!.value}
                    {newer!.unit ? <small>{newer!.unit}</small> : null}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <HomeCardLink to={item.path} section="lead_story" position={1} modelKey={key} target="changes" className="evl-btn arrow">
        {item.model.name ?? "This model"}: old vs new
      </HomeCardLink>
    </article>
  );
}

function GoneStory({ gone, feed }: { gone: CatalogMakeSummary[]; feed: Feed }) {
  const pics = gonePhotos(gone, feed, 1);
  const pic = pics[0] ?? null;
  return (
    <article className="story">
      {pic ? (
        <InPage to="mag-gone" className="photo-hover" hidden>
          <HomePhoto image={pic.image} fallbackAlt={carName(pic)} sizes="(max-width: 1100px) 50vw, 400px" />
        </InPage>
      ) : null}
      <p className="kicker ink">Gone</p>
      <InPage to="mag-gone" className="hl">
        <h3 className="h-l">{goneHeadline(gone)}</h3>
      </InPage>
      <p className="deck">{goneDeck(gone)}</p>
      <InPage to="mag-gone" className="link">
        The timeline
      </InPage>
    </article>
  );
}

/** A photo fit for a story slot: a press photo or one of the site's own, never a Wikimedia street photo. */
const isStoryPhoto = (image: { url?: string | null } | null | undefined) =>
  !!image?.url && !/wikimedia\.org/i.test(image.url);

/** Models of defunct brands with a story-grade photo, one per brand, newest brand first (from the US feed). */
function gonePhotos(gone: CatalogMakeSummary[], feed: Feed, max: number): CatalogModelCard[] {
  const out: CatalogModelCard[] = [];
  for (const mk of gone) {
    const models = feed.all.filter((m) => m.make?.slug === mk.slug && isStoryPhoto(m.image));
    // a car that was sold beats one that was only announced; a press JPG beats other photos
    models.sort(
      (a, b) =>
        Number(b.status === "discontinued") - Number(a.status === "discontinued") ||
        Number(isPressPhoto(b.image)) - Number(isPressPhoto(a.image))
    );
    if (models[0]) out.push(models[0]);
    if (out.length >= max) break;
  }
  return out;
}

// ------------------------------------------------------------------------- numbers

function Numbers({ lists }: { lists: Record<"under40" | "fastest" | "cheapest" | "longest", CatalogBestItem[]> }) {
  const cells = [
    { label: "Longest EPA range under $40,000", item: lists.under40[0] },
    { label: "Quickest 0–60 mph on sale", item: lists.fastest[0] },
    { label: "Lowest list price on sale", item: lists.cheapest[0] },
    { label: "Longest EPA range on sale", item: lists.longest[0] },
  ].filter((c) => !!c.item);
  if (cells.length < 2) return null;
  return (
    <section className={`numbers numbers-${cells.length}`} aria-label="The numbers">
      {cells.map((c, i) => {
        const v = bestValue(c.item);
        const caption = [c.item.variant?.name, c.item.qualifier].filter(Boolean).join(" · ");
        return (
          <HomeCardLink key={c.label} to={c.item.model.path} section="numbers" position={i + 1} modelKey={c.item.model.key}>
            <Figure className="big" value={v.value} unit={v.unit} />
            <p>
              {c.label}: <b>{carName(c.item.model)}</b>
            </p>
            {caption ? <p className="cap">{caption}</p> : null}
          </HomeCardLink>
        );
      })}
    </section>
  );
}

// ------------------------------------------------------------- 01 range under 40k

function Range40({ no, list, items }: { no: string; list: CatalogBestResponse; items: CatalogBestItem[] }) {
  const [first, ...rest] = items;
  const max = Math.max(...items.map((i) => i.value ?? 0)) || 1;
  const fv = bestValue(first);
  const firstPrice = priceFigure(first.model.from_price);
  const unknown = list.excluded?.unknown ?? [];
  return (
    <section className="sec" id="mag-range40" tabIndex={-1} aria-labelledby="mag-range40-h">
      <SecHead no={no} title="Longest range under $40,000" id="mag-range40">
        {list.rule}
      </SecHead>
      <div className="range-grid">
        <figure className="range-hero">
          <HomeCardLink to={first.model.path} section="under_40k" position={1} modelKey={first.model.key} className="photo-hover" tabIndex={-1} aria-hidden="true">
            <HomePhoto image={first.model.image} fallbackAlt={carName(first.model)} sizes="(max-width: 860px) 100vw, 620px" />
          </HomeCardLink>
          <figcaption>
            <span className="one" aria-hidden="true">
              1
            </span>
            <div>
              <p className="kicker ink">{first.model.make?.name}</p>
              <HomeCardLink to={first.model.path} section="under_40k" position={1} modelKey={first.model.key} className="hl">
                <h3 className="h-l">
                  <span className="visually-hidden">Number 1: </span>
                  {first.model.name}
                </h3>
              </HomeCardLink>
              <Figure className="stat" value={fv.value} unit={fv.unit} caption={[first.variant?.name, first.qualifier].filter(Boolean).join(" · ")} />
              {firstPrice ? (
                <p className="small">
                  From {firstPrice.value}
                  {firstPrice.caption ? ` (${firstPrice.caption})` : ""}
                </p>
              ) : null}
              <div className="ctas">
                <HomeCardLink to={first.model.path} section="under_40k" position={1} modelKey={first.model.key} className="evl-btn evl-btn--ghost arrow">
                  See the {first.model.name}
                </HomeCardLink>
                <HomeCardLink
                  to={checkPriceHref(first.model.path)}
                  section="under_40k"
                  position={1}
                  modelKey={first.model.key}
                  cta="check_price"
                  className="evl-btn"
                >
                  Check price
                </HomeCardLink>
              </div>
            </div>
          </figcaption>
        </figure>
        <div>
          <ol className="rank" start={2}>
            {rest.map((it) => {
              const v = bestValue(it);
              const price = priceFigure(it.model.from_price);
              return (
                <li key={it.model.key}>
                  <HomeCardLink to={it.model.path} section="under_40k" position={it.rank ?? null} modelKey={it.model.key}>
                    <span className="n" aria-hidden="true">
                      {it.rank}
                    </span>
                    <span className="nm">
                      {carName(it.model)}
                      <small>{[it.variant?.name, price ? `from ${price.value}` : null].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="v evl-num">
                      {v.value}
                      {v.unit ? <small>{v.unit}</small> : null}
                    </span>
                    <span className="bar" aria-hidden="true">
                      <i style={{ width: `${(((it.value ?? 0) / max) * 100).toFixed(1)}%` }} />
                    </span>
                  </HomeCardLink>
                </li>
              );
            })}
          </ol>
          {unknown.length || list.path ? (
            <p className="footnote">
              {unknown.join(" ")}{" "}
              {list.path ? (
                <HomeCardLink to={list.path} section="under_40k" target="best" cta="see_all" className="link">
                  The full ranking{list.ranked ? `, all ${list.ranked}` : ""}
                </HomeCardLink>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 02 price watch

function PriceWatch({ no, items, rule, notes }: { no: string; items: PriceChangeItem[]; rule: string | null; notes: string[] }) {
  // The feature: the biggest cut on a trim still sold that has a photo (else the top cut).
  const feature =
    items.find((i) => i.still_sold !== false && isStoryPhoto(i.model.image)) ??
    items.find((i) => i.still_sold !== false && i.model.image?.url) ??
    items[0];
  return (
    <section className="sec" id="mag-price" tabIndex={-1} aria-labelledby="mag-price-h">
      <SecHead no={no} title="Price watch: EVs that got cheaper" id="mag-price">
        {rule}
      </SecHead>
      <div className="pw-grid">
        <div className="pw-feature">
          <HomeCardLink to={feature.model.path} section="price_watch" position={feature.rank} modelKey={feature.model.key} className="photo-hover" tabIndex={-1} aria-hidden="true">
            <HomePhoto image={feature.model.image} fallbackAlt={feature.model.display_name ?? ""} sizes="(max-width: 860px) 100vw, 520px" />
          </HomeCardLink>
          <div className="cap">
            <p className="kicker">{feature.still_sold !== false ? "The biggest cut on a trim still sold" : "The biggest cut"}</p>
            <HomeCardLink to={feature.model.path} section="price_watch" position={feature.rank} modelKey={feature.model.key} className="hl">
              <h3 className="h-l">{feature.label}</h3>
            </HomeCardLink>
            <div className="pw-prices evl-num">
              <s className="was" aria-label={`was ${formatMoney(feature.older.price, feature.currency)}`}>
                {formatMoney(feature.older.price, feature.currency)}
              </s>
              <span className="now">{formatMoney(feature.newer.price, feature.currency)}</span>
              <span className="chip-cut">−{cutAmount(feature)}</span>
            </div>
            <p className="small">
              {[
                feature.older.model_year && feature.newer.model_year ? `${feature.older.model_year} vs ${feature.newer.model_year} model year` : null,
                feature.basis_text,
                cutPercent(feature),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <div>
          <ol className="cuts">
            {items.map((it) => (
              <li key={`${it.model.key}-${it.variant.slug}`}>
                <span className="n" aria-hidden="true">
                  {it.rank}
                </span>
                <span className="nm">
                  <HomeCardLink to={it.variant.path || it.model.path} section="price_watch" position={it.rank} modelKey={it.model.key}>
                    {it.label}
                  </HomeCardLink>
                  <small>
                    {[yearSpan(it), priceBasisLabel(it.basis)].filter(Boolean).join(" · ")}
                    {it.still_sold === false ? <span className="gone-tag"> · no longer sold</span> : null}
                  </small>
                </span>
                <span className="pr evl-num">
                  <s aria-label={`was ${formatMoney(it.older.price, it.currency)}`}>{formatMoney(it.older.price, it.currency)}</s>
                  <b>{formatMoney(it.newer.price, it.currency)}</b>
                  <span className="chip-cut">{cutPercent(it)}</span>
                </span>
              </li>
            ))}
          </ol>
          {notes.length ? <p className="footnote">{notes.join(" ")}</p> : null}
        </div>
      </div>
    </section>
  );
}

// --------------------------------------------------------- 03 brands that went under

function Gone({ no, gone, feed }: { no: string; gone: CatalogMakeSummary[]; feed: Feed }) {
  const pics = gonePhotos(gone, feed, 2);
  const shown = gone.slice(0, OBITS);
  return (
    <section className="sec" id="mag-gone" tabIndex={-1} aria-labelledby="mag-gone-h">
      <SecHead no={no} title="Brands that went under" id="mag-gone">
        {goneCountLine(gone)}, newest first. Their cars stay in the catalog.
      </SecHead>
      <div className="gone-grid">
        {pics.length ? (
          <div className="gone-photos">
            {pics.map((m, i) => (
              <figure key={m.key}>
                <HomeCardLink to={m.path} section="gone" position={i + 1} modelKey={m.key} className="photo-hover" tabIndex={-1} aria-hidden="true">
                  <HomePhoto image={m.image} fallbackAlt={carName(m)} sizes="(max-width: 860px) 100vw, 520px" />
                </HomeCardLink>
                <figcaption>
                  <HomeCardLink to={m.path} section="gone" position={i + 1} modelKey={m.key}>
                    <b>{carName(m)}</b>
                  </HomeCardLink>
                  {" · "}
                  {[statusLabel(m.status), formatYears(m.years, m.status)].filter(Boolean).join(" · ")}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : null}
        <div>
          <ol className="obits">
            {shown.map((mk, i) => {
              const d = splitDate(mk.status_date);
              return (
                <li key={mk.slug}>
                  <div className="yr evl-num">
                    {d.year ?? "—"}
                    {d.rest ? <small>{d.rest}</small> : null}
                  </div>
                  <div>
                    <h3>
                      <HomeCardLink to={mk.path} section="gone" position={i + 1} target="make">
                        {mk.name}
                      </HomeCardLink>
                    </h3>
                    {mk.status_details ? <p>{mk.status_details}</p> : null}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="footnote">
            {gone.length > shown.length ? `${plural(gone.length - shown.length, "more brand", "more brands")} on file. ` : null}
            <HomeCardLink to="/make" section="gone" target="make" cta="see_all" className="link">
              Every brand on file
            </HomeCardLink>
          </p>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------ 04 charts

function Charts({
  no,
  cols,
}: {
  no: string;
  cols: { kicker: string; title: string; list: CatalogBestResponse | undefined; items: CatalogBestItem[]; section: string }[];
}) {
  const shown = cols.filter((c) => c.items.length >= MIN_ITEMS && c.list);
  return (
    <section className="sec" id="mag-charts" tabIndex={-1} aria-labelledby="mag-charts-h">
      <SecHead no={no} title="The charts" id="mag-charts">
        The top five on sale in the US by {shown.map((c) => c.kicker.replace("List price", "list price")).join(", ").replace(/, ([^,]*)$/, " and $1")}.
      </SecHead>
      <div className={`charts charts-${shown.length}`}>
        {shown.map((c) => (
          <div className="chart-col" key={c.section}>
            <p className="kicker">{c.kicker}</p>
            <h3>{c.title}</h3>
            <ol>
              {c.items.slice(0, 5).map((it, i) => {
                const v = bestValue(it);
                return (
                  <li key={it.model.key}>
                    <HomeCardLink to={it.model.path} section={c.section} position={i + 1} modelKey={it.model.key}>
                      <span className="n" aria-hidden="true">
                        {it.rank ?? i + 1}
                      </span>
                      <span className="nm">
                        {carName(it.model)}
                        {it.variant?.name ? <small>{it.variant.name}</small> : null}
                      </span>
                      <span className="v evl-num">
                        {v.value}
                        {v.unit ? ` ${v.unit}` : ""}
                      </span>
                    </HomeCardLink>
                  </li>
                );
              })}
            </ol>
            {c.list?.path ? (
              <HomeCardLink to={c.list.path} section={c.section} target="best" cta="see_all" className="link">
                {c.list.ranked ? `All ${c.list.ranked} ranked` : "The full list"}
              </HomeCardLink>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------ 05 browse

type SortKey = "popular" | "price" | "range" | "accel";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "popular", label: "Most popular" },
  { key: "price", label: "Lowest price" },
  { key: "range", label: "Longest range" },
  { key: "accel", label: "Quickest 0–60" },
];

const sortValue = (m: CatalogModelCard, k: SortKey): number | null => {
  if (k === "price") return m.from_price?.currency === "USD" ? m.from_price?.value ?? null : null;
  if (k === "range") return m.max_range?.value ?? null;
  if (k === "accel") return m.quickest_0_60?.value ?? null;
  return null;
};

function matches(m: CatalogModelCard, q: string) {
  if (!q) return true;
  const hay = [m.make?.name, m.name, ...(m.aliases ?? [])].filter(Boolean).join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

function Browse({ no, feed }: { no: string; feed: Feed }) {
  const track = useHomeTrack();
  const reportSearch = useHomeSearchTracking();
  const [body, setBody] = useState("all");
  const [sort, setSort] = useState<SortKey>("popular");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const searchId = useId();
  const sortId = useId();
  const models = feed.models; // US on sale, not commercial, popularity order

  const searched = useMemo(() => models.filter((m) => matches(m, query.trim())), [models, query]);
  const chips = useMemo(() => {
    const counts = new Map<string, number>();
    searched.forEach((m) => m.body_style && counts.set(m.body_style, (counts.get(m.body_style) ?? 0) + 1));
    // the chips come from the data, largest group first; the selected one stays even at 0
    const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (body !== "all" && !counts.has(body)) list.push([body, 0]);
    return list;
  }, [searched, body]);

  const result = useMemo(() => {
    const list = searched.filter((m) => body === "all" || m.body_style === body);
    if (sort === "popular") return list;
    const dir = sort === "range" ? -1 : 1;
    // cars without the figure go last, never dropped
    return [...list].sort((a, b) => {
      const va = sortValue(a, sort);
      const vb = sortValue(b, sort);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return dir * (va - vb);
    });
  }, [searched, body, sort]);
  const missing = sort === "popular" ? 0 : result.filter((m) => sortValue(m, sort) === null).length;
  const visible = all ? result : result.slice(0, BROWSE_FIRST);

  const countFor = (b: string, q = query) =>
    models.filter((m) => matches(m, q.trim()) && (b === "all" || m.body_style === b)).length;

  return (
    <section className="sec" id="mag-browse" tabIndex={-1} aria-labelledby="mag-browse-h">
      <SecHead no={no} title="Every EV on sale, by the numbers" id="mag-browse">
        {plural(models.length, "electric car", "electric cars")} on sale in the US, not counting commercial vehicles, most popular
        first. Filter by body style, sort by what matters to you.
      </SecHead>
      <div className="browse-bar">
        <div className="chips-scroll" role="group" aria-label="Body style">
          <button
            type="button"
            className="chip"
            aria-pressed={body === "all"}
            onClick={() => {
              setBody("all");
              track.filter("body_style", "any", countFor("all"));
            }}
          >
            All<span className="c">{searched.length}</span>
          </button>
          {chips.map(([b, n]) => (
            <button
              type="button"
              key={b}
              className="chip"
              aria-pressed={body === b}
              onClick={() => {
                const next = body === b ? "all" : b;
                setBody(next);
                track.filter("body_style", next === "all" ? "any" : next, countFor(next));
              }}
            >
              {bodyStyleLabel(b)}
              <span className="c">{n}</span>
            </button>
          ))}
        </div>
        <span className="sp" />
        <div className="search">
          <label htmlFor={searchId} className="visually-hidden">
            Search EVs on sale
          </label>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            id={searchId}
            type="search"
            placeholder="Search by make or model"
            value={query}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              reportSearch(e.target.value, countFor(body, e.target.value));
            }}
          />
        </div>
        <div className="sort">
          <label htmlFor={sortId}>Sort by</label>
          <select
            id={sortId}
            value={sort}
            onChange={(e) => {
              const k = e.target.value as SortKey;
              setSort(k);
              track.filter("sort", k, result.length);
            }}
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="browse-count" aria-live="polite">
        {result.length === 0
          ? "No cars match. Try another search or body style."
          : `Showing ${visible.length} of ${plural(result.length, "car", "cars")}${missing ? `; ${missing} with no figure on file for this sort are listed last` : ""}.`}
      </p>
      <div className="cards">
        {visible.map((m, i) => (
          <BrowseCard key={m.key} m={m} position={i + 1} />
        ))}
      </div>
      <div className="browse-more">
        {!all && result.length > BROWSE_FIRST ? (
          <button type="button" className="evl-btn evl-btn--ghost" onClick={() => setAll(true)}>
            Show all {result.length}
          </button>
        ) : null}
        <HomeCardLink to="/cars" section="browse" target="cars" cta="see_all" className="evl-btn arrow">
          Browse every EV
        </HomeCardLink>
        <HomeCardLink to="/compare" section="browse" target="compare" cta="see_all" className="evl-btn evl-btn--ghost">
          Compare two cars
        </HomeCardLink>
      </div>
    </section>
  );
}

function BrowseCard({ m, position }: { m: CatalogModelCard; position: number }) {
  const price = m.from_price?.value ? formatMoney(m.from_price.value, m.from_price.currency) : null;
  const range = m.max_range?.value ? `${Math.round(m.max_range.value)} ${m.max_range.unit ?? ""}`.trim() : null;
  const accel = m.quickest_0_60?.value ? `${Number(m.quickest_0_60.value.toFixed(2))} ${m.quickest_0_60.unit ?? "s"}` : null;
  return (
    <HomeCardLink to={m.path} section="browse" position={position} modelKey={m.key} className="card">
      <span className="photo-hover">
        <HomePhoto image={m.image} fallbackAlt={carName(m)} sizes="(max-width: 560px) 50vw, (max-width: 1100px) 33vw, 300px" />
      </span>
      <span className="mk">{m.make?.name}</span>
      <h3>{m.name}</h3>
      <dl>
        <div>
          <dt>From</dt>
          <dd className={price ? undefined : "na"}>{price ?? "Not on file"}</dd>
        </div>
        <div>
          <dt>Range</dt>
          <dd className={range ? undefined : "na"}>{range ?? "Not on file"}</dd>
        </div>
        <div>
          <dt>0–60</dt>
          <dd className={accel ? undefined : "na"}>{accel ?? "Not on file"}</dd>
        </div>
      </dl>
    </HomeCardLink>
  );
}
