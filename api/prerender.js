/**
 * Prerenderer for content routes (/, the catalog pages under /make, the
 * "what changed" pages /make/:make/:model/changes/:older-vs-:newer, /cars,
 * compare and best-of pages, and the legacy /model_detail, /manufacturer URLs).
 *
 * Serves the SPA's index.html with per-page <head> meta (title, description,
 * canonical, OG/Twitter, JSON-LD) and a semantic HTML content block inside
 * #root. Everyone — bots and humans — gets the same HTML (no UA sniffing, no
 * cloaking); React replaces the #root block when the bundle loads.
 *
 * The prose sections, FAQ and internal-link block go in a sibling
 * <div id="seo-content"> *outside* #root, so they survive hydration and stay
 * visible to readers — structured data must describe content people can see.
 *
 * Fails open: any error returns the untouched SPA shell.
 */

import {
  siteJsonLd,
  breadcrumbJsonLd,
  linksBlock,
  homeSections,
  compareIntro,
  bestIntro,
  makeIntro,
  num,
  safeUrl,
  officialLinkHtml,
  usCreditHtml,
  LINKS_STYLE,
} from "./_seo.js";

// EV_API_BASE (server-side env, optional) lets a preview or a local test point
// the prerenderer at another backend; production uses the live API.
const API_BASE = (process.env.EV_API_BASE || "https://ev-backend-three.vercel.app").replace(/\/$/, "");
const CANONICAL_HOST = "https://www.evlineup.org";
const SITE_NAME = "EV Lineup";

// Per-lambda-instance cache of the SPA shell. Only a shell that belongs to THIS
// deployment is kept for the life of the instance (see getTemplate).
let templateCache = null;
let unverifiedShell = null; // { html, at }: a shell we could not tie to a build, kept briefly

