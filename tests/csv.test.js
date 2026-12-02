import test from "node:test";
import assert from "node:assert/strict";

import { csvFixtures } from "./fixtures.js";
import { parseCSV, tripsFromCSV, mergeTripLists } from "../app/src/domain/csv.js";
import { parseCsvTimestamp, lookupTimezone, toCivilDate } from "../app/src/domain/time.js";
import { makeTrip, TRIP_SOURCE, TRIP_STATUS } from "../app/src/domain/schema.js";

const pad = n => String(n).padStart(2, "0");
const dayOf = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const timeOf = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

test("parseCSV handles RFC-4180 BOM, semicolon delimiter, stray mid-field quotes, and embedded newlines", () => {
  const bomSemicolon =
    "\uFEFFcol1;col2;col3\r\n" +
    'alpha;Bob\'s "Best" Cafe;"line1\nline2 with ""quotes"""\r\n' +
    "gamma;delta;epsilon\r\n";

  const parsed = parseCSV(bomSemicolon);
  assert.equal(parsed.delimiter, ";");
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows[0], ["col1", "col2", "col3"]);
  assert.equal(parsed.rows[1][1], 'Bob\'s "Best" Cafe', "stray quotes in unquoted field preserved");
  assert.equal(parsed.rows[1][2], 'line1\nline2 with "quotes"', "embedded newline and escaped quotes preserved");
  assert.deepEqual(parsed.rows[2], ["gamma", "delta", "epsilon"]);
});

test("tripsFromCSV supports old Title Case, new snake_case, UChicago DSAR, and kilometer exports", () => {
  // 1. Old Title Case export
  const oldTitleCase = [
    "City,Product Type,Trip or Order Status,Request Time,Begin Trip Time,Begin Trip Lat,Begin Trip Lng,Begin Trip Address,Dropoff Time,Dropoff Lat,Dropoff Lng,Dropoff Address,Distance (miles),Fare Amount,Fare Currency",
    'San Francisco,UberX,COMPLETED,2021-06-10 17:55:00 +0000 UTC,2021-06-10 18:00:00 +0000 UTC,37.7749,-122.4194,"800 Fillmore St, San Francisco, CA",2021-06-10 18:22:00 +0000 UTC,37.7897,-122.4014,"1 Market St, San Francisco, CA",3.8,24.50,USD'
  ].join("\n");
  const tOld = tripsFromCSV(oldTitleCase);
  assert.equal(tOld.length, 1);
  assert.equal(tOld[0].city, "San Francisco");
  assert.equal(tOld[0].product, "UberX");
  assert.equal(tOld[0].status, "completed");
  assert.equal(tOld[0].mins, 22);
  assert.equal(tOld[0].wait, 300);
  assert.equal(tOld[0].miles, 3.8);
  assert.equal(tOld[0].fare, 24.5);
  assert.equal(tOld[0].currency, "USD");
  assert.equal(tOld[0].fromSafe, "Fillmore St");

  // 2. UChicago DSAR lowercase aliases
  const dsarCsv = [
    "trip_uuid,is_completed,begin_trip_timestamp_utc,dropoff_timestamp_utc,fare_distance_miles,fare_duration_minutes,fare_amount,currency_code,pickup_address,destination_string,product_type",
    '55555555-6666-4777-8888-999999999999,true,2023-08-12 14:00:00Z,2023-08-12 14:18:00Z,4.6,18,29.10,USD,"100 State St, Chicago, IL","O\'Hare International Airport, Chicago, IL",UberXL'
  ].join("\n");
  const tDsar = tripsFromCSV(dsarCsv);
  assert.equal(tDsar.length, 1);
  assert.equal(tDsar[0].id, "55555555-6666-4777-8888-999999999999");
  assert.equal(tDsar[0].miles, 4.6);
  assert.equal(tDsar[0].mins, 18);
  assert.equal(tDsar[0].product, "UberXL");
  assert.equal(tDsar[0].airport, true);

  // 3. Kilometer column + European semicolon & comma-decimal export
  const euroKmCsv = [
    "\uFEFFstatus;begintrip_timestamp_local;dropoff_timestamp_local;trip_distance_km;fare_amount;currency_code;begintrip_lat;begintrip_lng;dropoff_lat;dropoff_lng;begintrip_address;dropoff_address;product_type_name;city_name",
    'completed;2024-09-05 18:10:00;2024-09-05 18:30:00;10,0;24,50;EUR;48,8566;2,3522;48,8738;2,2950;"10 Rue de Rivoli, Paris";"Arc de Triomphe, Paris";Comfort;Paris'
  ].join("\n");
  const tKm = tripsFromCSV(euroKmCsv);
  assert.equal(tKm.length, 1);
  assert.ok(Math.abs(tKm[0].miles - 6.21) < 0.02, `10 km -> ~6.21 mi, got ${tKm[0].miles}`);
  assert.equal(tKm[0].fare, 24.5);
  assert.equal(tKm[0].currency, "EUR");
  assert.ok(tKm[0].a && Math.abs(tKm[0].a.lat - 48.8566) < 1e-4, "comma-decimal latitude parsed");
  assert.ok(tKm[0].a && Math.abs(tKm[0].a.lng - 2.3522) < 1e-4, "comma-decimal longitude parsed");
});

