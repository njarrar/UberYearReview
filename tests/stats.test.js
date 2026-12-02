import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { csvFixtures } from "./fixtures.js";
import { tripsFromCSV } from "../app/src/domain/csv.js";
import { makeTrip, TRIP_SOURCE, TRIP_STATUS } from "../app/src/domain/schema.js";
import { toCivilDate } from "../app/src/domain/time.js";
import { fmtMoney, stripStreetNumber } from "../app/src/domain/normalize.js";
import { clusterPlaces, createPrivacyRedactor } from "../app/src/domain/places.js";
import {
  createTripStore,
  computeStats,
  safeDelta,
  buildFacts,
  mileRef
} from "../app/src/domain/stats.js";
import { sampleTrips } from "../app/src/domain/sample.js";
import { buildCardsData, renderCardHtml } from "../app/src/ui/cards.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("Multi-currency ledger tracks per-year native currency, 0/2/3 dp formatting, cancelSpend, and matched denominators", () => {
  const trips = tripsFromCSV(csvFixtures.multiCurrencyCsv);
  const store = createTripStore(trips);
  const life = store.getLife();

  assert.ok(life);
  assert.equal(life.rides, 9, "9 completed rides across 4 years");
  assert.equal(life.canceled, 2, "2 canceled rides with fees");
  assert.equal(life.isMultiCurrency, true);
  assert.equal(life.currency, "GBP", "GBP has most completed rides (3)");

  // Per-year native currencies and cancelSpend inclusion
  assert.equal(life.years[2022].currency, "USD");
  assert.equal(life.years[2022].spend, 65, "USD 25 + 35 + 5 cancel fee");
  assert.equal(life.years[2023].currency, "AED");
  assert.equal(life.years[2023].spend, 150, "AED 60 + 75 + 15 cancel fee");
  assert.equal(life.years[2024].currency, "JPY");
  assert.equal(life.years[2024].spend, 7000, "JPY 2800 + 4200");
  assert.equal(life.years[2025].currency, "GBP");
  assert.ok(Math.abs(life.years[2025].spend - 74) < 1e-6, "GBP 24.50 + 31.20 + 18.30");

  // Single-year stats verify rideSpend vs cancelSpend and matched paidRides denominator
  const s2022 = store.getStats(2022);
  assert.equal(s2022.isMultiCurrency, false);
  assert.equal(s2022.currency, "USD");
  assert.equal(s2022.rideSpend, 60);
  assert.equal(s2022.cancelSpend, 5);
  assert.equal(s2022.spend, 65);
  assert.equal(s2022.paidRides, 2);
  assert.equal(s2022.avgFare, 30, "avgFare = rideSpend / paidRides (60 / 2)");

  // Lifetime avgFare only divides primary currency (GBP) spend by GBP paidRides (3)
  assert.equal(life.paidRides, 3);
  assert.ok(Math.abs(life.avgFare - 74 / 3) < 1e-6);

  // ISO 0/2/3 decimal formatting
  assert.equal(fmtMoney(4200, "JPY", true), "¥4,200");
  assert.equal(fmtMoney(25.5, "USD", true), "$25.50");
  assert.match(fmtMoney(4.14, "JOD", true), /4\.140/, "3-decimal currency formats 3 dp");
});

test("Zero-mile, zero-min, zero-fare dataset is completely null-safe in stats and cards", () => {
  const trips = tripsFromCSV(csvFixtures.zeroStatsCsv);
  const store = createTripStore(trips);
  const s = store.getStats(2025);

  assert.ok(s);
  assert.equal(s.rides, 6);
  assert.equal(s.miles, 0);
  assert.equal(s.mins, 0);
  assert.equal(s.spend, 0);
  assert.equal(s.avgFare, 0);
  assert.equal(s.avgMph, 0);
  assert.equal(s.shortMi, null);
  assert.equal(s.longMi, null);
  assert.equal(s.shortMin, null);
  assert.equal(s.longMin, null);
  assert.equal(s.priciest, null);
  assert.equal(s.cheapest, null);
  assert.equal(s.worstPerMi, null);
  assert.equal(s.fastest, null);

  const redactor = createPrivacyRedactor(s, {});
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
  for (const card of cards) {
    const html = renderCardHtml(card);
    assert.ok(!/\bNaN\b/.test(html), `${card.id} must not render NaN`);
    assert.ok(!/\bInfinity\b/.test(html), `${card.id} must not render Infinity`);
    assert.ok(!/\bundefined\b/.test(html), `${card.id} must not render undefined`);
  }
});