async function fetchWithTimeout(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

// The SPA shell is built as app.html (renamed from index.html) so the
// filesystem never wins over the "/" rewrite to this function.
// The Host header a function sees can be the deployment's own *.vercel.app
// address, which sits behind Vercel's login wall and answers 200 with a login
// page. So: try the public host the visitor used first, accept a response only
// if it really is our shell, and fall back to the canonical domain.
const SHELL_MARK = '<div id="root"></div>';

// The production domains plus this deployment's own URLs, which Vercel sets.
const OWN_HOSTS = new Set(
  [
    "www.evlineup.org",
    "evlineup.org",
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter(Boolean)
    .map((x) => String(x).toLowerCase())
);

function isOwnHost(host) {
  return Boolean(host) && OWN_HOSTS.has(String(host).toLowerCase());
}

// Every build stamps its shell with <meta name="evl-build" content="<commit>">
// (vite.config.ts). A function instance can start while the public domain still
// points at the previous deployment; the shell it would fetch then names script
// files that stop existing a moment later, and caching it broke every prerendered
// page until the instance was recycled. So a shell is only trusted, and only
// cached for the life of the instance, when its build id is this deployment's.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA || "";
const IS_PRODUCTION = process.env.VERCEL_ENV === "production";
const UNVERIFIED_TTL_MS = 60 * 1000;

function shellBuildId(html) {
  const m = /<meta name="evl-build" content="([^"]*)"/.exec(html);
  return m ? m[1] : "";
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The SPA shell and whether it belongs to this deployment:
 *   "own"        its build id is ours; cached for the life of the instance
 *   "unverified" no build id to compare (local runs, or the id is not exposed); cached for a minute
 *   "other"      a different deployment's shell; never cached, and the page built on it
 *                must not be cached either (the handler sends no-store)
 */
async function getTemplate(req) {
  if (templateCache) return { html: templateCache, shell: "own" };
  if (unverifiedShell && Date.now() - unverifiedShell.at < UNVERIFIED_TTL_MS) {
    return { html: unverifiedShell.html, shell: "unverified" };
  }
  const h = (req && req.headers) || {};
  const fwd = String(h["x-forwarded-host"] || "").split(",")[0].trim();
  // Only fetch the shell from hosts we own: request headers are client input, and
  // the fetched shell can be cached for the life of the lambda instance.
  const hosts = [...new Set([fwd, h.host, "www.evlineup.org"].filter(isOwnHost))];
  // In production, a shell from another deployment means the domain has not switched
  // to this deployment yet: wait a moment and look again, up to three times.
  const attempts = IS_PRODUCTION && BUILD_ID ? 3 : 1;
  let other = null;
  let otherHasId = false;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await sleep(800);
    for (const host of hosts) {
      try {
        const res = await fetchWithTimeout(`https://${host}/app.html`);
        if (!res.ok) continue;
        const text = await res.text();
        if (!text.includes(SHELL_MARK)) continue;
        if (!BUILD_ID) {
          unverifiedShell = { html: text, at: Date.now() };
          return { html: text, shell: "unverified" };
        }
        const id = shellBuildId(text);
        if (id === BUILD_ID) {
          templateCache = text;
          return { html: text, shell: "own" };
        }
        other = text;
        otherHasId = Boolean(id);
      } catch (e) {
        // try the next host
      }
    }
    // Only a shell stamped by a different build is worth waiting out; one with no
    // stamp at all will not change by waiting.
    if (!other || !otherHasId) break;
  }
  if (other) return { html: other, shell: "other" };
  throw new Error("template fetch failed");
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Commons originals are large and rate-limited when hotlinked; use a standard-width thumbnail.
function commonsThumb(url, width) {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/i.exec(url || "");
  if (!m || !/\.(jpe?g|png|webp|gif)$/i.test(m[3])) return null;
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/${width}px-${m[3]}`;
}

/**
 * JSON-LD <script> tag. `<`, `>` and `&` are written as \u escapes so a
 * database value containing "</script>" can't break out of the block —
 * JSON.stringify alone does not escape them.
 */
function jsonLdScript(obj) {
  const json = JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return `<script type="application/ld+json">${json}</script>`;
}

const FALLBACK_IMAGE = `${CANONICAL_HOST}/pub_assets/hero-ev.png`;

// Absolute image URL: Commons originals → 1280px thumbnail, remote URLs as-is,
// site paths (/pub_assets/...: legacy photos, press photos stored on the site,
// logos) → https://www.evlineup.org/...
function absImage(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return FALLBACK_IMAGE;
  const thumb = commonsThumb(raw, 1280);
  if (thumb) return thumb;
  if (/^https?:\/\//i.test(raw)) return safeUrl(raw) || FALLBACK_IMAGE;
  if (/^[\w.+-]+:/.test(raw)) return FALLBACK_IMAGE; // javascript:, data:, ...
  return `${CANONICAL_HOST}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

// A make logo as a page's og:image fallback. Social cards do not render SVG,
// so an SVG logo falls back to the site image.
function logoOgImage(url) {
  return url && !/\.svg(?:[?#].*)?$/i.test(url) ? url : null;
}

function metaBlock({ title, description, canonical, image, ogType, jsonLd }) {
  const t = esc(title);
  const d = esc(description);
  const img = esc(image);
  const url = esc(canonical);
  const jsonLdTags = [...siteJsonLd(), ...(jsonLd || [])]
    .map(jsonLdScript)
    .join("\n    ");
  return `<title>${t}</title>
    <meta name="description" content="${d}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:type" content="${ogType || "website"}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:image" content="${img}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${img}" />
    ${jsonLdTags}`;
}

const CONTENT_STYLE = `<style>
.prerender{max-width:880px;margin:0 auto;padding:24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1a202c}
.prerender h1{font-size:1.8rem;margin:0 0 4px}
.prerender .sub{color:#4a5568;margin:0 0 16px}
.prerender img.hero{max-width:100%;border-radius:12px}
.prerender table{border-collapse:collapse;width:100%;margin:16px 0}
.prerender th,.prerender td{text-align:left;padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:.95rem}
.prerender a{color:#16a34a}
.prerender .crumbs{font-size:.85rem;margin-bottom:12px}
.prerender p{margin:10px 0}
</style>${LINKS_STYLE}`;

function specRow(label, value, unit = "") {
  if (value === null || value === undefined || value === "" || value === 0)
    return "";
  return `<tr><th>${esc(label)}</th><td>${esc(value)}${unit}</td></tr>`;
}

function fmtPrice(p) {
  const v = num(p);
  return v ? `$${v.toLocaleString("en-US")}` : null;
}

// ---------- page builders ----------

async function buildModelPage(slug) {
  const res = await fetchWithTimeout(
    `${API_BASE}/cars/model-details/${encodeURIComponent(slug)}`
  );
  if (!res.ok) return null;
  const data = await res.json();
  const rep = data.representative_model;
  if (!rep) return null;
  const make = data.make_details || {};
  const subs = data.submodels || [];

  const name = `${rep.make_name} ${rep.model}`;
  const canonical = `${CANONICAL_HOST}/model_detail/${slug}`;
  const price = fmtPrice(rep.current_price);
  const bits = [];
  if (rep.epa_range) bits.push(`${rep.epa_range} mi range`);
  if (price) bits.push(`from ${price}`);
  if (rep.acceleration_0_60) bits.push(`0-60 in ${rep.acceleration_0_60}s`);
  const description = `${name} electric ${(rep.vehicle_class || "vehicle").toLowerCase()}: ${bits.join(", ")}. Full specs, variants, and comparisons on ${SITE_NAME}.`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Car",
      name,
      brand: { "@type": "Brand", name: rep.make_name },
      model: rep.model,
      image: absImage(rep.image_url),
      description: rep.model_description || rep.car_description || description,
      url: canonical,
      vehicleConfiguration: rep.submodel || undefined,
      fuelType: "Electric",
      ...(rep.current_price
        ? {
            offers: {
              "@type": "Offer",
              price: rep.current_price,
              priceCurrency: "USD",
              availability:
                rep.availability_desc === "available"
                  ? "https://schema.org/InStock"
                  : "https://schema.org/PreOrder",
            },
          }
        : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "EVs", item: `${CANONICAL_HOST}/` },
        {
          "@type": "ListItem",
          position: 2,
          name: rep.make_name,
          item: `${CANONICAL_HOST}/manufacturer/${slugify(rep.make_name)}`,
        },
        { "@type": "ListItem", position: 3, name: rep.model, item: canonical },
      ],
    },
  ];

  const faq = [];
  if (rep.epa_range)
    faq.push({
      "@type": "Question",
      name: `What is the range of the ${name}?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: `The ${name} (${rep.submodel || "base"}) has an EPA range of ${rep.epa_range} miles.`,
      },
    });
  if (price)
    faq.push({
      "@type": "Question",
      name: `How much does the ${name} cost?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: `The ${name} starts at ${price} MSRP (before taxes, fees, and incentives).`,
      },
    });
  if (rep.acceleration_0_60)
    faq.push({
      "@type": "Question",
      name: `How fast is the ${name}?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: `The ${name} accelerates 0-60 mph in ${rep.acceleration_0_60} seconds${rep.top_speed ? ` with a top speed of ${rep.top_speed} mph` : ""}.`,
      },
    });
  if (faq.length)
    jsonLd.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq });

  const variantRows = subs
    .map(
      (s) =>
        `<tr><td>${esc(s.submodel || "—")}</td><td>${esc(fmtPrice(s.current_price) || "—")}</td><td>${s.epa_range ? esc(s.epa_range) + " mi" : "—"}</td><td>${s.acceleration_0_60 ? esc(s.acceleration_0_60) + "s" : "—"}</td></tr>`
    )
    .join("");

  const content = `<div class="prerender">
  <p class="crumbs"><a href="/">All EVs</a> › <a href="/manufacturer/${slugify(rep.make_name)}">${esc(rep.make_name)}</a> › ${esc(rep.model)}</p>
  <h1>${esc(name)}</h1>
  <p class="sub">${esc(rep.vehicle_class || "Electric vehicle")}${rep.generation ? ` · ${esc(rep.generation)}` : ""}${price ? ` · from ${esc(price)}` : ""}</p>
  <img class="hero" src="${esc(absImage(rep.image_url))}" alt="${esc(name)}" />
  <p>${esc(rep.model_description || rep.car_description || "")}</p>
  <h2>Key specs</h2>
  <table>
    ${specRow("MSRP", price)}
    ${specRow("EPA range", rep.epa_range, " mi")}
    ${specRow("0–60 mph", rep.acceleration_0_60, " s")}
    ${specRow("Top speed", rep.top_speed, " mph")}
    ${specRow("Power", rep.power, " hp")}
    ${specRow("Battery", rep.battery_capacity, " kWh")}
    ${specRow("Max DC charging", rep.battery_max_charging_speed, " kW")}
    ${specRow("Drive", rep.drive_type)}
    ${specRow("Seats", rep.number_of_full_adult_seats)}
  </table>
  ${subs.length ? `<h2>Variants</h2><table><tr><th>Trim</th><th>Price</th><th>Range</th><th>0–60</th></tr>${variantRows}</table>` : ""}
  <p><a href="/">Browse all electric vehicles →</a></p>
</div>`;

  return {
    meta: metaBlock({
      title: `${name} — Specs, Range & Price | ${SITE_NAME}`,
      description,
      canonical,
      image: absImage(rep.image_url),
      ogType: "product",
      jsonLd,
    }),
    content,
    tail: linksBlock(),
  };
}

function slugify(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

async function buildMakePage(slug) {
  const res = await fetchWithTimeout(`${API_BASE}/makes`);
  if (!res.ok) return null;
  const makes = await res.json();
  const make = makes.find((m) => slugify(m.name) === slug);
  if (!make) return null;

  // Model reps for this make
  const carsRes = await fetchWithTimeout(`${API_BASE}/cars/model-reps`);
  const cars = carsRes.ok ? await carsRes.json() : [];
  const models = cars.filter((c) => c.make_id === make.id);

  const canonical = `${CANONICAL_HOST}/manufacturer/${slug}`;
  const title = `${make.name} Electric Vehicles — All ${make.name} EV Models | ${SITE_NAME}`;
  const ranges = models.map((m) => m.epa_range).filter(Boolean);
  const description = models.length
    ? `${models.length === 1 ? "The" : `All ${models.length}`} ${make.name} electric ${
        models.length === 1 ? "vehicle" : "vehicles"
      } in the ${SITE_NAME} database: ${models
        .slice(0, 4)
        .map((m) => m.model)
        .join(", ")}${models.length > 4 ? " and more" : ""}. Compare starting price, EPA range${
        ranges.length > 1 ? ` (${Math.min(...ranges)}–${Math.max(...ranges)} mi)` : ""
      }, 0-60 mph, battery size and charging speed.`
    : `${make.name} on ${SITE_NAME}: company profile and electric vehicle status, plus every other EV brand's lineup with prices, EPA range, 0-60 mph, battery size and charging speed.`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Brand",
      name: make.name,
      url: canonical,
      ...(make.lrg_logo_img_url ? { logo: absImage(make.lrg_logo_img_url) } : {}),
      ...(make.description ? { description: make.description } : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: models.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${make.name} ${m.model}`,
        url: `${CANONICAL_HOST}/model_detail/${m.make_model_slug}`,
      })),
    },
  ];

  jsonLd.push(
    breadcrumbJsonLd([
      ["/", "EV Lineup"],
      [`/manufacturer/${slug}`, `${make.name} EVs`],
    ])
  );

  const rows = models
    .map(
      (m) =>
        `<tr><td><a href="/model_detail/${esc(m.make_model_slug)}">${esc(m.model)}</a></td><td>${esc(fmtPrice(m.current_price) || "—")}</td><td>${m.epa_range ? esc(m.epa_range) + " mi" : "—"}</td><td>${esc(m.availability_desc || "")}</td></tr>`
    )
    .join("");

  const content = `<div class="prerender">
  <p class="crumbs"><a href="/">All EVs</a> › ${esc(make.name)}</p>
  <h1>${esc(make.name)} Electric Vehicles</h1>
  <p class="sub">${esc(make.headquarters || "")}${make.founding_date ? ` · founded ${esc(make.founding_date)}` : ""}</p>
  <p>${esc(make.description || "")}</p>
  ${makeIntro(make, models)}
  <h2>${esc(make.name)} EV lineup</h2>
  <table><tr><th>Model</th><th>From</th><th>Range</th><th>Status</th></tr>${rows}</table>
  <p><a href="/">Browse all electric vehicles →</a></p>
</div>`;

  return {
    meta: metaBlock({
      title,
      description,
      canonical,
      image: absImage(models[0]?.image_url || logoOgImage(make.lrg_logo_img_url)),
      jsonLd,
    }),
    content,
    tail: linksBlock(),
  };
}

/** Home rows from the catalog (US, current, consumer models); null when the catalog is not available. */
async function homeRowsFromCatalog() {
  try {
    const [list, meta] = await Promise.all([
      catalogGet("/catalog/models?market=US&status=current&commercial=false&limit=1000"),
      catalogGet("/catalog/meta").catch(() => null),
    ]);
    const rows = list.models.map((m) => ({
      name: displayName(m.make && m.make.name, m.name),
      url: m.path,
      make_name: m.make && m.make.name,
      price: m.from_price && m.from_price.value ? money(m.from_price.value, m.from_price.currency) : null,
      range: m.max_range && m.max_range.value ? rangeText(m.max_range.value, m.max_range.unit, m.max_range.cycle) : null,
      accel: m.quickest_0_60 && m.quickest_0_60.value ? `${m.quickest_0_60.value}s` : null,
    }));
    return {
      rows,
      models: meta && meta.counts ? meta.counts.models : rows.length,
      makes: meta && meta.counts ? meta.counts.makes : null,
      onSale: rows.length,
    };
  } catch (e) {
    return null;
  }
}

async function homeRowsFromLegacy() {
  const res = await fetchWithTimeout(`${API_BASE}/cars/cards`);
  if (!res.ok) return null;
  const cars = await res.json();
  return {
    rows: cars.map((m) => ({
      name: `${m.make_name} ${m.model}`,
      url: `/model_detail/${m.make_model_slug}`,
      price: fmtPrice(m.current_price),
      range: m.epa_range ? `${m.epa_range} mi` : null,
      accel: m.acceleration_0_60 ? `${m.acceleration_0_60}s` : null,
      make_name: m.make_name,
    })),
    models: cars.length,
    makes: new Set(cars.map((c) => c.make_name).filter(Boolean)).size,
    onSale: cars.length,
  };
}

async function buildHomePage() {
  const data = (await homeRowsFromCatalog()) || (await homeRowsFromLegacy());
  if (!data) return null;
  const top = data.rows.slice(0, 30);
  const nModels = data.models;
  const nMakes = data.makes;
  const fromMakes = nMakes ? ` from ${nMakes} manufacturers` : "";
  // Legacy-shaped rows for the shared home prose (brand links, counts).
  const seoCars = data.rows.map((r) => ({ make_name: r.make_name, epa_range: r.range }));

  const canonical = `${CANONICAL_HOST}/`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: top.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: m.name,
        url: `${CANONICAL_HOST}${m.url}`,
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is EV Lineup?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "EV Lineup is a free electric vehicle database and comparison site. Every model has the same spec fields — MSRP, EPA range, 0-60 mph, power, battery capacity, DC charging speed and seats — so any two EVs can be compared line by line. It is free, needs no account, and is independent of every manufacturer."
          }
        },
        {
          "@type": "Question",
          name: "How many electric cars are there?",
          acceptedAnswer: {
            "@type": "Answer",
            text: `The database holds ${nModels} electric vehicle models${fromMakes}, including sedans, SUVs, trucks, vans and sports cars; ${data.onSale} are on sale in the US.`
          }
        },
        {
          "@type": "Question",
          name: "What's the cheapest electric car?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "See the electric cars with the lowest US MSRP at https://www.evlineup.org/best/cheapest-evs",
          },
        },
        {
          "@type": "Question",
          name: "Which EV has the longest range?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "See the electric cars with the longest EPA range at https://www.evlineup.org/best/longest-range-evs",
          },
        },
        {
          "@type": "Question",
          name: "What's the fastest electric car?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "See the fastest electric cars ranked by 0-60 mph time at https://www.evlineup.org/best/fastest-evs",
          },
        },
        {
          "@type": "Question",
          name: "Are there 3-row electric SUVs?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes, several electric SUVs offer 6+ seats with three rows. See them at https://www.evlineup.org/best/3-row-evs",
          },
        },
      ],
    },
  ];

  const rows = top
    .map(
      (m) =>
        `<tr><td><a href="${esc(m.url)}">${esc(m.name)}</a></td><td>${esc(m.price || "—")}</td><td>${esc(m.range || "—")}</td><td>${esc(m.accel || "—")}</td></tr>`
    )
    .join("");

  const content = `<div class="prerender">
  <h1>EV Lineup — Every Electric Vehicle, Compared</h1>
  <p class="sub">Specs, range, price, and charging for ${nModels} EV models${fromMakes} — side by side.</p>
  <p><strong>EV Lineup is a free electric vehicle database and comparison site for anyone shopping for or researching an EV.</strong> Compare specs, range, pricing, charging speed, seats and performance across ${nModels} models${fromMakes}, current and past, and see every earlier version of each model. <a href="/cars">Browse all electric cars</a>, <a href="/make">every maker</a>, a <a href="/best/longest-range-evs">ranked list</a>, a <a href="/compare/bmw-i4-vs-tesla-model-3">side-by-side comparison</a> or the <a href="/faq">FAQ</a>.</p>
  <h2>Electric vehicles on sale in the US</h2>
  <table><tr><th>Model</th><th>From</th><th>Range</th><th>0–60</th></tr>${rows}</table>
</div>`;

  // Lives outside #root, so it is still on the page after React mounts —
  // the FAQPage JSON-LD above describes these visible answers.
  const tail = `${homeSections(seoCars, { models: nModels, makes: nMakes })}
  <h2>Frequently Asked Questions</h2>
  <details><summary><strong>What is EV Lineup?</strong></summary><p>EV Lineup is a free electric vehicle database and comparison site. Every model has the same spec fields — MSRP, EPA range, 0–60 mph, power, battery capacity, DC charging speed and seats — so any two EVs can be compared line by line. It is free, needs no account, and is independent of every manufacturer.</p></details>
  <details><summary><strong>How many electric cars are there?</strong></summary><p>The database holds ${nModels} electric vehicle models${fromMakes}, including sedans, SUVs, trucks, vans and sports cars; ${data.onSale} are on sale in the US.</p></details>
  <details><summary><strong>What's the cheapest electric car?</strong></summary><p>The most affordable EVs start under $30,000 MSRP before incentives. <a href="/best/cheapest-evs">See the full list of cheapest electric cars</a>.</p></details>
  <details><summary><strong>Which EV has the longest range?</strong></summary><p>Several EVs exceed 300 miles EPA range, with the longest reaching 400+ miles on a charge. <a href="/best/longest-range-evs">See all long-range electric vehicles</a>.</p></details>
  <details><summary><strong>What's the fastest electric car?</strong></summary><p>The fastest EVs accelerate 0-60 mph in under 2 seconds. <a href="/best/fastest-evs">See the fastest electric cars ranked</a>.</p></details>
  <details><summary><strong>Are there 3-row electric SUVs?</strong></summary><p>Yes, several electric SUVs offer 6+ seats with three rows for families. <a href="/best/3-row-evs">See all 3-row electric SUVs</a>.</p></details>
  <p><a href="/faq">All frequently asked questions about EV Lineup →</a></p>`;

  return {
    meta: metaBlock({
      title: `${SITE_NAME} — Every Electric Vehicle, Compared`,
      description: `Free EV database: specs, range, price and charging speed for ${nModels} electric models${fromMakes}, current and past. Compare any two EVs side by side and see ranked best-of lists.`,
      canonical,
      image: `${CANONICAL_HOST}/pub_assets/hero-ev.png`,
      jsonLd,
    }),
    content,
    tail: `${tail}\n${linksBlock()}`,
  };
}

async function fetchRep(slug) {
  const res = await fetchWithTimeout(
    `${API_BASE}/cars/model-details/${encodeURIComponent(slug)}`
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data.representative_model || null;
}

const COMPARE_ROWS = [
  ["Starting price", (m) => fmtPrice(m.current_price), "current_price", "low"],
  ["EPA range", (m) => (m.epa_range ? `${m.epa_range} mi` : null), "epa_range", "high"],
  ["0–60 mph", (m) => (m.acceleration_0_60 ? `${m.acceleration_0_60} s` : null), "acceleration_0_60", "low"],
  ["Top speed", (m) => (m.top_speed ? `${m.top_speed} mph` : null), "top_speed", "high"],
  ["Power", (m) => (m.power ? `${m.power} hp` : null), "power", "high"],
  ["Battery", (m) => (m.battery_capacity ? `${m.battery_capacity} kWh` : null), "battery_capacity", "high"],
  ["Max DC charging", (m) => (m.battery_max_charging_speed ? `${m.battery_max_charging_speed} kW` : null), "battery_max_charging_speed", "high"],
  ["Seats", (m) => m.number_of_full_adult_seats || null, "number_of_full_adult_seats", "high"],
];

// Legacy compare page (/cars/model-details): used only while the catalog is not migrated.
async function buildLegacyComparePage(pair) {
  const [slugA, slugB] = String(pair).split("-vs-");
  if (!slugA || !slugB) return null;
  const [A, B] = await Promise.all([fetchRep(slugA), fetchRep(slugB)]);
  if (!A || !B) return null;

  const nameA = `${A.make_name} ${A.model}`;
  const nameB = `${B.make_name} ${B.model}`;
  const canonical = `${CANONICAL_HOST}/compare/${pair}`;
  const title = `${nameA} vs ${nameB}: Price, Range & 0-60 Compared | ${SITE_NAME}`;
  const description = `${nameA} vs ${nameB} side by side: ${
    A.epa_range && B.epa_range ? `${A.epa_range} vs ${B.epa_range} mi range, ` : ""
  }${
    A.current_price && B.current_price
      ? `from ${fmtPrice(A.current_price)} vs ${fmtPrice(B.current_price)}. `
      : ""
  }Full spec comparison on ${SITE_NAME}.`;

  const faq = [];
  if (A.epa_range && B.epa_range && A.epa_range !== B.epa_range) {
    const [w, l] = A.epa_range > B.epa_range ? [A, B] : [B, A];
    faq.push({
      "@type": "Question",
      name: `Which has more range, the ${nameA} or the ${nameB}?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: `The ${w.make_name} ${w.model} has more EPA range: ${w.epa_range} miles vs ${l.epa_range} miles.`,
      },
    });
  }
  if (A.current_price && B.current_price && A.current_price !== B.current_price) {
    const [w, l] = A.current_price < B.current_price ? [A, B] : [B, A];
    faq.push({
      "@type": "Question",
      name: `Which is cheaper, the ${nameA} or the ${nameB}?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: `The ${w.make_name} ${w.model} starts lower at ${fmtPrice(w.current_price)} vs ${fmtPrice(l.current_price)} MSRP.`,
      },
    });
  }

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `${nameA} vs ${nameB}`,
      itemListElement: [A, B].map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Car",
          name: `${m.make_name} ${m.model}`,
          brand: { "@type": "Brand", name: m.make_name },
          image: absImage(m.image_url),
          url: `${CANONICAL_HOST}/model_detail/${m.make_model_slug}`,
          fuelType: "Electric",
        },
      })),
    },
  ];
  jsonLd.push(
    breadcrumbJsonLd([
      ["/", "EV Lineup"],
      [`/compare/${pair}`, `${nameA} vs ${nameB}`],
    ])
  );
  if (faq.length)
    jsonLd.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq });

  const rows = COMPARE_ROWS.map(([label, get, key, better]) => {
    const va = get(A) ?? "—";
    const vb = get(B) ?? "—";
    let wa = "", wb = "";
    if (A[key] && B[key] && A[key] !== B[key]) {
      const aWins = better === "high" ? A[key] > B[key] : A[key] < B[key];
      if (aWins) wa = " ✓"; else wb = " ✓";
    }
    return `<tr><th>${esc(label)}</th><td>${esc(va)}${wa}</td><td>${esc(vb)}${wb}</td></tr>`;
  }).join("");

  const content = `<div class="prerender">
  <p class="crumbs"><a href="/">All EVs</a> › Compare</p>
  <h1>${esc(nameA)} vs ${esc(nameB)}</h1>
  <p class="sub">Side-by-side specs from the ${SITE_NAME} database.</p>
  ${compareIntro(A, B)}
  <table>
    <tr><th></th><th><a href="/model_detail/${esc(A.make_model_slug)}">${esc(nameA)}</a></th><th><a href="/model_detail/${esc(B.make_model_slug)}">${esc(nameB)}</a></th></tr>
    ${rows}
  </table>
  <p><a href="/">Browse all electric vehicles →</a></p>
</div>`;

  return {
    meta: metaBlock({
      title,
      description,
      canonical,
      image: absImage(A.image_url),
      jsonLd,
    }),
    content,
    tail: linksBlock(),
  };
}

// The 7 original lists for the legacy fallback ONLY (catalog answers 503); the catalog
// registry (/catalog/best/{key}, /catalog/lists) is the source of truth for every list.
// Mirror of BEST_PAGES in src/data/seoPages.ts.
const BEST_CONFIGS = {
  "evs-under-40k": {
    title: "Best EVs Under $40,000",
    blurb: "Every electric vehicle you can buy in the US for under $40k MSRP, cheapest first.",
    legacyBlurb: "Every electric vehicle under $40k MSRP, ranked by review score.",
    filter: (c) => c.availability_desc === "available" && c.current_price && c.current_price < 40000,
    sort: (a, b) => (b.average_rating ?? 0) - (a.average_rating ?? 0) || (a.current_price ?? 0) - (b.current_price ?? 0),
  },
  "longest-range-evs": {
    title: "Longest Range Electric Cars",
    blurb: "The EVs that go furthest on a charge, ranked by EPA range.",
    filter: (c) => c.availability_desc === "available" && c.epa_range,
    sort: (a, b) => (b.epa_range ?? 0) - (a.epa_range ?? 0),
  },
  "fastest-evs": {
    title: "Fastest Electric Cars (0–60 mph)",
    blurb: "The quickest EVs on sale, ranked by 0–60 acceleration.",
    filter: (c) => c.availability_desc === "available" && c.acceleration_0_60,
    sort: (a, b) => (a.acceleration_0_60 ?? 99) - (b.acceleration_0_60 ?? 99),
  },
  "cheapest-evs": {
    title: "Cheapest Electric Cars",
    blurb: "The most affordable EVs on the market, ranked by MSRP.",
    filter: (c) => c.availability_desc === "available" && c.current_price,
    sort: (a, b) => (a.current_price ?? 0) - (b.current_price ?? 0),
  },
  "3-row-evs": {
    title: "Best 3-Row Electric SUVs (6+ Seats)",
    blurb: "Every EV on sale in the US with six or more seats, ranked by EPA range.",
    legacyBlurb: "Every EV with six or more seats, ranked by review score.",
    filter: (c) => c.availability_desc === "available" && (c.number_of_full_adult_seats ?? 0) >= 6,
    sort: (a, b) => (b.average_rating ?? 0) - (a.average_rating ?? 0),
  },
  "electric-trucks": {
    title: "Electric Pickup Trucks",
    blurb: "Every electric pickup truck on sale in the US, then the ones coming soon — ranked by EPA range.",
    legacyBlurb: "Every electric pickup truck on the market and coming soon — from work trucks to luxury pickups.",
    filter: (c) => c.vehicle_class?.toLowerCase().includes("pickup") && c.availability_desc !== "discontinued",
    sort: (a, b) => {
      const availOrder = {available: 0, coming_soon: 1, null: 2};
      const aOrder = availOrder[a.availability_desc] ?? 2;
      const bOrder = availOrder[b.availability_desc] ?? 2;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return (b.average_rating ?? 0) - (a.average_rating ?? 0);
    },
  },
  "300-mile-range-evs": {
    title: "EVs with 300+ Miles of Range",
    blurb: "Every electric vehicle that goes 300 miles or more on a charge, ranked by EPA range.",
    filter: (c) => c.availability_desc === "available" && (c.epa_range ?? 0) >= 300,
    sort: (a, b) => (b.epa_range ?? 0) - (a.epa_range ?? 0),
    limit: 15,
  },
};

// Legacy best list (/cars/cards): used only while the catalog is not migrated.
async function buildLegacyBestPage(criteria) {
  const cfg = BEST_CONFIGS[criteria];
  if (!cfg) return null;
  const res = await fetchWithTimeout(`${API_BASE}/cars/cards`);
  if (!res.ok) return null;
  const cars = await res.json();
  const ranked = cars.filter(cfg.filter).sort(cfg.sort).slice(0, 12);

  const canonical = `${CANONICAL_HOST}/best/${criteria}`;
  const title = `${cfg.title} (${new Date().getFullYear()}) | ${SITE_NAME}`;
  const blurb = cfg.legacyBlurb || cfg.blurb;
  const description = `${blurb} Ranked from the ${SITE_NAME} database of every EV on the market and refreshed periodically.`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: cfg.title,
      itemListElement: ranked.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${m.make_name} ${m.model}`,
        url: `${CANONICAL_HOST}/model_detail/${m.make_model_slug}`,
      })),
    },
  ];

  jsonLd.push(
    breadcrumbJsonLd([
      ["/", "EV Lineup"],
      [`/best/${criteria}`, cfg.title],
    ])
  );

  const rows = ranked
    .map(
      (m, i) =>
        `<tr><td>${i + 1}</td><td><a href="/model_detail/${esc(m.make_model_slug)}">${esc(m.make_name)} ${esc(m.model)}</a></td><td>${esc(fmtPrice(m.current_price) || "—")}</td><td>${m.epa_range ? esc(m.epa_range) + " mi" : "—"}</td><td>${m.acceleration_0_60 ? esc(m.acceleration_0_60) + "s" : "—"}</td><td>${m.average_rating ? esc(m.average_rating) + "/10" : "—"}</td></tr>`
    )
    .join("");

  const content = `<div class="prerender">
  <p class="crumbs"><a href="/">All EVs</a> › Rankings</p>
  <h1>${esc(cfg.title)}</h1>
  <p class="sub">${esc(blurb)}</p>
  ${bestIntro(cfg.title, blurb, ranked, cars.length)}
  <table><tr><th>#</th><th>Model</th><th>From</th><th>Range</th><th>0–60</th><th>Score</th></tr>${rows}</table>
  <p><a href="/">Browse all electric vehicles →</a></p>
</div>`;

  return {
    meta: metaBlock({
      title,
      description,
      canonical,
      image: absImage(ranked[0]?.image_url),
      jsonLd,
    }),
    content,
    tail: linksBlock(),
  };
}

