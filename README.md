# Rearview

**Your year in the back seat.** Rearview turns your own Uber ride history into a story of 13 cards you can post, and a dashboard of every ride you ever took. It all runs in your browser. Nothing gets uploaded, there is no account, and there is no server that could see your rides.

**Try it:** https://njarrar.github.io/UberYearReview/ (moving to https://najeeb.net/rearview/)

![Rearview home page: the headline "Your year in the back seat" next to a recap card](docs/images/hero.jpg)

Rearview is a fan project. It is not made by, linked to, or endorsed by Uber.

---

## What you get

**The recap.** 13 story cards, each sized 1080 by 1920 for Instagram, TikTok or WhatsApp. Each card is a real object from a ride: a rearview mirror, a punch card with a hole for every day you rode, an odometer, a split-flap board, highway exit signs for your top places, a departure board for your earliest and latest pickups, a tape measure, a receipt, a license plate and a passport. Tap the sides to skip, hold to pause. Hide place names or money before you share.

**Save and share.** Click any card to see it big. From there you can save it as a 1080 by 1920 PNG, copy it, or share it. Where the browser has a share menu for files (phones, Safari, Edge, Chrome on Windows), Share sends the picture straight to an app, and on a phone that menu includes Instagram stories. Elsewhere each site button copies or saves the picture and opens the site: Instagram, X, Facebook, LinkedIn, WhatsApp Web or Threads. No website can post to an Instagram story for you, so on a computer the card has to reach your phone first (AirDrop works on a Mac). **Save all 13** gives you one zip. The pictures are made in the tab; nothing is uploaded.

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
- Nothing is saved: your rides live in the tab's memory and are gone when you close it or press **Delete my data**.
- Gmail access is read-only, used for one search, kept only in memory, and revoked when the import ends. Rearview never sends, changes or deletes mail.
- No analytics, no tracking, no ads.
- You can hide place names and money on the cards before you share them.

Full details: [privacy policy](mockup/privacy.html) and [terms](mockup/terms.html).

## Run it yourself

There's nothing to install. The app is plain HTML and JavaScript.

```sh
git clone https://github.com/njarrar/UberYearReview.git
cd UberYearReview/mockup
python3 -m http.server 8000
```

Open http://localhost:8000. The page starts on sample data (about 1,150 made-up rides in Seattle, 2016 to 2026) until you add your own.

File drops work even if you open `index.html` straight from disk. The Gmail button needs the page served over http or https.

### Tests

```sh
node mockup/test/receipts.test.js
```

This runs every receipt layout through all three ways in (.eml, .mbox, Gmail API), plus the money formats. The test receipts in `mockup/test/fixtures.js` copy the structure of real ones with made-up details.

## Google setup

The live page has its Google client ID built in, so the Gmail button just works there. To host Rearview somewhere else, make your own:

1. In [Google Cloud Console](https://console.cloud.google.com/), make a project and enable the **Gmail API** (APIs & Services, Library).
2. **Google Auth Platform**, **Get started**: app name `Rearview`, audience **External**. Under **Audience**, add your Gmail as a test user. Under **Data Access**, add `https://www.googleapis.com/auth/gmail.readonly`.
3. **Clients**, **Create client**, type **Web application**. Under **Authorized JavaScript origins**, add your site's origin (for example `http://localhost:8000` or `https://example.com`, no path, no slash at the end). Copy the Client ID.
4. Open the page with `?gclient=YOUR_CLIENT_ID`, or set `GOOGLE_CLIENT_ID` in `mockup/index.html`.

The client ID is not a secret, so it's safe in a URL or in the page.

If it fails: **origin_mismatch** means the origin doesn't match the page's address exactly (a new origin can take a few minutes to start working). **access_denied** means your Gmail isn't a test user. If nothing pops up, allow pop-ups for the page.

## Google review

`gmail.readonly` is a restricted scope, so Google must review the app before anyone outside the test list can sign in. Everything the review needs is ready:

- [docs/google-verification.md](docs/google-verification.md): step-by-step, with the branding fields, ready-to-paste answers on why the scope is needed, a demo video shot list, how to submit, and a message asking Google to confirm the security assessment doesn't apply (Rearview has no server).
- `mockup/privacy.html`, `mockup/terms.html`, `mockup/logo.png`: the privacy policy (with Google's Limited Use wording), terms and 120 by 120 logo.

## Project layout

```
mockup/
  index.html        the app: recap story, cards, dashboard, import
  receipts.js       reads Uber receipt emails (Gmail API, .eml, .mbox)
  vendor/           modern-screenshot (MIT), turns a card into a PNG
  privacy.html      privacy policy
  terms.html        terms of use
  logo.svg, .png    app logo
  test/             receipt fixtures and the Node test
docs/
  google-verification.md   getting through Google's review
  images/                  screenshots for this file
research/
  01-getting-uber-data.md        every way to get your Uber history
  02-shareable-recap-design.md   what makes a recap fun to share
  03-privacy-first-tech.md       keeping data in the browser
  04-email-receipts.md           reading rides from receipts
PLAN.md             the plan for the full app
```

The live site is served from the `gh-pages` branch, which holds a copy of `mockup/`.

## What's next

See [PLAN.md](PLAN.md). In short: Uber Eats as an optional card, receipts in more languages, and merging the CSV with recent receipts by trip ID.

## License

[MIT](LICENSE). Not made by or linked to Uber. "Uber" is a trademark of Uber Technologies, Inc.
