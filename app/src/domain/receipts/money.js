/* Safari-safe zero-lookbehind linear ISO-4217 money parser.
 * Handles negative signs, accounting parentheses, Indian lakhs, 0-decimal dot-thousands,
 * 3-decimal dinars, European comma-decimals, French-Canadian suffixes, and bidi marks. */

import { ISO_4217, ZERO_DP, THREE_DP } from "../normalize.js";

const SYMBOLS = [
  ["ARS$", "ARS"], ["COP$", "COP"], ["CLP$", "CLP"],
  ["CA$", "CAD"], ["AU$", "AUD"], ["NZ$", "NZD"], ["MX$", "MXN"],
  ["HK$", "HKD"], ["US$", "USD"], ["NT$", "TWD"], ["RD$", "DOP"],
  ["C$", "CAD"], ["A$", "AUD"], ["S$", "SGD"], ["R$", "BRL"],
  ["S/.", "PEN"], ["Rs.", "INR"], ["Rs", "INR"],
  ["CHF", "CHF"], ["Kč", "CZK"], ["zł", "PLN"], ["Ft", "HUF"], ["RM", "MYR"], ["Rp", "IDR"], ["kr", "SEK"],
  ["د.إ", "AED"], ["ر.س", "SAR"], ["د.أ", "JOD"], ["ج.م", "EGP"], ["د.ك", "KWD"], ["ر.ق", "QAR"],
  ["$", "USD"], ["£", "GBP"], ["€", "EUR"], ["₹", "INR"], ["¥", "JPY"], ["₩", "KRW"],
  ["₺", "TRY"], ["₪", "ILS"], ["₱", "PHP"], ["₦", "NGN"], ["₫", "VND"], ["฿", "THB"],
  ["₴", "UAH"], ["₸", "KZT"], ["₵", "GHS"], ["₡", "CRC"], ["₲", "PYG"]
];

const SYM_TO_CUR = new Map(SYMBOLS);

const SUFFIX_SYMBOLS = [
  "CA$", "US$", "AU$", "NZ$", "HK$", "MX$", "S$", "R$", "C$", "A$",
  "€", "$", "£", "₹", "¥", "zł", "Kč", "Ft", "kr", "CHF",
  "د.إ", "ر.س", "د.أ", "ج.م", "د.ك", "ر.ق"
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PREFIX_SYM_RE = SYMBOLS.map(([s]) => escapeRe(s)).join("|");
const SUFFIX_SYM_RE = SUFFIX_SYMBOLS.map(escapeRe).join("|");

// Linear number pattern: Indian lakhs (1,23,456.00), grouped thousands (1,234.50 / 1.250,50 / 1 250,50), or plain decimal.
// Bounded repeats keep each match short, so long digit runs in an email stay fast.
const NUM_RE = "(?:\\d{1,2}(?:,\\d{2}){0,4},\\d{3}(?:\\.\\d{1,3})?|\\d{1,3}(?:[.,]\\d{3}){1,5}(?:[.,]\\d{1,3})?|\\d{1,3}(?: \\d{3}){1,5}(?![0-9])(?:[.,]\\d{1,3})?|\\d{1,12}(?:[.,]\\d{1,3})?)";

// Prefix match: optional sign/open-paren + (symbol or 3-letter uppercase ISO) + optional sign + number + optional close-paren.
// Uses single-space bounds (normalizeInput collapses whitespace runs) to stay strictly linear O(N).
const PREFIX_MONEY_RE = new RegExp(
  `(\\()?([-\\u2212])? ?(${PREFIX_SYM_RE}|[A-Z]{3}) ?([-\\u2212])? ?(${NUM_RE})(\\))?`,
  "g"
);

// Suffix match: optional sign/open-paren + number + optional space + (suffix symbol or 3-letter uppercase ISO) + optional close-paren.
const SUFFIX_MONEY_RE = new RegExp(
  `(\\()?([-\\u2212])? ?(${NUM_RE}) ?(${SUFFIX_SYM_RE}|[A-Z]{3})(\\))?`,
  "g"
);

const BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u034F]/g;

function normalizeInput(raw) {
  let s = String(raw || "")
    .replace(BIDI_RE, "")
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\s]+/g, " ");

  // Convert Eastern Arabic (U+0660..U+0669) and Persian (U+06F0..U+06F9) digits and separators.
  let out = "";
  let changed = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x0660 && code <= 0x0669) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += String.fromCharCode(48 + (code - 0x0660));
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += String.fromCharCode(48 + (code - 0x06f0));
    } else if (code === 0x066b) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += ".";
    } else if (code === 0x066c) {
      if (!changed) { out = s.slice(0, i); changed = true; }
      out += ",";
    } else if (changed) {
      out += s[i];
    }
  }
  return changed ? out : s;
}

