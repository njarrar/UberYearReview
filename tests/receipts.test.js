import test from "node:test";
import assert from "node:assert/strict";

import {
  receipts,
  multilingualReceipts,
  multiStopReceipt,
  hostileFixtures,
  row,
  table,
  page,
  eml,
  mbox,
  gmail
} from "./fixtures.js";

import {
  fromEml,
  fromGmailMessage,
  parseReceipt,
  mergeTrips,
  pendingBodyParts
} from "../app/src/domain/receipts/parser.js";
import {
  mboxSplitter,
  mimeBodies,
  qpBytes,
  decodeBytes,
  decodeWords,
  b64Bytes
} from "../app/src/domain/receipts/mime.js";
import { parseMoney, isMoneyLike } from "../app/src/domain/receipts/money.js";
import {
  extractUberAddr,
  isUberFrom,
  isAuthenticatedUberGmail
} from "../app/src/domain/receipts/sender.js";
import { cityOf, cleanProduct } from "../app/src/domain/normalize.js";

const pad = n => String(n).padStart(2, "0");
const dayOf = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const timeOf = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

function assertTripMatches(name, t, want) {
  if (want === null) {
    assert.equal(t, null, `${name}: expected null (skipped)`);
    return;
  }
  assert.ok(t, `${name}: expected parsed trip, got null`);
  for (const [k, v] of Object.entries(want)) {
    let got;
    if (k === "day") got = dayOf(t.start);
    else if (k === "time") got = timeOf(t.start);
    else if (k === "endTime") {
      assert.ok(t.end, `${name}: expected end Date`);
      got = timeOf(t.end);
    } else {
      got = t[k];
    }
    if (typeof v === "number") {
      assert.ok(Math.abs(got - v) < 0.02, `${name}.${k}: got ${got}, want ${v}`);
    } else {
      assert.equal(got, v, `${name}.${k}`);
    }
  }
  if (t.end) {
    assert.ok(t.end.getTime() >= t.start.getTime(), `${name}: dropoff before pickup`);
  }
}

test("Legacy 2013-2026 receipt layouts parse identically across .eml and Gmail API", () => {
  for (let i = 0; i < receipts.length; i++) {
    const r = receipts[i];
    if (!("expect" in r)) continue;
    assertTripMatches(`${r.name} (.eml)`, fromEml(eml(r)), r.expect);
    assertTripMatches(`${r.name} (gmail)`, fromGmailMessage(gmail(r, i)), r.expect);
  }
});

test("Raw-HTML Trip UUID extraction recovers 2016-dubai UUID from <a href> before tag stripping", () => {
  const dubai = receipts.find(r => r.name === "2016-dubai");
  const parsedEml = fromEml(eml(dubai));
  const parsedGmail = fromGmailMessage(gmail(dubai, 1));
  assert.equal(parsedEml.id, "11111111-2222-4333-8444-555555555555");
  assert.equal(parsedGmail.id, "11111111-2222-4333-8444-555555555555");
});

test("Full .mbox streaming split with odd chunk size, parse, and 2017 tip merge", () => {
  const found = [];
  const sp = mboxSplitter(raw => found.push(fromEml(raw)));
  const text = mbox(receipts);
  for (let i = 0; i < text.length; i += 997) {
    sp.push(text.slice(i, i + 997));
  }
  sp.end();

  const trips = mergeTrips(found);
  const wantCount = receipts.filter(r => r.expect).length;
  assert.equal(found.length, receipts.length, "every Uber message reached the parser");
  assert.equal(trips.length, wantCount, "tip merges into 2017 trip and Eats is skipped");

  const t17 = trips.find(t => t.year === 2017);
  assert.ok(t17, "2017 trip exists");
  assert.equal(t17.fare, 35.2, "updated tip receipt fare wins");
  assert.equal(t17.id, "22222222-3333-4444-8555-666666666666");

  for (let i = 1; i < trips.length; i++) {
    assert.ok(trips[i].start.getTime() >= trips[i - 1].start.getTime(), "trips sorted chronologically");
  }
});

