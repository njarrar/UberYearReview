# Rearview: plan for review

Working name: **Rearview**. Your year in rides, made from your own Uber data, with nothing uploaded.

This plan pulls from three research notes in `research/` and the mockup in `mockup/index.html`. Open the mockup in a browser to see the cards and dashboard on sample data. You can also drop in your own trips CSV; it reads it in the tab.

## 1. What we are building

Two views over one data file:

1. **The recap.** A story of 12 cards, 1080 by 1920, made to post on Instagram, TikTok or WhatsApp. One for the last year, and one lifetime card.
2. **The dashboard.** Every ride you ever took, with filters by year or all time: spend, ride count, places, records, and when you ride.

Ground rules:

- All parsing and math run in the browser. No server sees the file.
- Free, no sign-in, no tracking.
- Cards never show street addresses, maps or exact times unless you choose to.
- Not made by or linked to Uber. No Uber logo or brand colors.

Worth knowing: Uber shipped its own rider recap, "YOUBER 2025", in the US on Dec 15, 2025. It is US only, covers one year, lives in the app, and has no dashboard or lifetime view. Rearview's edge is the lifetime view, the full dashboard, records, and working for any country.

## 2. How people get their data

Uber's public Riders API is closed to us. The history endpoint still shows in old docs, but access now needs business approval from Uber, and it never returned places. So we use the data export every rider can ask for. See `research/01-getting-uber-data.md`.

**Main path: Uber's "Download your data"**

1. Go to `myprivacy.uber.com/exploreyourdata/download` (or in the app: Account, Settings, Privacy, Privacy Center) and tap Request.
2. Uber emails a link, most often in 1 to 3 days.
3. Download the zip and drop it on Rearview. We find `Uber Data/Rider/trips_data-0.csv` (or `trips_data.csv` in older exports) inside it.

While they wait, we show a countdown page with a "remind me" option that only saves to their own calendar (an .ics file). No email capture.

**Two file layouts to support**

| | Old export (to about 2021) | New export |
|---|---|---|
| Times | UTC: `Begin Trip Time` | Local and UTC: `begintrip_timestamp_local`, plus `timezone` |
| Places | `Begin Trip Address`, `Dropoff Lat/Lng` | `begintrip_address`, `dropoff_lat/lng` |
| Distance | `Distance (miles)` | `trip_distance_miles` |
| Duration | Dropoff minus begin | `trip_duration_seconds` |
| Money | `Fare Amount`, `Fare Currency` | `fare_amount`, `currency_code`, plus fare parts |
| Status | `COMPLETED`, `CANCELED` | `completed`, `rider_canceled`, `is_completed` |

The parser matches headers through an alias table, and shows a "match your columns" screen if it is unsure. The mockup's parser already reads both.

**Traps we handle**

- Old exports have UTC times with no time zone. We work out the zone from the trip's lat/lng (offline lookup), so "earliest ride" means local time.
- Canceled rows stay in the file, with `1970-01-01` times in old exports. We count them apart and add any cancel fee to spend.
- Each ride has its own currency. We total per currency and show the main one, with a note.
- Product names drift (`uberX`, `UberX`). We clean them.
- We drop `card_number` the moment we read the file.

**Fallbacks**, if someone can't or won't request the export:

- Email receipts: a guided Gmail search (`from:noreply@uber.com subject:"trip with Uber"`) and a paste or .eml drop. Fewer fields, but it works the same day. Phase 2.
- Manual: the riders.uber.com trips page only gives one PDF at a time, so we won't build on it.

**Uber Eats** sits in the same zip (`Eats/user_orders-0.csv`). Phase 2: an optional Eats card ("your 2026 in late-night orders").

## 3. The recap

Twelve cards, shown in this order so it builds to the reveal. The mockup has all twelve.

