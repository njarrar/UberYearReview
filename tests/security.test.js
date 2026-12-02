import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { hostileFixtures, page, table, row } from "./fixtures.js";
import { tripsFromCSV } from "../app/src/domain/csv.js";
import { makeTrip, TRIP_SOURCE, TRIP_STATUS } from "../app/src/domain/schema.js";
import { toCivilDate } from "../app/src/domain/time.js";
import { fmtMoney, safeCurrency } from "../app/src/domain/normalize.js";
import { createTripStore, computeStats } from "../app/src/domain/stats.js";
import { createPrivacyRedactor } from "../app/src/domain/places.js";
import {
  htmlToLines,
  textToLines,
  decodeEntities,
  parseHeaders
} from "../app/src/domain/receipts/mime.js";
import { parseMoney } from "../app/src/domain/receipts/money.js";
import { parseReceipt, fromGmailMessage } from "../app/src/domain/receipts/parser.js";
import { PROD_CLIENT_ID, resolveGoogleClientId } from "../app/src/services/gmail.js";
import { buildCardsData, renderCardHtml } from "../app/src/ui/cards.js";
import { renderBarChart, renderRouteMapSvg } from "../app/src/ui/charts.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test("Live XSS assertion: hostile CSV currency_code and fields produce zero unescaped HTML tags across fmtMoney, cards.js, and charts.js", () => {
  const payload = "<img src=x onerror=alert(1)>";
  assert.equal(safeCurrency(payload), null);
  const formatted = fmtMoney(42.5, payload, true);
  assert.ok(!formatted.includes("<img"), "fmtMoney never echoes untrusted currency text");
  assert.equal(formatted, "42.50");

  const trips = tripsFromCSV(hostileFixtures.xssCurrencyCsv);
  assert.equal(trips.length, 6);
  assert.ok(trips[0].currency === null || /^[A-Z]{3}$/.test(trips[0].currency), "XSS currency_code rejected by safeCurrency");

  const store = createTripStore(trips);
  const s = store.getStats(2025);
  const redactor = createPrivacyRedactor(s, { hidePlaces: false, hideMoney: false });
  const cards = buildCardsData({
    storyYear: 2025,
    stats: s,
    life: s,
    prev: null,
    redactor,
    unit: "mi",
    isSample: false
  });
  assert.equal(cards.length, 13);

  function assertNoInjectedHtmlOrHandlers(markup, label) {
    assert.equal(/<img\b/i.test(markup), false, `${label}: raw <img tag found`);
    assert.equal(/<script\b/i.test(markup), false, `${label}: raw <script tag found`);
    assert.equal(/<iframe\b/i.test(markup), false, `${label}: raw <iframe tag found`);

    // Tokenize every real HTML/SVG open tag and verify zero inline event-handler attributes (on*)
    let i = 0;
    while (i < markup.length) {
      const lt = markup.indexOf("<", i);
      if (lt < 0) break;
      const gt = markup.indexOf(">", lt + 1);
      if (gt < 0) break;
      const tag = markup.slice(lt + 1, gt).trim();
      i = gt + 1;
      if (!tag || tag.startsWith("/") || tag.startsWith("!")) continue;

      // Strip tag name and quoted attribute values; inspect only real attribute names
      const afterName = tag.replace(/^[A-Za-z][A-Za-z0-9:-]*/, "");
      const attrsOnly = afterName.replace(/="[^"]*"/g, " ").replace(/='[^']*'/g, " ");
      assert.equal(
        /\bon[a-z]+\s*=/i.test(attrsOnly) || /\bon[a-z]+\b/i.test(attrsOnly),
        false,
        `${label}: injected event handler attribute in <${tag}>`
      );
    }
  }

  for (const card of cards) {
    assertNoInjectedHtmlOrHandlers(renderCardHtml(card), `Card ${card.id}`);
  }

  // Test charts.js directly with hostile tag and attribute-breakout inputs
  const breakout = '" onerror="alert(9)" onload="alert(10)';
  const barSvg = renderBarChart({
    vals: [10, 25, 15],
    labels: [payload, '<script>alert(1)</script>', breakout],
    fmt: v => fmtMoney(v, payload, true),
    tipLabel: i => `${payload}-${breakout}-${i}`,
    note: () => `Peak ${payload} ${breakout}`,
    title: `Chart ${payload} ${breakout}`
  });
  const mapSvg = renderRouteMapSvg(s, redactor);

  assertNoInjectedHtmlOrHandlers(barSvg, "renderBarChart SVG");
  assertNoInjectedHtmlOrHandlers(mapSvg, "renderRouteMapSvg SVG");
});

