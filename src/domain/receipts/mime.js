/* Strictly linear O(N) HTML/text sanitizer, MIME decoder, and streaming SKIP_MODE mbox splitter.
 * Zero RegExp lookbehinds. Zero O(N^2) ReDoS patterns. Preserves 4-byte UTF-8 emojis. */

import { isUberFrom } from "./sender.js";

const MAX_BODY_CHARS = 512 * 1024;
const MAX_MIME_DEPTH = 8;
const MAX_MBOX_HEADER_CHARS = 128 * 1024;
const MAX_MBOX_MSG_CHARS = 2 * 1024 * 1024;

const ENT = Object.freeze({
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  nbsp: " ", thinsp: " ", ensp: " ", emsp: " ", hairsp: " ",
  bull: "\u2022", middot: "\u00B7", rsaquo: "\u203A", lsaquo: "\u2039",
  raquo: "\u00BB", laquo: "\u00AB",
  euro: "\u20AC", pound: "\u00A3", yen: "\u00A5", cent: "\u00A2", curren: "\u00A4",
  copy: "\u00A9", reg: "\u00AE", trade: "\u2122",
  ndash: "\u2013", mdash: "\u2014",
  rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201D", ldquo: "\u201C",
  hellip: "\u2026",
  zwnj: "", zwj: "", shy: "", lrm: "", rlm: "",
  aacute: "\u00E1", agrave: "\u00E0", acirc: "\u00E2", atilde: "\u00E3", auml: "\u00E4", aring: "\u00E5", aelig: "\u00E6",
  ccedil: "\u00E7",
  eacute: "\u00E9", egrave: "\u00E8", ecirc: "\u00EA", euml: "\u00EB",
  iacute: "\u00ED", igrave: "\u00EC", icirc: "\u00EE", iuml: "\u00EF",
  ntilde: "\u00F1",
  oacute: "\u00F3", ograve: "\u00F2", ocirc: "\u00F4", otilde: "\u00F5", ouml: "\u00F6", oslash: "\u00F8",
  uacute: "\u00FA", ugrave: "\u00F9", ucirc: "\u00FB", uuml: "\u00FC",
  yacute: "\u00FD", yuml: "\u00FF", szlig: "\u00DF"
});

const ENT_UPPER = Object.freeze({
  Aacute: "\u00C1", Agrave: "\u00C0", Acirc: "\u00C2", Atilde: "\u00C3", Auml: "\u00C4", Aring: "\u00C5", AElig: "\u00C6",
  Ccedil: "\u00C7",
  Eacute: "\u00C9", Egrave: "\u00C8", Ecirc: "\u00CA", Euml: "\u00CB",
  Iacute: "\u00CD", Igrave: "\u00CC", Icirc: "\u00CE", Iuml: "\u00CF",
  Ntilde: "\u00D1",
  Oacute: "\u00D3", Ograve: "\u00D2", Ocirc: "\u00D4", Otilde: "\u00D5", Ouml: "\u00D6", Oslash: "\u00D8",
  Uacute: "\u00DA", Ugrave: "\u00D9", Ucirc: "\u00DB", Uuml: "\u00DC",
  Yacute: "\u00DD"
});

const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

function isControlCodePoint(n) {
  return (
    (n >= 0x00 && n <= 0x08) ||
    n === 0x0b || n === 0x0c ||
    (n >= 0x0e && n <= 0x1f) ||
    (n >= 0x7f && n <= 0x9f) ||
    (n >= 0xd800 && n <= 0xdfff) ||
    n > 0x10ffff
  );
}

export function decodeEntities(s) {
  if (!s) return "";
  const decoded = String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,12});/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X"
        ? parseInt(e.slice(2), 16)
        : parseInt(e.slice(1), 10);
      if (!Number.isFinite(n) || n < 0 || isControlCodePoint(n)) return "";
      try {
        return String.fromCodePoint(n);
      } catch {
        return "";
      }
    }
    if (Object.prototype.hasOwnProperty.call(ENT_UPPER, e)) return ENT_UPPER[e];
    const low = e.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENT, low) ? ENT[low] : m;
  });
  return decoded.replace(CTRL_RE, "");
}

/**
 * Strictly O(N) removal of delimited regions (e.g. HTML comments).
 */
