/* Multilingual Uber ride receipt parser (.eml, .mbox, Gmail API).
 * Zero RegExp lookbehinds. Extracts Trip UUID before HTML stripping, blocks non-ride emails,
 * supports EN/AR/FR/ES/DE/PT, multi-stop routes, multiline totals, and negative refunds. */

import { makeTrip, TRIP_STATUS, TRIP_SOURCE } from "../schema.js";
import { safeCurrency, cleanProduct, isAirport, placeOf, cityOf, stripStreetNumber } from "../normalize.js";
import { toCivilDate, dayNum } from "../time.js";
import {
  htmlToLines, textToLines, decodeBytes, b64Bytes, decodeWords,
  parseHeaders, headerParam, mimeBodies
} from "./mime.js";
import { parseMoney, isMoneyLike } from "./money.js";
import { isUberFrom, isAuthenticatedUberGmail } from "./sender.js";

const MAX_RAW_SCAN = 512 * 1024;
const KM_TO_MI = 0.621371;

const UUID_PART = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_EXTRACT_RE = new RegExp(
  `(?:xid|trip\\s*id\\s*:?\\s*\\|?\\s*|trips/|trip_uuid=|tripUuid=|tips/trip/|receipts/)(${UUID_PART})`,
  "i"
);

const SUBJECT_NON_RIDE_RE = /\b(?:uber\s*eats|eats|uber\s*one|uber\s*pass|uber\s*cash|gift\s*card|monthly\s*statement|weekly\s*summary|year\s*in\s*review|promo\s*code|verification\s*code|security\s*alert|password\s*reset|data\s*is\s*ready|your\s*order\s*with|order\s*receipt|delivery\s*receipt)\b/i;

const NON_RIDE_RE = /thanks\s+for\s+ordering|uber\s+eats\s+(?:order|receipt)|your\s+order\s+(?:with|from)|order\s+subtotal|delivery\s+fee|food\s+delivery|uber\s+one\s+membership\s+(?:receipt|renewal|billing)|monthly\s+(?:billing\s+)?statement|monthly\s+trip\s+summary|your\s+uber\s+cash\s+balance|you\s+reloaded\s+uber\s+cash|add\s+funds\s+to\s+uber\s+cash/i;

const RIDE_SIGNAL_RE = /trip|ride|riding|course|trajet|viaje|fahrt|viagem|رحلة|رحلتك|أوبر|اوبر|pickup|dropoff|chauffeur|driver/i;

const CANCEL_RE = /cancel+ed\s+trip|cancel+ation\s+fee|course\s+annul[ée]e|frais\s+d['’]annulation|viaje\s+cancelado|tarifa\s+de\s+cancelaci[oó]n|stornierte\s+fahrt|stornogeb[üu]hr|viagem\s+cancelada|taxa\s+de\s+cancelamento|رحلة\s+ملغاة|رسوم\s+الإلغاء/i;

const REFUND_RE = /\b(?:refund|refunded|fare\s+adjustment|credit\s+issued|remboursement|reembolso|erstattung|استرداد)\b/i;

const MONTHS = Object.freeze({
  // English
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
  // French
  janv: 0, janvier: 0, fevr: 1, fevrier: 1, mars: 2, avr: 3, avril: 3,
  mai: 4, juin: 5, juil: 6, juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11,
  // Spanish
  ene: 0, enero: 0, febrero: 1, marzo: 2, abr: 3, abril: 3, mayo: 4, junio: 5, julio: 6,
  ago: 7, agosto: 7, set: 8, septiembre: 8, octubre: 9, noviembre: 10, dic: 11, diciembre: 11,
  // German
  januar: 0, februar: 1, marz: 2, maerz: 2, juni: 5, juli: 6, okt: 9, oktober: 9, dez: 11, dezember: 11,
  // Portuguese
  janeiro: 0, fev: 1, fevereiro: 1, marco: 2, maio: 4, junho: 5, julho: 6,
  setembro: 8, out: 9, outubro: 9, novembro: 10, dezembro: 11,
  // Arabic
  "يناير": 0, "فبراير": 1, "مارس": 2, "أبريل": 3, "ابريل": 3, "مايو": 4,
  "يونيو": 5, "يوليو": 6, "أغسطس": 7, "اغسطس": 7, "سبتمبر": 8,
  "أكتوبر": 9, "اكتوبر": 9, "نوفمبر": 10, "ديسمبر": 11,
  "شباط": 1, "آذار": 2, "نيسان": 3, "أيار": 4, "حزيران": 5, "تموز": 6, "آب": 7, "أيلول": 8
});

function foldAccents(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function normalizeDigits(str) {
  if (!str) return "";
  let s = String(str).replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "");
  let out = "";
  let changed = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0660 && c <= 0x0669) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += String.fromCharCode(48 + (c - 0x0660));
    } else if (c >= 0x06f0 && c <= 0x06f9) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += String.fromCharCode(48 + (c - 0x06f0));
    } else if (c === 0x066b) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += ".";
    } else if (c === 0x066c) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += ",";
    } else if (changed) {
      out += s[i];
    }
  }
  return changed ? out : s;
}