test("All-canceled dataset returns clean empty state across stats, TripStore, and cards", () => {
  const trips = tripsFromCSV(csvFixtures.allCanceledCsv);
  assert.equal(trips.length, 4);
  assert.equal(computeStats(trips, "all"), null);

  const store = createTripStore(trips);
  assert.deepEqual(store.years, []);
  assert.equal(store.getLife(), null);
  assert.equal(store.getStats(2025), null);

  const cards = buildCardsData({ storyYear: 2025, stats: null, life: null });
  assert.deepEqual(cards, []);
});

test("YTD same-period YoY (getPrevYtdStats) and actual elapsedWeeks avoid Dec vs May skew", () => {
  const currYear = new Date().getUTCFullYear();
  const prevYear = currYear - 1;
  const twoYearsAgo = currYear - 2;

  const mk = (y, mo0, d, fare = 20) =>
    makeTrip({
      start: toCivilDate(y, mo0, d, 10, 0),
      end: toCivilDate(y, mo0, d, 10, 20),
      mins: 20,
      miles: 5,
      fare,
      currency: "USD",
      from: "Home",
      to: "Office",
      city: "Seattle",
      product: "UberX",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    });

  const trips = [
    // Two years ago: full year (4 rides)
    mk(twoYearsAgo, 1, 10),
    mk(twoYearsAgo, 5, 10),
    mk(twoYearsAgo, 8, 10),
    mk(twoYearsAgo, 11, 28),
    // Previous year: 3 rides by May 15 + 5 rides later in the year (8 total)
    mk(prevYear, 0, 12),
    mk(prevYear, 2, 18),
    mk(prevYear, 4, 15),
    mk(prevYear, 6, 1),
    mk(prevYear, 7, 15),
    mk(prevYear, 9, 10),
    mk(prevYear, 10, 20),
    mk(prevYear, 11, 28),
    // Current year (partial year ending May 15): 4 rides
    mk(currYear, 0, 10),
    mk(currYear, 1, 20),
    mk(currYear, 3, 5),
    mk(currYear, 4, 15)
  ];

  const store = createTripStore(trips);
  const currStats = store.getStats(currYear);
  assert.equal(currStats.isPartialYear, true, "year ending May 15 is partial");
  assert.ok(
    currStats.elapsedWeeks > 17 && currStats.elapsedWeeks < 19,
    `actual elapsedWeeks ~18 (not 52), got ${currStats.elapsedWeeks}`
  );

  const prevYtd = store.getPrevYtdStats(currYear);
  assert.ok(prevYtd);
  assert.equal(prevYtd.rides, 3, "same-period YTD counts only Jan 1 to May 15 of previous year");

  // Full completed prior year compares against full twoYearsAgo
  const prevFull = store.getStats(prevYear);
  assert.equal(prevFull.isPartialYear, false);
  const prevOfPrev = store.getPrevYtdStats(prevYear);
  assert.equal(prevOfPrev.rides, 4, "completed year compares full year vs full year");

  // Single-day span clamps elapsedWeeks to at least 1
  const singleDay = computeStats([mk(prevYear, 3, 1)], prevYear);
  assert.equal(singleDay.elapsedWeeks, 1);
});

