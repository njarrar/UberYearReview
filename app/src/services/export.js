/* Rearview: 1080x1920 Canvas 2D Story Card PNG renderer & export service.
 *
 * - Single reused 1080x1920 canvas serialized through a render queue; GPU backing
 *   is zeroed (width = height = 0) whenever idle.
 * - Enforces Instagram Stories safe zones: 13.8% top (265px), 7.4% sides (80px),
 *   18.8% bottom (360px), with full-bleed backgrounds and safe-zone watermark.
 * - Card 5 (Exit Signs): brushed-steel gantry posts + unified inset reflective
 *   borders on EXIT 1/2/3 tabs + clean dark ground below (NO street stripes).
 * - Card 7 (Tape Measure): clean light neutral gray background (#E4E6EB) + bright
 *   yellow tape + top-edge scale numerals + clamped non-overlapping pill pins
 *   (NO green cutting mat, NO steel hook tip).
 * - Respects hidePlaces, hideMoney, unit ("mi" | "km"), and custom nicknames.
 */

import {
  fmtMoney,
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
import { createPrivacyRedactor } from "../domain/places.js";
import { buildFacts, mileRef, safeDelta } from "../domain/stats.js";
import { buildStoreZip } from "./zip.js";

const W = 1080;
const H = 1920;
const SAFE_TOP = 265; // 13.8% of 1920
const SAFE_X = 80; // 7.4% of 1080
const SAFE_BOTTOM = 360; // 18.8% of 1920
const CW = W - SAFE_X * 2; // 920
const SAFE_Y_MAX = H - SAFE_BOTTOM; // 1560
const MARK_Y = SAFE_Y_MAX - 16; // 1544
const KM_PER_MI = 1.609344;

const FONT_BODY =
  '"Overpass", "IBM Plex Sans Arabic", "Noto Sans Arabic", system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_MONO =
  '"Overpass Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_COND =
  '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const FONT_HAND =
  '"Caveat", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';

const COLORS = {
  chalk: "#F0EEE9",
  ink: "#111318",
  paper: "#FAF8F2",
  manila: "#E3CAA2",
  ledger: "#F3EDE0",
  mintSec: "#E3EFEA",
  tapeBg: "#E4E6EB",
  taxi: "#F5C83B",
  taxiShadow: "#C49C22",
  sign: "#0E6B46",
  blueprint: "#1D4B8F",
  stampRed: "#B0221C",
  passSub: "#525866",
  passRoute: "#B84312",
  punchEmpty: "#746755",
  mirrorEtch: "#A6B0C2",
  flipDim: "#9DA5B4",
  plateBlue: "#223B73",
  amber: "#F0B429",
  amberOff: "#2D261B",
  needle: "#F26B27"
};

const CARD_SLUGS = [
  "01-mirror",
  "02-punch-card",
  "03-odometer",
  "04-flip-board",
  "05-exit-signs",
  "06-departure-board",
  "07-tape-measure",
  "08-receipt",
  "09-garage",
  "10-notes",
  "11-plate",
  "12-logbook",
  "13-passport"
];

let sharedCanvas = null;
let renderQueue = Promise.resolve();
let batchDepth = 0;
let fontsAwaited = false;

function acquireCanvas() {
  if (!sharedCanvas) {
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      sharedCanvas = document.createElement("canvas");
    } else if (typeof OffscreenCanvas === "function") {
      sharedCanvas = new OffscreenCanvas(W, H);
    } else {
      throw new Error("Canvas 2D is not available in this environment.");
    }
  }
  if (sharedCanvas.width !== W || sharedCanvas.height !== H) {
    sharedCanvas.width = W;
    sharedCanvas.height = H;
  }
  return sharedCanvas;
}

function releaseCanvasIfIdle() {
  if (batchDepth > 0 || !sharedCanvas) return;
  sharedCanvas.width = 0;
  sharedCanvas.height = 0;
}

async function ensureFontsReady() {
  if (fontsAwaited) return;
  fontsAwaited = true;
  if (typeof document === "undefined" || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 350))
  ]);
}

function canvasToPngBlob(canvas) {
  if (typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob({ type: "image/png" });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode card PNG."));
    }, "image/png");
  });
}

function triggerDownload(blob, filename) {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* ---------- geometry & typography helpers ---------- */

function roundedRectPath(g, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rad, y);
  g.lineTo(x + w - rad, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rad);
  g.lineTo(x + w, y + h - rad);
  g.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  g.lineTo(x + rad, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - rad);
  g.lineTo(x, y + rad);
  g.quadraticCurveTo(x, y, x + rad, y);
  g.closePath();
}

function fillRoundedRect(g, x, y, w, h, r) {
  roundedRectPath(g, x, y, w, h, r);
  g.fill();
}

function strokeRoundedRect(g, x, y, w, h, r) {
  roundedRectPath(g, x, y, w, h, r);
  g.stroke();
}

function ellipsisText(g, text, maxWidth) {
  const str = String(text ?? "");
  if (g.measureText(str).width <= maxWidth) return str;
  const ell = "...";
  const ellW = g.measureText(ell).width;
  if (ellW >= maxWidth) return ell;
  let lo = 0;
  let hi = str.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.measureText(str.slice(0, mid)).width + ellW <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return str.slice(0, lo).trimEnd() + ell;
}

function wrapLines(g, text, maxWidth, maxLines = 4) {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = cur ? `${cur} ${w}` : w;
    if (g.measureText(next).width <= maxWidth) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = g.measureText(w).width > maxWidth ? ellipsisText(g, w, maxWidth) : w;
      if (lines.length === maxLines - 1) {
        const rest = [cur, ...words.slice(i + 1)].join(" ");
        lines.push(ellipsisText(g, rest, maxWidth));
        return lines;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

function drawWrappedText(g, text, x, y, maxWidth, lineHeight, maxLines = 4) {
  const lines = wrapLines(g, text, maxWidth, maxLines);
  for (let i = 0; i < lines.length; i++) {
    g.fillText(lines[i], x, y + i * lineHeight);
  }
  return lines.length;
}

function drawPaperGrain(g, alpha = 0.035) {
  g.save();
  let seed = 20261202;
  const step = 18;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const v = seed >>> 24;
      if (v < 70) {
        g.fillStyle = v < 35 ? `rgba(17,19,24,${alpha})` : `rgba(255,255,255,${alpha})`;
        const px = x + ((seed >>> 16) % step);
        const py = y + ((seed >>> 8) % step);
        g.fillRect(px, py, 2, 2);
      }
    }
  }
  g.restore();
}

function drawWatermark(g, year, color = "rgba(240,238,233,0.72)") {
  g.save();
  g.fillStyle = color;
  g.textBaseline = "alphabetic";
  g.font = `800 28px ${FONT_BODY}`;
  g.textAlign = "left";
  g.fillText("rearview", SAFE_X, MARK_Y);
  g.font = `600 28px ${FONT_MONO}`;
  g.textAlign = "right";
  g.fillText(String(year), W - SAFE_X, MARK_Y);
  g.restore();
}

function drawRedactionBar(g, x, y, w, h, color = COLORS.ink) {
  g.save();
  g.fillStyle = color;
  fillRoundedRect(g, x, y, w, h, 4);
  g.restore();
}

function drawSafeZoneOverlay(g) {
  g.save();
  g.fillStyle = "rgba(210, 48, 40, 0.22)";
  g.fillRect(0, 0, W, SAFE_TOP);
  g.fillRect(0, SAFE_Y_MAX, W, SAFE_BOTTOM);
  g.fillRect(0, SAFE_TOP, SAFE_X, SAFE_Y_MAX - SAFE_TOP);
  g.fillRect(W - SAFE_X, SAFE_TOP, SAFE_X, SAFE_Y_MAX - SAFE_TOP);
  g.strokeStyle = "rgba(210, 48, 40, 0.75)";
  g.lineWidth = 3;
  g.setLineDash([12, 8]);
  g.strokeRect(SAFE_X, SAFE_TOP, CW, SAFE_Y_MAX - SAFE_TOP);
  g.restore();
}

/* ---------- shared domain helpers ---------- */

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

function logPct(v, minV, maxV) {
  const safeV = Math.max(minV, Math.min(maxV, Number.isFinite(v) && v > 0 ? v : minV));
  return Math.max(
    4,
    Math.min(96, ((Math.log10(safeV) - Math.log10(minV)) / (Math.log10(maxV) - Math.log10(minV))) * 100)
  );
}

function clampPinPct(p) {
  return Math.max(10, Math.min(90, p));
}

function makeMrz(parts, len = 40) {
  const s = parts
    .map((p) => String(p || "").toUpperCase().replace(/[^A-Z0-9]+/g, "<"))
    .join("<<");
  return (s + "<".repeat(len)).slice(0, len);
}

function normalizeContext(ctx) {
  const stats = ctx?.stats || null;
  const life = ctx?.life || stats;
  const prev = ctx?.prev || null;
  const opts = {
    hidePlaces: Boolean(ctx?.opts?.hidePlaces ?? ctx?.hidePlaces ?? ctx?.redactor?.isPlacesHidden),
    hideMoney: Boolean(ctx?.opts?.hideMoney ?? ctx?.hideMoney ?? ctx?.redactor?.isMoneyHidden),
    unit: (ctx?.opts?.unit ?? ctx?.unit) === "km" ? "km" : "mi",
    nicknames: ctx?.opts?.nicknames ?? ctx?.nicknames ?? {},
    showSafeZone: Boolean(ctx?.opts?.showSafeZone ?? ctx?.showSafeZone)
  };
  const redactor = ctx?.redactor || createPrivacyRedactor(life || stats, opts);
  const year = Number.isFinite(ctx?.year)
    ? ctx.year
    : Number.isFinite(ctx?.storyYear)
      ? ctx.storyYear
      : Number.isFinite(stats?.scope)
        ? stats.scope
        : stats?.last?.start
          ? stats.last.start.getUTCFullYear()
          : new Date().getUTCFullYear();
  return { stats, life, prev, opts, redactor, year };
}

function placeText(redactor, raw, safe) {
  if (redactor && typeof redactor.place === "function") {
    return redactor.place(raw, safe);
  }
  return safe || raw || "Unknown";
}

function moneyText(redactor, v, cur, exact = false) {
  if (redactor && typeof redactor.money === "function") {
    return redactor.money(v, cur, exact);
  }
  return fmtMoney(v, cur, exact);
}

/* ---------- Card 0: Rearview Mirror ---------- */