function stripDelimited(s, open, close) {
  let pos = s.indexOf(open);
  if (pos < 0) return s;
  let out = "";
  let cursor = 0;
  while (pos >= 0) {
    out += s.slice(cursor, pos);
    const end = s.indexOf(close, pos + open.length);
    if (end < 0) {
      // Unclosed delimiter: drop remainder in O(1) without backtracking.
      return out;
    }
    cursor = end + close.length;
    pos = s.indexOf(open, cursor);
  }
  out += s.slice(cursor);
  return out;
}

const IGNORED_BLOCKS = ["head", "style", "script", "title", "noscript", "svg"];

/**
 * Strictly O(N) removal of <head>, <style>, <script>, <title>, <noscript>, <svg> blocks.
 */
function stripIgnoredTagBlocks(s) {
  let low = s.toLowerCase();
  let cur = s;
  for (let t = 0; t < IGNORED_BLOCKS.length; t++) {
    const tag = IGNORED_BLOCKS[t];
    const openTok = `<${tag}`;
    const closeTok = `</${tag}`;
    let idx = low.indexOf(openTok);
    if (idx < 0) continue;

    let out = "";
    let cursor = 0;
    while (idx >= 0) {
      const afterIdx = idx + openTok.length;
      const nextCh = afterIdx < low.length ? low.charCodeAt(afterIdx) : 0;
      // Ensure tag boundary (space, >, /, \t, \n, \r) so <header> is not treated as <head>.
      const isBoundary =
        nextCh === 62 || nextCh === 47 || nextCh === 32 ||
        nextCh === 9 || nextCh === 10 || nextCh === 13;
      if (!isBoundary) {
        idx = low.indexOf(openTok, afterIdx);
        continue;
      }

      out += cur.slice(cursor, idx);
      const closeStart = low.indexOf(closeTok, afterIdx);
      if (closeStart < 0) {
        cursor = cur.length;
        break;
      }
      const closeEnd = low.indexOf(">", closeStart + closeTok.length);
      if (closeEnd < 0) {
        cursor = cur.length;
        break;
      }
      cursor = closeEnd + 1;
      idx = low.indexOf(openTok, cursor);
    }
    out += cur.slice(cursor);
    cur = out;
    low = cur.toLowerCase();
  }
  return cur;
}

const CELL_SEP = "\uE000";
const BLOCK_TAGS = new Set([
  "br", "tr", "p", "div", "h1", "h2", "h3", "h4", "h5", "h6",
  "li", "table", "tbody", "thead", "tfoot", "ul", "ol", "center", "section", "article", "header", "footer"
]);

const INVISIBLE_STRIP_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u034F]/g;
const SPACE_NORM_RE = /[\u00A0\u2000-\u200A\u202F\u205F]/g;

function cellsToLines(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cells = [];
    for (let j = 0; j < r.length; j++) {
      const c = r[j]
        .replace(/\[\]\([^)]*\)/g, "")
        .replace(INVISIBLE_STRIP_RE, "")
        .replace(SPACE_NORM_RE, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (c) cells.push(c);
    }
    if (cells.length) out.push(cells.join(" | "));
  }
  return out;
}

/**
 * Strictly O(N) HTML-to-lines flattener with 512 KB input cap.
 */
export function htmlToLines(html) {
  if (!html) return [];
  let s = String(html);
  if (s.length > MAX_BODY_CHARS) s = s.slice(0, MAX_BODY_CHARS);
  if (s.includes(CELL_SEP)) s = s.split(CELL_SEP).join(" ");

  s = stripDelimited(s, "<!--", "-->");
  s = stripIgnoredTagBlocks(s);

  // Linear single-pass tag tokenizer.
  const parts = [];
  let cursor = 0;
  let lt = s.indexOf("<");
  while (lt >= 0) {
    if (lt > cursor) parts.push(s.slice(cursor, lt));
    const gt = s.indexOf(">", lt + 1);
    if (gt < 0) {
      cursor = s.length;
      break;
    }

    // Parse tag name linearly without regex.
    let p = lt + 1;
    while (p < gt && s.charCodeAt(p) <= 32) p++;
    let isClose = false;
    if (p < gt && s.charCodeAt(p) === 47) { // '/'
      isClose = true;
      p++;
      while (p < gt && s.charCodeAt(p) <= 32) p++;
    }
    const nameStart = p;
    while (p < gt) {
      const c = s.charCodeAt(p);
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57)) p++;
      else break;
    }
    const tag = s.slice(nameStart, p).toLowerCase();

    if (isClose && (tag === "td" || tag === "th")) {
      parts.push(CELL_SEP);
    } else if (BLOCK_TAGS.has(tag)) {
      parts.push("\n");
    }

    cursor = gt + 1;
    lt = s.indexOf("<", cursor);
  }
  if (cursor < s.length) parts.push(s.slice(cursor));

  const flat = decodeEntities(parts.join(""));
  const rawLines = flat.split("\n");
  const rows = new Array(rawLines.length);
  for (let i = 0; i < rawLines.length; i++) {
    rows[i] = rawLines[i].split(CELL_SEP);
  }
  return cellsToLines(rows);
}