function isAsciiLetter(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(code) {
  return code >= 48 && code <= 57;
}

function isAlnum(code) {
  return isAsciiLetter(code) || isAsciiDigit(code);
}

function parseAmount(rawNum, currency) {
  let s = rawNum.replace(/ /g, "");
  const lc = s.lastIndexOf(",");
  const ld = s.lastIndexOf(".");

  if (lc >= 0 && ld >= 0) {
    if (lc > ld) {
      // European: 1.250,50
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      // US/UK/Indian: 1,234.50 or 1,23,456.00
      s = s.replace(/,/g, "");
    }
  } else if (lc >= 0) {
    const parts = s.split(",");
    if (parts.length > 2) {
      // Multiple commas: 1,234,567 or 1,23,456
      s = s.replace(/,/g, "");
    } else {
      const dec = parts[1];
      if (dec.length === 3) {
        s = THREE_DP.has(currency) ? `${parts[0]}.${dec}` : `${parts[0]}${dec}`;
      } else {
        s = `${parts[0]}.${dec}`;
      }
    }
  } else if (ld >= 0) {
    const parts = s.split(".");
    if (parts.length > 2) {
      // Multiple dots: 1.234.567
      s = s.replace(/\./g, "");
    } else {
      const dec = parts[1];
      if (dec.length === 3 && ZERO_DP.has(currency)) {
        // 0-decimal currencies with dot-thousands: CLP 4.500, IDR 50.000
        s = `${parts[0]}${dec}`;
      }
    }
  }

  const val = Number(s);
  return Number.isFinite(val) ? val : NaN;
}

function resolveCurrency(mark) {
  if (SYM_TO_CUR.has(mark)) return SYM_TO_CUR.get(mark);
  if (mark.length === 3 && ISO_4217.has(mark)) return mark;
  return null;
}

/**
 * Parse the first valid currency + amount from `str`.
 * Zero RegExp lookbehinds; verifies left/right boundaries manually via charCode checks.
 */
export function parseMoney(str) {
  if (!str || typeof str !== "string") return null;
  const s = normalizeInput(str);
  if (!s) return null;

  let best = null;

  // 1. Scan prefix-currency candidates (e.g. "$44.10", "-$1.80", "($0.98)", "AED58.50", "₹1,23,456.00", "CLP 4.500").
  PREFIX_MONEY_RE.lastIndex = 0;
  let m;
  while ((m = PREFIX_MONEY_RE.exec(s)) !== null) {
    const full = m[0];
    const openParen = m[1];
    const signBefore = m[2];
    const mark = m[3];
    const signAfter = m[4];
    const numStr = m[5];
    const closeParen = m[6];

    const cur = resolveCurrency(mark);
    if (!cur) continue;

    // Boundary check before the matched prefix (no lookbehind!).
    const markOffset = m.index + full.indexOf(mark);
    if (markOffset > 0) {
      const prevCode = s.charCodeAt(markOffset - 1);
      // Reject glued letters/digits before symbol or ISO code: TOTALS$44, USA$44, Abu Bakr 14.
      if (isAlnum(prevCode)) continue;
    }

    // If mark is an ASCII alphabetic code (e.g. AED, JOD, kr, Rs), reject if glued to a preceding letter
    // or if there is a trailing letter right after an integer like "CAD 4B" (unit/apartment).
    const numEnd = m.index + full.length - (closeParen ? 1 : 0);
    if (numEnd < s.length) {
      const nextCode = s.charCodeAt(numEnd);
      // Reject clock times like "USD 12:00".
      if (nextCode === 58) continue; // ':'
      // Reject single-letter unit suffix on integer (e.g. "TRY 4B"), while allowing "SAR 27.40November".
      if (isAsciiLetter(nextCode) && !numStr.includes(".") && !numStr.includes(",")) {
        const nextNext = numEnd + 1 < s.length ? s.charCodeAt(numEnd + 1) : 0;
        if (!isAsciiLetter(nextNext)) continue;
      }
    }

    // Reject if number immediately follows a colon (e.g. "12:00") or another digit.
    const numStart = m.index + full.indexOf(numStr, markOffset - m.index + mark.length);
    if (numStart > 0 && s.charCodeAt(numStart - 1) === 58) continue;

    const amt = parseAmount(numStr, cur);
    if (!Number.isFinite(amt)) continue;

    const isNeg = Boolean(signBefore || signAfter || (openParen && closeParen));
    const signedAmt = isNeg && amt > 0 ? -amt : amt;

    best = { index: m.index, amount: signedAmt, currency: cur };
    break;
  }

  // 2. Scan suffix-currency candidates (e.g. "12,50 €", "1.250,50 €", "24,50 $", "45.00 EUR").
  SUFFIX_MONEY_RE.lastIndex = 0;
  while ((m = SUFFIX_MONEY_RE.exec(s)) !== null) {
    if (best && m.index >= best.index) break;

    const full = m[0];
    const openParen = m[1];
    const signBefore = m[2];
    const numStr = m[3];
    const mark = m[4];
    const closeParen = m[5];

    const cur = resolveCurrency(mark);
    if (!cur) continue;

    // Boundary check before the number.
    const numOffset = m.index + full.indexOf(numStr);
    if (numOffset > 0) {
      const prevCode = s.charCodeAt(numOffset - 1);
      // Reject "12:00 USD" (prev is ':'), "A12 €" (prev is letter), or split number (prev is digit).
      if (prevCode === 58 || isAlnum(prevCode)) continue;
    }

    // Boundary check after the currency mark.
    const markEnd = m.index + full.length - (closeParen ? 1 : 0);
    if (markEnd < s.length) {
      const afterCode = s.charCodeAt(markEnd);
      // Reject "12 EURope" or "12 krone" when glued to trailing letters.
      if (isAsciiLetter(afterCode)) continue;
    }

    const amt = parseAmount(numStr, cur);
    if (!Number.isFinite(amt)) continue;

    const isNeg = Boolean(signBefore || (openParen && closeParen));
    const signedAmt = isNeg && amt > 0 ? -amt : amt;

    best = { index: m.index, amount: signedAmt, currency: cur };
    break;
  }

  return best ? { amount: best.amount, currency: best.currency } : null;
}

export function isMoneyLike(str) {
  return parseMoney(str) !== null;
}
