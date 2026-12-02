# Rearview v2 Architecture and Roadmap

**Rearview** (`https://rearview.najeeb.net/rearview/`) turns your own Uber ride history into a 13-card shareable story and a full lifetime dashboard, running 100% locally in your browser with zero backend.

> Repository note: hosted at `njarrar/UberYearReview`. The single-file v1 prototype in `mockup/` was replaced by `app/`; it is in the git history.

## 1. Product Summary

Two views over one local dataset:

1. **The recap (13 physical objects):** Every story card represents a tangible road object (rearview mirror, punch card, speedometer/odometer, split-flap board, highway exit signs, departure board, tape measure, paper receipt, blueprint garage, lined notes card, vanity license plate, lifetime service logbook, and ride passport). Each card exports as a crisp **1080 by 1920 PNG** ready for Instagram Stories, TikTok, or WhatsApp.
2. **The dashboard:** Filter by any individual year or All time. Compare headline KPIs (rides, spend, distance in miles or km, hours, average fare, cancellations) against the prior period, inspect year-by-year trends, top destinations and routes, hourly and weekday heatmaps, ride types, personal records, and fun facts.

Non-negotiable product rules:

- **Zero backend:** All file unzipping, CSV/MBOX parsing, analytics, and PNG rendering run in the browser tab and a local Web Worker.
- **Privacy by default:** Street numbers are stripped on default shared cards; the pre-flight share sheet offers one-tap toggles for **Hide place names** (deterministic `Spot 1..N`, including Home), **Hide money**, custom place nicknames, and Instagram safe-zone guides (`13.8%` top, `7.4%` sides, `18.8%` bottom).
- **Zero external runtime trackers or fonts:** Fonts load exclusively from `app/fonts/` (`'self'`). No Google Fonts requests, no analytics, no cookies, no third-party CDNs.
- **Independent fan project:** Not made by, affiliated with, or endorsed by Uber. No Uber logo or trademarked assets.

## 2. Launch Posture (Path B Default)

Rearview launches publicly on **Path B**:

- **Primary paths (live immediately for everyone, zero OAuth required):**
  1. **Uber's "Download your data" archive (`.zip` or `.csv`)**: Most complete source (includes GPS coordinates, pickup wait times, surge multipliers, cancellation fees, and full lifetime history). Users can drop Uber's `.zip` directly onto the page and download an offline `.ics` reminder while waiting 1 to 3 days for Uber to generate the archive.
  2. **Saved receipt email files (`.eml` or `.mbox`)**: Same-day local alternative using Apple Mail, Outlook, or Google Takeout `.mbox` exports.
- **Optional Gmail API path (Path A upgrade):**
  - Read-only `gmail.readonly` import runs directly from the browser via Google Identity Services (GIS), verifies `@uber.com` sender and `SPF`/`DKIM` headers locally, and revokes the in-memory token automatically on completion, stop, error, or `pagehide`.
  - Remains in Google OAuth **Testing** mode (up to 100 approved testers) until Google Trust & Safety provides **written confirmation** that a paid CASA lab assessment is not required for a server-less browser client. See [docs/google-verification.md](docs/google-verification.md).

## 3. Modular v2 Architecture (`app/`)

Rather than introducing a heavy bundler or third-party runtime framework, v2 ships as clean, dependency-free ES modules with zero build step so anyone can audit the deployed code directly against the repository:

| Layer | Directory / Files | Responsibility |
|---|---|---|
| Shell and legal | `app/index.html`, `app/privacy.html`, `app/terms.html` | Strict CSP HTML (zero inline `<script>` or `<style>`), unified header, GDPR/CCPA and Google Limited Use compliance |
| Edge security | `app/_headers` | CSP for hosts that read `_headers` (`default-src 'none'`), HSTS preload, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `COOP: same-origin-allow-popups` |
| Brand and fonts | `app/assets/`, `app/fonts/`, `scripts/fetch-fonts.mjs` | Unified tapered rearview mirror SVG and 120x120 PNG, 64x64 grayscale paper grain PNG (< 1.5 KB), 5 locally vendored Latin WOFF2 fonts |
| Styles | `app/styles/{tokens,shell,cards,legal}.css` | Shared light paper/taxi-yellow design tokens, responsive shell, 13 tactile card objects, 320px-safe legal pages |
| Pure domain logic | `app/src/domain/` | `schema.js`, `normalize.js`, `time.js`, `csv.js`, `places.js`, `stats.js`, `sample.js`, and `receipts/{mime,money,sender,parser}.js` (zero RegExp lookbehinds for Safari < 16.4, civil UTC dates, offline ~180-city timezone lookup, ISO-4217 validation, precision-7 geohash clustering) |
| Browser services | `app/src/services/` | Native `.zip` extraction (`DecompressionStream('deflate-raw')`) and Store ZIP builder (`zip.js`), transient IndexedDB resume checkpoint (`checkpoint.js`), GIS + Gmail rate controller (`gmail.js`), `1080x1920` Canvas PNG export + Web Share + `.ics` + stats JSON (`export.js`) |
| Worker | `app/src/workers/import.worker.js` | Off-main-thread unzip, CSV, EML, and linear $O(N)$ MBOX streaming |
| UI controllers | `app/src/ui/` | Story player, 13 cards, dashboard charts/tables, unified import drawer, pre-flight privacy share sheet |
| Automated quality | `tests/`, `.github/workflows/` | Node >= 20 unit test suite (run under multiple `TZ` zones), synthetic CSV/MBOX benchmarks, CI privacy/CSP/lookbehind guards, `app/`-only deployment |