test("40 KB ReDoS timing gate finishes well under 50 ms", () => {
  const input = hostileFixtures.redosHtml40kb;
  assert.ok(input.length >= 35000, `expected ~40 KB ReDoS input, got ${input.length} bytes`);

  const t0 = performance.now();
  const lines = htmlToLines(input);
  const tLines = textToLines("Total " + " ".repeat(20000) + "$99.00");
  decodeEntities("&" + "a".repeat(20000) + "; &amp;");
  parseMoney("TOTAL" + " ".repeat(20000) + "USD 12.50");
  parseReceipt({
    subject: "Your Monday trip with Uber",
    html: input,
    sentAt: new Date("2025-05-01T12:00:00Z")
  });
  const elapsed = performance.now() - t0;

  assert.ok(Array.isArray(lines));
  assert.ok(Array.isArray(tLines));
  assert.ok(elapsed < 50, `ReDoS timing gate exceeded: ${elapsed.toFixed(2)} ms >= 50 ms`);
});

test("resolveGoogleClientId locks production hosts to PROD_CLIENT_ID and validates localhost overrides", () => {
  const validOverride = "123456789012-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com";

  // Production host: always locked to PROD_CLIENT_ID
  assert.equal(
    resolveGoogleClientId({ hostname: "rearview.najeeb.net", search: `?gclient=${validOverride}` }),
    PROD_CLIENT_ID
  );
  // Arbitrary external or lookalike host: always locked
  assert.equal(
    resolveGoogleClientId({ hostname: "evil.attacker.test", search: `?gclient=${validOverride}` }),
    PROD_CLIENT_ID
  );
  assert.equal(
    resolveGoogleClientId({ hostname: "localhost.attacker.test", search: `?gclient=${validOverride}` }),
    PROD_CLIENT_ID
  );

  // Localhost with valid override: allowed
  assert.equal(
    resolveGoogleClientId({ hostname: "localhost", search: `?gclient=${validOverride}` }),
    validOverride
  );
  assert.equal(
    resolveGoogleClientId({ hostname: "127.0.0.1", search: `?gclient=${validOverride}` }),
    validOverride
  );

  // Localhost with malformed or hostile override: rejected -> PROD_CLIENT_ID
  assert.equal(
    resolveGoogleClientId({ hostname: "localhost", search: "?gclient=<script>alert(1)</script>" }),
    PROD_CLIENT_ID
  );
  assert.equal(
    resolveGoogleClientId({ hostname: "127.0.0.1", search: "?gclient=not-a-google-client-id" }),
    PROD_CLIENT_ID
  );
});

test("Zero RegExp lookbehinds across app/src/** for Safari <16.4 compatibility", () => {
  const srcFiles = walkFiles(path.join(ROOT, "app/src")).filter(f => /\.m?js$/.test(f));
  assert.ok(srcFiles.length >= 15, "expected app/src JS modules");

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(content.includes("(?<="), false, `Positive lookbehind found in ${path.relative(ROOT, file)}`);
    assert.equal(content.includes("(?<!"), false, `Negative lookbehind found in ${path.relative(ROOT, file)}`);
  }
});

