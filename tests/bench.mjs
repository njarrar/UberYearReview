#!/usr/bin/env node
/* Rearview performance benchmark suite (zero external dependencies).
 * Run directly: node tests/bench.mjs  (or npm run bench)
 * CI gate mode: node tests/bench.mjs --ci (exits non-zero on any budget violation) */

import { performance } from "node:perf_hooks";
import { receipts, eml, qp } from "./fixtures.js";
import { mboxSplitter, qpBytes } from "../app/src/domain/receipts/mime.js";
import { fromEml } from "../app/src/domain/receipts/parser.js";
import { tripsFromCSV } from "../app/src/domain/csv.js";
import { createTripStore } from "../app/src/domain/stats.js";
import { clusterPlaces } from "../app/src/domain/places.js";

const CI_MODE = process.argv.includes("--ci");

function fmtMs(ms) {
  return `${ms.toFixed(2)} ms`;
}

function fmtMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ---------- 1. 45 MB .mbox with two 20 MB non-Uber attachments ---------- */
function benchMbox45MB() {
  const uberSample = receipts.find(r => r.name === "2026-us");
  const uberEnvelope = `From 1001@xxx Tue Nov 10 15:25:57 2026\r\n${eml(uberSample)}\r\n`;

  // Pre-build a 1 MB chunk of realistic 76-char base64 lines (reused 20x per 20 MB attachment)
  const b64Line = "QWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXowMTIzNDU2Nzg5QUJDREVGR0hJSktMTU5PUFFSU1RV\r\n";
  const linesPerMb = Math.ceil((1024 * 1024) / b64Line.length);
  const oneMbChunk = b64Line.repeat(linesPerMb);

  const nonUberHeader =
    "From 9999@xxx Wed Nov 11 10:00:00 2026\r\n" +
    "From: Cloud Storage <backup@example.org>\r\n" +
    "Subject: Large 20 MB video archive\r\n" +
    "Date: Wed, 11 Nov 2026 10:00:00 +0000\r\n" +
    'Content-Type: multipart/mixed; boundary="att_b"\r\n\r\n' +
    "--att_b\r\nContent-Type: application/octet-stream\r\nContent-Transfer-Encoding: base64\r\n\r\n";
  const nonUberTail = "\r\n--att_b--\r\n";

  const smallNoiseMsg =
    "From 5555@xxx Wed Nov 11 11:00:00 2026\r\n" +
    "From: Newsletter <news@example.com>\r\n" +
    "Subject: Daily digest\r\n" +
    "Date: Wed, 11 Nov 2026 11:00:00 +0000\r\n\r\n" +
    "Here is your daily news summary.\r\n".repeat(30) +
    "\r\n";

  // Pre-build sequence of ~45 MB total stream chunks (2 x 20 MB attachments + 5 MB noise + 50 Uber emails)
  const chunks = [];
  let totalBytes = 0;
  const add = s => {
    chunks.push(s);
    totalBytes += Buffer.byteLength(s, "utf8");
  };

  for (let i = 0; i < 20; i++) add(uberEnvelope);

  // Attachment 1: 20 MB
  add(nonUberHeader);
  for (let i = 0; i < 20; i++) add(oneMbChunk);
  add(nonUberTail);

  for (let i = 0; i < 15; i++) add(uberEnvelope);

  // ~5 MB of small non-Uber messages
  const noiseReps = Math.ceil((5 * 1024 * 1024) / Buffer.byteLength(smallNoiseMsg, "utf8"));
  for (let i = 0; i < noiseReps; i++) add(smallNoiseMsg);

  // Attachment 2: 20 MB
  add(nonUberHeader);
  for (let i = 0; i < 20; i++) add(oneMbChunk);
  add(nonUberTail);

  for (let i = 0; i < 15; i++) add(uberEnvelope);

  if (typeof globalThis.gc === "function") globalThis.gc();
  const heapStart = process.memoryUsage().heapUsed;
  let peakHeap = heapStart;

  let uberCount = 0;
  let parsedCount = 0;
  const t0 = performance.now();
  const splitter = mboxSplitter(raw => {
    uberCount++;
    if (fromEml(raw)) parsedCount++;
  });

  for (let i = 0; i < chunks.length; i++) {
    splitter.push(chunks[i]);
    if ((i & 31) === 0) {
      const h = process.memoryUsage().heapUsed;
      if (h > peakHeap) peakHeap = h;
    }
  }
  splitter.end();
  const elapsedMs = performance.now() - t0;
  const heapEnd = process.memoryUsage().heapUsed;
  if (heapEnd > peakHeap) peakHeap = heapEnd;

  const totalMb = totalBytes / (1024 * 1024);
  const mbPerSec = totalMb / (elapsedMs / 1000);
  const heapDeltaBytes = Math.max(0, peakHeap - heapStart);
  const heapDeltaMb = heapDeltaBytes / (1024 * 1024);

  const pass = uberCount === 50 && parsedCount === 50 && mbPerSec > 100 && heapDeltaMb < 80;
  return {
    name: "45 MB .mbox (2x 20 MB attachments)",
    measured: `${mbPerSec.toFixed(1)} MB/s, heap +${heapDeltaMb.toFixed(1)} MB (${fmtMs(elapsedMs)}, ${uberCount}/50 parsed)`,
    budget: "> 100 MB/s & < 80 MB heap",
    pass
  };
}

