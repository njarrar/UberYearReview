/* Fast slice-based RFC-4180 CSV parser and Uber Trips CSV importer.
 * Zero RegExp lookbehinds. Never mixes local and UTC clocks for durations. */

import { makeTrip, isValidCoord, TRIP_STATUS, TRIP_SOURCE } from "./schema.js";
import { safeCurrency, cleanProduct, isAirport, placeOf, cityOf, stripStreetNumber, havMiles } from "./normalize.js";
import { parseCsvTimestamp } from "./time.js";

const KM_TO_MI = 0.621371;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detectDelimiter(text) {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  let atStart = true;
  const len = Math.min(text.length, 8192);
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"' && atStart) {
      inQuotes = true;
      atStart = false;
    } else if (ch === ",") {
      commas++;
      atStart = true;
    } else if (ch === ";") {
      semis++;
      atStart = true;
    } else if (ch === "\n" || ch === "\r") {
      if (commas > 0 || semis > 0) break;
      atStart = true;
    } else {
      atStart = false;
    }
  }
  return semis > commas ? ";" : ",";
}

/**
 * Fast slice-based RFC-4180 CSV parser.
 * Strips UTF-8 BOM, auto-detects comma vs semicolon delimiter, and enforces strict atStart quoting.
 */
export function parseCSV(rawText) {
  let text = typeof rawText === "string" ? rawText : String(rawText || "");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delimiter = detectDelimiter(text);
  const delimCode = delimiter.charCodeAt(0);

  const rows = [];
  let row = [];
  let hasContent = false;
  const len = text.length;
  let i = 0;

  while (i <= len) {
    let field = "";
    if (i < len && text.charCodeAt(i) === 34) { // '"'
      // Quoted field (strict atStart).
      i++;
      let segStart = i;
      let parts = null;
      while (i < len) {
        if (text.charCodeAt(i) === 34) {
          if (i + 1 < len && text.charCodeAt(i + 1) === 34) {
            if (!parts) parts = [];
            parts.push(text.slice(segStart, i), '"');
            i += 2;
            segStart = i;
            continue;
          }
          field = parts ? parts.concat(text.slice(segStart, i)).join("") : text.slice(segStart, i);
          i++;
          // Advance past any trailing characters before delimiter or newline.
          while (i < len) {
            const c = text.charCodeAt(i);
            if (c === delimCode || c === 10 || c === 13) break;
            i++;
          }
          break;
        }
        i++;
      }
      if (i >= len && field === "" && (parts || segStart < len)) {
        field = parts ? parts.concat(text.slice(segStart)).join("") : text.slice(segStart);
      }
    } else {
      // Unquoted field: fast charCode scan until delimiter or line break.
      const start = i;
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === delimCode || c === 10 || c === 13) break;
        i++;
      }
      field = text.slice(start, i);
    }

    if (!hasContent && field.length > 0 && (field.charCodeAt(0) > 32 || field.trim() !== "")) {
      hasContent = true;
    }
    row.push(field);

    if (i < len && text.charCodeAt(i) === delimCode) {
      i++;
      continue;
    }

    if (i < len) {
      const nl = text.charCodeAt(i);
      if (nl === 13 && i + 1 < len && text.charCodeAt(i + 1) === 10) i += 2;
      else if (nl === 13 || nl === 10) i++;
    }

    if (hasContent) {
      rows.push(row);
    }
    row = [];
    hasContent = false;

    if (i >= len) break;
  }

  return { delimiter, rows };
}