test("safeDelta is zero-safe and never produces +Infinity% or NaN%", () => {
  assert.equal(safeDelta(10, 0), null);
  assert.equal(safeDelta(0, 0), null);
  assert.equal(safeDelta(NaN, 10), null);
  assert.equal(safeDelta(10, NaN), null);
  assert.equal(safeDelta(10, -5), null);
  assert.equal(safeDelta(Infinity, 10), null);

  assert.deepEqual(safeDelta(125, 100), { ratio: 0.25, pctText: "+25%", dir: "up" });
  assert.deepEqual(safeDelta(75, 100), { ratio: -0.25, pctText: "-25%", dir: "down" });
  assert.deepEqual(safeDelta(100, 100), { ratio: 0, pctText: "0%", dir: "flat" });
});

test("6,000 mph outlier quarantine protects fastest, avgMph, longMi, and computes true p50 medians", () => {
  const mk = (day, miles, mins, fare) =>
    makeTrip({
      start: toCivilDate(2025, 3, day, 12, 0),
      end: toCivilDate(2025, 3, day, 12, mins),
      mins,
      miles,
      fare,
      currency: "USD",
      from: "100 Main St",
      to: "200 Oak St",
      city: "Seattle",
      product: "UberX",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    });

  const trips = [
    mk(1, 5, 15, 20),       // 20 mph
    mk(2, 10, 20, 24),      // 30 mph
    mk(3, 15, 20, 26),      // 45 mph (legitimate fastest)
    mk(4, 8, 16, 22),       // 30 mph
    mk(5, 500, 5, 9999)     // 6,000 mph corrupt GPS outlier & $9,999 fare spike
  ];

  const s = computeStats(trips, 2025);
  assert.equal(s.outlierCount, 1, "6,000 mph ride quarantined");
  assert.equal(s.fastest.miles, 15, "fastest excludes 6,000 mph outlier");
  assert.equal(s.longMi.miles, 15, "longMi excludes >300 mi outlier");
  assert.ok(s.avgMph > 25 && s.avgMph < 40, `avgMph excludes 6,000 mph outlier, got ${s.avgMph}`);

  // True p50 medians immune to $9,999 outlier (sorted fares: 20, 22, 24, 26, 9999 -> p50 = 24)
  assert.equal(s.medianFare, 24);
  // Sorted mins: 5, 15, 16, 20, 20 -> p50 = 16
  assert.equal(s.medianMins, 16);
});

test("Unknown endpoints, products, and cities are excluded from rankings and place counts", () => {
  const trips = [
    makeTrip({
      start: toCivilDate(2025, 1, 1, 9, 0),
      mins: 15,
      miles: 4,
      fare: 20,
      currency: "USD",
      from: "Unknown",
      to: "Unknown",
      city: "Unknown",
      product: "Unknown",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.RECEIPT
    }),
    makeTrip({
      start: toCivilDate(2025, 1, 2, 9, 0),
      mins: 15,
      miles: 4,
      fare: 20,
      currency: "USD",
      from: "Unknown",
      to: "500 Pine St",
      city: "Seattle",
      product: "UberX",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.RECEIPT
    })
  ];

  const s = computeStats(trips, 2025);
  assert.equal(s.places, 1, "only non-Unknown place counted");
  assert.deepEqual(s.dests.map(d => d.k), ["500 Pine St"]);
  assert.deepEqual(s.routes, [], "route with Unknown origin excluded");
  assert.deepEqual(s.products.map(p => p.k), ["UberX"]);
  assert.deepEqual(s.cities.map(c => c.k), ["Seattle"]);
});

