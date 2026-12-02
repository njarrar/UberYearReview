# Rearview: plan for review

Working name: **Rearview**. Your year in rides, made from your own Uber data, with nothing uploaded.

This plan pulls from three research notes in `research/` and the mockup in `mockup/index.html`. Open the mockup in a browser to see the cards and dashboard on sample data. You can also drop in your own trips CSV; it reads it in the tab.

## 1. What we are building

Two views over one data file:

1. **The recap.** A story of 13 cards, 1080 by 1920, made to post on Instagram, TikTok or WhatsApp. Each card is a real object from the road: a mirror, an odometer, a receipt, a license plate, a passport.
2. **The dashboard.** Every ride you ever took, with filters by year or all time: spend, ride count, places, records, and when you ride.

Ground rules:

- All parsing and math run in the browser. No server sees the file.
- Free, no sign-in, no tracking.
- Cards never show street addresses. The passport map draws routes as arcs with no street names or base map.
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

- Email receipts: "Read my Gmail receipts" signs in with Google (read-only, in the tab, token revoked after), or the person drops .eml or .mbox files. Fewer fields (no map points, waits or surge), but it works the same day. Built in the mockup; see `research/04-email-receipts.md`. Public launch needs Google's app review for the Gmail scope.
- Manual: the riders.uber.com trips page only gives one PDF at a time, so we won't build on it.

**Uber Eats** sits in the same zip (`Eats/user_orders-0.csv`). Phase 2: an optional Eats card ("your 2026 in late-night orders").

## 3. The recap

### Design direction (v2): real objects, not slides

The first mockup looked machine made: the same layout on every card (small label, huge number, empty middle, one bold color each). The Flighty recap cards show a better way. Each one is a real object (a passport, a blueprint, a flip board) filled with your own specific details.

So every Rearview card is now a thing you'd find in or around a car:

| # | Object | What it shows (sample numbers) |
|---|---|---|
| 1 | Rearview mirror with a pine tree air freshener | The year in the mirror, your ride count on the freshener, "Rides in mirror are closer than they appear" etched on the glass |
| 2 | Punch card | A hole for every day you rode, laid out by month. 141 rides on 118 days, down 12% from last year |
| 3 | Speedometer and odometer | Your average speed on the needle (14 mph), total miles on the drum (615.3), "That's the drive from LA to San Francisco, 1.6 times" |
| 4 | Split flap board | 44 HRS in flip tiles, then average ride, longest ride, time spent waiting for pickups, days with a ride |
| 5 | Highway exit signs | Top 3 places as green exit signs (EXIT 1: Home, 42 rides), places 4 to 6 on the road below |
| 6 | Departure board | Earliest and latest pickups in amber dot matrix (04:39 to SEA Airport, 02:41 to Home), plus rides by hour as a dot matrix chart |
| 7 | Tape measure | Shortest and longest ride by distance and by time, pinned on two tapes |
| 8 | Paper receipt | Rides, miles, time, average fare, priciest, cheapest, biggest month, TOTAL, barcode, torn edge |
| 9 | Blueprint garage | Line drawings of the ride types you used (UberX sedan, XL SUV, Black, Green), with counts |
| 10 | Lined notes card | "Things we noticed": 5 fun facts in handwriting (see below) |
| 11 | Vanity license plate | Your rider type as a plate: JETSETR, NYT OWL, SAME RTE, UP AT 5 |
| 12 | Service logbook | Lifetime: rides, miles and spend by year, with a "Rider since 2016" stamp |
| 13 | Ride passport | The one to post: your routes drawn as arcs on a map of your city, city stamps, stats, and a passport style code strip |

Design rules we follow (from the Hallmark anti AI design checklist and the Flighty cards):

- **One real object per card.** The object is the layout, so no two cards look alike.
- **Real details over decoration.** Exit tabs, bolt holes, a torn receipt edge, a red tenths digit on the odometer. Each one is something you have seen in real life.
- **Type from the road.** Overpass, drawn from the US highway sign face, for text. A condensed face for plates and flip tiles, a dot matrix face for the board, a mono face for the receipt, and handwriting only on the notes card.
- **No repeated labels.** No small caps label over every number, no gradient blobs, no centered everything, no italic headings.
- **Use your words.** "Corner market" and "Sam's in Bellevue" beat "Destination 4". People can rename places.

### v3: make it play, not just sit there

The v2 page still felt machine made: a row of cards in a scroll box, then a stack of boxed panels. v3 changes how the page behaves.

- **The story plays first.** The top of the page is a phone sized player, the way Instagram shows a story: progress bars, tap the right side to go on, the left to go back, hold to pause. It plays by itself, 6 seconds a card, and stops on the last one.
- **Every object moves the way it does in real life.** The pine tree swings, punch holes pop in day by day, the needle sweeps and the odometer digits roll, the flip tiles flip, exit signs drop in, the board lights up hour by hour, the receipt prints, the blueprint car draws itself, the notes write themselves in, the plate bolts on, the stamps thump. All of it turns off for people who ask their phone for less motion.
- **A guess before the reveal.** Before the ride count, the card asks "How many rides did you take?" with three choices. Guessing wrong is part of the fun, and people share the miss.
- **Cards laid out like prints on a table.** All 13 sit in a loose pile, tilted, some with tape. Tap one to play it in the player. The privacy switches sit right next to them.
- **Paper feels like paper.** A light grain on the punch card, receipt, notes, logbook and passport.
- **Fewer boxes.** The dashboard drops its panels for plain rules and big numbers. Short handwritten notes point at what to do.
- **Light page, not a dark app.** The page is printed paper with black ink and one taxi yellow. The top of the page is a yellow poster, buttons look like stickers with a hard ink edge, and yellow works as a highlighter on key words and numbers. Dark stays only inside the cards that are dark in real life (mirror, dashboard gauges, the departure board).

