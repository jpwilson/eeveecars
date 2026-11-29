// Pure templating for the Magazine view: every headline, deck and caption is built here
// from API fields (FEATURES_BRIEF_3.md section 4). No hand-written car copy. Type-only
// imports so node can strip-type this file for a quick check.
import type {
  CatalogMakeSummary,
  ChangesIndexItem,
  ChangesIndexRow,
  ChangesIndexSide,
  PriceChangeItem,
} from "../../../types/catalog";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2024-06-17" → "17 June 2024", "2024-06" → "June 2024", "2024" → "2024" (local copy: no runtime imports). */
export function partialDate(d: string | null | undefined): string | null {
  if (!d) return null;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(d);
  if (!m) return d;
  const [, y, mo, da] = m;
  if (mo && da) return `${Number(da)} ${MONTHS[Number(mo) - 1]} ${y}`;
  if (mo) return `${MONTHS[Number(mo) - 1]} ${y}`;
  return y;
}

/** Year plus the rest of a partial date, for the obituary column: {year: "2025", rest: "21 November"}. */
export function splitDate(d: string | null | undefined): { year: string | null; rest: string | null } {
  if (!d) return { year: null, rest: null };
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(d);
  if (!m) return { year: d, rest: null };
  const [, y, mo, da] = m;
  if (mo && da) return { year: y, rest: `${Number(da)} ${MONTHS[Number(mo) - 1]}` };
  if (mo) return { year: y, rest: MONTHS[Number(mo) - 1] };
  return { year: y, rest: null };
}

/** "on 25 March 2026" / "in March 2026" / "in 2026". */
export function datePhrase(d: string | null | undefined): string | null {
  const text = partialDate(d);
  if (!text) return null;
  return /^\d{1,2} /.test(text) ? `on ${text}` : `in ${text}`;
}

export const money = (v: number | null | undefined, currency: string | null | undefined): string | null => {
  if (v === null || v === undefined) return null;
  const abs = Math.abs(v);
  if (!currency) return abs.toLocaleString("en-US");
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(abs);
  } catch {
    return `${abs.toLocaleString("en-US")} ${currency}`;
  }
};

/** Trim stored floats: 150.0 → "150", 1.89 → "1.89". */
export function numText(v: number | null | undefined, digits = 2): string | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Number(v.toFixed(digits)).toLocaleString("en-US");
}

const isCurrency = (unit: string | null | undefined) => !!unit && /^[A-Z]{3}$/.test(unit);

/** One side of a change row as {value, unit} text ("$38,380" has no unit). Null when not a number. */
export function sideText(side: ChangesIndexSide | null | undefined, unit: string | null): { value: string; unit: string | null } | null {
  if (!side || typeof side.value !== "number") return null;
  const u = side.unit ?? unit;
  if (isCurrency(u)) {
    const m = money(side.value, u);
    return m ? { value: m, unit: null } : null;
  }
  const v = numText(side.value);
  return v ? { value: v, unit: u } : null;
}

// ------------------------------------------------------------------ what changed

/** Version names that are descriptions, not proper names ("Second generation", "Facelift", "Rear-drive update"). */
const GENERIC = /^(first|second|third|fourth|fifth|sixth|seventh|original|new|mid-cycle|\d)|\b(generation|facelift|facelifted|refresh|refreshed|update|updated)\b/i;

/**
 * The car + version as a headline subject. A proper version name follows the model directly
 * ("Tesla Model Y Juniper"); a descriptive one goes after a comma, lower-cased
 * ("Chevrolet Bolt, second generation", "BMW i7, facelift (G70 LCI)"). A version name that
 * already contains the model name replaces it ("MINI Cooper E / SE (J01)", not "MINI Cooper Cooper E…").
 */
