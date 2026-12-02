---
name: Receipt or CSV layout bug
about: Report an Uber email receipt or CSV layout that Rearview did not parse correctly
title: "[parser] "
labels: ["receipt-parser"]
---

> **STOP: Do NOT paste or attach a real Uber receipt, `.eml`, `.mbox`, `.csv`, or `.zip` file.**
> Public GitHub issues are permanently indexed. You must sanitize every personal detail below before submitting.

## Mandatory PII Sanitization Checklist

Check every box before submitting this issue:

- [ ] Replaced my full name, email address, and `To:` / `Delivered-To:` headers with dummy values (for example `rider@example.com`)
- [ ] Removed all `Received:`, `ARC-*`, `DKIM-Signature`, and personal mail routing headers
- [ ] Replaced pickup and drop-off street addresses with generic placeholders (for example `100 Pine St, Seattle, WA` and `Downtown Station`)
- [ ] Removed driver name, driver photo URL, license plate number, and vehicle description
- [ ] Removed payment details and replaced any card last-4 digits with `1234`
- [ ] Removed or replaced trip UUIDs, invoice numbers, and map image URLs containing coordinates or tokens
- [ ] Verified that the date format, currency symbol/code, and overall row structure still reproduce the parsing issue

## Environment

- **Source:** (Uber `.zip` / Uber `.csv` / Gmail API / `.eml` / `.mbox`)
- **Receipt or export year:** (for example `2025`)
- **Language and country:** (for example `English, UAE` or `Arabic, Saudi Arabia`)
- **Currency shown on receipt:** (for example `AED`, `USD`, `GBP`, `JOD`)
- **Browser and OS:** (for example `Safari 17 on iOS 17` or `Chrome 130 on macOS`)

## What Happened

Describe which field was missing, skipped, or parsed incorrectly (for example: fare read as `0`, pickup/drop-off swapped, canceled trip counted as completed, or receipt ignored completely).

## Expected Result

Describe the expected trip values for the sanitized snippet below.

## Sanitized Snippet

Paste only the sanitized plain-text lines or minimal HTML table structure needed to reproduce the issue:

```text
Subject: Your Monday evening trip with Uber
Date: Mon, 09 Nov 2026 20:45:00 +0000

Total | AED 62.00
8:10 PM | 100 Pine St, Sample City
8:32 PM | Sample Airport Terminal 1
```