test("Zero external font or tracker domains across app/**", () => {
  const banned = [
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "google-analytics.com",
    "googletagmanager.com",
    "analytics.google.com",
    "doubleclick.net",
    "segment.com",
    "mixpanel.com",
    "plausible.io",
    "posthog.com",
    "sentry.io",
    "cdn.jsdelivr.net",
    "unpkg.com",
    "cdnjs.cloudflare.com"
  ];
  const textExts = new Set([".html", ".css", ".js", ".mjs", ".json", ".svg", ".txt", ".md"]);
  const appFiles = walkFiles(path.join(ROOT, "app"));
  assert.ok(appFiles.length > 0);

  for (const file of appFiles) {
    const ext = path.extname(file).toLowerCase();
    const base = path.basename(file);
    if (!textExts.has(ext) && base !== "_headers") continue;
    const content = fs.readFileSync(file, "utf8");
    for (const domain of banned) {
      assert.equal(
        content.includes(domain),
        false,
        `Forbidden external domain ${domain} found in ${path.relative(ROOT, file)}`
      );
    }
  }
});

test("Zero inline <script> or <style> elements in app/*.html and strict CSP in app/_headers", () => {
  const htmlFiles = walkFiles(path.join(ROOT, "app")).filter(f => f.endsWith(".html"));
  assert.ok(htmlFiles.length >= 3, "expected index.html, privacy.html, terms.html");

  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(/<style\b/i.test(content), false, `Inline <style> found in ${path.relative(ROOT, file)}`);
    assert.equal(
      /<script\b(?![^>]*\bsrc=)/i.test(content),
      false,
      `Inline <script> found in ${path.relative(ROOT, file)}`
    );
  }

  const headers = fs.readFileSync(path.join(ROOT, "app/_headers"), "utf8");
  assert.ok(headers.includes("default-src 'none'"), "CSP locks default-src 'none'");
  assert.ok(headers.includes("frame-ancestors 'none'"), "CSP blocks framing");
  assert.ok(headers.includes("object-src 'none'"), "CSP blocks object plugins");
  assert.ok(headers.includes("style-src-elem 'self'"), "CSP blocks injected <style> elements");
});

test("Zero em-dashes (U+2014) across app/**, docs/**, tests/**, and root markdown docs", () => {
  const textExts = new Set([".html", ".css", ".js", ".mjs", ".json", ".svg", ".txt", ".md"]);
  const targets = [
    ...walkFiles(path.join(ROOT, "app")),
    ...walkFiles(path.join(ROOT, "docs")),
    ...walkFiles(path.join(ROOT, "tests")),
    path.join(ROOT, "README.md"),
    path.join(ROOT, "PLAN.md"),
    path.join(ROOT, "SECURITY.md"),
    path.join(ROOT, "CONTRIBUTING.md")
  ].filter(f => fs.existsSync(f) && fs.statSync(f).isFile());

  for (const file of targets) {
    const ext = path.extname(file).toLowerCase();
    const base = path.basename(file);
    if (!textExts.has(ext) && base !== "_headers") continue;
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      content.includes("\u2014"),
      false,
      `Literal em-dash (U+2014) found in ${path.relative(ROOT, file)}`
    );
  }
});