export function versionSubject(
  displayName: string | null | undefined,
  versionName: string | null | undefined,
  makeName?: string | null,
  modelName?: string | null
): string {
  const car = (displayName ?? "").trim();
  const v = (versionName ?? "").trim();
  if (!v) return car;
  if (!car) return v;
  const model = (modelName ?? "").trim();
  const make = (makeName ?? "").trim();
  if (model && make && v.toLowerCase().includes(model.toLowerCase())) {
    return v.toLowerCase().startsWith(make.toLowerCase()) ? v : `${make} ${v}`;
  }
  if (model && make && v.toLowerCase().split(/\s+/)[0] === model.toLowerCase().split(/\s+/)[0]) {
    return v.toLowerCase().startsWith(make.toLowerCase()) ? v : `${make} ${v}`;
  }
  if (GENERIC.test(v)) {
    const lowered = /^[A-Z][a-z]/.test(v) ? v.charAt(0).toLowerCase() + v.slice(1) : v;
    return `${car}, ${lowered}`;
  }
  return `${car} ${v}`;
}

/** A short headline phrase for one comparable change, or null (unchanged, unknown key, no delta). */
export function changePhrase(row: ChangesIndexRow): string | null {
  const d = row.delta;
  if (d === null || d === undefined || d === 0 || !Number.isFinite(d)) return null;
  if (row.status !== "increased" && row.status !== "decreased") return null;
  const up = d > 0;
  const unit = row.unit ?? row.newer?.unit ?? row.older?.unit ?? "";
  const amount = isCurrency(unit) ? money(d, unit) : `${numText(Math.abs(d))} ${unit}`.trim();
  if (!amount) return null;
  switch (row.key) {
    case "longest_range":
      return `${amount} ${up ? "more" : "less"} range`;
    case "most_power":
      return `${amount} ${up ? "more" : "less"} power`;
    case "quickest_0_60":
      return `${amount} ${up ? "slower" : "quicker"} to 60 mph`;
    case "quickest_0_100":
      return `${amount} ${up ? "slower" : "quicker"} to 100 km/h`;
    case "fastest_dc":
      return `${amount} ${up ? "higher" : "lower"} charging peak`;
    case "largest_battery":
      return `${amount} ${up ? "bigger" : "smaller"} battery`;
    case "top_speed":
      return `${amount} ${up ? "higher" : "lower"} top speed`;
    case "entry_price":
      return `${amount} ${up ? "higher" : "lower"} entry price`;
    default:
      return null;
  }
}