test("International currency parser handles 25+ valid formats and rejects false positives", () => {
  const validCases = [
    ["$44.10", 44.1, "USD"],
    ["AED58.50", 58.5, "AED"],
    ["SAR 27.40November 15, 2023", 27.4, "SAR"],
    ["CA$1,234.50", 1234.5, "CAD"],
    ["12,50 €", 12.5, "EUR"],
    ["1.250,50 €", 1250.5, "EUR"],
    ["1 250,50 €", 1250.5, "EUR"],
    ["24,50 $", 24.5, "USD"],
    ["JOD 4.140", 4.14, "JOD"],
    ["JOD 4,140", 4.14, "JOD"],
    ["KWD 3.250", 3.25, "KWD"],
    ["CLP 4.500", 4500, "CLP"],
    ["IDR 50.000", 50000, "IDR"],
    ["₹1,23,456.00", 123456, "INR"],
    ["Rs. 1,250.00", 1250, "INR"],
    ["£18.40", 18.4, "GBP"],
    ["R$ 23,90", 23.9, "BRL"],
    ["¥1,500", 1500, "JPY"],
    ["CHF 28.50", 28.5, "CHF"],
    ["S/. 35.00", 35, "PEN"],
    ["42,50 zł", 42.5, "PLN"],
    ["140 kr", 140, "SEK"],
    ["د.إ 58.50", 58.5, "AED"],
    ["د.إ ٥٨٫٥٠", 58.5, "AED"],
    ["-$12.50", -12.5, "USD"],
    ["$-12.50", -12.5, "USD"],
    ["($12.50)", -12.5, "USD"],
    ["\u2212$12.50", -12.5, "USD"],
    ["-12,50 €", -12.5, "EUR"],
    ["\u200F$44.10", 44.1, "USD"],
    ["AED\u200E 58.50", 58.5, "AED"],
    ["\u202A£18.40\u202C", 18.4, "GBP"]
  ];

  for (const [input, wantAmt, wantCur] of validCases) {
    const got = parseMoney(input);
    assert.ok(got, `expected money match for ${JSON.stringify(input)}`);
    assert.ok(
      Math.abs(got.amount - wantAmt) < 1e-6,
      `${input}: amount got ${got.amount}, want ${wantAmt}`
    );
    assert.equal(got.currency, wantCur, `${input}: currency`);
    assert.equal(isMoneyLike(input), true);
  }

  const invalidCases = [
    "TOTALS$44",
    "USA$44",
    "APT 4B",
    "TRY 4B",
    "DXB 00000",
    "Abu Bakr 14",
    "12:00 USD",
    "USD 12:00",
    "12 EURope",
    "12 krone",
    "Flight BA 140",
    ""
  ];

  for (const bad of invalidCases) {
    const got = parseMoney(bad);
    assert.equal(got, null, `expected rejection for ${JSON.stringify(bad)}, got ${JSON.stringify(got)}`);
    assert.equal(isMoneyLike(bad), false);
  }
});

test("Non-ride emails (Eats body, Uber One, promo, monthly statement, refund, Total savings) are handled safely", () => {
  // Eats body even with generic subject
  const eatsBody = parseReceipt({
    subject: "Your receipt from Uber",
    html: page(table(row("March 1, 2025"), row("Thanks for ordering, Sam"), row("Order subtotal", "$18.00"), row("Delivery fee", "$3.00"), row("Total", "$21.00")))
  });
  assert.equal(eatsBody, null, "Eats body must be rejected");

  // Uber One membership receipt
  const uberOne = parseReceipt({
    subject: "Your Uber One membership receipt",
    html: page(table(row("March 5, 2025"), row("Uber One membership renewal"), row("Total", "$9.99")))
  });
  assert.equal(uberOne, null, "Uber One must be rejected");

  // Promo email
  const promo = parseReceipt({
    subject: "Special promo code for your next week",
    html: page(table(row("March 8, 2025"), row("Total savings", "$15.00"), row("Use code RIDE15")))
  });
  assert.equal(promo, null, "Promo email must be rejected");

  // Monthly statement
  const monthly = parseReceipt({
    subject: "Your monthly statement is ready",
    html: page(table(row("March 31, 2025"), row("Monthly billing statement"), row("Total", "$412.50")))
  });
  assert.equal(monthly, null, "Monthly statement must be rejected");

  // Standalone refund notice with negative total
  const refund = parseReceipt({
    subject: "Refund for your Uber trip",
    html: page(table(row("March 12, 2025"), row("Fare adjustment credit issued"), row("Total", "-$14.50")))
  });
  assert.equal(refund, null, "Standalone negative refund must be skipped");

  // Ride receipt with "Total savings" line before real "Total" line: Total wins over Total savings
  const withSavings = parseReceipt({
    subject: "Your Thursday evening trip with Uber",
    html: page(
      table(
        row("March 20, 2025 7:00 PM"),
        row("Thanks for riding, Sam"),
        row("Total savings", "$15.00"),
        row("You saved $15.00 with Uber One"),
        row("Total", "$42.30"),
        row("UberX", "5.10 miles", "18 min"),
        row("7:05 PM", "100 Pine St, Seattle, WA"),
        row("7:23 PM", "200 Oak St, Seattle, WA")
      )
    )
  });
  assert.ok(withSavings, "valid ride with savings line parses");
  assert.equal(withSavings.fare, 42.3, "real Total wins over Total savings");
});