// ---------- catalog pages (/make/..., /cars) ----------
//
// Data from the backend's /catalog/* API (ev_backend/docs/catalog-api.md).
// Figures keep their own unit, test cycle and currency (never converted), and
// JSON-LD never claims InStock.

class HttpError extends Error {
  constructor(status, message) {
    super(message || `HTTP ${status}`);
    this.status = status;
  }
}

/** GET a catalog endpoint; throws HttpError(404 | 503 | 502). */
async function catalogGet(path) {
  let res;
  try {
    res = await fetchWithTimeout(`${API_BASE}${path}`);
  } catch (e) {
    throw new HttpError(503, "backend timeout or network error");
  }
  if (res.status === 404) throw new HttpError(404);
  if (res.status === 503) throw new HttpError(503, "catalog not migrated");
  if (!res.ok) throw new HttpError(502, `backend ${res.status}`);
  return res.json();
}

const enc = encodeURIComponent;
const abs = (path) => `${CANONICAL_HOST}${path}`;

const STATUS_TEXT = {
  current: "on sale",
  upcoming: "coming soon",
  discontinued: "discontinued",
  cancelled: "cancelled",
};

function displayName(makeName, modelName) {
  const mk = makeName || "";
  const md = modelName || "";
  return md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`.trim();
}

function money(value, currency) {
  if (!value) return null;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD", maximumFractionDigits: 0 }).format(value);
  } catch (e) {
    return `${value} ${currency || ""}`.trim();
  }
}

function rangeText(value, unit, cycle) {
  if (!value) return null;
  return [Math.round(value), unit, cycle].filter(Boolean).join(" ");
}

function yearsText(start, end, status) {
  if (!start && !end) return "";
  if (status === "upcoming") return start ? `due ${start}` : "";
  if (status === "cancelled") return start ? `planned for ${start}` : "";
  if (start && !end) return `${start}–present`;
  if (start === end) return `${start}`;
  return `${start || "?"}–${end || ""}`;
}

function primaryImage(images) {
  if (!images || !images.length) return null;
  return images.find((i) => i.is_primary) || images[0];
}

function breadcrumbLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: abs(path),
    })),
  };
}

function crumbsHtml(items) {
  return `<p class="crumbs">${items
    .map(([name, path], i) => (i === items.length - 1 ? esc(name) : `<a href="${esc(path)}">${esc(name)}</a>`))
    .join(" › ")}</p>`;
}

function uniqueSourceUrls(sources) {
  const out = [];
  for (const s of sources || []) if (s && s.url && !out.includes(s.url)) out.push(s.url);
  return out;
}

function webPageLd(canonical, name, dateModified, sources) {
  const urls = uniqueSourceUrls(sources);
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${canonical}#webpage`,
    url: canonical,
    name,
    ...(dateModified ? { dateModified: String(dateModified).slice(0, 10) } : {}),
    ...(urls.length ? { isBasedOn: urls.slice(0, 20) } : {}),
  };
}

function imageCreditHtml(img) {
  if (!img || !(img.credit || img.license)) return "";
  const text = esc([img.credit, img.license].filter(Boolean).join(" · "));
  const href = safeUrl(img.page_url);
  return `<p class="sub">Photo: ${href ? `<a href="${esc(href)}" rel="noopener">${text}</a>` : text}</p>`;
}

function heroHtml(img, alt) {
  if (!img || !img.url) return `<p class="sub">No photo of this version yet.</p>`;
  return `<img class="hero" src="${esc(absImage(img.url))}" alt="${esc(img.alt || alt)}" />${imageCreditHtml(img)}`;
}

function sourcesHtml(sources) {
  const urls = [];
  const items = [];
  for (const s of sources || []) {
    const href = s && safeUrl(s.url);
    if (!href || urls.includes(href)) continue;
    urls.push(href);
    items.push(`<li><a href="${esc(href)}" rel="noopener">${esc(s.name || s.url)}</a></li>`);
  }
  return items.length ? `<h2>Sources</h2><ul>${items.join("")}</ul>` : "";
}

function newestOffering(offerings, market) {
  const list = [...(offerings || [])].sort((a, b) => (b.model_year || 0) - (a.model_year || 0));
  return (market && list.find((o) => o.market === market)) || list.find((o) => o.market === "US") || list[0] || null;
}