function drawCard0Mirror(g, c) {
  const { stats: s, opts, year } = c;
  const hrs = (s.mins || 0) / 60;
  const dVal = distVal(s.miles || 0, opts.unit);
  const dWord = opts.unit === "km" ? "kilometers" : "miles";

  // Full-bleed twilight cabin gradient
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#242B3A");
  bg.addColorStop(0.55, "#191E2A");
  bg.addColorStop(1, "#11141B");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle windshield radial highlight
  const glow = g.createRadialGradient(W * 0.5, 430, 40, W * 0.5, 430, 620);
  glow.addColorStop(0, "rgba(130, 165, 220, 0.14)");
  glow.addColorStop(1, "rgba(17, 20, 27, 0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  // Mirror mounting stem (inside safe zone top)
  g.fillStyle = "#0F1218";
  fillRoundedRect(g, W / 2 - 34, SAFE_TOP + 6, 68, 62, 10);

  // Mirror housing + bezel
  const mx = SAFE_X + 26;
  const my = SAFE_TOP + 46;
  const mw = CW - 52;
  const mh = 278;
  g.save();
  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = 32;
  g.shadowOffsetY = 14;
  g.fillStyle = "#101218";
  fillRoundedRect(g, mx, my, mw, mh, 96);
  g.restore();

  // Inner glass surface
  const gx = mx + 18;
  const gy = my + 18;
  const gw = mw - 36;
  const gh = mh - 36;
  g.save();
  roundedRectPath(g, gx, gy, gw, gh, 80);
  g.clip();

  const glassGrad = g.createLinearGradient(gx, gy, gx + gw * 0.75, gy + gh);
  glassGrad.addColorStop(0, "#475570");
  glassGrad.addColorStop(0.45, "#252C3C");
  glassGrad.addColorStop(1, "#161A24");
  g.fillStyle = glassGrad;
  g.fillRect(gx, gy, gw, gh);

  // Diagonal reflection glint
  const glint = g.createLinearGradient(gx + 120, gy, gx + 430, gy + gh);
  glint.addColorStop(0, "rgba(255,255,255,0)");
  glint.addColorStop(0.45, "rgba(255,255,255,0.14)");
  glint.addColorStop(0.58, "rgba(255,255,255,0)");
  g.fillStyle = glint;
  g.fillRect(gx, gy, gw, gh);
  g.restore();

  // Inner glass rim highlight
  g.strokeStyle = "rgba(255,255,255,0.16)";
  g.lineWidth = 3;
  strokeRoundedRect(g, gx, gy, gw, gh, 80);

  // Year inside mirror
  g.fillStyle = COLORS.chalk;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `700 148px ${FONT_COND}`;
  g.fillText(String(year), W / 2, gy + gh * 0.41);

  // Etched mirror warning
  g.fillStyle = COLORS.mirrorEtch;
  g.font = `600 18px ${FONT_MONO}`;
  g.fillText("RIDES IN MIRROR ARE CLOSER THAN THEY APPEAR", W / 2, gy + gh - 28);

  // Hanging cord
  const cordTop = my + mh;
  const cordBot = cordTop + 126;
  g.strokeStyle = "rgba(225, 224, 218, 0.65)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(W / 2, cordTop);
  g.lineTo(W / 2, cordBot);
  g.stroke();

  // Hanging yellow pine-tree air freshener (tilted -7 deg around top eyelet)
  g.save();
  g.translate(W / 2, cordBot);
  g.rotate((-7 * Math.PI) / 180);
  const scale = 3.1;
  g.translate(-50 * scale, -10 * scale);
  g.scale(scale, scale);

  g.beginPath();
  g.moveTo(50, 4);
  g.lineTo(68, 32);
  g.lineTo(60, 32);
  g.lineTo(80, 62);
  g.lineTo(70, 62);
  g.lineTo(92, 100);
  g.lineTo(58, 100);
  g.lineTo(58, 112);
  g.lineTo(42, 112);
  g.lineTo(42, 100);
  g.lineTo(8, 100);
  g.lineTo(30, 62);
  g.lineTo(20, 62);
  g.lineTo(40, 32);
  g.lineTo(32, 32);
  g.closePath();
  g.fillStyle = COLORS.taxi;
  g.fill();
  g.strokeStyle = COLORS.taxiShadow;
  g.lineWidth = 1.6;
  g.stroke();

  // Eyelet hole
  g.beginPath();
  g.arc(50, 10, 3.2, 0, Math.PI * 2);
  g.fillStyle = "#171B24";
  g.fill();

  // Ride count on pine tree
  g.fillStyle = "#2A2308";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `800 18px ${FONT_BODY}`;
  g.fillText(n0(s.rides), 50, 81);
  g.font = `700 9px ${FONT_BODY}`;
  g.fillText(s.rides === 1 ? "RIDE" : "RIDES", 50, 93);
  g.restore();

  // Trio stat band
  const trioY = 1098;
  g.strokeStyle = "rgba(240, 238, 233, 0.22)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(SAFE_X, trioY);
  g.lineTo(W - SAFE_X, trioY);
  g.stroke();

  const trio = [
    [n0(dVal), dWord.toUpperCase()],
    [n0(hrs), "HOURS"],
    [n0(s.places), "PLACES"]
  ];
  const colW = CW / 3;
  for (let i = 0; i < 3; i++) {
    const cx = SAFE_X + colW * i + colW / 2;
    g.textAlign = "center";
    g.fillStyle = COLORS.chalk;
    g.font = `700 92px ${FONT_COND}`;
    g.fillText(trio[i][0], cx, trioY + 102);
    g.fillStyle = COLORS.mirrorEtch;
    g.font = `600 24px ${FONT_MONO}`;
    g.fillText(trio[i][1], cx, trioY + 140);
  }

  // Headline + subcopy
  g.textAlign = "left";
  g.fillStyle = COLORS.chalk;
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText(`${year}, from the back seat.`, SAFE_X, 1388);
  g.fillStyle = "rgba(240, 238, 233, 0.85)";
  g.font = `400 40px ${FONT_BODY}`;
  const isLight = s.rides >= 1 && s.rides <= 5;
  const sub = isLight
    ? `A quiet year on the road: ${n0(s.rides)} ${plural(s.rides, "ride", "rides")} in ${year}.`
    : "Here's what the mirror saw.";
  drawWrappedText(g, sub, SAFE_X, 1450, CW, 50, 2);

  drawWatermark(g, year, "rgba(240,238,233,0.68)");
}

/* ---------- Card 1: Punch Card ---------- */

function drawCard1Punch(g, c) {
  const { stats: s, prev, year } = c;

  g.fillStyle = COLORS.manila;
  g.fillRect(0, 0, W, H);
  drawPaperGrain(g, 0.045);

  // Subtle top card perforation accents
  g.strokeStyle = "rgba(17, 19, 24, 0.14)";
  g.lineWidth = 2;
  g.setLineDash([10, 10]);
  g.beginPath();
  g.moveTo(0, SAFE_TOP - 28);
  g.lineTo(W, SAFE_TOP - 28);
  g.stroke();
  g.setLineDash([]);

  // Header
  g.fillStyle = COLORS.ink;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 64px ${FONT_BODY}`;
  g.fillText("Ride card", SAFE_X, SAFE_TOP + 54);
  g.textAlign = "right";
  g.font = `700 34px ${FONT_MONO}`;
  g.fillText(`No. ${year}`, W - SAFE_X, SAFE_TOP + 54);

  g.fillStyle = COLORS.ink;
  g.fillRect(SAFE_X, SAFE_TOP + 76, CW, 5);

  // 12x31 punch grid
  const gridX = SAFE_X + 36;
  const gridY = SAFE_TOP + 124;
  const cellX = (CW - 44) / 31;
  const cellY = 42;
  const rEmpty = 8.5;
  const rPunch = 10.5;

  for (let m = 0; m < 12; m++) {
    const cy = gridY + m * cellY;
    g.fillStyle = COLORS.ink;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.font = `700 22px ${FONT_MONO}`;
    g.fillText(MON[m][0], SAFE_X, cy);

    const days = daysInMonthUtc(year, m);
    for (let d = 1; d <= 31; d++) {
      if (d > days) continue;
      const cx = gridX + (d - 1) * cellX + cellX / 2;
      const civil = toCivilDate(year, m, d);
      const hit = civil && s.dayset && s.dayset.has(dayNum(civil));
      if (hit) {
        g.beginPath();
        g.arc(cx, cy, rPunch, 0, Math.PI * 2);
        g.fillStyle = "#29221A";
        g.fill();
        // Inner top shadow for punched-through depth
        g.beginPath();
        g.arc(cx, cy + 1.5, rPunch - 1.5, Math.PI * 1.1, Math.PI * 1.9);
        g.strokeStyle = "rgba(0,0,0,0.45)";
        g.lineWidth = 2;
        g.stroke();
      } else {
        g.beginPath();
        g.arc(cx, cy, rEmpty, 0, Math.PI * 2);
        g.strokeStyle = COLORS.punchEmpty;
        g.lineWidth = 2;
        g.stroke();
      }
    }
  }

  // Perforated stat strip
  const stripY = gridY + 12 * cellY + 22;
  g.strokeStyle = "rgba(17, 19, 24, 0.35)";
  g.lineWidth = 2;
  g.setLineDash([8, 8]);
  g.beginPath();
  g.moveTo(SAFE_X, stripY);
  g.lineTo(W - SAFE_X, stripY);
  g.stroke();
  g.setLineDash([]);

  const yearDays = isLeapYear(year) ? 366 : 365;
  g.fillStyle = "#3E3427";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `700 26px ${FONT_MONO}`;
  g.fillText(`ACTIVE DAYS: ${n0(s.activeDays)} / ${yearDays}`, SAFE_X, stripY + 42);

  // Hero ride count
  g.fillStyle = COLORS.ink;
  g.font = `700 228px ${FONT_COND}`;
  g.fillText(n0(s.rides), SAFE_X, 1272);

  // Copy
  g.font = `600 42px ${FONT_BODY}`;
  drawWrappedText(
    g,
    `${n0(s.rides)} ${plural(s.rides, "ride", "rides")} on ${n0(s.activeDays)} ${plural(s.activeDays, "day", "days")}. Every hole is a day you rode.`,
    SAFE_X,
    1346,
    CW,
    54,
    2
  );

  // YoY comparison
  const yoy = prev ? safeDelta(s.rides, prev.rides) : null;
  if (yoy) {
    const ytdTag = s.isPartialYear ? " (same point in year)" : "";
    const absPct = yoy.pctText.replace(/^[+-]/, "");
    let yoyCopy = `Right on pace with ${year - 1}${ytdTag}.`;
    if (yoy.dir === "down") yoyCopy = `A calmer year. Down ${absPct} from ${year - 1}${ytdTag}.`;
    else if (yoy.dir === "up") yoyCopy = `Up ${absPct} from ${year - 1}${ytdTag}.`;
    g.fillStyle = "rgba(17, 19, 24, 0.78)";
    g.font = `500 32px ${FONT_BODY}`;
    g.fillText(ellipsisText(g, yoyCopy, CW), SAFE_X, 1468);
  }

  drawWatermark(g, year, "rgba(17,19,24,0.68)");
}

/* ---------- Card 2: Odometer & Speedometer ---------- */

function drawCard2Odometer(g, c) {
  const { stats: s, opts, year } = c;
  const hrs = (s.mins || 0) / 60;
  const dVal = distVal(s.miles || 0, opts.unit);
  const mph =
    Number.isFinite(s.avgMph) && s.avgMph > 0
      ? s.avgMph
      : hrs > 0 && s.miles > 0
        ? s.miles / hrs
        : 0;
  const dispSpeed = opts.unit === "km" ? mph * KM_PER_MI : mph;
  const speedUnitStr = opts.unit === "km" ? "km/h" : "mph";
  const unitCap = opts.unit === "km" ? "KILOMETERS" : "MILES";

  // Dark instrument cluster vignette
  const bg = g.createRadialGradient(W * 0.5, 620, 60, W * 0.5, 760, 1280);
  bg.addColorStop(0, "#272C37");
  bg.addColorStop(1, "#111319");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.fillStyle = COLORS.chalk;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("The meter read", SAFE_X, SAFE_TOP + 58);

  // Analog gauge
  const cx = W / 2;
  const cy = 695;
  const r = 276;
  const a0 = Math.PI * 0.85;
  const a1 = Math.PI * 2.15;
  const baseMin = opts.unit === "km" ? 60 : 40;
  const maxVal = Math.max(baseMin, Math.ceil(Math.max(dispSpeed, 1) / 10) * 10);
  const ang = (v) => a0 + ((a1 - a0) * Math.min(Math.max(v, 0), maxVal)) / maxVal;

  // Gauge arc track
  g.strokeStyle = "#484E5C";
  g.lineWidth = 7;
  g.lineCap = "round";
  g.beginPath();
  g.arc(cx, cy, r, a0, a1);
  g.stroke();

  const stepMinor = maxVal > 80 ? 5 : 2;
  const stepMajor = maxVal > 80 ? 20 : 10;

  for (let v = 0; v <= maxVal; v += stepMinor) {
    const a = ang(v);
    const big = v % stepMajor === 0;
    const rIn = r - (big ? 36 : 18);
    g.strokeStyle = big ? COLORS.chalk : "rgba(240, 238, 233, 0.55)";
    g.lineWidth = big ? 6 : 3;
    g.beginPath();
    g.moveTo(cx + rIn * Math.cos(a), cy + rIn * Math.sin(a));
    g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    g.stroke();

    if (big) {
      const rTxt = r - 72;
      g.fillStyle = COLORS.flipDim;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 32px ${FONT_MONO}`;
      g.fillText(String(v), cx + rTxt * Math.cos(a), cy + rTxt * Math.sin(a));
    }
  }

  // Needle
  const targetA = ang(dispSpeed);
  g.strokeStyle = COLORS.needle;
  g.lineWidth = 11;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + (r - 24) * Math.cos(targetA), cy + (r - 24) * Math.sin(targetA));
  g.stroke();

  // Center hub
  g.beginPath();
  g.arc(cx, cy, 24, 0, Math.PI * 2);
  g.fillStyle = "#242934";
  g.fill();
  g.strokeStyle = COLORS.needle;
  g.lineWidth = 7;
  g.stroke();

  // Gauge caption
  g.fillStyle = COLORS.flipDim;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `700 28px ${FONT_MONO}`;
  g.fillText(opts.unit === "km" ? "AVERAGE KM/H" : "AVERAGE MPH", cx, cy + 108);

  // Rolling mechanical odometer drum
  const odoDigits = String(Math.round(dVal * 10)).padStart(6, "0");
  const numCols = odoDigits.length;
  const barrelW = Math.min(104, Math.floor((CW - 80) / numCols));
  const gap = 10;
  const pad = 18;
  const frameW = numCols * barrelW + (numCols - 1) * gap + pad * 2;
  const frameH = 152;
  const fx = (W - frameW) / 2;
  const fy = 885;

  g.fillStyle = "#0A0C10";
  fillRoundedRect(g, fx, fy, frameW, frameH, 18);
  g.strokeStyle = "rgba(255,255,255,0.12)";
  g.lineWidth = 2;
  strokeRoundedRect(g, fx, fy, frameW, frameH, 18);

  for (let i = 0; i < numCols; i++) {
    const bx = fx + pad + i * (barrelW + gap);
    const by = fy + pad;
    const bh = frameH - pad * 2;
    const isTenth = i === numCols - 1;
    const bGrad = g.createLinearGradient(bx, by, bx, by + bh);
    if (isTenth) {
      bGrad.addColorStop(0, "#B8B5AE");
      bGrad.addColorStop(0.28, COLORS.paper);
      bGrad.addColorStop(0.72, COLORS.paper);
      bGrad.addColorStop(1, "#B8B5AE");
    } else {
      bGrad.addColorStop(0, "#353A46");
      bGrad.addColorStop(0.3, "#191C24");
      bGrad.addColorStop(0.7, "#191C24");
      bGrad.addColorStop(1, "#353A46");
    }
    g.fillStyle = bGrad;
    fillRoundedRect(g, bx, by, barrelW, bh, 8);

    g.fillStyle = isTenth ? COLORS.stampRed : COLORS.chalk;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `700 84px ${FONT_MONO}`;
    g.fillText(odoDigits[i], bx + barrelW / 2, by + bh / 2 + 4);
  }

  g.fillStyle = "rgba(240, 238, 233, 0.72)";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `700 30px ${FONT_MONO}`;
  g.fillText(unitCap, W / 2, fy + frameH + 48);

  // Relatable comparison + speed note
  g.textAlign = "left";
  g.fillStyle = COLORS.chalk;
  g.font = `600 44px ${FONT_BODY}`;
  const refLines = drawWrappedText(g, mileRef(s.miles || 0, opts.unit), SAFE_X, 1264, CW, 58, 2);

  g.fillStyle = COLORS.flipDim;
  g.font = `400 34px ${FONT_BODY}`;
  const speedCopy =
    dispSpeed > 0
      ? `Your drivers averaged ${Math.round(dispSpeed)} ${speedUnitStr}. Traffic did the rest.`
      : "Average speed was not recorded in this file.";
  drawWrappedText(g, speedCopy, SAFE_X, 1264 + refLines * 58 + 26, CW, 46, 2);

  drawWatermark(g, year, "rgba(240,238,233,0.65)");
}

