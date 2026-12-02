/**
 * Story card builders and pile renderer for Rearview.
 * Supports full 13-card deck and curated 5-card Light Year Mode (1..5 rides).
 * All untrusted strings are escaped via esc() and dynamic places/cities are wrapped in <bdi>.
 */

import {
  esc,
  n0,
  n1,
  pct,
  dur,
  plural,
  withArticle,
  cityToIata
} from "../domain/normalize.js";
import {
  MON,
  toCivilDate,
  dayNum,
  fmtHHMM,
  fmtDate,
  fmtDateY
} from "../domain/time.js";
import { safeDelta, buildFacts, mileRef } from "../domain/stats.js";
import { renderRouteMapSvg } from "./charts.js";

const KM_PER_MI = 1.609344;

export const CARD_NAMES = [
  "the mirror",
  "the punch card",
  "the odometer",
  "the flip board",
  "the exit signs",
  "the departure board",
  "the tape measure",
  "the receipt",
  "the garage",
  "the notes",
  "the plate",
  "the logbook",
  "the passport"
];

export const CARD_DWELL_MS = {
  "k-cover": 5500,
  "k-punch": 5500,
  "k-odo": 7000,
  "k-flip": 7000,
  "k-exit": 7000,
  "k-board": 7000,
  "k-tape": 7000,
  "k-receipt": 9500,
  "k-garage": 7000,
  "k-notes": 9500,
  "k-plate": 5500,
  "k-log": 9500,
  "k-pass": 9500
};

const PAPER_CARDS = new Set(["k-punch", "k-tape", "k-notes", "k-pass", "k-receipt", "k-log"]);

const CARS = {
  sedan: `<path pathLength="100" d="M10 50 L10 41 Q12 35 22 34 L55 31 Q70 17 95 15 L125 15 Q140 16 152 29 L180 33 Q190 35 191 43 L191 50 Z"/><path pathLength="100" class="w" d="M63 31 Q75 20 95 19 L105 19 L105 31 Z M110 19 L124 19 Q136 20 146 31 L110 31 Z"/><circle pathLength="100" cx="45" cy="52" r="11"/><circle pathLength="100" class="w" cx="45" cy="52" r="5"/><circle pathLength="100" cx="157" cy="52" r="11"/><circle pathLength="100" class="w" cx="157" cy="52" r="5"/>`,
  suv: `<path pathLength="100" d="M10 52 L10 34 Q11 28 20 27 L40 26 L58 10 L160 10 Q168 10 172 20 L188 28 Q192 31 192 40 L192 52 Z"/><path pathLength="100" class="w" d="M63 26 L73 14 L100 14 L100 26 Z M106 14 L134 14 L134 26 L106 26 Z M140 14 L158 14 Q164 15 166 26 L140 26 Z"/><circle pathLength="100" cx="45" cy="54" r="12"/><circle pathLength="100" class="w" cx="45" cy="54" r="5"/><circle pathLength="100" cx="160" cy="54" r="12"/><circle pathLength="100" class="w" cx="160" cy="54" r="5"/>`,
  limo: `<path pathLength="100" d="M4 50 L4 42 Q6 36 18 35 L62 32 Q80 18 106 16 L142 16 Q156 17 168 30 L192 34 Q197 36 197 43 L197 50 Z"/><path pathLength="100" class="w" d="M70 32 Q84 21 106 20 L120 20 L120 32 Z M125 20 L141 20 Q153 21 161 32 L125 32 Z"/><line pathLength="100" x1="22" y1="40" x2="190" y2="40" class="w"/><circle pathLength="100" cx="42" cy="52" r="11"/><circle pathLength="100" class="w" cx="42" cy="52" r="5"/><circle pathLength="100" cx="165" cy="52" r="11"/><circle pathLength="100" class="w" cx="165" cy="52" r="5"/>`,
  hatch: `<path pathLength="100" d="M16 52 L16 40 Q18 33 28 32 L54 29 Q72 12 100 12 L132 12 Q152 14 170 34 Q182 36 184 44 L184 52 Z"/><path pathLength="100" class="w" d="M62 29 Q78 17 100 16 L108 16 L108 29 Z M113 16 L131 16 Q146 18 158 29 L113 29 Z"/><path pathLength="100" class="w" d="M92 40 q6 -8 12 0 q-6 6 -12 0 Z"/><circle pathLength="100" cx="48" cy="54" r="11"/><circle pathLength="100" class="w" cx="48" cy="54" r="5"/><circle pathLength="100" cx="152" cy="54" r="11"/><circle pathLength="100" class="w" cx="152" cy="54" r="5"/>`
};

function carFor(product) {
  const k = String(product || "").toLowerCase();
  if (/xl|suv|van/.test(k)) return "suv";
  if (/black|lux|premier|select/.test(k)) return "limo";
  if (/green|electric|\bev\b/.test(k)) return "hatch";
  return "sedan";
}

function renderCarSvg(kind, isHero = false) {
  return `<svg class="car${isHero ? " hero-car" : ""}" viewBox="0 0 200 68" aria-hidden="true">${CARS[kind] || CARS.sedan}</svg>`;
}

function bdi(text) {
  return `<bdi>${esc(text)}</bdi>`;
}

function distVal(miles, unit) {
  const m = Number.isFinite(miles) && miles > 0 ? miles : 0;
  return unit === "km" ? m * KM_PER_MI : m;
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonthUtc(y, m0) {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
}

function renderPunchGridSvg(y, dayset) {
  const cols = 31;
  const rows = 12;
  const startX = 16;
  const startY = 8;
  const dx = 10;
  const dy = 10;
  const W = startX + cols * dx + 2;
  const H = startY + rows * dy + 2;
  let body = "";
  let punched = 0;

  for (let m = 0; m < rows; m++) {
    const cy = startY + m * dy;
    body += `<text x="6" y="${cy + 3}" text-anchor="middle" font-family="var(--mono)" font-size="6.8" font-weight="700" fill="currentColor">${esc(MON[m][0])}</text>`;
    const len = daysInMonthUtc(y, m);
    for (let d = 1; d <= cols; d++) {
      if (d > len) continue;
      const cx = startX + (d - 1) * dx + 4;
      const civil = toCivilDate(y, m, d);
      const hit = civil && dayset && dayset.has(dayNum(civil));
      if (hit) {
        punched++;
        body += `<circle class="hole p" style="--d:${m * 31 + d}" cx="${cx}" cy="${cy}" r="3.2"/>`;
      } else {
        body += `<circle class="hole" cx="${cx}" cy="${cy}" r="2.7"/>`;
      }
    }
  }

  return `<svg class="punch-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Calendar punch card for ${y} showing ${n0(punched)} active riding days across 12 months`)}">${body}</svg>`;
}

