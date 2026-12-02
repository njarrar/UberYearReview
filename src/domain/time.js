/* Civil wall-clock UTC container time engine and offline ~180-city timezone lookup.
 * Every Trip Date stores local wall-clock components inside a UTC Date container so
 * stats and cards never shift across viewer timezones or DST boundaries. */

import { MIN_YEAR, maxValidYear } from "./schema.js";

export const MON = Object.freeze(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
export const MON_LONG = Object.freeze([
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
]);
export const DOW = Object.freeze(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
export const DOW_LONG = Object.freeze([
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"
]);

/**
 * Create a civil wall-clock Date stored in UTC container, clamped to [2009, currentYear+1].
 */
export function toCivilDate(y, mo0, d, h = 0, mi = 0, sec = 0) {
  if (
    !Number.isFinite(y) || !Number.isFinite(mo0) || !Number.isFinite(d) ||
    !Number.isFinite(h) || !Number.isFinite(mi) || !Number.isFinite(sec)
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(y, mo0, d, h, mi, sec));
  if (Number.isNaN(dt.getTime())) return null;
  const yr = dt.getUTCFullYear();
  if (yr < MIN_YEAR || yr > maxValidYear()) return null;
  return dt;
}

/* ~185 global metro centers [lat, lng, IANA timezone] for offline coordinate timezone lookup. */
const CITY_TZS = [
  // North America
  [47.61, -122.33, "America/Los_Angeles"], // Seattle
  [45.52, -122.68, "America/Los_Angeles"], // Portland
  [37.77, -122.42, "America/Los_Angeles"], // San Francisco
  [37.34, -121.89, "America/Los_Angeles"], // San Jose
  [34.05, -118.24, "America/Los_Angeles"], // Los Angeles
  [32.72, -117.16, "America/Los_Angeles"], // San Diego
  [36.17, -115.14, "America/Los_Angeles"], // Las Vegas
  [38.58, -121.49, "America/Los_Angeles"], // Sacramento
  [49.28, -123.12, "America/Vancouver"],   // Vancouver
  [33.45, -112.07, "America/Phoenix"],     // Phoenix
  [32.22, -110.97, "America/Phoenix"],     // Tucson
  [39.74, -104.99, "America/Denver"],      // Denver
  [40.76, -111.89, "America/Denver"],      // Salt Lake City
  [35.08, -106.65, "America/Denver"],      // Albuquerque
  [51.05, -114.07, "America/Edmonton"],    // Calgary
  [53.54, -113.49, "America/Edmonton"],    // Edmonton
  [41.88, -87.63, "America/Chicago"],      // Chicago
  [32.78, -96.80, "America/Chicago"],      // Dallas
  [29.76, -95.37, "America/Chicago"],      // Houston
  [30.27, -97.74, "America/Chicago"],      // Austin
  [29.42, -98.49, "America/Chicago"],      // San Antonio
  [44.98, -93.27, "America/Chicago"],      // Minneapolis
  [36.16, -86.78, "America/Chicago"],      // Nashville
  [29.95, -90.07, "America/Chicago"],      // New Orleans
  [38.63, -90.20, "America/Chicago"],      // St. Louis
  [39.10, -94.58, "America/Chicago"],      // Kansas City
  [43.04, -87.91, "America/Chicago"],      // Milwaukee
  [35.47, -97.52, "America/Chicago"],      // Oklahoma City
  [49.90, -97.14, "America/Winnipeg"],     // Winnipeg
  [40.71, -74.01, "America/New_York"],     // New York
  [42.36, -71.06, "America/New_York"],     // Boston
  [39.95, -75.17, "America/New_York"],     // Philadelphia
  [38.91, -77.04, "America/New_York"],     // Washington DC
  [33.75, -84.39, "America/New_York"],     // Atlanta
  [25.76, -80.19, "America/New_York"],     // Miami
  [28.54, -81.38, "America/New_York"],     // Orlando
  [27.95, -82.46, "America/New_York"],     // Tampa
  [35.23, -80.84, "America/New_York"],     // Charlotte
  [35.78, -78.64, "America/New_York"],     // Raleigh
  [42.33, -83.05, "America/Detroit"],      // Detroit
  [39.96, -83.00, "America/New_York"],     // Columbus
  [41.50, -81.69, "America/New_York"],     // Cleveland
  [40.44, -80.00, "America/New_York"],     // Pittsburgh
  [39.77, -86.16, "America/Indiana/Indianapolis"], // Indianapolis
  [43.65, -79.38, "America/Toronto"],      // Toronto
  [45.50, -73.57, "America/Toronto"],      // Montreal
  [45.42, -75.70, "America/Toronto"],      // Ottawa
  [44.65, -63.57, "America/Halifax"],      // Halifax
  [21.31, -157.86, "Pacific/Honolulu"],    // Honolulu
  [61.22, -149.90, "America/Anchorage"],   // Anchorage
  [18.47, -66.11, "America/Puerto_Rico"],  // San Juan

  // Latin America
  [19.43, -99.13, "America/Mexico_City"],  // Mexico City
  [20.66, -103.35, "America/Mexico_City"], // Guadalajara
  [25.69, -100.32, "America/Monterrey"],   // Monterrey
  [21.16, -86.85, "America/Cancun"],       // Cancun
  [32.51, -117.04, "America/Tijuana"],     // Tijuana
  [14.63, -90.51, "America/Guatemala"],    // Guatemala City
  [9.93, -84.09, "America/Costa_Rica"],    // San Jose CR
  [8.98, -79.52, "America/Panama"],        // Panama City
  [18.49, -69.93, "America/Santo_Domingo"], // Santo Domingo
  [4.71, -74.07, "America/Bogota"],        // Bogota
  [6.24, -75.58, "America/Bogota"],        // Medellin
  [-0.18, -78.47, "America/Guayaquil"],    // Quito
  [-12.05, -77.04, "America/Lima"],        // Lima
  [-16.50, -68.15, "America/La_Paz"],      // La Paz
  [-33.45, -70.67, "America/Santiago"],    // Santiago
  [-34.60, -58.38, "America/Argentina/Buenos_Aires"], // Buenos Aires
  [-31.42, -64.18, "America/Argentina/Cordoba"],      // Cordoba
  [-34.90, -56.16, "America/Montevideo"],  // Montevideo
  [-25.26, -57.58, "America/Asuncion"],    // Asuncion
  [-23.55, -46.63, "America/Sao_Paulo"],   // Sao Paulo
  [-22.91, -43.17, "America/Sao_Paulo"],   // Rio de Janeiro
  [-19.92, -43.94, "America/Sao_Paulo"],   // Belo Horizonte
  [-15.79, -47.88, "America/Sao_Paulo"],   // Brasilia
  [-30.03, -51.23, "America/Sao_Paulo"],   // Porto Alegre
  [-25.43, -49.27, "America/Sao_Paulo"],   // Curitiba
  [-12.97, -38.50, "America/Bahia"],       // Salvador
  [-8.05, -34.88, "America/Recife"],       // Recife
  [-3.73, -38.53, "America/Fortaleza"],    // Fortaleza
  [-3.12, -60.02, "America/Manaus"],       // Manaus

  // UK & Europe
  [51.51, -0.13, "Europe/London"],         // London
  [53.48, -2.24, "Europe/London"],         // Manchester
  [52.49, -1.90, "Europe/London"],         // Birmingham
  [55.95, -3.19, "Europe/London"],         // Edinburgh
  [55.86, -4.25, "Europe/London"],         // Glasgow
  [53.35, -6.26, "Europe/Dublin"],         // Dublin
  [38.72, -9.14, "Europe/Lisbon"],         // Lisbon
  [41.16, -8.63, "Europe/Lisbon"],         // Porto
  [64.15, -21.94, "Atlantic/Reykjavik"],   // Reykjavik
  [48.86, 2.35, "Europe/Paris"],           // Paris
  [45.76, 4.84, "Europe/Paris"],           // Lyon
  [43.30, 5.37, "Europe/Paris"],           // Marseille
  [43.71, 7.26, "Europe/Paris"],           // Nice
  [40.42, -3.70, "Europe/Madrid"],         // Madrid
  [41.39, 2.17, "Europe/Madrid"],          // Barcelona
  [37.39, -5.98, "Europe/Madrid"],         // Seville
  [39.47, -0.38, "Europe/Madrid"],         // Valencia
  [52.37, 4.90, "Europe/Amsterdam"],       // Amsterdam
  [51.92, 4.48, "Europe/Amsterdam"],       // Rotterdam
  [50.85, 4.35, "Europe/Brussels"],        // Brussels
  [52.52, 13.41, "Europe/Berlin"],         // Berlin
  [48.14, 11.58, "Europe/Berlin"],         // Munich
  [50.11, 8.68, "Europe/Berlin"],          // Frankfurt
  [53.55, 9.99, "Europe/Berlin"],          // Hamburg
  [51.23, 6.77, "Europe/Berlin"],          // Dusseldorf
  [47.37, 8.54, "Europe/Zurich"],          // Zurich
  [46.20, 6.14, "Europe/Zurich"],          // Geneva
  [48.21, 16.37, "Europe/Vienna"],         // Vienna
  [45.46, 9.19, "Europe/Rome"],            // Milan
  [41.90, 12.50, "Europe/Rome"],           // Rome
  [45.44, 12.32, "Europe/Rome"],           // Venice
  [43.77, 11.26, "Europe/Rome"],           // Florence
  [40.85, 14.27, "Europe/Rome"],           // Naples
  [55.68, 12.57, "Europe/Copenhagen"],     // Copenhagen
  [59.33, 18.07, "Europe/Stockholm"],      // Stockholm
  [59.91, 10.75, "Europe/Oslo"],           // Oslo
  [52.23, 21.01, "Europe/Warsaw"],         // Warsaw
  [50.06, 19.94, "Europe/Warsaw"],         // Krakow
  [50.08, 14.44, "Europe/Prague"],         // Prague
  [47.50, 19.04, "Europe/Budapest"],       // Budapest
  [45.81, 15.98, "Europe/Zagreb"],         // Zagreb
  [44.79, 20.45, "Europe/Belgrade"],       // Belgrade
  [60.17, 24.94, "Europe/Helsinki"],       // Helsinki
  [59.44, 24.75, "Europe/Tallinn"],        // Tallinn
  [56.95, 24.11, "Europe/Riga"],           // Riga
  [54.69, 25.28, "Europe/Vilnius"],        // Vilnius
  [44.43, 26.10, "Europe/Bucharest"],      // Bucharest
  [42.70, 23.32, "Europe/Sofia"],          // Sofia
  [37.98, 23.73, "Europe/Athens"],         // Athens
  [50.45, 30.52, "Europe/Kyiv"],           // Kyiv
  [41.01, 28.98, "Europe/Istanbul"],       // Istanbul
  [39.93, 32.86, "Europe/Istanbul"],       // Ankara
  [55.76, 37.62, "Europe/Moscow"],         // Moscow
  [59.93, 30.34, "Europe/Moscow"],         // St. Petersburg

  // MENA
  [33.57, -7.59, "Africa/Casablanca"],     // Casablanca
  [31.63, -7.98, "Africa/Casablanca"],     // Marrakech
  [36.75, 3.06, "Africa/Algiers"],         // Algiers
  [36.81, 10.18, "Africa/Tunis"],          // Tunis
  [30.04, 31.24, "Africa/Cairo"],          // Cairo
  [31.20, 29.92, "Africa/Cairo"],          // Alexandria
  [31.95, 35.93, "Asia/Amman"],            // Amman
  [33.89, 35.50, "Asia/Beirut"],           // Beirut
  [32.09, 34.78, "Asia/Jerusalem"],        // Tel Aviv
  [24.71, 46.68, "Asia/Riyadh"],           // Riyadh
  [21.49, 39.19, "Asia/Riyadh"],           // Jeddah
  [26.42, 50.09, "Asia/Riyadh"],           // Dammam
  [29.38, 47.98, "Asia/Kuwait"],           // Kuwait City
  [26.23, 50.59, "Asia/Bahrain"],          // Manama
  [25.29, 51.53, "Asia/Qatar"],            // Doha
  [25.20, 55.27, "Asia/Dubai"],            // Dubai
  [24.45, 54.38, "Asia/Dubai"],            // Abu Dhabi
  [23.59, 58.38, "Asia/Muscat"],           // Muscat
  [33.31, 44.37, "Asia/Baghdad"],          // Baghdad
  [35.69, 51.39, "Asia/Tehran"],           // Tehran
  [41.72, 44.83, "Asia/Tbilisi"],          // Tbilisi
  [40.41, 49.87, "Asia/Baku"],             // Baku

  // Sub-Saharan Africa
  [14.72, -17.47, "Africa/Dakar"],         // Dakar
  [5.36, -4.01, "Africa/Abidjan"],         // Abidjan
  [5.60, -0.19, "Africa/Accra"],           // Accra
  [6.52, 3.38, "Africa/Lagos"],            // Lagos
  [9.06, 7.49, "Africa/Lagos"],            // Abuja
  [-1.29, 36.82, "Africa/Nairobi"],        // Nairobi
  [-4.04, 39.67, "Africa/Nairobi"],        // Mombasa
  [0.35, 32.58, "Africa/Kampala"],         // Kampala
  [-6.79, 39.21, "Africa/Dar_es_Salaam"],  // Dar es Salaam
  [9.03, 38.75, "Africa/Addis_Ababa"],     // Addis Ababa
  [-1.94, 30.06, "Africa/Kigali"],         // Kigali
  [-26.20, 28.05, "Africa/Johannesburg"],  // Johannesburg
  [-33.92, 18.42, "Africa/Johannesburg"],  // Cape Town
  [-29.86, 31.02, "Africa/Johannesburg"],  // Durban
  [-15.39, 28.32, "Africa/Lusaka"],        // Lusaka
  [-17.83, 31.05, "Africa/Harare"],        // Harare

  // South Asia
  [24.86, 67.00, "Asia/Karachi"],          // Karachi
  [31.52, 74.36, "Asia/Karachi"],          // Lahore
  [33.68, 73.05, "Asia/Karachi"],          // Islamabad
  [28.61, 77.21, "Asia/Kolkata"],          // Delhi
  [19.08, 72.88, "Asia/Kolkata"],          // Mumbai
  [12.97, 77.59, "Asia/Kolkata"],          // Bengaluru
  [17.39, 78.49, "Asia/Kolkata"],          // Hyderabad
  [13.08, 80.27, "Asia/Kolkata"],          // Chennai
  [22.57, 88.36, "Asia/Kolkata"],          // Kolkata
  [18.52, 73.86, "Asia/Kolkata"],          // Pune
  [23.02, 72.57, "Asia/Kolkata"],          // Ahmedabad
  [6.93, 79.86, "Asia/Colombo"],           // Colombo
  [27.72, 85.32, "Asia/Kathmandu"],        // Kathmandu
  [23.81, 90.41, "Asia/Dhaka"],            // Dhaka

  // Southeast & East Asia
  [13.76, 100.50, "Asia/Bangkok"],         // Bangkok
  [21.03, 105.85, "Asia/Ho_Chi_Minh"],     // Hanoi
  [10.82, 106.63, "Asia/Ho_Chi_Minh"],     // Ho Chi Minh City
  [3.14, 101.69, "Asia/Kuala_Lumpur"],     // Kuala Lumpur
  [1.35, 103.82, "Asia/Singapore"],        // Singapore
  [-6.21, 106.85, "Asia/Jakarta"],         // Jakarta
  [-8.67, 115.21, "Asia/Makassar"],        // Bali
  [14.60, 120.98, "Asia/Manila"],          // Manila
  [22.32, 114.17, "Asia/Hong_Kong"],       // Hong Kong
  [25.03, 121.57, "Asia/Taipei"],          // Taipei
  [31.23, 121.47, "Asia/Shanghai"],        // Shanghai
  [39.90, 116.41, "Asia/Shanghai"],        // Beijing
  [22.54, 114.06, "Asia/Shanghai"],        // Shenzhen
  [23.13, 113.26, "Asia/Shanghai"],        // Guangzhou
  [30.57, 104.07, "Asia/Shanghai"],        // Chengdu
  [37.57, 126.98, "Asia/Seoul"],           // Seoul
  [35.18, 129.08, "Asia/Seoul"],           // Busan
  [35.68, 139.65, "Asia/Tokyo"],           // Tokyo
  [34.69, 135.50, "Asia/Tokyo"],           // Osaka
  [35.01, 135.77, "Asia/Tokyo"],           // Kyoto
  [43.06, 141.35, "Asia/Tokyo"],           // Sapporo
  [43.22, 76.85, "Asia/Almaty"],           // Almaty
  [41.30, 69.24, "Asia/Tashkent"],         // Tashkent

  // Oceania
  [-33.87, 151.21, "Australia/Sydney"],    // Sydney
  [-37.81, 144.96, "Australia/Melbourne"], // Melbourne
  [-27.47, 153.03, "Australia/Brisbane"],  // Brisbane
  [-34.93, 138.60, "Australia/Adelaide"],  // Adelaide
  [-31.95, 115.86, "Australia/Perth"],     // Perth
  [-36.85, 174.76, "Pacific/Auckland"],    // Auckland
  [-41.29, 174.78, "Pacific/Auckland"]     // Wellington
];

const TZ_GRID_CACHE = new Map();

export function lookupTimezone(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "UTC";
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return "UTC";
  if (lat === 0 && lng === 0) return "UTC";

  const gridKey = `${Math.round(lat * 4)},${Math.round(lng * 4)}`;
  const cached = TZ_GRID_CACHE.get(gridKey);
  if (cached !== undefined) return cached;

  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestTz = null;
  let bestDist2 = Infinity;

  for (let i = 0; i < CITY_TZS.length; i++) {
    const c = CITY_TZS[i];
    const dLat = lat - c[0];
    let dLng = lng - c[1];
    if (dLng > 180) dLng -= 360;
    else if (dLng < -180) dLng += 360;
    const dist2 = dLat * dLat + (dLng * cosLat) * (dLng * cosLat);
    if (dist2 < bestDist2) {
      bestDist2 = dist2;
      bestTz = c[2];
    }
  }

  // Within ~10 degrees (~1100 km) of a catalogued metro center, use its true IANA zone (with DST).
  let res;
  if (bestTz && bestDist2 <= 100) {
    res = bestTz;
  } else {
    // Longitude fallback using POSIX Etc/GMT sign convention (inverted from UTC).
    const offsetHours = Math.max(-12, Math.min(12, Math.round(lng / 15)));
    if (offsetHours === 0) res = "Etc/GMT";
    else res = offsetHours > 0 ? `Etc/GMT-${offsetHours}` : `Etc/GMT+${Math.abs(offsetHours)}`;
  }

  if (TZ_GRID_CACHE.size < 4096) TZ_GRID_CACHE.set(gridKey, res);
  return res;
}

const TZ_FMT_CACHE = new Map();
const TZ_DAY_OFF_CACHE = new Map();

function getTzFormatter(tz) {
  let fmt = TZ_FMT_CACHE.get(tz);
  if (fmt !== undefined) return fmt;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
  } catch {
    fmt = null;
  }
  TZ_FMT_CACHE.set(tz, fmt);
  return fmt;
}

function exactOffsetMs(utcMs, fmt) {
  const parts = fmt.formatToParts(new Date(utcMs));
  let y = 0, mo = 0, d = 0, h = 0, mi = 0, sec = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.type === "year") y = Number(p.value);
    else if (p.type === "month") mo = Number(p.value);
    else if (p.type === "day") d = Number(p.value);
    else if (p.type === "hour") h = Number(p.value) % 24;
    else if (p.type === "minute") mi = Number(p.value);
    else if (p.type === "second") sec = Number(p.value);
  }
  return Date.UTC(y, mo - 1, d, h, mi, sec) - utcMs;
}

