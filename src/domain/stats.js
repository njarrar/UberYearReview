/* Single-pass memoized statistics engine, YTD YoY comparisons, score-ranked personas,
 * outlier quarantine, multi-currency ledger, and relatable mileage comparisons. */

import {
  cityToIata, stripStreetNumber, fmtMoney, n0, n1, pct, dur, plural
} from "./normalize.js";
import { dayNum, fromDay, clockKey, fmtTime, fmtDate, fmtDateY } from "./time.js";

const HOLIDAYS = Object.freeze({
  "0-1": "New Year's Day",
  "1-14": "Valentine's Day",
  "6-4": "the Fourth of July",
  "9-31": "Halloween",
  "11-24": "Christmas Eve",
  "11-25": "Christmas Day",
  "11-31": "New Year's Eve"
});

const MAX_VALID_MILES = 300;
const MIN_SHORT_MILES = 0.05;
const MAX_VALID_MPH = 95;
const KM_PER_MILE = 1.609344;

function median(values) {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function rankPersonas(s) {
  const candidates = [];
  const x = s.share;

  if (s.rides >= 5 && x.night > 0.22) {
    candidates.push({
      score: (x.night - 0.22) / 0.15,
      entry: ["Night Owl", "NYT OWL", `${pct(x.night)} of your rides started after 10 PM.`]
    });
  }
  if (s.airportN >= 8 || (s.rides >= 10 && s.airportN >= 4 && s.airportN / s.rides >= 0.20)) {
    const score = Math.max((s.airportN - 8) / 8, (s.airportN / s.rides - 0.20) / 0.15);
    candidates.push({
      score,
      entry: ["Jet Setter", "JETSETR", `${s.airportN} ${plural(s.airportN, "ride", "rides")} to or from an airport.`]
    });
  }
  if (x.topRoute > 0.25 && s.routes.length > 0) {
    candidates.push({
      score: (x.topRoute - 0.25) / 0.15,
      entry: ["Creature of Habit", "SAME RTE", `${pct(x.topRoute)} of your rides followed the exact same route.`]
    });
  }
  if (x.early > 0.12) {
    candidates.push({
      score: (x.early - 0.12) / 0.10,
      entry: ["Early Bird", "UP AT 5", `${pct(x.early)} of your rides started before 7 AM.`]
    });
  }
  if (s.places >= 14) {
    candidates.push({
      score: (s.places - 14) / 20,
      entry: ["City Explorer", "XPLORER", `You rode between ${s.places} different places.`]
    });
  }
  if (x.weekend > 0.50) {
    candidates.push({
      score: (x.weekend - 0.50) / 0.15,
      entry: ["Weekend Warrior", "FRI SAT", `${pct(x.weekend)} of your rides fell on a Friday, Saturday, or Sunday.`]
    });
  }
  if (s.milesRides > 0 && s.miles / s.milesRides > 12) {
    const avgMi = s.miles / s.milesRides;
    candidates.push({
      score: (avgMi - 12) / 8,
      entry: ["Road Tripper", "LONG WAY", `Your average ride covered ${n1(avgMi)} miles.`]
    });
  }
  if (s.cities.length >= 5) {
    candidates.push({
      score: (s.cities.length - 5) / 4,
      entry: ["Globetrotter", "JET LAG", `You rode across ${s.cities.length} different cities.`]
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0) return candidates.map(c => c.entry);
  return [["Steady Rider", "STEADY", `${n0(s.rides)} ${plural(s.rides, "ride", "rides")}, no drama.`]];
}

/**
 * Compute comprehensive statistics for `trips` scoped to `"all"` or a specific numeric year.
 */
export function computeStats(trips, scope = "all", _allTripsForLife = null) {
  if (!Array.isArray(trips) || !trips.length) return null;

  const isYearScope = typeof scope === "number" && Number.isFinite(scope);
  const scoped = isYearScope
    ? trips.filter(t => t && t.start instanceof Date && t.start.getUTCFullYear() === scope)
    : trips.filter(t => t && t.start instanceof Date);

  const done = [];
  let canceled = 0;
  let unfulfilled = 0;

  // Per-currency ledger (ride spend + cancellation spend).
  const curMap = new Map();
  const ensureCur = code => {
    let entry = curMap.get(code);
    if (!entry) {
      entry = { cur: code, rides: 0, paidRides: 0, spend: 0, cancelSpend: 0, miles: 0, mins: 0 };
      curMap.set(code, entry);
    }
    return entry;
  };

  // Per-year breakdown (tracked with per-year primary currency).
  const yearBuckets = new Map();
  const ensureYear = y => {
    let yb = yearBuckets.get(y);
    if (!yb) {
      yb = { rides: 0, miles: 0, mins: 0, curSpend: new Map(), curRides: new Map() };
      yearBuckets.set(y, yb);
    }
    return yb;
  };

  for (let i = 0; i < scoped.length; i++) {
    const t = scoped[i];
    const yr = t.start.getUTCFullYear();

    if (t.status === "canceled") {
      canceled++;
      if (t.currency && t.cancelFee > 0) {
        ensureCur(t.currency).cancelSpend += t.cancelFee;
        const yb = ensureYear(yr);
        yb.curSpend.set(t.currency, (yb.curSpend.get(t.currency) || 0) + t.cancelFee);
      }
      continue;
    }
    if (t.status === "unfulfilled") {
      unfulfilled++;
      continue;
    }

    done.push(t);
    const yb = ensureYear(yr);
    yb.rides++;
    if (t.miles > 0) yb.miles += t.miles;
    if (t.mins > 0) yb.mins += t.mins;

    if (t.currency) {
      const cEntry = ensureCur(t.currency);
      cEntry.rides++;
      if (t.miles > 0) cEntry.miles += t.miles;
      if (t.mins > 0) cEntry.mins += t.mins;
      if (Number.isFinite(t.fare) && t.fare > 0) {
        cEntry.paidRides++;
        cEntry.spend += t.fare;
        yb.curSpend.set(t.currency, (yb.curSpend.get(t.currency) || 0) + t.fare);
      }
      yb.curRides.set(t.currency, (yb.curRides.get(t.currency) || 0) + 1);
    }
  }

  if (!done.length) return null;

  // Ensure chronological order for first/last/streaks.
  done.sort((a, b) => a.start.getTime() - b.start.getTime());

  const currencies = [...curMap.values()].sort(
    (a, b) => b.rides - a.rides || (b.spend + b.cancelSpend) - (a.spend + a.cancelSpend) || a.cur.localeCompare(b.cur)
  );
  const primary = currencies.length ? currencies[0] : null;
  const currency = primary ? primary.cur : null;
  const isMultiCurrency = currencies.length > 1;
  const rideSpend = primary ? primary.spend : 0;
  const cancelSpend = primary ? primary.cancelSpend : 0;
  const spend = rideSpend + cancelSpend;
  const paidRides = primary ? primary.paidRides : 0;
  const avgFare = paidRides > 0 ? rideSpend / paidRides : 0;

  // Single pass over completed rides for histograms, rankings, records, and outlier quarantine.
  const hours = Array(24).fill(0);
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const months = Array(12).fill(0);
  const monthRides = Array(12).fill(0);
  const dow = Array(7).fill(0);

  // Include primary-currency cancellation fees in monthly spend so charts reconcile with total spend.
  if (currency) {
    for (let i = 0; i < scoped.length; i++) {
      const t = scoped[i];
      if (t.status === "canceled" && t.currency === currency && t.cancelFee > 0) {
        months[t.start.getUTCMonth()] += t.cancelFee;
      }
    }
  }

  const destMap = new Map();
  const routeMap = new Map();
  const prodMap = new Map();
  const cityMap = new Map();
  const placeSet = new Set();
  const dayset = new Map();
  const holidaySet = new Set();

  const fareValues = [];
  const minValues = [];

  let miles = 0;
  let milesRides = 0;
  let mins = 0;
  let minsRides = 0;
  let pairedMiles = 0;
  let pairedMins = 0;
  let outlierCount = 0;

  let shortMiValid = null;
  let longMiValid = null;
  let shortMiAny = null;
  let longMiAny = null;
  let shortMin = null;
  let longMin = null;
  let earliest = null;
  let earliestKey = Infinity;
  let latest = null;
  let latestKey = -1;
  let priciest = null;
  let cheapest = null;
  let worstPerMi = null;
  let worstPerMiVal = -1;
  let fastest = null;
  let fastestMph = -1;

  let waitSecs = 0;
  let waitN = 0;
  const surged = [];
  let surgeMax = null;
  let under1 = 0;
  let overnight = 0;
  let airportN = 0;
  let nightN = 0;
  let earlyN = 0;

  for (let i = 0; i < done.length; i++) {
    const t = done[i];
    const h = t.start.getUTCHours();
    const w = t.start.getUTCDay();
    const mo = t.start.getUTCMonth();
    const d = t.start.getUTCDate();

    hours[h]++;
    heat[w][h]++;
    dow[w]++;
    monthRides[mo]++;
    if (currency && t.currency === currency && Number.isFinite(t.fare) && t.fare > 0) {
      months[mo] += t.fare;
      fareValues.push(t.fare);
      if (t.fare > 0) {
        if (!priciest || t.fare > priciest.fare) priciest = t;
        if (!cheapest || t.fare < cheapest.fare) cheapest = t;
        if (t.miles >= 0.5) {
          const perMi = t.fare / t.miles;
          if (perMi > worstPerMiVal) {
            worstPerMiVal = perMi;
            worstPerMi = t;
          }
        }
      }
    }

    const mph = t.mins >= 3 && t.miles > 0 ? t.miles / (t.mins / 60) : null;
    const isOutlier = t.miles > MAX_VALID_MILES || (mph !== null && mph > MAX_VALID_MPH);
    if (isOutlier) outlierCount++;

    if (t.miles > 0) {
      miles += t.miles;
      milesRides++;
      if (t.miles < 1) under1++;
      if (!shortMiAny || t.miles < shortMiAny.miles) shortMiAny = t;
      if (!longMiAny || t.miles > longMiAny.miles) longMiAny = t;
      if (t.miles > MIN_SHORT_MILES && t.miles <= MAX_VALID_MILES) {
        if (!shortMiValid || t.miles < shortMiValid.miles) shortMiValid = t;
        if (!longMiValid || t.miles > longMiValid.miles) longMiValid = t;
      }
    }

    if (t.mins > 0) {
      mins += t.mins;
      minsRides++;
      minValues.push(t.mins);
      if (!shortMin || t.mins < shortMin.mins) shortMin = t;
      if (!longMin || t.mins > longMin.mins) longMin = t;
    }

    if (mph !== null && mph <= MAX_VALID_MPH) {
      pairedMiles += t.miles;
      pairedMins += t.mins;
      if (t.miles >= 0.25 && mph > fastestMph) {
        fastestMph = mph;
        fastest = t;
      }
    }

    const ck = clockKey(t.start);
    if (ck < earliestKey) {
      earliestKey = ck;
      earliest = t;
    }
    if (ck > latestKey) {
      latestKey = ck;
      latest = t;
    }

    const dn = dayNum(t.start);
    dayset.set(dn, (dayset.get(dn) || 0) + 1);

    if (t.wait > 0) {
      waitSecs += t.wait;
      waitN++;
    }
    if (t.surge > 1) {
      surged.push(t);
      if (!surgeMax || t.surge > surgeMax.surge) surgeMax = t;
    }
    if (t.end && dayNum(t.end) !== dn) overnight++;
    const hol = HOLIDAYS[`${mo}-${d}`];
    if (hol) holidaySet.add(hol);
    if (t.airport) airportN++;
    if (h >= 22 || h < 4) nightN++;
    if (h >= 4 && h < 7) earlyN++;

    // Rankings (strictly excluding "Unknown").
    const fromKnown = t.from && t.from !== "Unknown";
    const toKnown = t.to && t.to !== "Unknown";
    if (fromKnown) placeSet.add(t.from);
    if (toKnown) {
      placeSet.add(t.to);
      let dObj = destMap.get(t.to);
      if (!dObj) {
        dObj = { k: t.to, safe: t.toSafe || stripStreetNumber(t.to), n: 0, spend: 0, paidN: 0, miles: 0 };
        destMap.set(t.to, dObj);
      }
      dObj.n++;
      if (currency && t.currency === currency && t.fare > 0) {
        dObj.spend += t.fare;
        dObj.paidN++;
      }
      if (t.miles > 0) dObj.miles += t.miles;
    }

    if (fromKnown && toKnown) {
      const rKey = `${t.from}\u0000${t.to}`;
      let rObj = routeMap.get(rKey);
      if (!rObj) {
        rObj = {
          a: t.from,
          b: t.to,
          aSafe: t.fromSafe || stripStreetNumber(t.from),
          bSafe: t.toSafe || stripStreetNumber(t.to),
          n: 0,
          miles: 0,
          milesN: 0
        };
        routeMap.set(rKey, rObj);
      }
      rObj.n++;
      if (t.miles > 0) {
        rObj.miles += t.miles;
        rObj.milesN++;
      }
    }

    if (t.product && t.product !== "Unknown") {
      let pObj = prodMap.get(t.product);
      if (!pObj) {
        pObj = { k: t.product, n: 0, spend: 0 };
        prodMap.set(t.product, pObj);
      }
      pObj.n++;
      if (currency && t.currency === currency && t.fare >= 0) pObj.spend += t.fare;
    }

    if (t.city && t.city !== "Unknown") {
      let cObj = cityMap.get(t.city);
      if (!cObj) {
        cObj = { k: t.city, iata: cityToIata(t.city), n: 0 };
        cityMap.set(t.city, cObj);
      }
      cObj.n++;
    }
  }

  const dests = [...destMap.values()].sort((a, b) => b.n - a.n || b.spend - a.spend || a.k.localeCompare(b.k));
  const routes = [...routeMap.values()].sort((a, b) => b.n - a.n || b.miles - a.miles);
  const products = [...prodMap.values()].sort((a, b) => b.n - a.n || b.spend - a.spend);
  const cities = [...cityMap.values()].sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));

  // Build years summary dictionary.
  const years = {};
  for (const [yr, yb] of yearBuckets.entries()) {
    if (yb.rides === 0) continue;
    const yrCurs = [...yb.curRides.entries()].sort(
      (a, b) => b[1] - a[1] || (yb.curSpend.get(b[0]) || 0) - (yb.curSpend.get(a[0]) || 0)
    );
    const yrCur = yrCurs.length ? yrCurs[0][0] : null;
    years[yr] = {
      rides: yb.rides,
      spend: yrCur ? (yb.curSpend.get(yrCur) || 0) : 0,
      miles: yb.miles,
      mins: yb.mins,
      currency: yrCur,
      isMultiCurrency: yrCurs.length > 1
    };
  }

  // Streaks, gaps, and busiest day.
  const dayKeys = [...dayset.keys()].sort((a, b) => a - b);
  let streak = 1;
  let run = 1;
  let gap = { n: 0 };
  for (let i = 1; i < dayKeys.length; i++) {
    if (dayKeys[i] === dayKeys[i - 1] + 1) {
      run++;
      if (run > streak) streak = run;
    } else {
      run = 1;
      const g = dayKeys[i] - dayKeys[i - 1] - 1;
      if (g > gap.n) {
        gap = { n: g, from: fromDay(dayKeys[i - 1] + 1), to: fromDay(dayKeys[i] - 1) };
      }
    }
  }

  let busyDayNum = dayKeys[0];
  let busyDayCount = -1;
  for (const [dn, cnt] of dayset.entries()) {
    if (cnt > busyDayCount || (cnt === busyDayCount && dn < busyDayNum)) {
      busyDayCount = cnt;
      busyDayNum = dn;
    }
  }
  const busyDay = busyDayCount > 0 ? { date: fromDay(busyDayNum), n: busyDayCount } : null;

  const busyMonth = monthRides.indexOf(Math.max(...monthRides));
  const busyDow = dow.indexOf(Math.max(...dow));
  const first = done[0];
  const last = done[done.length - 1];

  const nowYear = new Date().getUTCFullYear();
  const isPartialYear = isYearScope && scope >= nowYear && (last.start.getUTCMonth() < 11 || last.start.getUTCDate() < 25);
  const elapsedWeeks = Math.max(1, (dayNum(last.start) - dayNum(first.start) + 1) / 7);

  // Map points availability check (>= 3 trips in top city with valid a & b).
  const topCity = cities.length ? cities[0].k : null;
  let mapPts = 0;
  for (let i = 0; i < done.length; i++) {
    const t = done[i];
    if (t.a && t.b && (!topCity || t.city === topCity)) {
      mapPts++;
      if (mapPts >= 3) break;
    }
  }
  const hasMapPoints = mapPts >= 3;

  const rides = done.length;
  const share = {
    night: nightN / rides,
    early: earlyN / rides,
    weekend: (dow[0] + dow[5] + dow[6]) / rides,
    topRoute: routes.length ? routes[0].n / rides : 0
  };

  const result = {
    scope,
    done,
    rides,
    canceled,
    unfulfilled,
    currency,
    currencies,
    isMultiCurrency,
    rideSpend,
    cancelSpend,
    spend,
    paidRides,
    avgFare,
    medianFare: median(fareValues),
    medianMins: median(minValues),
    miles,
    milesRides,
    mins,
    minsRides,
    avgMph: pairedMins > 0 ? pairedMiles / (pairedMins / 60) : 0,
    dests,
    routes,
    products,
    cities,
    places: placeSet.size,
    hours,
    heat,
    months,
    monthRides,
    dow,
    years,
    shortMi: shortMiValid || shortMiAny,
    longMi: longMiValid || longMiAny,
    shortMin,
    longMin,
    earliest,
    latest,
    priciest,
    cheapest,
    worstPerMi,
    fastest,
    outlierCount,
    dayset,
    streak,
    gap,
    busyDay,
    activeDays: dayset.size,
    busyMonth,
    busyDow,
    first,
    last,
    isPartialYear,
    elapsedWeeks,
    waitSecs,
    waitN,
    surged,
    surgeMax,
    under1,
    overnight,
    holidays: [...holidaySet],
    airportN,
    hasMapPoints,
    share,
    persona: []
  };

  result.persona = rankPersonas(result);
  return result;
}

/**
 * Memoized TripStore with single-pass year bucketing and same-period YTD YoY comparison.
 */
export function createTripStore(initialTrips = []) {
  let trips = [];
  let byYear = new Map();
  let years = [];
  let statsCache = new Map();
  let prevYtdCache = new Map();

  function load(nextTrips) {
    trips = Array.isArray(nextTrips) ? nextTrips.slice() : [];
    byYear = new Map();
    const completedYears = new Set();

    for (let i = 0; i < trips.length; i++) {
      const t = trips[i];
      if (!t || !(t.start instanceof Date) || Number.isNaN(t.start.getTime())) continue;
      const y = t.start.getUTCFullYear();
      let arr = byYear.get(y);
      if (!arr) {
        arr = [];
        byYear.set(y, arr);
      }
      arr.push(t);
      if (t.status === "completed") completedYears.add(y);
    }

    years = [...completedYears].sort((a, b) => a - b);
    statsCache = new Map();
    prevYtdCache = new Map();
  }

  load(initialTrips);

  function getStats(scope = "all") {
    const key = scope === "all" ? "all" : Number(scope);
    if (statsCache.has(key)) return statsCache.get(key);
    const subset = key === "all" ? trips : (byYear.get(key) || []);
    const computed = computeStats(subset, key, trips);
    statsCache.set(key, computed);
    return computed;
  }

  function getPrevYtdStats(year) {
    const y = Number(year);
    if (!Number.isFinite(y)) return null;
    if (prevYtdCache.has(y)) return prevYtdCache.get(y);

    const curr = getStats(y);
    const prevRaw = byYear.get(y - 1);
    if (!curr || !prevRaw || !prevRaw.length) {
      prevYtdCache.set(y, null);
      return null;
    }

    if (!curr.isPartialYear) {
      const fullPrev = getStats(y - 1);
      prevYtdCache.set(y, fullPrev);
      return fullPrev;
    }

    const cutMo = curr.last.start.getUTCMonth();
    const cutDay = curr.last.start.getUTCDate();
    const prevYtdTrips = prevRaw.filter(t => {
      const mo = t.start.getUTCMonth();
      const d = t.start.getUTCDate();
      return mo < cutMo || (mo === cutMo && d <= cutDay);
    });

    const computed = computeStats(prevYtdTrips, y - 1, trips);
    prevYtdCache.set(y, computed);
    return computed;
  }

  return {
    get trips() { return trips; },
    get years() { return years; },
    getStats,
    getPrevYtdStats,
    getLife() { return getStats("all"); },
    invalidate(newTrips) { load(newTrips); }
  };
}

/**
 * Zero-safe relative delta formatter. Returns null when prev <= 0 or inputs are non-finite.
 */
export function safeDelta(curr, prev) {
  if (!Number.isFinite(curr) || !Number.isFinite(prev) || prev <= 0) return null;
  const ratio = (curr - prev) / prev;
  const rounded = Math.round(ratio * 100);
  if (rounded === 0) return { ratio: 0, pctText: "0%", dir: "flat" };
  if (rounded > 0) return { ratio, pctText: `+${rounded}%`, dir: "up" };
  return { ratio, pctText: `-${Math.abs(rounded)}%`, dir: "down" };
}

function joinList(items) {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Build 3 to 8 concise human facts respecting hideMoney, hidePlaces, and unit (mi/km).
 */
export function buildFacts(stats, life, opts = {}, redactor = null) {
  if (!stats) return [];
  const hideMoney = Boolean(opts.hideMoney || (redactor && redactor.isMoneyHidden));
  const unit = opts.unit === "km" ? "km" : "mi";
  const formatCash = (v, cur, exact = true) => redactor ? redactor.money(v, cur, exact) : fmtMoney(v, cur, exact);
  const formatPlace = (raw, safe) => redactor ? redactor.place(raw, safe) : (safe || stripStreetNumber(raw));

  const facts = [];

  if (stats.waitN > 5) {
    facts.push(
      `You spent ${dur(Math.round(stats.waitSecs / 60))} waiting for drivers to show up, about ${n1(stats.waitSecs / stats.waitN / 60)} minutes each time.`
    );
  }
  if (stats.holidays.length > 0) {
    facts.push(`You took a ride on ${joinList(stats.holidays)}.`);
  }
  if (stats.gap && stats.gap.n >= 7 && stats.gap.from && stats.gap.to) {
    facts.push(
      `Your longest break was ${stats.gap.n} days with no rides, from ${fmtDate(stats.gap.from)} to ${fmtDate(stats.gap.to)}.`
    );
  }
  if (stats.surgeMax) {
    facts.push(
      `${stats.surged.length} ${plural(stats.surged.length, "ride", "rides")} had surge pricing. The peak was ${stats.surgeMax.surge}x on ${fmtDate(stats.surgeMax.start)} at ${fmtTime(stats.surgeMax.start)}.`
    );
  }
  if (stats.under1 > 0) {
    const unitLabel = unit === "km" ? "1.6 km" : "a mile";
    facts.push(
      `${stats.under1} ${plural(stats.under1, "ride was", "rides were")} shorter than ${unitLabel}. You could have walked ${stats.under1 === 1 ? "it" : "those"}.`
    );
  }
  if (stats.overnight > 0) {
    facts.push(
      `${stats.overnight} ${plural(stats.overnight, "ride", "rides")} started on one day and ended after midnight.`
    );
  }
  if (!hideMoney && life && life.years) {
    const ys = Object.keys(life.years).map(Number).sort((a, b) => a - b);
    if (ys.length > 2) {
      const firstY = life.years[ys[0]];
      const lastY = life.years[ys[ys.length - 1]];
      if (
        firstY.currency &&
        firstY.currency === lastY.currency &&
        firstY.miles > 0 &&
        lastY.miles > 0 &&
        firstY.spend > 0 &&
        lastY.spend > 0
      ) {
        const div = unit === "km" ? KM_PER_MILE : 1;
        const unitName = unit === "km" ? "kilometer" : "mile";
        facts.push(
          `A ${unitName} cost you ${formatCash(firstY.spend / (firstY.miles * div), firstY.currency, true)} in ${ys[0]} and ${formatCash(lastY.spend / (lastY.miles * div), lastY.currency, true)} in ${ys[ys.length - 1]}.`
        );
      }
    }
  }
  if (stats.busyDay) {
    facts.push(
      `Your busiest day was ${fmtDateY(stats.busyDay.date)}, with ${stats.busyDay.n} ${plural(stats.busyDay.n, "ride", "rides")}.`
    );
  }

  // Fallback fillers to guarantee at least 3 facts when data is sparse.
  if (facts.length < 3 && stats.streak >= 2) {
    facts.push(`Your longest streak was ${stats.streak} days in a row with a ride.`);
  }
  if (facts.length < 3 && stats.airportN > 0) {
    facts.push(`You took ${stats.airportN} ${plural(stats.airportN, "ride", "rides")} to or from an airport.`);
  }
  if (facts.length < 3 && stats.dests.length > 0) {
    const top = stats.dests[0];
    facts.push(`Your most visited stop was ${formatPlace(top.k, top.safe)}, with ${top.n} ${plural(top.n, "ride", "rides")}.`);
  }
  if (facts.length < 3 && stats.minsRides > 0) {
    facts.push(`Your average ride lasted ${Math.round(stats.mins / stats.minsRides)} minutes.`);
  }
  if (facts.length < 3) {
    facts.push(`You rode on ${stats.activeDays} different ${plural(stats.activeDays, "day", "days")}.`);
  }

  return facts.slice(0, 8);
}

const LANDMARKS_MI = [
  { mi: 26.2, type: "marathon", label: "a marathon" },
  { mi: 170, type: "route", label: "Dubai to Abu Dhabi and back" },
  { mi: 214, type: "route", label: "London to Paris" },
  { mi: 382, type: "route", label: "Los Angeles to San Francisco" },
  { mi: 790, type: "route", label: "New York to Chicago" },
  { mi: 1150, type: "route", label: "London to Rome" },
  { mi: 2790, type: "route", label: "New York to Los Angeles" },
  { mi: 24901, type: "earth", label: "around the Earth" }
];

/**
 * Relatable global distance comparison with clean English grammar for both miles and km.
 */
export function mileRef(miles, unit = "mi") {
  const mi = Number(miles);
  if (!Number.isFinite(mi) || mi <= 0) return "Just getting started.";
  if (mi < 5) {
    const disp = unit === "km" ? `${n1(mi * KM_PER_MILE)} km` : `${n1(mi)} miles`;
    return `A quick ${disp} around town.`;
  }
  if (mi < 13.1) {
    return `About ${pct(mi / 13.1)} of a half marathon.`;
  }
  if (mi < 26.2) {
    return `Roughly ${n1(mi / 13.1)} half marathons.`;
  }

  let ref = LANDMARKS_MI[0];
  for (let i = 0; i < LANDMARKS_MI.length; i++) {
    if (mi >= LANDMARKS_MI[i].mi) ref = LANDMARKS_MI[i];
  }

  const ratio = mi / ref.mi;
  if (ref.type === "marathon") {
    if (ratio < 1.15) return "About the length of a marathon.";
    const countStr = ratio >= 5 ? n0(ratio) : n1(ratio);
    return `That's ${countStr} marathons.`;
  }
  if (ref.type === "earth") {
    if (ratio < 1.15) return "Nearly all the way around the Earth.";
    return `All the way around the Earth, ${n1(ratio)} times.`;
  }
  if (ratio < 1.15) {
    return `About the drive from ${ref.label}.`;
  }
  return `That's the drive from ${ref.label}, ${n1(ratio)} times.`;
}