/** "a", "a and b", "a, b and c". */
export function listJoin(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The car + its newer version, for headlines and links. */
export const changesSubject = (item: ChangesIndexItem) =>
  versionSubject(item.display_name ?? item.model?.name, item.newer?.name, item.make?.name, item.model?.name);

/** Lead headline: "Tesla Model Y Juniper: 180 hp more power, 0.2 s quicker to 60 mph and 18 mi more range". */
export function changesHeadline(item: ChangesIndexItem, maxPhrases = 3): string {
  const subject = changesSubject(item);
  const rows = item.top_rows ?? [];
  // one acceleration phrase is enough (0–60 mph wins over 0–100 km/h)
  const has060 = rows.some((r) => r.key === "quickest_0_60" && changePhrase(r));
  const phrases = rows
    .filter((r) => !(has060 && r.key === "quickest_0_100"))
    .map(changePhrase)
    .filter((p): p is string => !!p)
    .slice(0, maxPhrases);
  return phrases.length ? `${subject}: ${listJoin(phrases)}` : `${subject}: what changed`;
}

/** The deck: the API summary without the "Largest changes" sentence (the delta box shows those). */
export function changesDeck(item: ChangesIndexItem): string | null {
  const parts = (item.summary ?? []).filter((s) => !/^Largest changes? on file/i.test(s));
  return parts.length ? parts.join(" ") : null;
}

/** "What changed · Refresh · US figures". */
export function changesKicker(item: ChangesIndexItem): string {
  const rel = item.relation === "refresh" ? "Refresh" : item.relation === "new_generation" ? "New generation" : null;
  return ["What changed", rel, item.market ? `${item.market} figures` : null].filter(Boolean).join(" · ");
}

/** Rows for the delta box: numeric rows only (both sides numbers or one side for "unchanged"). */
export function deltaRows(item: ChangesIndexItem, max = 3) {
  return (item.top_rows ?? [])
    .map((r) => ({ row: r, older: sideText(r.older, r.unit), newer: sideText(r.newer, r.unit) }))
    .filter((x) => x.newer && x.older)
    .slice(0, max);
}

// ------------------------------------------------------------------- price watch

export function cutAmount(it: PriceChangeItem): string | null {
  return money(it.change?.amount, it.currency);
}

export function cutPercent(it: PriceChangeItem): string | null {
  const p = it.change?.percent;
  if (p === null || p === undefined) return null;
  return `${p < 0 ? "−" : "+"}${numText(Math.abs(p), 1)}%`;
}

/** "Lexus RZ 300e FWD: $55,150 → $43,975". */
export function priceHeadline(it: PriceChangeItem): string {
  const before = money(it.older?.price, it.currency);
  const after = money(it.newer?.price, it.currency);
  const name = it.label ?? it.model?.display_name ?? it.model?.name ?? "";
  return before && after ? `${name}: ${before} → ${after}` : name;
}

/** "$11,175 lower (20.3%) from the 2024 to the 2025 model year, US MSRP including destination. This trim is no longer sold." */
export function priceDeck(it: PriceChangeItem, more: number): string {
  const amount = cutAmount(it);
  const pct = it.change?.percent;
  const years =
    it.older?.model_year && it.newer?.model_year ? `from the ${it.older.model_year} to the ${it.newer.model_year} model year` : null;
  const first = [amount ? `${amount} ${(it.change?.amount ?? 0) < 0 ? "lower" : "higher"}${pct !== null && pct !== undefined ? ` (${numText(Math.abs(pct), 1)}%)` : ""}` : null, years]
    .filter(Boolean)
    .join(" ");
  const parts = [first ? `${first.charAt(0).toUpperCase()}${first.slice(1)}${it.basis_text ? `, ${it.basis_text}` : ""}.` : null];
  if (it.still_sold === false) parts.push("This trim is no longer sold.");
  if (more > 0) parts.push(`${more} more ${more === 1 ? "cut" : "cuts"} on file, ranked below.`);
  return parts.filter(Boolean).join(" ");
}

/** "2024 → 2025". */
export function yearSpan(it: PriceChangeItem): string | null {
  if (!it.older?.model_year || !it.newer?.model_year) return null;
  return `${it.older.model_year} → ${it.newer.model_year}`;
}

// ------------------------------------------------------------ brands that went under

/** Makes whose brand is defunct, newest status date first. */
export function defunctMakes(makes: CatalogMakeSummary[] | null | undefined): CatalogMakeSummary[] {
  return (makes ?? [])
    .filter((m) => m.brand_status === "defunct")
    .sort((a, b) => (b.status_date ?? "").localeCompare(a.status_date ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));
}

/** "folded" or "folded or been absorbed" when any of them was acquired. */
export function foldedVerb(gone: CatalogMakeSummary[]): string {
  return gone.some((m) => m.status === "acquired") ? "folded or been absorbed" : "folded";
}

/** "17 EV makers on file have folded or been absorbed". */
export function goneCountLine(gone: CatalogMakeSummary[]): string {
  const n = gone.length;
  return `${n} EV ${n === 1 ? "maker" : "makers"} on file ${n === 1 ? "has" : "have"} ${foldedVerb(gone)}`;
}

/** "Brands that went under, from Think to Afeela" (oldest to newest on file). */
export function goneHeadline(gone: CatalogMakeSummary[]): string {
  const dated = gone.filter((m) => m.status_date);
  if (dated.length < 2) return "Brands that went under";
  const newest = dated[0].name;
  const oldest = dated[dated.length - 1].name;
  return `Brands that went under, from ${oldest} to ${newest}`;
}

/** "17 EV makers on file have folded or been absorbed. The latest: Afeela, on 25 March 2026." */
export function goneDeck(gone: CatalogMakeSummary[]): string {
  const latest = gone.find((m) => m.status_date);
  const when = latest ? datePhrase(latest.status_date) : null;
  return `${goneCountLine(gone)}.${latest && when ? ` The latest: ${latest.name}, ${when}.` : ""}`;
}

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "01", "02" … */
export const secNo = (i: number) => String(i + 1).padStart(2, "0");