function variantRowsHtml(variants, market) {
  return (variants || [])
    .map((v) => {
      const o = newestOffering(v.offerings, market);
      const price = o ? money(o.price || o.launch_price, o.currency) : null;
      const range = o ? rangeText(o.range, o.range_unit, o.range_cycle) : null;
      const accel = v.accel_0_60_s ? `${v.accel_0_60_s} s (0–60 mph)` : v.accel_0_100_s ? `${v.accel_0_100_s} s (0–100 km/h)` : null;
      return `<tr><td><a href="${esc(v.path)}">${esc(v.name || v.slug)}</a></td><td>${esc(v.drivetrain || "—")}</td><td>${v.battery_kwh ? esc(v.battery_kwh) + " kWh" : "—"}</td><td>${esc(range || "—")}</td><td>${esc(accel || "—")}</td><td>${esc(price ? `${price}${o.market ? ` (${o.market}${o.model_year ? ` MY${o.model_year}` : ""})` : ""}` : "—")}</td></tr>`;
    })
    .join("");
}

const VARIANT_TABLE_HEAD = "<tr><th>Variant</th><th>Drive</th><th>Battery</th><th>Range</th><th>Acceleration</th><th>Price</th></tr>";

/** schema.org Car for one variant. Offers only for sourced prices; never InStock. */
function variantCarLd(v, ctx) {
  const o = newestOffering(v.offerings, ctx.market);
  const props = [];
  for (const off of v.offerings || []) {
    if (off.range) {
      props.push({
        "@type": "PropertyValue",
        name: `Range (${off.range_cycle || "unspecified cycle"}${off.market ? `, ${off.market}` : ""}${off.model_year ? ` MY${off.model_year}` : ""})`,
        value: off.range,
        unitCode: off.range_unit === "mi" ? "SMI" : off.range_unit === "km" ? "KMT" : undefined,
        measurementTechnique: off.range_cycle || undefined,
      });
    }
  }
  if (v.battery_kwh)
    props.push({ "@type": "PropertyValue", name: `Battery capacity${v.battery_basis ? ` (${v.battery_basis})` : ""}`, value: v.battery_kwh, unitCode: "KWH" });
  if (v.dc_kw) props.push({ "@type": "PropertyValue", name: "Peak DC charging power", value: v.dc_kw, unitCode: "KWT" });
  if (o && o.connector) props.push({ "@type": "PropertyValue", name: "Charging connector", value: o.connector });

  const offers = (v.offerings || [])
    .filter((off) => off.price && off.currency && !off.is_estimate)
    .slice(0, 5)
    .map((off) => ({
      "@type": "Offer",
      price: off.price,
      priceCurrency: off.currency,
      ...(off.market ? { eligibleRegion: off.market === "EU" ? "EU" : off.market === "UK" ? "GB" : off.market } : {}),
      ...(v.status === "discontinued" ? { availability: "https://schema.org/Discontinued" } : {}),
    }));

  return {
    "@type": "Car",
    "@id": abs(v.path) + "#variant",
    name: `${ctx.name} ${v.name || ""}`.trim(),
    url: abs(v.path),
    brand: { "@type": "Brand", name: ctx.makeName },
    ...(ctx.modelPath ? { isVariantOf: { "@id": abs(ctx.modelPath) + "#model" } } : {}),
    ...(ctx.genPath ? { model: { "@id": abs(ctx.genPath) + "#generation" } } : {}),
    vehicleConfiguration: v.name || undefined,
    ...(v.year_from ? { vehicleModelDate: String(v.year_from) } : {}),
    ...(v.body_type ? { bodyType: v.body_type } : {}),
    ...(v.drivetrain ? { driveWheelConfiguration: v.drivetrain } : {}),
    ...(v.seats ? { seatingCapacity: v.seats } : {}),
    fuelType: "Electric",
    ...(v.accel_0_60_s
      ? { accelerationTime: { "@type": "QuantitativeValue", value: v.accel_0_60_s, unitCode: "SEC", valueReference: "0-60 mph" } }
      : v.accel_0_100_s
      ? { accelerationTime: { "@type": "QuantitativeValue", value: v.accel_0_100_s, unitCode: "SEC", valueReference: "0-100 km/h" } }
      : {}),
    ...(props.length ? { additionalProperty: props } : {}),
    ...(offers.length ? { offers } : {}),
    ...(ctx.image ? { image: absImage(ctx.image.url) } : {}),
  };
}

async function buildMakesIndexPage() {
  const data = await catalogGet("/catalog/makes");
  const canonical = abs("/make");
  const groups = { current: [], upcoming: [], discontinued: [], defunct: [] };
  for (const m of data.makes) (groups[m.display_status] || groups.discontinued).push(m);
  const labels = {
    current: "Selling electric cars now",
    upcoming: "Coming soon",
    discontinued: "No electric cars on sale right now",
    defunct: "Defunct or acquired",
  };
  const sections = Object.entries(groups)
    .filter(([, list]) => list.length)
    .map(
      ([k, list]) =>
        `<h2>${esc(labels[k])}</h2><ul>${list
          .map((m) => `<li><a href="${esc(m.path)}">${esc(m.name)}</a>${m.status_date && k === "defunct" ? ` (${esc(m.status)} ${esc(m.status_date)})` : ""}</li>`)
          .join("")}</ul>`
    )
    .join("");
  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml([["Home", "/"], ["Makes", "/make"]])}
  <h1>Electric car makers</h1>
  <p class="sub">${data.count} brands, including the ones that have stopped making electric cars or gone out of business.</p>
  ${sections}
</div>`;
  const jsonLd = [
    breadcrumbLd([["Home", "/"], ["Makes", "/make"]]),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Electric car makers",
      itemListElement: data.makes.map((m, i) => ({ "@type": "ListItem", position: i + 1, name: m.name, url: abs(m.path) })),
    },
  ];
  return {
    meta: metaBlock({
      title: `All Electric Car Makers (${data.count}) | ${SITE_NAME}`,
      description: `Every electric car brand we track: ${data.count} makers, grouped by whether they sell EVs today, are coming soon, or have closed.`,
      canonical,
      image: `${CANONICAL_HOST}/pub_assets/hero-ev.png`,
      jsonLd,
    }),
    content,
  };
}

/** On a 404, an old or alias slug may still resolve (e.g. /make/mercedes → /make/mercedes-benz). */
async function getOrAlias(path, kind, key, selfPath) {
  try {
    return await catalogGet(path);
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 404) throw e;
    const r = await resolveLegacy(kind, key);
    if (r.redirect && r.redirect !== selfPath) return { __redirect: r.redirect };
    throw e;
  }
}

async function buildCatalogMakePage(makeSlug) {
  const data = await getOrAlias(`/catalog/makes/${enc(makeSlug)}`, "make", makeSlug, `/make/${makeSlug}`);
  if (data.__redirect) return { redirect: data.__redirect };
  const make = data.make;
  // Legacy or alias slug: send to the canonical one.
  if (make.path !== `/make/${makeSlug}`) return { redirect: make.path };
  const canonical = abs(make.path);
  const all = [...data.models.current, ...data.models.upcoming, ...data.models.discontinued, ...data.models.cancelled];
  const gone = make.status === "defunct" || make.status === "acquired";
  const crumbs = [["Makes", "/make"], [make.name, make.path]];

  const section = (title, list) =>
    list.length
      ? `<h2>${esc(title)}</h2><table><tr><th>Model</th><th>Years</th><th>Status</th><th>From</th><th>Range</th></tr>${list
          .map(
            (m) =>
              `<tr><td><a href="${esc(m.path)}">${esc(m.name)}</a></td><td>${esc(yearsText(m.years && m.years.start, m.years && m.years.end, m.status))}</td><td>${esc(STATUS_TEXT[m.status] || m.status || "")}</td><td>${esc(
                (m.from_price && money(m.from_price.value, m.from_price.currency)) || "—"
              )}</td><td>${esc((m.max_range && rangeText(m.max_range.value, m.max_range.unit, m.max_range.cycle)) || "—")}</td></tr>`
          )
          .join("")}</table>`
      : "";

  const banner = gone
    ? `<p><strong>${esc(make.name)} ${make.status === "acquired" ? "was acquired" : "is no longer in business"}${make.status_date ? ` (${esc(make.status_date)})` : ""}.</strong> ${esc(make.status_details || "")} Its cars are kept here for reference.</p>`
    : "";

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(make.name)} electric cars</h1>
  <p class="sub">${[make.country, make.headquarters, make.founded ? `founded ${make.founded}` : null, make.parent_group ? `part of ${make.parent_group}` : null]
    .filter(Boolean)
    .map(esc)
    .join(" · ")}</p>
  ${banner}
  <p>${esc(make.description || "")}</p>
  ${section("On sale now", data.models.current)}
  ${section("Coming soon", data.models.upcoming)}
  ${section("Discontinued and cancelled", [...data.models.discontinued, ...data.models.cancelled])}
  ${sourcesHtml(make.sources)}
</div>`;

  const brand = {
    "@context": "https://schema.org",
    "@type": "Brand",
    "@id": `${canonical}#brand`,
    name: make.name,
    url: canonical,
    ...(make.logo_url ? { logo: absImage(make.logo_url) } : {}),
    ...(make.description ? { description: make.description } : {}),
    ...(make.website_url ? { sameAs: [make.website_url] } : {}),
  };
  const jsonLd = [brand];
  if (gone) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: make.name,
      url: canonical,
      ...(make.founded ? { foundingDate: String(make.founded) } : {}),
      ...(make.status === "defunct" && make.status_date ? { dissolutionDate: make.status_date } : {}),
      ...(make.status_details ? { description: make.status_details } : {}),
    });
  }
  jsonLd.push({
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: all.map((m, i) => ({ "@type": "ListItem", position: i + 1, name: displayName(make.name, m.name), url: abs(m.path) })),
  });
  jsonLd.push(breadcrumbLd(crumbs));
  jsonLd.push(webPageLd(canonical, `${make.name} electric cars`, null, make.sources));

  const names = data.models.current.slice(0, 4).map((m) => m.name);
  const description = gone
    ? `${make.name} ${make.status === "acquired" ? "was acquired" : "went out of business"}${make.status_date ? ` (${make.status_date})` : ""}. Every ${make.name} electric car it made or announced, with specs and history.`
    : `Every ${make.name} electric car${names.length ? `: ${names.join(", ")}${data.models.current.length > 4 ? " and more" : ""}` : ""}. Specs, range, prices and earlier versions.`;
  const firstImage = all.find((m) => m.image && m.image.url);
  return {
    meta: metaBlock({
      title: `${make.name} Electric Cars: Every Model, Current and Past | ${SITE_NAME}`,
      description,
      canonical,
      image: absImage((firstImage && firstImage.image.url) || logoOgImage(make.logo_url)),
      jsonLd,
    }),
    content,
  };
}

function generationLd(gen, ctx, data, gensNewestFirst) {
  const idx = gensNewestFirst.findIndex((g) => g.slug === gen.slug);
  const newer = idx > 0 ? gensNewestFirst[idx - 1] : null;
  const older = idx >= 0 && idx < gensNewestFirst.length - 1 ? gensNewestFirst[idx + 1] : null;
  const img = primaryImage(gen.images);
  return {
    "@type": "ProductModel",
    "@id": abs(gen.path) + "#generation",
    name: `${ctx.name} ${gen.name || gen.slug}`,
    url: abs(gen.path),
    brand: { "@type": "Brand", name: data.make.name },
    isVariantOf: { "@id": abs(data.model.path) + "#model" },
    ...(gen.start_year ? { productionDate: String(gen.start_year) } : {}),
    ...(gen.description ? { description: gen.description } : {}),
    ...(img && img.url ? { image: absImage(img.url) } : {}),
    // successorOf: the generation this one replaced (older); predecessorOf: the one that replaced it (newer)
    ...(older ? { successorOf: { "@id": abs(older.path) + "#generation" } } : {}),
    ...(newer ? { predecessorOf: { "@id": abs(newer.path) + "#generation" } } : {}),
  };
}

/**
 * The model page's "Compare the X with" / "Similar EVs in {market}" / "Ranked in"
 * sections from /catalog/models/{make}/{model}/alternatives (the same as the React card).
 * Only indexable pairs and lists come back from that endpoint.
 */