/* ---------- 2. qpBytes: 1,000 x 29 KB ---------- */
function benchQpBytes() {
  const sampleHtml = receipts.find(r => r.name === "2016-dubai").html;
  const encodedUnit = qp(sampleHtml + " Taxi \uD83D\uDE95 Dubai ");
  const reps = Math.max(1, Math.ceil(29000 / encodedUnit.length));
  const payload29kb = encodedUnit.repeat(reps).slice(0, 29000);

  // Warm up JIT
  qpBytes(payload29kb);

  let totalDecoded = 0;
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) {
    totalDecoded += qpBytes(payload29kb).byteLength;
  }
  const elapsedMs = performance.now() - t0;

  return {
    name: "qpBytes (1,000 x 29 KB)",
    measured: `${fmtMs(elapsedMs)} (${fmtMb(totalDecoded)} decoded)`,
    budget: "< 250 ms",
    pass: totalDecoded > 0 && elapsedMs < 250
  };
}

/* ---------- 3. 20k-row CSV import ---------- */
function build20kCsv() {
  const header =
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,currency_code,begintrip_lat,begintrip_lng,dropoff_lat,dropoff_lng,begintrip_address,dropoff_address,product_type_name,city_name";
  const hotspots = [
    ["100 Pine St, Seattle, WA", 47.6115, -122.3372],
    ["400 Broad St, Seattle, WA", 47.6205, -122.3493],
    ["17801 International Blvd, SeaTac, WA", 47.4502, -122.3088],
    ["2001 8th Ave, Seattle, WA", 47.6156, -122.3385],
    ["5401 Ballard Ave, Seattle, WA", 47.6665, -122.3845],
    ["1201 Third Ave, Seattle, WA", 47.6075, -122.3361],
    ["800 Occidental Ave, Seattle, WA", 47.5952, -122.3316],
    ["1500 Eastlake Ave, Seattle, WA", 47.6335, -122.3265],
    ["300 Harrison St, Seattle, WA", 47.6219, -122.3517],
    ["900 Madison St, Seattle, WA", 47.6089, -122.3264],
    ["700 Bellevue Way, Bellevue, WA", 47.6164, -122.2016],
    ["2400 Airport Way, Seattle, WA", 47.5809, -122.3228],
    ["600 Stewart St, Seattle, WA", 47.6143, -122.3358],
    ["1100 Fairview Ave, Seattle, WA", 47.6295, -122.3337],
    ["4500 University Way, Seattle, WA", 47.6615, -122.3131]
  ];
  const products = ["UberX", "Comfort", "UberXL", "Black", "Green"];
  const rows = new Array(20001);
  rows[0] = header;

  for (let i = 0; i < 20000; i++) {
    const yr = 2016 + (i % 10);
    const mo = String(1 + (i % 12)).padStart(2, "0");
    const day = String(1 + (i % 28)).padStart(2, "0");
    const hr = String(7 + (i % 15)).padStart(2, "0");
    const hA = hotspots[i % hotspots.length];
    const hB = hotspots[(i * 7 + 3) % hotspots.length];
    // Deterministic +-35m GPS jitter around hotspot
    const jLatA = (hA[1] + (((i * 13) % 7) - 3) * 0.0001).toFixed(5);
    const jLngA = (hA[2] + (((i * 17) % 7) - 3) * 0.0001).toFixed(5);
    const jLatB = (hB[1] + (((i * 19) % 7) - 3) * 0.0001).toFixed(5);
    const jLngB = (hB[2] + (((i * 23) % 7) - 3) * 0.0001).toFixed(5);
    const status = i % 37 === 0 ? "canceled" : "completed";
    const miles = (1.5 + (i % 14) * 0.85).toFixed(2);
    const fare = status === "canceled" ? "5.00" : (12 + (i % 25) * 1.65).toFixed(2);
    const prod = products[i % products.length];

    rows[i + 1] =
      `${status},${yr}-${mo}-${day} ${hr}:10:00,${yr}-${mo}-${day} ${hr}:28:00,${miles},${fare},USD,${jLatA},${jLngA},${jLatB},${jLngB},"${hA[0]}","${hB[0]}",${prod},Seattle`;
  }
  return rows.join("\n");
}

