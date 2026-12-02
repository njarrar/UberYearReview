# UberYearReview

**Rearview**: your year in rides, made from your own Uber data. A story to share on Instagram, plus a dashboard of every ride you ever took. Everything runs in your browser; nothing gets uploaded.

Status: research and design. Nothing to install yet.

- [PLAN.md](PLAN.md): the plan for review.
- [mockup/index.html](mockup/index.html): open it in a browser. It runs on sample data, and you can drop in your own trips CSV from Uber's data export, or Uber receipt emails (.eml or .mbox).
- [mockup/receipts.js](mockup/receipts.js): reads Uber receipt emails, every layout from 2013 to 2026. Test it with `node mockup/test/receipts.test.js`.
- [research/](research/): notes on getting your Uber data, what makes recaps fun to share, and how to keep data in the browser.

## Reading rides from Gmail

The mockup can also pull rides straight from the Uber receipts in your Gmail, in the tab, with a read-only token it gives back when done. See [research/04-email-receipts.md](research/04-email-receipts.md) for why this way and what receipts hold.

To try it you need your own Google client ID:

1. In [Google Cloud Console](https://console.cloud.google.com/), make a project and turn on the Gmail API.
2. Under Google Auth Platform, set up the consent screen as External, leave it in Testing, and add your Gmail address as a test user. Add the scope `https://www.googleapis.com/auth/gmail.readonly`.
3. Under Clients, make a Web application client. Add `http://localhost:8000` (or wherever you serve the page) to Authorized JavaScript origins.
4. Serve the folder: `cd mockup && python3 -m http.server 8000`.
5. Open `http://localhost:8000/?gclient=YOUR_CLIENT_ID` and press "Read my Gmail receipts".

Google shows an "unverified app" warning while the app is in Testing. Going public needs Google's review first.

Not made by or linked to Uber.
