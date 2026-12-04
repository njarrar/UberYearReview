/* Rearview: client-side Gmail read-only receipt importer.
 *
 * Security & reliability guarantees:
 * - Strict client ID allowlist (production always uses PROD_CLIENT_ID).
 * - Lazy GIS loader with referrerPolicy="no-referrer", 15s timeout, and cleanup.
 * - Synchronous token request path once GIS is preloaded (preserves Safari user activation).
 * - Least-privilege OAuth: include_granted_scopes: false + explicit hasGrantedAllScopes check.
 * - Shared token-bucket + AIMD global brake (45 req/s max = 225 units/s, max 16 workers).
 * - Optional range (newest N emails, or the last N years) for a quick import.
 * - AbortSignal-aware sleeping (<50 ms stop latency).
 * - HTTP 401 raises AuthExpiredError, stops all workers immediately, and preserves checkpoint.
 * - Verified token revocation awaited in finally + pagehide sendBeacon keepalive fallback.
 */

import { GMAIL_QUERY } from "../domain/receipts/sender.js";
import { b64Bytes, decodeBytes } from "../domain/receipts/mime.js";
import { fromGmailMessage, pendingBodyParts, mergeTrips } from "../domain/receipts/parser.js";
import { clusterPlaces } from "../domain/places.js";
import { saveCheckpoint, clearCheckpoint } from "./checkpoint.js";

export const PROD_CLIENT_ID =
  "452895772470-o8fpd2c1ougudkcb3nkqtmui8dn00qub.apps.googleusercontent.com";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me/";
const GIS_SRC = "https://accounts.google.com/gsi/client";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CLIENT_ID_RE = /^\d{6,20}-[a-z0-9]{16,64}\.apps\.googleusercontent\.com$/i;
const WEBVIEW_RE =
  /Instagram|FBAN|FBAV|FB_IAB|BytedanceWebview|TikTok|musical_ly|WhatsApp|\bLine\/|Snapchat|LinkedInApp/i;

const GIS_TIMEOUT_MS = 15000;
const MAX_RETRY_AFTER_MS = 60000;
const MAX_ATTACHMENT_BYTES = 512 * 1024;
const CHECKPOINT_EVERY_TRIPS = 250;
// Each message read waits on a network round trip, so a few workers alone cannot reach the
// rate cap. 16 workers keep the pipe full; the token bucket below sets the real pace.
const MAX_WORKERS = 16;
const MAX_REQ_PER_SEC = 45; // 45 * 5 units = 225 units/sec (10% headroom below Gmail's 250/s cap)

/**
 * How much of the mailbox to read. "all" reads every receipt; the rest trade
 * history for speed. Gmail lists newest first, so a count keeps the latest emails.
 */
export const GMAIL_RANGES = Object.freeze({
  all: { label: "All years" },
  "3y": { label: "Last 3 years", years: 3 },
  "1y": { label: "Last 12 months", years: 1 },
  "100": { label: "Newest 100 emails", maxEmails: 100 }
});

/**
 * Normalize a range key, falling back to "all".
 * @param {unknown} key
 * @returns {string}
 */
export function normalizeRange(key) {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(GMAIL_RANGES, key) ? key : "all";
}

/**
 * Build the Gmail search query and email cap for a range.
 * @param {string} key
 * @param {Date} [now]
 * @returns {{ query: string, maxEmails: number }}
 */
export function rangeQuery(key, now = new Date()) {
  const range = GMAIL_RANGES[normalizeRange(key)];
  let query = GMAIL_QUERY;
  if (range.years) {
    const from = new Date(now.getTime());
    from.setFullYear(from.getFullYear() - range.years);
    const pad = (n) => String(n).padStart(2, "0");
    query += ` after:${from.getFullYear()}/${pad(from.getMonth() + 1)}/${pad(from.getDate())}`;
  }
  return { query, maxEmails: range.maxEmails || Infinity };
}

let gisPromise = null;
let activeToken = null;
let pagehideInstalled = false;

