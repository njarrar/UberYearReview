/* Deterministic leap-safe sample trip generator using civil UTC Date containers.
 * Clamped strictly inside each target year with zeroed miles/mins on canceled trips. */

import { makeTrip, TRIP_STATUS, TRIP_SOURCE } from "./schema.js";
import { havMiles, isAirport, cleanProduct, stripStreetNumber } from "./normalize.js";
import { toCivilDate } from "./time.js";

function mulberry32(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLACES = Object.freeze({
  home: { label: "Home", lat: 47.6205, lng: -122.3212 },
  office: { label: "Office", lat: 47.6262, lng: -122.3378 },
  airport: { label: "SEA Airport", lat: 47.4502, lng: -122.3088 },
  gym: { label: "Climbing gym", lat: 47.6510, lng: -122.3505 },
  mom: { label: "Mom's place", lat: 47.6687, lng: -122.3847 },
  belltown: { label: "Belltown", lat: 47.6150, lng: -122.3470 },
  pioneer: { label: "Pioneer Square", lat: 47.6015, lng: -122.3343 },
  queenanne: { label: "Queen Anne", lat: 47.6370, lng: -122.3570 },
  georgetown: { label: "Georgetown", lat: 47.5480, lng: -122.3220 },
  columbia: { label: "Columbia City", lat: 47.5590, lng: -122.2860 },
  stadium: { label: "The stadium", lat: 47.5952, lng: -122.3316 },
  friend: { label: "Sam's in Bellevue", lat: 47.6101, lng: -122.2015 },
  pike: { label: "Pike Place", lat: 47.6097, lng: -122.3422 },
  market: { label: "Corner market", lat: 47.6232, lng: -122.3190 },
  ballard: { label: "Ballard", lat: 47.6687, lng: -122.3760 }
});

const AWAY = [
  ["San Francisco", ["Hotel, Union Square", "Mission dinner", "SFO"]],
  ["New York", ["Hotel, Midtown", "Brooklyn bar", "JFK"]],
  ["Chicago", ["Hotel, The Loop", "Wrigleyville", "O'Hare"]],
  ["Austin", ["Hotel, Downtown", "South Congress", "AUS"]],
  ["Los Angeles", ["Hotel, Silver Lake", "Santa Monica", "LAX"]]
];

const YEAR_COUNTS = [
  [2016, 38], [2017, 64], [2018, 96], [2019, 131], [2020, 41],
  [2021, 72], [2022, 118], [2023, 139], [2024, 151], [2025, 164], [2026, 142]
];

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function sampleTrips() {
  const R = mulberry32(20261202);
  const rand = (a, b) => a + R() * (b - a);
  const pick = arr => arr[Math.floor(R() * arr.length)];
  const wpick = pairs => {
    let total = 0;
    for (let i = 0; i < pairs.length; i++) total += pairs[i][1];
    let r = R() * total;
    for (let i = 0; i < pairs.length; i++) {
      r -= pairs[i][1];
      if (r <= 0) return pairs[i][0];
    }
    return pairs[0][0];
  };

  const limit2026 = toCivilDate(2026, 11, 2, 9, 0);
  const trips = [];

  for (let yIdx = 0; yIdx < YEAR_COUNTS.length; yIdx++) {
    const [year, count] = YEAR_COUNTS[yIdx];
    const daysInYear = isLeapYear(year) ? 366 : 365;
    const span = year === 2026 ? 335 : daysInYear;
    const yearCeiling = year === 2026 ? limit2026 : toCivilDate(year, 11, 31, 23, 30);

    for (let i = 0; i < count; i++) {
      let dayOffset = 1 + Math.floor(R() * span);
      let d = toCivilDate(year, 0, dayOffset, 0, 0);
      const kind = wpick([
        ["am", 21], ["pm", 19], ["out", 13], ["back", 13],
        ["airOut", 3], ["airIn", 3], ["errand", 21], ["hop", 2.5], ["away", 4.5]
      ]);

      const dow = d.getUTCDay();
      if ((kind === "am" || kind === "pm") && (dow === 0 || dow === 6)) {
        dayOffset += dow === 0 ? 1 : 2;
      }
      if ((kind === "out" || kind === "back") && R() < 0.7) {
        const target = R() < 0.5 ? 5 : 6;
        dayOffset += (target - dow + 7) % 7;
      }

      let from, to, h, city = "Seattle";
      switch (kind) {
        case "am":
          from = PLACES.home; to = PLACES.office; h = rand(7.6, 9.6);
          break;
        case "pm":
          from = PLACES.office; to = PLACES.home; h = rand(16.8, 19.5);
          break;
        case "out":
          from = PLACES.home;
          to = pick([PLACES.belltown, PLACES.pioneer, PLACES.queenanne, PLACES.georgetown, PLACES.stadium, PLACES.ballard]);
          h = rand(18.5, 22);
          break;
        case "back":
          from = pick([PLACES.belltown, PLACES.pioneer, PLACES.queenanne, PLACES.ballard, PLACES.stadium]);
          to = PLACES.home;
          h = rand(22.3, 26.7);
          break;
        case "airOut":
          from = PLACES.home; to = PLACES.airport; h = rand(4.6, 7.4);
          break;
        case "airIn":
          from = PLACES.airport; to = PLACES.home; h = rand(13, 23.5);
          break;
        case "errand":
          from = R() < 0.7 ? PLACES.home : PLACES.office;
          to = pick([PLACES.gym, PLACES.gym, PLACES.mom, PLACES.friend, PLACES.pike, PLACES.queenanne, PLACES.columbia, PLACES.ballard]);
          h = rand(9.5, 21);
          break;
        case "hop":
          from = PLACES.home; to = PLACES.market; h = rand(11, 20);
          break;
        case "away": {
          const [c, spots] = pick(AWAY);
          city = c;
          const aFirst = R() < 0.5;
          from = { label: aFirst ? spots[2] : spots[0] };
          to = { label: aFirst ? spots[0] : spots[1] };
          h = rand(9, 23);
          break;
        }
      }

      const minsOffset = Math.round(h * 60);
      let start = new Date(Date.UTC(year, 0, dayOffset, 0, minsOffset, 0));

      // Clamp strictly inside target year (and before Dec 2 cutoff for 2026) without year spillover.
      while (start.getTime() > yearCeiling.getTime() || start.getUTCFullYear() > year) {
        start = new Date(start.getTime() - 7 * 864e5);
      }

      const airport = isAirport(`${from.label} ${to.label}`);
      let miles = kind === "away"
        ? (airport ? rand(9, 24) : rand(1.2, 7))
        : havMiles(from, to) * 1.35 + rand(0.05, 0.4);
      miles = Math.round(miles * 100) / 100;

      const hr = start.getUTCHours();
      const speed = (hr >= 7 && hr < 10) || (hr >= 16 && hr < 19)
        ? rand(10, 16)
        : (hr >= 22 || hr < 5)
          ? rand(22, 30)
          : rand(15, 22);
      const mins = Math.max(1, Math.round((miles / speed) * 60 + rand(2, 6)));

      const product = airport
        ? wpick([["UberX", 35], ["Comfort", 35], ["UberXL", 25], ["Black", 5]])
        : wpick([["UberX", 70], ["Comfort", 13], ["UberXL", 6], ["Black", 3], ["Green", 8]]);
      const mult = { UberX: 1, Comfort: 1.3, UberXL: 1.65, Black: 2.4, Green: 1.05 }[product];
      const night = hr >= 22 || hr < 4;
      const surge = night && R() < 0.35
        ? Math.round(rand(1.2, 1.9) * 10) / 10
        : R() < 0.1
          ? Math.round(rand(1.1, 1.5) * 10) / 10
          : 1;

      let fare = Math.max(
        8,
        (2.55 + 1.5 * miles + 0.32 * mins + 3) * mult * surge * (1 + 0.035 * (year - 2016)) + (airport ? 5 : 0)
      );
      fare = Math.round(fare * 100) / 100;

      let status = TRIP_STATUS.COMPLETED;
      let cancelFee = 0;
      if (R() < 0.03) {
        status = TRIP_STATUS.CANCELED;
        cancelFee = R() < 0.5 ? 5 : 0;
        fare = cancelFee;
      }

      const wait = Math.round((airport ? rand(4, 11) : night ? rand(3, 9) : rand(2, 7)) * 60);
      const end = status === TRIP_STATUS.COMPLETED
        ? new Date(start.getTime() + mins * 60000)
        : null;

      trips.push(makeTrip({
        id: `sample-${year}-${i}`,
        start,
        end,
        mins: status === TRIP_STATUS.COMPLETED ? mins : 0,
        miles: status === TRIP_STATUS.COMPLETED ? miles : 0,
        fare,
        cancelFee,
        currency: "USD",
        from: from.label,
        to: to.label,
        fromSafe: stripStreetNumber(from.label),
        toSafe: stripStreetNumber(to.label),
        a: from.lat !== undefined ? { lat: from.lat, lng: from.lng } : null,
        b: to.lat !== undefined ? { lat: to.lat, lng: to.lng } : null,
        wait,
        surge,
        airport,
        product: cleanProduct(product),
        city,
        status,
        source: TRIP_SOURCE.SAMPLE
      }));
    }
  }

  return trips.sort((a, b) => a.start.getTime() - b.start.getTime());
}
