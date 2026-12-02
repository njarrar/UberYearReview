# Contributing to Rearview

Thank you for helping improve Rearview. Because Rearview handles personal trip history and email receipts, privacy discipline and browser compatibility are mandatory for every contribution.

## Zero Real PII Rule (Non-Negotiable)

Never commit, attach to an issue, or paste into a pull request any real user data:

- No real Uber `.csv` or `.zip` data exports
- No real `.eml` or `.mbox` email dumps
- No real `*-stats.json` files
- No real home or work street addresses, trip UUIDs, driver names, license plates, payment card digits, or personal email headers (`To:`, `Delivered-To:`, `Received:`, `ARC-*`, `DKIM-Signature`)

`.gitignore` blocks `*.csv`, `*.zip`, `*.eml`, `*.mbox`, and `*-stats.json` locally, and CI fails any pull request containing those files.

## Sanitized Fixture Policy

When adding support for a new Uber CSV schema or email receipt layout, build a minimal synthetic fixture in `tests/` instead of using a real file:

1. Replace all names and emails with fictional placeholders (for example `rider@example.com`, `Driver Alex`).
2. Replace pickup and drop-off addresses with public landmarks or fictional street numbers (for example `100 Pine St, Seattle, WA`, `Pike Place Market`).
3. Replace trip UUIDs and invoice IDs with synthetic values (for example `00000000-0000-4000-8000-000000000001`).
4. Strip routing and personal authentication headers except the structural `From:`, `Subject:`, `Date:`, and minimal synthetic `Authentication-Results:` fields required to exercise the parser.
5. Replace payment digits with `1234` and use round synthetic fares while preserving the exact currency symbol, decimal separator, and HTML/table layout structure.
6. Add test assertions covering `.eml`, `.mbox`, and Gmail API message formats when adding a new receipt template.

## Engineering Guardrails

Every change under `app/` must follow these constraints:

- **Zero external runtime dependencies:** Do not introduce external CDN scripts, Google Fonts URLs (`fonts.googleapis.com` / `fonts.gstatic.com`), analytics, or runtime npm dependencies.
- **No RegExp lookbehinds in `app/src/`:** Never use `(?<=...)` or `(?<!...)` so Safari versions older than 16.4 do not throw a syntax error at parse time.
- **Strict CSP compliance:** Never add inline `<script>` or `<style>` tags to `app/index.html`, `app/privacy.html`, or `app/terms.html`.
- **Civil-date timezone invariance:** Trip dates use UTC date containers (`getUTCFullYear`, `getUTCHours`, etc.) so output is identical in every browser and CI timezone.
- **Plain, direct prose:** Keep UI copy and documentation clear and concise. Do not use em-dashes in copy or docs.

## Local Setup and Verification

Rearview uses native ES modules with zero build step and requires **Node.js 20 or newer**.

```sh
# Check Node version
node -v

# Run the full unit test suite
npm test

# Run CSV and MBOX performance benchmarks
npm run bench

# Verify privacy, CSP, lookbehind, and repository hygiene rules
npm run check:privacy

# Serve app/ locally on http://127.0.0.1:8000 with production-like CSP headers
npm run serve

# Optional: download the 5 self-hosted WOFF2 font binaries into app/fonts/
npm run fetch-fonts
```

## Pull Request Checklist

Before opening a pull request:

- [ ] `npm test` passes cleanly
- [ ] `npm run bench` passes within performance budgets
- [ ] `npm run check:privacy` reports zero errors
- [ ] All new test fixtures are 100% synthetic and contain zero real PII
- [ ] Changes touch only the relevant scope (`app/`, `tests/`, `docs/`, or `scripts/`)

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