/* ---------- Card 3: Split-Flap Board ---------- */

function drawCard3Flip(g, c) {
  const { stats: s, year } = c;
  const hrs = (s.mins || 0) / 60;
  const hStr = String(Math.round(hrs));
  const chars = [...hStr.split(""), "H", "R", "S"];

  g.fillStyle = "#1D212B";
  g.fillRect(0, 0, W, H);

  g.fillStyle = COLORS.chalk;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("Time in the back seat", SAFE_X, SAFE_TOP + 58);

  // Split-flap tiles
  const tileGap = 16;
  const tileW = Math.floor((CW - tileGap * (chars.length - 1)) / chars.length);
  const tileH = 224;
  const tileY = 448;

  for (let i = 0; i < chars.length; i++) {
    const tx = SAFE_X + i * (tileW + tileGap);
    const isDim = i >= hStr.length;

    g.save();
    g.shadowColor = "rgba(0,0,0,0.48)";
    g.shadowBlur = 16;
    g.shadowOffsetY = 8;
    g.fillStyle = "#2E3340";
    fillRoundedRect(g, tx, tileY, tileW, tileH, 14);
    g.restore();

    // Lower half darker tone
    g.save();
    roundedRectPath(g, tx, tileY, tileW, tileH, 14);
    g.clip();
    g.fillStyle = "#252A36";
    g.fillRect(tx, tileY + tileH / 2, tileW, tileH / 2);
    g.restore();

    // Glyph
    g.fillStyle = isDim ? COLORS.flipDim : COLORS.chalk;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const fontSize = chars.length >= 6 ? 136 : 162;
    g.font = `700 ${fontSize}px ${FONT_COND}`;
    g.fillText(chars[i], tx + tileW / 2, tileY + tileH / 2 + 6);

    // Center mechanical split bar
    g.fillStyle = "#101218";
    g.fillRect(tx, tileY + tileH / 2 - 3, tileW, 6);
  }

  // Summary sentence
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = COLORS.chalk;
  g.font = `500 44px ${FONT_BODY}`;
  const summaryLine =
    hrs >= 1
      ? `That's ${n0(hrs / 2)} movies, or ${n1(hrs / 24)} full days.`
      : `That's ${n0(s.mins || 0)} minutes in the back seat.`;
  drawWrappedText(g, summaryLine, SAFE_X, 766, CW, 56, 2);

  // 4 tabular rows
  const avgMin = s.minsRides > 0 ? Math.round(s.mins / s.minsRides) : 0;
  const thirdRow =
    s.waitN > 0
      ? ["Waiting for pickups", dur(Math.round(s.waitSecs / 60))]
      : s.busyDay
        ? ["Busiest day", `${n0(s.busyDay.n)} rides, ${fmtDate(s.busyDay.date)}`]
        : ["Rides recorded", n0(s.rides)];

  const rows = [
    ["Average ride", avgMin > 0 ? `${avgMin} min` : "Not recorded"],
    ["Longest ride", s.longMin ? dur(s.longMin.mins) : "Not recorded"],
    thirdRow,
    ["Days with a ride", n0(s.activeDays)]
  ];

  const rowStartY = 910;
  const rowStep = 128;
  for (let i = 0; i < rows.length; i++) {
    const ry = rowStartY + i * rowStep;
    g.strokeStyle = "rgba(240, 238, 233, 0.22)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(SAFE_X, ry);
    g.lineTo(W - SAFE_X, ry);
    g.stroke();

    g.textAlign = "left";
    g.fillStyle = "rgba(240, 238, 233, 0.86)";
    g.font = `400 38px ${FONT_BODY}`;
    g.fillText(rows[i][0], SAFE_X, ry + 72);

    g.textAlign = "right";
    g.fillStyle = COLORS.chalk;
    g.font = `700 40px ${FONT_MONO}`;
    g.fillText(ellipsisText(g, rows[i][1], 440), W - SAFE_X, ry + 72);
  }

  drawWatermark(g, year, "rgba(240,238,233,0.65)");
}

/* ---------- Card 4: Highway Exit Signs (STRICT: Gantry posts + unified inset tab border, NO road stripes!) ---------- */

function drawExitArrow(g, cx, cy, kind) {
  g.save();
  g.translate(cx, cy);
  if (kind === 0) g.rotate(Math.PI / 4); // up-right
  else if (kind === 2) g.rotate(-Math.PI / 4); // up-left
  g.strokeStyle = COLORS.chalk;
  g.lineWidth = 11;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(0, 28);
  g.lineTo(0, -24);
  g.moveTo(-20, -4);
  g.lineTo(0, -26);
  g.lineTo(20, -4);
  g.stroke();
  g.restore();
}

