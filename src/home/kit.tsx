// The shared kit for the home views. A view imports from here (`../../kit`) and never
// needs to edit a shared file. Handover: _catalog_work/handover/home-shell.md.
import { AnchorHTMLAttributes, MouseEvent, ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import CatalogImage from "../components/catalog/CatalogImage";
import { popularityRank } from "../data/popularity";
import { useCatalogModels } from "../hooks/useCatalog";
import { AccelFigure, CatalogImageData, CatalogModelCard, PriceFigure, RangeFigure } from "../types/catalog";
import { formatMoney, num, priceBasisLabel } from "../utils/catalogFormat";
import { useHomeView } from "./context";
import { HomeView } from "./experiment";
import {
  CardCta,
  CardTarget,
  HomeCardClick,
  trackHomeCardClick,
  trackHomeCompare,
  trackHomeFilter,
  trackHomeSearch,
} from "./track";

// ------------------------------------------------------------ view identity + ready

export type { HomeView } from "./experiment";
export { HOME_VIEWS, VIEW_LABELS } from "./experiment";
export { useHomeView, useHomeViewReady } from "./context";

// ------------------------------------------------------------------- events

export type { CardCta, CardTarget, HomeCardClick } from "./track";
export { trackHomeCardClick, trackHomeCompare, trackHomeFilter, trackHomeSearch, homeAttribution } from "./track";

/** The event helpers with `view` filled in from the surrounding view. */
export function useHomeTrack() {
  const view = useHomeView();
  return useMemo(
    () => ({
      view,
      cardClick: (c: Omit<HomeCardClick, "view">) => trackHomeCardClick({ ...c, view }),
      filter: (filter: string, value: string | number | boolean | null, resultCount: number | null, extra?: Record<string, unknown>) =>
        trackHomeFilter({ ...extra, view, filter, value, result_count: resultCount }),
      compare: (action: "add" | "remove" | "open", count: number) => trackHomeCompare({ view, action, count }),
    }),
    [view]
  );
}

/**
 * `home_search_used`, debounced 1 s after the last keystroke. Call the returned function on
 * every change with the query and the number of results it gives; an empty query sends
 * nothing. The query text itself is never sent (only its length).
 */
export function useHomeSearchTracking(view?: HomeView) {
  const ctx = useHomeView();
  const v = view ?? ctx;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef("");
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return useCallback(
    (query: string, resultCount: number) => {
      if (timer.current) clearTimeout(timer.current);
      const q = query.trim();
      if (!q) return;
      timer.current = setTimeout(() => {
        if (q === last.current) return;
        last.current = q;
        trackHomeSearch({ view: v, query_length: q.length, result_count: resultCount });
      }, 1000);
    },
    [v]
  );
}

type AnchorRest = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick" | "children">;

export interface HomeCardLinkProps extends AnchorRest {
  /** a catalog path: model.path, make.path, changes path, "/best/...", "/compare/...", "/cars" */
  to: string;
  section: string;
  position?: number | null;
  /** the model's catalog key (`model.key`, e.g. "tesla/model-y"); null for non-model links */
  modelKey?: string | null;
  target?: CardTarget;
  cta?: CardCta;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  children: ReactNode;
}

/**
 * A link from a home view to a catalog page. Fires `home_card_clicked` (and stores the
 * click for the BuyBlock's attribution) before navigating. A plain `<a>` (react-router
 * Link): style it with `className`. Never put another control inside it.
 */
export function HomeCardLink({
  to,
  section,
  position = null,
  modelKey = null,
  target = "model",
  cta = "card",
  onClick,
  children,
  ...rest
}: HomeCardLinkProps) {
  const view = useHomeView();
  return (
    <Link
      to={to}
      {...rest}
      onClick={(e) => {
        trackHomeCardClick({ view, section, position, model_key: modelKey, target, cta });
        onClick?.(e);
      }}
    >
      {children}
    </Link>
  );
}

/** "Check price" goes to the model page's buy block: one conversion step for every view. */
export const checkPriceHref = (modelPath: string) => `${modelPath}#buy`;

// --------------------------------------------------------------------- data

/**
 * The US on-sale feed: the same React Query key as Lineup's default (US) market, so
 * switching views refetches nothing. `all` = every model card the US query returns,
 * `onSale` = effective status current in the US, `consumer` = on sale and not commercial.
 */
export function useUsOnSaleFeed() {
  const query = useCatalogModels({ market: "US" });
  const all = query.data?.models;
  const onSale = useMemo(() => (all ?? []).filter((m) => (m.market_status ?? m.status) === "current"), [all]);
  const consumer = useMemo(() => onSale.filter((m) => !m.is_commercial), [onSale]);
  return {
    all: all ?? [],
    onSale,
    consumer,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    /** true once data or an error is in: pass to useHomeViewReady together with your own queries */
    isSettled: !query.isLoading,
  };
}

export const byPopularity = (a: CatalogModelCard, b: CatalogModelCard) =>
  popularityRank(a.slug, a.make?.slug) - popularityRank(b.slug, b.make?.slug) || (a.name ?? "").localeCompare(b.name ?? "");

/** A manufacturer press JPG served by the site (`/pub_assets/car_images/catalog/…jpg`). */
export const isPressPhoto = (image: CatalogImageData | null | undefined) =>
  !!image?.url && /^\/pub_assets\/car_images\/catalog\/.+\.jpe?g$/i.test(image.url);

/**
 * US on-sale models in popularity order (`popularityRank`, the Lineup's default sort).
 * `consumerOnly` (default true) drops commercial vehicles; `withPhoto` keeps models with any
 * photo, `pressPhoto` only those with a press JPG (heroes).
 */
export function usePopularOnSale(opts: { limit?: number; consumerOnly?: boolean; withPhoto?: boolean; pressPhoto?: boolean } = {}) {
  const feed = useUsOnSaleFeed();
  const { limit, consumerOnly = true, withPhoto = false, pressPhoto = false } = opts;
  const models = useMemo(() => {
    let list = consumerOnly ? feed.consumer : feed.onSale;
    if (withPhoto) list = list.filter((m) => !!m.image?.url);
    if (pressPhoto) list = list.filter((m) => isPressPhoto(m.image));
    const sorted = [...list].sort(byPopularity);
    return limit ? sorted.slice(0, limit) : sorted;
  }, [feed.consumer, feed.onSale, consumerOnly, withPhoto, pressPhoto, limit]);
  return { ...feed, models };
}

export {
  useCatalogBest,
  useCatalogChangesIndex,
  useCatalogMakes,
  useCatalogMeta,
  useCatalogPriceChanges,
} from "../hooks/useCatalog";

// --------------------------------------------------------- formatting + figures

export {
  BODY_STYLE_LABELS,
  bodyStyleLabel,
  formatDate,
  formatMoney,
  formatPartialDate,
  formatPriceFigure,
  formatRange,
  formatRangeFigure,
  formatYears,
  modelDisplayName,
  num,
  priceBasisLabel,
  statusLabel,
} from "../utils/catalogFormat";

export interface FigureParts {
  /** the number as text, e.g. "$38,380", "321", "4.2" */
  value: string;
  /** small unit after the number ("mi EPA" is split: unit "mi", cycle in the caption) */
  unit: string | null;
  /** grey caption: trim · model year · basis or cycle, as the API gives them */
  caption: string | null;
}

const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || null;

/** "$38,380" + "Long Range RWD · 2026 model year · MSRP excl. destination". Null when no price. */
export function priceFigure(p: PriceFigure | null | undefined): FigureParts | null {
  const value = p ? formatMoney(p.value, p.currency) : null;
  if (!p || !value) return null;
  return {
    value,
    unit: null,
    caption: join([
      p.variant?.name,
      p.model_year ? `${p.model_year} model year` : null,
      priceBasisLabel(p.basis),
      p.is_estimate ? "manufacturer estimate" : null,
    ]),
  };
}

/** "321" mi + "EPA · Long Range AWD · 2026 model year". Null when no range. */
export function rangeFigure(r: RangeFigure | null | undefined): FigureParts | null {
  if (!r || !r.value) return null;
  return {
    value: Math.round(r.value).toLocaleString("en-US"),
    unit: r.unit,
    caption: join([r.cycle, r.variant?.name, r.model_year ? `${r.model_year} model year` : null, r.is_estimate ? "manufacturer estimate" : null]),
  };
}

/** "3.5" s + "0–60 mph · Performance". Null when no figure. */
export function accelFigure(a: AccelFigure | null | undefined, label = "0–60 mph"): FigureParts | null {
  if (!a || !a.value) return null;
  return { value: num(a.value, 2) ?? String(a.value), unit: a.unit ?? "s", caption: join([label, a.variant?.name]) };
}

/**
 * The one figure style: tabular number, small unit, grey caption. Size it from the
 * parent's font-size (the value is 1em). `as="div"` for block layout.
 */
export function Figure({
  value,
  unit,
  caption,
  className,
  label,
}: {
  value: ReactNode;
  unit?: ReactNode;
  caption?: ReactNode;
  className?: string;
  /** visually hidden prefix for screen readers, e.g. "Starting price" */
  label?: string;
}) {
  return (
    <span className={`evl-figure${className ? ` ${className}` : ""}`}>
      <span className="evl-figure__value">
        {label ? <span style={visuallyHidden}>{label}: </span> : null}
        {value}
        {unit ? <span className="evl-figure__unit">{unit}</span> : null}
      </span>
      {caption ? <span className="evl-figure__caption">{caption}</span> : null}
    </span>
  );
}

const visuallyHidden = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0,0,0,0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

/**
 * The one photo frame: 16:9 box, 18 px radius, the API's alt text, lazy unless `eager`
 * (Showroom hero, Magazine lead only: eager also sets fetchpriority="high").
 */
export function HomePhoto({
  image,
  eager = false,
  sizes,
  fallbackAlt = "",
  ratio = 16 / 9,
  showCredit = false,
  className,
}: {
  image: CatalogImageData | null | undefined;
  eager?: boolean;
  sizes?: string;
  fallbackAlt?: string;
  ratio?: number;
  showCredit?: boolean;
  className?: string;
}) {
  return (
    <div className={`evl-photo${className ? ` ${className}` : ""}`}>
      <CatalogImage
        image={image}
        ratio={ratio}
        eager={eager}
        sizes={sizes}
        fallbackAlt={fallbackAlt}
        showCredit={showCredit}
        borderRadius="var(--evl-r-card)"
        placeholder="No photo yet"
      />
    </div>
  );
}