test("Status classification handles FARE_SPLIT as completed and UNCOMPLETED/NOT_COMPLETED as canceled", () => {
  const statusCsv = [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,cancellation_fee_local,currency_code,product_type_name",
    "FARE_SPLIT,2024-03-01 20:00:00,2024-03-01 20:15:00,3.2,14.50,0,USD,UberX",
    "UNCOMPLETED,2024-03-02 20:00:00,,2.0,0,5.00,USD,UberX",
    "NOT_COMPLETED,2024-03-03 20:00:00,,1.5,6.00,6.00,USD,UberX",
    "UNFULFILLED,2024-03-04 20:00:00,,0,0,0,USD,UberX"
  ].join("\n");

  const trips = tripsFromCSV(statusCsv);
  assert.equal(trips.length, 4);

  assert.equal(trips[0].status, "completed", "FARE_SPLIT is completed");
  assert.equal(trips[0].fare, 14.5);
  assert.equal(trips[0].miles, 3.2);

  assert.equal(trips[1].status, "canceled", "UNCOMPLETED is canceled");
  assert.equal(trips[1].cancelFee, 5.0);
  assert.equal(trips[1].fare, 5.0);
  assert.equal(trips[1].miles, 0, "canceled trip zeroes miles");
  assert.equal(trips[1].mins, 0, "canceled trip zeroes mins");

  assert.equal(trips[2].status, "canceled", "NOT_COMPLETED is canceled");
  assert.equal(trips[2].cancelFee, 6.0);
  assert.equal(trips[2].miles, 0);

  assert.equal(trips[3].status, "unfulfilled");
  assert.equal(trips[3].miles, 0);
});

test("Eats rows are excluded from mixed CSVs and pure Eats CSVs throw a helpful error", () => {
  const mixed = [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,currency_code,product_type_name,global_product_name,flow",
    "completed,2024-05-01 12:00:00,2024-05-01 12:20:00,4.0,22.00,USD,UberX,UberX,rides",
    "completed,2024-05-02 19:00:00,2024-05-02 19:30:00,2.0,35.00,USD,UberEATS,Marketplace,eats",
    "completed,2024-05-03 20:00:00,2024-05-03 20:25:00,1.5,18.00,USD,Uber Connect,Delivery,courier"
  ].join("\n");

  const trips = tripsFromCSV(mixed);
  assert.equal(trips.length, 1, "only the UberX ride survives Eats/delivery filtering");
  assert.equal(trips[0].product, "UberX");

  const pureEats = "restaurant_name,order_price,order_time\nTaco Place,21.00,2024-05-01 19:00:00\n";
  assert.throws(() => tripsFromCSV(pureEats), /Uber Eats/i);
});

test("Haversine fallback fills missing distance on completed rides only", () => {
  const havCsv = [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,begintrip_lat,begintrip_lng,dropoff_lat,dropoff_lng,trip_distance_miles,fare_amount,currency_code,product_type_name",
    "completed,2024-06-01 09:00:00,2024-06-01 09:20:00,47.6205,-122.3212,47.4502,-122.3088,0,48.00,USD,UberX",
    "canceled,2024-06-02 09:00:00,,47.6205,-122.3212,47.4502,-122.3088,0,5.00,USD,UberX"
  ].join("\n");

  const trips = tripsFromCSV(havCsv);
  assert.equal(trips.length, 2);
  assert.ok(trips[0].miles > 11 && trips[0].miles < 13, `Haversine distance ~11.8 mi, got ${trips[0].miles}`);
  assert.equal(trips[1].miles, 0, "canceled trip never gets Haversine miles");
});

