# Rearview

**Your year in the back seat.** Rearview turns your own Uber ride history into 13 story cards you can post, and a dashboard of every ride you ever took. It all runs in your browser tab. Nothing gets uploaded, there is no account, and there is no server that could see your rides.

**Try it:** https://rearview.najeeb.net/rearview/

![Rearview home page: the headline "Your year in the back seat" next to the first recap card](docs/images/hero.jpg)

Rearview is a fan project. It is not made by, linked to, or endorsed by Uber.

The page opens on sample rides (made-up trips in Seattle, 2016 to 2026), so you can see every card and chart before you add your own. All screenshots here use that sample data.

---

## Contents

- [What you get](#what-you-get)
- [Bring your rides](#bring-your-rides)
- [Money and distance](#money-and-distance)
- [Privacy](#privacy)
- [Run it yourself](#run-it-yourself)
- [Google setup](#google-setup)
- [Google review](#google-review)
- [Project layout](#project-layout)
- [Contact](#contact)

## What you get

### The story

Pick a year and Rearview plays it as 13 cards, like a story on Instagram. Tap the sides to skip, hold to pause, or use the arrow keys and space bar. When you load your own rides, the second card asks you to guess how many rides you took before it shows the real number (you can skip the guess).

### The 13 cards

Each card is a real object from a car ride:

| # | Card | What it shows |
|---|---|---|
| 1 | The mirror | Rides for the year on an air freshener hanging from the mirror, with miles, hours and places |
| 2 | Ride card | A punch card with a hole for every day you rode |
| 3 | The meter | An odometer with your distance, average speed, and a road trip it would match |
| 4 | Time in the back seat | A split-flap board with hours, average and longest ride, and time spent waiting for pickups |
| 5 | Where you went | Highway exit signs for your top places |
| 6 | First and last pickups | A departure board with your earliest and latest pickups and rides by hour |
| 7 | Shortest and longest | Tape measures for your shortest and longest rides, by distance and by time |
| 8 | The receipt | A till receipt for the year: rides, miles, time, priciest and cheapest ride, total spent |
| 9 | The garage | A blueprint of your ride types (UberX, Comfort, Black and so on) |
| 10 | Things we noticed | Notes on a notepad: wait times, your longest break, surge pricing |
| 11 | Your rider type | A license plate with a rider type, such as Jet Setter or City Explorer |
| 12 | Lifetime | A logbook with every year since your first ride |
| 13 | Ride passport | A passport page with the cities you rode in |

![All 13 recap cards laid out on a table](docs/images/pile.jpg)

### Save and share

Click any card to open it big. Step through the others with the arrows, then:

- **Hide place names** (they become Spot 1, Spot 2) or **hide money** before you share. Street numbers are always hidden.
- **Name your top places**, such as Home, Office or Gym. The names last only for this visit.
- **Show Instagram Story safe zones** to see where Instagram's own buttons will sit on top of the card.
- **Share card** sends the picture to an app through your device's share menu, where the browser has one (phones, Safari, Edge, Chrome on Windows). On a phone that menu includes Instagram stories.
- **Download PNG** saves a 1080 by 1920 picture. **Copy image** puts it on your clipboard.
- **Post it on** Instagram, X, Facebook, LinkedIn, WhatsApp Web or Threads. Each button copies or saves the picture and opens the site, so you paste it into a new post.
- **Save all 13 (.zip)** on the main page gives you every card in one zip.

The pictures are made in the tab. Nothing is uploaded. No website can post to an Instagram story for you, so on a computer the card has to reach your phone first (AirDrop works on a Mac).

![The share pop-up: a card preview with privacy switches, place names, and buttons to share, download, copy or post](docs/images/share.jpg)

### The dashboard

Pick one year or all time. You get:

- **Totals:** rides, money spent, distance, hours and cost per ride, each against the same point in the year before.
- **Year by year:** a chart and table of every year, by rides, spend, distance, hours, cost per ride or active days.
- **Spend by month** and **rides by hour of pickup.**
- **When you ride:** a grid of weekday by hour.
- **Records:** shortest and longest, cheapest and priciest, earliest and latest pickup, first and last ride, cost per mile, fastest ride.
- **Top places, top routes, ride types,** and your **rhythm**: favorite day, busiest month, longest streak, cities, rider type and canceled rides.

Hover, tap or focus any bar or square to see the exact number.

![The dashboard: totals for 2026, and a year-by-year chart and table](docs/images/dashboard.jpg)

### On a phone

On a phone the story comes first, and the 13 cards sit in a row you swipe. The share pop-up works the same way and uses the phone's own share menu.

<img src="docs/images/phone.jpg" alt="Rearview on a phone: the story player, and the share pop-up for one card" width="600">

## Bring your rides

Press **Use my rides** (top right, or under the headline) to open the import panel. There are three ways in:

| Way | How long | What you get |
|---|---|---|
| **Uber's data file** (.zip or .csv) | 1 to 3 days for Uber to send it | Everything, including map points, wait times, surge and canceled rides, for every year of your account |
| **Your Gmail receipts** | About 2 minutes | Day, times, places, distance, time in the car, ride type and total paid |
| **Saved receipt emails** (.eml or .mbox) | A few minutes | Same as Gmail, from any mail app |

You can also drop any of these files anywhere on the page. Tick **Merge with currently loaded rides** to add a second source to the first (for example, your Uber file plus recent receipts) instead of replacing it.

![The import panel with the three ways to bring in your rides](docs/images/import.jpg)

### 1. Uber's data file (most complete)

1. Open [Uber's Download your data page](https://myprivacy.uber.com/exploreyourdata/download) and tap **Request**. In the Uber app it sits under Account, Settings, Privacy, Privacy Center.
2. Uber emails you when the file is ready, most often in 1 to 3 days. The **48h reminder (.ics)** button adds a calendar reminder so you don't forget to come back.
3. Drop the whole zip on the page, or press **Choose file**. You can also drop just the trips file from the `Rider` folder: `rider_lifetime_trips-0.csv` in new downloads, `trips_data-0.csv` in older ones.

Rearview reads the zip in the browser and finds the trips file itself. It reads every CSV layout Uber has used: the old Title Case one with UTC times, the snake_case one with local times, and the lifetime file. It skips canceled rides when it counts and copes with missing columns. Big files are read off the main thread, so the page stays quick.

**Older rides have less.** Uber's file has no price or distance for rides before about 2019, so those years count rides and hours but not money or distance.

### 2. Your Gmail receipts (fastest)

Uber emails a receipt after every ride. Press **Continue with Google**, pick your Google account, and allow read-only access. The tab searches only for Uber ride receipts, reads them in the tab, and gives the access back to Google as soon as it's done. A small bar at the top shows the progress, and **Stop** ends it at any time.

If an import stops part way (you closed the tab, or lost your connection), the import panel offers **Resume paused Gmail import** and picks up where it left off.

Google shows the scope as "View your email messages and settings" because it has no Uber-only option. The import panel says this in plain words before you sign in.

Receipts have no map points, wait times or surge, so a few cards show less. Business rides whose receipts go to a work address will be missing. Rearview reads every receipt layout Uber has used from 2013 to 2026, in any currency, and counts a tipped ride once.

> The Google app is in Testing for now, so only Gmail accounts on its test user list can sign in. Google shows "Google hasn't verified this app"; press **Continue**. See [Google review](#google-review) for opening it to everyone.

If you open Rearview inside Instagram, TikTok or another app's built-in browser, Google sign-in won't work there. The page shows a banner with a **Copy link** button so you can open it in Safari or Chrome.

### 3. Saved receipt emails

Not on Gmail, or don't want to sign in? Save the receipts as files and drop them on the page:

- **Apple Mail or Outlook:** drag the receipt emails out to a folder, then drop the .eml files.
- **Gmail without signing in here:** press **Copy Gmail search filter** in the import panel and paste it into Gmail's search box to find your receipts. Open one and press ⋮ then **Download message**, or put them all under one label and export that label with [Google Takeout](https://takeout.google.com/) as an .mbox file. Rearview reads the .mbox in pieces, so a large export is fine.

## Money and distance

**Money is in US dollars.** Uber's lifetime file gives each fare in US dollars as Uber worked it out on the day, and Rearview uses that. Where a file has only the local price, Rearview divides by that year's average rate from a small table in the page (pegged rates for AED, SAR, QAR, JOD, BHD, OMR, HKD and KWD). Rates for 2025 and 2026 are rough. A note above the dashboard says which way the fares were converted. So rides in many currencies add up to one total.

**Miles or km.** The switch at the top changes every distance on the page and on the saved cards. It starts on miles if your browser says US, UK, Liberia or Myanmar, and on km everywhere else. It remembers your pick.

## Privacy

- All reading and math happens in your browser tab. Rearview has no back end and no database.
- Your rides live in the tab's memory and are gone when you close it or press **Clear my data**.
- The browser keeps only two things: your miles or km choice, and, if a Gmail import stops part way, the rides read so far. That second copy is deleted when the import ends, after 48 hours, or when you press **Clear my data**.
- Google's sign-in script loads only when you point at, focus or click a Gmail button. Visitors who never touch Gmail never load anything from Google.
- Gmail access is read-only, used for one search, kept only in memory, and revoked when the import ends. Rearview never sends, changes or deletes mail.
- No analytics, no tracking, no ads, no cookies. Fonts and scripts are served from the site itself, and a strict Content Security Policy blocks everything else.
- Want proof? Load the page, turn on airplane mode, and drop your Uber file. Every card, chart and PNG still works.
- **Save stats JSON** lets you keep a copy of your totals as a file on your own device.

Full details: [privacy policy](app/privacy.html) and [terms](app/terms.html).

## Run it yourself

There's nothing to build. The app is plain HTML, CSS and JavaScript modules in `app/`, with no runtime packages. You need Node 20 or later for the dev server and tests.

```sh
git clone https://github.com/njarrar/UberYearReview.git
cd UberYearReview
npm run serve
```

Open http://127.0.0.1:8000. The dev server sends the same security headers as `app/_headers`. Any static server pointed at `app/` works too, but the page needs http or https: browsers don't load JavaScript modules from a file opened straight from disk.

### Tests

```sh
npm test               # parsing, money, stats, zip and security tests
npm run check:privacy  # no trackers, no outside fonts or scripts, no inline scripts or styles
npm run bench          # speed checks on big files
```

The same checks run on every pull request (`.github/workflows/ci.yml`). The test receipts in `tests/fixtures.js` copy the structure of real ones with made-up details, and the checks block any .csv, .zip, .eml or .mbox file from being committed.

## Google setup

The live page has its Google client ID built in, so the Gmail button just works there. To host Rearview somewhere else, make your own:

1. In [Google Cloud Console](https://console.cloud.google.com/), make a project and enable the **Gmail API** (APIs & Services, Library).
2. **Google Auth Platform**, **Get started**: app name `Rearview`, audience **External**. Under **Audience**, add your Gmail as a test user. Under **Data Access**, add `https://www.googleapis.com/auth/gmail.readonly`.
3. **Clients**, **Create client**, type **Web application**. Under **Authorized JavaScript origins**, add your site's origin (for example `http://localhost:8000` or `https://example.com`, no path, no slash at the end). Copy the Client ID.
4. Set `PROD_CLIENT_ID` in `app/src/services/gmail.js`. On localhost you can also open the page with `?gclient=YOUR_CLIENT_ID` to try another client without editing the file.

The client ID is not a secret, so it's safe in the page.

If it fails: **origin_mismatch** means the origin doesn't match the page's address exactly (a new origin can take a few minutes to start working). **access_denied** means your Gmail isn't a test user. If nothing pops up, allow pop-ups for the page.

## Google review

`gmail.readonly` is a restricted scope, so Google must review the app before anyone outside the test list can sign in. The site now runs at its final address, https://rearview.najeeb.net/rearview/, so the review can go in. Everything it needs is ready:

- [docs/google-verification.md](docs/google-verification.md): step-by-step, with the branding fields, ready-to-paste answers on why the scope is needed, a demo video shot list, how to submit, and a message asking Google to confirm the security assessment doesn't apply (Rearview has no server).
- `app/privacy.html`, `app/terms.html`, `app/assets/logo.png`: the privacy policy (with Google's Limited Use wording), terms and 120 by 120 logo.

## Project layout

```
app/                    everything the site serves
  index.html            the page
  privacy.html, terms.html
  _headers              security headers for hosts that read this file
  src/main.js           wires the page together
  src/domain/           reading CSVs and receipts, money, time zones, places, stats, sample rides
  src/services/         zip reader, Gmail import, saved Gmail progress, card pictures and downloads
  src/workers/          reads big files off the main thread
  src/ui/               cards, dashboard, charts, story player, import panel, share pop-up
  styles/               page and card styles
  fonts/, assets/       self-hosted fonts (SIL Open Font License) and the logo
tests/                  Node tests and speed checks
scripts/fetch-fonts.mjs refreshes the font files
docs/
  google-verification.md   getting through Google's review
  images/                  screenshots for this file
research/               notes on Uber data, sharing, privacy and receipts
PLAN.md                 the plan for the full app
```

The live site is the Cloudflare Pages project `rearview`. On each push to `main` it copies `app/` into a `rearview/` folder and serves it at https://rearview.najeeb.net/rearview/; the bare https://rearview.najeeb.net/ sends you there. Pull requests get a preview link. The old GitHub Pages copy at https://njarrar.github.io/UberYearReview/ comes from the `gh-pages` branch. The deploy workflow in `.github/workflows/deploy.yml` runs only when started by hand.

## What's next

- Submit for Google review so anyone can use the Gmail import.
- Uber Eats as an optional card, receipts in more languages, and joining the Uber file with recent receipts by trip ID.

See [PLAN.md](PLAN.md) for the full plan.

## Contact

Questions, bugs or privacy requests: njarrar+rearview@gmail.com, or [open an issue](https://github.com/njarrar/UberYearReview/issues). Security reports: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Not made by or linked to Uber. "Uber" is a trademark of Uber Technologies, Inc.