function renderGaugeSvg(avgSpeed, unit) {
  const safeSpeed = Number.isFinite(avgSpeed) && avgSpeed > 0 ? avgSpeed : 0;
  const baseMin = unit === "km" ? 60 : 40;
  const max = Math.max(baseMin, Math.ceil(Math.max(safeSpeed, 1) / 10) * 10);
  const cx = 100;
  const cy = 92;
  const r = 74;
  const a0 = Math.PI * 0.85;
  const a1 = Math.PI * 2.15;
  const ang = v => a0 + ((a1 - a0) * Math.min(Math.max(v, 0), max)) / max;
  const pt = (rr, a) => [+(cx + rr * Math.cos(a)).toFixed(1), +(cy + rr * Math.sin(a)).toFixed(1)];

  const stepMinor = max > 80 ? 5 : 2;
  const stepMajor = max > 80 ? 20 : 10;

  let g = `<path d="M${pt(r, a0).join(" ")} A${r} ${r} 0 1 1 ${pt(r, a1).join(" ")}" fill="none" stroke="oklch(40% 0.01 260)" stroke-width="2"/>`;

  for (let v = 0; v <= max; v += stepMinor) {
    const a = ang(v);
    const big = v % stepMajor === 0;
    const [x1, y1] = pt(r - (big ? 10 : 5), a);
    const [x2, y2] = pt(r, a);
    g += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="oklch(95% 0.008 90)" stroke-width="${big ? 2 : 1}"/>`;
    if (big) {
      const [tx, ty] = pt(r - 20, a);
      g += `<text x="${tx}" y="${+(ty + 3).toFixed(1)}" text-anchor="middle">${v}</text>`;
    }
  }

  const targetA = ang(safeSpeed);
  const dx = ((r - 6) * Math.cos(targetA)).toFixed(1);
  const dy = ((r - 6) * Math.sin(targetA)).toFixed(1);
  const fromDeg = -(((targetA - a0) * 180) / Math.PI).toFixed(1);
  const unitLabel = unit === "km" ? "AVERAGE KM/H" : "AVERAGE MPH";
  const ariaUnit = unit === "km" ? "kilometers per hour" : "miles per hour";

  // Safari-safe pivot: translate to (cx, cy) on outer <g>, rotate inner <g class="needle"> around (0, 0)
  g += `<g transform="translate(${cx} ${cy})">`
    + `<g class="needle" style="--from:${fromDeg}deg">`
    + `<line x1="0" y1="0" x2="${dx}" y2="${dy}" stroke="oklch(70% 0.18 45)" stroke-width="3" stroke-linecap="round"/>`
    + `</g>`
    + `<circle cx="0" cy="0" r="6" fill="oklch(30% 0.01 260)" stroke="oklch(70% 0.18 45)" stroke-width="2"/>`
    + `</g>`;

  g += `<text class="gauge-unit" x="${cx}" y="${cy + 30}" text-anchor="middle">${unitLabel}</text>`;

  return `<svg class="gauge" viewBox="0 0 200 128" role="img" aria-label="${esc(`Average speed ${Math.round(safeSpeed)} ${ariaUnit}`)}">${g}</svg>`;
}

function renderLedMatrixSvg(hours) {
  const hrs = Array.isArray(hours) && hours.length === 24 ? hours : Array(24).fill(0);
  const max = Math.max(...hrs, 1);
  const peakHr = hrs.indexOf(Math.max(...hrs));
  const cols = 24;
  const rows = 8;
  const stepX = 10;
  const stepY = 10;
  const W = cols * stepX;
  const H = rows * stepY;
  let body = "";

  for (let r = rows - 1; r >= 0; r--) {
    const cy = (rows - 1 - r) * stepY + 5;
    for (let h = 0; h < cols; h++) {
      const cx = h * stepX + 5;
      const lit = (hrs[h] / max) * rows > r && hrs[h] > 0;
      body += lit
        ? `<circle class="led on" style="--c:${h}" cx="${cx}" cy="${cy}" r="3.4"/>`
        : `<circle class="led" cx="${cx}" cy="${cy}" r="3.1"/>`;
    }
  }

  return `<svg class="matrix-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Hourly pickup LED chart across 24 hours. Busiest hour is ${String(peakHr).padStart(2, "0")}:00.`)}">${body}</svg>`;
}

function makeMrz(parts, len = 40) {
  const s = parts
    .map(p => String(p || "").toUpperCase().replace(/[^A-Z0-9]+/g, "<"))
    .join("<<");
  return (s + "<".repeat(len)).slice(0, len);
}

function renderBarcode(seed) {
  let h = 0;
  const str = String(seed || "rearview");
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  let out = "";
  for (let i = 0; i < 46; i++) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const w = (1 + ((h >>> 16) % 3)) * 0.09;
    const op = (h >>> 8) % 4 === 0 ? 0 : 1;
    out += `<i style="width:${w.toFixed(2)}em;opacity:${op}"></i>`;
  }
  return out;
}

/**
 * Escapes raw fact text and wraps the primary hero numeric measurement in <span class="hl">.
 * Operates on plain text before escaping so HTML entities are never corrupted and zero lookbehinds are needed.
 */
function highlightFact(rawText) {
  const text = String(rawText || "");
  const rx = /(\d[\d,.]*(?:\s*(?:h\s+\d+\s*min|min|days|day|rides|ride|times|x|mi|km|%))?|\$\d[\d,.]*)/i;
  const m = rx.exec(text);
  if (!m) return esc(text);
  const before = text.slice(0, m.index);
  const match = m[0];
  const after = text.slice(m.index + match.length);
  return `${esc(before)}<span class="hl">${esc(match)}</span>${esc(after)}`;
}

function logPct(v, minV, maxV) {
  const safeV = Math.max(minV, Math.min(maxV, Number.isFinite(v) && v > 0 ? v : minV));
  return Math.max(4, Math.min(96, ((Math.log10(safeV) - Math.log10(minV)) / (Math.log10(maxV) - Math.log10(minV))) * 100));
}

function clampPinLabel(p) {
  return Math.max(12, Math.min(88, p));
}

function makeCard(slot, id, innerHtml, ariaLabel) {
  return {
    id,
    slot,
    name: CARD_NAMES[slot] || id,
    paper: PAPER_CARDS.has(id),
    dwellMs: CARD_DWELL_MS[id] || 7000,
    innerHtml,
    ariaLabel
  };
}

/**
 * Builds the story deck for ctx.storyYear.
 * Returns 5 curated cards in Light Year Mode (1..5 rides) or all 13 cards otherwise.
 * @param {object} ctx
 * @returns {Array<object>}
 */
export function buildCardsData(ctx) {
  const y = ctx.storyYear;
  const s = ctx.stats;
  const life = ctx.life;
  if (!s || !s.rides) return [];

  const prev = ctx.prev || null;
  const redactor = ctx.redactor;
  const unit = ctx.unit === "km" ? "km" : "mi";
  const isSample = Boolean(ctx.isSample);
  const hideMoney = Boolean(redactor?.isMoneyHidden);
  const hidePlaces = Boolean(redactor?.isPlacesHidden);
  const guessMap = ctx.guessMap;

  const cur = s.currency || "USD";
  const hrs = (s.mins || 0) / 60;
  const dispDist = distVal(s.miles || 0, unit);
  const distUnitShort = unit === "km" ? "km" : "mi";
  const distUnitWord = unit === "km" ? "kilometers" : "miles";
  const distUnitCap = unit === "km" ? "KILOMETERS" : "MILES";

  const placeHtml = (raw, safe) => bdi(redactor ? redactor.place(raw, safe) : (safe || raw || "Unknown"));
  const moneyHtml = (v, c = cur, exact = false) => {
    if (hideMoney) return `<span class="redacted-bar" aria-label="Hidden amount"></span>`;
    return esc(redactor ? redactor.money(v, c, exact) : String(v));
  };
  const moneyPlain = (v, c = cur, exact = false) => {
    if (hideMoney) return "hidden";
    return redactor ? redactor.money(v, c, exact) : String(v);
  };

  const mark = `<div class="mark"><span>rearview</span><span>${esc(y)}</span></div>`;
  const isLightYear = s.rides >= 1 && s.rides <= 5;

  // Determine whether Card 1 should withhold the ride count before Card 2's guess quiz
  const quizPending = !isSample && s.rides >= 6 && !(guessMap && guessMap.has(y));

  // ---------------- Card 1: Rearview Mirror ----------------
  const treeLines = quizPending
    ? `<text x="50" y="79" text-anchor="middle" fill="oklch(22% 0.03 92)" style="font-size:11px">READY</text>`
      + `<text x="50" y="92" text-anchor="middle" fill="oklch(22% 0.03 92)" style="font-size:8.5px">TO ROLL</text>`
    : `<text x="50" y="82" text-anchor="middle" fill="oklch(22% 0.03 92)">${esc(n0(s.rides))}</text>`
      + `<text x="50" y="94" text-anchor="middle" fill="oklch(22% 0.03 92)" style="font-size:9px">${s.rides === 1 ? "RIDE" : "RIDES"}</text>`;

  const coverSay = quizPending
    ? "12 months. Every trip. Take a guess next."
    : isLightYear
      ? `A quiet year on the road: ${n0(s.rides)} ${plural(s.rides, "ride", "rides")} in ${y}.`
      : "Here's what the mirror saw.";

  const coverSr = quizPending
    ? `Rearview ${y} cover. ${n0(dispDist)} ${distUnitWord}, ${n0(hrs)} hours, and ${n0(s.places)} places. Ride count unlocks on the next card.`
    : `Rearview ${y} cover. ${n0(s.rides)} ${plural(s.rides, "ride", "rides")}, ${n0(dispDist)} ${distUnitWord}, ${n0(hrs)} hours, and ${n0(s.places)} places.`;

  const card1 = makeCard(
    0,
    "k-cover",
    `<span class="sr-only">${esc(coverSr)}</span>`
      + `<div class="stem" aria-hidden="true"></div>`
      + `<div class="glass"><span class="yr">${esc(y)}</span><span class="etch">RIDES IN MIRROR ARE CLOSER THAN THEY APPEAR</span></div>`
      + `<div class="hang" aria-hidden="true"><i></i><svg class="tree" viewBox="0 0 100 120" aria-hidden="true"><path d="M50 4 L68 32 L60 32 L80 62 L70 62 L92 100 L58 100 L58 112 L42 112 L42 100 L8 100 L30 62 L20 62 L40 32 L32 32 Z" fill="oklch(86% 0.16 92)" stroke="oklch(70% 0.14 92)" stroke-width="1.5"/><circle cx="50" cy="10" r="3" fill="oklch(15% 0 0)"/>${treeLines}</svg></div>`
      + `<div class="trio"><div><b>${esc(n0(dispDist))}</b>${esc(distUnitWord)}</div><div><b>${esc(n0(hrs))}</b>hours</div><div><b>${esc(n0(s.places))}</b>places</div></div>`
      + `<div class="grow"></div>`
      + `<div class="t">${esc(y)}, from the back seat.</div>`
      + `<p class="say">${esc(coverSay)}</p>`
      + mark,
    `Card 1, the mirror: ${coverSr}`
  );

  // ---------------- Card 2: Punch Card ----------------
  const yearDays = isLeapYear(y) ? 366 : 365;
  const yoy = prev ? safeDelta(s.rides, prev.rides) : null;
  let yoyCopy = "";
  if (yoy) {
    const ytdTag = s.isPartialYear ? " (same point in year)" : "";
    const absPct = yoy.pctText.replace(/^[+-]/, "");
    if (yoy.dir === "down") {
      yoyCopy = `A calmer year. Down ${absPct} from ${y - 1}${ytdTag}.`;
    } else if (yoy.dir === "up") {
      yoyCopy = `Up ${absPct} from ${y - 1}${ytdTag}.`;
    } else {
      yoyCopy = `Right on pace with ${y - 1}${ytdTag}.`;
    }
  }

  let guessBadgeHtml = "";
  if (guessMap && guessMap.has(y)) {
    const gVal = guessMap.get(y);
    if (Number.isFinite(gVal)) {
      guessBadgeHtml = gVal === s.rides
        ? `<span class="guess-badge exact">You guessed ${esc(n0(gVal))}, spot on</span>`
        : `<span class="guess-badge">You guessed ${esc(n0(gVal))}</span>`;
    }
  }

  const card2 = makeCard(
    1,
    "k-punch",
    `<div class="hdr"><span class="t">Ride card</span><span>No. ${esc(y)}</span></div>`
      + renderPunchGridSvg(y, s.dayset)
      + `<div class="perf-strip"><span>ACTIVE DAYS: ${esc(n0(s.activeDays))} / ${yearDays}</span>${guessBadgeHtml}</div>`
      + `<div class="grow"></div>`
      + `<div class="num" data-count="${s.rides}">${esc(n0(s.rides))}</div>`
      + `<p class="say"><b>${plural(s.rides, "ride", "rides")}</b> on ${esc(n0(s.activeDays))} ${plural(s.activeDays, "day", "days")}. Every hole is a day you rode.</p>`
      + (yoyCopy ? `<p class="fine">${esc(yoyCopy)}</p>` : "")
      + mark,
    `Card 2, the punch card: ${n0(s.rides)} ${plural(s.rides, "ride", "rides")} on ${n0(s.activeDays)} days in ${y}.`
  );

  // ---------------- Card 3: Odometer ----------------
  const odoDigits = String(Math.round(dispDist * 10)).padStart(6, "0");
  const intDigits = odoDigits.slice(0, -1).split("");
  const tenthDigit = odoDigits.slice(-1);
  const mph = Number.isFinite(s.avgMph) && s.avgMph > 0
    ? s.avgMph
    : (hrs > 0 && s.miles > 0 ? s.miles / hrs : 0);
  const dispSpeed = unit === "km" ? mph * KM_PER_MI : mph;
  const speedUnitStr = unit === "km" ? "km/h" : "mph";
  const speedLine = dispSpeed > 0
    ? `Your drivers averaged ${Math.round(dispSpeed)} ${speedUnitStr}. Traffic did the rest.`
    : "Average speed was not recorded in this file.";

  const card3 = makeCard(
    2,
    "k-odo",
    `<div class="t">The meter read</div>`
      + renderGaugeSvg(dispSpeed, unit)
      + `<div class="drum" aria-label="${esc(`${n1(dispDist)} ${distUnitWord}`)}">`
      + intDigits.map((c, i) => `<span><em style="--i:${i}">${esc(c)}</em></span>`).join("")
      + `<span class="tenth"><em style="--i:5">${esc(tenthDigit)}</em></span>`
      + `</div>`
      + `<div class="unit">${esc(distUnitCap)}</div>`
      + `<div class="grow"></div>`
      + `<p class="say">${esc(mileRef(s.miles || 0, unit))}</p>`
      + `<p class="fine">${esc(speedLine)}</p>`
      + mark,
    `Card 3, the odometer: ${n1(dispDist)} ${distUnitWord} at an average speed of ${Math.round(dispSpeed)} ${speedUnitStr}.`
  );

  // ---------------- Card 11: License Plate (needed for both Light Year and Full Deck) ----------------
  const primaryPersona = (Array.isArray(s.persona) && s.persona[0]) || ["Steady Rider", "STEADY", `${n0(s.rides)} rides, no drama.`];
  const [pn, plateRaw, pw] = primaryPersona;
  const plateCode = String(plateRaw || "STEADY");
  const secondaryPersonas = Array.isArray(s.persona) ? s.persona.slice(1, 3) : [];
  const secondaryText = secondaryPersonas.length
    ? `Also a bit of ${secondaryPersonas.map(p => `${withArticle(p[0])} ${p[0]}`).join(" and ")}.`
    : "";

  const card11 = makeCard(
    10,
    "k-plate",
    `<div class="t">Your rider type</div><div class="grow"></div><div class="trunk" aria-hidden="true"></div>`
      + `<div class="plate">`
      + `<span class="bolt bolt-l" style="left:22%" aria-hidden="true"></span>`
      + `<span class="bolt bolt-r" style="right:22%" aria-hidden="true"></span>`
      + `<span class="tag">${esc(String(y).slice(-2))}</span>`
      + `<span class="st">REARVIEW</span>`
      + `<span class="tx${plateCode.length >= 7 ? " is-long" : ""}">${esc(plateCode)}</span>`
      + `<span class="bt">RIDER TYPE ${esc(y)}</span>`
      + `</div>`
      + `<div class="who">You're ${esc(withArticle(pn))} ${esc(pn)}.</div>`
      + `<p class="say">${esc(pw)}</p>`
      + (secondaryText ? `<p class="fine">${esc(secondaryText)}</p>` : "")
      + `<div class="grow"></div>`
      + mark,
    `Card 11, the plate: ${plateCode}, ${pn}. ${pw}`
  );

  // ---------------- Card 13: Ride Passport (needed for both Light Year and Full Deck) ----------------
  const cities = Array.isArray(s.cities) ? s.cities : [];
  const stampShapes = ["stamp-circle", "stamp-oval", "stamp-rect"];
  const stampsHtml = hidePlaces
    ? ""
    : cities.slice(0, 6).map((c, i) => {
        const iata = c.iata || cityToIata(c.k);
        const shape = stampShapes[i % stampShapes.length];
        return `<span class="cstamp ${shape}" style="--i:${i}">${esc(iata)}<br>${esc(n0(c.n))}</span>`;
      }).join("");

  const topDestRaw = s.dests?.[0];
  const mrzTopPart = hidePlaces || !topDestRaw
    ? "TOP PRIVATE"
    : `TOP ${redactor ? redactor.place(topDestRaw.k, topDestRaw.safe) : (topDestRaw.safe || topDestRaw.k)}`;
  const mrzLine1 = makeMrz(["R", "REARVIEW", y, `${s.rides}RIDES`, `${Math.round(dispDist)}${distUnitShort.toUpperCase()}`]);
  const mrzLine2 = makeMrz([mrzTopPart, plateCode, `ISSUED ${y}`]);

  const card13 = makeCard(
    12,
    "k-pass",
    `<div class="map">${renderRouteMapSvg(s, redactor)}${stampsHtml ? `<div class="stamps">${stampsHtml}</div>` : ""}</div>`
      + `<div class="info">`
      + `<div class="ttl">${esc(y)} Ride Passport</div>`
      + `<div class="sub">PASSPORT · PASS · PASSEPORT</div>`
      + `<div class="stats">`
      + `<div><b>Rides</b><span>${esc(n0(s.rides))}</span></div>`
      + `<div><b>${esc(unit === "km" ? "Km" : "Miles")}</b><span>${esc(n0(dispDist))}</span></div>`
      + `<div><b>Hours</b><span>${esc(n0(hrs))}</span></div>`
      + `<div><b>Places</b><span>${esc(n0(s.places))}</span></div>`
      + `<div><b>Cities</b><span>${esc(n0(cities.length))}</span></div>`
      + `<div><b>Type</b><span class="type-val">${esc(plateCode)}</span></div>`
      + `</div>`
      + `<div class="mrz" aria-hidden="true">${esc(mrzLine1)}<br>${esc(mrzLine2)}</div>`
      + `<div class="mark pass-mark"><span>rearview.najeeb.net</span><span>${esc(y)}</span></div>`
      + `</div>`,
    `Card 13, the passport: ${y} summary with ${n0(s.rides)} rides, ${n0(dispDist)} ${distUnitWord}, ${n0(cities.length)} cities, rider type ${pn}.`
  );

  if (isLightYear) {
    return [card1, card2, card3, card11, card13];
  }

  // ---------------- Card 4: Split-Flap Board ----------------
  const hStr = String(Math.round(hrs));
  const flipChars = [...hStr.split(""), "H", "R", "S"];
  const avgMin = s.minsRides > 0 ? Math.round(s.mins / s.minsRides) : 0;
  const thirdRow = s.waitN > 0
    ? `<div class="row"><span>Waiting for pickups</span><b>${esc(dur(Math.round(s.waitSecs / 60)))}</b></div>`
    : s.busyDay
      ? `<div class="row"><span>Busiest day</span><b>${esc(`${n0(s.busyDay.n)} rides, ${fmtDate(s.busyDay.date)}`)}</b></div>`
      : `<div class="row"><span>Rides recorded</span><b>${esc(n0(s.rides))}</b></div>`;

  const card4 = makeCard(
    3,
    "k-flip",
    `<div class="t">Time in the back seat</div><div class="grow"></div>`
      + `<div class="tiles${hStr.length >= 3 ? " is-wide" : ""}" aria-label="${esc(`${hStr} hours`)}">`
      + flipChars.map((c, i) => `<span${i >= hStr.length ? ' class="dim"' : ""} style="--i:${i}">${esc(c)}</span>`).join("")
      + `</div>`
      + `<p class="say">That's ${esc(n0(hrs / 2))} movies, or ${esc(n1(hrs / 24))} full days.</p>`
      + `<div class="row"><span>Average ride</span><b>${avgMin > 0 ? esc(`${avgMin} min`) : "Not recorded"}</b></div>`
      + `<div class="row"><span>Longest ride</span><b>${s.longMin ? esc(dur(s.longMin.mins)) : "Not recorded"}</b></div>`
      + thirdRow
      + `<div class="row"><span>Days with a ride</span><b>${esc(n0(s.activeDays))}</b></div>`
      + `<div class="grow"></div>`
      + mark,
    `Card 4, the flip board: ${hStr} hours in the back seat across ${n0(s.activeDays)} days.`
  );

  // ---------------- Card 5: Highway Exit Signs (Gantry posts + clean dark ground, NO road stripes!) ----------------
  const destList = Array.isArray(s.dests) ? s.dests : [];
  const topExits = destList.slice(0, 3);
  const moreExits = destList.slice(3, 6);
  const arrows = ["↗", "↑", "↖"];

  const signsHtml = topExits.length
    ? `<div class="gantry-wrap">`
      + `<span class="gantry-post gantry-l" aria-hidden="true"></span>`
      + `<span class="gantry-post gantry-r" aria-hidden="true"></span>`
      + `<div class="signs">`
      + topExits.map((d, i) => `<div class="sign" style="--i:${i}">`
        + `<span class="tab">EXIT ${i + 1}</span>`
        + `<span class="p">${placeHtml(d.k, d.safe)}</span>`
        + `<span class="n">${esc(n0(d.n))} ${plural(d.n, "ride", "rides")}</span>`
        + `<span class="ar" aria-hidden="true">${arrows[i]}</span>`
        + `</div>`).join("")
      + `</div>`
      + `</div>`
    : `<p class="say">No destination names were included in this file.</p>`;

  const moreExitsHtml = moreExits.length
    ? `<div class="more">${moreExits.map((d, i) => `<div><span class="more-name">${i + 4}. ${placeHtml(d.k, d.safe)}</span><span class="more-n">${esc(n0(d.n))}</span></div>`).join("")}</div>`
    : "";

  const card5 = makeCard(
    4,
    "k-exit",
    `<div class="t">Where you went</div>`
      + signsHtml
      + `<div class="grow exit-ground"></div>`
      + moreExitsHtml
      + mark,
    `Card 5, the exit signs: top destinations for ${y}.`
  );

  // ---------------- Card 6: Departure Board ----------------
  const hrsArr = Array.isArray(s.hours) && s.hours.length === 24 ? s.hours : Array(24).fill(0);
  const maxHrVal = Math.max(...hrsArr, 0);
  const peakHr = hrsArr.indexOf(maxHrVal);
  const earliestRow = s.earliest
    ? `<div class="dot-row">`
      + `<div class="lbl"><span>EARLIEST</span><span>${esc(fmtDate(s.earliest.start).toUpperCase())}</span></div>`
      + `<div class="dot"><span class="tm">${esc(fmtHHMM(s.earliest.start))}</span><span class="w">${placeHtml(s.earliest.to, s.earliest.toSafe)}</span></div>`
      + `</div>`
    : "";
  const latestRow = s.latest
    ? `<div class="dot-row">`
      + `<div class="lbl"><span>LATEST</span><span>${esc(fmtDate(s.latest.start).toUpperCase())}</span></div>`
      + `<div class="dot"><span class="tm">${esc(fmtHHMM(s.latest.start))}</span><span class="w">${placeHtml(s.latest.to, s.latest.toSafe)}</span></div>`
      + `</div>`
    : "";

  const card6 = makeCard(
    5,
    "k-board",
    `<div class="t">First and last pickups</div><div class="grow"></div>`
      + `<div class="panel">${earliestRow}${latestRow}</div>`
      + `<div class="panel">`
      + `<div class="lbl"><span>RIDES BY HOUR</span><span>BUSIEST ${esc(String(peakHr).padStart(2, "0"))}:00</span></div>`
      + renderLedMatrixSvg(hrsArr)
      + `<div class="hrs" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>`
      + `</div>`
      + `<p class="fine">A day starts at 4 AM here, so a 2 AM ride home counts as late, not early.</p>`
      + `<div class="grow"></div>`
      + mark,
    `Card 6, the departure board: earliest pickup ${s.earliest ? fmtHHMM(s.earliest.start) : "unknown"}, latest pickup ${s.latest ? fmtHHMM(s.latest.start) : "unknown"}.`
  );

  // ---------------- Card 7: Tape Measure (Clean light aesthetic, NO cutting mat, NO steel hook!) ----------------
  let distTapeBlock = `<span class="cap">DISTANCE, ${esc(distUnitCap)}</span><p class="say">Distance was not recorded in this file.</p>`;
  if (s.shortMi && s.longMi) {
    const shortD = distVal(s.shortMi.miles, unit);
    const longD = distVal(s.longMi.miles, unit);
    const scaleMax = unit === "km" ? 160 : 100;
    const pShort = logPct(shortD, 0.1, scaleMax);
    const pLong = logPct(longD, 0.1, scaleMax);
    const walkNote = s.shortMi.miles < 1.2 ? " You could have walked." : "";
    distTapeBlock = `<span class="cap">DISTANCE, ${esc(distUnitCap)}</span>`
      + `<div class="tape" role="img" aria-label="${esc(`Distance scale from ${n1(shortD)} to ${n1(longD)} ${distUnitWord}`)}">`
      + `<span class="lab" style="left:6%">0.1</span>`
      + `<span class="lab" style="left:34%">1</span>`
      + `<span class="lab" style="left:66%">10</span>`
      + `<span class="lab" style="left:92%">${unit === "km" ? "160" : "100"}</span>`
      + `<span class="tick-stem top" style="left:${pShort.toFixed(1)}%" aria-hidden="true"></span>`
      + `<span class="pin pill-pin" style="left:${clampPinLabel(pShort).toFixed(1)}%">${esc(n1(shortD))}</span>`
      + `<span class="tick-stem low" style="left:${pLong.toFixed(1)}%" aria-hidden="true"></span>`
      + `<span class="pin pill-pin low" style="left:${clampPinLabel(pLong).toFixed(1)}%">${esc(n1(longD))}</span>`
      + `</div>`
      + `<p class="say"><b>${esc(n1(shortD))} ${esc(distUnitShort)}</b> to ${placeHtml(s.shortMi.to, s.shortMi.toSafe)}.${esc(walkNote)} <b>${esc(n1(longD))} ${esc(distUnitShort)}</b> from ${placeHtml(s.longMi.from, s.longMi.fromSafe)} to ${placeHtml(s.longMi.to, s.longMi.toSafe)}.</p>`;
  }

  let timeTapeBlock = `<span class="cap">TIME, MINUTES</span><p class="say">Trip durations were not recorded in this file.</p>`;
  if (s.shortMin && s.longMin) {
    const pMinS = logPct(s.shortMin.mins, 1, 130);
    const pMinL = logPct(s.longMin.mins, 1, 130);
    timeTapeBlock = `<span class="cap">TIME, MINUTES</span>`
      + `<div class="tape" role="img" aria-label="${esc(`Duration scale from ${s.shortMin.mins} minutes to ${s.longMin.mins} minutes`)}">`
      + `<span class="lab" style="left:6%">1</span>`
      + `<span class="lab" style="left:47%">10</span>`
      + `<span class="lab" style="left:90%">100</span>`
      + `<span class="tick-stem top" style="left:${pMinS.toFixed(1)}%" aria-hidden="true"></span>`
      + `<span class="pin pill-pin" style="left:${clampPinLabel(pMinS).toFixed(1)}%">${esc(n0(s.shortMin.mins))}</span>`
      + `<span class="tick-stem low" style="left:${pMinL.toFixed(1)}%" aria-hidden="true"></span>`
      + `<span class="pin pill-pin low" style="left:${clampPinLabel(pMinL).toFixed(1)}%">${esc(n0(s.longMin.mins))}</span>`
      + `</div>`
      + `<p class="say">Quickest: <b>${esc(n0(s.shortMin.mins))} min</b> on ${esc(fmtDate(s.shortMin.start))}. Slowest: <b>${esc(n0(s.longMin.mins))} min</b> on ${esc(fmtDate(s.longMin.start))}.</p>`;
  }

  const card7 = makeCard(
    6,
    "k-tape",
    `<div class="t">Shortest and longest</div><div class="grow"></div>`
      + distTapeBlock
      + timeTapeBlock
      + `<div class="grow"></div>`
      + mark,
    `Card 7, the tape measure: shortest and longest rides in ${y}.`
  );

  // ---------------- Card 8: Thermal Receipt ----------------
  const hasMoneyData = Boolean(s.currency && (s.paidRides > 0 || s.spend > 0));
  const dateSpan = s.first && s.last
    ? `${fmtDate(s.first.start).toUpperCase()} TO ${fmtDateY(s.last.start).toUpperCase()}`
    : `JAN 1 TO DEC 31, ${y}`;
  const bigMonthIdx = Array.isArray(s.months) ? s.months.indexOf(Math.max(...s.months)) : 0;
  const weeks = Math.max(1, Number.isFinite(s.elapsedWeeks) ? s.elapsedWeeks : 52);
  const barcodeSeed = redactor ? redactor.barCodeSeed(y, s.rides, s.spend) : `${y}-${s.rides}`;

  const priciestLine = hasMoneyData && s.priciest
    ? `<div class="l"><span>${hideMoney ? "Priciest ride" : `Priciest, ${esc(fmtDate(s.priciest.start))}`}</span><span>${moneyHtml(s.priciest.fare, cur, true)}</span></div>`
    : "";
  const cheapestLine = hasMoneyData && s.cheapest
    ? `<div class="l"><span>${hideMoney ? "Cheapest ride" : `Cheapest, ${esc(fmtDate(s.cheapest.start))}`}</span><span>${moneyHtml(s.cheapest.fare, cur, true)}</span></div>`
    : "";
  const peakMonthLine = hasMoneyData
    ? `<div class="l"><span>${hideMoney ? "Biggest month" : `Biggest month, ${esc(MON[bigMonthIdx])}`}</span><span>${moneyHtml(s.months?.[bigMonthIdx] || 0, cur, true)}</span></div>`
    : "";

  const multiCurCount = Array.isArray(s.currencies) ? Math.max(0, s.currencies.length - 1) : 0;
  const multiCurNote = hasMoneyData && s.isMultiCurrency && !hideMoney && multiCurCount > 0
    ? `<div class="ctr receipt-sub">Primary: ${esc(cur)} (+${multiCurCount} other ${plural(multiCurCount, "currency", "currencies")})</div>`
    : "";

  const weeklyLine = hideMoney
    ? `Total spend hidden for sharing.`
    : hasMoneyData
      ? `That's ${moneyPlain(s.spend / weeks, cur, false)} a week across ${Math.round(weeks)} ${plural(Math.round(weeks), "week", "weeks")}.`
      : `Uber's archive did not include fares for ${y}.`;

  const card8 = makeCard(
    7,
    "k-receipt",
    `<div class="receipt-shadow"><div class="paper">`
      + `<div class="ctr"><b>REARVIEW RIDE CO.</b><br>${esc(dateSpan)}</div><hr>`
      + `<div class="l"><span>Rides</span><span>${esc(n0(s.rides))}</span></div>`
      + `<div class="l"><span>${esc(unit === "km" ? "Kilometers" : "Miles")}</span><span>${esc(n1(dispDist))}</span></div>`
      + `<div class="l"><span>Time</span><span>${esc(dur(Math.round(s.mins || 0)))}</span></div>`
      + `<div class="l"><span>Average ride</span><span>${hasMoneyData || hideMoney ? moneyHtml(s.avgFare, cur, true) : "Not in file"}</span></div>`
      + priciestLine
      + cheapestLine
      + peakMonthLine
      + `<hr>`
      + `<div class="l tot"><span>TOTAL</span><span>${hasMoneyData || hideMoney ? moneyHtml(s.spend, cur, true) : "NOT IN FILE"}</span></div>`
      + (s.canceled ? `<div class="l"><span>Canceled rides</span><span>${esc(n0(s.canceled))}</span></div>` : "")
      + multiCurNote
      + `<hr>`
      + `<div class="ctr">THANKS FOR RIDING</div>`
      + `<div class="code" aria-hidden="true">${renderBarcode(barcodeSeed)}</div>`
      + `</div></div>`
      + `<div class="grow"></div>`
      + `<p class="say receipt-foot">${esc(weeklyLine)}</p>`
      + `<div class="mark receipt-mark"><span>rearview</span><span>${esc(y)}</span></div>`,
    `Card 8, the receipt: ${n0(s.rides)} rides in ${y}, total ${hasMoneyData ? moneyPlain(s.spend, cur, true) : "not recorded"}.`
  );

  // ---------------- Card 9: Blueprint Garage ----------------
  const validProducts = (Array.isArray(s.products) ? s.products : []).filter(p => p && p.k && p.k !== "Unknown");
  const topProd = validProducts[0] || null;

  const garageInner = topProd
    ? `<div class="t">The garage</div>`
      + renderCarSvg(carFor(topProd.k), true)
      + `<div class="dim" aria-hidden="true"><span class="dim-end">|&larr;</span><span class="dim-lbl">${esc(topProd.k.toUpperCase())} · ${esc(pct(topProd.n / s.rides))}</span><span class="dim-end">&rarr;|</span></div>`
      + `<div class="big">${esc(n0(topProd.n))} ${plural(topProd.n, "ride", "rides")}</div>`
      + `<p class="say">${esc(pct(topProd.n / s.rides))} of your rides were ${bdi(topProd.k)}.</p>`
      + `<div class="list">${validProducts.slice(1, 5).map(p => `<div>${renderCarSvg(carFor(p.k))}<span>${bdi(p.k)}</span><b>${esc(n0(p.n))}</b></div>`).join("")}</div>`
      + `<p class="fine">Uber's file names the ride type, not the car's make or model.</p>`
      + `<div class="dwg-block"><span>DWG 09/13</span><span>${esc(y)}</span></div>`
      + mark
    : `<div class="t">The garage</div><div class="grow"></div><p class="say">Ride types were not included in this file.</p><div class="grow"></div><div class="dwg-block"><span>DWG 09/13</span><span>${esc(y)}</span></div>${mark}`;

  const card9 = makeCard(
    8,
    "k-garage",
    garageInner,
    topProd
      ? `Card 9, the garage: top ride type ${topProd.k} with ${n0(topProd.n)} rides (${pct(topProd.n / s.rides)}).`
      : `Card 9, the garage: ride types not recorded in ${y}.`
  );

  // ---------------- Card 10: Notes Card ----------------
  let rawFacts = buildFacts(s, life, { hideMoney, hidePlaces, unit }, redactor);
  if (hideMoney) {
    rawFacts = rawFacts.filter(f => !/cost extra|surge|mile cost|per mile|price/i.test(f));
  }
  const topFacts = rawFacts.slice(0, 3);
  const notesList = topFacts.length
    ? `<ol class="notes-list">${topFacts.map((f, i) => `<li style="--i:${i}"><span class="gutter-num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><span class="note-copy">${highlightFact(f)}</span></li>`).join("")}</ol>`
    : `<p class="say">Quiet year, nothing out of the ordinary.</p>`;

  const card10 = makeCard(
    9,
    "k-notes",
    `<div class="hand">Things we noticed</div>${notesList}<div class="grow"></div>${mark}`,
    `Card 10, the notes: ${topFacts.join(" ")}`
  );

  // ---------------- Card 12: Service Logbook (Lifetime) ----------------
  const lifeObj = life || s;
  const lifeCur = lifeObj.currency || cur;
  const ly = Object.keys(lifeObj.years || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const firstYr = lifeObj.first ? lifeObj.first.start.getUTCFullYear() : (ly[0] || y);

  let logRowsHtml = "";
  const fmtLogSpend = val => (hideMoney ? `<span class="redacted-bar sm" aria-label="Hidden"></span>` : esc(n0(val)));

  if (ly.length > 8) {
    const earlierYears = ly.slice(0, ly.length - 7);
    const recentYears = ly.slice(ly.length - 7);
    const rollup = earlierYears.reduce((acc, yr) => {
      const o = lifeObj.years[yr];
      acc.rides += o?.rides || 0;
      acc.miles += o?.miles || 0;
      acc.spend += o?.spend || 0;
      return acc;
    }, { rides: 0, miles: 0, spend: 0 });
    const earlierLabel = `${earlierYears[0]}-${String(earlierYears[earlierYears.length - 1]).slice(-2)}`;
    logRowsHtml += `<tr class="rollup"><td>${esc(earlierLabel)}</td><td class="r">${esc(n0(rollup.rides))}</td><td class="r">${esc(n0(distVal(rollup.miles, unit)))}</td><td class="r">${fmtLogSpend(rollup.spend)}</td></tr>`;
    for (const yr of recentYears) {
      const o = lifeObj.years[yr];
      logRowsHtml += `<tr${yr === y ? ' class="cur-yr"' : ""}><td>${esc(yr)}</td><td class="r">${esc(n0(o.rides))}</td><td class="r">${esc(n0(distVal(o.miles, unit)))}</td><td class="r">${fmtLogSpend(o.spend)}</td></tr>`;
    }
  } else {
    for (const yr of ly) {
      const o = lifeObj.years[yr];
      logRowsHtml += `<tr${yr === y ? ' class="cur-yr"' : ""}><td>${esc(yr)}</td><td class="r">${esc(n0(o.rides))}</td><td class="r">${esc(n0(distVal(o.miles, unit)))}</td><td class="r">${fmtLogSpend(o.spend)}</td></tr>`;
    }
  }

  const firstRideCopy = lifeObj.first
    ? `First ride: ${esc(fmtDateY(lifeObj.first.start))}, to ${placeHtml(lifeObj.first.to, lifeObj.first.toSafe)}.`
    : `Lifetime total across ${esc(n0(ly.length))} ${plural(ly.length, "year", "years")}.`;

  const spendColHdr = hideMoney ? "Spent" : `Spent (${esc(lifeCur)})`;
  const distColHdr = unit === "km" ? "Km" : "Miles";

  const card12 = makeCard(
    11,
    "k-log",
    `<div class="t log-title">Lifetime</div><div class="grow"></div>`
      + `<div class="page">`
      + `<div class="log-head"><span class="log-sub">SERVICE LOGBOOK</span><span class="stamp-inline">RIDER SINCE ${esc(firstYr)}</span></div>`
      + `<table><thead><tr><th>Year</th><th class="r">Rides</th><th class="r">${esc(distColHdr)}</th><th class="r">${spendColHdr}</th></tr></thead>`
      + `<tbody>${logRowsHtml}`
      + `<tr class="sum"><td>All</td><td class="r">${esc(n0(lifeObj.rides))}</td><td class="r">${esc(n0(distVal(lifeObj.miles, unit)))}</td><td class="r">${fmtLogSpend(lifeObj.spend)}</td></tr>`
      + `</tbody></table>`
      + `</div>`
      + `<p class="say log-foot">${firstRideCopy}</p>`
      + `<div class="grow"></div>`
      + `<div class="mark log-mark"><span>rearview</span><span>${esc(y)}</span></div>`,
    `Card 12, the logbook: rider since ${firstYr}, ${n0(lifeObj.rides)} lifetime rides.`
  );

  return [
    card1,
    card2,
    card3,
    card4,
    card5,
    card6,
    card7,
    card8,
    card9,
    card10,
    card11,
    card12,
    card13
  ];
}

/**
 * Renders a single Card data object into an <article class="card ..."> string.
 * @param {object} card
 * @returns {string}
 */
export function renderCardHtml(card) {
  if (!card) return "";
  return `<article class="card ${esc(card.id)}${card.paper ? " paper" : ""}" data-card-id="${esc(card.id)}" data-card-slot="${card.slot}" aria-label="${esc(card.ariaLabel || card.name)}">`
    + `<div class="in">${card.innerHtml}</div>`
    + `<div class="safe" aria-hidden="true"></div>`
    + `</article>`;
}

/**
 * Renders the spread-out print pile grid and updates the active highlight & mobile carousel counter.
 * @param {HTMLElement} pileEl
 * @param {Array<object>} cards
 * @param {number} activeIdx
 */
export function renderPile(pileEl, cards, activeIdx = 0) {
  if (!pileEl) return;
  if (!Array.isArray(cards) || !cards.length) {
    pileEl.classList.remove("is-light");
    pileEl.innerHTML = `<p class="lede">No completed rides in this year.</p>`;
    const meta = document.getElementById("pileCarouselMeta");
    if (meta) meta.textContent = "";
    return;
  }

  const tilts = [-4, 3, -2, 5, -3, 2, -5, 4, -1, 3, -4, 2, -2];
  const drops = [0, 12, -6, 16, 4, -8, 12, 0, 10, -4, 12, 2, -6];

  pileEl.classList.toggle("is-light", cards.length < 13);
  pileEl.innerHTML = cards.map((card, i) => {
    const isNow = i === activeIdx;
    const isTape = i % 4 === 1;
    const r = tilts[i % tilts.length];
    const y = drops[i % drops.length];
    return `<div class="snap${isTape ? " tape" : ""}${isNow ? " now" : ""}" role="button" tabindex="0" data-i="${i}" style="--r:${r}deg;--y:${y}px" aria-label="${esc(`Play card ${i + 1} of ${cards.length}, ${card.name}`)}" aria-pressed="${isNow ? "true" : "false"}">${renderCardHtml(card)}</div>`;
  }).join("");

  const meta = document.getElementById("pileCarouselMeta");
  if (meta) {
    const safeIdx = Math.max(0, Math.min(cards.length - 1, activeIdx));
    meta.textContent = `${safeIdx + 1} of ${cards.length}: ${cards[safeIdx].name}`;
  }
}