export function textToLines(text) {
  if (!text) return [];
  let s = String(text);
  if (s.length > MAX_BODY_CHARS) s = s.slice(0, MAX_BODY_CHARS);
  s = s.replace(CTRL_RE, "");
  const lines = s.split(/\r?\n/);
  const rows = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    rows[i] = lines[i].split("|");
  }
  return cellsToLines(rows);
}

export function latin1Bytes(s) {
  const str = String(s || "");
  const b = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 0xff;
  return b;
}

const DECODER_CACHE = new Map();

// WHATWG Windows-1252 mapping for 0x80..0x9F (guarantees identical decoding in Node ICU and browsers).
const WIN1252_80_9F = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178
];

function decodeWin1252(bytes) {
  const len = bytes.length;
  const chunks = [];
  const codes = new Array(Math.min(len, 4096));
  for (let offset = 0; offset < len; offset += 4096) {
    const end = Math.min(len, offset + 4096);
    const n = end - offset;
    for (let i = 0; i < n; i++) {
      const b = bytes[offset + i];
      codes[i] = b >= 0x80 && b <= 0x9f ? WIN1252_80_9F[b - 0x80] : b;
    }
    chunks.push(String.fromCharCode(...(n === codes.length ? codes : codes.slice(0, n))));
  }
  return chunks.join("");
}