function drawUnifiedExitSign(g, x, y, w, h, exitLabel, title, countLabel, arrowIdx) {
  const r = 22;
  const tabW = 166;
  const tabH = 54;
  const tabX = x + w - tabW - 34;
  const tabY = y - tabH + 2;
  const tabR = 14;

  // Outer silhouette shadow
  g.save();
  g.shadowColor = "rgba(8, 12, 18, 0.38)";
  g.shadowBlur = 24;
  g.shadowOffsetY = 12;
  g.fillStyle = COLORS.sign;
  fillRoundedRect(g, x, y, w, h, r);
  fillRoundedRect(g, tabX, tabY, tabW, tabH + 14, tabR);
  g.restore();

  // Fill clean flat sign + tab body
  g.fillStyle = COLORS.sign;
  fillRoundedRect(g, x, y, w, h, r);
  fillRoundedRect(g, tabX, tabY, tabW, tabH + 14, tabR);

  // Unified inset reflective white border (continuous outline around body + EXIT tab!)
  const ins = 11;
  const bx1 = x + ins;
  const by1 = y + ins;
  const bx2 = x + w - ins;
  const by2 = y + h - ins;
  const tx1 = tabX + ins;
  const ty1 = tabY + ins;
  const tx2 = tabX + tabW - ins;
  const br = 13;
  const tr = 8;

  g.save();
  g.strokeStyle = COLORS.chalk;
  g.lineWidth = 4.5;
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(bx1 + br, by1);
  g.lineTo(tx1, by1);
  g.lineTo(tx1, ty1 + tr);
  g.quadraticCurveTo(tx1, ty1, tx1 + tr, ty1);
  g.lineTo(tx2 - tr, ty1);
  g.quadraticCurveTo(tx2, ty1, tx2, ty1 + tr);
  g.lineTo(tx2, by1);
  g.lineTo(bx2 - br, by1);
  g.quadraticCurveTo(bx2, by1, bx2, by1 + br);
  g.lineTo(bx2, by2 - br);
  g.quadraticCurveTo(bx2, by2, bx2 - br, by2);
  g.lineTo(bx1 + br, by2);
  g.quadraticCurveTo(bx1, by2, bx1, by2 - br);
  g.lineTo(bx1, by1 + br);
  g.quadraticCurveTo(bx1, by1, bx1 + br, by1);
  g.closePath();
  g.stroke();
  g.restore();

  // EXIT N label in tab
  g.fillStyle = COLORS.chalk;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 24px ${FONT_BODY}`;
  g.fillText(exitLabel, tabX + tabW / 2, tabY + tabH / 2 + 2);

  // 1-line ellipsis-clamped destination name + rides count
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = COLORS.chalk;
  g.font = `800 54px ${FONT_BODY}`;
  g.fillText(ellipsisText(g, title, w - 165), x + 38, y + 86);

  g.fillStyle = "rgba(240, 238, 233, 0.92)";
  g.font = `600 30px ${FONT_BODY}`;
  g.fillText(countLabel, x + 38, y + 132);

  // Vector directional arrow
  drawExitArrow(g, x + w - 72, y + h / 2, arrowIdx);
}

function drawCard4Exits(g, c) {
  const { stats: s, redactor, year } = c;
  const horizonY = 1132;

  // Full-bleed daylight sky above clean dark ground (NO yellow road stripes, NO angled lines!)
  const skyGrad = g.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, "#7FA8CC");
  skyGrad.addColorStop(1, "#BDD5E6");
  g.fillStyle = skyGrad;
  g.fillRect(0, 0, W, horizonY);

  const groundGrad = g.createLinearGradient(0, horizonY, 0, H);
  groundGrad.addColorStop(0, "#2F343E");
  groundGrad.addColorStop(1, "#1C1F27");
  g.fillStyle = groundGrad;
  g.fillRect(0, horizonY, W, H - horizonY);

  // Crisp horizon line only
  g.fillStyle = "rgba(17, 19, 24, 0.45)";
  g.fillRect(0, horizonY, W, 3);

  // Title in sky
  g.fillStyle = COLORS.ink;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("Where you went", SAFE_X, SAFE_TOP + 54);

  const dests = Array.isArray(s.dests) ? s.dests : [];
  const top3 = dests.slice(0, 3);
  const rest = dests.slice(3, 6);

  if (top3.length) {
    // Brushed-steel vertical highway gantry posts rising cleanly from horizon
    const postW = 34;
    const postTop = SAFE_TOP + 114;
    const postH = horizonY - postTop;
    const postXs = [SAFE_X + 108, W - SAFE_X - 108 - postW];

    // Subtle horizontal cross-truss rails connecting the two posts behind each sign
    const signH = 166;
    const signGap = 72;
    const firstSignY = SAFE_TOP + 148;
    for (let i = 0; i < top3.length; i++) {
      const sy = firstSignY + i * (signH + signGap);
      g.fillStyle = "#7D8591";
      g.fillRect(postXs[0] + postW, sy + 50, postXs[1] - (postXs[0] + postW), 14);
      g.fillRect(postXs[0] + postW, sy + signH - 58, postXs[1] - (postXs[0] + postW), 14);
    }

    for (let p = 0; p < postXs.length; p++) {
      const px = postXs[p];
      const metal = g.createLinearGradient(px, 0, px + postW, 0);
      metal.addColorStop(0, "#5E6570");
      metal.addColorStop(0.28, "#D4DCE4");
      metal.addColorStop(0.55, "#8E97A3");
      metal.addColorStop(0.82, "#BFC7D1");
      metal.addColorStop(1, "#4C535D");
      g.fillStyle = metal;
      fillRoundedRect(g, px, postTop, postW, postH + 4, 6);

      // Subtle vertical metallic sheen highlight + mounting collar at base
      g.fillStyle = "#3E444D";
      fillRoundedRect(g, px - 8, horizonY - 14, postW + 16, 16, 4);
    }

    // Top 3 highway signs mounted on the gantry
    for (let i = 0; i < top3.length; i++) {
      const d = top3[i];
      const sy = firstSignY + i * (signH + signGap);
      drawUnifiedExitSign(
        g,
        SAFE_X,
        sy,
        CW,
        signH,
        `EXIT ${i + 1}`,
        placeText(redactor, d.k, d.safe),
        `${n0(d.n)} ${plural(d.n, "ride", "rides")}`,
        i
      );
    }
  } else {
    g.fillStyle = COLORS.ink;
    g.font = `600 42px ${FONT_BODY}`;
    drawWrappedText(g, "No destination names were included in this file.", SAFE_X, 520, CW, 56, 2);
  }

  // Ranks 4 to 6 neatly placed on the clean dark ground below the horizon
  if (rest.length) {
    const startY = horizonY + 86;
    const stepY = 90;
    for (let i = 0; i < rest.length; i++) {
      const d = rest[i];
      const y = startY + i * stepY;
      const label = `${i + 4}. ${placeText(redactor, d.k, d.safe)}`;

      g.textAlign = "left";
      g.textBaseline = "alphabetic";
      g.fillStyle = COLORS.chalk;
      g.font = `600 36px ${FONT_BODY}`;
      g.fillText(ellipsisText(g, label, CW - 110), SAFE_X, y);

      g.textAlign = "right";
      g.fillStyle = "rgba(240, 238, 233, 0.85)";
      g.font = `700 34px ${FONT_MONO}`;
      g.fillText(n0(d.n), W - SAFE_X, y);

      g.strokeStyle = "rgba(240, 238, 233, 0.25)";
      g.lineWidth = 2;
      g.setLineDash([8, 8]);
      g.beginPath();
      g.moveTo(SAFE_X, y + 24);
      g.lineTo(W - SAFE_X, y + 24);
      g.stroke();
      g.setLineDash([]);
    }
  }

  drawWatermark(g, year, "rgba(240,238,233,0.68)");
}

/* ---------- Card 5: Departure Board ---------- */

function drawCard5Board(g, c) {
  const { stats: s, redactor, year } = c;

  g.fillStyle = "#14171E";
  g.fillRect(0, 0, W, H);

  g.fillStyle = COLORS.chalk;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("First and last pickups", SAFE_X, SAFE_TOP + 58);

  // Top LED departure panel
  const p1Y = 390;
  const p1H = 340;
  g.fillStyle = "#0B0D12";
  fillRoundedRect(g, SAFE_X, p1Y, CW, p1H, 18);
  g.strokeStyle = "#313745";
  g.lineWidth = 5;
  strokeRoundedRect(g, SAFE_X, p1Y, CW, p1H, 18);

  const drawLedRow = (trip, tag, baseY) => {
    if (!trip) return;
    g.textBaseline = "alphabetic";
    g.fillStyle = COLORS.flipDim;
    g.font = `700 24px ${FONT_MONO}`;
    g.textAlign = "left";
    g.fillText(tag, SAFE_X + 34, baseY);
    g.textAlign = "right";
    g.fillText(fmtDate(trip.start).toUpperCase(), W - SAFE_X - 34, baseY);

    // Glowing amber timestamp
    g.save();
    g.shadowColor = "rgba(240, 180, 41, 0.42)";
    g.shadowBlur = 14;
    g.fillStyle = COLORS.amber;
    g.textAlign = "left";
    g.font = `700 62px ${FONT_MONO}`;
    g.fillText(fmtHHMM(trip.start), SAFE_X + 34, baseY + 72);
    g.restore();

    // Destination
    const dest = placeText(redactor, trip.to, trip.toSafe).toUpperCase();
    g.fillStyle = COLORS.chalk;
    g.textAlign = "right";
    g.font = `700 46px ${FONT_MONO}`;
    g.fillText(ellipsisText(g, dest, CW - 280), W - SAFE_X - 34, baseY + 68);
  };

  drawLedRow(s.earliest, "EARLIEST", p1Y + 56);
  g.strokeStyle = "rgba(240, 238, 233, 0.14)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(SAFE_X + 34, p1Y + 170);
  g.lineTo(W - SAFE_X - 34, p1Y + 170);
  g.stroke();
  drawLedRow(s.latest, "LATEST", p1Y + 224);

  // Bottom 24x8 LED Matrix panel
  const hrsArr = Array.isArray(s.hours) && s.hours.length === 24 ? s.hours : Array(24).fill(0);
  const maxHr = Math.max(...hrsArr, 1);
  const peakHr = hrsArr.indexOf(Math.max(...hrsArr));

  const p2Y = 776;
  const p2H = 490;
  g.fillStyle = "#0B0D12";
  fillRoundedRect(g, SAFE_X, p2Y, CW, p2H, 18);
  g.strokeStyle = "#313745";
  g.lineWidth = 5;
  strokeRoundedRect(g, SAFE_X, p2Y, CW, p2H, 18);

  g.fillStyle = COLORS.flipDim;
  g.font = `700 26px ${FONT_MONO}`;
  g.textAlign = "left";
  g.fillText("RIDES BY HOUR", SAFE_X + 34, p2Y + 54);
  g.textAlign = "right";
  g.fillStyle = COLORS.amber;
  g.fillText(`BUSIEST ${String(peakHr).padStart(2, "0")}:00`, W - SAFE_X - 34, p2Y + 54);

  const mX = SAFE_X + 36;
  const mY = p2Y + 96;
  const mW = CW - 72;
  const mH = 296;
  const colStep = mW / 24;
  const rowStep = mH / 8;

  for (let row = 7; row >= 0; row--) {
    const cy = mY + (7 - row) * rowStep + rowStep / 2;
    for (let h = 0; h < 24; h++) {
      const cx = mX + h * colStep + colStep / 2;
      const lit = hrsArr[h] > 0 && (hrsArr[h] / maxHr) * 8 > row;
      g.save();
      if (lit) {
        g.shadowColor = "rgba(240, 180, 41, 0.55)";
        g.shadowBlur = 12;
        g.fillStyle = COLORS.amber;
      } else {
        g.fillStyle = COLORS.amberOff;
      }
      g.beginPath();
      g.arc(cx, cy, lit ? 11.5 : 10, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  // Hour ticks below matrix
  const hourMarks = [
    [0, "00"],
    [6, "06"],
    [12, "12"],
    [18, "18"],
    [23, "23"]
  ];
  g.fillStyle = COLORS.flipDim;
  g.font = `600 24px ${FONT_MONO}`;
  g.textAlign = "center";
  for (let i = 0; i < hourMarks.length; i++) {
    const [h, lbl] = hourMarks[i];
    const cx = mX + h * colStep + colStep / 2;
    g.fillText(lbl, cx, p2Y + p2H - 36);
  }

  // Explanatory note
  g.textAlign = "left";
  g.fillStyle = "rgba(240, 238, 233, 0.78)";
  g.font = `400 34px ${FONT_BODY}`;
  drawWrappedText(
    g,
    "A day starts at 4 AM here, so a 2 AM ride home counts as late, not early.",
    SAFE_X,
    1348,
    CW,
    46,
    2
  );

  drawWatermark(g, year, "rgba(240,238,233,0.65)");
}

/* ---------- Card 6: Tape Measure (STRICT: Light neutral gray #E4E6EB, yellow tape, NO green mat, NO steel hook!) ---------- */

function drawYellowTapeBand(g, x, y, w, h, scaleLabels, shortPct, shortText, longPct, longText) {
  // Yellow tape with bottom shadow lip (clean flat ends, NO steel hook!)
  g.fillStyle = COLORS.taxiShadow;
  fillRoundedRect(g, x, y + 7, w, h, 8);
  g.fillStyle = COLORS.taxi;
  fillRoundedRect(g, x, y, w, h, 8);

  // Subtle vertical tick graduations along top edge
  g.fillStyle = COLORS.ink;
  const tickStep = 18;
  for (let tx = x + 12; tx <= x + w - 12; tx += tickStep) {
    const idx = Math.round((tx - x) / tickStep);
    const th = idx % 5 === 0 ? 24 : 14;
    g.fillRect(tx, y, 2, th);
  }

  // Scale numerals cleanly inside the yellow tape band (away from upper/lower pills!)
  g.fillStyle = "#2A2308";
  g.textBaseline = "middle";
  g.font = `700 24px ${FONT_MONO}`;
  for (let i = 0; i < scaleLabels.length; i++) {
    const [pctPos, label] = scaleLabels[i];
    const lx = x + (pctPos / 100) * w;
    g.textAlign = pctPos < 10 ? "left" : pctPos > 90 ? "right" : "center";
    g.fillText(label, lx, y + h - 26);
  }

  // Exact tick stems & clamped non-overlapping pill callouts ([10%, 90%])
  const drawPin = (exactPct, text, isLow) => {
    const stemX = x + (exactPct / 100) * w;
    const pillX = x + (clampPinPct(exactPct) / 100) * w;

    g.font = `800 28px ${FONT_MONO}`;
    const textW = g.measureText(text).width;
    const pillW = Math.max(88, textW + 34);
    const pillH = 48;
    const clampedLeft = Math.max(x, Math.min(x + w - pillW, pillX - pillW / 2));
    const pillCenterX = clampedLeft + pillW / 2;

    if (!isLow) {
      const pillY = y - pillH - 22;
      // Crimson stem from tape to exact tick
      g.strokeStyle = COLORS.stampRed;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(stemX, y + h * 0.5);
      g.lineTo(stemX, y - 10);
      g.lineTo(pillCenterX, pillY + pillH);
      g.stroke();

      // Exact dot on tape
      g.beginPath();
      g.arc(stemX, y + h * 0.5, 6, 0, Math.PI * 2);
      g.fillStyle = COLORS.stampRed;
      g.fill();

      // Upper pill badge
      g.fillStyle = COLORS.ink;
      fillRoundedRect(g, clampedLeft, pillY, pillW, pillH, 24);
      g.fillStyle = COLORS.paper;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, pillCenterX, pillY + pillH / 2 + 1);
    } else {
      const pillY = y + h + 24;
      g.strokeStyle = COLORS.stampRed;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(stemX, y + h * 0.5);
      g.lineTo(stemX, y + h + 12);
      g.lineTo(pillCenterX, pillY);
      g.stroke();

      g.beginPath();
      g.arc(stemX, y + h * 0.5, 6, 0, Math.PI * 2);
      g.fillStyle = COLORS.stampRed;
      g.fill();

      // Lower pill badge
      g.fillStyle = COLORS.stampRed;
      fillRoundedRect(g, clampedLeft, pillY, pillW, pillH, 24);
      g.fillStyle = COLORS.paper;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, pillCenterX, pillY + pillH / 2 + 1);
    }
  };

  drawPin(shortPct, shortText, false);
  drawPin(longPct, longText, true);
}

function drawCard6Tape(g, c) {
  const { stats: s, opts, redactor, year } = c;
  const distCap = opts.unit === "km" ? "DISTANCE, KILOMETERS" : "DISTANCE, MILES";
  const distShort = opts.unit === "km" ? "km" : "mi";

  // Clean light neutral gray background (#E4E6EB) - NO green cutting mat!
  g.fillStyle = COLORS.tapeBg;
  g.fillRect(0, 0, W, H);
  drawPaperGrain(g, 0.025);

  g.fillStyle = COLORS.ink;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("Shortest and longest", SAFE_X, SAFE_TOP + 58);

  // Section 1: Distance tape
  g.fillStyle = "rgba(17, 19, 24, 0.68)";
  g.font = `700 26px ${FONT_MONO}`;
  g.fillText(distCap, SAFE_X, 424);

  if (s.shortMi && s.longMi) {
    const shortD = distVal(s.shortMi.miles, opts.unit);
    const longD = distVal(s.longMi.miles, opts.unit);
    const scaleMax = opts.unit === "km" ? 160 : 100;
    const pShort = logPct(shortD, 0.1, scaleMax);
    const pLong = logPct(longD, 0.1, scaleMax);

    drawYellowTapeBand(
      g,
      SAFE_X,
      532,
      CW,
      96,
      [
        [3, "0.1"],
        [33, "1"],
        [66, "10"],
        [97, opts.unit === "km" ? "160" : "100"]
      ],
      pShort,
      `${n1(shortD)}`,
      pLong,
      `${n1(longD)}`
    );

    const walkNote = s.shortMi.miles < 1.2 ? " You could have walked." : "";
    const shortTo = placeText(redactor, s.shortMi.to, s.shortMi.toSafe);
    const longFrom = placeText(redactor, s.longMi.from, s.longMi.fromSafe);
    const longTo = placeText(redactor, s.longMi.to, s.longMi.toSafe);
    const copy = `${n1(shortD)} ${distShort} to ${shortTo}.${walkNote} ${n1(longD)} ${distShort} from ${longFrom} to ${longTo}.`;

    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = COLORS.ink;
    g.font = `500 38px ${FONT_BODY}`;
    drawWrappedText(g, copy, SAFE_X, 754, CW, 50, 3);
  } else {
    g.fillStyle = COLORS.ink;
    g.font = `500 40px ${FONT_BODY}`;
    g.fillText("Distance was not recorded in this file.", SAFE_X, 510);
  }

  // Section 2: Time tape
  g.fillStyle = "rgba(17, 19, 24, 0.68)";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `700 26px ${FONT_MONO}`;
  g.fillText("TIME, MINUTES", SAFE_X, 984);

  if (s.shortMin && s.longMin) {
    const pMinS = logPct(s.shortMin.mins, 1, 130);
    const pMinL = logPct(s.longMin.mins, 1, 130);

    drawYellowTapeBand(
      g,
      SAFE_X,
      1090,
      CW,
      96,
      [
        [3, "1"],
        [47, "10"],
        [94, "100"]
      ],
      pMinS,
      `${n0(s.shortMin.mins)}m`,
      pMinL,
      `${n0(s.longMin.mins)}m`
    );

    const copy = `Quickest: ${n0(s.shortMin.mins)} min on ${fmtDate(s.shortMin.start)}. Slowest: ${n0(s.longMin.mins)} min on ${fmtDate(s.longMin.start)}.`;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.fillStyle = COLORS.ink;
    g.font = `500 38px ${FONT_BODY}`;
    drawWrappedText(g, copy, SAFE_X, 1312, CW, 50, 3);
  } else {
    g.fillStyle = COLORS.ink;
    g.font = `500 40px ${FONT_BODY}`;
    g.fillText("Trip durations were not recorded in this file.", SAFE_X, 1070);
  }

  drawWatermark(g, year, "rgba(17,19,24,0.68)");
}

/* ---------- Card 7: Thermal Receipt ---------- */

function drawCard7Receipt(g, c) {
  const { stats: s, opts, redactor, year } = c;
  const cur = s.currency || "USD";
  const hideMoney = Boolean(redactor?.isMoneyHidden);
  const dVal = distVal(s.miles || 0, opts.unit);

  // Dark counter surface
  g.fillStyle = "#2C313E";
  g.fillRect(0, 0, W, H);

  // Tilted serrated thermal receipt paper
  const rx = SAFE_X + 26;
  const ry = SAFE_TOP + 12;
  const rw = CW - 52;
  const rh = 1096;
  const toothW = 24;
  const toothH = 16;

  g.save();
  g.translate(rx + rw / 2, ry + rh / 2);
  g.rotate((-1.3 * Math.PI) / 180);
  g.translate(-(rx + rw / 2), -(ry + rh / 2));

  // Receipt paper path with serrated bottom
  g.save();
  g.shadowColor = "rgba(0,0,0,0.45)";
  g.shadowBlur = 30;
  g.shadowOffsetY = 16;
  g.beginPath();
  g.moveTo(rx, ry);
  g.lineTo(rx + rw, ry);
  g.lineTo(rx + rw, ry + rh - toothH);
  for (let tx = rx + rw; tx > rx; tx -= toothW) {
    const nextX = Math.max(rx, tx - toothW);
    const midX = (tx + nextX) / 2;
    g.lineTo(midX, ry + rh);
    g.lineTo(nextX, ry + rh - toothH);
  }
  g.closePath();
  g.fillStyle = COLORS.paper;
  g.fill();
  g.restore();

  // Inner receipt layout
  const ix = rx + 50;
  const iw = rw - 100;
  let y = ry + 66;

  g.fillStyle = COLORS.ink;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `700 36px ${FONT_MONO}`;
  g.fillText("REARVIEW RIDE CO.", rx + rw / 2, y);
  y += 40;

  const dateSpan =
    s.first && s.last
      ? `${fmtDate(s.first.start).toUpperCase()} TO ${fmtDateY(s.last.start).toUpperCase()}`
      : `JAN 1 TO DEC 31, ${year}`;
  g.font = `500 24px ${FONT_MONO}`;
  g.fillStyle = "#3F4552";
  g.fillText(dateSpan, rx + rw / 2, y);
  y += 28;

  const drawDashed = () => {
    g.strokeStyle = "#6F7480";
    g.lineWidth = 2;
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(ix, y);
    g.lineTo(ix + iw, y);
    g.stroke();
    g.setLineDash([]);
    y += 44;
  };

  const drawLine = (label, val, isMoney = false, isTotal = false) => {
    g.textBaseline = "alphabetic";
    g.fillStyle = COLORS.ink;
    g.textAlign = "left";
    g.font = isTotal ? `700 44px ${FONT_MONO}` : `500 31px ${FONT_MONO}`;
    g.fillText(ellipsisText(g, label, iw - 230), ix, y);

    if (isMoney && hideMoney) {
      const barW = isTotal ? 200 : 148;
      const barH = isTotal ? 36 : 26;
      drawRedactionBar(g, ix + iw - barW, y - barH + 4, barW, barH, COLORS.ink);
    } else {
      g.textAlign = "right";
      g.fillText(val, ix + iw, y);
    }
    y += isTotal ? 56 : 50;
  };

  drawDashed();
  drawLine("Rides", n0(s.rides));
  drawLine(opts.unit === "km" ? "Kilometers" : "Miles", n1(dVal));
  drawLine("Time", dur(Math.round(s.mins || 0)));
  drawLine("Average ride", moneyText(redactor, s.avgFare, cur, true), true);

  if (s.priciest) {
    drawLine(
      hideMoney ? "Priciest ride" : `Priciest, ${fmtDate(s.priciest.start)}`,
      moneyText(redactor, s.priciest.fare, cur, true),
      true
    );
  }
  if (s.cheapest) {
    drawLine(
      hideMoney ? "Cheapest ride" : `Cheapest, ${fmtDate(s.cheapest.start)}`,
      moneyText(redactor, s.cheapest.fare, cur, true),
      true
    );
  }
  const bigMonthIdx = Array.isArray(s.months) ? s.months.indexOf(Math.max(...s.months)) : 0;
  drawLine(
    hideMoney ? "Biggest month" : `Biggest month, ${MON[bigMonthIdx]}`,
    moneyText(redactor, s.months?.[bigMonthIdx] || 0, cur, true),
    true
  );

  y -= 8;
  drawDashed();
  drawLine("TOTAL", moneyText(redactor, s.spend, cur, true), true, true);
  if (s.canceled > 0) {
    drawLine("Canceled rides", n0(s.canceled));
  }
  if (s.isMultiCurrency && !hideMoney && Array.isArray(s.currencies) && s.currencies.length > 1) {
    const extraCur = s.currencies.length - 1;
    g.textAlign = "center";
    g.fillStyle = "#525866";
    g.font = `500 22px ${FONT_MONO}`;
    g.fillText(
      `Primary: ${cur} (+${extraCur} other ${plural(extraCur, "currency", "currencies")})`,
      rx + rw / 2,
      y - 6
    );
    y += 28;
  }

  drawDashed();

  g.textAlign = "center";
  g.fillStyle = COLORS.ink;
  g.font = `600 28px ${FONT_MONO}`;
  g.fillText("THANKS FOR RIDING", rx + rw / 2, y);
  y += 24;

  // Deterministic barcode from redactor.barCodeSeed (unlinkable to spend when hideMoney is ON!)
  const seedStr = redactor
    ? redactor.barCodeSeed(year, s.rides, s.spend)
    : `${year}-${s.rides}`;
  let h = 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = (h * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const barSpec = [];
  let totalBarW = 0;
  for (let i = 0; i < 52; i++) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const bw = (1 + ((h >>> 16) % 3)) * 4;
    const show = (h >>> 8) % 4 !== 0;
    barSpec.push([bw, show]);
    totalBarW += bw + 3;
  }
  let bx = rx + (rw - totalBarW) / 2;
  const barH = Math.max(54, Math.min(84, ry + rh - toothH - 26 - y));
  g.fillStyle = COLORS.ink;
  for (let i = 0; i < barSpec.length; i++) {
    const [bw, show] = barSpec[i];
    if (show) g.fillRect(bx, y, bw, barH);
    bx += bw + 3;
  }

  g.restore();

  // Weekly spend footer outside receipt
  const weeks = Math.max(1, Number.isFinite(s.elapsedWeeks) ? s.elapsedWeeks : 52);
  const weekLine = hideMoney
    ? "Total spend hidden for sharing."
    : `That's ${moneyText(redactor, s.spend / weeks, cur, false)} a week across ${Math.round(weeks)} ${plural(Math.round(weeks), "week", "weeks")}.`;

  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = COLORS.chalk;
  g.font = `500 38px ${FONT_BODY}`;
  drawWrappedText(g, weekLine, SAFE_X, 1446, CW, 48, 2);

  drawWatermark(g, year, "rgba(240,238,233,0.7)");
}