function lookupMonth(tok) {
  if (!tok) return undefined;
  const clean = tok.replace(/\.$/, "");
  if (Object.prototype.hasOwnProperty.call(MONTHS, clean)) return MONTHS[clean];
  const folded = foldAccents(clean);
  if (Object.prototype.hasOwnProperty.call(MONTHS, folded)) return MONTHS[folded];
  const p3 = folded.slice(0, 3);
  if (p3.length === 3 && Object.prototype.hasOwnProperty.call(MONTHS, p3)) return MONTHS[p3];
  return undefined;
}

const WORD_DATE_MDY_RE = /([A-Za-z\u00C0-\u024F\u0600-\u06FF]{2,15})\.?\s+(\d{1,2}),?\s+(\d{4})/g;
const WORD_DATE_DMY_RE = /(\d{1,2})\.?\s+(?:de\s+)?([A-Za-z\u00C0-\u024F\u0600-\u06FF]{2,15})\.?\s+(?:de\s+)?(\d{4})/g;
const ISO_DATE_RE = /\b(20\d{2})-(\d{2})-(\d{2})\b/;

function findDate(full) {
  let best = null;

  WORD_DATE_MDY_RE.lastIndex = 0;
  let m;
  while ((m = WORD_DATE_MDY_RE.exec(full)) !== null) {
    const mo = lookupMonth(m[1]);
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (mo !== undefined && d >= 1 && d <= 31 && y >= 2009 && y <= 2100) {
      best = { y, mo, d, at: m.index };
      break;
    }
  }

  WORD_DATE_DMY_RE.lastIndex = 0;
  while ((m = WORD_DATE_DMY_RE.exec(full)) !== null) {
    if (best && m.index >= best.at) break;
    const d = Number(m[1]);
    const mo = lookupMonth(m[2]);
    const y = Number(m[3]);
    if (mo !== undefined && d >= 1 && d <= 31 && y >= 2009 && y <= 2100) {
      best = { y, mo, d, at: m.index };
      break;
    }
  }

  if (best) return best;

  const iso = ISO_DATE_RE.exec(full);
  if (iso) {
    const y = Number(iso[1]);
    const mo = Number(iso[2]) - 1;
    const d = Number(iso[3]);
    if (mo >= 0 && mo <= 11 && d >= 1 && d <= 31) {
      return { y, mo, d, at: iso.index };
    }
  }
  return null;
}

const TIME_AMPM_RE = /(\d{1,2}):(\d{2})(?!:\d)\s*([ap]\.?\s?m\.?|ص|م|صباحا|صباحاً|مساء|مساءً)/i;
const TIME_AR_PRE_RE = /(ص|م)\s*(\d{1,2}):(\d{2})(?!:\d)/;
const TIME_FR_RE = /\b(\d{1,2})h(\d{2})\b/i;
const TIME_24_RE = /(\d{1,2}):(\d{2})(?!:\d)/;