test("Prototype collision (__proto__, toString, constructor, valueOf) immunity across parsers and stats", () => {
  // 1. parseHeaders returns null-prototype object and never pollutes Object.prototype
  const h = parseHeaders(
    "__proto__: polluted\r\n" +
    "constructor: evil\r\n" +
    "toString: bad\r\n" +
    "hasOwnProperty: nope\r\n" +
    "From: Uber Receipts <noreply@uber.com>\r\n"
  );
  assert.equal(Object.getPrototypeOf(h), null);
  assert.equal(({}).polluted, undefined, "Object.prototype not polluted");
  assert.equal(h.from, "Uber Receipts <noreply@uber.com>");

  // 2. fromGmailMessage safely handles prototype-named header keys
  const msg = {
    id: "proto1",
    internalDate: String(Date.parse("2025-05-01T12:00:00Z")),
    payload: {
      mimeType: "text/html",
      headers: [
        { name: "__proto__", value: "polluted" },
        { name: "toString", value: "evil" },
        { name: "constructor", value: "evil" },
        { name: "From", value: "Uber Receipts <noreply@uber.com>" },
        { name: "Subject", value: "Your Thursday trip with Uber" },
        { name: "Authentication-Results", value: "mx.google.com; dmarc=pass header.from=uber.com" }
      ],
      body: {
        data: Buffer.from(
          page(
            table(
              row("May 1, 2025 10:00 AM"),
              row("Thanks for riding, Sam"),
              row("Total", "$14.00"),
              row("UberX", "2.0 miles", "9 min"),
              row("10:05 AM", "100 Main St, Seattle, WA"),
              row("10:14 AM", "200 Pine St, Seattle, WA")
            )
          ),
          "utf8"
        ).toString("base64url")
      }
    }
  };
  const parsed = fromGmailMessage(msg);
  assert.ok(parsed);
  assert.equal(parsed.fare, 14);
  assert.equal(({}).polluted, undefined);

  // 3. decodeEntities does not resolve Object.prototype keys as HTML entities
  assert.equal(decodeEntities("&__proto__; &constructor; &toString; &valueOf;"), "&__proto__; &constructor; &toString; &valueOf;");

  // 4. parseReceipt date scanner does not treat "constructor" or "toString" as a month name
  const bogusDateReceipt = parseReceipt({
    subject: "Your Monday trip with Uber",
    html: page(table(row("constructor 12, 2025"), row("toString 12, 2025"), row("Total", "$10.00")))
  });
  assert.equal(bogusDateReceipt, null);

  // 5. computeStats and createPrivacyRedactor handle prototype-named places/cities safely
  const protoTrips = [
    makeTrip({
      start: toCivilDate(2025, 4, 1, 9, 0),
      mins: 10,
      miles: 3,
      fare: 15,
      currency: "USD",
      from: "__proto__",
      to: "toString",
      city: "constructor",
      product: "UberX",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    }),
    makeTrip({
      start: toCivilDate(2025, 4, 2, 9, 0),
      mins: 12,
      miles: 4,
      fare: 18,
      currency: "USD",
      from: "valueOf",
      to: "hasOwnProperty",
      city: "__proto__",
      product: "Comfort",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    })
  ];
  const stats = computeStats(protoTrips, 2025);
  assert.ok(stats);
  assert.equal(stats.rides, 2);
  const red = createPrivacyRedactor(stats, { hidePlaces: true });
  assert.match(red.place("__proto__", "__proto__"), /^Spot \d+$/);
  assert.match(red.city("constructor"), /^City \d+$/);
});

test("Control characters and invalid code points (&#0;, &#1;, &#x1f;, &#xD800;, &#x110000;) are rejected in decodeEntities", () => {
  const cleaned = decodeEntities("A&#0;B&#1;C&#x00;D&#x07;E&#x1F;F&#127;G&#x85;H&#xD800;I&#x110000;J\u0000\u0007K");
  assert.equal(cleaned, "ABCDEFGHIJK");

  // Legitimate numeric and 4-byte emoji entities still decode properly
  assert.equal(decodeEntities("&#65;&#x20;&#x1F695;&amp;&euro;&pound;"), "A \uD83D\uDE95&€£");
});

test("money parser stays fast on long digit runs inside an email", async () => {
  const { parseMoney } = await import("../app/src/domain/receipts/money.js");
  for (const body of ["Total " + "1".repeat(40000) + " x", "Total " + "1,111".repeat(10000) + " AED"]) {
    const t0 = performance.now();
    parseMoney(body);
    assert.ok(performance.now() - t0 < 200, "parseMoney took too long");
  }
});
