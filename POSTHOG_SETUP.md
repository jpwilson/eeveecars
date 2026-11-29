# PostHog Analytics Setup

This project uses [PostHog](https://posthog.com/) for product analytics alongside Google Analytics to track user behavior, engagement, and conversion events.

## Environment Variables

PostHog analytics requires one environment variable to be configured:

### Required Variables

- **`VITE_POSTHOG_KEY`** - Your PostHog project API key
  - Get this from your PostHog project settings at https://us.posthog.com/project/settings
  - If this variable is not set, analytics will be **disabled gracefully** and the app will continue to work normally

### Optional Variables

- **`VITE_POSTHOG_HOST`** (optional) - PostHog API host URL
  - **Default**: `https://us.i.posthog.com` (PostHog Cloud US)
  - Only override this if you're using PostHog Cloud EU or self-hosted PostHog

## Vercel Deployment Setup

To enable PostHog analytics in your Vercel deployment:

1. Go to your Vercel project dashboard
2. Navigate to **Settings** → **Environment Variables**
3. Add the following variable:
   - **Name**: `VITE_POSTHOG_KEY`
   - **Value**: Your PostHog API key (starts with `phc_`)
   - **Environments**: Select `Production`, `Preview`, and `Development` as needed
4. Optionally add `VITE_POSTHOG_HOST` if you're not using PostHog Cloud US
5. Redeploy your application for the changes to take effect

## What's Tracked

PostHog captures the following events to help understand user engagement:

### Automatic Events
- **Pageviews** - Tracked on every route change (SPA-aware)
- **Page exits** - When users leave the page

### Custom Events
- **`model_viewed`** - When a user views an EV model details page
  - Properties: `make`, `model`, `submodel`, `car_id`, `view_type`
- **`compare_mode_toggled`** - When comparison mode is enabled/disabled
  - Properties: `enabled`
- **`filter_used`** - When users apply or remove filters
  - Properties: `action`, `feature`, `bucket`, `matching_cars`
- **`external_link_clicked`** - When users click links to external sites
  - Properties: `link_type`, `destination`, and relevant context (make, model, etc.)
  - Tracked link types: manufacturer websites, reviews, news articles, model pages

### Home views experiment (`home_views_v1`)

The home page `/` has four views: **Lineup** (the original home), **Magazine**, **Car
Finder** and **Showroom**, as tabs at the top of every page. Each browser is assigned one at
random on its first page load (any page), 25/25/25/25, and keeps it; visitors can switch at
any time. Code: `src/home/` (`experiment.ts` pure rules, `homeState.ts` storage + super
properties, `engagement.ts` exposure and timing, `track.ts` event helpers).

**Assignment.** localStorage `evl.home` =
`{ exp, assigned, source: "random"|"link", assigned_at, current, first_shown_at }`.
`assigned` never changes for an experiment id; `current` follows every tab click and
`?view=` link and is what bare `/` shows next. A first visit that lands on `/?view=x` gets
`assigned = x`, `source = "link"` (exclude those from the randomised read). Changing
`EXPERIMENT.id` re-assigns everyone. `EXPERIMENT.enabled = false` shows Lineup on `/`, hides
the tabs and stops assigning (`?view=` still works). If storage throws, the assignment lives
in memory for the session.

**Super properties** (`posthog.register`, never person properties):
`home_exp`, `home_view_assigned`, `home_assignment_source`, `home_view_current` (re-registered
on every switch) and `internal: true` for the owner's browsers. Open
`https://www.evlineup.org/?evl_internal=1` once in each of your own browsers to set
`internal` (`?evl_internal=0` clears it). They are registered before the first `$pageview`.

**Automated browsers.** Nothing from the experiment is sent when `navigator.webdriver` is
true (PostHog also drops bot traffic itself). Tests can set
`window.__EVL_TEST_ALLOW_WEBDRIVER_TRACKING__ = true` in an init script to see the events;
the app never sets it.

#### Event dictionary

All are sent with `track()` in `src/utils/analytics.ts` (GA4 + PostHog). Four are mirrored to
Vercel Web Analytics with two string properties each (PostHog is the source of truth).

| Event | When | Properties | Vercel mirror |
|---|---|---|---|
| `home_view_assigned` | once per browser (per experiment id), at assignment | `view`, `source` (`random`/`link`), `weights` (`"25/25/25/25"`), `exp` | |
| `home_view_shown` | a view becomes visible on `/`: first load, reload, tab, link, return to `/`. Fired when the view reports its first screen ready; after 15 s, or when left first, with `ready_ms: null`. Deduped for React StrictMode | `view`, `entry` (`assigned` = first exposure of a random assignment, `remembered`, `link` = page loaded on `/?view=`, `tab`), `is_first_exposure`, `viewport` (`mobile` below 992 px / `desktop`), `ready_ms` (ms from navigation start on a page load, from the click on a tab) | `{view, entry}` |
| `home_view_switched` | a view tab is clicked (header, 390 px row or menu), on `/` or on any other page | `from`, `to`, `seconds_on_from` (visible seconds on `from`, null when clicked on another page), `max_scroll_pct_from`, `switch_index` (1, 2, … per browser tab session), `source_page` (`home`/`other`) | `{from, to}` |
| `home_view_engaged` | a view is left: tab switch, route change, tab hidden (`visibilitychange`), `pagehide`. Sent with `sendBeacon`. One event per visible stretch | `view`, `engaged_ms` (visible time, capped at 30 min), `max_scroll_pct`, `interactions` (pointer + key presses inside the view), `ended_by` (`switch`/`route`/`hidden`/`pagehide`) | |
| `home_card_clicked` | any link from a home view to a catalog page | `view`, `section`, `position` (1-based), `model_key` (`make/model`, e.g. `tesla/model-y`), `target` (`model`/`make`/`changes`/`best`/`compare`/`cars`), `cta` (`card`/`check_price`/`see_all`). Also writes `sessionStorage["evl.lastHomeClick"]` | `{view, section}` |
| `filter_used` (existing, new fields) | Lineup filters (features, market, make, status toggles, sort, table sort, clear), Finder chips / slider / presets, body chips, sorts | `view`, `filter`, `value`, `result_count` (cars shown after it applied); Lineup keeps `action`, `feature`, `bucket`, `matching_cars`, `market` | |
| `home_search_used` | a home search box, 1 s after the last keystroke | `view`, `query_length`, `result_count` (never the query) | |
| `home_compare_used` | Lineup compare mode (cars added/removed, table opened; `compare_mode_toggled` is kept), Finder compare tray | `view`, `action` (`add`/`remove`/`open`), `count` (cars selected after it) | |
| `check_price_clicked` | the "Check price and availability" / official-site button in the buy block on model and trim pages (`external_link_clicked` is kept) | `page` (`model`/`variant`), `model_key`, `link_kind` (`model`/`upcoming`/`make`), `destination_domain`, `market`, `attributed_view`, `attributed_section` (from the last `home_card_clicked` for the same model within 30 minutes, else null) | `{view, page}` (`view` = `attributed_view` or `"none"`) |

Existing events on the Lineup view also carry `view: "lineup"`: `compare_mode_toggled`,
`featured_card_click`, `sponsor_spot_click`, and the news ticker's `external_link_clicked`.

#### Funnel recipes (PostHog)

Use these filters on every insight unless noted: `app = evlineup`,
`home_exp = home_views_v1`, `home_assignment_source = random`, `internal` is not set
(`internal != true`). Break down by `home_view_assigned` (intention to treat: the view the
visitor was given) and, separately, by `home_view_current` or the event's `view` (what they
actually used).

