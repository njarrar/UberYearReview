# Google OAuth Verification and CASA Waiver Guide

Rearview's optional Gmail import uses `https://www.googleapis.com/auth/gmail.readonly`, which Google classifies as a **restricted scope**. This guide documents our launch strategy, exact Google Cloud settings, demo video checklist, and the written CASA waiver request required before enabling public Gmail sign-in.

## Launch Strategy: Path B Default (No Launch Blocker)

- **Path B (Default launch posture):** Ship `https://rearview.najeeb.net/` publicly immediately with **Uber `.zip`/`.csv` exports** and **local `.eml`/`.mbox` email drops** as the primary, zero-OAuth import paths for all users. Keep the Google OAuth app in **Testing** mode (up to 100 approved test users) until Google Trust & Safety confirms in writing whether a paid CASA security assessment applies to a 100% static browser client.
- **Path A (Public Gmail OAuth upgrade):** Publish the OAuth client to Production and submit for restricted-scope verification **only after** receiving written confirmation on CASA applicability (or deciding to fund an annual Tier 2/3 lab assessment).

### Accurate Testing-Mode Behavior (Important)

While the Google OAuth app is in **Testing** mode:

- **Users NOT on the test user list:** Google **hard-blocks** sign-in with `Error 403: access_denied` ("Access blocked: Rearview has not completed the Google verification process. The app is currently being tested, and can only be accessed by developer-approved testers."). There is **no** "Continue" button for unlisted users.
- **Users ON the test user list (up to 100):** Google displays the "Google hasn't verified this app" screen with a **Continue** button so testers can complete sign-in.
- **In Production (unverified):** Do **not** click "Publish app" until the full verification package is ready. Unverified apps requesting restricted scopes face strict user caps and warning blocks.

## Production Pages Ready in `app/`

Deploy `app/` only to Cloudflare Pages at `https://rearview.najeeb.net/`:

| Asset | Local File | Live URL |
|---|---|---|
| Home page | [`../app/index.html`](../app/index.html) | `https://rearview.najeeb.net/` |
| Privacy policy | [`../app/privacy.html`](../app/privacy.html) | `https://rearview.najeeb.net/privacy.html` |
| Terms of use | [`../app/terms.html`](../app/terms.html) | `https://rearview.najeeb.net/terms.html` |
| Edge security headers | [`../app/_headers`](../app/_headers) | Applied automatically by Cloudflare Pages |
| App logo (120 by 120 PNG) | [`../app/assets/logo.png`](../app/assets/logo.png) | Upload directly in Google Auth Platform |

Public contact and Data Controller email across legal and security pages: `rearview@najeeb.net`.

## Step 0. Domain Verification and Production OAuth Client Hygiene