function utcMsToCivilDate(utcMs, tz) {
  const fmt = getTzFormatter(tz);
  if (!fmt) return null;

  // Constant-offset fast path: if UTC day start and next day start share the exact same
  // IANA offset (363/365 days), offset is mathematically constant across the entire day.
  // On DST transition days, fall back to exact Intl.DateTimeFormat per timestamp.
  const dayIdx = Math.floor(utcMs / 86400000);
  let dayCache = TZ_DAY_OFF_CACHE.get(tz);
  if (!dayCache) {
    dayCache = new Map();
    TZ_DAY_OFF_CACHE.set(tz, dayCache);
  }
  let dayOff = dayCache.get(dayIdx);
  if (dayOff === undefined) {
    const startOff = exactOffsetMs(dayIdx * 86400000, fmt);
    const endOff = exactOffsetMs((dayIdx + 1) * 86400000, fmt);
    dayOff = startOff === endOff ? startOff : null;
    if (dayCache.size < 8192) dayCache.set(dayIdx, dayOff);
  }

  const civilMs = dayOff !== null ? utcMs + dayOff : utcMs + exactOffsetMs(utcMs, fmt);
  const dt = new Date(civilMs);
  const yr = dt.getUTCFullYear();
  if (yr < MIN_YEAR || yr > maxValidYear()) return null;
  return dt;
}