export function decodeBytes(bytes, charset) {
  const raw = String(charset || "utf-8").trim().replace(/^["']|["']$/g, "").toLowerCase();
  const norm = !raw || raw === "us-ascii" || raw === "ascii" || raw === "utf8"
    ? "utf-8"
    : raw === "latin1" || raw === "iso-8859-1" || raw === "cp1252" || raw === "windows-1252"
      ? "windows-1252"
      : raw;

  if (norm === "windows-1252") {
    return decodeWin1252(bytes);
  }

  let dec = DECODER_CACHE.get(norm);
  if (!dec) {
    try {
      dec = new TextDecoder(norm);
    } catch {
      dec = DECODER_CACHE.get("utf-8") || new TextDecoder("utf-8");
      DECODER_CACHE.set("utf-8", dec);
    }
    DECODER_CACHE.set(norm, dec);
  }
  return dec.decode(bytes);
}

// Fast pure-JS lookup table for base64 (standard + URL-safe), guaranteed never to throw.
const B64_LUT = new Int8Array(128).fill(-1);
for (let i = 0; i < 26; i++) {
  B64_LUT[65 + i] = i;       // A-Z
  B64_LUT[97 + i] = 26 + i;  // a-z
}
for (let i = 0; i < 10; i++) {
  B64_LUT[48 + i] = 52 + i;  // 0-9
}
B64_LUT[43] = 62; // '+'
B64_LUT[45] = 62; // '-' (URL-safe)
B64_LUT[47] = 63; // '/'
B64_LUT[95] = 63; // '_' (URL-safe)

export function b64Bytes(s) {
  if (!s || typeof s !== "string") return new Uint8Array(0);
  const len = s.length;
  const out = new Uint8Array(Math.ceil((len * 3) / 4));
  let outIdx = 0;
  let acc = 0;
  let bits = 0;

  for (let i = 0; i < len; i++) {
    const code = s.charCodeAt(i);
    if (code === 61) break; // '=' padding ends stream
    if (code >= 128) continue;
    const val = B64_LUT[code];
    if (val < 0) continue;
    acc = (acc << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIdx++] = (acc >>> bits) & 0xff;
    }
  }
  return out.subarray(0, outIdx);
}

const HEX_LUT = new Int8Array(128).fill(-1);
for (let i = 0; i < 10; i++) HEX_LUT[48 + i] = i;
for (let i = 0; i < 6; i++) {
  HEX_LUT[65 + i] = 10 + i;
  HEX_LUT[97 + i] = 10 + i;
}
const UTF8_ENC = new TextEncoder();

/**
 * Fast Uint8Array quoted-printable decoder.
 * Handles RFC 2045 soft line breaks with optional trailing spaces/tabs (=[ \t]*\r?\n)
 * and preserves multi-byte UTF-8 characters including 4-byte surrogate-pair emojis.
 */
export function qpBytes(s) {
  if (!s || typeof s !== "string") return new Uint8Array(0);
  const len = s.length;
  let eq = s.indexOf("=");
  if (eq < 0) return UTF8_ENC.encode(s);

  let buf = new Uint8Array(len + 64);
  let out = 0;
  let pos = 0;

  const ensure = need => {
    if (out + need <= buf.length) return;
    const next = new Uint8Array(Math.max(buf.length * 2, out + need + 64));
    next.set(buf.subarray(0, out));
    buf = next;
  };

  while (pos < len) {
    const end = eq < 0 ? len : eq;
    if (end > pos) {
      const span = end - pos;
      ensure(span * 3);
      // Fast C++ SIMD UTF-8 encode for literal runs between '=' markers.
      const { written } = UTF8_ENC.encodeInto(s.slice(pos, end), buf.subarray(out));
      out += written;
      pos = end;
    }
    if (eq < 0) break;

    // Handle '=' at pos
    let j = pos + 1;
    while (j < len && (s.charCodeAt(j) === 32 || s.charCodeAt(j) === 9)) j++;
    if (j < len && (s.charCodeAt(j) === 13 || s.charCodeAt(j) === 10)) {
      if (s.charCodeAt(j) === 13 && j + 1 < len && s.charCodeAt(j + 1) === 10) j++;
      pos = j + 1;
    } else if (pos + 2 < len) {
      const c1 = s.charCodeAt(pos + 1);
      const c2 = s.charCodeAt(pos + 2);
      const hi = c1 < 128 ? HEX_LUT[c1] : -1;
      const lo = c2 < 128 ? HEX_LUT[c2] : -1;
      if (hi >= 0 && lo >= 0) {
        ensure(1);
        buf[out++] = (hi << 4) | lo;
        pos += 3;
      } else {
        ensure(1);
        buf[out++] = 61;
        pos += 1;
      }
    } else {
      ensure(1);
      buf[out++] = 61;
      pos += 1;
    }

    eq = s.indexOf("=", pos);
  }

  return buf.subarray(0, out);
}

export function decodeWords(s) {
  if (!s || typeof s !== "string") return "";
  return s.replace(
    /=\?([^?\s]+)\?([BQ])\?([^?]*)\?=(\s+(?==\?))?/gi,
    (_, cs, enc, txt) => {
      const bytes = enc.toLowerCase() === "b"
        ? b64Bytes(txt)
        : qpBytes(txt.replace(/_/g, " "));
      return decodeBytes(bytes, cs);
    }
  );
}

/**
 * Parse RFC 5322 header block into a null-prototype map plus `allFrom` and `allAuthResults`.
 */
export function parseHeaders(block) {
  const h = Object.create(null);
  h.allFrom = [];
  h.allAuthResults = [];
  if (!block || typeof block !== "string") return h;

  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  const lines = unfolded.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const colon = l.indexOf(":");
    if (colon <= 0) continue;
    const k = l.slice(0, colon).trim().toLowerCase();
    if (!k || k === "allfrom" || k === "allauthresults") continue;
    const v = l.slice(colon + 1).trim();
    if (k === "from") h.allFrom.push(v);
    if (k === "authentication-results" || k === "arc-authentication-results") {
      h.allAuthResults.push(v);
    }
    if (h[k] === undefined) h[k] = v;
  }
  return h;
}