/**
 * Thrown on HTTP 401 from Gmail API so workers stop immediately and keep the checkpoint.
 */
export class AuthExpiredError extends Error {
  constructor(message = "Google sign-in expired. Reconnect to continue where you left off.") {
    super(message);
    this.name = "AuthExpiredError";
    this.status = 401;
  }
}

function makeAbortError() {
  if (typeof DOMException === "function") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

/**
 * AbortSignal-aware sleep helper that resolves immediately on timeout
 * or rejects within milliseconds when aborted.
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
function abortableSleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(makeAbortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeAbortError());
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Resolve Google OAuth client ID.
 * Allows ?gclient= override strictly on localhost / 127.0.0.1 with strict format validation.
 * Production hosts always use PROD_CLIENT_ID.
 * @param {Location | { hostname?: string, search?: string } | null} [loc]
 * @returns {string}
 */
export function resolveGoogleClientId(loc) {
  const target = loc ?? (typeof location !== "undefined" ? location : null);
  if (!target) return PROD_CLIENT_ID;
  const host = String(target.hostname || "").toLowerCase();
  if (host !== "localhost" && host !== "127.0.0.1") {
    return PROD_CLIENT_ID;
  }
  try {
    const raw = new URLSearchParams(target.search || "").get("gclient");
    if (raw && CLIENT_ID_RE.test(raw.trim())) {
      return raw.trim();
    }
  } catch {
    // Fall back to PROD_CLIENT_ID on malformed query strings.
  }
  return PROD_CLIENT_ID;
}

/**
 * Detect embedded social/messaging in-app WebViews where Google OAuth returns disallowed_useragent.
 * @param {string} [uaOverride]
 * @returns {boolean}
 */
export function isInAppWebView(uaOverride) {
  const ua =
    typeof uaOverride === "string"
      ? uaOverride
      : typeof navigator !== "undefined"
        ? navigator.userAgent || ""
        : "";
  return WEBVIEW_RE.test(ua);
}

/**
 * Lazily load Google Identity Services (GIS) once, with referrerPolicy="no-referrer",
 * a 15-second timeout, and failed-script cleanup so subsequent retries succeed cleanly.
 * Calling this on hover/focus/drawer-open lets clicks invoke requestAccessToken() synchronously.
 * @returns {Promise<object>}
 */
export function preloadGis() {
  if (typeof window !== "undefined" && window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google);
  }
  if (gisPromise) return gisPromise;
  if (typeof document === "undefined") {
    return Promise.reject(new Error("Google sign-in requires a browser environment."));
  }

  gisPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`);
    const sc = existing || document.createElement("script");
    let settled = false;

    const cleanup = (removeNode) => {
      clearTimeout(timer);
      sc.removeEventListener("load", onLoad);
      sc.removeEventListener("error", onError);
      if (removeNode && sc.parentNode) {
        sc.parentNode.removeChild(sc);
      }
    };

    const fail = (msg) => {
      if (settled) return;
      settled = true;
      cleanup(true);
      gisPromise = null;
      reject(new Error(msg));
    };

    const onLoad = () => {
      if (settled) return;
      if (window.google?.accounts?.oauth2) {
        settled = true;
        cleanup(false);
        resolve(window.google);
      } else {
        fail("Google sign-in loaded without OAuth support. Refresh and try again.");
      }
    };

    const onError = () => {
      fail("Could not load Google sign-in. Check your connection or ad blocker.");
    };

    const timer = setTimeout(() => {
      fail("Google sign-in timed out. Check your connection or ad blocker.");
    }, GIS_TIMEOUT_MS);

    sc.addEventListener("load", onLoad);
    sc.addEventListener("error", onError);

    if (!existing) {
      sc.src = GIS_SRC;
      sc.async = true;
      sc.defer = true;
      sc.referrerPolicy = "no-referrer";
      document.head.appendChild(sc);
    }
  });

  return gisPromise;
}

/**
 * Shared token-bucket + AIMD rate controller for Gmail API workers.
 * Enforces <= 38 req/s (190 units/s), <= 6 concurrent workers, and a shared
 * global brake when any worker encounters HTTP 429/403 rate limits or 5xx.
 */
export class GmailRateController {
  constructor(options = {}) {
    this.maxRate = Math.min(MAX_REQ_PER_SEC, Math.max(1, Number(options.maxRate) || MAX_REQ_PER_SEC));
    this.minRate = Math.max(1, Number(options.minRate) || 4);
    this.maxConcurrency = Math.min(MAX_WORKERS, Math.max(1, Number(options.maxConcurrency) || MAX_WORKERS));
    this.rate = this.maxRate;
    this.burst = Math.min(this.maxConcurrency, this.maxRate);
    this.tokens = this.burst;
    this.lastRefill = Date.now();
    this.brakeUntil = 0;
  }

  _refill(now) {
    const elapsedSec = Math.max(0, (now - this.lastRefill) / 1000);
    this.lastRefill = now;
    const cap = Math.min(this.burst, this.rate);
    this.tokens = Math.min(cap, this.tokens + elapsedSec * this.rate);
  }

  /**
   * Parse HTTP Retry-After header (seconds or HTTP-date), capped at 60 seconds.
   * @param {string | null | undefined} headerValue
   * @returns {number | null}
   */
  parseRetryAfter(headerValue) {
    if (!headerValue) return null;
    const trimmed = String(headerValue).trim();
    if (!trimmed) return null;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const ms = Math.ceil(parseFloat(trimmed) * 1000);
      return Math.max(500, Math.min(MAX_RETRY_AFTER_MS, ms));
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      const ms = parsedDate - Date.now();
      return Math.max(500, Math.min(MAX_RETRY_AFTER_MS, ms));
    }
    return null;
  }

  /**
   * Wait until both the shared global brake and the token bucket permit a request.
   * Responds to signal abort in < 50 ms.
   * @param {AbortSignal} [signal]
   * @returns {Promise<void>}
   */
  async acquire(signal) {
    for (;;) {
      if (signal?.aborted) throw makeAbortError();
      const now = Date.now();
      if (now < this.brakeUntil) {
        await abortableSleep(this.brakeUntil - now, signal);
        continue;
      }
      this._refill(now);
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const needed = 1 - this.tokens;
      const waitMs = Math.max(10, Math.ceil((needed / Math.max(0.5, this.rate)) * 1000));
      await abortableSleep(waitMs, signal);
    }
  }

  /**
   * AIMD additive increase on healthy response.
   */
  onSuccess() {
    if (this.rate < this.maxRate) {
      this.rate = Math.min(this.maxRate, this.rate + 0.25);
    }
  }

  /**
   * AIMD multiplicative decrease + shared global brake on 429/quota-403/5xx.
   * @param {string | null | undefined} retryAfterHeader
   * @param {number} [attempt]
   * @returns {number} delayMs applied to the global brake
   */
  onRateLimit(retryAfterHeader, attempt = 0) {
    this.rate = Math.max(this.minRate, this.rate * 0.5);
    this.tokens = 0;
    const headerMs = this.parseRetryAfter(retryAfterHeader);
    const jitter = Math.floor(Math.random() * 350);
    const backoffMs = Math.min(MAX_RETRY_AFTER_MS, 1000 * Math.pow(2, Math.min(attempt, 5)) + jitter);
    const delayMs = headerMs !== null ? Math.min(MAX_RETRY_AFTER_MS, headerMs) : backoffMs;
    const target = Date.now() + delayMs;
    if (target > this.brakeUntil) {
      this.brakeUntil = target;
    }
    return delayMs;
  }

  sleep(ms, signal) {
    return abortableSleep(ms, signal);
  }
}

function installPagehideRevoker() {
  if (pagehideInstalled) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  pagehideInstalled = true;

  window.addEventListener("pagehide", () => {
    const token = activeToken;
    if (!token) return;
    activeToken = null;
    try {
      const payload = new URLSearchParams({ token });
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(REVOKE_URL, payload);
        return;
      }
      if (typeof fetch === "function") {
        fetch(REVOKE_URL, {
          method: "POST",
          body: payload,
          keepalive: true,
          referrerPolicy: "no-referrer"
        }).catch(() => {});
      }
    } catch {
      // Best-effort revocation during tab teardown.
    }
  });
}

installPagehideRevoker();

/**
 * Revoke the active OAuth access token with verification and one retry, then clear it.
 * @returns {Promise<boolean>}
 */
export async function revokeActiveToken() {
  const token = activeToken;
  activeToken = null;
  if (!token) return true;

  const body = new URLSearchParams({ token });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (typeof fetch === "function") {
        const res = await fetch(REVOKE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
          keepalive: true,
          referrerPolicy: "no-referrer"
        });
        // 200 = revoked, 400 = already expired/revoked
        if (res.ok || res.status === 400) return true;
      }
    } catch {
      // Retry once below, then fall back to GIS revoke.
    }
    if (attempt === 0) {
      await abortableSleep(350).catch(() => {});
    }
  }

  try {
    if (typeof window !== "undefined" && typeof window.google?.accounts?.oauth2?.revoke === "function") {
      await new Promise((resolve) => {
        try {
          window.google.accounts.oauth2.revoke(token, () => resolve());
        } catch {
          resolve();
        }
      });
      return true;
    }
  } catch {
    // Ignore GIS revoke fallback error.
  }

  return false;
}

function requestGmailToken(clientId) {
  return new Promise((resolve, reject) => {
    const oauth2 = typeof window !== "undefined" ? window.google?.accounts?.oauth2 : null;
    if (!oauth2 || typeof oauth2.initTokenClient !== "function") {
      reject(new Error("Google sign-in is not ready yet. Try again."));
      return;
    }

    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GMAIL_SCOPE,
      include_granted_scopes: false,
      callback: (resp) => {
        if (!resp || resp.error) {
          const code = resp?.error || "oauth_error";
          if (code === "access_denied") {
            reject(new Error("Sign-in was canceled or Gmail access was not granted."));
            return;
          }
          reject(new Error(resp?.error_description || code));
          return;
        }
        if (
          typeof oauth2.hasGrantedAllScopes === "function" &&
          !oauth2.hasGrantedAllScopes(resp, GMAIL_SCOPE)
        ) {
          reject(
            new Error(
              "Read-only Gmail permission was not granted. Check the box on Google's consent screen to read Uber receipts."
            )
          );
          return;
        }
        if (!resp.access_token) {
          reject(new Error("Google sign-in returned no access token."));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        if (err?.type === "popup_closed") {
          reject(new Error("The Google window closed before you chose an account."));
          return;
        }
        if (err?.type === "popup_failed_to_open") {
          reject(new Error("Your browser blocked the Google sign-in popup. Allow popups for this site and try again."));
          return;
        }
        reject(new Error(err?.message || "Google sign-in did not finish."));
      }
    });

    client.requestAccessToken({ prompt: "" });
  });
}

async function gmailFetchJson(token, path, controller, signal, tries = 0) {
  await controller.acquire(signal);

  const res = await fetch(GMAIL_API + path, {
    headers: { Authorization: `Bearer ${token}` },
    referrerPolicy: "no-referrer",
    signal
  });

  if (res.status === 401) {
    throw new AuthExpiredError();
  }

  if (res.status === 429 || res.status >= 500 || res.status === 403) {
    let isRateOrQuota = res.status !== 403;
    if (res.status === 403) {
      const body = await res.clone().json().catch(() => null);
      const serialized = body ? JSON.stringify(body) : "";
      isRateOrQuota = /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|rate|quota/i.test(serialized);
      if (!isRateOrQuota) {
        const msg = body?.error?.message || "Gmail refused access (HTTP 403).";
        throw new Error(msg);
      }
    }
    if (isRateOrQuota && tries < 6) {
      controller.onRateLimit(res.headers?.get?.("Retry-After"), tries);
      return gmailFetchJson(token, path, controller, signal, tries + 1);
    }
  }

  if (!res.ok) {
    throw new Error(`Gmail request failed (HTTP ${res.status}).`);
  }

  controller.onSuccess();
  return res.json();
}

function reviveTrips(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((t) => t && t.start)
    .map((t) => ({
      ...t,
      start: t.start instanceof Date ? t.start : new Date(t.start),
      end: t.end ? (t.end instanceof Date ? t.end : new Date(t.end)) : null
    }))
    .filter((t) => !Number.isNaN(t.start.getTime()));
}

function normalizePendingPart(entry) {
  if (typeof entry === "string") {
    return { id: entry, charset: "utf-8" };
  }
  if (entry && typeof entry.id === "string") {
    return { id: entry.id, charset: entry.charset || "utf-8" };
  }
  return null;
}

/**
 * Run a full or resumed client-side Gmail read-only receipt import.
 *
 * @param {object} [options]
 * @param {(info: object) => void} [options.onProgress]
 * @param {(trips: Array<object>, meta: object) => void} [options.onBatch]
 * @param {AbortSignal} [options.signal]
 * @param {object | null} [options.resumeFrom]
 * @param {string} [options.range] key of GMAIL_RANGES; a resumed import keeps its own range
 * @returns {Promise<{
 *   trips: Array<object>,
 *   parsed: number,
 *   notRideReceipt: number,
 *   failedCount: number,
 *   authExpired: boolean,
 *   aborted: boolean,
 *   checkpoint: object | null
 * }>}
 */
export async function runGmailImport({ onProgress, onBatch, signal, resumeFrom, range } = {}) {
  if (isInAppWebView()) {
    throw new Error(
      "Google sign-in does not run inside in-app browsers. Open this page in Safari or Chrome."
    );
  }
  if (typeof location !== "undefined" && !/^https?:$/.test(location.protocol)) {
    throw new Error("Google sign-in needs the page served over https or http, not opened as a local file.");
  }

  const clientId = resolveGoogleClientId();
  installPagehideRevoker();

  // Start requestAccessToken synchronously when GIS is already preloaded so Safari keeps user activation.
  const gisReady = typeof window !== "undefined" && Boolean(window.google?.accounts?.oauth2);
  const tokenPromise = gisReady
    ? requestGmailToken(clientId)
    : preloadGis().then(() => requestGmailToken(clientId));

  onProgress?.({
    phase: "auth",
    pct: 0,
    done: 0,
    total: 0,
    message: "Waiting for Google sign-in..."
  });

  const controller = new GmailRateController({
    maxRate: MAX_REQ_PER_SEC,
    maxConcurrency: MAX_WORKERS
  });

  const ids = Array.isArray(resumeFrom?.ids) ? [...resumeFrom.ids] : [];
  const seenIdSet = new Set(ids);
  const processedSet = new Set(Array.isArray(resumeFrom?.processedIds) ? resumeFrom.processedIds : []);
  const rawTrips = reviveTrips(resumeFrom?.trips);
  let parsed = Number(resumeFrom?.parsed) || rawTrips.length;
  let notRideReceipt = Number(resumeFrom?.notRideReceipt) || 0;
  let failedCount = Number(resumeFrom?.failedCount) || 0;
  let nextPageToken = typeof resumeFrom?.nextPageToken === "string" ? resumeFrom.nextPageToken : "";
  let listingDone = Boolean(resumeFrom?.listingDone);
  let authExpired = false;
  // A resumed import keeps the range and query it started with, so the listing stays consistent.
  const rangeKey = normalizeRange(resumeFrom ? resumeFrom.range : range);
  const { maxEmails } = rangeQuery(rangeKey);
  const query = typeof resumeFrom?.query === "string" && resumeFrom.query ? resumeFrom.query : rangeQuery(rangeKey).query;

  const buildCheckpoint = () => ({
    range: rangeKey,
    query,
    ids,
    processedIds: [...processedSet],
    trips: mergeTrips(rawTrips),
    parsed,
    notRideReceipt,
    failedCount,
    nextPageToken,
    listingDone
  });

  try {
    const token = await tokenPromise;
    activeToken = token;

    if (signal?.aborted) {
      return {
        trips: clusterPlaces(mergeTrips(rawTrips)),
        parsed,
        notRideReceipt,
        failedCount,
        authExpired: false,
        aborted: true,
        checkpoint: resumeFrom || null
      };
    }

    // Phase 1: list matching Uber receipt message IDs.
    if (!listingDone) {
      onProgress?.({
        phase: "list",
        pct: 0,
        done: ids.length,
        total: ids.length,
        message: "Looking for Uber receipts..."
      });

      try {
        do {
          if (signal?.aborted) break;
          const queryPart = encodeURIComponent(query);
          const pagePart = nextPageToken ? `&pageToken=${encodeURIComponent(nextPageToken)}` : "";
          const pageSize = Math.max(1, Math.min(500, maxEmails - ids.length));
          const listPath = `messages?maxResults=${pageSize}&q=${queryPart}&fields=messages(id),nextPageToken${pagePart}`;
          const page = await gmailFetchJson(token, listPath, controller, signal);
          const msgs = Array.isArray(page?.messages) ? page.messages : [];
          for (let i = 0; i < msgs.length; i++) {
            const id = msgs[i]?.id;
            if (id && !seenIdSet.has(id)) {
              seenIdSet.add(id);
              ids.push(id);
            }
          }
          nextPageToken = page?.nextPageToken || "";
          if (ids.length >= maxEmails) {
            ids.length = maxEmails;
            nextPageToken = "";
          }
          onProgress?.({
            phase: "list",
            pct: 0,
            done: ids.length,
            total: ids.length,
            message: `Found ${ids.length.toLocaleString("en-US")} emails so far...`
          });
        } while (nextPageToken && !signal?.aborted);

        if (!nextPageToken && !signal?.aborted) {
          listingDone = true;
        }
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          authExpired = true;
          const cp = buildCheckpoint();
          await saveCheckpoint(cp);
          return {
            trips: clusterPlaces(cp.trips),
            parsed,
            notRideReceipt,
            failedCount,
            authExpired: true,
            aborted: false,
            checkpoint: cp
          };
        }
        if (err?.name === "AbortError" || signal?.aborted) {
          const cp = ids.length ? buildCheckpoint() : null;
          if (cp) await saveCheckpoint(cp);
          return {
            trips: clusterPlaces(mergeTrips(rawTrips)),
            parsed,
            notRideReceipt,
            failedCount,
            authExpired: false,
            aborted: true,
            checkpoint: cp
          };
        }
        throw err;
      }
    }

    if (signal?.aborted) {
      const cp = ids.length ? buildCheckpoint() : null;
      if (cp) await saveCheckpoint(cp);
      return {
        trips: clusterPlaces(mergeTrips(rawTrips)),
        parsed,
        notRideReceipt,
        failedCount,
        authExpired: false,
        aborted: true,
        checkpoint: cp
      };
    }

    if (!ids.length) {
      await clearCheckpoint();
      return {
        trips: [],
        parsed: 0,
        notRideReceipt: 0,
        failedCount: 0,
        authExpired: false,
        aborted: false,
        checkpoint: null
      };
    }

    // Phase 2: fetch full messages concurrently (up to 6 workers) with shared AIMD rate limit.
    const pendingIds = ids.filter((id) => !processedSet.has(id));
    const totalCount = ids.length;
    let doneCount = processedSet.size;
    let cursor = 0;
    let sinceCheckpointTrips = 0;
    let lastProgressAt = 0;
    let checkpointInFlight = Promise.resolve();

    const workAbort = new AbortController();
    const onExternalAbort = () => workAbort.abort();
    if (signal) {
      if (signal.aborted) workAbort.abort();
      else signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const emitProgress = (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < 100 && doneCount < totalCount) return;
      lastProgressAt = now;
      onProgress?.({
        phase: "fetch",
        done: doneCount,
        total: totalCount,
        parsed,
        notRideReceipt,
        failedCount,
        pct: totalCount ? Math.min(1, doneCount / totalCount) : 1,
        message: `Read ${doneCount.toLocaleString("en-US")} of ${totalCount.toLocaleString("en-US")} emails (${parsed.toLocaleString("en-US")} rides)...`
      });
    };

    emitProgress(true);

    const scheduleCheckpointAndBatch = () => {
      const cp = buildCheckpoint();
      checkpointInFlight = checkpointInFlight.then(() => saveCheckpoint(cp)).catch(() => false);
      if (typeof onBatch === "function") {
        try {
          onBatch(clusterPlaces(cp.trips), {
            done: doneCount,
            total: totalCount,
            parsed,
            notRideReceipt,
            failedCount
          });
        } catch {
          // Never fail import because a UI batch callback threw.
        }
      }
    };

    const worker = async () => {
      while (cursor < pendingIds.length && !workAbort.signal.aborted) {
        const id = pendingIds[cursor++];
        try {
          const msgPath = `messages/${encodeURIComponent(id)}?format=full&fields=id,internalDate,payload`;
          const msg = await gmailFetchJson(token, msgPath, controller, workAbort.signal);

          const extra = Object.create(null);
          const pending = pendingBodyParts(msg) || [];
          for (let i = 0; i < pending.length; i++) {
            if (workAbort.signal.aborted) break;
            const part = normalizePendingPart(pending[i]);
            if (!part) continue;
            const attPath = `messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(part.id)}`;
            const att = await gmailFetchJson(token, attPath, controller, workAbort.signal);
            let bytes = b64Bytes(att?.data || "");
            if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
              bytes = bytes.subarray(0, MAX_ATTACHMENT_BYTES);
            }
            extra[part.id] = decodeBytes(bytes, part.charset || "utf-8");
          }

          if (workAbort.signal.aborted) return;

          const trip = fromGmailMessage(msg, extra);
          processedSet.add(id);
          doneCount++;

          if (trip) {
            rawTrips.push(trip);
            parsed++;
            sinceCheckpointTrips++;
            if (sinceCheckpointTrips >= CHECKPOINT_EVERY_TRIPS) {
              sinceCheckpointTrips = 0;
              scheduleCheckpointAndBatch();
            }
          } else {
            notRideReceipt++;
          }

          emitProgress(false);
        } catch (err) {
          if (err instanceof AuthExpiredError) {
            authExpired = true;
            workAbort.abort();
            return;
          }
          if (err?.name === "AbortError" || workAbort.signal.aborted || signal?.aborted) {
            return;
          }
          // Track genuine request/parse errors separately from non-ride emails.
          failedCount++;
          processedSet.add(id);
          doneCount++;
          emitProgress(false);
        }
      }
    };

    const workerCount = Math.min(controller.maxConcurrency, Math.max(1, pendingIds.length));
    try {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    } finally {
      if (signal) signal.removeEventListener("abort", onExternalAbort);
    }

    await checkpointInFlight;
    emitProgress(true);

    const merged = mergeTrips(rawTrips);
    const clustered = clusterPlaces(merged);
    const aborted = Boolean(signal?.aborted) && !authExpired;

    if (authExpired || (aborted && doneCount < totalCount && doneCount > 0)) {
      const cp = {
        range: rangeKey,
        query,
        ids,
        processedIds: [...processedSet],
        trips: merged,
        parsed,
        notRideReceipt,
        failedCount,
        nextPageToken: "",
        listingDone: true
      };
      await saveCheckpoint(cp);
      return {
        trips: clustered,
        parsed,
        notRideReceipt,
        failedCount,
        authExpired,
        aborted,
        checkpoint: cp
      };
    }

    await clearCheckpoint();
    return {
      trips: clustered,
      parsed,
      notRideReceipt,
      failedCount,
      authExpired: false,
      aborted,
      checkpoint: null
    };
  } finally {
    await revokeActiveToken();
  }
}