1. Deploy `app/` (and **only** `app/`) to Cloudflare Pages mapped to custom domain `https://rearview.najeeb.net/`. Run `npm run fetch-fonts` before deploying so all 5 WOFF2 fonts are served locally from `https://rearview.najeeb.net/fonts/`.
2. In [Google Search Console](https://search.google.com/search-console), verify `najeeb.net` as a **Domain property** via DNS TXT record using the same Google account that owns the Google Cloud project.
3. In Google Cloud Console, open **Google Auth Platform**, **Clients**, and open the production client (`Rearview web`, Client ID `452895772470-o8fpd2c1ougudkcb3nkqtmui8dn00qub.apps.googleusercontent.com`):
   - **Add** `https://rearview.najeeb.net` under **Authorized JavaScript origins**.
   - **Remove `https://njarrar.github.io`** from the production OAuth client's Authorized JavaScript origins. Never leave legacy GitHub Pages or staging origins attached to the production OAuth client.
   - Keep localhost/dev testing (`http://127.0.0.1:8000` / `http://localhost:8000`) on a **separate development OAuth client ID** passed via `?gclient=...`.

## Step 1. Branding Configuration

Open **Google Auth Platform**, **Branding**, and enter:

| Field | Value |
|---|---|
| App name | `Rearview` |
| User support email | Select your verified Google account email or Google Group owned by this project (legal pages list `rearview@najeeb.net`) |
| App logo | Upload `app/assets/logo.png` (120 by 120 PNG) |
| Application home page | `https://rearview.najeeb.net/` |
| Application privacy policy link | `https://rearview.najeeb.net/privacy.html` |
| Application terms of service link | `https://rearview.najeeb.net/terms.html` |
| Authorized domains | `najeeb.net` |
| Developer contact email | `rearview@najeeb.net` (or primary Google Cloud project owner address) |

Checks Google enforces:

- App name and logo must not copy or imitate Uber's trademarks (verified: custom tapered mirror mark in taxi yellow and charcoal).
- Home page must explain what Rearview does without requiring login and link visibly to the Privacy Policy and Terms of Use on the same authorized domain (`rearview.najeeb.net`).
- Privacy Policy must contain the exact Google API Services User Data Policy Limited Use wording and affirmatively confirm Google Workspace APIs are not used to train generalized AI/ML models (both are present in [`../app/privacy.html`](../app/privacy.html)).

## Step 2. Data Access Justification

Open **Google Auth Platform**, **Data Access**. Keep **only one scope**: `https://www.googleapis.com/auth/gmail.readonly`. Remove any unused scopes.

Paste these answers for the restricted-scope justification questions:

**How will the scopes be used?**

> Rearview turns a user's own Uber ride history into a shareable year-in-review story and a personal ride dashboard. Uber emails a receipt after every ride, and many riders keep years of receipts in Gmail. When the user clicks "Read my Gmail receipts", Rearview runs one fixed search query that matches only Uber ride receipts (`from:uber.com` with ride receipt subjects such as "trip with Uber", "trip receipt", "canceled trip", or "Ride Receipt", excluding Uber Eats), verifies locally that each matched email is sent from `@uber.com` and passes Gmail's `SPF`/`DKIM` authentication headers, and parses only the ride metrics (date, pickup and drop-off times and labels, distance, duration, ride type, city, currency, and total fare or cancel fee). Those details render the recap cards and dashboard on the user's screen.
>
> Everything runs inside the user's browser tab. Rearview is a static site with no backend server and no cloud database: Gmail API responses go straight from Google to the user's browser, are parsed locally, and are never transmitted to us or any third party, never sold, and never used for advertising or to develop, improve, or train generalized AI/ML models. The access token stays strictly in volatile tab memory and is revoked via `oauth2.googleapis.com/revoke` as soon as the import ends, errors, is stopped, or the tab closes. If a large sync is interrupted, a temporary local resume checkpoint (never containing the OAuth token) may be stored in browser IndexedDB and is deleted automatically on completion or when the user clicks "Delete my data". Rearview never sends, modifies, drafts, labels, or deletes mail.

**Why can't a narrower scope work?**

> Trip dates, pickup/drop-off labels, distances, durations, ride types, and fares exist only inside the body of each Uber receipt email. `gmail.metadata` cannot access message bodies, and Gmail does not offer a scope restricted to a single sender domain or label. `gmail.readonly` is the narrowest scope that can read receipt message bodies, and Rearview uses it read-only for a single Uber-only query with immediate token revocation afterward.

## Step 3. Written CASA Local-Only Waiver Request (Ask Before Paying or Publishing)

Google's restricted-scope policy requires an annual third-party Cloud Application Security Assessment (CASA) when restricted user data is accessed "from or through a server" or stored on a backend. Because Rearview has **no backend server** and processes Gmail responses strictly inside the user's browser tab, request **explicit written confirmation** before committing to CASA costs or switching the OAuth app to Production.

Include this note in the Verification Center submission notes or reply to Google's Trust & Safety review email:

> Hello Google API Verification Team,
>
> Rearview (Google Cloud project: Rearview, OAuth Client ID: `452895772470-o8fpd2c1ougudkcb3nkqtmui8dn00qub.apps.googleusercontent.com`, hosted at `https://rearview.najeeb.net/`) is a 100% static client-side web application with zero backend server, zero cloud database, and zero server-side token handling.
>
> When a user opts into Gmail import, the browser obtains a short-lived `gmail.readonly` token directly via Google Identity Services, calls `gmail.googleapis.com` directly from the browser tab, parses Uber ride receipts strictly in client memory, and immediately revokes the token via `oauth2.googleapis.com/revoke` upon completion, cancellation, error, or tab close. Our HTTP `Content-Security-Policy` (`app/_headers`) enforces `default-src 'none'` and restricts `connect-src` exclusively to `'self'`, `https://gmail.googleapis.com`, `https://oauth2.googleapis.com`, and `https://accounts.google.com`. No Gmail data ever reaches a server controlled by the developer.
>
> Under the Google API Services User Data Policy, the CASA security assessment applies to apps accessing restricted data from or through a server. Because Rearview has no server and never transmits Gmail data off the user's device, could you please confirm in writing whether Rearview qualifies for a local-only / client-only CASA waiver?
>
> Our full source code is publicly auditable at `https://github.com/njarrar/UberYearReview` (soon `njarrar/rearview`), and our security architecture is documented in `SECURITY.md`.
>
> Thank you,
> Najeeb Jarrar (`rearview@najeeb.net`)

**Decision rule once Google replies:**

- **Written waiver confirmed:** Proceed with Step 4 (Demo Video) and Step 5 (Publish & Submit).
- **Paid annual CASA required:** Stay on **Path B** (keep `https://rearview.najeeb.net/` public with `.zip`/`.csv` and `.eml`/`.mbox` import for all users, and keep Gmail OAuth limited to Testing mode or remove the Gmail button from the public UI).

## Step 4. Demo Video Shot List (If Proceeding to Verification)

Record an unlisted English YouTube video (2 to 4 minutes) with the browser address bar clearly visible throughout:

1. Navigate to `https://rearview.najeeb.net/`. Show the home page, app name (`rearview`), and open [`https://rearview.najeeb.net/privacy.html`](https://rearview.najeeb.net/privacy.html) from the footer for a few seconds.
2. Return to `https://rearview.najeeb.net/`, open the import flow, and click **Read my Gmail receipts**.
3. On Google's OAuth popup, pause on the consent screen so the app name (`Rearview`), the `gmail.readonly` permission line, and the `client_id=` parameter in the popup URL bar are all legible.
4. Open Browser DevTools (**Network** tab) before or during consent. Allow access and show the live import progress bar.
5. In the **Network** tab, show that Gmail requests go exclusively to `gmail.googleapis.com`, fonts load from `rearview.najeeb.net/fonts/`, and zero requests transmit ride or email data to any Rearview backend.
6. Show the rendered 13 recap cards and dashboard built from the imported receipts.
7. Show automatic token revocation: point out the `oauth2.googleapis.com/revoke` request in DevTools, click **Delete my data**, and open `https://myaccount.google.com/connections` to confirm Rearview is no longer listed.

## Step 5. Publish and Submit (Only After CASA Decision)

1. In **Google Auth Platform**, **Audience**, click **Publish app** and confirm.
2. In **Verification Center**, click **Prepare for verification**, double-check branding and data access answers, attach the unlisted YouTube demo link, paste the written CASA waiver note if not already confirmed, and submit.
3. Monitor the developer contact inbox (`rearview@najeeb.net` / Cloud project owner email) and reply in the same thread to any follow-up questions from Google Trust & Safety.

## Pre-Submission Checklist

- [ ] `najeeb.net` verified as a Domain property in Google Search Console under the Cloud project owner account
- [ ] `app/` only deployed to Cloudflare Pages at `https://rearview.najeeb.net/` with `app/_headers` active (verify via `curl -I https://rearview.najeeb.net/`)
- [ ] `https://rearview.najeeb.net` is the **only** Authorized JavaScript origin on the production OAuth client (`https://njarrar.github.io` removed)
- [ ] All 5 WOFF2 fonts vendored in `app/fonts/` (`npm run fetch-fonts`), zero external font requests in DevTools Network tab
- [ ] `app/privacy.html` and `app/terms.html` load cleanly at `https://rearview.najeeb.net/privacy.html` and `https://rearview.najeeb.net/terms.html` with no sign-in required
- [ ] `app/privacy.html` includes the exact Limited Use disclosure and affirmative Google Workspace APIs AI/ML non-training commitment
- [ ] Only `https://www.googleapis.com/auth/gmail.readonly` is listed under Data Access
- [ ] `app/assets/logo.png` (120 by 120) uploaded in Branding
- [ ] Written CASA local-only waiver request prepared or confirmed before committing to annual lab costs
- [ ] Unlisted YouTube demo video recorded showing `client_id=`, Network tab proof, and revocation