test("Multilingual receipts (Arabic, French, Spanish, German, Portuguese) parse across .eml and Gmail", () => {
  for (let i = 0; i < multilingualReceipts.length; i++) {
    const r = multilingualReceipts[i];
    assertTripMatches(`${r.name} (.eml)`, fromEml(eml(r)), r.expect);
    assertTripMatches(`${r.name} (gmail)`, fromGmailMessage(gmail(r, i)), r.expect);
  }

  // Arabic receipt with Eastern Arabic digits after Arabic label/currency prefix (exposes normalizeDigits prefix bug)
  const arEasternFare = parseReceipt({
    subject: "رحلتك مع أوبر يوم السبت",
    html: page(
      table(row("١٥ مارس ٢٠٢٥")) +
      table(row("الإجمالي", "د.إ ٤٥٫٥٠")) +
      table(row("Comfort", "٨٫٥ كم", "٢٢ دقيقة")) +
      table(row("٨:٣٠ م", "Dubai Mall - Dubai - United Arab Emirates")) +
      table(row("٨:٥٢ م", "Dubai Marina - Dubai - United Arab Emirates"))
    )
  });
  assert.ok(arEasternFare, "Arabic receipt with Eastern Arabic digits after prefix text parses");
  assert.equal(arEasternFare.currency, "AED");
  assert.equal(arEasternFare.fare, 45.5);
});

test("Multi-stop receipt uses first stop as pickup and final stop as dropoff", () => {
  const trip = fromEml(eml(multiStopReceipt));
  assertTripMatches("multi-stop (.eml)", trip, multiStopReceipt.expect);
  const tripGmail = fromGmailMessage(gmail(multiStopReceipt, 99));
  assertTripMatches("multi-stop (gmail)", tripGmail, multiStopReceipt.expect);
});

test("Midnight rollover works via request clock and via sentAt fallback", () => {
  const midnight = receipts.find(r => r.name === "2026-midnight");
  const t1 = fromEml(eml(midnight));
  assert.equal(dayOf(t1.start), "2026-03-15");
  assert.equal(timeOf(t1.start), "00:06");

  // Rollover anchored to sentAt when header has only calendar date (no request time)
  const t2 = parseReceipt({
    subject: "Your Saturday night trip with Uber",
    sentAt: new Date("2026-03-15T01:30:00Z"),
    html: page(
      table(
        row("Mar 14, 2026"),
        row("Thanks for riding, Sam"),
        row("Total", "$19.00"),
        row("UberX", "3.0 miles", "12 min"),
        row("12:15 AM", "100 Main St, Seattle, WA"),
        row("12:27 AM", "500 Lake St, Seattle, WA")
      )
    )
  });
  assert.ok(t2);
  assert.equal(dayOf(t2.start), "2026-03-15", "pickup after midnight rolls over via sentAt");
  assert.equal(timeOf(t2.start), "00:15");
  assert.equal(timeOf(t2.end), "00:27");
});

