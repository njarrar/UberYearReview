# UberYearReview

**Rearview**: your year in rides, made from your own Uber data. A story to share on Instagram, plus a dashboard of every ride you ever took. Everything runs in your browser; nothing gets uploaded.

Status: research and design. Nothing to install yet.

- [PLAN.md](PLAN.md): the plan for review.
- [mockup/index.html](mockup/index.html): open it in a browser. It runs on sample data, and you can drop in your own trips CSV from Uber's data export, or Uber receipt emails (.eml or .mbox).
- [mockup/receipts.js](mockup/receipts.js): reads Uber receipt emails, every layout from 2013 to 2026. Test it with `node mockup/test/receipts.test.js`.
- [research/](research/): notes on getting your Uber data, what makes recaps fun to share, and how to keep data in the browser.

## Reading rides from Gmail

The mockup can also pull rides straight from the Uber receipts in your Gmail, in the tab, with a read-only token it gives back when done. See [research/04-email-receipts.md](research/04-email-receipts.md) for why this way and what receipts hold.

**Live page:** https://njarrar.github.io/UberYearReview/ (served from the `gh-pages` branch). Press **Read my Gmail receipts** and it works, with no setup: the page has its Google client ID built in.

Getting it through Google's review so anyone can sign in: see [docs/google-verification.md](docs/google-verification.md). The privacy policy, terms and logo it needs are in `mockup/`.

While the Google app is in **Testing**, only Gmail addresses on its test user list can sign in (up to 100). Add people under Google Auth Platform, **Audience**, **Test users**. Opening it to everyone needs Google's review of the Gmail scope.

To host the page somewhere else, make your own client ID with the steps below and open the page with `?gclient=YOUR_CLIENT_ID`.

### 1. Make a Google Cloud project

1. Go to [console.cloud.google.com](https://console.cloud.google.com/) and sign in.
2. Open the project picker at the top, choose **New project**, name it `Rearview`, and press **Create**. Make sure it is the selected project.
3. Open the menu, then **APIs & Services**, then **Library**. Search for **Gmail API** and press **Enable**.

### 2. Set up the sign-in screen

1. Open the menu, then **Google Auth Platform**, then **Get started**.
2. App name: `Rearview`. Support email: your Gmail. Audience: **External**. Contact email: your Gmail. Agree and press **Create**.
3. Go to **Audience**, then **Test users**, then **Add users**. Add the Gmail address you will read receipts from, and save.
4. Go to **Data Access**, then **Add or remove scopes**. Search for `gmail.readonly`, tick it, press **Update**, then **Save**.

### 3. Make the client ID

1. Go to **Clients**, then **Create client**.
2. Application type: **Web application**. Name: `Rearview web`.
3. Under **Authorized JavaScript origins**, add `https://njarrar.github.io` (no path, no slash at the end).
4. Press **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`. It is not a secret; it is safe in a URL.

### 4. Try it

1. Open the page (with `?gclient=YOUR_CLIENT_ID` if you made your own).
2. Scroll to **Can't wait for the file?** and press **Read my Gmail receipts**.
3. Pick your account. Google warns **Google hasn't verified this app**; that is expected in Testing. Press **Continue**, allow read access, then **Continue** again.
4. Wait while it reads. A few thousand receipts take a few minutes. The story and dashboard then switch to your rides. The page gives the access back when it finishes.

### If it fails

- **origin_mismatch**: the origin in step 3.3 must be exactly `https://njarrar.github.io`. A new origin can take a few minutes to start working.
- **access_denied**: your Gmail is not on the test user list (step 2.3).
- **Nothing pops up**: allow pop-ups for the page.

To run it on your own computer instead, serve the folder with `cd mockup && python3 -m http.server 8000`, add `http://localhost:8000` as a second origin in step 3.3, and open `http://localhost:8000/?gclient=YOUR_CLIENT_ID`.

Google shows an "unverified app" warning while the app is in Testing. Going public needs Google's review first.

Not made by or linked to Uber.