/* Short timezone code offset map (minutes east of UTC). */
const TZ_ABBR_OFFSETS = Object.freeze({
  UTC: 0, GMT: 0, Z: 0,
  EST: -300, EDT: -240,
  CST: -360, CDT: -300,
  MST: -420, MDT: -360,
  PST: -480, PDT: -420,
  AKST: -540, AKDT: -480,
  HST: -600,
  AST: -240, ADT: -180,
  BRT: -180, ART: -180, CLT: -240, COT: -300, PET: -300,
  BST: 60, WET: 0, WEST: 60,
  CET: 60, CEST: 120,
  EET: 120, EEST: 180,
  MSK: 180, TRT: 180,
  GST: 240,
  IST: 330, PKT: 300,
  ICT: 420, SGT: 480, HKT: 480,
  JST: 540, KST: 540,
  AEST: 600, AEDT: 660, ACST: 570, AWST: 480, NZST: 720, NZDT: 780,
  WAT: 60, CAT: 120, SAST: 120, EAT: 180
});

const TZ_ABBR_TO_IANA = Object.freeze({
  EST: "America/New_York", EDT: "America/New_York",
  CST: "America/Chicago", CDT: "America/Chicago",
  MST: "America/Denver", MDT: "America/Denver",
  PST: "America/Los_Angeles", PDT: "America/Los_Angeles",
  GMT: "UTC", UTC: "UTC"
});