/* ---------- Card 8: Blueprint Garage ---------- */

function carKindFor(product) {
  const k = String(product || "").toLowerCase();
  if (/xl|suv|van/.test(k)) return "suv";
  if (/black|lux|premier|select/.test(k)) return "limo";
  if (/green|electric|\bev\b/.test(k)) return "hatch";
  return "sedan";
}

function drawBlueprintCar(g, kind, x, y, width, strokeWidth = 4) {
  const scale = width / 200;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.strokeStyle = COLORS.chalk;
  g.lineWidth = strokeWidth / scale;
  g.lineJoin = "round";
  g.lineCap = "round";

  const drawWheels = (cx1, cx2, cy, r) => {
    for (const cx of [cx1, cx2]) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
      g.save();
      g.globalAlpha = 0.72;
      g.lineWidth = (strokeWidth * 0.7) / scale;
      g.beginPath();
      g.arc(cx, cy, 5, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
  };

  if (kind === "suv") {
    g.beginPath();
    g.moveTo(10, 52);
    g.lineTo(10, 34);
    g.quadraticCurveTo(11, 28, 20, 27);
    g.lineTo(40, 26);
    g.lineTo(58, 10);
    g.lineTo(160, 10);
    g.quadraticCurveTo(168, 10, 172, 20);
    g.lineTo(188, 28);
    g.quadraticCurveTo(192, 31, 192, 40);
    g.lineTo(192, 52);
    g.closePath();
    g.stroke();

    g.save();
    g.globalAlpha = 0.72;
    g.lineWidth = (strokeWidth * 0.7) / scale;
    g.beginPath();
    g.moveTo(63, 26); g.lineTo(73, 14); g.lineTo(100, 14); g.lineTo(100, 26); g.closePath();
    g.moveTo(106, 14); g.lineTo(134, 14); g.lineTo(134, 26); g.lineTo(106, 26); g.closePath();
    g.moveTo(140, 14); g.lineTo(158, 14); g.quadraticCurveTo(164, 15, 166, 26); g.lineTo(140, 26); g.closePath();
    g.stroke();
    g.restore();
    drawWheels(45, 160, 54, 12);
  } else if (kind === "limo") {
    g.beginPath();
    g.moveTo(4, 50);
    g.lineTo(4, 42);
    g.quadraticCurveTo(6, 36, 18, 35);
    g.lineTo(62, 32);
    g.quadraticCurveTo(80, 18, 106, 16);
    g.lineTo(142, 16);
    g.quadraticCurveTo(156, 17, 168, 30);
    g.lineTo(192, 34);
    g.quadraticCurveTo(197, 36, 197, 43);
    g.lineTo(197, 50);
    g.closePath();
    g.stroke();

    g.save();
    g.globalAlpha = 0.72;
    g.lineWidth = (strokeWidth * 0.7) / scale;
    g.beginPath();
    g.moveTo(70, 32); g.quadraticCurveTo(84, 21, 106, 20); g.lineTo(120, 20); g.lineTo(120, 32); g.closePath();
    g.moveTo(125, 20); g.lineTo(141, 20); g.quadraticCurveTo(153, 21, 161, 32); g.lineTo(125, 32); g.closePath();
    g.moveTo(22, 40); g.lineTo(190, 40);
    g.stroke();
    g.restore();
    drawWheels(42, 165, 52, 11);
  } else if (kind === "hatch") {
    g.beginPath();
    g.moveTo(16, 52);
    g.lineTo(16, 40);
    g.quadraticCurveTo(18, 33, 28, 32);
    g.lineTo(54, 29);
    g.quadraticCurveTo(72, 12, 100, 12);
    g.lineTo(132, 12);
    g.quadraticCurveTo(152, 14, 170, 34);
    g.quadraticCurveTo(182, 36, 184, 44);
    g.lineTo(184, 52);
    g.closePath();
    g.stroke();

    g.save();
    g.globalAlpha = 0.72;
    g.lineWidth = (strokeWidth * 0.7) / scale;
    g.beginPath();
    g.moveTo(62, 29); g.quadraticCurveTo(78, 17, 100, 16); g.lineTo(108, 16); g.lineTo(108, 29); g.closePath();
    g.moveTo(113, 16); g.lineTo(131, 16); g.quadraticCurveTo(146, 18, 158, 29); g.lineTo(113, 29); g.closePath();
    g.stroke();
    g.restore();
    drawWheels(48, 152, 54, 11);
  } else {
    // Sedan
    g.beginPath();
    g.moveTo(10, 50);
    g.lineTo(10, 41);
    g.quadraticCurveTo(12, 35, 22, 34);
    g.lineTo(55, 31);
    g.quadraticCurveTo(70, 17, 95, 15);
    g.lineTo(125, 15);
    g.quadraticCurveTo(140, 16, 152, 29);
    g.lineTo(180, 33);
    g.quadraticCurveTo(190, 35, 191, 43);
    g.lineTo(191, 50);
    g.closePath();
    g.stroke();

    g.save();
    g.globalAlpha = 0.72;
    g.lineWidth = (strokeWidth * 0.7) / scale;
    g.beginPath();
    g.moveTo(63, 31); g.quadraticCurveTo(75, 20, 95, 19); g.lineTo(105, 19); g.lineTo(105, 31); g.closePath();
    g.moveTo(110, 19); g.lineTo(124, 19); g.quadraticCurveTo(136, 20, 146, 31); g.lineTo(110, 31); g.closePath();
    g.stroke();
    g.restore();
    drawWheels(45, 157, 52, 11);
  }

  g.restore();
}

function drawCard8Garage(g, c) {
  const { stats: s, year } = c;

  // Full-bleed blueprint blue + architectural grid
  g.fillStyle = COLORS.blueprint;
  g.fillRect(0, 0, W, H);

  g.strokeStyle = "rgba(255,255,255,0.08)";
  g.lineWidth = 1.5;
  for (let x = 0; x <= W; x += 36) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += 36) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.strokeStyle = "rgba(255,255,255,0.16)";
  g.lineWidth = 2;
  for (let x = 0; x <= W; x += 144) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += 144) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }

  g.fillStyle = COLORS.chalk;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("The garage", SAFE_X, SAFE_TOP + 58);

  const prods = (Array.isArray(s.products) ? s.products : []).filter((p) => p && p.k && p.k !== "Unknown");
  const top = prods[0] || null;

  if (top) {
    drawBlueprintCar(g, carKindFor(top.k), SAFE_X + 20, 390, CW - 40, 5.5);

    // Architectural dimension line
    const dimY = 720;
    const dimLabel = `${top.k.toUpperCase()} · ${pct(top.n / Math.max(1, s.rides))}`;
    g.font = `700 28px ${FONT_MONO}`;
    const lblW = g.measureText(dimLabel).width + 36;
    g.strokeStyle = "rgba(240, 238, 233, 0.72)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(SAFE_X, dimY - 12);
    g.lineTo(SAFE_X, dimY + 12);
    g.moveTo(SAFE_X, dimY);
    g.lineTo(W / 2 - lblW / 2, dimY);
    g.moveTo(W / 2 + lblW / 2, dimY);
    g.lineTo(W - SAFE_X, dimY);
    g.moveTo(W - SAFE_X, dimY - 12);
    g.lineTo(W - SAFE_X, dimY + 12);
    g.stroke();

    g.fillStyle = COLORS.chalk;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(dimLabel, W / 2, dimY);

    // Big count + copy
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.font = `700 128px ${FONT_COND}`;
    g.fillText(`${n0(top.n)} ${plural(top.n, "ride", "rides")}`, SAFE_X, 868);

    g.font = `400 40px ${FONT_BODY}`;
    g.fillText(
      ellipsisText(g, `${pct(top.n / Math.max(1, s.rides))} of your rides were ${top.k}.`, CW),
      SAFE_X,
      926
    );

    // Secondary products list
    const rest = prods.slice(1, 5);
    const listY = 980;
    const rowH = 96;
    for (let i = 0; i < rest.length; i++) {
      const p = rest[i];
      const ry = listY + i * rowH;
      g.strokeStyle = "rgba(255,255,255,0.22)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(SAFE_X, ry);
      g.lineTo(W - SAFE_X, ry);
      g.stroke();

      drawBlueprintCar(g, carKindFor(p.k), SAFE_X, ry + 20, 160, 3);
      g.fillStyle = COLORS.chalk;
      g.textAlign = "left";
      g.font = `600 36px ${FONT_BODY}`;
      g.fillText(ellipsisText(g, p.k, CW - 300), SAFE_X + 190, ry + 62);
      g.textAlign = "right";
      g.font = `700 36px ${FONT_MONO}`;
      g.fillText(n0(p.n), W - SAFE_X, ry + 62);
    }

    g.textAlign = "left";
    g.fillStyle = "rgba(240, 238, 233, 0.78)";
    g.font = `400 30px ${FONT_BODY}`;
    g.fillText("Uber's file names the ride type, not the car's make or model.", SAFE_X, 1418);
  } else {
    g.fillStyle = COLORS.chalk;
    g.font = `500 44px ${FONT_BODY}`;
    drawWrappedText(g, "Ride types were not included in this file.", SAFE_X, 740, CW, 58, 2);
  }

  // Blueprint title block stamp
  g.strokeStyle = "rgba(255,255,255,0.35)";
  g.lineWidth = 2;
  g.strokeRect(W - SAFE_X - 240, 1446, 240, 52);
  g.fillStyle = "rgba(240, 238, 233, 0.85)";
  g.font = `700 22px ${FONT_MONO}`;
  g.textAlign = "left";
  g.fillText("DWG 09/13", W - SAFE_X - 224, 1480);
  g.textAlign = "right";
  g.fillText(String(year), W - SAFE_X - 16, 1480);

  drawWatermark(g, year, "rgba(240,238,233,0.7)");
}