test("mergeTrips handles null old.sentAt and backfills missing details from earlier copy", () => {
  const id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const baseStart = new Date(Date.UTC(2025, 4, 10, 19, 0));

  const oldNoSent = {
    id,
    start: baseStart,
    end: new Date(Date.UTC(2025, 4, 10, 19, 20)),
    year: 2025,
    mins: 20,
    miles: 5.5,
    fare: 25.0,
    cancelFee: 0,
    currency: "USD",
    from: "100 Pine St",
    to: "200 Oak St",
    fromSafe: "Pine St",
    toSafe: "Oak St",
    a: null,
    b: null,
    wait: 0,
    surge: 1,
    airport: false,
    product: "Comfort",
    city: "Seattle",
    status: "completed",
    source: "receipt",
    sentAt: null
  };

  const incomingTip = {
    ...oldNoSent,
    fare: 30.0,
    from: "Unknown",
    to: "Unknown",
    fromSafe: "Unknown",
    toSafe: "Unknown",
    product: "Unknown",
    city: "Unknown",
    miles: 0,
    mins: 0,
    sentAt: new Date("2025-05-11T09:00:00Z")
  };

  const merged = mergeTrips([oldNoSent, incomingTip]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].fare, 30.0, "dated tip replaces null old.sentAt");
  assert.equal(merged[0].from, "100 Pine St", "backfills missing from");
  assert.equal(merged[0].to, "200 Oak St", "backfills missing to");
  assert.equal(merged[0].product, "Comfort", "backfills missing product");
  assert.equal(merged[0].city, "Seattle", "backfills missing city");
  assert.equal(merged[0].miles, 5.5, "backfills missing miles");
  assert.equal(merged[0].mins, 20, "backfills missing mins");
  assert.equal("sentAt" in merged[0], false, "internal sentAt stripped from output");

  // Both sentAt null -> higher fare wins
  const bothNull = mergeTrips([oldNoSent, { ...oldNoSent, fare: 33.5, sentAt: null }]);
  assert.equal(bothNull.length, 1);
  assert.equal(bothNull[0].fare, 33.5);
});

test("EOF closing MIME boundary without trailing newline extracts HTML cleanly", () => {
  const bodies = mimeBodies(hostileFixtures.eofClosingBoundaryEml);
  assert.ok(bodies.html.includes("$19.25"), "HTML body extracted before EOF --boundary--");
  const trip = fromEml(hostileFixtures.eofClosingBoundaryEml);
  assert.ok(trip, "trip parsed from EOF closing boundary email");
  assert.equal(trip.fare, 19.25);
  assert.equal(trip.from, "100 First Ave");
  assert.equal(trip.to, "500 Terry Ave");
});

test("Quoted-printable preserves 4-byte UTF-8 emojis and RFC 2045 soft breaks with trailing space", () => {
  const decoded = decodeBytes(qpBytes("Taxi =F0=9F=9A=95 and \uD83D\uDE97= \r\nOK"), "utf-8");
  assert.equal(decoded, "Taxi \uD83D\uDE95 and \uD83D\uDE97OK");

  const trip = fromEml(hostileFixtures.emojiQpEml);
  assert.ok(trip);
  assert.equal(trip.fare, 15.75);
  assert.ok(trip.from.includes("\uD83D\uDE95"), "4-byte taxi emoji preserved in pickup address");
  assert.ok(trip.to.includes("\uD83C\uDF0A"), "4-byte wave emoji preserved in dropoff address");

  // Also test RFC 2047 encoded words and tolerant b64Bytes
  assert.equal(decodeWords("=?UTF-8?Q?Your_trip_with_Uber_=F0=9F=9A=95?="), "Your trip with Uber \uD83D\uDE95");
  assert.doesNotThrow(() => b64Bytes("!!!invalid***base64==="));
});