export function headerParam(val, name) {
  if (!val) return null;
  const re = new RegExp(`(?:^|;|\\s)${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i");
  const m = re.exec(val);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
}

function findHeaderBodySplit(raw) {
  const crlf = raw.indexOf("\r\n\r\n");
  const lf = raw.indexOf("\n\n");
  if (crlf >= 0 && (lf < 0 || crlf < lf)) return { cut: crlf, sepLen: 4 };
  if (lf >= 0) return { cut: lf, sepLen: 2 };
  return { cut: -1, sepLen: 0 };
}

/**
 * Extract HTML and plain-text bodies from raw MIME message.
 * Linear boundary scanner handles EOF `--boundary--` without trailing newline and caps recursion at depth 8.
 */
export function mimeBodies(raw, out = { html: "", text: "" }, depth = 0) {
  if (!raw || typeof raw !== "string" || depth > MAX_MIME_DEPTH) return out;
  const { cut, sepLen } = findHeaderBodySplit(raw);
  const headBlock = cut < 0 ? raw : raw.slice(0, cut);
  const body = cut < 0 ? "" : raw.slice(cut + sepLen);
  const head = parseHeaders(headBlock);
  const ct = head["content-type"] || "text/plain";
  const type = ct.split(";")[0].trim().toLowerCase();

  if (type.startsWith("multipart/")) {
    if (depth >= MAX_MIME_DEPTH) return out;
    const boundary = headerParam(ct, "boundary");
    if (!boundary) return out;

    const marker = `--${boundary}`;
    const mLen = marker.length;
    let pos = body.indexOf(marker);
    while (pos >= 0) {
      // Ensure marker starts at beginning of body or immediately after a newline.
      if (pos > 0 && body.charCodeAt(pos - 1) !== 10 && body.charCodeAt(pos - 1) !== 13) {
        pos = body.indexOf(marker, pos + 1);
        continue;
      }

      const after = pos + mLen;
      // Closing boundary `--boundary--` (even at EOF with no trailing newline).
      if (body.charCodeAt(after) === 45 && body.charCodeAt(after + 1) === 45) {
        break;
      }

      // Skip optional trailing spaces and line break after opening boundary.
      let partStart = after;
      while (partStart < body.length && (body.charCodeAt(partStart) === 32 || body.charCodeAt(partStart) === 9)) {
        partStart++;
      }
      if (body.charCodeAt(partStart) === 13 && body.charCodeAt(partStart + 1) === 10) partStart += 2;
      else if (body.charCodeAt(partStart) === 10 || body.charCodeAt(partStart) === 13) partStart += 1;

      // Locate next boundary occurrence.
      let nextPos = body.indexOf(marker, partStart);
      while (nextPos >= 0 && nextPos > 0 && body.charCodeAt(nextPos - 1) !== 10 && body.charCodeAt(nextPos - 1) !== 13) {
        nextPos = body.indexOf(marker, nextPos + 1);
      }

      let partEnd = nextPos < 0 ? body.length : nextPos;
      if (partEnd > partStart && body.charCodeAt(partEnd - 1) === 10) partEnd--;
      if (partEnd > partStart && body.charCodeAt(partEnd - 1) === 13) partEnd--;

      if (partEnd > partStart) {
        mimeBodies(body.slice(partStart, partEnd), out, depth + 1);
        if (out.html && out.text) return out;
      }

      pos = nextPos;
    }
    return out;
  }

  if (type !== "text/html" && type !== "text/plain") return out;
  if (type === "text/html" && out.html) return out;
  if (type === "text/plain" && out.text) return out;

  const te = (head["content-transfer-encoding"] || "").trim().toLowerCase();
  const cs = headerParam(ct, "charset");
  const cappedBody = body.length > MAX_BODY_CHARS * 2 ? body.slice(0, MAX_BODY_CHARS * 2) : body;

  let text;
  if (te === "base64") {
    text = decodeBytes(b64Bytes(cappedBody), cs);
  } else if (te === "quoted-printable") {
    text = decodeBytes(qpBytes(cappedBody), cs);
  } else {
    text = cs && !/^utf-?8$/i.test(cs) ? decodeBytes(latin1Bytes(cappedBody), cs) : cappedBody;
  }

  if (text.length > MAX_BODY_CHARS) text = text.slice(0, MAX_BODY_CHARS);
  if (type === "text/html" && !out.html) out.html = text;
  if (type === "text/plain" && !out.text) out.text = text;
  return out;
}

const MBOX_ENVELOPE_RE = /^From \S+ .*\d{4}/;
const UNESCAPE_FROM_RE = /^>(>*From )/;

/**
 * Strictly O(N) streaming mbox splitter with SKIP_MODE.
 * Unfolds full headers up to the header/body blank line before deciding whether to collect
 * or skip, keeping O(1) memory on non-Uber messages of arbitrary size.
 */
export function mboxSplitter(onMessage, opts = {}) {
  const maxBytes = typeof opts.maxBytes === "number" && opts.maxBytes > 0
    ? opts.maxBytes
    : MAX_MBOX_MSG_CHARS;
  const matchFrom = typeof opts.matchFrom === "function" ? opts.matchFrom : isUberFrom;

  const IDLE = 0;
  const HEADER_MODE = 1;
  const COLLECT_MODE = 2;
  const SKIP_MODE = 3;

  let mode = IDLE;
  let remainder = "";
  let headerLines = [];
  let headerBytes = 0;
  let bodyLines = [];
  let bodyBytes = 0;

  function flushCollected() {
    if (mode === COLLECT_MODE && (headerLines.length || bodyLines.length)) {
      const msg = headerLines.join("\n") + "\n\n" + bodyLines.join("\n");
      onMessage(msg);
    }
    headerLines = [];
    headerBytes = 0;
    bodyLines = [];
    bodyBytes = 0;
  }

  function decideAfterHeaders() {
    const headBlock = headerLines.join("\n");
    const parsed = parseHeaders(headBlock);
    const keep = parsed.allFrom.length === 1 && matchFrom(parsed.allFrom[0]);
    if (keep) {
      mode = COLLECT_MODE;
      bodyLines = [];
      bodyBytes = 0;
    } else {
      headerLines = [];
      headerBytes = 0;
      mode = SKIP_MODE;
    }
  }

  function processLine(rawLine) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

    if (MBOX_ENVELOPE_RE.test(line)) {
      flushCollected();
      mode = HEADER_MODE;
      return;
    }

    if (mode === IDLE) {
      // Support inputs that begin directly with RFC 5322 headers without a leading From envelope.
      if (/^[A-Za-z][A-Za-z0-9-]*:\s/.test(line)) {
        mode = HEADER_MODE;
      } else {
        return;
      }
    }

    if (mode === SKIP_MODE) {
      return;
    }

    if (mode === HEADER_MODE) {
      if (line === "") {
        decideAfterHeaders();
        return;
      }
      if (headerBytes + line.length <= MAX_MBOX_HEADER_CHARS) {
        headerLines.push(line);
        headerBytes += line.length + 1;
      } else {
        // Runaway malformed header block: discard and skip until next envelope.
        headerLines = [];
        headerBytes = 0;
        mode = SKIP_MODE;
      }
      return;
    }

    if (mode === COLLECT_MODE) {
      if (bodyBytes < maxBytes) {
        const unescaped = line.charCodeAt(0) === 62 ? line.replace(UNESCAPE_FROM_RE, "$1") : line;
        bodyLines.push(unescaped);
        bodyBytes += unescaped.length + 1;
      }
    }
  }

  return {
    push(chunk) {
      if (!chunk) return;
      const data = remainder + String(chunk);
      let lineStart = 0;
      let nl = data.indexOf("\n");

      while (nl >= 0) {
        processLine(data.slice(lineStart, nl));
        lineStart = nl + 1;

        // Fast-path skip inside large SKIP_MODE chunks: jump straight to next "\nFrom ".
        if (mode === SKIP_MODE) {
          const nextFrom = data.indexOf("\nFrom ", lineStart > 0 ? lineStart - 1 : 0);
          if (nextFrom < 0) {
            // Keep only the trailing partial line in case "From " is split across chunks.
            const lastNl = data.lastIndexOf("\n");
            lineStart = lastNl >= lineStart ? lastNl + 1 : lineStart;
            break;
          }
          lineStart = nextFrom + 1;
        }

        nl = data.indexOf("\n", lineStart);
      }

      remainder = data.slice(lineStart);
      // Cap remainder in SKIP_MODE if a single base64/binary line has no newlines.
      if (mode === SKIP_MODE && remainder.length > 4096) {
        remainder = remainder.slice(-256);
      }
    },

    end() {
      if (remainder.length > 0) {
        processLine(remainder);
        remainder = "";
      }
      if (mode === HEADER_MODE && headerLines.length > 0) {
        decideAfterHeaders();
      }
      flushCollected();
      mode = IDLE;
    }
  };
}