function alternativesHtml(alts, name) {
  const out = [];
  if ((alts.compare || []).length)
    out.push(
      `<h2>Compare the ${esc(name)} with</h2><ul>${alts.compare
        .map((c) => `<li><a href="${esc(c.path)}">${esc(c.name || c.key)}</a></li>`)
        .join("")}</ul>`
    );
  if ((alts.alternatives || []).length) {
    const where = alts.market === "US" || alts.market === "UK" ? `the ${alts.market}` : MARKET_NAME[alts.market] || alts.market || "";
    out.push(
      `<h2>Similar EVs in ${esc(where)}</h2>${alts.rule ? `<p class="sub">${esc(alts.rule)}</p>` : ""}<ul>${alts.alternatives
        .map((a) => {
          const c = a.card || {};
          const n = displayName(c.make && c.make.name, c.name);
          const figs = [
            a.price && a.price.value ? `from ${money(a.price.value, a.price.currency)}${a.price.basis ? ` (${PRICE_BASIS_TEXT[a.price.basis] || String(a.price.basis).replace(/_/g, " ")})` : ""}` : null,
            a.range && a.range.value ? `up to ${rangeText(a.range.value, a.range.unit, a.range.cycle)}` : null,
          ].filter(Boolean);
          return `<li><a href="${esc(c.path)}">${esc(n)}</a>${figs.length ? `: ${esc(figs.join(", "))}` : ""}${
            a.compare_path ? ` (<a href="${esc(a.compare_path)}">compare side by side</a>)` : ""
          }</li>`;
        })
        .join("")}</ul>`
    );
  }
  if ((alts.lists || []).length)
    out.push(
      `<h2>Ranked in</h2><ul>${alts.lists
        .map((l) => `<li>#${esc(l.rank)} in <a href="${esc(l.path)}">${esc(l.title || l.key)}</a></li>`)
        .join("")}</ul>`
    );
  return out.join("\n  ");
}

async function buildCatalogModelPage(makeSlug, modelSlug, genSlug) {
  const legacyKey = modelSlug.startsWith(`${makeSlug}-`) ? modelSlug : `${makeSlug}-${modelSlug}`;
  // Model page only: comparisons, similar cars and lists, fetched in parallel; the
  // section is left out when this call fails.
  const altsPromise = genSlug
    ? Promise.resolve(null)
    : catalogGet(`/catalog/models/${enc(makeSlug)}/${enc(modelSlug)}/alternatives`).catch(() => null);
  const data = await getOrAlias(
    `/catalog/models/${enc(makeSlug)}/${enc(modelSlug)}`,
    "model",
    legacyKey,
    `/make/${makeSlug}/${modelSlug}`
  );
  if (data.__redirect) return { redirect: genSlug ? `${data.__redirect}/${genSlug}` : data.__redirect };
  const { make, model } = data;
  if (model.path !== `/make/${makeSlug}/${modelSlug}`) {
    return { redirect: genSlug ? `${model.path}/${genSlug}` : model.path };
  }
  const gens = data.generations || [];
  let gen = null;
  if (genSlug) {
    gen = gens.find((g) => g.slug === genSlug);
    if (!gen) {
      // A model year inside a generation → that generation.
      const y = /^\d{4}$/.test(genSlug) ? Number(genSlug) : null;
      const containing =
        y &&
        gens
          .filter((g) => g.status !== "cancelled" && g.start_year && g.start_year <= y && (g.end_year || 9999) >= y)
          .sort((a, b) => b.start_year - a.start_year)[0];
      if (containing) return { redirect: containing.path };
      throw new HttpError(404);
    }
  }
  const def = gens.find((g) => g.slug === data.default_generation) || gens[0] || null;
  const shown = gen || def;
  const name = displayName(make.name, model.name);
  const isGenPage = !!gen;
  const path = isGenPage ? gen.path : model.path;
  // The default generation is shown on the model page, so its page points there.
  const canonical = abs(isGenPage && !gen.is_default ? gen.path : model.path);
  const img = shown ? primaryImage(shown.images) : null;
  const h = data.headline || {};
  const crumbs = [["Makes", "/make"], [make.name, make.path], [model.name, model.path]];
  if (isGenPage) crumbs.push([gen.name || gen.slug, gen.path]);
  const gone = make.status === "defunct" || make.status === "acquired";
  const market = h.market || null;
  const ctx = { name, makeName: make.name, modelPath: model.path, market, image: img };

  // Headline figures name their variant and test cycle.
  const figures = [];
  if (!isGenPage && h.from_price && h.from_price.value)
    figures.push(
      `from ${money(h.from_price.value, h.from_price.currency)} (${[h.from_price.market, h.from_price.model_year ? `MY${h.from_price.model_year}` : null, h.from_price.variant && h.from_price.variant.name]
        .filter(Boolean)
        .join(", ")})`
    );
  if (!isGenPage && h.max_range && h.max_range.value)
    figures.push(`up to ${rangeText(h.max_range.value, h.max_range.unit, h.max_range.cycle)} (${(h.max_range.variant && h.max_range.variant.name) || ""})`);
  if (!isGenPage && h.quickest_0_60 && h.quickest_0_60.value)
    figures.push(`0–60 mph in ${h.quickest_0_60.value} s (${(h.quickest_0_60.variant && h.quickest_0_60.variant.name) || ""})`);

  const statusLine = [
    STATUS_TEXT[(isGenPage ? gen.status : model.status)] || null,
    isGenPage ? yearsText(gen.start_year, gen.end_year, gen.status) : yearsText(model.years && model.years.start, model.years && model.years.end, model.status),
    gone ? `${make.name} is ${make.status === "acquired" ? "acquired" : "defunct"}${make.status_date ? ` since ${make.status_date}` : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const earlier = isGenPage ? [] : gens.filter((g) => def && g.slug !== def.slug);
  const earlierHtml = earlier.length
    ? `<h2>Every version</h2><ul>${earlier
        .map(
          (g) =>
            `<li><a href="${esc(g.path)}">${esc(g.name || g.slug)}</a> (${esc(yearsText(g.start_year, g.end_year, g.status))}, ${esc(STATUS_TEXT[g.status] || "")})${g.description ? `: ${esc(g.description)}` : ""}</li>`
        )
        .join("")}</ul>`
    : "";

  const offeringsHtml = isGenPage
    ? (() => {
        const rows = (gen.variants || []).flatMap((v) =>
          (v.offerings || []).map(
            (o) =>
              `<tr><td>${esc(o.market || "")}</td><td>${esc(o.model_year || "current")}</td><td><a href="${esc(v.path)}">${esc(v.name || v.slug)}</a></td><td>${esc(money(o.price, o.currency) || "—")}</td><td>${esc(money(o.launch_price, o.currency) || "—")}</td><td>${esc(rangeText(o.range, o.range_unit, o.range_cycle) || "—")}</td></tr>`
          )
        );
        return rows.length
          ? `<h2>Prices and ranges by market and model year</h2><table><tr><th>Market</th><th>Model year</th><th>Variant</th><th>Price</th><th>Launch price</th><th>Range</th></tr>${rows.join("")}</table>`
          : "";
      })()
    : "";

  // "What changed" links: only pairs the API marks indexable. Model page: every pair;
  // a version page: the pairs this version is part of.
  const changeLinks = (data.changes || []).filter(
    (c) => c.indexable && (!isGenPage || c.older.slug === gen.slug || c.newer.slug === gen.slug)
  );
  const changesHtml = changeLinks.length
    ? `<h2>What changed between versions</h2><ul>${changeLinks
        .map(
          (c) =>
            `<li><a href="${esc(c.path)}">${esc(name)}: ${esc(c.newer.name || c.newer.slug)} vs ${esc(c.older.name || c.older.slug)}, what changed</a></li>`
        )
        .join("")}</ul>`
    : "";

  const alts = isGenPage ? null : await altsPromise;
  const altsHtml = alts ? alternativesHtml(alts, name) : "";

  // Buy lines (model page only): the official link and, for a car offered in the US,
  // the dated federal-credit sentence. No payment or charging figures in crawler HTML.
  const soldInUs = !isGenPage && def && (def.variants || []).some((v) => (v.offerings || []).some((o) => o.market === "US"));
  const buyHtml = isGenPage ? "" : `${officialLinkHtml(model, make, name)}${soldInUs ? usCreditHtml() : ""}`;

  const relHtml = (data.relations || []).length
    ? `<h2>Related</h2><ul>${data.relations
        .map((r) => `<li>${esc({ twin: "Twin", successor: "Replaced by", predecessor: "Replaces" }[r.relation] || r.relation)}: <a href="${esc(r.model.path)}">${esc(displayName(r.model.make && r.model.make.name, r.model.name))}</a></li>`)
        .join("")}</ul>`
    : "";

  const sources = [
    ...(isGenPage ? [] : model.sources || []),
    ...(shown ? [...(shown.sources || []), ...(shown.variants || []).flatMap((v) => v.sources || [])] : []),
  ];

  const h1 = isGenPage ? `${name} ${gen.name || gen.slug}` : name;
  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(h1)}</h1>
  <p class="sub">${esc(statusLine)}</p>
  ${gone ? `<p><strong>${esc(make.status_details || "")}</strong></p>` : ""}
  ${heroHtml(img, h1)}
  ${figures.length ? `<p>${esc(figures.join(" · "))}</p>` : ""}
  <p>${esc(isGenPage ? gen.description || "" : model.description || "")}</p>
  ${buyHtml}
  ${shown && (shown.variants || []).length ? `<h2>${esc(isGenPage || gens.length < 2 ? "Variants" : `${shown.name || shown.slug} variants`)}</h2><table>${VARIANT_TABLE_HEAD}${variantRowsHtml(shown.variants, market)}</table>` : ""}
  ${offeringsHtml}
  ${earlierHtml}
  ${changesHtml}
  ${altsHtml}
  ${relHtml}
  ${sourcesHtml(sources)}
  ${data.updated_at ? `<p class="sub">Last updated ${esc(String(data.updated_at).slice(0, 10))}</p>` : ""}
</div>`;

  const jsonLd = [];
  if (isGenPage) {
    jsonLd.push({
      "@context": "https://schema.org",
      ...generationLd(gen, ctx, data, gens),
      hasVariant: undefined,
    });
    jsonLd.push({
      "@context": "https://schema.org",
      "@graph": (gen.variants || []).map((v) => variantCarLd(v, { ...ctx, genPath: gen.path })),
    });
  } else {
    const twins = (data.relations || []).filter((r) => r.relation === "twin");
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      "@id": abs(model.path) + "#model",
      name,
      url: abs(model.path),
      productGroupID: model.key,
      brand: { "@type": "Brand", name: make.name, url: abs(make.path) },
      ...(model.description ? { description: model.description } : {}),
      ...(img && img.url ? { image: absImage(img.url) } : {}),
      variesBy: ["https://schema.org/vehicleModelDate", "https://schema.org/vehicleConfiguration"],
      hasVariant: def ? (def.variants || []).map((v) => variantCarLd(v, { ...ctx, genPath: def.path })) : [],
      ...(twins.length ? { isSimilarTo: twins.map((r) => ({ "@type": "ProductGroup", name: displayName(r.model.make && r.model.make.name, r.model.name), url: abs(r.model.path) })) } : {}),
    });
    jsonLd.push({ "@context": "https://schema.org", "@graph": gens.map((g) => generationLd(g, ctx, data, gens)) });
    // FAQ from offering values that name their test cycle and market.
    const faq = [];
    if (h.max_range && h.max_range.value)
      faq.push({
        "@type": "Question",
        name: `What is the range of the ${name}?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: `Up to ${rangeText(h.max_range.value, h.max_range.unit, h.max_range.cycle)} (${(h.max_range.variant && h.max_range.variant.name) || "best variant"}${h.max_range.market ? `, ${h.max_range.market}` : ""}${h.max_range.model_year ? ` model year ${h.max_range.model_year}` : ""}).`,
        },
      });
    if (h.from_price && h.from_price.value)
      faq.push({
        "@type": "Question",
        name: `How much does the ${name} cost?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: `From ${money(h.from_price.value, h.from_price.currency)} (${(h.from_price.variant && h.from_price.variant.name) || "base variant"}${h.from_price.market ? `, ${h.from_price.market}` : ""}${h.from_price.model_year ? ` model year ${h.from_price.model_year}` : ""}${h.from_price.basis ? `, ${h.from_price.basis.replace(/_/g, " ")}` : ""}${h.from_price.is_estimate ? ", manufacturer estimate" : ""}).`,
        },
      });
    if (faq.length) jsonLd.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq });
  }
  jsonLd.push(breadcrumbLd(crumbs));
  jsonLd.push(webPageLd(abs(path), h1, data.updated_at, sources));

  const descBits = [];
  if (isGenPage) {
    descBits.push(`${name} ${gen.name || gen.slug} (${yearsText(gen.start_year, gen.end_year, gen.status)})`);
    if (gen.description) descBits.push(gen.description);
  } else {
    descBits.push(`${name}${statusLine ? ` (${statusLine})` : ""}`);
    if (figures.length) descBits.push(figures.join(", "));
    if (gens.length > 1) descBits.push(`All ${gens.length} versions with specs and prices`);
  }
  return {
    meta: metaBlock({
      title: isGenPage
        ? `${name} ${gen.name || gen.slug} (${yearsText(gen.start_year, gen.end_year, gen.status)}): Specs & Prices | ${SITE_NAME}`
        : `${name}: Specs, Range, Price & Every Version | ${SITE_NAME}`,
      description: descBits.join(". ").slice(0, 300),
      canonical,
      image: absImage(img && img.url),
      ogType: "product",
      jsonLd,
    }),
    content,
  };
}

async function buildCatalogVariantPage(makeSlug, modelSlug, genSlug, variantSlug) {
  const data = await catalogGet(`/catalog/variants/${[makeSlug, modelSlug, genSlug, variantSlug].map(enc).join("/")}`);
  const { make, model, generation: gen, variant: v } = data;
  if (v.path !== `/make/${makeSlug}/${modelSlug}/${genSlug}/${variantSlug}`) return { redirect: v.path };
  const name = displayName(make.name, model.name);
  const title = `${name} ${v.name || v.slug}`;
  const canonical = abs(v.path);
  const img = primaryImage(gen.images);
  const crumbs = [["Makes", "/make"], [make.name, make.path], [model.name, model.path], [gen.name || gen.slug, gen.path], [v.name || v.slug, v.path]];
  const o = newestOffering(v.offerings, "US");

  const offerRows = [...(v.offerings || [])]
    .map(
      (off) =>
        `<tr><td>${esc(off.market || "")}</td><td>${esc(off.model_year || "current")}</td><td>${esc(money(off.price, off.currency) || "—")}</td><td>${esc(money(off.launch_price, off.currency) || "—")}</td><td>${esc(rangeText(off.range, off.range_unit, off.range_cycle) || "—")}</td><td>${esc(off.connector || "—")}</td></tr>`
    )
    .join("");

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(title)}</h1>
  <p class="sub">${esc([gen.name, yearsText(gen.start_year, gen.end_year, gen.status), STATUS_TEXT[v.status]].filter(Boolean).join(" · "))}</p>
  ${make.status === "defunct" || make.status === "acquired" ? `<p><strong>${esc(make.name)} is ${make.status === "acquired" ? "acquired" : "defunct"}${make.status_date ? ` since ${esc(make.status_date)}` : ""}.</strong> ${esc(make.status_details || "")}</p>` : ""}
  ${heroHtml(img, title)}
  ${officialLinkHtml(model, make, name)}${(v.offerings || []).some((off) => off.market === "US") ? usCreditHtml() : ""}
  <h2>Specifications</h2>
  <table>
    ${specRow("Drivetrain", v.drivetrain)}
    ${specRow("Seats", v.seats)}
    ${specRow("Battery", v.battery_kwh ? `${v.battery_kwh} kWh${v.battery_basis ? ` (${v.battery_basis})` : ""}` : null)}
    ${specRow("Power", v.power_hp, " hp")}
    ${specRow("Torque", v.torque_lbft, " lb-ft")}
    ${specRow("0–60 mph", v.accel_0_60_s, " s")}
    ${specRow("0–100 km/h", v.accel_0_100_s, " s")}
    ${specRow("Top speed", v.top_speed_mph, " mph")}
    ${specRow("Peak DC charging", v.dc_kw, " kW")}
  </table>
  ${offerRows ? `<h2>Prices and range by market</h2><table><tr><th>Market</th><th>Model year</th><th>Price</th><th>Launch price</th><th>Range</th><th>Connector</th></tr>${offerRows}</table>` : ""}
  ${sourcesHtml(v.sources)}
  ${v.updated_at ? `<p class="sub">Last updated ${esc(String(v.updated_at).slice(0, 10))}</p>` : ""}
</div>`;

  const jsonLd = [
    { "@context": "https://schema.org", ...variantCarLd(v, { name, makeName: make.name, modelPath: model.path, genPath: gen.path, market: "US", image: img }) },
    breadcrumbLd(crumbs),
    webPageLd(canonical, title, v.updated_at, v.sources),
  ];
  const bits = [title, gen.name ? `(${gen.name})` : null].filter(Boolean).join(" ");
  const facts = [
    o && o.range ? `${rangeText(o.range, o.range_unit, o.range_cycle)} range` : null,
    o && (o.price || o.launch_price) ? `${money(o.price || o.launch_price, o.currency)}${o.market ? ` ${o.market}` : ""}` : null,
    v.accel_0_60_s ? `0–60 mph in ${v.accel_0_60_s} s` : null,
    v.battery_kwh ? `${v.battery_kwh} kWh battery` : null,
  ].filter(Boolean);
  return {
    meta: metaBlock({
      // Long trim names: a shorter suffix keeps the title within 75 characters.
      title: [
        `${title} (${gen.name || gen.slug}): Full Specs | ${SITE_NAME}`,
        `${title} (${gen.name || gen.slug}) Specs | ${SITE_NAME}`,
        `${title} (${gen.name || gen.slug}) Specs`,
      ].find((t) => t.length <= 75) || `${title} (${gen.name || gen.slug}) Specs`.slice(0, 75),
      description: `${bits}${facts.length ? `: ${facts.join(", ")}` : ""}. Full specifications, prices by market and sources.`,
      canonical,
      image: absImage(img && img.url),
      ogType: "product",
      jsonLd,
    }),
    content,
  };
}

async function buildAllCarsPage() {
  const data = await catalogGet("/catalog/models?limit=1000");
  const canonical = abs("/cars");
  const rows = data.models
    .map(
      (m) =>
        `<tr><td><a href="${esc(m.path)}">${esc(displayName(m.make && m.make.name, m.name))}</a></td><td>${esc(yearsText(m.years && m.years.start, m.years && m.years.end, m.status))}</td><td>${esc(STATUS_TEXT[m.status] || "")}</td><td>${esc((m.from_price && money(m.from_price.value, m.from_price.currency)) || "—")}</td><td>${esc((m.max_range && rangeText(m.max_range.value, m.max_range.unit, m.max_range.cycle)) || "—")}</td></tr>`
    )
    .join("");
  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml([["Home", "/"], ["All electric cars", "/cars"]])}
  <h1>All electric cars</h1>
  <p class="sub">Every battery-electric model we track, on sale or not: ${data.count} models.</p>
  <table><tr><th>Model</th><th>Years</th><th>Status</th><th>From</th><th>Range</th></tr>${rows}</table>
</div>`;
  return {
    meta: metaBlock({
      title: `All Electric Cars: ${data.count} Models, Current and Past | ${SITE_NAME}`,
      description: `Browse all ${data.count} electric car models: on sale, coming soon, discontinued and cancelled, with prices and ranges as published in each market.`,
      canonical,
      image: `${CANONICAL_HOST}/pub_assets/hero-ev.png`,
      jsonLd: [
        breadcrumbLd([["Home", "/"], ["All electric cars", "/cars"]]),
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          numberOfItems: data.count,
          itemListElement: data.models.slice(0, 200).map((m, i) => ({ "@type": "ListItem", position: i + 1, url: abs(m.path) })),
        },
      ],
    }),
    content,
  };
}

// ---------- "what changed" between two adjacent versions ----------

/** Whole sentences up to `max` chars (a long first sentence is cut at a word); padded to `min`. */
function fitDescription(sentences, min, max, filler) {
  let out = "";
  for (const s of sentences.filter(Boolean)) {
    const next = out ? `${out} ${s}` : s;
    if (next.length <= max) {
      out = next;
      continue;
    }
    // "Largest changes …: a; b; and c." → keep the leading clauses that fit.
    const clauses = s.replace(/\.$/, "").split("; ");
    for (let k = clauses.length - 1; k >= 1; k--) {
      const part = `${clauses.slice(0, k).join("; ")}.`;
      const cand = out ? `${out} ${part}` : part;
      if (cand.length <= max) {
        out = cand;
        break;
      }
    }
    break;
  }
  if (!out && sentences[0]) {
    const cut = sentences[0].slice(0, max - 1);
    out = `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length).replace(/[,;:]$/, "")}…`;
  }
  if (out.length < min && `${out} ${filler}`.length <= max) out = `${out} ${filler}`.trim();
  return out;
}

/**
 * /make/:make/:model/changes/:older-vs-:newer. The backend computes everything
 * (rows, summary, FAQ, indexable); this only displays it. Reversed order → 301 to
 * the canonical older-first URL; non-adjacent or unknown → 404; not indexable →
 * noindex. FAQ goes in the tail (#seo-content) so it stays visible after React mounts.
 */
async function buildCatalogChangesPage(makeSlug, modelSlug, pair) {
  const parts = String(pair || "").split("-vs-");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new HttpError(404);
  const [data, tree] = await Promise.all([
    catalogGet(`/catalog/changes/${enc(makeSlug)}/${enc(modelSlug)}/${enc(parts[0])}/${enc(parts[1])}`),
    catalogGet(`/catalog/models/${enc(makeSlug)}/${enc(modelSlug)}`).catch(() => null),
  ]);
  if (data.path !== `/make/${makeSlug}/${modelSlug}/changes/${pair}`) return { redirect: data.path };

  const { make, model, older, newer } = data;
  const name = displayName(make.name, model.name);
  const olderName = older.name || older.slug;
  const newerName = newer.name || newer.slug;
  const canonical = abs(data.path);
  const h1 = `${name}: ${newerName} vs ${olderName}, what changed`;
  const crumbs = [["Makes", "/make"], [make.name, make.path], [model.name, model.path], [`${newerName} vs ${olderName}`, data.path]];
  const versionPath = (g) => (g.is_default ? model.path : g.path);
  const years = (g) => g.years_text || yearsText(g.start_year, g.end_year, g.status);

  const photo = (g) => {
    const img = primaryImage(g.images);
    const pic =
      img && img.url
        ? `<img src="${esc(absImage(img.url))}" alt="${esc(img.alt || `${name} ${g.name || g.slug}`)}" width="400" style="max-width:100%;border-radius:10px" loading="lazy" />${imageCreditHtml(img)}`
        : `<p class="sub">No photo of this version yet.</p>`;
    return `<figure style="margin:0">${pic}<figcaption><a href="${esc(versionPath(g))}">${esc(g.name || g.slug)}</a> (${esc(years(g))}, ${esc(STATUS_TEXT[g.status] || g.status || "")})</figcaption></figure>`;
  };

  const rows = (data.rows || []).filter((r) => r.text);
  const rowsHtml = rows.length
    ? `<h2>What changed${data.market ? ` (${esc(data.market)} figures)` : ""}</h2><ul>${rows.map((r) => `<li>${esc(r.text)}</li>`).join("")}</ul>${
        (data.notes || []).length ? `<p class="sub">${esc(data.notes.join(" "))}</p>` : ""
      }<p class="sub">Prices, ranges and batteries are compared only on the same market, currency, price basis, test cycle and battery basis; nothing is converted.</p>`
    : "";

  const trimLink = (t) => (t.path ? `<a href="${esc(t.path)}">${esc(t.name || t.slug)}</a>` : esc(t.name || t.slug));
  const trims = data.trims || {};
  const trimsHtml = [
    (trims.matched || []).length
      ? `<p>In both versions: ${trims.matched.map((m) => `${trimLink(m.older)} → ${trimLink(m.newer)}`).join("; ")}.</p>`
      : "",
    (trims.only_older || []).length ? `<p>Only in the ${esc(olderName)}: ${trims.only_older.map(trimLink).join(", ")}.</p>` : "",
    (trims.only_newer || []).length ? `<p>Only in the ${esc(newerName)}: ${trims.only_newer.map(trimLink).join(", ")}.</p>` : "",
  ].join("");

  const aboutHtml = [older, newer]
    .filter((g) => g.description)
    .map((g) => `<h3>${esc(g.name || g.slug)} (${esc(years(g))})</h3><p>${esc(g.description)}</p>`)
    .join("");

  const otherPairs = ((tree && tree.changes) || []).filter((c) => c.indexable && c.path !== data.path);
  const moreHtml = `<h2>More on the ${esc(name)}</h2><ul>${[older, newer]
    .map((g) => `<li><a href="${esc(versionPath(g))}">${esc(name)} ${esc(g.name || g.slug)} (${esc(years(g))})</a></li>`)
    .join("")}${older.is_default || newer.is_default ? "" : `<li><a href="${esc(model.path)}">${esc(name)}: every version</a></li>`}${otherPairs
    .map((c) => `<li><a href="${esc(c.path)}">${esc(name)}: ${esc(c.newer.name || c.newer.slug)} vs ${esc(c.older.name || c.older.slug)}, what changed</a></li>`)
    .join("")}</ul>`;

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(h1)}</h1>
  ${(data.summary || []).map((s) => `<p>${esc(s)}</p>`).join("")}
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0">${photo(older)}${photo(newer)}</div>
  ${rowsHtml}
  ${trimsHtml ? `<h2>Trims</h2>${trimsHtml}` : ""}
  ${aboutHtml ? `<h2>About each version</h2>${aboutHtml}` : ""}
  ${moreHtml}
  ${sourcesHtml(data.sources)}
  ${data.updated_at ? `<p class="sub">Last updated ${esc(String(data.updated_at).slice(0, 10))}</p>` : ""}
</div>`;

  const faq = data.faq || [];
  const faqHtml = faq.length
    ? `<section data-faq-for="${esc(data.path)}"><h2>Questions and answers: ${esc(name)} ${esc(newerName)} vs ${esc(olderName)}</h2>${faq
        .map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`)
        .join("")}</section>`
    : "";

  const ctx = { name, makeName: make.name, modelPath: model.path };
  const pairGens = [newer, older]; // newest first, as generationLd expects
  const jsonLd = [
    breadcrumbLd(crumbs),
    {
      ...webPageLd(canonical, h1, data.updated_at, data.sources),
      about: pairGens.map((g) => ({ "@id": abs(g.path) + "#generation" })),
    },
    { "@context": "https://schema.org", "@graph": pairGens.map((g) => generationLd(g, ctx, data, pairGens)) },
  ];
  if (faq.length)
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });

  const suffix = ` | ${SITE_NAME}`;
  let title = `${name} ${newerName} vs ${olderName}: What Changed${suffix}`;
  if (title.length > 75) title = `${name} ${newer.start_year || newer.slug} vs ${older.start_year || older.slug}: What Changed${suffix}`;
  if (title.length > 75) title = `${name} ${newer.start_year || newer.slug} vs ${older.start_year || older.slug}: What Changed`;
  if (title.length > 75) title = `${title.slice(0, 74)}…`;

  const description = fitDescription(
    data.summary || [],
    80,
    230,
    `Specs, prices and trims of both versions compared on ${SITE_NAME}.`
  );
  const newerImg = primaryImage(newer.images);
  const meta = metaBlock({
    title,
    description,
    canonical,
    image: absImage(newerImg && newerImg.url),
    jsonLd,
  });
  return {
    meta: data.indexable ? meta : noindex(meta),
    content,
    tail: `${faqHtml}${linksBlock()}`,
  };
}

/**
 * Legacy URL → 301 to the catalog page via BE /catalog/resolve.
 * Hit: 301. Miss: 404. Backend error: 503. Catalog not migrated yet (503 from
 * the BE): serve the legacy page as before.
 */
async function resolveLegacy(kind, key) {
  let res;
  try {
    res = await fetchWithTimeout(`${API_BASE}/catalog/resolve?kind=${enc(kind)}&key=${enc(String(key).toLowerCase())}`);
  } catch (e) {
    return { error: 503 };
  }
  if (res.status === 404) return { notFound: true };
  if (res.status === 503) {
    const body = await res.json().catch(() => null);
    // Only the "not migrated" answer means fall back; other 503s are outages.
    if (body && /migration/i.test(String(body.detail || ""))) return { fallback: true };
    return { error: 503 };
  }
  if (!res.ok) return { error: 503 };
  const data = await res.json();
  return data && data.path ? { redirect: data.path } : { notFound: true };
}

function noindex(meta) {
  return `${meta}\n    <meta name="robots" content="noindex" />`;
}

// ---------- comparisons, lists and their hubs from the catalog ----------
//
// The backend computes every row, sentence, FAQ entry, quality gate and link list
// (/catalog/compare/{a}/{b}, /catalog/best/{key}, /catalog/compare-pairs,
// /catalog/lists); these builders only display it. A page the backend marks not
// indexable is served with noindex and is never linked from here. A real 404 stays a
// 404; a 503 (catalog not migrated, or no answer) falls back to the legacy builder
// where one exists.

// Mirrors PRICE_BASIS_LABELS in src/utils/catalogFormat.ts.
const PRICE_BASIS_TEXT = {
  msrp_excl_destination: "MSRP excl. destination",
  msrp_incl_destination: "MSRP incl. destination",
  list_incl_vat: "list price incl. VAT",
};

const MARKET_NAME = { US: "United States", UK: "United Kingdom", EU: "Europe", CN: "China", CA: "Canada", JP: "Japan", KR: "South Korea", IN: "India", AU: "Australia" };

/** A compare/changes row side as text, in its own unit, currency and cycle (never converted). */
function sideText(side) {
  if (!side || side.value === null || side.value === undefined) return null;
  const v = side.value;
  if (Array.isArray(v)) return v.length ? v.join(", ") : null;
  if (typeof v === "string") return v;
  const u = side.unit;
  if (u && /^[A-Z]{3}$/.test(u)) return money(v, u);
  if (u === "mi" || u === "km") return rangeText(v, u, side.cycle);
  const n = Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (u === "trims") return n;
  return [n, u].filter(Boolean).join(" ");
}

/** "Standard RWD, 2026 MY, manufacturer estimate" under a value. */
function sideNote(side) {
  if (!side) return "";
  const bits = [
    side.variant ? (side.variant.path ? `<a href="${esc(side.variant.path)}">${esc(side.variant.name || side.variant.slug)}</a>` : esc(side.variant.name || "")) : "",
    side.model_year ? `${esc(side.model_year)} MY` : "",
    side.price_kind === "launch" ? "launch price" : "",
    side.is_estimate ? "manufacturer estimate" : "",
  ].filter(Boolean);
  return bits.length ? `<br><small>${bits.join(", ")}</small>` : "";
}

/** "Title | EV Lineup" within 75 characters as written in the HTML (an "&" counts as
 * "&amp;"), trying each candidate in turn. */
function fitTitle(candidates) {
  const t = candidates.find((c) => c && esc(c).length <= 75);
  return t || `${candidates[candidates.length - 1].slice(0, 74)}…`;
}

const HIGHLIGHT_TEXT = {
  entry_price: "lower price",
  longest_range: "longer range",
  fastest_dc: "higher DC peak",
  quickest_0_60: "quicker",
  quickest_0_100: "quicker",
};

/**
 * /compare/{a}-vs-{b}: either order and legacy slugs are accepted by the API, which
 * answers with the canonical path (other forms 301). Not a selected pair, or past
 * the cap, or too thin → noindex. FAQ in the tail (stays visible after React mounts).
 */
async function buildComparePage(pair) {
  const parts = String(pair || "").split("-vs-");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let data;
  try {
    data = await catalogGet(`/catalog/compare/${enc(parts[0].toLowerCase())}/${enc(parts[1].toLowerCase())}`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    if (e instanceof HttpError && e.status === 503) {
      const legacy = await buildLegacyComparePage(pair);
      if (legacy) return legacy;
    }
    throw e instanceof HttpError ? e : new HttpError(503);
  }
  if (data.path !== `/compare/${pair}`) return { redirect: data.path };

  const nameA = data.a.name || data.a.model.name;
  const nameB = data.b.name || data.b.model.name;
  const h1 = `${nameA} vs ${nameB}`;
  const canonical = abs(data.path);
  const crumbs = [["Compare", "/compare"], [h1, data.path]];

  const photo = (side) => {
    const gen = side.generation || {};
    const img = gen.image;
    const pic =
      img && img.url
        ? `<img src="${esc(absImage(img.url))}" alt="${esc(img.alt || side.name)}" width="400" style="max-width:100%;border-radius:10px" loading="lazy" />${imageCreditHtml(img)}`
        : `<p class="sub">No photo yet.</p>`;
    const bits = [gen.name, gen.years, side.model.status && side.model.status !== "current" ? STATUS_TEXT[side.model.status] : null].filter(Boolean);
    return `<figure style="margin:0">${pic}<figcaption><a href="${esc(side.model.path)}">${esc(side.name)}</a>${bits.length ? ` (${esc(bits.join(", "))})` : ""}</figcaption></figure>`;
  };

  const rows = (data.rows || []).filter((r) => r.a || r.b);
  const cell = (r, which) => {
    const side = r[which];
    const missing = r.compare && r.compare.status === `missing_${which}`;
    const text = missing ? null : sideText(side);
    if (!text) return `<td>Not on file</td>`;
    const shown = r.compare && r.compare.status === "partial_data" ? null : r.highlight; // not compared: never highlighted
    const hl = shown === which && HIGHLIGHT_TEXT[r.key] ? ` <strong>(${HIGHLIGHT_TEXT[r.key]})</strong>` : "";
    return `<td>${esc(text)}${hl}${sideNote(side)}</td>`;
  };
  const rowsHtml = rows.length
    ? `<h2>Side by side${data.market ? ` (${esc(MARKET_NAME[data.market] || data.market)} figures)` : ""}</h2>
  <table><tr><th></th><th>${esc(nameA)}</th><th>${esc(nameB)}</th></tr>${rows
    .map(
      (r) =>
        `<tr><th>${esc(r.label || r.key)}${r.qualifier ? `<br><small>${esc(r.qualifier)}</small>` : ""}${
          r.compare && ["partial_data", "not_comparable"].includes(r.compare.status) ? `<br><small>Not compared</small>` : ""
        }</th>${cell(r, "a")}${cell(r, "b")}</tr>${
          r.compare && r.compare.reason ? `<tr><td colspan="3"><small>${esc(r.compare.reason)}</small></td></tr>` : ""
        }`
    )
    .join("")}</table>
  <p class="sub">Each figure is the highest (or lowest) on file across the current version's trims, with the trim it comes from. Prices, ranges and batteries are compared only on the same market, currency, price basis, test cycle and battery basis; nothing is converted.${
    (data.notes || []).length ? ` ${esc(data.notes.join(" "))}` : ""
  }</p>`
    : "";

  const listsHtml = (data.lists || []).length
    ? `<h2>Where they rank</h2><ul>${data.lists
        .map(
          (l) =>
            `<li><a href="${esc(l.path)}">${esc(l.title || l.key)}</a>: ${esc(
              [l.a_rank ? `${nameA} #${l.a_rank}` : null, l.b_rank ? `${nameB} #${l.b_rank}` : null].filter(Boolean).join(", ")
            )}</li>`
        )
        .join("")}</ul>`
    : "";

  // `more` is filled only on indexable pages and holds only indexable pairs.
  const more = data.more || {};
  const moreList = (title, list) =>
    (list || []).length ? `<h3>${esc(title)}</h3><ul>${list.map((p) => `<li><a href="${esc(p.path)}">${esc(p.name || p.key)}</a></li>`).join("")}</ul>` : "";
  const moreHtml = `<h2>More comparisons</h2>${moreList(`More ${nameA} comparisons`, more.a)}${moreList(`More ${nameB} comparisons`, more.b)}<p><a href="${esc(data.a.model.path)}">Everything on the ${esc(nameA)}</a> · <a href="${esc(data.b.model.path)}">Everything on the ${esc(nameB)}</a> · <a href="/compare">All comparisons</a></p>`;

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(h1)}</h1>
  ${(data.summary || []).map((s) => `<p>${esc(s)}</p>`).join("")}
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0">${photo(data.a)}${photo(data.b)}</div>
  ${rowsHtml}
  ${listsHtml}
  ${moreHtml}
  ${sourcesHtml(data.sources)}
  ${data.updated_at ? `<p class="sub">Last updated ${esc(String(data.updated_at).slice(0, 10))}</p>` : ""}