test("Latin-1 / Latin-9 / Windows-1252 charsets decode pound and euro symbols accurately", () => {
  const gbpTrip = fromEml(hostileFixtures.latin1PoundEml);
  assert.ok(gbpTrip);
  assert.equal(gbpTrip.currency, "GBP");
  assert.equal(gbpTrip.fare, 22.5);
  assert.equal(gbpTrip.city, "London");

  const latin9Eur = fromEml(hostileFixtures.latin9EuroEml);
  assert.ok(latin9Eur);
  assert.equal(latin9Eur.currency, "EUR");
  assert.equal(latin9Eur.fare, 31.2);
  assert.equal(latin9Eur.city, "Paris");

  const win1252Eur = fromEml(hostileFixtures.latin1EuroEml);
  assert.ok(win1252Eur);
  assert.equal(win1252Eur.currency, "EUR", "Windows-1252 0x80 must decode to U+20AC Euro");
  assert.equal(win1252Eur.fare, 31.2);
  assert.equal(win1252Eur.city, "Paris");
});

test("mboxSplitter handles >8 KB (10 KB ARC/DKIM) headers and unescaped '\\nFrom ' prose lines", () => {
  const mboxText = hostileFixtures.buildLongHeaderAndUnescapedFromMbox();
  assert.ok(mboxText.indexOf("From: Uber Receipts") > 9500, "From header sits past 9.5 KB");

  const kept = [];
  const sp = mboxSplitter(raw => kept.push(raw));
  for (let i = 0; i < mboxText.length; i += 512) {
    sp.push(mboxText.slice(i, i + 512));
  }
  sp.end();

  assert.equal(kept.length, 1, "keeps 10 KB-header Uber email and skips non-Uber email");
  assert.ok(kept[0].includes("From downtown to the pier was smooth."), "unescaped '\\nFrom ' prose line did not split message");
  const trip = fromEml(kept[0]);
  assert.ok(trip, "Uber message with 10 KB headers parses cleanly");
  assert.equal(trip.fare, 18);
  assert.equal(trip.from, "100 Pine St");
  assert.equal(trip.to, "200 Pier Way");
});

test("cityOf and cleanProduct handle international addresses and UberX Priority", () => {
  assert.equal(cityOf("Jumeirah Beach Rd - Dubai - United Arab Emirates"), "Dubai");
  assert.equal(cityOf("King Fahd Road, Olaya, Riyadh 12211, Saudi Arabia"), "Riyadh");
  assert.equal(cityOf("Rainbow St - Amman - Jordan"), "Amman");
  assert.equal(cityOf("10 Upper Street, London N1 0PQ, UK"), "London");
  assert.equal(cityOf("800 Fillmore St, San Francisco, CA 94117, USA"), "San Francisco");
  assert.equal(cityOf("1500 Castro St, Mountain View, CA"), "Mountain View");
  assert.equal(cityOf("1 George St, Sydney NSW 2000, Australia"), "Sydney");
  assert.equal(cityOf("Via Roma 10, Milano MI, Italy"), "Milano");
  assert.equal(cityOf("47.6205, -122.3212"), "Unknown");
  assert.equal(cityOf("12345"), "Unknown");

  assert.equal(cleanProduct("UberX Priority"), "UberX Priority");
  assert.equal(cleanProduct("Priority Pickup"), "UberX Priority");
  assert.equal(cleanProduct("UberSELECT"), "Select");
  assert.equal(cleanProduct("UberXL"), "UberXL");
  assert.equal(cleanProduct("Uber Comfort"), "Comfort");
  assert.equal(cleanProduct("Uber Black SUV"), "Black");
  assert.equal(cleanProduct("Uber Green"), "Green");
  assert.equal(cleanProduct("UberX Share"), "UberPool");
  assert.equal(cleanProduct("UberX"), "UberX");
  assert.equal(cleanProduct("Unknown"), "Unknown");
});