function parseClock(s) {
  if (!s) return null;
  let m = TIME_AMPM_RE.exec(s);
  if (m) {
    let h = Number(m[1]);
    const mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    const mer = m[3].toLowerCase();
    const isPm = mer.startsWith("p") || mer.startsWith("م");
    const isAm = mer.startsWith("a") || mer.startsWith("ص");
    if (isPm || isAm) {
      h = h % 12;
      if (isPm) h += 12;
    }
    return { h, m: mi };
  }

  m = TIME_AR_PRE_RE.exec(s);
  if (m) {
    let h = Number(m[2]) % 12;
    const mi = Number(m[3]);
    if (mi > 59) return null;
    if (m[1] === "م") h += 12;
    return { h, m: mi };
  }

  m = TIME_FR_RE.exec(s);
  if (m) {
    const h = Number(m[1]);
    const mi = Number(m[2]);
    if (h < 24 && mi < 60) return { h, m: mi };
  }

  m = TIME_24_RE.exec(s);
  if (m) {
    const h = Number(m[1]);
    const mi = Number(m[2]);
    if (h < 24 && mi < 60) return { h, m: mi };
  }
  return null;
}

// Start of pickup/dropoff stop line: "8:29 PM", "11:31am", "09:01pm Jumeirah Beach Rd", "18h30 Rue...", "8:29 م ..."
const STAMP_RE = /^(?:(ص|م)\s*)?(\d{1,2}[:h]\d{2})(?!:\d)\s*([ap]\.?\s?m\.?|ص|م)?(?![\d/])\s*(.*)$/i;

const NOT_ADDR_RE = /^(?:visa|mastercard|amex|american\s+express|discover|diners|apple\s+pay|google\s+pay|paypal|uber\s+cash|cash|debit|credit|card|switch|payments?|charged|amount\s+charged|billed\s+to|total|subtotal|sub-total|trip\s+fare|base\s+fare|booking\s+fee|tip|tips|vat|tax|taxes|license\s+plate|trip\s+id|receipt|download\s+pdf|view\s+receipt|help|support|rate\s+your|you\s+rode\s+with|personal|business|profile|membership|savings|promo|discount|paid\s+with|payment\s+method|paiement|pago|zahlung|pagamento|الدفع)\b/i;
const MASKED_CARD_RE = /[•*]{3,}\s*\d{3,4}/;
const SLASH_DATE_RE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/;

function isValidStopAddr(addr) {
  if (!addr) return false;
  const trimmed = addr.trim();
  if (trimmed.length < 3) return false;
  if (/^\d+(?:[.,]\d+)?$/.test(trimmed)) return false;
  if (SLASH_DATE_RE.test(trimmed)) return false;
  if (MASKED_CARD_RE.test(trimmed)) return false;
  if (NOT_ADDR_RE.test(trimmed)) return false;
  if (isMoneyLike(trimmed)) return false;
  return true;
}

const DIST_STREET_RE = /\b\d+(?:[.,]\d+)?\s*(?:mile|mi|km)\s+(?:rd|road|st|street|ave|avenue|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|pkwy)\b/i;
const DIST_1_RE = /(\d+(?:[.,]\d+)?)\s*(?:\|\s*)?(miles|mi|kilometers|kilometres|kil[oó]metros|kilom[eè]tres|quil[oô]metros|km|كم|كيلومتر)(?![A-Za-z])/i;
const DIST_2_RE = /(?:^|[\s|])(kilometers|kilometres|kil[oó]metros|kilom[eè]tres|quil[oô]metros|km|miles)\s*\|?\s*(\d+(?:[.,]\d+)?)(?![A-Za-z])/i;

const DUR_HMS_RE = /(?:trip\s*time|duration|dur[ée]e|duraci[oó]n|dauer|dura[çc][aã]o|مدة\s*الرحلة)\s*\|?\s*(\d{1,2}):(\d{2}):(\d{2})|(\d{1,2}):(\d{2}):(\d{2})\s*\|?\s*(?:trip\s*time|duration|dur[ée]e|duraci[oó]n|dauer|dura[çc][aã]o)/i;
const DUR_HM_RE = /(\d{1,2})\s*(?:h|hr|hrs|hours?|heures?|horas?|std\.?|stunden?|ساعة|ساعات)\s*,?\s*(\d{1,2})\s*(?:m|min|mins|minutes?|minutos?|minuten?|دقيقة|دقائق)(?![A-Za-z])/i;
const DUR_MIN_RE = /(\d{1,3})\s*(?:min|mins|minutes?|minutos?|minuten?|دقيقة|دقائق)(?![A-Za-z])(?:,?\s*(\d{1,2})\s*(?:s|sec|secs|seconds?|segundos?|sekunden?|ثانية))?/i;