</div>`;

  const faq = data.faq || [];
  const faqHtml = faq.length
    ? `<section data-faq-for="${esc(data.path)}"><h2>Questions and answers: ${esc(h1)}</h2>${faq
        .map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`)
        .join("")}</section>`
    : "";

  const sides = [data.a, data.b];
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: h1,
      numberOfItems: 2,
      itemListElement: sides.map((s, i) => {
        const img = s.generation && s.generation.image;
        return {
          "@type": "ListItem",
          position: i + 1,
          name: s.name,
          url: abs(s.model.path),
          ...(img && img.url ? { image: absImage(img.url) } : {}),
        };
      }),
    },
    breadcrumbLd(crumbs),
  ];
  if (faq.length)
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });

  const suffix = ` | ${SITE_NAME}`;
  const title = fitTitle([`${h1}: Price, Range & Specs Compared${suffix}`, `${h1}: Specs Compared${suffix}`, `${h1}${suffix}`, h1]);
  const description = fitDescription(data.summary || [], 80, 230, `Specs, prices and ranges of both compared side by side on ${SITE_NAME}.`);
  const imgA = data.a.generation && data.a.generation.image;
  const imgB = data.b.generation && data.b.generation.image;
  const meta = metaBlock({
    title,
    description,
    canonical,
    image: absImage((imgA && imgA.url) || (imgB && imgB.url)),
    jsonLd,
  });
  return { meta: data.indexable ? meta : noindex(meta), content, tail: `${faqHtml}${linksBlock()}` };
}

