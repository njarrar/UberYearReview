/* Rearview: turn Uber ride receipt emails into trips.
 *
 * Works on three kinds of input, all in the browser:
 *   - Gmail API messages (format=full), see fromGmailMessage()
 *   - raw .eml files, see fromEml()
 *   - .mbox files (Google Takeout), see splitMbox() + fromEml()
 *
 * Receipts changed layout many times since 2013, so we read by label, not by
 * position. Each email is flattened into lines of table cells ("Total | $46.58"),
 * then matched with small, forgiving patterns.
 *
 * Nothing here touches the network or the page. It runs in Node for tests.
 */
(function (root) {
  "use strict";

  /* ---------- Gmail search ---------- */
  // Ride receipts come from noreply@, receipts@, uber.us@, uber.uae@ and more, all @uber.com.
  // Subjects seen: "Your Monday evening trip with Uber", "[Personal] Your ... trip with Uber",
  // "Thanks for tipping! We've updated your ... trip receipt", "Receipt for canceled trip on ...",
  // and the 2013 era "Uber Ride Receipt".
  const GMAIL_QUERY = 'from:uber.com (subject:"trip with Uber" OR subject:"trip receipt" OR subject:"canceled trip" OR subject:"Ride Receipt") -subject:Eats';

  /* ---------- small helpers ---------- */
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const MON_RE = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", bull: "•", middot: "·", rsaquo: "›", raquo: "»", euro: "€", pound: "£", yen: "¥", copy: "©", reg: "®", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", zwnj: "", zwj: "", shy: "" };
  const decodeEntities = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ""; } }
    const v = ENT[e.toLowerCase()]; return v === undefined ? m : v;
  });

  /* HTML email -> lines. One line per table row or block, cells joined by " | ". */
  function htmlToLines(html) {
    let s = String(html)
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<\/(td|th)\s*>/gi, "\u0001")
      .replace(/<br\s*\/?>|<\/(tr|p|div|h[1-6]|li|table|tbody|thead|ul|ol|center)\s*>|<(tr|table|p|div|h[1-6]|li)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, "");
    s = decodeEntities(s).replace(/[ ​-‍⁠﻿͏]/g, " ");
    return cellsToLines(s.split("\n").map(l => l.split("\u0001")));
  }
  /* Plain text email -> lines. Gmail's own text parts sometimes look like "| a | b |". */
  function textToLines(text) {
    return cellsToLines(String(text).split(/\r?\n/).map(l => l.split("|")));
  }
  function cellsToLines(rows) {
    const out = [];
    for (const r of rows) {
      const cells = r.map(c => c.replace(/\[\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
      if (cells.length) out.push(cells.join(" | "));
    }
    return out;
  }

  /* ---------- money ---------- */
  const SYMBOLS = [["CA$", "CAD"], ["C$", "CAD"], ["A$", "AUD"], ["AU$", "AUD"], ["NZ$", "NZD"], ["MX$", "MXN"], ["HK$", "HKD"], ["S$", "SGD"], ["R$", "BRL"], ["US$", "USD"], ["NT$", "TWD"], ["$", "USD"], ["£", "GBP"], ["€", "EUR"], ["₹", "INR"], ["¥", "JPY"], ["₩", "KRW"], ["₺", "TRY"], ["₪", "ILS"], ["₱", "PHP"], ["₦", "NGN"], ["zł", "PLN"], ["kr", "SEK"]];
  const SYM_RE = SYMBOLS.map(([s]) => s.replace(/\$/g, "\\$")).join("|");
  const AMT = "\\d{1,3}(?:[,.\\s]\\d{3})+(?:[.,]\\d{1,3})?|\\d+(?:[.,]\\d{1,3})?";
  // "$46.58", "AED62.00", "SAR 26.21", "-$1.80", "($0.98)", "12,50 €", "JOD4.140"
  const MONEY_RE = new RegExp(`(?:(${SYM_RE}|(?<![A-Za-z])[A-Z]{3}(?![a-z]))\\s?(${AMT})|(${AMT})\\s?(€|zł|kr|(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])))`);
  function amountOf(s) {
    s = s.replace(/\s/g, "");
    const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
    if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (lc >= 0) s = /,\d{3}$/.test(s) && s.length > 4 ? s.replace(/,/g, "") : s.replace(",", ".");
    return parseFloat(s);
  }
  function money(str) {
    const m = MONEY_RE.exec(str); if (!m) return null;
    const mark = m[1] || m[4], amt = amountOf(m[2] || m[3]);
    if (!isFinite(amt)) return null;
    const sym = SYMBOLS.find(([s]) => s === mark);
    return { amount: amt, currency: sym ? sym[1] : mark };
  }

  /* ---------- dates and times ---------- */
  const TIME_RE = /(\d{1,2}):(\d{2})(?!:\d)\s*([ap])\.?\s?m\.?/i, TIME24_RE = /(\d{1,2}):(\d{2})(?!:\d)/;
  function clock(s) {
    let m = TIME_RE.exec(s);
    if (m) { let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return { h, m: +m[2] }; }
    m = TIME24_RE.exec(s); if (m && +m[1] < 24) return { h: +m[1], m: +m[2] };
    return null;
  }
  // a line that starts with a pickup/dropoff time: "8:29 PM", "11:31am", "09:01pm Jumeirah Beach Rd", "18:05"
  const STAMP_RE = /^(\d{1,2}:\d{2})(?!:\d)\s*([ap]\.?\s?m\.?)?(?![\d/])\s*(.*)$/i;
  function findDate(full) {
    let m = new RegExp(`(?:^|[^A-Za-z])${MON_RE}\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i").exec(full);   // Nov 9, 2026 / November 15, 2023
    if (m) return { y: +m[3], mo: MONTHS[m[1].slice(0, 3).toLowerCase()] ?? MONTHS[m[1].slice(0, 4).toLowerCase()], d: +m[2], at: m.index };
    m = new RegExp(`(?:^|\\D)(\\d{1,2})\\s+${MON_RE}\\s+(\\d{4})`, "i").exec(full);                  // 16 July 2019
    if (m) return { y: +m[3], mo: MONTHS[m[2].slice(0, 3).toLowerCase()], d: +m[1], at: m.index };
    return null;
  }

  /* ---------- places ---------- */
  const COUNTRY_RE = /^(USA|US|United States( of America)?|UK|United Kingdom|UAE)$/i;
  function addrParts(a) { return a.split(/,| - | – /).map(x => x.trim()).filter(Boolean); }
  function cityOf(addr) {
    if (!addr) return "Unknown";
    const p = addrParts(addr);
    if (p.length >= 3 && (COUNTRY_RE.test(p[p.length - 1]) || (!/\d/.test(p[p.length - 1]) && p[p.length - 1].length > 3))) p.pop();
    for (let i = p.length - 1; i >= 1; i--) {
      const bare = p[i].split(/\s+/).filter(w => !/\d/.test(w)).join(" ").trim();
      if (!bare || /^[A-Z]{2}$/.test(bare)) continue;          // a ZIP or a state code: look one part back
      return bare;
    }
    return "Unknown";
  }
  const placeOf = addr => addr ? addrParts(addr)[0] : "Unknown";

  /* ---------- product names ---------- */
  function cleanProduct(p) {
    if (!p) return "Unknown";
    const k = p.trim().replace(/^uber\s*/i, "").toLowerCase();
    if (!k || k === "x") return "UberX";
    if (k === "xl") return "UberXL";
    if (k === "pool") return "UberPool";
    return k.replace(/\b\w/g, c => c.toUpperCase());
  }

  /* ---------- the parser ---------- */
  const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const DIST_RE = /(\d+(?:[.,]\d+)?)\s*(?:\|\s*)?(miles|mi|kilometers|kilometres|km)\b/i, DIST2_RE = /\b(kilometers|kilometres|km|miles)\s*\|?\s*(\d+(?:[.,]\d+)?)/i;
  const AIRPORT_RE = /airport|terminal|\bintl\b|\b(SFO|SEA|LAX|JFK|LGA|EWR|ORD|DXB|DFW|ATL|BOS|LHR|YYZ)\b/i;

  /**
   * One receipt -> one trip in the same shape tripsFromCSV() builds, or null when the
   * email is not a ride receipt. Extra fields: id (dedupe key), sentAt (email time).
   */
  function parseReceipt({ subject = "", html = "", text = "", sentAt = null }) {
    if (/\beats\b/i.test(subject)) return null;
    const lines = html ? htmlToLines(html) : textToLines(text);
    const full = lines.join("\n"), flat = lines.join(" | ");
    const canceled = /cancel+ed trip|cancel+ation fee/i.test(subject + " " + flat.slice(0, 600));
    if (!canceled && !/trip|ride|riding/i.test(subject + flat)) return null;

    // 1. the day. Headers come first, so the first date in the body is the trip date.
    const D = findDate(full);
    const sent = sentAt ? new Date(sentAt) : null;
    const day = D ? { y: D.y, mo: D.mo, d: D.d } : sent && !isNaN(sent) ? { y: sent.getFullYear(), mo: sent.getMonth(), d: sent.getDate() } : null;
    if (!day) return null;
    // a header time next to the date ("Nov 9, 2026 8:25 PM", "February 18, 2013 at 12:17pm") is the request time
    const reqClock = D ? clock(full.slice(D.at, D.at + 40).split("\n")[0]) : null;

    // 2. pickup and dropoff: a time, then the address in the same cell, the next cell, or the next line
    const stops = [];
    for (let i = 0; i < lines.length && stops.length < 2; i++) {
      const cells = lines[i].split(" | ");
      for (let c = 0; c < cells.length && stops.length < 2; c++) {
        const m = STAMP_RE.exec(cells[c]); if (!m) continue;
        const ck = clock(m[1] + (m[2] || ""));
        if (!ck || ck.h > 23) continue;
        let addr = m[3].trim();
        if (!addr && c + 1 < cells.length) addr = cells[c + 1];
        if (!addr && i + 1 < lines.length && !STAMP_RE.test(lines[i + 1])) addr = lines[i + 1].split(" | ")[0];
        if (!addr || addr.length < 4 || MONEY_RE.test(addr) || /^\d+(\.\d+)?$/.test(addr) || /\d{1,2}\/\d{1,2}\/\d{2}/.test(addr)) continue;
        stops.push({ ck, addr });
        break;
      }
    }
    // 2013 receipts name only the drop-off
    if (!stops.length) { const m = /Dropoff Location:\s*([^\n]+)/i.exec(full); if (m) stops.push(null, { ck: null, addr: m[1].trim() }); }
    const pick = stops[0], drop = stops[1];

    const at = (ck, plusDay = 0) => new Date(day.y, day.mo, day.d + plusDay, ck.h, ck.m);
    let start = pick && pick.ck ? at(pick.ck) : reqClock ? at(reqClock) : sent && D ? at({ h: sent.getHours(), m: sent.getMinutes() }) : sent;
    // the header date is the request date; a pickup soon after midnight belongs to the next day
    if (pick && pick.ck && reqClock && (reqClock.h * 60 + reqClock.m) - (pick.ck.h * 60 + pick.ck.m) > 6 * 60) start = at(pick.ck, 1);
    let end = drop && drop.ck ? at(drop.ck, start.getDate() !== day.d ? 1 : 0) : null;
    if (end && end < start) end = new Date(end.getTime() + 864e5);

    // 3. distance and duration
    let miles = 0, dIdx = -1, m;
    if ((m = DIST_RE.exec(flat))) { miles = parseFloat(m[1].replace(",", ".")); if (/^k/i.test(m[2])) miles *= 0.621371; dIdx = m.index; }
    else if ((m = DIST2_RE.exec(flat))) { miles = parseFloat(m[2].replace(",", ".")); if (/^k/i.test(m[1])) miles *= 0.621371; dIdx = m.index; }
    let mins = 0;
    if ((m = /trip time\s*\|?\s*(\d{1,2}):(\d{2}):(\d{2})|(\d{1,2}):(\d{2}):(\d{2})\s*\|?\s*trip time/i.exec(flat))) {
      const [h, mi, s] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]]; mins = Math.round(+h * 60 + +mi + +s / 60);
    } else if ((m = /(\d+)\s*(?:h|hr|hrs|hours?)\s*,?\s*(\d+)\s*min/i.exec(flat))) mins = +m[1] * 60 + +m[2];
    else if ((m = /(\d+)\s*(?:min|mins|minutes)\b(?:,?\s*(\d+)\s*sec)?/i.exec(flat))) mins = Math.round(+m[1] + (m[2] ? +m[2] / 60 : 0));
    if (!mins && end && start) mins = Math.round((end - start) / 60000);

    // 4. ride type
    let product = null;
    if ((m = /\bCAR\s+(Uber\w*|[A-Z][\w ]{1,20}?)\s*(?:\||$)/.exec(flat))) product = m[1];
    if (!product) { const i = lines.findIndex(l => /^car$/i.test(l)); if (i > 0) product = lines[i - 1].split(" | ").pop(); }
    if (!product && dIdx >= 0) {
      // "Select | 3.28 km | 13 min" or a line of its own just before "4.71 miles, 28 minutes"
      const li = lines.findIndex(l => DIST_RE.test(l) || DIST2_RE.test(l));
      if (li >= 0) {
        const first = lines[li].split(" | ")[0];
        if (!/\d/.test(first) && first.length <= 24) product = first;
        else if (li > 0 && !/\d/.test(lines[li - 1]) && lines[li - 1].length <= 24 && !/details|trip|thanks/i.test(lines[li - 1])) product = lines[li - 1];
      }
    }

    // 5. what you paid
    const firstMoney = re => { for (const m of full.matchAll(re)) { const p = money(m[1]); if (p) return p; } return null; };
    const paid = firstMoney(/\bTotal\b(?: Fare)?:?\s*\|?\s*([^\n|]{1,24})/gi)
      || firstMoney(/CHARGED[^\n|]*\|\s*([^\n|]{1,24})/gi)
      || firstMoney(/Cancel+ation Fee:?\s*\|?\s*([^\n|]{1,24})/gi)
      || firstMoney(/Amount Charged[\s\S]{0,120}?\n([^\n]*\d[^\n]*)/gi)
      || money(full);
    if (!pick && !drop && !paid) return null;

    // 6. trip id, for dropping duplicates (a tip sends a second receipt for the same trip)
    const idm = new RegExp(`(?:xid|Trip ID:?\\s*\\|?\\s*|trips/|trip_uuid=|tips/trip/)(${UUID})`, "i").exec(flat);
    const from = pick ? pick.addr : "", to = drop ? drop.addr : "";
    const id = idm ? idm[1].toLowerCase() : `${start ? start.toISOString().slice(0, 16) : ""}|${placeOf(from)}`;

    return {
      id, sentAt: sent && !isNaN(sent) ? sent : null,
      start, end, mins: Math.max(0, mins), a: null, b: null,
      from: placeOf(from), to: placeOf(to), wait: 0, surge: 1,
      airport: AIRPORT_RE.test(from + " " + to),
      miles: Math.round(miles * 100) / 100,
      fare: paid ? paid.amount : 0, currency: paid ? paid.currency : "USD",
      product: cleanProduct(product), city: cityOf(from || to),
      status: canceled ? "canceled" : "completed"
    };
  }

  /* Many receipts -> trips. Keeps the newest email per trip (a tip updates the total). */
  function mergeTrips(list) {
    const by = new Map();
    for (const t of list) {
      if (!t || !t.start || isNaN(t.start)) continue;
      const old = by.get(t.id);
      if (!old || (t.sentAt && old.sentAt && t.sentAt > old.sentAt)) by.set(t.id, t);
    }
    return [...by.values()].map(t => { const { id, sentAt, ...rest } = t; return rest; }).sort((x, y) => x.start - y.start);
  }

  /* ---------- MIME (for .eml and .mbox) ---------- */
  const latin1Bytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  function decodeBytes(bytes, charset) {
    try { return new TextDecoder((charset || "utf-8").toLowerCase().replace(/^(us-ascii|ascii)$/, "utf-8")).decode(bytes); }
    catch { return new TextDecoder("utf-8").decode(bytes); }
  }
  function b64Bytes(s) {
    s = s.replace(/[^A-Za-z0-9+/=_-]/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    return latin1Bytes(atob(s));
  }
  function qpBytes(s) {
    s = s.replace(/=\r?\n/g, "");
    const out = [];
    const enc = new TextEncoder();
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "=" && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { out.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
      else { const code = s.charCodeAt(i); if (code < 128) out.push(code); else out.push(...enc.encode(c)); }
    }
    return new Uint8Array(out);
  }
  function decodeWords(s) {
    return s.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=(\s+(?==\?))?/gi, (_, cs, enc, txt) =>
      decodeBytes(/b/i.test(enc) ? b64Bytes(txt) : qpBytes(txt.replace(/_/g, " ")), cs));
  }
  function parseHeaders(block) {
    const h = {};
    block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/).forEach(l => { const i = l.indexOf(":"); if (i > 0) { const k = l.slice(0, i).trim().toLowerCase(); if (!(k in h)) h[k] = l.slice(i + 1).trim(); } });
    return h;
  }
  const param = (v, name) => { const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|[^;\\s]+)`, "i").exec(v || ""); return m ? (m[2] ?? m[1]) : null; };
  /* Find the html and text bodies in a raw MIME message (string, read as UTF-8). */
  function mimeBodies(raw, out = { html: "", text: "" }, depth = 0) {
    const cut = raw.search(/\r?\n\r?\n/);
    const head = parseHeaders(cut < 0 ? raw : raw.slice(0, cut)), body = cut < 0 ? "" : raw.slice(cut).replace(/^\r?\n\r?\n/, "");
    const ct = head["content-type"] || "text/plain", type = ct.split(";")[0].trim().toLowerCase();
    if (type.startsWith("multipart/") && depth < 8) {
      const b = param(ct, "boundary"); if (!b) return out;
      const parts = body.split(new RegExp(`\\r?\\n?--${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?\\s*\\r?\\n`));
      parts.slice(1).forEach(p => mimeBodies(p, out, depth + 1));
      return out;
    }
    if (type !== "text/html" && type !== "text/plain") return out;
    const te = (head["content-transfer-encoding"] || "").toLowerCase(), cs = param(ct, "charset");
    const text = te === "base64" ? decodeBytes(b64Bytes(body), cs) : te === "quoted-printable" ? decodeBytes(qpBytes(body), cs) : body;
    if (type === "text/html" && !out.html) out.html = text;
    if (type === "text/plain" && !out.text) out.text = text;
    return out;
  }
  function fromEml(raw) {
    const cut = raw.search(/\r?\n\r?\n/);
    const head = parseHeaders(cut < 0 ? raw : raw.slice(0, cut));
    if (!/uber\.com/i.test(head.from || "")) return null;
    const { html, text } = mimeBodies(raw);
    return parseReceipt({ subject: decodeWords(head.subject || ""), html, text, sentAt: head.date ? new Date(head.date) : null });
  }
  /* Split an mbox file's text into messages. Feed it chunks; it calls back once per message. */
  function mboxSplitter(onMessage) {
    let buf = "";
    const SEP = /\r?\nFrom [^\r\n]*\r?\n/g;
    return {
      push(chunk) {
        buf += chunk;
        let last = 0, m; SEP.lastIndex = 0;
        while ((m = SEP.exec(buf))) { emit(buf.slice(last, m.index)); last = m.index + m[0].length; }
        buf = buf.slice(last);
      },
      end() { emit(buf); buf = ""; }
    };
    function emit(msg) {
      msg = msg.replace(/^From [^\r\n]*\r?\n/, "");
      // cheap check before full parsing: only Uber mail is worth decoding
      if (/^from:[^\n]*uber\.com/im.test(msg.slice(0, 8000))) onMessage(msg.replace(/^>(>*From )/gm, "$1"));
    }
  }

  /* ---------- Gmail API message (format=full) ---------- */
  function fromGmailMessage(msg, attachmentText = {}) {
    const hs = {}; (msg.payload && msg.payload.headers || []).forEach(h => { const k = h.name.toLowerCase(); if (!(k in hs)) hs[k] = h.value; });
    const out = { html: "", text: "" };
    (function walk(p) {
      if (!p) return;
      const type = (p.mimeType || "").toLowerCase();
      if (type === "text/html" || type === "text/plain") {
        const cs = param((p.headers || []).find(h => /content-type/i.test(h.name))?.value, "charset");
        const data = p.body && p.body.data ? decodeBytes(b64Bytes(p.body.data), cs) : attachmentText[p.body && p.body.attachmentId] || "";
        if (type === "text/html" && !out.html) out.html = data;
        if (type === "text/plain" && !out.text) out.text = data;
      }
      (p.parts || []).forEach(walk);
    })(msg.payload);
    const sentAt = msg.internalDate ? new Date(+msg.internalDate) : hs.date ? new Date(hs.date) : null;
    return parseReceipt({ subject: hs.subject || "", html: out.html, text: out.text, sentAt });
  }
  /* Body parts too big to ship inline come as attachment ids; the caller fetches these. */
  function pendingBodyParts(msg) {
    const ids = [];
    (function walk(p) { if (!p) return; if (/^text\/(html|plain)$/i.test(p.mimeType || "") && p.body && !p.body.data && p.body.attachmentId) ids.push(p.body.attachmentId); (p.parts || []).forEach(walk); })(msg.payload);
    return ids;
  }

  const api = { GMAIL_QUERY, parseReceipt, mergeTrips, fromEml, mboxSplitter, fromGmailMessage, pendingBodyParts, htmlToLines, textToLines, money, cityOf, b64Bytes, decodeBytes };
  if (typeof module === "object" && module.exports) module.exports = api; else root.RearviewReceipts = api;
})(typeof self !== "undefined" ? self : this);