test("Precision-7 geohash clusterPlaces merges nearby pickup pins within 150m without mutating input", () => {
  const mk = (day, a, from, b, to) =>
    makeTrip({
      start: toCivilDate(2025, 2, day, 18, 0),
      mins: 15,
      miles: 4,
      fare: 30,
      currency: "AED",
      from,
      to,
      a,
      b,
      city: "Dubai",
      product: "Comfort",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    });

  // 3 nearby Dubai Mall pins (< 80m apart) + 1 faraway Marina pin (~18 km away)
  const raw = [
    mk(1, { lat: 25.1972, lng: 55.2744 }, "The Dubai Mall - Main Entrance", { lat: 25.0805, lng: 55.1403 }, "Dubai Marina"),
    mk(2, { lat: 25.1975, lng: 55.2747 }, "Dubai Mall Fountain Views", { lat: 25.0806, lng: 55.1404 }, "Dubai Marina"),
    mk(3, { lat: 25.1974, lng: 55.2745 }, "25.19740, 55.27450", { lat: 25.0805, lng: 55.1403 }, "Dubai Marina")
  ];
  const origFrom0 = raw[0].from;
  const clustered = clusterPlaces(raw, 150);

  assert.equal(raw[0].from, origFrom0, "input trips are not mutated");
  assert.equal(clustered[0].fromSafe, "Dubai Mall");
  assert.equal(clustered[1].fromSafe, "Dubai Mall");
  assert.equal(clustered[2].fromSafe, "Dubai Mall", "raw coord pin inherits modal cluster name");
  assert.equal(clustered[0].toSafe, "Dubai Marina", "distant cluster stays separate");
});

test("createPrivacyRedactor redacts Home, keeps deterministic Spot N, produces unlinkable barcode seed, and supports custom nicknames", () => {
  const trips = sampleTrips();
  const store = createTripStore(trips);
  const life = store.getLife();

  // hidePlaces: true -> NO "Home" exemption!
  const hidden = createPrivacyRedactor(life, {
    hidePlaces: true,
    hideMoney: true,
    nicknames: { Home: "My Condo" }
  });

  const redactedHome = hidden.place("Home", "Home");
  assert.match(redactedHome, /^Spot \d+$/, '"Home" must be redacted to Spot N when hidePlaces is true');
  assert.notEqual(redactedHome, "Home");
  assert.notEqual(redactedHome, "My Condo", "hidePlaces overrides custom nicknames");
  assert.equal(hidden.place("Home", "Home"), redactedHome, "deterministic across calls");
  assert.match(hidden.city("Seattle"), /^City \d+$/);
  assert.equal(hidden.money(42.5, "USD", true), "\u2022\u2022\u2022");

  // Unlinkable barcode seed: independent of rides & spend, unique across redactor instances
  const seedA1 = hidden.barCodeSeed(2025, 10, 250);
  const seedA2 = hidden.barCodeSeed(2025, 999, 99999);
  assert.equal(seedA1, seedA2, "barcode seed does not encode actual rides or spend");

  const hidden2 = createPrivacyRedactor(life, { hidePlaces: true });
  const seedB = hidden2.barCodeSeed(2025, 10, 250);
  assert.notEqual(seedA1, seedB, "distinct redactor instances generate distinct salted seeds");

  // Custom nicknames work when hidePlaces is false
  const named = createPrivacyRedactor(life, {
    hidePlaces: false,
    nicknames: { Office: "HQ", "800 Fillmore St": "Studio" }
  });
  assert.equal(named.place("Office", "Office"), "HQ");
  assert.equal(named.place("800 Fillmore St", stripStreetNumber("800 Fillmore St")), "Studio");
  assert.equal(named.place("800 Fillmore St", ""), "Studio");
});