const ISO_TS_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?(?:\s+([A-Z]{2,5}))?$/i;
const US_TS_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?(?:\s+([A-Z]{2,5}))?$/i;

function parseOffsetMinutes(offStr) {
  if (!offStr) return null;
  const u = offStr.toUpperCase();
  if (u === "Z") return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(u);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3]));
}

function fastDig2(s, i) {
  const a = s.charCodeAt(i) - 48;
  const b = s.charCodeAt(i + 1) - 48;
  return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
}

function fastDig4(s, i) {
  const hi = fastDig2(s, i);
  const lo = fastDig2(s, i + 2);
  return hi >= 0 && lo >= 0 ? hi * 100 + lo : -1;
}

/**
 * Parse a CSV timestamp into a civil wall-clock UTC Date container, or null.
 * Handles spaced offsets (-05:00, -0700), +0000 UTC, ISO-8601 Z, and EST/PST/UTC codes.
 */
export function parseCsvTimestamp(str, isLocal = false, lat = null, lng = null, tzHint = null) {
  if (!str || typeof str !== "string") return null;
  const s = str.trim();
  if (s.length < 8 || s.startsWith("1970-01-01")) return null;

  let y, mo, d, h = 0, mi = 0, sec = 0;
  let offStr = null;
  let abbrStr = null;
  let fastParsed = false;

  // Zero-regex fast path for fixed-width ISO timestamps: "YYYY-MM-DD HH:MM:SS..." or "YYYY-MM-DDTHH:MM:SSZ"
  if (
    s.length >= 19 &&
    s.charCodeAt(4) === 45 &&
    s.charCodeAt(7) === 45 &&
    (s.charCodeAt(10) === 32 || s.charCodeAt(10) === 84) &&
    s.charCodeAt(13) === 58 &&
    s.charCodeAt(16) === 58
  ) {
    y = fastDig4(s, 0);
    mo = fastDig2(s, 5);
    d = fastDig2(s, 8);
    h = fastDig2(s, 11);
    mi = fastDig2(s, 14);
    sec = fastDig2(s, 17);
    if (y >= MIN_YEAR && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && sec >= 0 && sec <= 59) {
      if (s.length === 19) {
        fastParsed = true;
      } else if (s.length === 20 && (s.charCodeAt(19) === 90 || s.charCodeAt(19) === 122)) {
        offStr = "Z";
        fastParsed = true;
      } else if (s.endsWith(" +0000 UTC") && s.length === 29) {
        offStr = "+0000";
        abbrStr = "UTC";
        fastParsed = true;
      }
    }
  }

  if (!fastParsed) {
    let m = ISO_TS_RE.exec(s);
    if (m) {
      y = Number(m[1]);
      mo = Number(m[2]);
      d = Number(m[3]);
      h = m[4] ? Number(m[4]) : 0;
      mi = m[5] ? Number(m[5]) : 0;
      sec = m[6] ? Number(m[6]) : 0;
      offStr = m[7] || null;
      abbrStr = m[8] ? m[8].toUpperCase() : null;
    } else {
      m = US_TS_RE.exec(s);
      if (!m) return null;
      mo = Number(m[1]);
      d = Number(m[2]);
      y = Number(m[3]);
      h = m[4] ? Number(m[4]) : 0;
      mi = m[5] ? Number(m[5]) : 0;
      sec = m[6] ? Number(m[6]) : 0;
      if (m[7]) {
        const ampm = m[7].toUpperCase();
        h = h % 12;
        if (ampm === "PM") h += 12;
      }
      offStr = m[8] || null;
      abbrStr = m[9] ? m[9].toUpperCase() : null;
    }
  }

  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;

  // Local columns already hold rider wall-clock components; store directly in UTC container.
  if (isLocal) {
    return toCivilDate(y, mo - 1, d, h, mi, sec);
  }

  const rawUtcMs = Date.UTC(y, mo - 1, d, h, mi, sec);
  if (Number.isNaN(rawUtcMs)) return null;

  const numOffMin = parseOffsetMinutes(offStr);
  const abbrOffMin = abbrStr && Object.prototype.hasOwnProperty.call(TZ_ABBR_OFFSETS, abbrStr)
    ? TZ_ABBR_OFFSETS[abbrStr]
    : null;

  // Explicit non-zero local offset without coordinates: components are already local wall clock.
  const effectiveOffsetMin = numOffMin !== null ? numOffMin : (abbrOffMin !== null ? abbrOffMin : 0);
  const trueUtcMs = rawUtcMs - effectiveOffsetMin * 60000;

  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  if (hasCoords) {
    const tz = lookupTimezone(lat, lng);
    const civil = utcMsToCivilDate(trueUtcMs, tz);
    if (civil) return civil;
  }

  if (tzHint && typeof tzHint === "string") {
    const cleanHint = tzHint.trim();
    const mapped = TZ_ABBR_TO_IANA[cleanHint.toUpperCase()] || cleanHint;
    if (mapped && mapped !== "UTC") {
      const civil = utcMsToCivilDate(trueUtcMs, mapped);
      if (civil) return civil;
    }
  }

  // If timestamp carried a non-zero offset (-05:00, EST, etc.), preserve its wall-clock digits.
  if (effectiveOffsetMin !== 0) {
    return toCivilDate(y, mo - 1, d, h, mi, sec);
  }

  return toCivilDate(y, mo - 1, d, h, mi, sec);
}

export function dayNum(d) {
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 864e5);
}

export function fromDay(n) {
  return new Date(n * 864e5);
}

/**
 * A "day" runs from 4:00 AM to 3:59 AM so late-night 1:30 AM rides count as late, not early.
 */
export function clockKey(d) {
  return ((d.getUTCHours() * 60 + d.getUTCMinutes()) - 240 + 1440) % 1440;
}

export function fmtTime(d) {
  if (!d || Number.isNaN(d.getTime())) return "";
  const h24 = d.getUTCHours();
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${mi} ${suffix}`;
}

export function fmtHHMM(d) {
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function fmtDate(d) {
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtDateY(d) {
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
