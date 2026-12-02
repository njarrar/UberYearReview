# Rearview

**Your year in the back seat.** Rearview turns your own Uber ride history into a story of 13 cards you can post, and a dashboard of every ride you ever took. It all runs in your browser. Nothing gets uploaded, there is no account, and there is no server that could see your rides.

**Try it:** https://njarrar.github.io/UberYearReview/ (moving to https://najeeb.net/rearview/)

![Rearview home page: the headline "Your year in the back seat" next to a recap card](docs/images/hero.jpg)

Rearview is a fan project. It is not made by, linked to, or endorsed by Uber.

---

## What you get

**The recap.** 13 story cards, each sized 1080 by 1920 for Instagram, TikTok or WhatsApp. Each card is a real object from a ride: a rearview mirror, a punch card with a hole for every day you rode, an odometer, a split-flap board, highway exit signs for your top places, a departure board for your earliest and latest pickups, a tape measure, a receipt, a license plate and a passport. Tap the sides to skip, hold to pause. Hide place names or money before you share.

**Save and share.** Click any card to see it big, and step through the others with the arrows. From there you can save it as a 1080 by 1920 PNG, copy it, or share it. Where the browser has a share menu for files (phones, Safari, Edge, Chrome on Windows), Share sends the picture straight to an app, and on a phone that menu includes Instagram stories. Elsewhere each site button copies or saves the picture and opens the site: Instagram, X, Facebook, LinkedIn, WhatsApp Web or Threads. No website can post to an Instagram story for you, so on a computer the card has to reach your phone first (AirDrop works on a Mac). **Save all 13** gives you one zip. The pictures are made in the tab; nothing is uploaded.

![The 13 recap cards laid out on a table](docs/images/pile.jpg)

**Miles or km.** One switch changes every distance on the page and on the saved cards. It starts on km unless your browser says US or UK, and it remembers your pick.

**The dashboard.** Pick a year or all time. Rides, spend, miles, hours and cost per ride, each against the year before. A year-by-year chart and table, top places and routes, rides by hour and weekday, ride types, records and fun facts.

![The dashboard: totals for 2026 and a year-by-year chart](docs/images/dashboard.jpg)

On a phone, the story comes first and the cards sit in a row you swipe.

<img src="docs/images/phone.jpg" alt="Rearview on a phone" width="300">

## Three ways to bring your rides

| Way | How long | What you get |
|---|---|---|
| **Uber's data file** | 1 to 3 days for Uber to send it | Everything, including map points, wait times and surge |
| **Your Gmail receipts** | A few minutes, same day | Day, times, places, distance, time in the car, ride type, total paid |
| **Receipt email files** (.eml or .mbox) | A few minutes | Same as Gmail, with any mail app |

### 1. Uber's data file (most complete)