const SAVINGS_LINE_RE = /\b(?:total\s+(?:savings|saved|discount)|you\s+saved|savings|subtotal|sub-total|membership\s+discount|promo(?:tion)?)\b/i;

const TOTAL_LINE_RES = [
  /\b(?:total\s+fare|montant\s+total|montant\s+factur[ée]|importe\s+total|valor\s+total|gesamtbetrag|gesamt|total)\b:?/i,
  /(?:الإجمالي|المجموع|إجمالي\s+الأجرة):?/,
  /\b(?:amount\s+charged|charged)\b:?/i,
  /\b(?:cancel+ation\s+fee|frais\s+d['’]annulation|tarifa\s+de\s+cancelaci[oó]n|stornogeb[üu]hr|taxa\s+de\s+cancelamento)\b:?|رسوم\s+الإلغاء/i
];

function extractFare(lines, full) {
  for (let r = 0; r < TOTAL_LINE_RES.length; r++) {
    const labelRe = TOTAL_LINE_RES[r];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (SAVINGS_LINE_RE.test(line)) continue;
      const m = labelRe.exec(line);
      if (!m) continue;

      // Check remainder of the same line after the label first.
      const after = line.slice(m.index + m[0].length);
      let p = parseMoney(after);
      if (!p) p = parseMoney(line);

      // Handle multiline "Total\n$44.10" (and "Amount Charged\n•••• 0000\nAED24.75").
      if (!p && i + 1 < lines.length) {
        const next1 = lines[i + 1];
        if (!SAVINGS_LINE_RE.test(next1)) {
          p = parseMoney(next1);
          if (!p && i + 2 < lines.length && (MASKED_CARD_RE.test(next1) || NOT_ADDR_RE.test(next1))) {
            const next2 = lines[i + 2];
            if (!SAVINGS_LINE_RE.test(next2)) p = parseMoney(next2);
          }
        }
      }

      if (p) return p;
    }
  }

  // Fallback: scan lines for the first non-negative, non-savings money token.
  for (let i = 0; i < lines.length; i++) {
    if (SAVINGS_LINE_RE.test(lines[i])) continue;
    const p = parseMoney(lines[i]);
    if (p && p.amount >= 0) return p;
  }

  const any = parseMoney(full);
  return any && any.amount >= 0 ? any : null;
}

/**
 * Parse a single Uber receipt email into a canonical Trip (plus internal `sentAt` for mergeTrips),
 * or null if the message is not a ride receipt.
 */
export function parseReceipt({ subject = "", html = "", text = "", sentAt = null } = {}) {
  const normSubject = normalizeDigits(subject);
  if (SUBJECT_NON_RIDE_RE.test(normSubject)) return null;

  const rawHtml = typeof html === "string" ? html.slice(0, MAX_RAW_SCAN) : "";
  const rawText = typeof text === "string" ? text.slice(0, MAX_RAW_SCAN) : "";

  // Extract Trip UUID from raw HTML links BEFORE stripping tags.
  const rawIdMatch = UUID_EXTRACT_RE.exec(rawHtml) || UUID_EXTRACT_RE.exec(rawText);

  const rawLines = rawHtml ? htmlToLines(rawHtml) : textToLines(rawText);
  if (!rawLines.length) return null;

  const lines = new Array(rawLines.length);
  for (let i = 0; i < rawLines.length; i++) {
    lines[i] = normalizeDigits(rawLines[i]);
  }
  const full = lines.join("\n");
  const flat = lines.join(" | ");

  const headSample = full.slice(0, 4000);
  if (NON_RIDE_RE.test(headSample)) return null;

  const canceled = CANCEL_RE.test(`${normSubject} ${flat.slice(0, 800)}`);
  if (!canceled && !RIDE_SIGNAL_RE.test(`${normSubject} ${flat}`)) return null;

  // 1. Trip date (local civil calendar day).
  const D = findDate(full);
  const sent = sentAt instanceof Date
    ? (!Number.isNaN(sentAt.getTime()) ? sentAt : null)
    : sentAt
      ? (() => { const d = new Date(sentAt); return Number.isNaN(d.getTime()) ? null : d; })()
      : null;

  const day = D
    ? { y: D.y, mo: D.mo, d: D.d }
    : sent
      ? { y: sent.getUTCFullYear(), mo: sent.getUTCMonth(), d: sent.getUTCDate() }
      : null;
  if (!day) return null;

  const headerLine = D ? full.slice(D.at, D.at + 48).split("\n")[0] : "";
  const reqClock = D ? parseClock(headerLine) : null;

  // 2. Multi-stop pickup and dropoff extraction (stops[0] .. stops.at(-1)).
  const stops = [];
  const stopLineIndices = new Set();

  for (let i = 0; i < lines.length && stops.length < 10; i++) {
    const cells = lines[i].split(" | ");
    for (let c = 0; c < cells.length; c++) {
      const m = STAMP_RE.exec(cells[c]);
      if (!m) continue;
      const clockStr = `${m[1] || ""} ${m[2]} ${m[3] || ""}`.trim();
      const ck = parseClock(clockStr);
      if (!ck || ck.h > 23) continue;

      let addr = (m[4] || "").trim();
      let usedNextLine = false;
      if (!addr && c + 1 < cells.length) {
        addr = cells[c + 1].trim();
      }
      if (!addr && i + 1 < lines.length && !STAMP_RE.test(lines[i + 1])) {
        addr = lines[i + 1].split(" | ")[0].trim();
        usedNextLine = true;
      }

      if (!isValidStopAddr(addr)) continue;
      stops.push({ ck, addr });
      stopLineIndices.add(i);
      if (usedNextLine) stopLineIndices.add(i + 1);
      break;
    }
  }

  // 2013 legacy plain-text fallback (dropoff only).
  if (!stops.length) {
    const mDrop = /(?:Dropoff Location|Destination|Destino):\s*([^\n]+)/i.exec(full);
    if (mDrop && isValidStopAddr(mDrop[1])) {
      stops.push({ ck: null, addr: "", legacyMissing: true }, { ck: null, addr: mDrop[1].trim() });
    }
  }

  const pick = stops.length && !stops[0].legacyMissing ? stops[0] : null;
  const drop = stops.length >= 2 ? stops[stops.length - 1] : null;

  const makeAt = (ck, plusDay = 0) => toCivilDate(day.y, day.mo, day.d + plusDay, ck.h, ck.m);

  let start = pick && pick.ck
    ? makeAt(pick.ck, 0)
    : reqClock
      ? makeAt(reqClock, 0)
      : sent
        ? toCivilDate(day.y, day.mo, day.d, sent.getUTCHours(), sent.getUTCMinutes())
        : toCivilDate(day.y, day.mo, day.d, 12, 0);
  if (!start) return null;

  // Midnight rollover anchored to request time or sentAt.
  let rolledDay = false;
  if (pick && pick.ck) {
    const pickMins = pick.ck.h * 60 + pick.ck.m;
    if (reqClock) {
      const reqMins = reqClock.h * 60 + reqClock.m;
      if (reqMins - pickMins > 6 * 60) {
        const nextStart = makeAt(pick.ck, 1);
        if (nextStart) {
          start = nextStart;
          rolledDay = true;
        }
      }
    } else if (sent && pick.ck.h < 4) {
      const headerDay = toCivilDate(day.y, day.mo, day.d);
      if (headerDay && dayNum(sent) === dayNum(headerDay) + 1 && sent.getUTCHours() < 12) {
        const nextStart = makeAt(pick.ck, 1);
        if (nextStart) {
          start = nextStart;
          rolledDay = true;
        }
      }
    }
  }

  let end = null;
  if (drop && drop.ck) {
    end = makeAt(drop.ck, rolledDay ? 1 : 0);
    if (end && end.getTime() < start.getTime()) {
      end = new Date(end.getTime() + 864e5);
    }
  }

  // 3. Distance and duration scanners (Pass 1: single non-stop lines; Pass 2: split label/value line pairs).
  let miles = 0;
  let distLineIdx = -1;
  const matchDist = textChunk => {
    let m = DIST_1_RE.exec(textChunk);
    if (m) {
      let val = parseFloat(m[1].replace(",", "."));
      if (Number.isFinite(val)) {
        if (/^(?:k|q|كم|كيلومتر)/i.test(m[2])) val *= KM_TO_MI;
        return val;
      }
    }
    m = DIST_2_RE.exec(textChunk);
    if (m) {
      let val = parseFloat(m[2].replace(",", "."));
      if (Number.isFinite(val)) {
        if (/^(?:k|q)/i.test(m[1])) val *= KM_TO_MI;
        return val;
      }
    }
    return null;
  };

  for (let pass = 0; pass < 2 && distLineIdx < 0; pass++) {
    for (let i = 0; i < lines.length; i++) {
      if (stopLineIndices.has(i) || DIST_STREET_RE.test(lines[i])) continue;
      let textChunk = lines[i];
      if (pass === 1) {
        if (i + 1 >= lines.length || stopLineIndices.has(i + 1) || DIST_STREET_RE.test(lines[i + 1])) continue;
        textChunk = `${lines[i]} | ${lines[i + 1]}`;
      }
      const val = matchDist(textChunk);
      if (val !== null) {
        miles = val;
        distLineIdx = i;
        break;
      }
    }
  }

  let mins = 0;
  const matchDur = textChunk => {
    let m = DUR_HMS_RE.exec(textChunk);
    if (m) {
      const [h, mi, s] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
      return Math.round(Number(h) * 60 + Number(mi) + Number(s) / 60);
    }
    m = DUR_HM_RE.exec(textChunk);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    m = DUR_MIN_RE.exec(textChunk);
    if (m) return Math.round(Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0));
    return 0;
  };

  for (let pass = 0; pass < 2 && mins === 0; pass++) {
    for (let i = 0; i < lines.length; i++) {
      if (stopLineIndices.has(i)) continue;
      let textChunk = lines[i];
      if (pass === 1) {
        if (i + 1 >= lines.length || stopLineIndices.has(i + 1)) continue;
        textChunk = `${lines[i]} | ${lines[i + 1]}`;
      }
      const val = matchDur(textChunk);
      if (val > 0) {
        mins = val;
        break;
      }
    }
  }
  if (!mins && end && start && end.getTime() > start.getTime()) {
    mins = Math.round((end.getTime() - start.getTime()) / 60000);
  }

  // 4. Ride product type.
  let productRaw = null;
  let pm = /\bCAR\s+(Uber\w*|[A-Z][\w ]{1,20}?)\s*(?:\||$)/.exec(flat);
  if (pm) productRaw = pm[1];
  if (!productRaw) {
    const carIdx = lines.findIndex(l => /^car$/i.test(l));
    if (carIdx > 0) productRaw = lines[carIdx - 1].split(" | ").pop();
  }
  if (!productRaw && distLineIdx >= 0) {
    const firstCell = lines[distLineIdx].split(" | ")[0];
    if (!/\d/.test(firstCell) && firstCell.length <= 28) {
      productRaw = firstCell;
    } else if (distLineIdx > 0) {
      const prevLine = lines[distLineIdx - 1];
      if (!/\d/.test(prevLine) && prevLine.length <= 28 && !/details|trip|thanks|receipt/i.test(prevLine)) {
        productRaw = prevLine;
      }
    }
  }

  // 5. Fare extraction with negative refund handling.
  const paid = extractFare(lines, full);

  // Skip standalone refund/credit notices with negative totals.
  if (paid && paid.amount < 0) {
    if ((!pick && !drop) || REFUND_RE.test(`${normSubject} ${headSample}`)) {
      return null;
    }
  }

  if (!pick && !drop && !paid) return null;

  const fareAmt = paid && paid.amount > 0 ? paid.amount : 0;
  const currency = paid ? safeCurrency(paid.currency) : null;

  // 6. Dedupe ID (prefer raw HTML UUID -> flattened UUID -> minute|place fallback).
  const idMatch = rawIdMatch || UUID_EXTRACT_RE.exec(flat);
  const rawFrom = pick ? pick.addr : "";
  const rawTo = drop ? drop.addr : "";
  const fromPlace = placeOf(rawFrom);
  const toPlace = placeOf(rawTo);
  const id = idMatch
    ? idMatch[1].toLowerCase()
    : `${start.toISOString().slice(0, 16)}|${fromPlace.toLowerCase()}`;

  const trip = makeTrip({
    id,
    start,
    end,
    mins: canceled ? 0 : Math.max(0, mins),
    miles: canceled ? 0 : miles,
    fare: fareAmt,
    cancelFee: canceled ? fareAmt : 0,
    currency,
    from: fromPlace,
    to: toPlace,
    fromSafe: stripStreetNumber(fromPlace),
    toSafe: stripStreetNumber(toPlace),
    a: null,
    b: null,
    wait: 0,
    surge: 1,
    airport: isAirport(`${rawFrom} ${rawTo}`),
    product: cleanProduct(productRaw),
    city: cityOf(rawFrom || rawTo),
    status: canceled ? TRIP_STATUS.CANCELED : TRIP_STATUS.COMPLETED,
    source: TRIP_SOURCE.RECEIPT
  });

  // Preserve internal sentAt so mergeTrips() can select tip-updated receipts accurately.
  return { ...trip, sentAt: sent };
}