| # | Card | Example |
|---|---|---|
| 1 | Intro | "2026 in the back seat." |
| 2 | Rides | 137 rides. One every 2.5 days. Down 14% from 2025. |
| 3 | Distance | An odometer reading 0571.4 miles. "That's 1.5x LA to San Francisco." |
| 4 | Time | 44 hours. "Enough to watch 22 movies." |
| 5 | Top 5 places | Home 51, Office 30, Sam's in Bellevue 7 ... |
| 6 | Around the clock | A 24 hour radial chart, earliest pickup 5:02 AM, latest 2:30 AM |
| 7 | Extremes | Shortest 0.4 mi ("you could have walked"), longest 22.8 mi, quickest 6 min, slowest 98 min |
| 8 | Money | $4,245 total, $31 per ride, priciest $166 |
| 9 | Rhythm | Favorite day, busiest month, longest streak, busiest single day |
| 10 | Rider type | "You are a Jet Setter." Plus one or two "also a bit of a" types |
| 11 | Lifetime | Since 2016: 1,123 rides, a bar per year, total miles and spend |
| 12 | One-card summary | The poster: rides, miles, hours, spend, top spot, type |

Ideas from the research we keep (`research/02-shareable-recap-design.md`):

- **One big number per card, one color per card.** Bold type beats charts when people share.
- **End on a rider type.** Duolingo said adding learner types "significantly increased share rates". Spotify, YouTube Music and Reddit do the same.
- **Relatable units.** Miles turn into city to city drives, hours into movies.
- **Only show a comparison when it flatters.** "Up 20% from last year" shows; a drop can say "a calmer year" instead.

Rider types (first draft, 8 of them, each with a plain rule):

| Type | Rule |
|---|---|
| Night Owl | Over 22% of rides start 10 PM to 4 AM |
| Early Bird | Over 12% start 4 AM to 7 AM |
| Jet Setter | 8 or more airport rides |
| Creature of Habit | One route is over 25% of rides |
| City Explorer | 14 or more distinct places |
| Weekend Warrior | Over half of rides on Fri, Sat or Sun |
| Road Tripper | Average ride over 12 miles (to add) |
| Steady Rider | None of the above |

Later ideas: a "guess your number" quiz card before the reveal, a "rides in other cities" card, a "most loyal driver hour" card, sound and motion between cards.

**Lifetime view.** The same twelve cards with "all time" as the scope, plus a year by year bar chart, your first ride ever, and "most rides in one year".

## 4. The dashboard

Filter row on top: each year, and All time.

**Headline numbers:** rides, spend, miles, hours, average fare, canceled. Each shows change against the year before.

**Charts:**

- Spend by month (or by year in All time).
- Rides by hour of pickup.
- Weekday by hour grid (when you ride).
- Ride types share.

**Records table**, each with date and route:

| Record | How we pick it |
|---|---|
| Shortest and longest by distance | Rides with distance over 0 |
| Shortest and longest by time | Rides with duration over 0 |
| Earliest pickup | Smallest clock time, with the day starting at 4 AM |
| Latest pickup | Largest clock time on that same 4 AM day |
| Priciest and cheapest | Main currency only, fare over 0 |
| Most per mile | Rides of 0.5 mi or more |
| Fastest average speed | Rides of 3 min or more |
| First ride, most recent ride | By time |

We start the day at 4 AM so a 1:30 AM ride home counts as "latest", not "earliest". The dashboard says so.

**Places:**

- Top destinations and top routes, with rides, spend and average miles.
- Common places come from grouping drop-off points about 150 m apart (geohash, then a small cluster pass). We name a group by its most common street address.
- You can rename any place ("Home", "Office", "Mom's"). Names stay on your device.
- Map view is phase 2, without third-party map tiles, since those requests reveal where you are looking. See `research/03-privacy-first-tech.md`.

**Rhythm:** favorite weekday, busiest month, busiest single day, longest streak of days in a row, days with a ride, cities visited.

## 5. Data import and export

