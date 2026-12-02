# Rearview

**Your year in the back seat.** Rearview turns your own Uber ride history into a story of 13 shareable cards and a lifetime dashboard of every ride you took. Everything runs locally in your browser. Nothing gets uploaded, there is no account, and there is no backend server that could ever see your rides.

**Try it:** https://rearview.najeeb.net/

> Repository note: This repository is currently hosted at `njarrar/UberYearReview` and is scheduled to be renamed to `njarrar/rearview`. GitHub redirects the old clone URL automatically after a rename.

![Rearview home page: the headline "Your year in the back seat" next to a recap card](docs/images/hero.jpg)

Rearview is an independent fan project. It is not made by, affiliated with, or endorsed by Uber. "Uber" is a trademark of Uber Technologies, Inc.

---

## What you get

**The recap.** 13 story cards built like real objects from a ride: a rearview mirror with a pine air freshener, a daily punch card, a speedometer and odometer, a split-flap board, highway exit signs for your top places, an amber departure board, a tape measure, a paper receipt, a blueprint garage, a lined notes card, a vanity license plate, a lifetime service logbook, and a ride passport. Every card exports as a real **1080 by 1920 PNG** (via Web Share on mobile, PNG download, clipboard copy, or "Save all cards" as a single `.zip`). Street numbers are stripped by default, and a pre-flight privacy sheet lets you hide place names, hide money, rename favorite spots, or preview Instagram safe zones before posting.

![The 13 recap cards laid out on a table](docs/images/pile.jpg)

**The dashboard.** Filter by any year or all time. View rides, spend, distance (miles or km), hours, and average fare compared against the prior period, plus a year-by-year chart and table, multi-currency breakdowns, top places and routes, pickup hours and weekday heatmap, ride types, personal records, and fun facts.

![The dashboard: totals for 2026 and a year-by-year chart](docs/images/dashboard.jpg)

On a phone, the story player comes first and the cards sit in a swipeable row.

<img src="docs/images/phone.jpg" alt="Rearview on a phone" width="300">

## Three ways to bring your rides

| Way | How long | What you get |
|---|---|---|
| **Uber data export (`.zip` or `.csv`)** | 1 to 3 days for Uber to prepare | Everything, including map coordinates, wait times, surge, and cancellations |
| **Saved receipt email files (`.eml` or `.mbox`)** | A few minutes, works offline | Date, times, places, distance, duration, ride type, currency, and total paid |
| **Optional Gmail receipts (read-only)** | A few minutes, same day | Same fields as email files, read directly in your tab via Gmail API |

### 1. Uber's data file (default, most complete)