test("sampleTrips() maintains determinism, leap-year safety, zero spillover, and canceled-zero invariants", () => {
  const a = sampleTrips();
  const b = sampleTrips();
  assert.equal(a.length, b.length);
  assert.ok(a.length > 1000);

  const dec2_2026 = toCivilDate(2026, 11, 2, 9, 0).getTime();
  let canceledCount = 0;

  for (let i = 0; i < a.length; i++) {
    const t = a[i];
    assert.equal(t.id, b[i].id, "deterministic generation");
    assert.equal(t.start.getTime(), b[i].start.getTime());

    const m = /^sample-(\d{4})-/.exec(t.id);
    assert.ok(m, `unexpected sample id ${t.id}`);
    const targetYr = Number(m[1]);
    assert.equal(t.year, targetYr, `no year spillover for ${t.id}`);
    assert.equal(t.start.getUTCFullYear(), targetYr, `UTC year matches target for ${t.id}`);
    if (targetYr === 2026) {
      assert.ok(t.start.getTime() <= dec2_2026, "2026 sample rides stay within YTD ceiling");
    }
    if (i > 0) {
      assert.ok(t.start.getTime() >= a[i - 1].start.getTime(), "sorted chronologically");
    }
    if (t.status === "canceled") {
      canceledCount++;
      assert.equal(t.miles, 0, "canceled sample trip has 0 miles");
      assert.equal(t.mins, 0, "canceled sample trip has 0 mins");
      assert.equal(t.end, null, "canceled sample trip has null end");
      assert.equal(t.fare, t.cancelFee, "canceled sample fare equals cancelFee");
    }
  }
  assert.ok(canceledCount > 0, "sample includes canceled trips");

  // Also sanity-check buildFacts and mileRef for both mi and km
  const store = createTripStore(a);
  const s2025 = store.getStats(2025);
  const facts = buildFacts(s2025, store.getLife(), { unit: "km" }, createPrivacyRedactor(store.getLife(), {}));
  assert.ok(facts.length >= 3 && facts.length <= 8);
  assert.ok(mileRef(3.2, "km").includes("km"));
  assert.ok(mileRef(3.2, "mi").includes("miles"));
  assert.equal(mileRef(0), "Just getting started.");
});