## 4. Data Handling Details

- **CSV schemas supported:** Old Title Case UTC exports (`Begin Trip Time`, `Begin Trip Address`, `Distance (miles)`, `Fare Amount`, `Fare Currency`) and newer `snake_case` local-time exports (`begintrip_timestamp_local`, `trip_distance_miles`, `trip_duration_seconds`, `fare_amount`, `currency_code`, `cancellation_fee_local`), plus kilometer columns and locale comma-decimal numbers.
- **Traps handled:**
  - UTC-only legacy timestamps mapped to local civil wall-clock time via offline lat/lng timezone lookup.
  - Canceled and unfulfilled rows separated cleanly from completed rides while preserving cancellation fees in spend.
  - All money in US dollars: Uber's own `_usd` figure from the day of the ride first, else a yearly average rate table (`app/src/domain/fx.js`). The original fare and currency stay on each trip as `fareLocal` and `currencyLocal`.
  - Sensitive fields (`card_number`, driver names, license plates) discarded immediately on parse.
  - Day boundary set to 4:00 AM for "earliest" and "latest" pickup records so a 1:30 AM ride home counts as late night, not early morning.
- **Email receipts supported:** 2013 through 2026 Uber ride receipt layouts via Gmail API, `.eml`, or `.mbox`, excluding Uber Eats rows and deduplicating tip-updated receipts by trip ID or timestamp/route key.

## 5. Card Design Notes

All 13 story objects preserve a tactile, printed-object identity:

1. **Rearview mirror** with swinging pine tree air freshener and year reveal
2. **Punch card** showing every active riding day by month
3. **Speedometer and odometer** with average speed needle and relatable distance reference (mi or km)
4. **Split-flap board** for total hours, average ride, longest ride, and pickup wait time
5. **Highway exit signs** with brushed-steel gantry posts, inset reflective borders on `EXIT 1/2/3`, house numbers stripped, and clean dark ground below holding ranks 4 to 6 (no street markings or road stripes below the signs)
6. **Departure board** with earliest/latest pickups and 24-hour distribution
7. **Tape measure** on its clean light neutral gray background (`#e4e6eb`) with edge-clamped callouts and shortest/longest pins
8. **Paper receipt** with itemized totals, top month, deterministic barcode, and torn edge
9. **Blueprint garage** with line-drawn vehicle silhouettes per ride type (noting Uber exports do not include car make/model)
10. **Lined notes card** ("Things we noticed") with data-backed facts
11. **Vanity license plate** with score-ranked rider persona
12. **Service logbook** with lifetime year-by-year ledger and rider-since stamp
13. **Ride passport** with arc route visualization, IATA city stamps, and machine-readable strip

## 6. Deployment and Verification

- **Host:** Cloudflare Pages at `https://rearview.najeeb.net/rearview/` (the project copies `app/` into a `rearview/` folder on each push to `main`). The old GitHub Pages copy (`gh-pages` branch) still works. A host that reads `app/_headers` adds the HTTP security headers; elsewhere the `<meta>` CSP applies.
- **CI/CD:**
  - `.github/workflows/ci.yml` runs `npm test` (across multiple timezones), `npm run bench`, `npm run check:privacy`, blocks committed PII files (`.csv`, `.zip`, `.eml`, `.mbox`, `*-stats.json`), blocks unapproved external domains in `app/`, and verifies zero RegExp lookbehinds in `app/src/`.
  - `.github/workflows/deploy.yml` publishes `app/` only, and runs only when started by hand.

## 7. What's Next (Phase 2+)

- Optional **Uber Eats** card parsed from `Eats/user_orders-0.csv` inside the same Uber `.zip` archive
- Expanded non-English receipt templates (Arabic, French, Spanish, German, Portuguese, Japanese) using sanitized community fixtures
- Optional offline vector city route silhouettes (zero third-party map tile requests)
- Subtle opt-in mechanical sound accents for story playback

## Related Files

- [app/index.html](app/index.html)
- [app/privacy.html](app/privacy.html)
- [app/terms.html](app/terms.html)
- [docs/google-verification.md](docs/google-verification.md)
- [SECURITY.md](SECURITY.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [research/01-getting-uber-data.md](research/01-getting-uber-data.md)
- [research/02-shareable-recap-design.md](research/02-shareable-recap-design.md)
- [research/03-privacy-first-tech.md](research/03-privacy-first-tech.md)
- [research/04-email-receipts.md](research/04-email-receipts.md)