function benchCsv20k(csvText) {
  // Small 20-row JIT warmup so timing reflects steady-state parsing throughput
  const warmSample = csvText.split("\n", 21).join("\n");
  tripsFromCSV(warmSample);

  const t0 = performance.now();
  const trips = tripsFromCSV(csvText);
  const elapsedMs = performance.now() - t0;

  return {
    trips,
    result: {
      name: "20k-row CSV (tripsFromCSV)",
      measured: `${fmtMs(elapsedMs)} (${trips.length.toLocaleString("en-US")} trips)`,
      budget: "< 200 ms",
      pass: trips.length === 20000 && elapsedMs < 200
    }
  };
}

/* ---------- 4. 20k-ride TripStore warm switch ---------- */
function benchTripStoreWarmSwitch(trips) {
  const store = createTripStore(trips);
  // Warm up cache for all scopes
  store.getLife();
  for (const y of store.years) {
    store.getStats(y);
    store.getPrevYtdStats(y);
  }

  // Measure warm switch across all years + lifetime
  const t0 = performance.now();
  let checksum = 0;
  for (let rep = 0; rep < 10; rep++) {
    for (const y of store.years) {
      const s = store.getStats(y);
      checksum += s.rides;
    }
    checksum += store.getLife().rides;
  }
  const totalMs = performance.now() - t0;
  const perCycleMs = totalMs / 10;

  return {
    name: "20k-ride TripStore warm switch",
    measured: `${fmtMs(perCycleMs)} / full cycle (${fmtMs(totalMs)} for 110 lookups)`,
    budget: "< 5 ms",
    pass: checksum > 0 && perCycleMs < 5
  };
}

/* ---------- 5. 40k-point precision-7 geohash clustering ---------- */
function benchCluster40k(trips) {
  // 20,000 trips x 2 endpoints (a & b) = 40,000 GPS points
  const t0 = performance.now();
  const clustered = clusterPlaces(trips, 150);
  const elapsedMs = performance.now() - t0;

  const endpoints = clustered.reduce((n, t) => n + (t.a ? 1 : 0) + (t.b ? 1 : 0), 0);
  return {
    name: "40k-pt precision-7 geohash clustering",
    measured: `${fmtMs(elapsedMs)} (${endpoints.toLocaleString("en-US")} GPS endpoints)`,
    budget: "< 500 ms",
    pass: endpoints === 40000 && elapsedMs < 500
  };
}

/* ---------- Runner ---------- */
const results = [];
results.push(benchMbox45MB());
results.push(benchQpBytes());

const csvText = build20kCsv();
const csvOut = benchCsv20k(csvText);
results.push(csvOut.result);
results.push(benchTripStoreWarmSwitch(csvOut.trips));
results.push(benchCluster40k(csvOut.trips));

console.log("\nRearview v2 Performance Benchmarks");
console.log("=".repeat(96));
for (const r of results) {
  const tag = r.pass ? "PASS" : "FAIL";
  console.log(`[${tag}] ${r.name.padEnd(38)} | ${r.measured.padEnd(34)} | budget: ${r.budget}`);
}
console.log("=".repeat(96));

const failed = results.filter(r => !r.pass);
if (failed.length) {
  console.error(`\n${failed.length} benchmark(s) missed budget.`);
  if (CI_MODE) process.exit(1);
} else {
  console.log(`\nAll ${results.length} benchmarks passed within budget.`);
}