test("All 5 TZ/DST cases work accurately and never mix local/UTC clocks", () => {
  const trips = tripsFromCSV(csvFixtures.tzDstCsv);
  // 6 rows total minus 2 rejected epoch-0 / 1969-12-31 rows = 4 valid trips
  assert.equal(trips.length, 4, "epoch-0 and 1969-12-31 rows rejected");

  // Case 1: Cross-midnight UTC -> Dubai local (sorted first: 2025-01-11 02:30)
  const dubai = trips[0];
  assert.equal(dayOf(dubai.start), "2025-01-11", "22:30 UTC Jan 10 crosses midnight to Jan 11 in Dubai");
  assert.equal(timeOf(dubai.start), "02:30", "22:30 UTC -> 02:30 AM Asia/Dubai (UTC+4)");
  assert.equal(dubai.mins, 20);

  // Case 4: Spaced offset -05:00 (2025-02-14 19:45)
  const boston = trips[1];
  assert.equal(dayOf(boston.start), "2025-02-14");
  assert.equal(timeOf(boston.start), "19:45", "spaced -05:00 offset preserves wall-clock 19:45");
  assert.equal(boston.mins, 20);

  // Case 5: Mixed local begin + UTC dropoff only (2025-05-01 20:00 local, dropoff 16:20Z)
  const mixedClock = trips[2];
  assert.equal(dayOf(mixedClock.start), "2025-05-01");
  assert.equal(timeOf(mixedClock.start), "20:00");
  assert.equal(mixedClock.mins, 0, "MUST NOT subtract dropoff_utc from begintrip_local");

  // Case 2: DST summer in New York (2025-07-15 16:00Z -> 12:00 EDT)
  const nycSummer = trips[3];
  assert.equal(dayOf(nycSummer.start), "2025-07-15");
  assert.equal(timeOf(nycSummer.start), "12:00", "16:00Z in July NYC is 12:00 EDT");
  assert.equal(nycSummer.mins, 25);

  // Direct DST winter vs summer verification (immune to host/viewer TZ)
  assert.equal(lookupTimezone(40.7128, -74.006), "America/New_York");
  assert.equal(lookupTimezone(25.2048, 55.2708), "Asia/Dubai");
  const nycWinter = parseCsvTimestamp("2025-01-15 16:00:00Z", false, 40.7128, -74.006);
  assert.equal(timeOf(nycWinter), "11:00", "16:00Z in January NYC is 11:00 EST");
  assert.equal(parseCsvTimestamp("1969-12-31 23:59:59Z", false, 47.61, -122.33), null);
  assert.equal(parseCsvTimestamp("1970-01-01 00:00:00Z", false, 47.61, -122.33), null);
});

test("mergeTripLists deduplicates across CSV and receipts without colliding distinct UUIDs", () => {
  const start = toCivilDate(2025, 4, 15, 18, 30);
  const end = toCivilDate(2025, 4, 15, 18, 50);

  const csvTrip = makeTrip({
    id: "11111111-1111-4111-8111-111111111111",
    start,
    end,
    mins: 20,
    miles: 5.0,
    fare: 0, // missing in CSV
    currency: null,
    from: "800 Fillmore St",
    to: "1 Market St",
    fromSafe: "Fillmore St",
    toSafe: "Market St",
    a: { lat: 37.777, lng: -122.431 },
    b: { lat: 37.793, lng: -122.395 },
    wait: 180,
    surge: 1.4,
    product: "Unknown",
    city: "San Francisco",
    status: TRIP_STATUS.COMPLETED,
    source: TRIP_SOURCE.CSV
  });

  const receiptSameUuid = {
    ...makeTrip({
      id: "11111111-1111-4111-8111-111111111111",
      start,
      end,
      mins: 20,
      miles: 5.0,
      fare: 31.5,
      currency: "USD",
      from: "800 Fillmore St",
      to: "1 Market St",
      fromSafe: "Fillmore St",
      toSafe: "Market St",
      product: "Comfort",
      city: "San Francisco",
      status: TRIP_STATUS.COMPLETED,
      source: TRIP_SOURCE.RECEIPT
    }),
    sentAt: new Date("2025-05-15T19:00:00Z")
  };

  // Distinct UUID at the exact same minute and place must NOT be collapsed
  const distinctUuidSameMinute = makeTrip({
    id: "22222222-2222-4222-8222-222222222222",
    start,
    end,
    mins: 15,
    miles: 3.0,
    fare: 19.0,
    currency: "USD",
    from: "800 Fillmore St",
    to: "SFO",
    fromSafe: "Fillmore St",
    toSafe: "SFO",
    product: "UberX",
    city: "San Francisco",
    status: TRIP_STATUS.COMPLETED,
    source: TRIP_SOURCE.RECEIPT
  });

  const merged = mergeTripLists([csvTrip], [receiptSameUuid, distinctUuidSameMinute]);
  assert.equal(merged.length, 2, "merges matching UUID while preserving distinct UUID at same minute");

  const first = merged.find(t => t.id === "11111111-1111-4111-8111-111111111111");
  assert.ok(first);
  assert.equal(first.source, "csv", "keeps richer CSV base");
  assert.deepEqual(first.a, { lat: 37.777, lng: -122.431 }, "preserves CSV GPS");
  assert.equal(first.surge, 1.4, "preserves CSV surge");
  assert.equal(first.fare, 31.5, "backfills fare from receipt");
  assert.equal(first.currency, "USD", "backfills currency from receipt");
  assert.equal(first.product, "Comfort", "backfills product from receipt");
  assert.equal("sentAt" in first, false, "strips internal sentAt");
});