/** /best/{key}: any list in the backend's registry; noindex when the backend gates it. */
async function buildBestPage(criteria) {
  const key = String(criteria || "").toLowerCase();
  let data;
  try {
    data = await catalogGet(`/catalog/best/${enc(key)}`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    if (e instanceof HttpError && e.status === 503 && BEST_CONFIGS[key]) {
      const legacy = await buildLegacyBestPage(key);
      if (legacy) return legacy;
    }
    throw e instanceof HttpError ? e : new HttpError(503);
  }
  if (data.path && data.path !== `/best/${criteria}`) return { redirect: data.path };
  const items = data.items || [];
  const path = data.path || `/best/${key}`;
  const canonical = abs(path);
  const title = data.title || key;
  const crumbs = [["Rankings", "/best"], [title, path]];
  const ranked = data.ranked ?? items.length;

  const rowHtml = (it, i) => {
    const m = it.model || {};
    const name = it.name || displayName(m.make && m.make.name, m.name);
    const status = it.status || m.market_status || m.status;
    const figure = it.display ? `${esc(it.display)}${it.qualifier || it.label ? `<br><small>${esc([it.label, it.qualifier].filter(Boolean).join(", "))}</small>` : ""}` : "No figure published";
    const trim = it.variant ? `<a href="${esc(it.variant.path)}">${esc(it.variant.name || it.variant.slug)}</a>` : (it.markets || []).length ? esc(it.markets.map((x) => MARKET_NAME[x] || x).join(", ")) : "—";
    return `<tr><td>${esc(it.rank || i + 1)}</td><td><a href="${esc(m.path)}">${esc(name)}</a>${
      status && status !== "current" ? ` (${esc(STATUS_TEXT[status] || status)})` : ""
    }</td><td>${figure}</td><td>${trim}</td></tr>`;
  };
  const isMarkets = data.metric === "markets";
  const head = `<tr><th>#</th><th>Model</th><th>${isMarkets ? "Markets" : "Figure"}</th><th>${isMarkets ? "On sale in" : "Trim"}</th></tr>`;
  const onSale = items.slice(0, ranked);
  const upcoming = items.slice(ranked);
  const tableHtml = `<table>${head}${onSale.map(rowHtml).join("")}</table>${
    upcoming.length ? `<h2>Not on sale yet</h2><table>${head}${upcoming.map((it, i) => rowHtml(it, ranked + i)).join("")}</table>` : ""
  }`;
  const ex = data.excluded || {};
  const footLines = [ex.reason, ...(ex.unknown || []), ...(data.notes || [])].filter(Boolean);
  const related = data.related || [];

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>${esc(data.h1 || title)}</h1>
  ${data.blurb ? `<p>${esc(data.blurb)}</p>` : ""}
  ${data.rule ? `<p><strong>How it is ranked:</strong> ${esc(data.rule)}</p>` : ""}
  ${tableHtml}
  ${footLines.map((l) => `<p class="sub">${esc(l)}</p>`).join("")}
  ${related.length ? `<h2>Related lists</h2><ul>${related.map((r) => `<li><a href="${esc(r.path)}">${esc(r.title || r.key)}</a></li>`).join("")}</ul>` : ""}
  <p><a href="/best">Every ranking, by market</a> · <a href="/compare">Compare two cars</a> · <a href="/cars">All electric cars</a></p>
</div>`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: data.h1 || title,
      numberOfItems: items.length,
      itemListElement: items.map((it, i) => ({
        "@type": "ListItem",
        position: it.rank || i + 1,
        name: it.name || displayName(it.model.make && it.model.make.name, it.model.name),
        url: abs(it.model.path),
      })),
    },
    breadcrumbLd(crumbs),
  ];
  const suffix = ` | ${SITE_NAME}`;
  const year = new Date().getFullYear();
  const first = items.find((it) => it.model && it.model.image && it.model.image.url);
  const meta = metaBlock({
    title: fitTitle([`${title} (${year})${suffix}`, `${title}${suffix}`, title]),
    description: fitDescription([data.blurb, data.rule].filter(Boolean), 80, 230, `Generated from the ${SITE_NAME} database; every figure names its trim.`),
    canonical,
    image: absImage(first && first.model.image.url),
    jsonLd,
  });
  return { meta: data.indexable === false ? noindex(meta) : meta, content };
}

/** /compare: every indexable pair, popular first, then twins, old and new, and by make. */
async function buildCompareIndexPage() {
  const data = await catalogGet("/catalog/compare-pairs?indexable=true");
  const pairs = (data.pairs || []).filter((p) => p.indexable);
  const canonical = abs("/compare");
  const crumbs = [["Home", "/"], ["Compare", "/compare"]];
  const li = (p) => `<li><a href="${esc(p.path)}">${esc(p.name || p.key)}</a></li>`;
  const group = (title, note, list) =>
    list.length ? `<h2>${esc(title)}</h2>${note ? `<p class="sub">${esc(note)}</p>` : ""}<ul>${list.map(li).join("")}</ul>` : "";
  // Each pair once, under the make of its first model (pairs are in alphabetical slug order).
  const rest = pairs.filter((p) => !["pinned", "twin", "successor"].includes(p.source));
  const byMake = new Map();
  for (const p of rest) {
    const mk = (p.a.make && p.a.make.name) || p.a.name;
    byMake.set(mk, [...(byMake.get(mk) || []), p]);
  }
  const makesHtml = [...byMake.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([mk, list]) => `<h3>${esc(mk)}</h3><ul>${list.map(li).join("")}</ul>`)
    .join("");

  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>Compare electric cars side by side</h1>
  <p>Two current models on the same figures: entry price, range, battery, power, acceleration, DC charging peak, connector and seats. Each figure names the trim it comes from, and prices and ranges are compared only within one market, currency and test cycle; nothing is converted and there is no overall winner.</p>
  <p class="sub">${pairs.length} comparisons, chosen from twins, old and new versions, same-brand pairs and close rivals by price in each market.</p>
  ${group("Popular comparisons", "", pairs.filter((p) => p.source === "pinned"))}
  ${group("Same car, two brands", "Twins: closely related models sold under different badges.", pairs.filter((p) => p.source === "twin"))}
  ${group("Old and new", "A model and the one that replaced it.", pairs.filter((p) => p.source === "successor"))}
  ${makesHtml ? `<h2>Same brand and rivals, by make</h2>${makesHtml}` : ""}
  <p><a href="/best">Rankings by market</a> · <a href="/cars">All electric cars</a></p>
</div>`;
  return {
    meta: metaBlock({
      title: `Compare Electric Cars Side by Side: ${pairs.length} Comparisons | ${SITE_NAME}`,
      description: `${pairs.length} side-by-side comparisons of current electric cars: price, range, battery, charging and acceleration, each figure naming its trim, compared only within one market.`,
      canonical,
      image: FALLBACK_IMAGE,
      jsonLd: [
        breadcrumbLd(crumbs),
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "Electric car comparisons",
          numberOfItems: pairs.length,
          itemListElement: pairs.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.name, url: abs(p.path) })),
        },
      ],
    }),
    content,
  };
}