1. Open [Uber's Download your data page](https://myprivacy.uber.com/exploreyourdata/download) and tap **Request**. In the Uber app, find it under Account, Settings, Privacy, Privacy Center.
2. While you wait (usually 1 to 3 days), you can download a local `.ics` calendar reminder straight from Rearview without giving anyone your email.
3. When Uber emails your archive, drop the **`.zip` file directly** onto Rearview (no manual unzipping needed), or drop `Rider/trips_data-0.csv` / `trips_data.csv`.

Rearview unzips and parses inside a local Web Worker so large files never freeze the page. It handles Uber's old Title Case UTC exports, newer `snake_case` local-time exports, kilometer columns, locale comma decimals, fare splits, and cancellation fees, with offline lat/lng timezone lookup.

### 2. Saved receipt email files (`.eml` or `.mbox`, no sign-in)

Want same-day results without signing into Google, or using another mail provider?

- **Apple Mail or Outlook:** Drag your Uber receipt emails into a folder, then drop the `.eml` files onto Rearview.
- **Gmail without OAuth sign-in:** Filter for Uber receipts, apply a label, and export that label with [Google Takeout](https://takeout.google.com/) as an `.mbox` file. Rearview streams `.mbox` archives linearly inside the Web Worker, so large exports stay fast and memory-safe.

### 3. Optional Gmail receipts (direct browser import)

Press **Read my Gmail receipts**, sign into Google, and allow read-only access (`gmail.readonly`). Rearview runs one fixed query for Uber ride receipts (excluding Uber Eats), verifies `@uber.com` sender and `SPF`/`DKIM` headers locally, parses the receipts in your tab, and revokes the access token automatically when the import ends or the tab closes.

![The Gmail panel: "Can't wait for the file? Use your Uber receipts."](docs/images/gmail.jpg)

Receipts do not include GPS coordinates, wait times, or surge multipliers, and work rides sent to a separate corporate inbox will not appear in personal Gmail. Rearview supports Uber receipt layouts from 2013 to 2026 across global currencies and deduplicates tipped receipts automatically.

> **Google OAuth status (Path B default):** Rearview launches publicly with `.zip`/`.csv` and `.eml`/`.mbox` as the default zero-OAuth paths for everyone. While the Google OAuth app remains in **Testing** mode (pending Google's written confirmation of a local-only CASA security assessment waiver), accounts **not** on the test user list are hard-blocked by Google with `Error 403: access_denied` (there is no "Continue" button for unlisted users). Approved test users (up to 100) see Google's "Google hasn't verified this app" warning and can click **Continue**. See [docs/google-verification.md](docs/google-verification.md) for the full review and waiver plan.

## Privacy and security

- **Zero backend:** All unzipping, CSV/MBOX parsing, stats math, and `1080x1920` PNG rendering run inside your browser tab and local Web Worker.
- **Strict CSP and headers:** Production on Cloudflare Pages enforces `app/_headers` with `default-src 'none'`, zero inline `<script>` or `<style>`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS, and `COOP: same-origin-allow-popups`.
- **Self-hosted fonts, zero trackers:** All fonts load from `'self'` (`app/fonts/`). Zero Google Fonts calls, zero analytics, zero ads, zero tracking cookies.
- **No permanent ride storage:** Rides stay in volatile tab memory and vanish on reload, tab close, or **Delete my data**. Interrupted large Gmail syncs may keep a transient local resume checkpoint in IndexedDB (never the OAuth token), cleared automatically on completion or wipe.
- **Share safely:** Street numbers are stripped by default, and you can toggle **Hide place names** and **Hide money** before saving PNGs or exporting stats JSON.

Read the full [Privacy Policy](app/privacy.html), [Terms of Use](app/terms.html), and [Security Policy](SECURITY.md).

## Run it yourself

Rearview uses native ES modules with zero build step and requires **Node.js 20 or newer** for local tooling and tests.

```sh
git clone https://github.com/njarrar/UberYearReview.git
cd UberYearReview

# Optional: download the 5 self-hosted Latin WOFF2 font binaries into app/fonts/
npm run fetch-fonts

# Serve app/ locally at http://127.0.0.1:8000 with production-like CSP headers
npm run serve
```

Open `http://127.0.0.1:8000`. Rearview starts on synthetic sample data (Seattle rides from 2016 to 2026) until you load your own file.

### Tests, benchmarks, and privacy checks

```sh
# Run the full Node unit test suite
npm test

# Run synthetic CSV and MBOX performance benchmarks
npm run bench

# Verify zero committed PII files, zero external font/analytics domains,
# zero RegExp lookbehinds in app/src/, and strict CSP HTML hygiene
npm run check:privacy
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the sanitized fixture policy and pull request rules.

## Google OAuth setup (self-hosting)

The hosted site at `https://rearview.najeeb.net/` uses its own production Google OAuth client ID (authorized strictly for `https://rearview.najeeb.net`). To test Gmail import on localhost or your own domain, create a separate OAuth client:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API**.
2. Open **Google Auth Platform**, set app name `Rearview` and audience **External**, add your Gmail under **Audience** (Test users), and add `https://www.googleapis.com/auth/gmail.readonly` under **Data Access**.
3. Under **Clients**, create a **Web application** client. Add only your dev or host origin under **Authorized JavaScript origins** (for example `http://127.0.0.1:8000` or `http://localhost:8000`, with no trailing slash). Never mix staging or GitHub Pages origins into a production OAuth client.
4. Open the app with `?gclient=YOUR_CLIENT_ID` (non-production override for localhost/self-hosting).

Common errors:
- **`origin_mismatch`:** The page origin does not match the Authorized JavaScript origins list exactly.
- **`access_denied` (403):** The Google app is in Testing mode and your Gmail account is not on the test user list.
- **`disallowed_useragent`:** You opened the link inside an in-app WebView (Instagram, LinkedIn, WhatsApp). Open the page in Safari or Chrome instead.

## Project layout

```text
app/
  index.html              main application (zero inline scripts or styles)
  privacy.html            privacy policy (GDPR/UK GDPR, CCPA/CPRA, Google Limited Use)
  terms.html              terms of use (separate from MIT source license)
  _headers                Cloudflare Pages CSP and security headers
  assets/                 unified rearview mirror logo (.svg, .png) and paper grain tile
  fonts/                  self-hosted @font-face CSS and vendored WOFF2 binaries
  styles/                 tokens.css, shell.css, cards.css, legal.css
  src/
    domain/               pure ES modules: schema, normalize, time, csv, places, stats, sample, receipts/
    services/             zip, checkpoint, gmail, export (1080x1920 PNG, ZIP, ICS, JSON)
    ui/                   controller, cards, dashboard, import drawer, share sheet
    workers/              import.worker.js (off-main-thread ZIP/CSV/MBOX parsing)
tests/                    Node >= 20 unit tests and synthetic benchmarks
scripts/                  fetch-fonts.mjs (build-time local WOFF2 vendoring)
docs/                     google-verification.md and README screenshots
research/                 design and privacy architecture notes
mockup/                   archived v1 single-file prototype (never deployed)
.github/                  CI checks, app/-only deploy workflow, sanitized issue template
```

Deployments via `.github/workflows/deploy.yml` publish `app/` only (never `docs/`, `tests/`, `research/`, or `mockup/`).

## Roadmap and docs

- [PLAN.md](PLAN.md): v2 architecture summary and Phase 2+ roadmap
- [docs/google-verification.md](docs/google-verification.md): Path B launch strategy, Search Console setup, demo video shot list, and written CASA local-only waiver request
- [SECURITY.md](SECURITY.md): threat model, CSP details, OAuth revocation, and private vulnerability disclosure (`rearview@najeeb.net`)
- [CONTRIBUTING.md](CONTRIBUTING.md): sanitized fixture rules and local test workflow

## License

Code is licensed under [MIT](LICENSE). Hosted website access is governed by [app/terms.html](app/terms.html). Contact: `rearview@najeeb.net`.

Rearview is an independent fan project. It is not made by, affiliated with, or endorsed by Uber. "Uber" is a trademark of Uber Technologies, Inc.
