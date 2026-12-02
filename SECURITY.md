# Security Policy

Rearview is a static, client-side web application, served today from GitHub Pages (`https://njarrar.github.io/UberYearReview/`) and moving to `https://rearview.najeeb.net/rearview/`. It has no backend server, no database, and no analytics or third-party tracking scripts.

## Supported Versions

| Version | Directory | Status |
|---|---|---|
| 2.x | `app/` | Supported |

## Client-Side Threat Model

Because Rearview processes sensitive personal mobility history (trip timestamps, home and work pickup labels, fare totals, and optional Gmail ride receipts), every security boundary is designed around strict local isolation:

1. **Zero backend data path:** Uber `.zip`/`.csv` exports, `.eml`/`.mbox` email archives, and Gmail API responses are parsed entirely in the user's browser tab and a same-origin Web Worker (`app/src/workers/import.worker.js`). No ride records are ever transmitted to Rearview infrastructure.
2. **Untrusted input hardening:** Uploaded files and email receipts are treated as hostile input.
   - All dynamic text rendered into HTML passes through strict HTML escaping (`esc()`).
   - Currency codes are validated against an ISO-4217 allowlist before display so arbitrary text from a crafted receipt cannot inject content into formatted totals.
   - Gmail receipt parsing needs exactly one `@uber.com` From address, and when the message carries `Authentication-Results`, a DMARC, DKIM or SPF pass for uber.com.
   - Sensitive fields (`card_number`, driver names, license plates) are dropped at parse time. Street numbers are stripped from default shared card labels.
   - MBOX and ZIP parsers operate with linear-time scanning and bounded part selection to prevent memory exhaustion or regex backtracking on malformed files.
3. **Transient local storage:** Parsed rides stay in volatile browser memory and vanish on tab close, reload, or clicking **Clear my data**. For interrupted large Gmail imports, Rearview may write a temporary sync progress checkpoint (message cursor and parsed ride summaries, never the OAuth access token) to local IndexedDB (`rearview-sync-v1`). That checkpoint is cleared automatically on sync completion, after 48 hours, and immediately on **Clear my data**. The only `localStorage` key is `rearview-units`, the miles or km choice.
4. **Zero external runtime assets:** Fonts are self-hosted in `app/fonts/`. Rearview makes zero calls to Google Fonts, third-party CDNs, analytics services, or ad networks.

## Content Security Policy and HTTP Headers

Hosts that read `app/_headers` (such as Cloudflare Pages) send these headers on every response. GitHub Pages ignores that file, so there only the `<meta>` CSP and `no-referrer` tags in each page apply:

- `Content-Security-Policy`: `default-src 'none'` with explicit allowlists limited to `'self'` and Google's sign-in and Gmail endpoints (`https://accounts.google.com`, `https://gmail.googleapis.com`, `https://oauth2.googleapis.com`). All inline `<script>` and `<style>` tags are blocked (`script-src 'self' https://accounts.google.com/gsi/client; style-src-elem 'self'`).
- `X-Frame-Options: DENY` and `frame-ancestors 'none'` prevent clickjacking.
- `X-Content-Type-Options: nosniff` prevents MIME sniffing.
- `Referrer-Policy: no-referrer` prevents URL leakage on outbound links.
- `Permissions-Policy` disables camera, microphone, geolocation, payment, USB, and sensor APIs.
- `Cross-Origin-Opener-Policy: same-origin-allow-popups` isolates the browsing context while allowing the Google Identity Services OAuth popup to return its token.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` enforces HTTPS.

## OAuth Token Lifecycle and Revocation

When a user chooses the optional Gmail import path:

- Rearview requests only the read-only `https://www.googleapis.com/auth/gmail.readonly` scope via Google Identity Services (GIS) in the browser.
- The short-lived access token lives exclusively in volatile JavaScript memory. It is never written to cookies, `localStorage`, `sessionStorage`, or IndexedDB.
- Rearview revokes the active token via `https://oauth2.googleapis.com/revoke` as soon as the import finishes, errors, or is stopped by the user, and registers a `pagehide` keepalive revocation call if the tab closes mid-import.
- Users can verify or revoke access at any time at `https://myaccount.google.com/connections`.
- Google's sign-in script loads only when someone points at, focuses or clicks a Gmail button.
- The production client ID is built into `app/src/services/gmail.js`. Only on localhost can `?gclient=` swap in another client for testing.

## Reporting a Vulnerability

If you discover a security vulnerability, XSS vector, CSP bypass, parser denial-of-service issue, or privacy leak in Rearview, please report it privately:

- **Email:** `njarrar+rearview@gmail.com`
- **Subject line:** `[SECURITY] Brief summary of the issue`

Please do **not** open a public GitHub issue for security vulnerabilities, and **never** attach real Uber exports, real email receipts, or personal account data to your report. Use minimal synthetic reproducers.

We aim to acknowledge reports within 72 hours, confirm severity and remediation timelines promptly, and coordinate public disclosure after a fix is deployed.