/** /best: every indexable list, grouped by market. */
async function buildBestIndexPage() {
  const data = await catalogGet("/catalog/lists");
  const lists = (data.lists || []).filter((l) => l.indexable);
  const canonical = abs("/best");
  const crumbs = [["Home", "/"], ["Rankings", "/best"]];
  const groups = [
    ["US", "United States"],
    ["UK", "United Kingdom"],
    ["EU", "Europe"],
    ["CN", "China"],
    [null, "Across markets"],
  ];
  const html = groups
    .map(([mk, label]) => {
      const list = lists.filter((l) => (l.market || null) === mk);
      return list.length
        ? `<h2>${esc(label)}</h2><ul>${list
            .map((l) => `<li><a href="${esc(l.path)}">${esc(l.title || l.key)}</a>${l.blurb ? `: ${esc(l.blurb)}` : ""}</li>`)
            .join("")}</ul>`
        : "";
    })
    .join("");
  const content = `${CONTENT_STYLE}<div class="prerender">
  ${crumbsHtml(crumbs)}
  <h1>Electric car rankings</h1>
  <p>Lists generated from the ${SITE_NAME} database, one market each: prices in that market's currency, ranges on its main test cycle (EPA in the US, WLTP in the UK and Europe, CLTC in China). Nothing is converted, and each list says how it is ranked and which cars it leaves out.</p>
  ${html}
  <p><a href="/compare">Compare two cars side by side</a> · <a href="/cars">All electric cars</a></p>
</div>`;
  return {
    meta: metaBlock({
      title: `Electric Car Rankings by Market: ${lists.length} Lists | ${SITE_NAME}`,
      description: `${lists.length} electric car rankings for the US, the UK, Europe and China: cheapest, longest range, quickest, fastest charging and more, each in one market's currency and test cycle.`,
      canonical,
      image: FALLBACK_IMAGE,
      jsonLd: [
        breadcrumbLd(crumbs),
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "Electric car rankings",
          numberOfItems: lists.length,
          itemListElement: lists.map((l, i) => ({ "@type": "ListItem", position: i + 1, name: l.title, url: abs(l.path) })),
        },
      ],
    }),
    content,
  };
}

// ---------- handler ----------

export default async function handler(req, res) {
  const q = req.query || {};
  const { page, slug } = q;
  let template;
  let shell = "unverified";
  try {
    const t = await getTemplate(req);
    template = t.html;
    shell = t.shell;
  } catch (e) {
    // Can't even get the shell — minimal hard fallback
    res.status(200).setHeader("Content-Type", "text/html").send("<!DOCTYPE html><html><body>EV Lineup</body></html>");
    return;
  }

  const redirect = (location) =>
    res
      .status(301)
      .setHeader("Location", location)
      .setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800")
      .send("");

  let built = null;
  let status = 200;
  let retryAfter = false;
  // Old routes: 301 to the catalog page; fall back to the old page only while
  // the catalog is not migrated on the backend.
  let legacyPage = page;
  if (page === "legacy") {
    const kind = q.kind;
    const key = String(slug || "").replace(/\/+$/, "");
    if (!["model", "make", "variant"].includes(kind) || !key) {
      status = 404;
    } else {
      const r = await resolveLegacy(kind, key);
      if (r.redirect) return redirect(r.redirect);
      if (r.notFound) status = 404;
      else if (r.error) {
        status = 503;
        retryAfter = true;
      } else if (r.fallback) legacyPage = kind === "model" ? "model" : kind === "make" ? "make" : "variant-legacy";
    }
  }

  const CATALOG_PAGES = [
    "makes",
    "catalog-make",
    "catalog-model",
    "catalog-generation",
    "catalog-variant",
    "catalog-changes",
    "cars",
    "compare",
    "best",
    "compare-index",
    "best-index",
  ];
  try {
    if (status === 200) {
      if (legacyPage === "model" && slug) built = await buildModelPage(slug);
      else if (legacyPage === "make" && slug) built = await buildMakePage(slug);
      else if (page === "compare" && slug) built = await buildComparePage(slug);
      else if (page === "best" && slug) built = await buildBestPage(slug);
      else if (page === "compare-index") built = await buildCompareIndexPage();
      else if (page === "best-index") built = await buildBestIndexPage();
      else if (page === "home") built = await buildHomePage();
      else if (page === "makes") built = await buildMakesIndexPage();
      else if (page === "cars") built = await buildAllCarsPage();
      else if (page === "catalog-make" && q.make) built = await buildCatalogMakePage(q.make);
      else if (page === "catalog-model" && q.make && q.model) built = await buildCatalogModelPage(q.make, q.model, null);
      else if (page === "catalog-generation" && q.make && q.model && q.generation)
        built = await buildCatalogModelPage(q.make, q.model, q.generation);
      else if (page === "catalog-changes" && q.make && q.model && q.pair)
        built = await buildCatalogChangesPage(q.make, q.model, q.pair);
      else if (page === "catalog-variant" && q.make && q.model && q.generation && q.variant)
        built = await buildCatalogVariantPage(q.make, q.model, q.generation, q.variant);
      if (built && built.redirect) return redirect(built.redirect);
      if (["model", "make", "compare", "best"].includes(legacyPage) && !built) status = 404;
    }
  } catch (e) {
    built = null;
    if (CATALOG_PAGES.includes(page) && e instanceof HttpError) {
      // Catalog pages: real 404s; backend trouble (incl. not migrated) is a 503 so
      // crawlers retry instead of indexing an empty shell.
      status = e.status === 404 ? 404 : 503;
      retryAfter = status === 503;
    }
    // Other pages fail open: serve the untouched shell.
  }

  let html = template;
  if (built) {
    html = html.replace(
      /<!-- meta:start[\s\S]*?meta:end -->/,
      `<!-- meta:start -->\n    ${built.meta}\n    ${CONTENT_STYLE}\n    <!-- meta:end -->`
    );
    // #root is replaced by React on mount; #seo-content is a sibling, so the
    // prose, FAQ and internal links stay on the page for readers too.
    html = html.replace(
      '<div id="root"></div>',
      `<div id="root">${built.content}</div>\n    <div id="seo-content" class="prerender">${built.tail ?? linksBlock()}</div>`
    );
  } else if (status === 404) {
    html = html.replace(
      /<!-- meta:start[\s\S]*?meta:end -->/,
      `<!-- meta:start -->\n    ${noindex(`<title>Page not found | ${SITE_NAME}</title>`)}\n    <!-- meta:end -->`
    );
  }

  res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
  if (retryAfter) res.setHeader("Retry-After", "300");
  // Which shell this page was built on: own | unverified | other (see getTemplate).
  res.setHeader("X-EVL-Shell", shell);
  res
    .setHeader(
      "Cache-Control",
      // A page built on another deployment's shell must not be kept by the CDN.
      shell === "other" || status === 503
        ? "no-store"
        : built
        ? "public, s-maxage=3600, stale-while-revalidate=86400"
        : "public, s-maxage=60"
    )
    .send(html);
}