test("cards.js supports Light Year 5-card mode, Card 5 no street lines, and Card 7 light aesthetic + privacy", () => {
  const mk = (day, miles, mins, from, to) =>
    makeTrip({
      start: toCivilDate(2025, 5, day, 14, 0),
      end: toCivilDate(2025, 5, day, 14, mins),
      mins,
      miles,
      fare: 24,
      currency: "USD",
      from,
      to,
      fromSafe: stripStreetNumber(from),
      toSafe: stripStreetNumber(to),
      city: "Seattle",
      product: "UberX",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.CSV
    });

  // 1. Light Year Mode (3 rides -> 5 curated cards)
  const lightTrips = [
    mk(1, 2.0, 10, "800 Fillmore St", "Home"),
    mk(2, 4.5, 18, "Home", "1 Market St"),
    mk(3, 6.2, 24, "1 Market St", "SEA Airport")
  ];
  const lightStats = computeStats(lightTrips, 2025);
  const lightCards = buildCardsData({
    storyYear: 2025,
    stats: lightStats,
    life: lightStats,
    redactor: createPrivacyRedactor(lightStats, {}),
    unit: "mi"
  });
  assert.equal(lightCards.length, 5, "1..5 rides renders 5-card Light Year Mode");
  assert.deepEqual(
    lightCards.map(c => c.id),
    ["k-cover", "k-punch", "k-odo", "k-plate", "k-pass"]
  );

  // 2. Full 13-card deck: verify Card 5 (no street lines) and Card 7 (conditional walk note, pin clamp, Home redaction)
  const fullLongShortTrips = [
    mk(1, 2.5, 12, "800 Fillmore St", "Home"),
    mk(2, 3.0, 14, "Home", "1 Market St"),
    mk(3, 4.0, 16, "800 Fillmore St", "200 Pine St"),
    mk(4, 5.0, 20, "Home", "300 Olive Way"),
    mk(5, 8.0, 28, "Home", "400 Pike St"),
    mk(6, 99.0, 99, "Home", "500 Far Ave")
  ];
  const fullStats = computeStats(fullLongShortTrips, 2025);
  const hiddenRedactor = createPrivacyRedactor(fullStats, { hidePlaces: true });
  const fullCards = buildCardsData({
    storyYear: 2025,
    stats: fullStats,
    life: fullStats,
    redactor: hiddenRedactor,
    unit: "mi"
  });
  assert.equal(fullCards.length, 13);

  // Card 5: Highway Exit Signs
  const card5 = fullCards.find(c => c.id === "k-exit");
  assert.ok(card5.innerHtml.includes("gantry-post"), "Card 5 has steel gantry posts");
  assert.ok(card5.innerHtml.includes("EXIT 1"), "Card 5 has EXIT tabs");
  assert.ok(!card5.innerHtml.includes("road-bg"), "Card 5 has NO .road-bg element");
  assert.ok(!card5.innerHtml.includes('class="road"'), "Card 5 has NO .road street element");
  assert.ok(!card5.innerHtml.includes("800 Fillmore"), "Card 5 strips house numbers / respects privacy");

  // Card 7: Tape Measure (shortest = 2.5 mi >= 1.2 mi -> NO "You could have walked.")
  const card7 = fullCards.find(c => c.id === "k-tape");
  assert.ok(!card7.innerHtml.includes("You could have walked."), "walk copy omitted when shortMi >= 1.2 mi");
  assert.ok(!card7.innerHtml.includes("Home"), "Card 7 redacts Home when hidePlaces is true");
  // Check pin clamp within [10%, 90%] even when longMi = 99 mi and longMin = 99 min
  const pinLefts = [...card7.innerHtml.matchAll(/class="pin pill-pin[^"]*"\s+style="left:([\d.]+)%"/g)].map(m => Number(m[1]));
  assert.equal(pinLefts.length, 4, "4 clamped pill pins (2 distance + 2 duration)");
  for (const pctVal of pinLefts) {
    assert.ok(pctVal >= 10 && pctVal <= 90, `Card 7 pin left ${pctVal}% must be clamped within [10%, 90%]`);
  }

  // Card 7 with shortMi < 1.2 mi -> includes "You could have walked."
  const shortWalkTrips = [...fullLongShortTrips.slice(0, 5), mk(7, 0.6, 5, "Home", "Corner Market")];
  const shortWalkStats = computeStats(shortWalkTrips, 2025);
  const shortWalkCards = buildCardsData({
    storyYear: 2025,
    stats: shortWalkStats,
    life: shortWalkStats,
    redactor: createPrivacyRedactor(shortWalkStats, {}),
    unit: "mi"
  });
  const card7Short = shortWalkCards.find(c => c.id === "k-tape");
  assert.ok(card7Short.innerHtml.includes("You could have walked."), "walk copy appears when shortMi < 1.2 mi");

  // Static CSS / Canvas aesthetic invariants for Card 5 & Card 7
  const tokensCss = fs.readFileSync(path.join(ROOT, "app/styles/tokens.css"), "utf8");
  const cardsCss = fs.readFileSync(path.join(ROOT, "app/styles/cards.css"), "utf8");
  const exportJs = fs.readFileSync(path.join(ROOT, "app/src/services/export.js"), "utf8");

  assert.match(tokensCss, /--card-tape-bg:\s*#E4E6EB/i, "Card 7 keeps original #E4E6EB light gray background");
  assert.match(exportJs, /tapeBg:\s*["']#E4E6EB["']/i, "Canvas Card 7 keeps #E4E6EB light gray background");
  assert.ok(!/cutting[- ]?mat/i.test(cardsCss), "Card 7 CSS has no green cutting mat");
  assert.ok(!/steel[- ]?hook/i.test(cardsCss), "Card 7 CSS has no riveted steel hook");

  // Card 5 CSS has no yellow road stripe styling
  const exitSectionStart = cardsCss.indexOf("CARD 5: HIGHWAY EXIT SIGNS");
  const exitSectionEnd = cardsCss.indexOf("CARD 6:");
  assert.ok(exitSectionStart >= 0 && exitSectionEnd > exitSectionStart);
  const exitCss = cardsCss.slice(exitSectionStart, exitSectionEnd);
  assert.ok(!/repeating-linear-gradient/i.test(exitCss), "Card 5 CSS has no dashed road center stripe");
});