test("pendingBodyParts caps attachment fetches to at most 1 HTML and 1 text part with charset", () => {
  const msg = {
    payload: {
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "text/html",
          headers: [{ name: "Content-Type", value: 'text/html; charset="iso-8859-1"' }],
          body: { attachmentId: "att-html-1" }
        },
        {
          mimeType: "text/html",
          headers: [{ name: "Content-Type", value: "text/html; charset=utf-8" }],
          body: { attachmentId: "att-html-2" }
        },
        {
          mimeType: "text/plain",
          headers: [{ name: "Content-Type", value: "text/plain; charset=windows-1252" }],
          body: { attachmentId: "att-txt-1" }
        },
        {
          mimeType: "text/plain",
          headers: [{ name: "Content-Type", value: "text/plain; charset=utf-8" }],
          body: { attachmentId: "att-txt-2" }
        },
        {
          mimeType: "application/pdf",
          body: { attachmentId: "att-pdf-1" }
        }
      ]
    }
  };

  const parts = pendingBodyParts(msg);
  assert.deepEqual(parts, [
    { id: "att-html-1", charset: "iso-8859-1" },
    { id: "att-txt-1", charset: "windows-1252" }
  ]);

  // Inline HTML body already present -> does not request second HTML attachment
  const inlineMsg = {
    payload: {
      mimeType: "multipart/alternative",
      parts: [
        { mimeType: "text/html", body: { data: "PGh0bWw+" } },
        { mimeType: "text/html", body: { attachmentId: "att-html-extra" } }
      ]
    }
  };
  assert.deepEqual(pendingBodyParts(inlineMsg), []);
});

test("Sender authentication rejects display-name spoofing, multi-From, lookalikes, and failed Gmail checks", () => {
  assert.equal(extractUberAddr("Uber Receipts <noreply@uber.com>"), "noreply@uber.com");
  assert.equal(extractUberAddr("uber.uae@uber.com"), "uber.uae@uber.com");
  assert.equal(extractUberAddr("Uber <receipts@email.uber.com>"), "receipts@email.uber.com");

  assert.equal(extractUberAddr('"uber.com" <evil@attacker.test>'), null);
  assert.equal(extractUberAddr('"noreply@uber.com" <evil@attacker.test>'), null);
  assert.equal(extractUberAddr("noreply@uber.com (spoof) <evil@attacker.test>"), null);
  assert.equal(extractUberAddr("Uber <noreply@notuber.com>"), null);
  assert.equal(extractUberAddr("Uber <noreply@uber.com.evil.test>"), null);
  assert.equal(extractUberAddr("noreply@uber.com, evil@attacker.test"), null);
  assert.equal(isUberFrom('"uber.com" <evil@attacker.test>'), false);

  // Spoofed year-2099 receipt rejected in both .eml and Gmail
  assert.equal(fromEml(eml(hostileFixtures.spoofedYear2099)), null);
  assert.equal(fromGmailMessage(gmail(hostileFixtures.spoofedYear2099, 0)), null);

  // Valid Uber From + passing auth
  assert.equal(
    isAuthenticatedUberGmail([
      { name: "From", value: "Uber Receipts <noreply@uber.com>" },
      { name: "Authentication-Results", value: "mx.google.com; dmarc=pass header.from=uber.com" }
    ]),
    true
  );

  // No check results at all (mail moved in from another mailbox): the From line decides
  assert.equal(
    isAuthenticatedUberGmail([{ name: "From", value: "Uber Receipts <noreply@uber.com>" }]),
    true
  );
  assert.equal(
    isAuthenticatedUberGmail([{ name: "From", value: "Uber <noreply@uber.com.evil.test>" }]),
    false
  );

  // DMARC fail rejected
  assert.equal(
    isAuthenticatedUberGmail([
      { name: "From", value: "Uber Receipts <noreply@uber.com>" },
      { name: "Authentication-Results", value: "mx.google.com; dmarc=fail header.from=uber.com; dkim=pass header.d=uber.com" }
    ]),
    false
  );

  // Misaligned DKIM rejected
  assert.equal(
    isAuthenticatedUberGmail([
      { name: "From", value: "Uber Receipts <noreply@uber.com>" },
      { name: "Authentication-Results", value: "mx.google.com; dkim=pass header.d=attacker.test" }
    ]),
    false
  );

  // Duplicate From headers rejected
  assert.equal(
    isAuthenticatedUberGmail([
      { name: "From", value: "Uber Receipts <noreply@uber.com>" },
      { name: "From", value: "Attacker <evil@attacker.test>" },
      { name: "Authentication-Results", value: "mx.google.com; dmarc=pass header.from=uber.com" }
    ]),
    false
  );

  // A real Uber receipt with no check results (moved in from another mailbox) still reads
  const valid2026 = receipts.find(r => r.name === "2026-us");
  assert.ok(fromGmailMessage(gmail(valid2026, 0, { authenticated: false })));
});
