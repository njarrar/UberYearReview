import test from "node:test";
import assert from "node:assert/strict";
import { tripsFromCSV } from "../app/src/domain/csv.js";
import { toUSD, fxRate } from "../app/src/domain/fx.js";
import { createTripStore } from "../app/src/domain/stats.js";

const HEAD = "city_name,currency_code,request_timestamp_local,begintrip_timestamp_local,dropoff_timestamp_local,begintrip_string,destination_string,trip_distance_miles,status,original_fare_local,original_fare_usd";

test("lifetime file: Uber's _usd figure wins, blank currency falls back to the main one, totals add up in USD", () => {
  const csv = [
    HEAD,
    "Dubai,AED,2025-03-01 09:00:00,2025-03-01 09:05:00,2025-03-01 09:30:00,Mall,Home,5,completed,73.45,20.00",
    "Dubai,AED,2025-03-02 09:00:00,2025-03-02 09:05:00,2025-03-02 09:30:00,Mall,Home,5,completed,36.73,10.00",
    "Dubai,,2025-03-03 09:00:00,2025-03-03 09:05:00,2025-03-03 09:30:00,Mall,Home,5,completed,73.45,",
    "Amman,JOD,2025-03-04 09:00:00,2025-03-04 09:05:00,2025-03-04 09:30:00,Mall,Home,5,completed,7.09,10.00",
    "London,GBP,2025-03-05 09:00:00,2025-03-05 09:05:00,2025-03-05 09:30:00,Mall,Home,5,completed,15.20,"
  ].join("\n");
  const raw = tripsFromCSV(csv);
  assert.equal(raw[2].currency, "AED", "blank currency takes the file's main currency");
  const { trips, note } = toUSD(raw);
  assert.ok(trips.every(t => t.currency === "USD"));
  assert.equal(trips[0].fare, 20);
  assert.equal(trips[0].fareLocal, 73.45);
  assert.equal(trips[0].currencyLocal, "AED");
  assert.equal(trips[2].fare, 20, "AED 73.45 at the 3.6725 peg");
  assert.equal(trips[3].fare, 10);
  assert.equal(trips[4].fare, Math.round(15.2 / fxRate("GBP", 2025) * 100) / 100);
  assert.match(note, /All money is in US dollars/);
  const life = createTripStore(trips).getLife();
  assert.equal(life.currency, "USD");
  assert.ok(Math.abs(life.spend - (20 + 10 + 20 + 10 + trips[4].fare)) < 0.01);
});

test("toUSD is safe to run twice and leaves out fares with no known rate", () => {
  const csv = [
    HEAD,
    "Bangkok,THB,2025-03-01 09:00:00,2025-03-01 09:05:00,2025-03-01 09:30:00,A,B,5,completed,100,"
  ].join("\n");
  const once = toUSD(tripsFromCSV(csv));
  assert.equal(once.trips[0].fare, 0);
  assert.match(once.note, /no rate for THB/);
  const twice = toUSD(once.trips);
  assert.equal(twice.trips[0], once.trips[0]);
  assert.equal(twice.note, "");
});

test("fares written with a symbol or code are read", () => {
  const csv = [
    "request time,fare amount,fare currency,status",
    "2024-01-01 10:00:00 +0000 UTC,$12.34,USD,COMPLETED",
    "2024-01-02 10:00:00 +0000 UTC,AED 45,AED,COMPLETED"
  ].join("\n");
  const t = tripsFromCSV(csv);
  assert.equal(t[0].fare, 12.34);
  assert.equal(t[1].fare, 45);
});