/* ---------- Card 9: Notes Card ---------- */

function drawCard9Notes(g, c) {
  const { stats: s, life, opts, redactor, year } = c;
  const hideMoney = Boolean(redactor?.isMoneyHidden);

  // Full-bleed off-white lined index card
  g.fillStyle = COLORS.paper;
  g.fillRect(0, 0, W, H);
  drawPaperGrain(g, 0.025);

  // Horizontal notebook rules
  g.strokeStyle = "rgba(96, 140, 210, 0.34)";
  g.lineWidth = 2;
  for (let y = 140; y < H; y += 64) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }

  // Red vertical margin rule
  const marginX = 148;
  g.strokeStyle = "rgba(196, 62, 54, 0.55)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(marginX, 0);
  g.lineTo(marginX, H);
  g.stroke();

  const textX = marginX + 34;
  const textW = W - SAFE_X - textX;

  g.fillStyle = "#22335C";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `700 84px ${FONT_HAND}`;
  g.fillText("Things we noticed", textX, SAFE_TOP + 68);

  let facts = buildFacts(s, life, { ...opts, hideMoney }, redactor) || [];
  if (hideMoney) {
    facts = facts.filter((f) => !/cost extra|surge|mile cost|per mile|price/i.test(f));
  }
  const topFacts = facts.slice(0, 4);

  if (!topFacts.length) {
    g.font = `500 54px ${FONT_HAND}`;
    g.fillText("Quiet year, nothing out of the ordinary.", textX, 560);
  } else {
    let curY = 474;
    for (let i = 0; i < topFacts.length; i++) {
      const f = topFacts[i];
      // Gutter index number in crimson
      g.fillStyle = COLORS.stampRed;
      g.textAlign = "right";
      g.font = `700 32px ${FONT_MONO}`;
      g.fillText(String(i + 1).padStart(2, "0"), marginX - 18, curY);

      // Subtle yellow highlighter behind first line start
      g.font = `600 50px ${FONT_HAND}`;
      const lines = wrapLines(g, f, textW, 3);
      if (lines.length) {
        const hlW = Math.min(textW, g.measureText(lines[0]).width * 0.42);
        g.fillStyle = "rgba(245, 200, 59, 0.36)";
        fillRoundedRect(g, textX - 6, curY - 38, hlW + 12, 46, 8);
      }

      g.fillStyle = "#22335C";
      g.textAlign = "left";
      for (let j = 0; j < lines.length; j++) {
        g.fillText(lines[j], textX, curY + j * 64);
      }
      curY += Math.max(2, lines.length) * 64 + 64;
      if (curY > SAFE_Y_MAX - 100) break;
    }
  }

  drawWatermark(g, year, "rgba(34, 51, 92, 0.65)");
}

/* ---------- Card 10: Vanity License Plate ---------- */

function drawCard10Plate(g, c) {
  const { stats: s, year } = c;
  const primary =
    (Array.isArray(s.persona) && s.persona[0]) || [
      "Steady Rider",
      "STEADY",
      `${n0(s.rides)} rides, no drama.`
    ];
  const [pn, plateRaw, pw] = primary;
  const plateCode = String(plateRaw || "STEADY");
  const secondary = Array.isArray(s.persona) ? s.persona.slice(1, 3) : [];

  // Glossy painted trunk gradient
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#7C2A22");
  bg.addColorStop(0.5, "#5A1D18");
  bg.addColorStop(1, "#3A120F");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.fillStyle = COLORS.chalk;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("Your rider type", SAFE_X, SAFE_TOP + 58);

  // Horizontal trunk seam
  const seamY = 468;
  g.fillStyle = "#260B09";
  g.fillRect(0, seamY, W, 6);
  g.fillStyle = "rgba(255, 180, 170, 0.28)";
  g.fillRect(0, seamY + 6, W, 3);

  // Embossed license plate
  const px = SAFE_X;
  const py = 532;
  const pwPlate = CW;
  const phPlate = 460;

  g.save();
  g.shadowColor = "rgba(0,0,0,0.52)";
  g.shadowBlur = 34;
  g.shadowOffsetY = 20;
  const pGrad = g.createLinearGradient(px, py, px, py + phPlate);
  pGrad.addColorStop(0, "#FAFAFC");
  pGrad.addColorStop(1, "#DCE1EA");
  g.fillStyle = pGrad;
  fillRoundedRect(g, px, py, pwPlate, phPlate, 32);
  g.restore();

  // Outer metal bezel + inner embossed rim
  g.strokeStyle = "#323744";
  g.lineWidth = 10;
  strokeRoundedRect(g, px, py, pwPlate, phPlate, 32);
  g.strokeStyle = "rgba(34, 59, 115, 0.25)";
  g.lineWidth = 3;
  strokeRoundedRect(g, px + 18, py + 18, pwPlate - 36, phPlate - 36, 20);

  // Mounting bolts
  for (const bx of [px + pwPlate * 0.22, px + pwPlate * 0.78]) {
    g.beginPath();
    g.arc(bx, py + 46, 15, 0, Math.PI * 2);
    g.fillStyle = "#A4ACB8";
    g.fill();
    g.strokeStyle = "#5F6673";
    g.lineWidth = 4;
    g.stroke();
  }

  // Yellow year registration sticker
  const tagW = 86;
  const tagH = 54;
  g.fillStyle = COLORS.taxi;
  fillRoundedRect(g, px + pwPlate - tagW - 36, py + 26, tagW, tagH, 8);
  g.fillStyle = COLORS.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 30px ${FONT_MONO}`;
  g.fillText(String(year).slice(-2), px + pwPlate - tagW / 2 - 36, py + 54);

  // State header
  g.fillStyle = COLORS.stampRed;
  g.font = `800 36px ${FONT_BODY}`;
  g.fillText("R E A R V I E W", W / 2, py + 66);

  // Embossed plate letters
  const plateSize = plateCode.length >= 7 ? 176 : 206;
  g.font = `700 ${plateSize}px ${FONT_COND}`;
  g.fillStyle = "rgba(255,255,255,0.75)";
  g.fillText(plateCode, W / 2, py + phPlate * 0.56 - 3);
  g.fillStyle = COLORS.plateBlue;
  g.fillText(plateCode, W / 2, py + phPlate * 0.56);

  // Bottom plate slogan
  g.fillStyle = COLORS.plateBlue;
  g.font = `700 28px ${FONT_MONO}`;
  g.fillText(`RIDER TYPE ${year}`, W / 2, py + phPlate - 42);

  // Persona headline & reasoning
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = COLORS.chalk;
  g.font = `800 72px ${FONT_BODY}`;
  g.fillText(ellipsisText(g, `You're ${withArticle(pn)} ${pn}.`, CW), SAFE_X, 1114);

  g.fillStyle = "rgba(240, 238, 233, 0.92)";
  g.font = `400 42px ${FONT_BODY}`;
  const rLines = drawWrappedText(g, pw, SAFE_X, 1184, CW, 54, 3);

  if (secondary.length) {
    const secText = `Also a bit of ${secondary.map((p) => `${withArticle(p[0])} ${p[0]}`).join(" and ")}.`;
    g.fillStyle = "rgba(240, 238, 233, 0.72)";
    g.font = `400 34px ${FONT_BODY}`;
    drawWrappedText(g, secText, SAFE_X, 1184 + rLines * 54 + 28, CW, 46, 2);
  }

  drawWatermark(g, year, "rgba(240,238,233,0.68)");
}

/* ---------- Card 11: Service Logbook (Lifetime) ---------- */