1. **Exposure → model page → price click (the main read).** Funnel, conversion window 1 day,
   by unique users: `home_view_shown` → `home_card_clicked` → `check_price_clicked`.
   Breakdown `home_view_assigned`. Count exposure only from `home_view_shown` (assignment
   happens on any page, and some assigned visitors never see `/`).
2. **Which view earns the clicks.** Trends of `home_card_clicked` by `view` and `section`,
   per unique user, divided by unique users with `home_view_shown` of that view.
3. **Stay or switch.** Funnel `home_view_shown` (`entry = assigned`) → `home_view_switched`;
   then a breakdown of `home_view_switched` by `from` and `to`. Retention-like: share of
   users whose last `home_view_current` differs from `home_view_assigned`.
4. **Attention.** Average/median `engaged_ms` and `max_scroll_pct` of `home_view_engaged`
   by `view` (sum `engaged_ms` per user for time per view; `ended_by` explains short stretches).
5. **Speed.** Median and p90 of `ready_ms` on `home_view_shown` by `view` and `viewport`
   (`entry = tab` measures the in-app switch; other entries include the page load).
6. **Attribution of conversions.** `check_price_clicked` broken down by `attributed_view`
   and `attributed_section` (null = not from a home view in the last 30 minutes).

### Referrer Tracking

PostHog automatically captures referrer information, including traffic from:
- `chatgpt.com`
- `perplexity.ai`
- Search engines
- Direct traffic
- Any other referring sites

## Privacy & Data Collection

- **No PII (Personally Identifiable Information)** is collected
- User profiles are only created for identified users (not anonymous visitors)
- Page leave events are captured for engagement metrics
- Autocapture is disabled - only explicit events are tracked

## Testing Analytics Locally

To test PostHog analytics in development:

1. Create a `.env.local` file in the project root
2. Add your PostHog credentials:
   ```
   VITE_POSTHOG_KEY=phc_your_key_here
   VITE_POSTHOG_HOST=https://us.i.posthog.com
   ```
3. Run the development server: `npm run dev`
4. Visit http://localhost:5173 and interact with the app
5. Check the PostHog dashboard to verify events are being captured

## Graceful Degradation

If PostHog is not configured (missing API key), the application will:
- Continue to function normally
- Skip PostHog initialization
- Not send any events to PostHog
- Still send events to Google Analytics (if configured)

This ensures analytics issues never break the user experience.
