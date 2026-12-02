/* Run with: node mockup/test/receipts.test.js */
"use strict";
const assert = require("node:assert/strict");
const RR = require("../receipts.js");
const { receipts, eml, mbox, gmail } = require("./fixtures.js");

let fails = 0;
const pad = n => String(n).padStart(2, "0");
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function check(name, t, want) {
  try {
    if (want === null) { assert.equal(t, null, "should be skipped"); return; }
    assert.ok(t, "no trip parsed");
    for (const [k, v] of Object.entries(want)) {
      const got = k === "day" ? dayOf(t.start) : k === "time" ? timeOf(t.start) : t[k];
      if (typeof v === "number") assert.ok(Math.abs(got - v) < 0.02, `${k}: got ${got}, want ${v}`);
      else assert.equal(got, v, `${k}`);
    }
    if (t.end) assert.ok(t.end >= t.start, "drop-off before pickup");
  } catch (e) { fails++; console.log(`FAIL ${name}: ${e.message}`); return; }
  console.log(`ok   ${name}`);
}

// each layout, three ways in: .eml, Gmail API message, and plain parse
receipts.forEach((r, i) => {
  if (!("expect" in r)) return;
  check(`${r.name} (eml)`, RR.fromEml(eml(r)), r.expect);
  check(`${r.name} (gmail)`, RR.fromGmailMessage(gmail(r, i)), r.expect);
});

// a whole mailbox: split, parse, merge (the tip email replaces the first 2017 receipt)
const found = [];
const sp = RR.mboxSplitter(raw => found.push(RR.fromEml(raw)));
const text = mbox(receipts);
for (let i = 0; i < text.length; i += 997) sp.push(text.slice(i, i + 997));   // odd chunk size on purpose
sp.end();
const trips = RR.mergeTrips(found);
const wantCount = receipts.filter(r => r.expect).length;   // tip email merges into its trip, Eats is skipped
try {
  assert.equal(found.length, receipts.length, "every Uber message reached the parser");
  assert.equal(trips.length, wantCount, `trip count ${trips.length}, want ${wantCount}`);
  const t17 = trips.find(t => t.start.getFullYear() === 2017);
  assert.equal(t17.fare, 35.20, "tip receipt should win");
  for (let i = 1; i < trips.length; i++) assert.ok(trips[i].start >= trips[i - 1].start, "sorted");
  console.log("ok   mbox: split, parse, merge");
} catch (e) { fails++; console.log(`FAIL mbox: ${e.message}`); }

// money formats
[["$44.10", 44.1, "USD"], ["AED58.50", 58.5, "AED"], ["SAR 27.40", 27.4, "SAR"], ["CA$1,234.50", 1234.5, "CAD"], ["12,50 €", 12.5, "EUR"], ["JOD4.140", 4.14, "JOD"], ["£18.40", 18.4, "GBP"], ["R$ 23,90", 23.9, "BRL"]].forEach(([s, a, c]) => {
  const m = RR.money(s);
  try { assert.ok(m && Math.abs(m.amount - a) < 1e-9 && m.currency === c, `${s} -> ${JSON.stringify(m)}`); console.log(`ok   money ${s}`); }
  catch (e) { fails++; console.log(`FAIL money: ${e.message}`); }
});

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
