// Pure helpers for the Showroom view: which car is featured, the body-style tabs, the
// search match and the brand counts. Type-only imports, so node can strip-type this file.
import type { CatalogImageData, CatalogModelCard } from "../../../types/catalog";

const PRESS_JPG = /^\/pub_assets\/car_images\/catalog\/.+\.jpe?g$/i;
const isPress = (image: CatalogImageData | null | undefined) => !!image?.url && PRESS_JPG.test(image.url);

/**
 * The featured car: the first model (in the order given, i.e. popularity) with a press JPG,
 * a price and a range. `models` must already be US on-sale, non-commercial.
 */
export function pickFeatured(models: CatalogModelCard[]): CatalogModelCard | null {
  return models.find((m) => isPress(m.image) && !!m.from_price?.value && !!m.max_range?.value) ?? null;
}

export interface BodyTab {
  value: string;
  count: number;
}

/** Body styles with at least `min` models, most models first (ties by name), at most `max` of them. */
export function bodyTabs(models: CatalogModelCard[], min = 3, max = 5): BodyTab[] {
  const counts = new Map<string, number>();
  for (const m of models) if (m.body_style) counts.set(m.body_style, (counts.get(m.body_style) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([value, count]) => ({ value, count }));
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Every word of the query appears in the make name, model name, aliases or slugs. */
export function matchesQuery(m: CatalogModelCard, query: string): boolean {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = norm([m.make?.name, m.make?.slug, m.name, m.slug, ...(m.aliases ?? [])].filter(Boolean).join(" "));
  const squashed = hay.replace(/ /g, "");
  // "ioniq5" finds "Ioniq 5", "model y" finds "Model Y"
  return words.every((w) => hay.includes(w) || squashed.includes(w));
}

export interface BrandCount {
  slug: string;
  name: string;
  path: string;
  count: number;
}

/** Models per make, most first (ties by name), at most `max`. */
export function brandCounts(models: CatalogModelCard[], max = 12): BrandCount[] {
  const byMake = new Map<string, BrandCount>();
  for (const m of models) {
    if (!m.make?.slug) continue;
    const b = byMake.get(m.make.slug) ?? { slug: m.make.slug, name: m.make.name ?? m.make.slug, path: m.make.path, count: 0 };
    b.count += 1;
    byMake.set(m.make.slug, b);
  }
  return [...byMake.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, max);
}

/** "SUV" → "SUVs", "Sedan" → "Sedans". */
export const plural = (label: string) => (/s$/i.test(label) ? label : `${label}s`);
