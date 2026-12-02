# Rides from email receipts

Uber emails a receipt after every ride. If we read those, people can see their recap the same day, with no 1 to 3 day wait for Uber's data file. This note weighs the ways to get at those emails, says which one we built, and lists what the receipts hold and how they changed over the years.

## The options

| Way in | What the person does | Privacy | Cost to us | Verdict |
|---|---|---|---|---|
| **Sign in with Google, read Gmail from the page** | One click, pick an account, wait about a minute | Mail goes from Google straight to their tab. No server of ours. Token is read-only, used once, then revoked | Google app review before a public launch (see below) | **Built.** Best by far for the person |
| **Drop .eml or .mbox files** | Drag receipts out of Apple Mail or Outlook, or export one Gmail label with Google Takeout | Same as the CSV: the file never leaves the tab | None | **Built** as the fallback. Works for any mail app, needs no Google approval |
| Google Apps Script they run on their own account | Copy a script into script.google.com, run it, download a CSV | Fine, runs in their own Google account | None | Too many steps. Google still shows an "unverified app" warning |
| Forward receipts to an address we run | Set up a filter and forward | Their mail lands on our server | A mail server, storage, and a privacy policy to match | No. Breaks the "nothing leaves your browser" promise |
| IMAP or a browser extension | Install something, or hand over a password | Poor | High | No |

### What Google asks of a Gmail app

- `gmail.readonly` is a **restricted** scope. It is the narrowest scope that can read message bodies. (`gmail.metadata` can't see the body, and is restricted too.)
- While the app is in **Testing**, only test users we list (up to 100) can sign in. That's enough for us and friends right now.
- Going **public** means Google's verification: a privacy policy, a demo video, and a reason for the scope.
- Google's security assessment (CASA) applies to apps that get restricted data "from or through a server". Google's blog says apps that keep data only on the user's device skip the full assessment, but Google's help pages word this two ways. Rearview has no server, so we likely qualify, but we should ask Google's review team before we plan a launch on it.
- Sources: [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification), [Google blog on user data](https://developers.googleblog.com/en/elevating-user-trust-in-our-api-ecosystem/), [Restricted scopes list](https://support.google.com/cloud/answer/13464325).

### How the Gmail path works

1. The page loads Google's sign-in script and asks for a token with the `gmail.readonly` scope (the token model, so no server and no long-lived refresh token).
2. It searches Gmail for:
   `from:uber.com (subject:"trip with Uber" OR subject:"trip receipt" OR subject:"canceled trip" OR subject:"Ride Receipt") -subject:Eats`
3. It fetches each match (8 at a time, with back-off on rate limits), pulls out the HTML part, and parses it in the tab.
4. It revokes the token, whether the import worked or not.
5. The trips go through the same stats as the CSV.

A few thousand receipts should take a few minutes (not yet timed on a real mailbox). The "Stop" button keeps what was read so far.

## What a receipt holds

| Field | In receipts? | Notes |
|---|---|---|
| Day | Yes | Header date. Always local to the ride |
| Pickup and drop-off time | Yes, since about 2015 | Local wall clock. 2013 receipts give only the request time |
| Pickup and drop-off address | Yes | 2013 receipts give only the drop-off |
| Distance | Usually | Miles or kilometers, by country |
| Time in the car | Usually | `00:08:45`, `13 min`, or `10 minutes, 46 seconds` |
| Ride type | Usually | UberX, Select, Comfort and so on |
| Total paid | Yes | In the currency charged. Fare lines can be in another currency |
| Fare breakdown, tip, tolls, fees | Yes | Not used yet |
| Driver first name, rating, plate | Often | We don't keep these |
| Trip ID | Most years | Used to drop repeats |
| Map points (lat, lng) | **No** | Only a picture of the map. So the passport map is empty |
| Wait for pickup, surge | **No** | Those cards say "not in file" |
| Canceled trips | Only when a fee was charged | Subject "Receipt for canceled trip on ..." |

Things to know:

- **Tips send a second receipt** ("Thanks for tipping! We've updated your ... trip receipt"). We keep the newest email per trip, so the total includes the tip.
- **Senders change by year and country**: `supportsf@uber.com` (2013), `receipts@uber.com` (2016), `uber.us@uber.com`, `uber.uae@uber.com`, `uber.jordan@uber.com` (2017 to 2020), `noreply@uber.com` (2021 on). Hence `from:uber.com`.
- Business profile rides get a `[Personal]` or `[Business]` tag in the subject. Some business rides send the receipt to a work address instead, so they're missing.
- Uber Eats receipts come from the same senders. We skip any subject with "Eats".
- A ride asked for just before midnight can be picked up after it. The header date is the request date, so we move the pickup to the next day when the pickup time is far earlier than the request time.

## Layouts we read

Each layout below matches a real receipt (amounts and places changed here); the test fixtures in `mockup/test/fixtures.js` copy each structure with made-up details.

| Years | Header | Places and times | Distance and time | Ride type | Total |
|---|---|---|---|---|---|
| 2013 | `Trip Request Date: February 18, 2013 at 12:17pm` | `Dropoff Location: ...` only | `Distance: 4.10 miles`, `Duration: 10 minutes, 46 seconds` | none | `Total Fare $21.00` |
| 2016 | `February 22, 2016` | `09:01pm Jumeirah Beach Rd - Dubai - ...` in one cell | `kilometers 19.40`, `TRIP TIME 00:20:16` | `CAR UberSELECT` | `CHARGED ... AED58.50` |
| 2017 | `November 6, 2017 \| SELECT` | time cell, then address cell | `4.30` / `miles`, `00:08:45` / `Trip time` | `SELECT` above `Car` | `CHARGED \| $31.20` |
| 2019 to 2020 | `Total: AED24.75 Tue, Jul 16, 2019` | time row, then address row | `Select \| 3.28 km \| 13 min` | first cell of that row | `Total \| AED24.75` |
| 2020 cancel | `Cancellation Fee: $2.50 Fri, Feb 28, 2020` | none | none | none | `Total \| $2.50` |
| 2023 | `Total SAR 27.40November 15, 2023` (no space) | time row, then address row | `Comfort \| 6.86 kilometers \| 11 min` | first cell | `Total \| SAR 27.40` |
| 2024 to 2026 | `Nov 9, 2026 8:25 PM` (request time) | time row, then address row | `4.20 miles, 28 minutes` | line above it (`UberX`) | `Total \| $44.10` |

The parser (`mockup/receipts.js`) turns each email into lines of table cells, then looks for labels, not positions. Run `node mockup/test/receipts.test.js` to check every layout through all three ways in (.eml, .mbox, Gmail API).

## Still to do

- Run it on a real mailbox with a real Google client ID, and log which receipts it skips.
- Receipts in other languages (Spanish, French, Arabic subjects and labels). The query and labels are English only today.
- Place names: receipts give street addresses, not points, so "top places" groups by the street line. Grouping nearby addresses would help.
- Mixing sources: a person could load the CSV for old years and receipts for the last few days. Merge by trip ID.
- The real app's Content Security Policy must allow `accounts.google.com` (script and frame) and `gmail.googleapis.com` (connect).