function parseLocaleNum(raw) {
  if (!raw) return NaN;
  let trimmed = raw.trim();
  if (!trimmed) return NaN;
  // Drop currency symbols and codes such as "$12.34" or "AED 45".
  if (/[^\d\s.,+-]/.test(trimmed)) trimmed = trimmed.replace(/[^\d\s.,+-]+/g, "").trim();
  if (!trimmed) return NaN;
  // Fast path for plain ASCII floats (no commas or interior whitespace).
  if (trimmed.indexOf(",") < 0 && trimmed.indexOf(" ") < 0) {
    const fast = Number(trimmed);
    return Number.isFinite(fast) ? fast : NaN;
  }
  let s = trimmed.replace(/\s+/g, "");
  const lc = s.lastIndexOf(",");
  const ld = s.lastIndexOf(".");
  if (lc >= 0 && ld >= 0) {
    if (lc > ld) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lc >= 0) {
    const commaCount = s.split(",").length - 1;
    if (commaCount > 1) {
      s = s.replace(/,/g, "");
    } else {
      const after = s.slice(lc + 1);
      // Treat single comma with 3 trailing digits and >=1 leading digit as thousands only for large values;
      // for coordinates or standard decimal commas, single comma with 1-2 or >=4 digits is decimal.
      s = after.length === 3 && s.length > 4 ? s.replace(/,/g, "") : s.replace(",", ".");
    }
  }
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

function parseCoordNum(raw) {
  if (!raw) return NaN;
  let s = raw.trim();
  if (!s) return NaN;
  if (s.includes(",") && !s.includes(".")) s = s.replace(",", ".");
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

const RAW_MS_ISO_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?(?:\s+([A-Z]{2,5}))?$/i;

function fastD2(s, i) {
  const a = s.charCodeAt(i) - 48;
  const b = s.charCodeAt(i + 1) - 48;
  return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
}

function parseSameClockMs(str) {
  if (!str) return NaN;
  const s = str.trim();
  if (s.length < 10 || s.startsWith("1970-01-01")) return NaN;
  // Zero-regex fast path for fixed-width UTC ISO timestamps ("YYYY-MM-DD HH:MM:SS +0000 UTC" or "...Z" or plain 19 chars).
  if (
    s.length >= 19 &&
    s.charCodeAt(4) === 45 &&
    s.charCodeAt(7) === 45 &&
    (s.charCodeAt(10) === 32 || s.charCodeAt(10) === 84) &&
    s.charCodeAt(13) === 58 &&
    s.charCodeAt(16) === 58 &&
    (s.length === 19 || (s.length === 20 && (s.charCodeAt(19) === 90 || s.charCodeAt(19) === 122)) || (s.length === 29 && s.endsWith(" +0000 UTC")))
  ) {
    const yHi = fastD2(s, 0);
    const yLo = fastD2(s, 2);
    const mo = fastD2(s, 5);
    const d = fastD2(s, 8);
    const h = fastD2(s, 11);
    const mi = fastD2(s, 14);
    const sec = fastD2(s, 17);
    if (yHi >= 0 && yLo >= 0 && mo >= 1 && d >= 1 && h >= 0 && mi >= 0 && sec >= 0) {
      return Date.UTC(yHi * 100 + yLo, mo - 1, d, h, mi, sec);
    }
  }
  const m = RAW_MS_ISO_RE.exec(s);
  if (!m) return NaN;
  let ms = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    m[4] ? Number(m[4]) : 0,
    m[5] ? Number(m[5]) : 0,
    m[6] ? Number(m[6]) : 0
  );
  if (m[7] && m[7].toUpperCase() !== "Z") {
    const om = /^([+-])(\d{2}):?(\d{2})$/.exec(m[7]);
    if (om) {
      const sign = om[1] === "-" ? -1 : 1;
      ms -= sign * (Number(om[2]) * 60 + Number(om[3])) * 60000;
    }
  }
  return ms;
}

const EATS_PRODUCT_RE = /\b(?:eats|ubereats|uber\s*eats|marketplace|delivery|courier|connect|rush|grocery|alcohol|postmates)\b/i;

const PAD2 = Array.from({ length: 60 }, (_, n) => (n < 10 ? `0${n}` : String(n)));

function fastIsoMinute(d) {
  return `${d.getUTCFullYear()}-${PAD2[d.getUTCMonth() + 1]}-${PAD2[d.getUTCDate()]}T${PAD2[d.getUTCHours()]}:${PAD2[d.getUTCMinutes()]}`;
}

function classifyStatus(rawStatus, rawDone) {
  if (rawStatus === "completed" || rawStatus === "COMPLETED") return TRIP_STATUS.COMPLETED;
  if (rawStatus === "canceled" || rawStatus === "CANCELED" || rawStatus === "cancelled") return TRIP_STATUS.CANCELED;
  const st = rawStatus.toLowerCase().trim();
  const dn = rawDone.toLowerCase().trim();

  if (st) {
    if (/unfulfilled|no_drivers|no drivers/.test(st)) return TRIP_STATUS.UNFULFILLED;
    if (/cancel|uncompleted|not_completed|not completed|incomplete|failed|aborted|rejected/.test(st)) {
      return TRIP_STATUS.CANCELED;
    }
    if (/^(?:completed|fare_split|fare split|finished)$/.test(st)) return TRIP_STATUS.COMPLETED;
  }

  if (dn) {
    if (dn === "true" || dn === "1" || dn === "yes") return TRIP_STATUS.COMPLETED;
    if (dn === "false" || dn === "0" || dn === "no") return TRIP_STATUS.CANCELED;
  }

  return st ? TRIP_STATUS.CANCELED : TRIP_STATUS.COMPLETED;
}

/**
 * Parse an Uber "Download your data" CSV into canonical Trip objects.
 * Supports old Title Case, new snake_case, UChicago DSAR lowercase, and kilometer exports.
 */
export function tripsFromCSV(text) {
  const { rows } = parseCSV(text);
  if (rows.length < 2) {
    throw new Error("The CSV file has no data rows.");
  }

  const head = rows[0].map(h => h.trim().toLowerCase().replace(/\s+/g, " "));
  const col = (...names) => {
    for (const n of names) {
      const idx = head.indexOf(n);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const C = {
    id: col("trip_uuid", "trip uuid", "uuid", "trip_id", "trip id"),
    status: col("status", "trip or order status", "trip_status", "order_status", "trip or order status "),
    done: col("is_completed", "completed"),
    flow: col("flow", "service_type", "vertical"),
    tz: col("timezone", "time_zone", "tz"),
    beginL: col("begintrip_timestamp_local", "begin_trip_timestamp_local", "begin trip time local", "begintrip_time_local"),
    beginU: col("begintrip_timestamp_utc", "begin trip time", "begin_trip_time", "begintrip_time", "begin_trip_timestamp_utc"),
    reqL: col("request_timestamp_local", "request_time_local", "request time local"),
    reqU: col("request_timestamp_utc", "request time", "request_time"),
    dropL: col("dropoff_timestamp_local", "dropoff_time_local", "dropoff time local"),
    dropU: col("dropoff_timestamp_utc", "dropoff time", "dropoff_time"),
    secs: col("trip_duration_seconds", "duration_seconds", "trip_duration"),
    durMins: col("fare_duration_minutes", "duration_minutes", "trip_duration_minutes"),
    wait: col("request_to_begin_duration_seconds", "wait_duration_seconds"),
    surge: col("surge_multiplier", "surge"),
    air: col("is_airport_trip", "airport_trip"),
    bLat: col("begintrip_lat", "begin trip lat", "begin_trip_lat", "pickup_lat", "request_lat"),
    bLng: col("begintrip_lng", "begin trip lng", "begin_trip_lng", "pickup_lng", "request_lng"),
    reqLat: col("request_lat"),
    reqLng: col("request_lng"),
    dLat: col("dropoff_lat", "dropoff lat", "destination_lat"),
    dLng: col("dropoff_lng", "dropoff lng", "destination_lng"),
    dstLat: col("destination_lat"),
    dstLng: col("destination_lng"),
    bAddr: col("begintrip_address", "begintrip_string", "begin trip address", "begin_trip_address", "pickup_address"),
    dAddr: col("dropoff_address", "dropoff address", "destination_string", "destination_address"),
    miles: col("trip_distance_miles", "distance (miles)", "fare_distance_miles", "distance_miles", "distance"),
    fareMiles: col("fare_distance_miles"),
    km: col("trip_distance_km", "trip_distance_kilometers", "distance (km)", "distance (kilometers)", "distance_km"),
    fare: col("fare_amount", "fare amount", "fare", "total_fare"),
    origFare: col("original_fare_local", "original_fare"),
    ufpFare: col("client_upfront_fare_local", "upfront_fare_local"),
    tip: col("tip_amount_local_currency", "tip_amount_local", "tip_amount"),
    tipCur: col("tip_currency_code"),
    baseFare: col("base_fare_local"),
    surgeFare: col("surge_fare_local"),
    minRoundup: col("minimum_fare_roundup_local"),
    perMileFare: col("per_mile_fare_local"),
    perMinFare: col("per_minute_fare_local"),
    svcFee: col("service_fee_local"),
    tollFee: col("toll_amount_local"),
    bookFee: col("booking_fee_local"),
    waitFare: col("wait_time_fare_local"),
    longDistFee: col("long_distance_surcharge_local"),
    cancelFee: col("cancellation_fee_local", "cancellation_fee", "cancel_fee_local", "cancel_fee"),
    cur: col("currency_code", "fare currency", "fare_currency", "currency", "local_currency", "currency_code_local"),
    usd: ["fare_amount_usd", "total_fare_usd", "original_fare_usd", "client_upfront_fare_usd"].map(n => col(n)).filter(i => i >= 0),
    cancelUsd: ["cancellation_fee_usd", "cancel_fee_usd"].map(n => col(n)).filter(i => i >= 0),
    product: col("product_type_name", "product type", "product_type", "product"),
    globalProduct: col("global_product_name", "global_product"),
    city: col("city_name", "city")
  };

  if (C.beginL < 0 && C.beginU < 0 && C.reqL < 0 && C.reqU < 0) {
    if (head.includes("restaurant_name") || head.includes("restaurant id") || head.includes("order_price")) {
      throw new Error("This looks like an Uber Eats orders file, not a rides file.");
    }
    throw new Error("This does not look like an Uber trips CSV. Could not find a trip time column.");
  }

  const g = (r, i) => {
    if (i < 0 || i >= r.length) return "";
    const v = r[i];
    if (!v) return "";
    const c0 = v.charCodeAt(0);
    const cEnd = v.charCodeAt(v.length - 1);
    return c0 <= 32 || cEnd <= 32 ? v.trim() : v;
  };
  const pt = (laRaw, lnRaw) => {
    if (!laRaw || !lnRaw) return null;
    const lat = parseCoordNum(laRaw);
    const lng = parseCoordNum(lnRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) {
      return null;
    }
    return { lat, lng };
  };

  const placeCache = new Map();
  const safeCache = new Map();
  const prodCache = new Map();
  const cityCache = new Map();
  const airportCache = new Map();
  const eatsCache = new Map();
  const lowPlaceCache = new Map();

  const cachedIsEats = key => {
    let v = eatsCache.get(key);
    if (v === undefined) { v = EATS_PRODUCT_RE.test(key); eatsCache.set(key, v); }
    return v;
  };
  const cachedLow = s => {
    let v = lowPlaceCache.get(s);
    if (v === undefined) { v = s.toLowerCase(); lowPlaceCache.set(s, v); }
    return v;
  };

  const cachedPlace = addr => {
    let v = placeCache.get(addr);
    if (v === undefined) { v = placeOf(addr); placeCache.set(addr, v); }
    return v;
  };
  const cachedSafe = label => {
    let v = safeCache.get(label);
    if (v === undefined) { v = stripStreetNumber(label); safeCache.set(label, v); }
    return v;
  };
  const cachedProduct = raw => {
    let v = prodCache.get(raw);
    if (v === undefined) { v = cleanProduct(raw); prodCache.set(raw, v); }
    return v;
  };
  const cachedCity = addr => {
    let v = cityCache.get(addr);
    if (v === undefined) { v = cityOf(addr); cityCache.set(addr, v); }
    return v;
  };
  const cachedAirport = addr => {
    let v = airportCache.get(addr);
    if (v === undefined) { v = isAirport(addr); airportCache.set(addr, v); }
    return v;
  };

  const out = [];
  for (let ri = 1; ri < rows.length; ri++) {
    const r = rows[ri];
    const prodRaw = g(r, C.product);
    const gProdRaw = g(r, C.globalProduct);
    const flowRaw = g(r, C.flow);

    const eatsKey = gProdRaw || flowRaw ? `${prodRaw} ${gProdRaw} ${flowRaw}` : prodRaw;
    if (eatsKey && cachedIsEats(eatsKey)) {
      continue;
    }

    const a = pt(g(r, C.bLat), g(r, C.bLng)) || (C.reqLat >= 0 && C.reqLat !== C.bLat ? pt(g(r, C.reqLat), g(r, C.reqLng)) : null);
    const b = pt(g(r, C.dLat), g(r, C.dLng)) || (C.dstLat >= 0 && C.dstLat !== C.dLat ? pt(g(r, C.dstLat), g(r, C.dstLng)) : null);
    const refPt = a || b;
    const lat = refPt ? refPt.lat : null;
    const lng = refPt ? refPt.lng : null;
    const tzHint = g(r, C.tz) || null;

    const beginLRaw = g(r, C.beginL);
    const dropLRaw = g(r, C.dropL);
    const reqLRaw = g(r, C.reqL);
    const beginURaw = g(r, C.beginU);
    const dropURaw = g(r, C.dropU);
    const reqURaw = g(r, C.reqU);

    const beginL = beginLRaw ? parseCsvTimestamp(beginLRaw, true) : null;
    const dropL = dropLRaw ? parseCsvTimestamp(dropLRaw, true) : null;
    const reqL = reqLRaw ? parseCsvTimestamp(reqLRaw, true) : null;
    const beginU = !beginL && beginURaw ? parseCsvTimestamp(beginURaw, false, lat, lng, tzHint) : null;
    const reqU = !beginL && !beginU && !reqL && reqURaw ? parseCsvTimestamp(reqURaw, false, lat, lng, tzHint) : null;

    const start = beginL || beginU || reqL || reqU;
    if (!start) continue;

    // Never mix local and UTC clocks when computing duration or wait time.
    const secs = C.secs >= 0 ? parseLocaleNum(g(r, C.secs)) : NaN;
    const durMinsCol = C.durMins >= 0 ? parseLocaleNum(g(r, C.durMins)) : NaN;
    let bMsCache = NaN;
    let mins = 0;
    if (secs > 0) {
      mins = Math.round(secs / 60);
    } else if (durMinsCol > 0) {
      mins = Math.round(durMinsCol);
    } else if (beginL && dropL && dropL > beginL) {
      mins = Math.round((dropL.getTime() - beginL.getTime()) / 60000);
    } else if (beginURaw && dropURaw) {
      bMsCache = parseSameClockMs(beginURaw);
      const dMs = parseSameClockMs(dropURaw);
      if (Number.isFinite(bMsCache) && Number.isFinite(dMs) && dMs > bMsCache) {
        mins = Math.round((dMs - bMsCache) / 60000);
      }
    }

    let end = null;
    if (beginL && dropL && dropL >= beginL) {
      end = dropL;
    } else if (mins > 0) {
      end = new Date(start.getTime() + mins * 60000);
    } else if (!beginL && beginU && dropURaw) {
      const dropU = parseCsvTimestamp(dropURaw, false, lat, lng, tzHint);
      if (dropU && dropU >= beginU) end = dropU;
    }

    const waitCol = C.wait >= 0 ? parseLocaleNum(g(r, C.wait)) : NaN;
    let wait = 0;
    if (waitCol > 0) {
      wait = Math.round(waitCol);
    } else if (reqL && beginL && beginL > reqL && (beginL.getTime() - reqL.getTime()) < 3600e3) {
      wait = Math.round((beginL.getTime() - reqL.getTime()) / 1000);
    } else if (reqURaw && beginURaw) {
      const rMs = parseSameClockMs(reqURaw);
      const bMs = Number.isFinite(bMsCache) ? bMsCache : parseSameClockMs(beginURaw);
      if (Number.isFinite(rMs) && Number.isFinite(bMs) && bMs > rMs && (bMs - rMs) < 3600e3) {
        wait = Math.round((bMs - rMs) / 1000);
      }
    }

    const status = classifyStatus(g(r, C.status), g(r, C.done));

    const bAddr = g(r, C.bAddr);
    const dAddr = g(r, C.dAddr);
    const from = bAddr ? cachedPlace(bAddr) : a ? `${a.lat.toFixed(3)}, ${a.lng.toFixed(3)}` : "Unknown";
    const to = dAddr ? cachedPlace(dAddr) : b ? `${b.lat.toFixed(3)}, ${b.lng.toFixed(3)}` : "Unknown";

    let miles = 0;
    const rawMi = C.miles >= 0 ? parseLocaleNum(g(r, C.miles)) : NaN;
    const rawFareMi = !(rawMi > 0) && C.fareMiles >= 0 && C.fareMiles !== C.miles ? parseLocaleNum(g(r, C.fareMiles)) : NaN;
    const rawKm = C.km >= 0 ? parseLocaleNum(g(r, C.km)) : NaN;
    if (rawMi > 0) miles = rawMi;
    else if (rawFareMi > 0) miles = rawFareMi;
    else if (rawKm > 0) miles = rawKm * KM_TO_MI;
    if (status === TRIP_STATUS.COMPLETED && miles === 0 && a && b) {
      const h = havMiles(a, b);
      if (h > 0.02 && h < 500) miles = h;
    }

    const rowCurrency = safeCurrency(g(r, C.cur));
    const fareRaw = C.fare >= 0 ? parseLocaleNum(g(r, C.fare)) : NaN;
    const cancelRaw = C.cancelFee >= 0 ? parseLocaleNum(g(r, C.cancelFee)) : NaN;

    // Completed fare: fare_amount, else original_fare_local, else client_upfront_fare_local.
    // The per-mile, per-minute and base columns are rates and parts, not a price, so we never add them up.
    let fare = Number.isFinite(fareRaw) && fareRaw > 0 ? fareRaw : 0;
    if (fare === 0 && status === TRIP_STATUS.COMPLETED) {
      const origRaw = C.origFare >= 0 ? parseLocaleNum(g(r, C.origFare)) : NaN;
      const ufpRaw = !(origRaw > 0) && C.ufpFare >= 0 ? parseLocaleNum(g(r, C.ufpFare)) : NaN;
      if (origRaw > 0) fare = origRaw;
      else if (ufpRaw > 0) fare = ufpRaw;
    }

    // Uber's own US dollar figure from the day of the ride, when the file has one.
    let usd = 0;
    for (const i of (status === TRIP_STATUS.CANCELED ? C.cancelUsd : C.usd)) {
      const v = parseLocaleNum(g(r, i));
      if (v > 0) { usd = v; break; }
    }

    const cancelFee = status === TRIP_STATUS.CANCELED
      ? (Number.isFinite(cancelRaw) && cancelRaw > 0 ? cancelRaw : fare)
      : 0;

    const rawCity = g(r, C.city);
    const city = rawCity && !/^\d+$/.test(rawCity) ? rawCity : cachedCity(bAddr || dAddr);

    const airCol = g(r, C.air);
    const airport = airCol !== ""
      ? /^(?:true|1|yes)$/i.test(airCol)
      : (cachedAirport(bAddr) || cachedAirport(dAddr));

    const surgeRaw = C.surge >= 0 ? parseLocaleNum(g(r, C.surge)) : NaN;
    const rawId = C.id >= 0 ? g(r, C.id) : "";
    const id = rawId && UUID_RE.test(rawId)
      ? rawId.toLowerCase()
      : `${fastIsoMinute(start)}|${cachedLow(from)}`;

    let product = prodRaw ? cachedProduct(prodRaw) : "Unknown";
    if (product === "Unknown" && gProdRaw) {
      product = cachedProduct(gProdRaw);
    }

    out.push(makeTrip({
      id,
      start,
      end,
      mins,
      miles,
      fare: status === TRIP_STATUS.COMPLETED ? fare : cancelFee,
      cancelFee,
      currency: rowCurrency,
      usd,
      from,
      to,
      fromSafe: cachedSafe(from),
      toSafe: cachedSafe(to),
      a,
      b,
      wait,
      surge: Number.isFinite(surgeRaw) && surgeRaw >= 1 ? surgeRaw : 1,
      airport,
      product,
      city,
      status,
      source: TRIP_SOURCE.CSV
    }));
  }

  if (!out.length) {
    throw new Error("We found Uber columns, but no trips with a readable timestamp.");
  }

  // Uber leaves the currency blank on many rows, even some with a fare: use the one this file uses most.
  const curCount = new Map();
  for (const t of out) if (t.currency) curCount.set(t.currency, (curCount.get(t.currency) || 0) + 1);
  const mainCur = [...curCount.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  if (mainCur) for (const t of out) if (!t.currency && (t.fare > 0 || t.usd > 0)) t.currency = mainCur;

  return out.sort((x, y) => x.start.getTime() - y.start.getTime());
}

function isUuid(id) {
  return typeof id === "string" && UUID_RE.test(id);
}

function mergeTwoTrips(existing, incoming) {
  // Prefer richer CSV metadata (coords, wait, surge) while letting newer receipt totals fill gaps.
  const csvBase = existing.source === TRIP_SOURCE.CSV
    ? existing
    : incoming.source === TRIP_SOURCE.CSV
      ? incoming
      : null;

  if (csvBase) {
    const other = csvBase === existing ? incoming : existing;
    // Keep a fare together with its own currency and US dollar figure.
    const money = csvBase.fare > 0 || csvBase.usd > 0 || !(other.fare > 0) ? csvBase : other;
    return {
      ...csvBase,
      id: isUuid(csvBase.id) ? csvBase.id : (isUuid(other.id) ? other.id : csvBase.id),
      from: csvBase.from !== "Unknown" ? csvBase.from : other.from,
      to: csvBase.to !== "Unknown" ? csvBase.to : other.to,
      fromSafe: csvBase.fromSafe !== "Unknown" ? csvBase.fromSafe : other.fromSafe,
      toSafe: csvBase.toSafe !== "Unknown" ? csvBase.toSafe : other.toSafe,
      city: csvBase.city !== "Unknown" ? csvBase.city : other.city,
      product: csvBase.product !== "Unknown" ? csvBase.product : other.product,
      fare: money.fare,
      cancelFee: money.cancelFee,
      currency: money.currency || other.currency,
      usd: money.usd || 0,
      fareLocal: money.fareLocal,
      currencyLocal: money.currencyLocal,
      miles: csvBase.miles > 0 ? csvBase.miles : other.miles,
      mins: csvBase.mins > 0 ? csvBase.mins : other.mins,
      airport: csvBase.airport || other.airport
    };
  }

  // Receipt vs receipt: keep newer sentAt or higher fare (e.g. tip update) while preserving known fields.
  const preferIncoming =
    (incoming.sentAt && !existing.sentAt) ||
    (incoming.sentAt && existing.sentAt && incoming.sentAt > existing.sentAt) ||
    (!incoming.sentAt && !existing.sentAt && incoming.fare > existing.fare);

  const primary = preferIncoming ? incoming : existing;
  const fallback = preferIncoming ? existing : incoming;
  return {
    ...primary,
    from: primary.from !== "Unknown" ? primary.from : fallback.from,
    to: primary.to !== "Unknown" ? primary.to : fallback.to,
    fromSafe: primary.fromSafe !== "Unknown" ? primary.fromSafe : fallback.fromSafe,
    toSafe: primary.toSafe !== "Unknown" ? primary.toSafe : fallback.toSafe,
    city: primary.city !== "Unknown" ? primary.city : fallback.city,
    product: primary.product !== "Unknown" ? primary.product : fallback.product,
    miles: primary.miles > 0 ? primary.miles : fallback.miles,
    mins: primary.mins > 0 ? primary.mins : fallback.mins,
    a: primary.a || fallback.a,
    b: primary.b || fallback.b,
    airport: primary.airport || fallback.airport
  };
}

/**
 * Merge multiple trip lists with UUID and minute+place deduplication.
 */
export function mergeTripLists(...lists) {
  const byUuid = new Map();
  const bySlot = new Map();
  const records = [];

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      if (!t || !(t.start instanceof Date) || Number.isNaN(t.start.getTime())) continue;
      const uuidKey = isUuid(t.id) ? t.id.toLowerCase() : null;
      const slotKey = `${t.start.toISOString().slice(0, 16)}|${(t.fromSafe || t.from || "unknown").toLowerCase()}`;

      let idx = uuidKey && byUuid.has(uuidKey) ? byUuid.get(uuidKey) : undefined;
      if (idx === undefined && bySlot.has(slotKey)) {
        const candIdx = bySlot.get(slotKey);
        const cand = records[candIdx];
        // Do not collapse two distinct UUIDs at the same minute into one trip.
        if (!uuidKey || !isUuid(cand.id) || cand.id === uuidKey) {
          idx = candIdx;
        }
      }

      if (idx === undefined) {
        idx = records.length;
        records.push(t);
      } else {
        records[idx] = mergeTwoTrips(records[idx], t);
      }

      const merged = records[idx];
      if (isUuid(merged.id)) byUuid.set(merged.id.toLowerCase(), idx);
      bySlot.set(slotKey, idx);
    }
  }

  return records
    .map(t => {
      if ("sentAt" in t) {
        const { sentAt, ...rest } = t;
        return rest;
      }
      return t;
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}