function drawCard11Logbook(g, c) {
  const { stats: s, life, opts, redactor, year } = c;
  const lifeObj = life || s;
  const lifeCur = lifeObj.currency || s.currency || "USD";
  const hideMoney = Boolean(redactor?.isMoneyHidden);
  const ly = Object.keys(lifeObj.years || {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const firstYr = lifeObj.first ? lifeObj.first.start.getUTCFullYear() : ly[0] || year;

  // Stitched leather binder background
  g.fillStyle = "#423022";
  g.fillRect(0, 0, W, H);
  drawPaperGrain(g, 0.04);

  // Subtle stitched leather border
  g.strokeStyle = "rgba(243, 237, 224, 0.22)";
  g.lineWidth = 3;
  g.setLineDash([12, 10]);
  strokeRoundedRect(g, 28, 28, W - 56, H - 56, 24);
  g.setLineDash([]);

  g.fillStyle = COLORS.paper;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText("Lifetime", SAFE_X, SAFE_TOP + 58);

  // Build rows (rollup earlier years when > 8 years)
  const tableRows = [];
  if (ly.length > 8) {
    const earlier = ly.slice(0, ly.length - 7);
    const recent = ly.slice(ly.length - 7);
    const rollup = earlier.reduce(
      (acc, yr) => {
        const o = lifeObj.years[yr];
        acc.rides += o?.rides || 0;
        acc.miles += o?.miles || 0;
        acc.spend += o?.spend || 0;
        return acc;
      },
      { rides: 0, miles: 0, spend: 0 }
    );
    tableRows.push({
      label: `${earlier[0]}-${String(earlier[earlier.length - 1]).slice(-2)}`,
      rides: rollup.rides,
      miles: rollup.miles,
      spend: rollup.spend,
      isCurrent: false
    });
    for (const yr of recent) {
      const o = lifeObj.years[yr];
      tableRows.push({
        label: String(yr),
        rides: o?.rides || 0,
        miles: o?.miles || 0,
        spend: o?.spend || 0,
        isCurrent: yr === year
      });
    }
  } else {
    for (const yr of ly) {
      const o = lifeObj.years[yr];
      tableRows.push({
        label: String(yr),
        rides: o?.rides || 0,
        miles: o?.miles || 0,
        spend: o?.spend || 0,
        isCurrent: yr === year
      });
    }
  }

  // Ledger page
  const px = SAFE_X;
  const py = 376;
  const pw = CW;
  const rowH = 74;
  const ph = Math.min(930, 210 + (tableRows.length + 1) * rowH);

  g.save();
  g.shadowColor = "rgba(0,0,0,0.45)";
  g.shadowBlur = 26;
  g.shadowOffsetY = 14;
  g.fillStyle = COLORS.ledger;
  fillRoundedRect(g, px, py, pw, ph, 16);
  g.restore();

  // Inner spine shadow
  const spineGrad = g.createLinearGradient(px, 0, px + 34, 0);
  spineGrad.addColorStop(0, "rgba(66, 48, 34, 0.25)");
  spineGrad.addColorStop(1, "rgba(66, 48, 34, 0)");
  g.fillStyle = spineGrad;
  fillRoundedRect(g, px, py, 34, ph, 16);

  // Logbook header & inline stamp
  const lx = px + 44;
  const rx = px + pw - 44;
  g.fillStyle = "#5B4A3A";
  g.textAlign = "left";
  g.font = `700 26px ${FONT_MONO}`;
  g.fillText("SERVICE LOGBOOK", lx, py + 64);

  // Crimson rider-since stamp badge
  const stampText = `RIDER SINCE ${firstYr}`;
  g.font = `800 24px ${FONT_MONO}`;
  const stW = g.measureText(stampText).width + 32;
  g.save();
  g.translate(rx - stW / 2, py + 54);
  g.rotate((-3 * Math.PI) / 180);
  g.strokeStyle = COLORS.stampRed;
  g.lineWidth = 3.5;
  strokeRoundedRect(g, -stW / 2, -22, stW, 44, 8);
  g.fillStyle = COLORS.stampRed;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(stampText, 0, 1);
  g.restore();

  // Table headers
  const colRides = lx + 350;
  const colDist = lx + 565;
  const colSpend = rx;
  let ty = py + 132;

  g.fillStyle = COLORS.ink;
  g.textBaseline = "alphabetic";
  g.font = `700 28px ${FONT_MONO}`;
  g.textAlign = "left";
  g.fillText("Year", lx, ty);
  g.textAlign = "right";
  g.fillText("Rides", colRides, ty);
  g.fillText(opts.unit === "km" ? "Km" : "Miles", colDist, ty);
  g.fillText(hideMoney ? "Spent" : `Spent (${lifeCur})`, colSpend, ty);

  g.fillStyle = COLORS.ink;
  g.fillRect(lx, ty + 14, rx - lx, 3);
  ty += 66;

  // Table rows
  for (let i = 0; i < tableRows.length; i++) {
    const row = tableRows[i];
    if (row.isCurrent) {
      g.fillStyle = "rgba(245, 200, 59, 0.26)";
      g.fillRect(lx - 12, ty - 42, rx - lx + 24, rowH - 8);
    }

    g.fillStyle = COLORS.ink;
    g.font = row.isCurrent ? `700 32px ${FONT_MONO}` : `500 31px ${FONT_MONO}`;
    g.textAlign = "left";
    g.fillText(row.label, lx, ty);
    g.textAlign = "right";
    g.fillText(n0(row.rides), colRides, ty);
    g.fillText(n0(distVal(row.miles, opts.unit)), colDist, ty);

    if (hideMoney) {
      drawRedactionBar(g, colSpend - 110, ty - 26, 110, 26, COLORS.ink);
    } else {
      g.fillText(n0(row.spend), colSpend, ty);
    }

    g.fillStyle = "rgba(110, 92, 70, 0.35)";
    g.fillRect(lx, ty + 18, rx - lx, 1.5);
    ty += rowH;
  }

  // Total row
  g.fillStyle = COLORS.ink;
  g.fillRect(lx, ty - 54, rx - lx, 4);
  g.font = `700 34px ${FONT_MONO}`;
  g.textAlign = "left";
  g.fillText("All", lx, ty - 4);
  g.textAlign = "right";
  g.fillText(n0(lifeObj.rides), colRides, ty - 4);
  g.fillText(n0(distVal(lifeObj.miles, opts.unit)), colDist, ty - 4);
  if (hideMoney) {
    drawRedactionBar(g, colSpend - 124, ty - 32, 124, 28, COLORS.ink);
  } else {
    g.fillText(n0(lifeObj.spend), colSpend, ty - 4);
  }

  // First ride caption below ledger
  const firstCopy = lifeObj.first
    ? `First ride: ${fmtDateY(lifeObj.first.start)}, to ${placeText(redactor, lifeObj.first.to, lifeObj.first.toSafe)}.`
    : `Lifetime total across ${n0(ly.length)} ${plural(ly.length, "year", "years")}.`;
  g.textAlign = "left";
  g.fillStyle = COLORS.paper;
  g.font = `500 38px ${FONT_BODY}`;
  drawWrappedText(g, firstCopy, SAFE_X, py + ph + 72, CW, 50, 2);

  drawWatermark(g, year, "rgba(250, 248, 242, 0.72)");
}

/* ---------- Card 12: Ride Passport ---------- */

function drawPassportMapArea(g, s, redactor, x, y, w, h) {
  const cities = Array.isArray(s.cities) ? s.cities : [];
  const cityCount = cities.length;

  // Radar graticules
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();

  g.strokeStyle = "rgba(22, 34, 48, 0.08)";
  g.lineWidth = 2;
  for (let gx = x + 90; gx < x + w; gx += 90) {
    g.beginPath();
    g.moveTo(gx, y);
    g.lineTo(gx, y + h);
    g.stroke();
  }
  for (let gy = y + 84; gy < y + h; gy += 84) {
    g.beginPath();
    g.moveTo(x, gy);
    g.lineTo(x + w, gy);
    g.stroke();
  }

  g.beginPath();
  g.setLineDash([10, 10]);
  g.arc(x + w / 2, y + h / 2, 130, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.arc(x + w / 2, y + h / 2, 230, 0, Math.PI * 2);
  g.stroke();

  // Mode 1: Places hidden -> zero GPS or city leak
  if (redactor?.isPlacesHidden) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.strokeStyle = "rgba(22, 34, 48, 0.25)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx - 36, cy);
    g.lineTo(cx + 36, cy);
    g.moveTo(cx, cy - 36);
    g.lineTo(cx, cy + 36);
    g.stroke();

    const badgeText =
      cityCount > 0
        ? `ROUTES REDACTED · ${n0(cityCount)} ${plural(cityCount, "CITY", "CITIES")}`
        : "ROUTES REDACTED";
    g.font = `700 28px ${FONT_MONO}`;
    const bw = Math.min(w - 80, g.measureText(badgeText).width + 72);
    const bh = 78;
    g.fillStyle = "rgba(247, 245, 238, 0.94)";
    fillRoundedRect(g, cx - bw / 2, cy - bh / 2, bw, bh, 14);
    g.strokeStyle = "rgba(22, 34, 48, 0.35)";
    g.lineWidth = 3;
    strokeRoundedRect(g, cx - bw / 2, cy - bh / 2, bw, bh, 14);

    g.fillStyle = "#1B2636";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(badgeText, cx, cy + 2);
    g.restore();
    return;
  }

  // Mode 2: Real GPS route map
  const topCity = cities[0]?.k || null;
  const pts = (s.done || []).filter((t) => t.a && t.b && (!topCity || t.city === topCity));
  const useGps = Boolean(s.hasMapPoints) && pts.length >= 3;

  if (useGps) {
    const allPts = pts.flatMap((t) => [t.a, t.b]);
    const lat0 = allPts.reduce((acc, p) => acc + p.lat, 0) / allPts.length;
    const lng0 = allPts.reduce((acc, p) => acc + p.lng, 0) / allPts.length;
    const k = Math.cos((lat0 * Math.PI) / 180) || 1;
    const xs = allPts.map((p) => p.lng * k);
    const ys = allPts.map((p) => -p.lat);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const padX = 52;
    const padTop = 76;
    const padBot = 36;
    const spanX = maxX - minX || 0.01;
    const spanY = maxY - minY || 0.01;
    const sc = Math.min((w - padX * 2) / spanX, (h - padTop - padBot) / spanY);
    const ox = x + padX + (w - padX * 2 - spanX * sc) / 2;
    const oy = y + padTop + (h - padTop - padBot - spanY * sc) / 2;
    const pxFn = (p) => ox + (p.lng * k - minX) * sc;
    const pyFn = (p) => oy + (-p.lat - minY) * sc;

    const grouped = new Map();
    for (const t of pts) {
      const key = `${t.a.lat.toFixed(3)},${t.a.lng.toFixed(3)},${t.b.lat.toFixed(3)},${t.b.lng.toFixed(3)}`;
      const rec = grouped.get(key) || { a: t.a, b: t.b, n: 0 };
      rec.n++;
      grouped.set(key, rec);
    }
    const routes = [...grouped.values()].sort((a, b) => b.n - a.n).slice(0, 40);
    const maxN = routes[0]?.n || 1;

    const ends = new Map();
    g.lineCap = "round";
    for (const r of routes) {
      const x1 = pxFn(r.a);
      const y1 = pyFn(r.a);
      const x2 = pxFn(r.b);
      const y2 = pyFn(r.b);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const cpx = mx - dy * 0.28;
      const cpy = my + dx * 0.28 - Math.hypot(dx, dy) * 0.08;
      g.strokeStyle = COLORS.passRoute;
      g.globalAlpha = 0.48 + (0.52 * r.n) / maxN;
      g.lineWidth = 2.6 + (6.4 * r.n) / maxN;
      g.beginPath();
      g.moveTo(x1, y1);
      g.quadraticCurveTo(cpx, cpy, x2, y2);
      g.stroke();
      ends.set(`${r.a.lat.toFixed(3)}|${r.a.lng.toFixed(3)}`, r.a);
      ends.set(`${r.b.lat.toFixed(3)}|${r.b.lng.toFixed(3)}`, r.b);
    }

    g.globalAlpha = 1;
    for (const p of ends.values()) {
      g.beginPath();
      g.arc(pxFn(p), pyFn(p), 8, 0, Math.PI * 2);
      g.fillStyle = COLORS.passRoute;
      g.fill();
      g.strokeStyle = COLORS.paper;
      g.lineWidth = 3;
      g.stroke();
    }

    const latLabel = `${Math.abs(lat0).toFixed(2)}°${lat0 >= 0 ? "N" : "S"}`;
    const lngLabel = `${Math.abs(lng0).toFixed(2)}°${lng0 >= 0 ? "E" : "W"}`;
    const cityLabel = redactor ? redactor.city(topCity || "Map") : topCity || "Map";
    g.fillStyle = "rgba(22, 34, 48, 0.72)";
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.font = `700 24px ${FONT_MONO}`;
    g.fillText(`${latLabel} ${lngLabel} · ${cityLabel.toUpperCase()}`, x + 28, y + 40);
    g.restore();
    return;
  }

  // Mode 3: City-Stamp Constellation (receipts-only fallback)
  const nodes = cities.slice(0, 6).map((c) => ({
    code: c.iata || cityToIata(c.k),
    n: c.n
  }));
  if (!nodes.length) {
    nodes.push({ code: "RDE", n: s.rides || 0 });
  }

  const cx0 = x + w / 2;
  const cy0 = y + h / 2 + 12;
  const coords = [];
  if (nodes.length === 1) {
    coords.push({ x: cx0, y: cy0, ...nodes[0] });
  } else {
    coords.push({ x: cx0 - 54, y: cy0 + 12, ...nodes[0] });
    const sats = nodes.slice(1);
    const angles = [-2.5, -0.65, 0.55, 2.3, -1.55];
    for (let i = 0; i < sats.length; i++) {
      const a = angles[i % angles.length];
      const rx = 280 + (i % 2) * 52;
      const ry = 136 + (i % 2) * 26;
      coords.push({
        x: Math.max(x + 110, Math.min(x + w - 110, cx0 + Math.cos(a) * rx)),
        y: Math.max(y + 92, Math.min(y + h - 76, cy0 + Math.sin(a) * ry)),
        ...sats[i]
      });
    }
  }

  g.fillStyle = "rgba(22, 34, 48, 0.72)";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = `700 24px ${FONT_MONO}`;
  g.fillText("CITY CONSTELLATION · RECEIPT MODE", x + 28, y + 40);

  const hub = coords[0];
  g.strokeStyle = COLORS.passRoute;
  g.lineWidth = 4;
  g.setLineDash([12, 9]);
  g.globalAlpha = 0.78;
  for (let i = 1; i < coords.length; i++) {
    const t = coords[i];
    const mx = (hub.x + t.x) / 2;
    const my = (hub.y + t.y) / 2 - 42;
    g.beginPath();
    g.moveTo(hub.x, hub.y);
    g.quadraticCurveTo(mx, my, t.x, t.y);
    g.stroke();
  }
  g.setLineDash([]);

  if (coords.length === 1 && Array.isArray(s.dests) && s.dests.length > 0) {
    const spokeCount = Math.min(6, s.dests.length);
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2 - Math.PI / 2;
      const len = 100 + ((i * 58) % 80);
      const tx = cx0 + Math.cos(a) * len * 1.45;
      const ty = cy0 + Math.sin(a) * len * 0.85;
      g.strokeStyle = COLORS.passRoute;
      g.globalAlpha = 0.62;
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(cx0, cy0);
      g.lineTo(tx, ty);
      g.stroke();
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(tx, ty, 6.5, 0, Math.PI * 2);
      g.fillStyle = COLORS.passRoute;
      g.fill();
      g.strokeStyle = COLORS.paper;
      g.lineWidth = 2.5;
      g.stroke();
    }
  }

  g.globalAlpha = 1;
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    const r = i === 0 ? 16 : 11;
    g.beginPath();
    g.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    g.fillStyle = COLORS.passRoute;
    g.fill();
    g.strokeStyle = COLORS.paper;
    g.lineWidth = 4;
    g.stroke();

    const lblY = pt.y > y + h - 92 ? pt.y - 26 : pt.y + 40;
    g.fillStyle = "#1B2636";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.font = `700 25px ${FONT_MONO}`;
    g.fillText(`${pt.code} · ${n0(pt.n)}`, pt.x, lblY);
  }

  g.restore();
}