/**
 * Deduplicate receipts by trip ID. Keeps the newest email per trip (handling null sentAt cleanly)
 * and backfills any missing location/distance/product details from earlier copies.
 */
export function mergeTrips(list) {
  const byId = new Map();
  if (!Array.isArray(list)) return [];

  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!t || !(t.start instanceof Date) || Number.isNaN(t.start.getTime())) continue;
    const key = t.id || `${t.start.toISOString().slice(0, 16)}|${(t.from || "unknown").toLowerCase()}`;
    const old = byId.get(key);

    if (!old) {
      byId.set(key, t);
      continue;
    }

    const replace =
      (t.sentAt && !old.sentAt) ||
      (t.sentAt && old.sentAt && t.sentAt > old.sentAt) ||
      (!t.sentAt && !old.sentAt && t.fare > old.fare);

    const winner = replace ? t : old;
    const loser = replace ? old : t;
    byId.set(key, {
      ...winner,
      from: winner.from !== "Unknown" ? winner.from : loser.from,
      to: winner.to !== "Unknown" ? winner.to : loser.to,
      fromSafe: winner.fromSafe !== "Unknown" ? winner.fromSafe : loser.fromSafe,
      toSafe: winner.toSafe !== "Unknown" ? winner.toSafe : loser.toSafe,
      city: winner.city !== "Unknown" ? winner.city : loser.city,
      product: winner.product !== "Unknown" ? winner.product : loser.product,
      miles: winner.miles > 0 ? winner.miles : loser.miles,
      mins: winner.mins > 0 ? winner.mins : loser.mins,
      airport: winner.airport || loser.airport
    });
  }

  return [...byId.values()]
    .map(t => {
      const { sentAt, ...rest } = t;
      return rest;
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * Parse a raw .eml message string.
 */
export function fromEml(raw) {
  if (!raw || typeof raw !== "string") return null;
  const crlf = raw.indexOf("\r\n\r\n");
  const lf = raw.indexOf("\n\n");
  const cut = crlf >= 0 && (lf < 0 || crlf < lf) ? crlf : lf;
  const head = parseHeaders(cut < 0 ? raw : raw.slice(0, cut));

  if (head.allFrom.length !== 1 || !isUberFrom(head.from)) return null;

  const { html, text } = mimeBodies(raw);
  return parseReceipt({
    subject: decodeWords(head.subject || ""),
    html,
    text,
    sentAt: head.date ? new Date(head.date) : null
  });
}

/**
 * Parse a Gmail API message (format=full).
 * Verifies single authenticated @uber.com sender by default (`opts.verifyAuth !== false`).
 */
export function fromGmailMessage(msg, attachmentText = {}, opts = {}) {
  if (!msg || !msg.payload) return null;
  const headers = Array.isArray(msg.payload.headers) ? msg.payload.headers : [];
  const verifyAuth = opts.verifyAuth !== undefined ? Boolean(opts.verifyAuth) : true;

  if (verifyAuth) {
    if (!isAuthenticatedUberGmail(headers)) return null;
  } else {
    const fromHeaders = headers.filter(h => h && typeof h.name === "string" && h.name.toLowerCase() === "from");
    if (fromHeaders.length !== 1 || !isUberFrom(fromHeaders[0].value)) return null;
  }

  const hs = Object.create(null);
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if (!h || typeof h.name !== "string") continue;
    const k = h.name.toLowerCase();
    if (hs[k] === undefined) hs[k] = h.value || "";
  }

  const out = { html: "", text: "" };
  function walk(part, depth) {
    if (!part || depth > 8 || (out.html && out.text)) return;
    const type = (part.mimeType || "").toLowerCase();
    if (type === "text/html" || type === "text/plain") {
      const ctHeader = (part.headers || []).find(h => h && /^content-type$/i.test(h.name));
      const cs = headerParam(ctHeader ? ctHeader.value : "", "charset") || "utf-8";
      let data = "";
      if (part.body && part.body.data) {
        data = decodeBytes(b64Bytes(part.body.data), cs);
      } else if (part.body && part.body.attachmentId && attachmentText) {
        const fetched = attachmentText[part.body.attachmentId];
        if (typeof fetched === "string") data = fetched;
        else if (fetched instanceof Uint8Array) data = decodeBytes(fetched, cs);
      }
      if (type === "text/html" && !out.html && data) out.html = data;
      if (type === "text/plain" && !out.text && data) out.text = data;
    }
    const parts = part.parts;
    if (Array.isArray(parts)) {
      for (let i = 0; i < parts.length; i++) walk(parts[i], depth + 1);
    }
  }
  walk(msg.payload, 0);

  const sentAt = msg.internalDate
    ? new Date(Number(msg.internalDate))
    : hs.date
      ? new Date(hs.date)
      : null;

  return parseReceipt({
    subject: decodeWords(hs.subject || ""),
    html: out.html,
    text: out.text,
    sentAt
  });
}

/**
 * List body parts too large to ship inline in Gmail API `format=full`.
 * Capped to at most 1 HTML part and 1 plain-text part, returning `[{ id, charset }]`.
 */
export function pendingBodyParts(msg) {
  if (!msg || !msg.payload) return [];
  let hasHtml = false;
  let hasText = false;
  let htmlPart = null;
  let textPart = null;

  function walk(part, depth) {
    if (!part || depth > 8 || (hasHtml && hasText)) return;
    const type = (part.mimeType || "").toLowerCase();
    if (type === "text/html" && !hasHtml) {
      if (part.body && part.body.data) {
        hasHtml = true;
      } else if (part.body && part.body.attachmentId) {
        const ctHeader = (part.headers || []).find(h => h && /^content-type$/i.test(h.name));
        htmlPart = {
          id: part.body.attachmentId,
          charset: headerParam(ctHeader ? ctHeader.value : "", "charset") || "utf-8"
        };
        hasHtml = true;
      }
    } else if (type === "text/plain" && !hasText) {
      if (part.body && part.body.data) {
        hasText = true;
      } else if (part.body && part.body.attachmentId) {
        const ctHeader = (part.headers || []).find(h => h && /^content-type$/i.test(h.name));
        textPart = {
          id: part.body.attachmentId,
          charset: headerParam(ctHeader ? ctHeader.value : "", "charset") || "utf-8"
        };
        hasText = true;
      }
    }
    const parts = part.parts;
    if (Array.isArray(parts)) {
      for (let i = 0; i < parts.length; i++) walk(parts[i], depth + 1);
    }
  }
  walk(msg.payload, 0);

  const result = [];
  if (htmlPart) result.push(htmlPart);
  if (textPart) result.push(textPart);
  return result;
}