1. Open [Uber's Download your data page](https://myprivacy.uber.com/exploreyourdata/download) and tap **Request**. In the app it sits under Account, Settings, Privacy, Privacy Center.
2. Uber emails you when the file is ready, most often in 1 to 3 days.
3. Drop the whole zip on the page, or press **Add my file**. You can also drop just the trips file from the `Rider` folder: `rider_lifetime_trips-0.csv` in new downloads, `trips_data-0.csv` in older ones.

Rearview reads every CSV layout Uber has used: the old Title Case one with UTC times, the snake_case one with local times, and the lifetime file, which has no single fare column. It skips canceled rides and copes with missing columns. Uber's file has no price or distance for rides before about 2019, so those years count rides and hours but not money.

**Money is in US dollars.** The lifetime file gives each fare in US dollars as Uber worked it out on the day, and Rearview uses that. Where a file has only the local price, Rearview divides by that year's average rate, from a small table in the page (pegged rates for AED, SAR, QAR, JOD, BHD, OMR, HKD and KWD). Rates for 2025 and 2026 are rough. The page says which way each fare was converted.

### 2. Your Gmail receipts (fastest)

Uber emails a receipt after every ride. Press **Read my Gmail receipts**, pick your Google account, and allow read-only access. The page searches for Uber ride receipts only, reads them in the tab, and gives the access back to Google when it's done. You can follow the progress in the top bar.

![The Gmail panel: "Can't wait for the file? Use your Uber receipts."](docs/images/gmail.jpg)

Receipts have no map points, wait times or surge, so a few cards show less. Business rides whose receipts go to a work address will be missing. Rearview reads every receipt layout Uber has used from 2013 to 2026, in any currency, and counts a tipped ride once.

> While the Google app is in Testing, only Gmail accounts on its test user list can sign in. Google shows "Google hasn't verified this app"; press **Continue**. See [Google review](#google-review) for opening it to everyone.

### 3. Receipt email files

Not on Gmail, or don't want to sign in? Save the receipts as files and drop them on the page:

- **Apple Mail or Outlook:** drag the receipt emails out to a folder, then drop the .eml files.
- **Gmail without signing in here:** open a receipt, then press ⋮ and **Download message**. For many at once, put the receipts under one label and export that label with [Google Takeout](https://takeout.google.com/) as an .mbox file. Rearview reads the .mbox in pieces, so a large export is fine.

## Privacy

- All reading and math happens in your browser tab. Rearview has no back end and no database.
- Your rides live in the tab's memory and are gone when you close it or press **Clear my data**. The only thing kept in the browser is your miles or km choice. If a Gmail import stops part way, the rides read so far are kept in the browser so you can pick up where you left off; that copy is deleted when the import ends, after 48 hours, or when you press **Clear my data**.
- Google's sign-in script loads only when you point at or click a Gmail button. Gmail access is read-only, used for one search, kept only in memory, and revoked when the import ends. Rearview never sends, changes or deletes mail.
- No analytics, no tracking, no ads.
- You can hide place names and money on the cards before you share them, and street numbers are hidden by default.

Full details: [privacy policy](app/privacy.html) and [terms](app/terms.html).

## Run it yourself

There's nothing to build. The app is plain HTML, CSS and JavaScript modules in `app/`, with no runtime packages. You need Node 20 or later for the dev server and tests.

```sh
git clone https://github.com/njarrar/UberYearReview.git
cd UberYearReview
npm run serve
```

Open http://127.0.0.1:8000. The dev server sends the same security headers as `app/_headers`. The page starts on sample data until you add your own. Any static server pointed at `app/` works too, but the page needs http or https: browsers don't load JavaScript modules from a file opened straight from disk.

### Tests

```sh
npm test               # parsing, money, stats, zip and security tests
npm run check:privacy  # no trackers, no outside fonts or scripts, no inline scripts
npm run bench          # speed checks on big files
```

The test receipts in `tests/fixtures.js` copy the structure of real ones with made-up details.

## Google setup

The live page has its Google client ID built in, so the Gmail button just works there. To host Rearview somewhere else, make your own:

1. In [Google Cloud Console](https://console.cloud.google.com/), make a project and enable the **Gmail API** (APIs & Services, Library).
2. **Google Auth Platform**, **Get started**: app name `Rearview`, audience **External**. Under **Audience**, add your Gmail as a test user. Under **Data Access**, add `https://www.googleapis.com/auth/gmail.readonly`.
3. **Clients**, **Create client**, type **Web application**. Under **Authorized JavaScript origins**, add your site's origin (for example `http://localhost:8000` or `https://example.com`, no path, no slash at the end). Copy the Client ID.
4. Set `PROD_CLIENT_ID` in `app/src/services/gmail.js`. On localhost you can also open the page with `?gclient=YOUR_CLIENT_ID` to try another client without editing the file.

The client ID is not a secret, so it's safe in the page.

If it fails: **origin_mismatch** means the origin doesn't match the page's address exactly (a new origin can take a few minutes to start working). **access_denied** means your Gmail isn't a test user. If nothing pops up, allow pop-ups for the page.

## Google review

`gmail.readonly` is a restricted scope, so Google must review the app before anyone outside the test list can sign in. Everything the review needs is ready:

- [docs/google-verification.md](docs/google-verification.md): step-by-step, with the branding fields, ready-to-paste answers on why the scope is needed, a demo video shot list, how to submit, and a message asking Google to confirm the security assessment doesn't apply (Rearview has no server).
- `app/privacy.html`, `app/terms.html`, `app/assets/logo.png`: the privacy policy (with Google's Limited Use wording), terms and 120 by 120 logo.

## Project layout

```
app/                    everything the site serves
  index.html            the page
  privacy.html, terms.html
  _headers              security headers for hosts that read this file
  src/domain/           reading CSVs and receipts, money, time zones, places, stats
  src/services/         zip reader, Gmail import, card pictures and downloads
  src/workers/          reads big files off the main thread
  src/ui/               cards, dashboard, story player, import panel, share view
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

The live site is served from the `gh-pages` branch, which holds a copy of `app/`. The deploy workflow in `.github/workflows/deploy.yml` runs only when started by hand.

## What's next

See [PLAN.md](PLAN.md). In short: Uber Eats as an optional card, receipts in more languages, and merging the CSV with recent receipts by trip ID.

## License

[MIT](LICENSE). Not made by or linked to Uber. "Uber" is a trademark of Uber Technologies, Inc.
