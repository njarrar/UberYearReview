# Getting Rearview through Google's review

Rearview asks for `gmail.readonly`, a restricted scope. Until Google reviews the app, only test users (up to 100) can sign in. This file holds everything to paste into Google Cloud, in order.

Pages that are ready in `app/`:

| Page | File | URL |
|---|---|---|
| Home page | `index.html` | `https://rearview.najeeb.net/rearview/` |
| Privacy policy | `privacy.html` | `https://rearview.najeeb.net/rearview/privacy.html` |
| Terms of use | `terms.html` | `https://rearview.najeeb.net/rearview/terms.html` |
| Logo, 120 by 120 | `logo.png` (and `logo.svg`) | upload the file |

The page will live at `rearview.najeeb.net/rearview/`. The pages use `njarrar+rearview@gmail.com` as the contact address.

## Step 0. Before you start (needs the domain)

1. The site is the Cloudflare Pages project `rearview`. Every merge to `main` copies `app/` into its `rearview/` folder and deploys it to `https://rearview.najeeb.net/rearview/`.
2. In [Google Search Console](https://search.google.com/search-console), add `najeeb.net` as a Domain property and verify it with the DNS record it gives you. Use the same Google account that owns the Cloud project.
3. In Google Cloud, **Google Auth Platform**, **Clients**, open `Rearview web`. Under **Authorized JavaScript origins**, add `https://rearview.najeeb.net`. Keep `https://njarrar.github.io` while you test.

## Step 1. Branding

**Google Auth Platform**, **Branding**. Paste:

| Field | Value |
|---|---|
| App name | `Rearview` |
| User support email | your Gmail (the menu only lists addresses on your account) |
| App logo | `app/assets/logo.png` |
| Application home page | `https://rearview.najeeb.net/rearview/` |
| Application privacy policy link | `https://rearview.najeeb.net/rearview/privacy.html` |
| Application terms of service link | `https://rearview.najeeb.net/rearview/terms.html` |
| Authorized domains | `najeeb.net` |
| Developer contact email | your Gmail |

Rules Google checks: the app name and logo must not look like Uber's (they don't), the home page must say what the app does and link to the privacy policy (it does, in the footer and next to the Gmail button), and the privacy policy must be on the same domain.

## Step 2. Data Access

**Google Auth Platform**, **Data Access**. Keep only one scope: `https://www.googleapis.com/auth/gmail.readonly`. Remove anything else.

Google asks two questions for a restricted scope. Paste these answers.

**How will the scopes be used?**

> Rearview turns a person's own Uber ride history into a year-in-review recap and a ride dashboard. Uber emails a receipt after every ride, and many people have years of them in Gmail. When the user presses "Read my Gmail receipts", Rearview searches their mailbox with one fixed query that matches only Uber ride receipts (from:uber.com, with subjects such as "Your Monday evening trip with Uber"), opens only the messages that query returns, and reads the date, pickup and drop-off times and places, distance, duration, ride type and total from each receipt's body. These details draw the recap and dashboard on the user's screen.
>
> All of this runs in the user's browser tab. Rearview has no server and no database: message bodies go from the Gmail API straight to the user's browser, are parsed there, and are never sent to us or anyone else, never stored, and never used for ads or AI training. The access token stays in the tab's memory and is revoked as soon as the import ends. The app never sends, changes, deletes or labels mail.

**Why can't a narrower scope work?**

> The ride details live only in the body of each receipt email. gmail.metadata cannot read message bodies, and Gmail has no scope limited to one sender or label. gmail.readonly is the narrowest scope that can read receipt bodies, and Rearview uses it read-only, for one search, with the token revoked right after.

## Step 3. Demo video

Google wants an unlisted YouTube video, about 2 to 4 minutes, that shows the full flow and the consent screen. Record the screen in English, with the address bar visible. Shot list:

1. Open `https://rearview.najeeb.net/rearview/`. Scroll a little so the home page and the app name show. Point out the footer link to the privacy policy, and open it for a few seconds.
2. Back on the home page, press **Read my Gmail receipts**.
3. On Google's screen, pick the account. **Show the consent screen clearly**: the app name "Rearview" and the line asking to read your email. Zoom or pause on it. Show that the Client ID in the address bar of the pop-up is the one in your project (open the pop-up's URL or show `client_id=` in it).
4. Allow access. Show the progress in the top bar ("Read 120 of 2,800 receipts...").
5. Show the result: the recap cards and the dashboard built from the receipts. Say that this is the only thing the data is used for.
6. Open the browser's developer tools, **Network** tab, and run the import once more (or show the requests from step 4). Show that the only calls carrying mail go to `gmail.googleapis.com`, and that there are no calls to any Rearview server. This is the proof that data stays in the browser.
7. Show that the access is gone: open `https://myaccount.google.com/connections` and show Rearview is not listed (the page revokes the token when it finishes). Or press **Clear my data** on the page.

Optional voice-over, one line per shot, is fine. No music needed.

## Step 4. Publish and submit

1. **Google Auth Platform**, **Audience**. Press **Publish app**, then confirm. The app moves from Testing to In production, still unverified.
2. **Google Auth Platform**, **Verification Center**. Press **Prepare for verification** (or **Submit for verification**). Check the branding and data access answers, paste the YouTube link, and submit.
3. Watch the support email. Google's team often replies with questions; answer in the same thread. Expect a few weeks to a few months.
4. After approval, the "Google hasn't verified this app" screen goes away and anyone can sign in. Google rechecks restricted-scope apps once a year.

While it waits, the 100 test users can keep using it, and anyone can use the .eml or .mbox drop, which needs no review.

## Step 5. The security assessment (CASA)

Google's rules require a paid outside security assessment for restricted scopes when data is reached "from or through a server". Rearview has no server, so it should be exempt, but Google's pages word this two ways. Ask early. When Google's review team writes to you, or in the verification form's notes field, send:

> Hello, Rearview (project: Rearview, client ID 452895772470-o8fpd2c1ougudkcb3nkqtmui8dn00qub.apps.googleusercontent.com) uses gmail.readonly from a static web page only. It has no back end: the browser calls the Gmail API directly with a token from Google Identity Services, parses the messages in the tab, and never sends Gmail data to any server we control. Nothing is stored outside the tab's memory, and the token is revoked when the import ends.
>
> Your restricted scope page says a security assessment applies when restricted data is accessed from or through a server. Since Rearview's Gmail data never reaches a server, can you confirm the security assessment is not required for this app? We are happy to show the source code, which is public at https://github.com/njarrar/UberYearReview.
>
> Thank you.

If Google says an assessment is needed anyway, it is done by an outside lab Google lists, at your cost, and repeated each year. Tell me and we can weigh it against keeping the Gmail path for test users only.

## Before you submit, check

- [ ] `najeeb.net` verified in Search Console and listed as an authorized domain
- [ ] Home page, privacy policy and terms load on rearview.najeeb.net/rearview/ with no sign-in
- [ ] `https://rearview.najeeb.net` is an authorized JavaScript origin on the client
- [ ] Only `gmail.readonly` is listed under Data Access
- [ ] Demo video is on YouTube as Unlisted
- [ ] The page loads fonts from your own domain, not Google Fonts (optional, but it lets the privacy policy drop that paragraph)