### v7: get people to their own rides

A first visit has no file, and Uber takes 1 to 3 days to send one. v6 hid that step at the very bottom of an 8,800 px phone page, behind three "Use my rides" buttons that only scrolled down. v7 fixes the path:

- **Start the wait on the first screen.** The hero offers "Add my Uber file" (opens the file picker) and a real link to Uber's Download your data page, with "It takes 1 to 3 days, so start now." Step 1 in the guide is a link too, not code you can't tap.
- **One action, always in reach.** The top bar sticks and holds "Add my file". You can drop the file anywhere on the page, not just in the box at the bottom.
- **Say when the numbers are made up.** A "Sample rides" tag sits on the player, and the dashboard says "Made-up rides. Add yours" until you load a file. Loading one shows a short note and starts your story.
- **On a phone, the story comes first.** The player sits right under the headline, and the 13 cards move from a seven-screen pile into one row you swipe. The phone page is 21% shorter.
- **A native year picker.** The year pills under the player were cut off at the edge. A native select replaces them there, and on the phone dashboard, where it sticks to the top so you always know which year you are looking at.
- **Year by year.** A new panel at the top of the dashboard compares every year side by side: a bar chart you can switch between rides, spend, miles, hours, per ride and days with a ride, plus a table with each year's change from the year before and an All time total. Tap a year to see that year across the page. The All time view stays in the year picker.
- **Thumb-sized controls.** Switches, pickers and buttons are at least 44 px tall.

### Can we show the car make and model?

No. We checked: Uber's data export lists the **ride type** (UberX, Comfort, UberXL, Black, Green) but not the car's make, model or plate. Uber's help pages say the app shows the car only during the ride, and we found no source that says receipts or the export keep it. So the garage card draws a car shape per ride type, and says plainly that Uber's file does not name the car. If a later export or receipt adds it, the card can show real models.

### Fun facts ("Things we noticed")

Each one only shows if the data supports it. The newer export adds wait time, surge and airport fields, so it unlocks more facts.

| Fact | Needs |
|---|---|
| "You spent 11 h 51 min waiting for drivers to show up. About 5 minutes each time." | `request_to_begin_duration_seconds`, or request time and pickup time |
| "You took a ride on New Year's Eve and Halloween." (no holiday rides in the 2026 sample) | Pickup date |
| "Your longest break: 7 days with no rides, from Apr 19 to Apr 25." | Pickup date |
| "29 rides cost extra because of busy times. The worst was 1.8x." | `surge_multiplier` (new export only) |
| "10 rides were shorter than a mile. You could have walked those." | Distance |
| "1 ride started on one day and ended on the next." | Pickup and drop-off time |
| "A mile cost you $6.01 in 2016 and $7.71 in 2026." | Fare and distance across years |
| "Your busiest day was Jan 19, 2026, with 3 rides." | Pickup date |

More to try later: rides in the rain (needs a weather lookup, so it would break the "nothing leaves your browser" rule unless we ship a small offline table), your most loyal hour, a "guess the number" quiz before the reveal.

### Ideas from the research we keep

See `research/02-shareable-recap-design.md`.

- **End on something to post.** The passport is the poster. The license plate is the rider type, which Duolingo said "significantly increased share rates".
- **Relatable units.** Miles turn into city to city drives, hours into movies.
- **Only show a comparison when it flatters.** "Up 20% from last year" shows; a drop can say "a calmer year" instead.

Rider types (8, each with a plain rule, each with a plate):

| Type | Plate | Rule |
|---|---|---|
| Night Owl | NYT OWL | Over 22% of rides start 10 PM to 4 AM |
| Early Bird | UP AT 5 | Over 12% start 4 AM to 7 AM |
| Jet Setter | JETSETR | 8 or more airport rides |
| Creature of Habit | SAME RTE | One route is over 25% of rides |
| City Explorer | XPLORER | 14 or more distinct places |
| Weekend Warrior | FRI SAT | Over half of rides on Fri, Sat or Sun |
| Road Tripper | LONG WAY | Average ride over 12 miles |
| Steady Rider | STEADY | None of the above |

**Lifetime view.** The logbook card covers every year. Picking "All time" on the dashboard gives the same records and charts across your whole history.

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

**Things we noticed:** the same fun facts as the notes card, for whatever year or range you pick.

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
2. Do the 13 objects feel right? Any card to cut, swap or add?
3. Should we include Uber Eats in phase 1?
4. Do you want a public site, or a tool just for you first?
5. Can you request your own Uber export now? A real file in hand is the best test, since some details (new time format, split files) are still unconfirmed.

## Files

- `mockup/index.html`: the mockup. Open in any browser. Sample data, plus a real CSV import.
- `research/01-getting-uber-data.md`: export, API status, fallbacks, column lists, traps.
- `research/02-shareable-recap-design.md`: what makes Wrapped style recaps work and spread.
- `research/03-privacy-first-tech.md`: in-browser parsing, storage, places, hosting, trust.