test("87-column Uber DSAR rider_lifetime_trips schema parses begintrip_string, fare cascade, and global_product_name fallback", () => {
  const dsarCsv = [
    "city_name,currency_code,timezone,flow,product_type_name,global_product_name,request_timestamp_local,begintrip_timestamp_local,dropoff_timestamp_local,begintrip_lat,begintrip_lng,dropoff_lat,dropoff_lng,begintrip_string,destination_string,trip_distance_miles,trip_duration_seconds,status,is_completed,original_fare_local,client_upfront_fare_local,base_fare_local,per_mile_fare_local,per_minute_fare_local,toll_amount_local,tip_amount_local_currency,tip_currency_code,cancellation_fee_local,is_airport_trip",
    "Dubai,AED,Asia/Dubai,Black,UberVIP2,UberX,2025-05-01 08:55:00,2025-05-01 09:00:00,2025-05-01 09:20:00,25.2048,55.2708,25.2532,55.3657,\"12 Boulevard Plaza, Downtown Dubai, UAE\",\"Terminal 3, Dubai International Airport, UAE\",8.2,1200,completed,true,62.50,55.00,12.00,0,0,4.00,5.00,AED,,true",
    "Amman,JOD,Asia/Amman,UberX,UberSahel,Mid-Tier,2025-05-02 10:00:00,2025-05-02 10:05:00,2025-05-02 10:15:00,31.9539,35.9106,31.9632,35.9304,\"50 Rainbow St, Amman\",\"100 Abdali Blvd, Amman\",3.1,600,completed,true,,4.250,,,,,0,,,false",
    "Dubai,AED,Asia/Dubai,Black,UberSELECT,UberX,2025-05-03 14:00:00,2025-05-03 14:04:00,2025-05-03 14:18:00,25.1972,55.2744,25.0772,55.1332,\"88 Marina Walk, Dubai\",\"22 JBR Walk, Dubai\",5.4,840,completed,true,,,10.60,8.40,2.50,4.00,,,,false",
    "Dubai,AED,Asia/Dubai,Black,UberSELECT,UberX,2025-05-04 18:00:00,,,25.1972,55.2744,,,\"88 Marina Walk, Dubai\",\"\",,,rider_canceled,false,,,,,,,,,15.00,false"
  ].join("\n");

  const trips = tripsFromCSV(dsarCsv);
  assert.equal(trips.length, 4);

  // Row 1: original_fare_local + tip + begintrip_string + global_product_name fallback (UberVIP2 -> UberX)
  assert.equal(trips[0].from, "12 Boulevard Plaza");
  assert.equal(trips[0].fromSafe, "Boulevard Plaza");
  assert.equal(trips[0].to, "Terminal 3");
  assert.equal(trips[0].fare, 62.5, "original_fare_local, tip not added");
  assert.equal(trips[0].currency, "AED");
  assert.equal(trips[0].product, "UberX", "UberVIP2 falls back to global_product_name UberX");
  assert.equal(trips[0].airport, true);

  // Row 2: client_upfront_fare_local fallback + Mid-Tier -> Comfort
  assert.equal(trips[1].from, "50 Rainbow St");
  assert.equal(trips[1].fare, 4.25);
  assert.equal(trips[1].currency, "JOD");
  assert.equal(trips[1].product, "Comfort", "UberSahel falls back to global_product_name Mid-Tier -> Comfort");

  // Row 3: component sum fallback (base 10.60 + mile 8.40 + min 2.50 + toll 4.00 = 25.50)
  assert.equal(trips[2].fare, 0, "rate columns are never added up into a made-up fare");
  assert.equal(trips[2].product, "Select");

  // Row 4: rider_canceled with cancellation_fee_local
  assert.equal(trips[3].status, "canceled");
  assert.equal(trips[3].cancelFee, 15);
  assert.equal(trips[3].fare, 15);
});