1. Drop the zip (or the CSV). A worker thread unzips (fflate) and parses (PapaParse), so big files do not freeze the page.
2. Check columns, clean rows, drop `card_number`.
3. Save the cleaned trips in IndexedDB (Dexie), so returning visits open right away. We ask the browser to keep it (`navigator.storage.persist()`).
4. **Export**: one versioned JSON file of cleaned trips plus your place names. Load it on another device to pick up where you left off. A CSV export of the cleaned table, for spreadsheets.
5. **Delete my data**: one button that wipes the database, saved settings and caches, then confirms on screen.

## 6. Sharing

- A share button on every card, plus "save all cards".
- We draw each card to a 1080 by 1920 PNG with Canvas in the browser, before the tap, so the share call is instant.
- Phone: `navigator.share({ files })` opens the system share sheet with the image, so Instagram, WhatsApp, Snapchat and the rest show up. We pass only the file, no text or link, since some apps drop files when text is attached.
- Desktop or no share support: the PNG downloads. "All cards" gives a zip.
- Instagram's own `instagram-stories://` link needs a native app and a Facebook app ID, so a web page can't use it. The share sheet is the path.
- Safe zones: keep about 250 px clear at the top and 340 px at the bottom of the 1920 px card, where Instagram puts its own buttons. The mockup has a "show safe zones" switch.
- Before posting: "hide place names" (shows "Spot 1") and "hide money". Both work in the mockup. Also a "skip this card" option.
- The only thing that ever leaves your device is the image, and only when you tap share.

Open question: no source confirms that an image shared from iPhone Safari lands in Instagram Stories rather than a feed post. We test on a real iPhone in week 1.

## 7. Privacy and trust

- Static site with a strict Content Security Policy (`connect-src 'self'`), so the page can't send data anywhere even by mistake.
- No analytics, no cookies, no fonts or scripts from other hosts.
- Works offline once loaded (PWA). Our "prove it" tip: load the page, turn on airplane mode, then drop your file.
- Open source, with builds anyone can repeat, so people can check the code we serve matches the repo.
- A short privacy page in plain words.

## 8. Tech stack

From `research/03-privacy-first-tech.md`:

| Part | Pick |
|---|---|
| App | Vite, Svelte 5, TypeScript, built as static files |
| Import | Web worker with Comlink, fflate (unzip), PapaParse (CSV), Zod (checks) |
| Storage | Dexie on IndexedDB |
| Charts | Observable Plot |
| Cards | Svelte components, drawn to Canvas for PNG |
| Places | Geohash grouping plus a small cluster pass; offline city lookup |
| Hosting | Cloudflare Pages with a `_headers` CSP; PWA plugin for offline |

React is a fine swap if we prefer it. GitHub Pages works but can only set the CSP through a meta tag, which is weaker.

## 9. Phases

| Phase | Scope |
|---|---|
| 0, now | Research, this plan, the mockup |
| 1, MVP | Zip import, both file layouts, 12 recap cards, dashboard, PNG share, export and delete |
| 2 | Place names and clusters, lifetime story, Uber Eats card, email receipt import |
| 3 | Map view with local tiles, motion and sound, quiz card, more languages |

## 10. Open questions for you

1. Name: keep "Rearview", or something else?
2. Is the 12-card order right? Anything to cut or add?
3. Should we include Uber Eats in phase 1?
4. Do you want a public site, or a tool just for you first?
5. Can you request your own Uber export now? A real file in hand is the best test, since some details (new time format, split files) are still unconfirmed.

## Files

- `mockup/index.html`: the mockup. Open in any browser. Sample data, plus a real CSV import.
- `research/01-getting-uber-data.md`: export, API status, fallbacks, column lists, traps.
- `research/02-shareable-recap-design.md`: what makes Wrapped style recaps work and spread.
- `research/03-privacy-first-tech.md`: in-browser parsing, storage, places, hosting, trust.