function drawCard12Passport(g, c) {
  const { stats: s, opts, redactor, year } = c;
  const hrs = (s.mins || 0) / 60;
  const dVal = distVal(s.miles || 0, opts.unit);
  const dShort = opts.unit === "km" ? "KM" : "MI";
  const hidePlaces = Boolean(redactor?.isPlacesHidden);
  const cities = Array.isArray(s.cities) ? s.cities : [];
  const plateCode = String((Array.isArray(s.persona) && s.persona[0]?.[1]) || "STEADY");

  const splitY = 936;

  // Full-bleed mint security top page + ivory bio bottom page
  g.fillStyle = COLORS.mintSec;
  g.fillRect(0, 0, W, splitY);
  g.fillStyle = COLORS.paper;
  g.fillRect(0, splitY, W, H - splitY);
  drawPaperGrain(g, 0.025);

  // Subtle guilloche security rings in top section
  g.save();
  g.beginPath();
  g.rect(0, 0, W, splitY);
  g.clip();
  for (let rad = 60; rad <= 680; rad += 38) {
    g.strokeStyle = "rgba(80, 140, 165, 0.12)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(180, splitY + 110, rad, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(175, 110, 155, 0.09)";
    g.beginPath();
    g.arc(W - 80, 120, rad + 40, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // Map / constellation / redacted area inside safe zone
  drawPassportMapArea(g, s, redactor, SAFE_X, SAFE_TOP + 6, CW, 490);

  // City ink stamps (omitted when hidePlaces is ON!)
  if (!hidePlaces && cities.length) {
    const shown = cities.slice(0, 6);
    const stampStep = Math.min(144, CW / Math.max(1, shown.length));
    const startX = W / 2 - ((shown.length - 1) * stampStep) / 2;
    const stampY = 842;

    for (let i = 0; i < shown.length; i++) {
      const city = shown[i];
      const iata = city.iata || cityToIata(city.k);
      const sx = startX + i * stampStep;
      const color = i % 2 === 1 ? COLORS.stampRed : COLORS.plateBlue;
      const rot = i % 2 === 1 ? -11 : i % 3 === 0 ? 8 : -4;
      const shape = i % 3; // 0 circle, 1 oval, 2 rect

      g.save();
      g.translate(sx, stampY);
      g.rotate((rot * Math.PI) / 180);
      g.globalAlpha = 0.85;
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = 4;

      if (shape === 0) {
        g.beginPath();
        g.arc(0, 0, 56, 0, Math.PI * 2);
        g.stroke();
      } else if (shape === 1) {
        g.beginPath();
        g.ellipse(0, 0, 62, 46, 0, 0, Math.PI * 2);
        g.stroke();
      } else {
        strokeRoundedRect(g, -58, -46, 116, 92, 12);
      }

      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 28px ${FONT_MONO}`;
      g.fillText(iata, 0, -10);
      g.font = `700 24px ${FONT_MONO}`;
      g.fillText(n0(city.n), 0, 20);
      g.restore();
    }
  }

  // Page fold divider
  g.fillStyle = "#B8CFC5";
  g.fillRect(0, splitY, W, 3);

  // Bio section
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = COLORS.plateBlue;
  g.font = `800 66px ${FONT_BODY}`;
  g.fillText(`${year} Ride Passport`, SAFE_X, splitY + 86);

  g.fillStyle = COLORS.passSub;
  g.font = `700 24px ${FONT_BODY}`;
  g.fillText("PASSPORT · PASS · PASSEPORT", SAFE_X, splitY + 124);

  // 3x2 stat grid
  const statGrid = [
    ["Rides", n0(s.rides), false],
    [opts.unit === "km" ? "Km" : "Miles", n0(dVal), false],
    ["Hours", n0(hrs), false],
    ["Places", n0(s.places), false],
    ["Cities", n0(cities.length), false],
    ["Type", plateCode, true]
  ];
  const cellW = CW / 3;
  const gridTop = splitY + 188;
  for (let i = 0; i < statGrid.length; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const gx = SAFE_X + col * cellW;
    const gy = gridTop + row * 124;

    g.fillStyle = COLORS.plateBlue;
    g.font = `800 28px ${FONT_BODY}`;
    g.fillText(statGrid[i][0], gx, gy);

    g.fillStyle = COLORS.ink;
    g.font = statGrid[i][2] ? `800 44px ${FONT_COND}` : `800 62px ${FONT_BODY}`;
    g.fillText(ellipsisText(g, statGrid[i][1], cellW - 18), gx, gy + 64);
  }

  // Machine Readable Zone (MRZ)
  const topDest = s.dests?.[0];
  const mrzTopPart =
    hidePlaces || !topDest
      ? "TOP PRIVATE"
      : `TOP ${placeText(redactor, topDest.k, topDest.safe)}`;
  const mrz1 = makeMrz(["R", "REARVIEW", year, `${s.rides}RIDES`, `${Math.round(dVal)}${dShort}`], 40);
  const mrz2 = makeMrz([mrzTopPart, plateCode, `ISSUED ${year}`], 40);

  g.fillStyle = COLORS.ink;
  g.font = `600 27px ${FONT_MONO}`;
  g.fillText(ellipsisText(g, mrz1, CW), SAFE_X, 1446);
  g.fillText(ellipsisText(g, mrz2, CW), SAFE_X, 1484);

  drawWatermark(g, year, "rgba(17, 19, 24, 0.65)");
}

/* ---------- Dispatcher ---------- */

const CARD_DRAWERS = [
  drawCard0Mirror,
  drawCard1Punch,
  drawCard2Odometer,
  drawCard3Flip,
  drawCard4Exits,
  drawCard5Board,
  drawCard6Tape,
  drawCard7Receipt,
  drawCard8Garage,
  drawCard9Notes,
  drawCard10Plate,
  drawCard11Logbook,
  drawCard12Passport
];

function resolveSlotIndex(cardIndex, ctx = null) {
  if (typeof cardIndex === "object" && cardIndex !== null && Number.isInteger(cardIndex.slot)) {
    return cardIndex.slot;
  }
  const idx = Number(cardIndex);
  if (
    Number.isInteger(idx) &&
    Array.isArray(ctx?.cards) &&
    idx >= 0 &&
    idx < ctx.cards.length &&
    Number.isInteger(ctx.cards[idx]?.slot)
  ) {
    return ctx.cards[idx].slot;
  }
  if (!Number.isInteger(idx) || idx < 0 || idx >= CARD_DRAWERS.length) {
    throw new RangeError(`Invalid card index: ${cardIndex}`);
  }
  return idx;
}

function pngFilenameFor(slotIndex, year) {
  const slug = CARD_SLUGS[slotIndex] || `card-${slotIndex + 1}`;
  return `rearview-${year}-${slug}.png`;
}

/**
 * Render one of the 13 Rearview story cards (slot 0..12, or active index into ctx.cards)
 * to a 1080x1920 PNG Blob. Uses a single reused canvas and releases GPU backing when idle.
 * @param {number | { slot: number }} cardIndex
 * @param {object} ctx
 * @returns {Promise<Blob>}
 */
export function renderCardToBlob(cardIndex, ctx) {
  const slot = resolveSlotIndex(cardIndex, ctx);
  const norm = normalizeContext(ctx);
  if (!norm.stats) {
    return Promise.reject(new Error("No ride statistics available to render."));
  }

  const job = renderQueue.then(async () => {
    await ensureFontsReady();
    const canvas = acquireCanvas();
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Could not acquire Canvas 2D rendering context.");

    try {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, W, H);

      CARD_DRAWERS[slot](g, norm);

      if (norm.opts.showSafeZone) {
        drawSafeZoneOverlay(g);
      }

      return await canvasToPngBlob(canvas);
    } finally {
      releaseCanvasIfIdle();
    }
  });

  renderQueue = job.catch(() => {});
  return job;
}

/**
 * Share a story card via native Web Share API (synchronously when ctx.preRenderedFile
 * is ready so Safari keeps user activation) or fall back to downloading the PNG.
 * @param {number | { slot: number }} cardIndex
 * @param {object} ctx
 * @returns {Promise<"shared" | "downloaded">}
 */
export function shareCard(cardIndex, ctx) {
  const slot = resolveSlotIndex(cardIndex, ctx);
  const norm = normalizeContext(ctx);
  const fileName = ctx?.fileName || pngFilenameFor(slot, norm.year);

  // Fast synchronous path for pre-rendered File (preserves iOS Safari user gesture!).
  const preFile = ctx?.preRenderedFile;
  if (
    preFile &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    const shareData = {
      files: [preFile],
      title: `Rearview ${norm.year}`
    };
    const canShareFiles =
      typeof navigator.canShare !== "function" || navigator.canShare(shareData);
    if (canShareFiles) {
      return navigator
        .share(shareData)
        .then(() => "shared")
        .catch((err) => {
          if (err && err.name === "AbortError") return "shared";
          triggerDownload(preFile, fileName);
          return "downloaded";
        });
    }
  }

  return (async () => {
    const blob = preFile || (await renderCardToBlob({ slot }, ctx));
    const file =
      typeof File === "function"
        ? blob instanceof File
          ? blob
          : new File([blob], fileName, { type: "image/png" })
        : blob;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const shareData = { files: [file], title: `Rearview ${norm.year}` };
      const canShareFiles =
        typeof navigator.canShare !== "function" || navigator.canShare(shareData);
      if (canShareFiles) {
        try {
          await navigator.share(shareData);
          return "shared";
        } catch (err) {
          if (err && err.name === "AbortError") return "shared";
        }
      }
    }

    triggerDownload(blob, fileName);
    return "downloaded";
  })();
}

/**
 * Render and download a single 1080x1920 PNG card.
 * @param {number | { slot: number }} cardIndex
 * @param {object} ctx
 * @returns {Promise<void>}
 */
export async function downloadCardPng(cardIndex, ctx) {
  const slot = resolveSlotIndex(cardIndex, ctx);
  const norm = normalizeContext(ctx);
  const fileName = ctx?.fileName || pngFilenameFor(slot, norm.year);
  const blob = ctx?.preRenderedFile || (await renderCardToBlob({ slot }, ctx));
  triggerDownload(blob, fileName);
}

/**
 * Copy a rendered 1080x1920 PNG card to the system clipboard when supported.
 * @param {number | { slot: number }} cardIndex
 * @param {object} ctx
 * @returns {Promise<boolean>}
 */
export async function copyCardPng(cardIndex, ctx) {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }
  try {
    const slot = resolveSlotIndex(cardIndex, ctx);
    const blob = ctx?.preRenderedFile || (await renderCardToBlob({ slot }, ctx));
    const pngBlob = blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Render all cards for the active deck and download them as a single Store-mode ZIP.
 * Keeps one canvas allocated during the batch and frees it in finally.
 * @param {object} ctx
 * @param {(info: { current: number, total: number, pct: number, name: string }) => void} [onProgress]
 * @returns {Promise<void>}
 */
export async function downloadAllCardsZip(ctx, onProgress) {
  const norm = normalizeContext(ctx);
  if (!norm.stats) throw new Error("No ride statistics available to export.");

  const slots = Array.isArray(ctx?.slots) && ctx.slots.length
    ? ctx.slots.map((s) => resolveSlotIndex(s, null))
    : Array.isArray(ctx?.cards) && ctx.cards.length
      ? ctx.cards.map((c) => resolveSlotIndex(c, null))
      : CARD_DRAWERS.map((_, i) => i);

  batchDepth++;
  const files = [];
  try {
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const slug = CARD_SLUGS[slot] || `card-${slot + 1}`;
      onProgress?.({
        current: i + 1,
        total: slots.length,
        pct: i / slots.length,
        name: slug
      });
      const blob = await renderCardToBlob({ slot }, { ...ctx, preRenderedFile: null });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      files.push({ name: `${slug}.png`, bytes });
    }
    onProgress?.({
      current: slots.length,
      total: slots.length,
      pct: 1,
      name: "zipping"
    });
    const zipBytes = buildStoreZip(files);
    const zipBlob = new Blob([zipBytes], { type: "application/zip" });
    triggerDownload(zipBlob, `rearview-${norm.year}-cards.zip`);
  } finally {
    batchDepth = Math.max(0, batchDepth - 1);
    releaseCanvasIfIdle();
  }
}

function formatIcsUtc(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

/**
 * Download an RFC-5545 .ics calendar reminder to drop the Uber Data Download ZIP once ready.
 * @param {number} [hoursFromNow=48]
 */
export function downloadIcsReminder(hoursFromNow = 48) {
  const hours = Number.isFinite(hoursFromNow) && hoursFromNow > 0 ? hoursFromNow : 48;
  const now = new Date();
  const start = new Date(now.getTime() + hours * 3600 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const uid = `rearview-${start.getTime()}@rearview.local`;
  const pageUrl = typeof location !== "undefined" ? `${location.origin}${location.pathname}` : "";

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Rearview//Uber Data Reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    "SUMMARY:Check if Uber data ZIP is ready for Rearview",
    `DESCRIPTION:Open ${pageUrl || "Rearview"} and drop your Uber Data Download ZIP to see your year in rides. Everything stays in your browser.`,
    ...(pageUrl ? [`URL:${pageUrl}`] : []),
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Check your email for Uber's data download link",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    ""
  ];

  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  triggerDownload(blob, "rearview-uber-data-reminder.ics");
}

/**
 * Export lifetime summary statistics as JSON while strictly honoring hidePlaces and hideMoney.
 * Appends download anchor to document.body and revokes object URL after 30 seconds.
 * @param {object} lifeStats
 * @param {object} [opts]
 * @param {object} [redactor]
 */
export function exportStatsJson(lifeStats, opts = {}, redactor = null) {
  if (!lifeStats) return;
  const unit = opts?.unit === "km" ? "km" : "mi";
  const activeRedactor = redactor || createPrivacyRedactor(lifeStats, opts);
  const hidePlaces = Boolean(opts?.hidePlaces || activeRedactor?.isPlacesHidden);
  const hideMoney = Boolean(opts?.hideMoney || activeRedactor?.isMoneyHidden);

  const yearsOut = {};
  const yearKeys = Object.keys(lifeStats.years || {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  for (let i = 0; i < yearKeys.length; i++) {
    const yr = yearKeys[i];
    const yObj = lifeStats.years[yr];
    const rec = {
      rides: yObj?.rides || 0,
      distance: Math.round(distVal(yObj?.miles || 0, unit) * 10) / 10,
      hours: Math.round(((yObj?.mins || 0) / 60) * 10) / 10
    };
    if (!hideMoney) {
      rec.spend = Math.round((yObj?.spend || 0) * 100) / 100;
      rec.currency = yObj?.currency || lifeStats.currency || null;
      rec.isMultiCurrency = Boolean(yObj?.isMultiCurrency);
    }
    yearsOut[yr] = rec;
  }

  const topPlaces = (lifeStats.dests || []).slice(0, 15).map((d) => {
    const entry = {
      place: hidePlaces ? activeRedactor.place(d.k, d.safe) : d.safe || d.k,
      rides: d.n
    };
    if (!hideMoney) {
      entry.spend = Math.round((d.spend || 0) * 100) / 100;
    }
    return entry;
  });

  const cities = (lifeStats.cities || []).map((c) => ({
    city: hidePlaces ? activeRedactor.city(c.k) : c.k,
    rides: c.n
  }));

  const payload = {
    app: "Rearview",
    exportedAt: new Date().toISOString(),
    unit,
    privacy: {
      placesRedacted: hidePlaces,
      moneyRedacted: hideMoney
    },
    rides: lifeStats.rides || 0,
    canceled: lifeStats.canceled || 0,
    activeDays: lifeStats.activeDays || 0,
    distance: Math.round(distVal(lifeStats.miles || 0, unit) * 10) / 10,
    hours: Math.round(((lifeStats.mins || 0) / 60) * 10) / 10,
    placesCount: lifeStats.places || 0,
    citiesCount: cities.length,
    years: yearsOut,
    topPlaces,
    cities
  };

  if (!hideMoney) {
    payload.currency = lifeStats.currency || null;
    payload.isMultiCurrency = Boolean(lifeStats.isMultiCurrency);
    payload.spend = Math.round((lifeStats.spend || 0) * 100) / 100;
    payload.rideSpend = Math.round((lifeStats.rideSpend || 0) * 100) / 100;
    payload.cancelSpend = Math.round((lifeStats.cancelSpend || 0) * 100) / 100;
    payload.avgFare = Math.round((lifeStats.avgFare || 0) * 100) / 100;
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8"
  });
  triggerDownload(blob, "rearview-stats.json");
}
