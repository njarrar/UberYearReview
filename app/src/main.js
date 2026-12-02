/**
 * Rearview application entrypoint.
 * Coordinates TripStore, Story Player, Dashboard, Import Drawer, Pre-Flight Share Sheet,
 * dedicated ES Module import Worker (with inline fallback), Gmail OAuth import + 401 resume,
 * atomic 2-step Wipe, drag-and-drop veil, and accessible notifications.
 */

import { esc, n0, plural } from "./domain/normalize.js";
import { tripsFromCSV, mergeTripLists } from "./domain/csv.js";
import { mboxSplitter, decodeBytes } from "./domain/receipts/mime.js";
import { fromEml, mergeTrips } from "./domain/receipts/parser.js";
import { clusterPlaces, createPrivacyRedactor } from "./domain/places.js";
import { createTripStore } from "./domain/stats.js";
import { toUSD } from "./domain/fx.js";
import { sampleTrips } from "./domain/sample.js";
import { extractZipEntries } from "./services/zip.js";
import { loadCheckpoint, clearCheckpoint } from "./services/checkpoint.js";
import { preloadGis, runGmailImport, revokeActiveToken } from "./services/gmail.js";
import {
  downloadCardPng,
  downloadAllCardsZip,
  exportStatsJson
} from "./services/export.js";
import { buildCardsData, renderPile } from "./ui/cards.js";
import { renderDashboard } from "./ui/dashboard.js";
import { createPlayer } from "./ui/player.js";
import { createImportDrawer } from "./ui/drawer.js";
import { createShareSheet } from "./ui/shareSheet.js";
import { initTooltips } from "./ui/tooltips.js";

const SAMPLE_NOTE = "Showing sample data: made-up rides in Seattle, 2016 to 2026.";
const RECEIPT_NOTE = "Made from receipt emails, so GPS tracks and pickup wait times are not in the file. Everything lives only in this tab.";
const SAMPLE = clusterPlaces(sampleTrips());

const $ = (sel, root = document) => root.querySelector(sel);

const calmMq = typeof window !== "undefined" && typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : { matches: false };

// ---------- Application State ----------
let trips = SAMPLE;
let isSample = true;
let store = createTripStore(trips);
const initialYears = store.years;
let storyYear = initialYears[initialYears.length - 1] || new Date().getUTCFullYear();
let dashScope = storyYear;

let importGen = 0;
let activeWorker = null;
let gmailAbort = null;
let toastTimer = 0;
let wipeConfirmOrigin = null;
let lastPillEmitAt = 0;

const opts = {
  hidePlaces: false,
  hideMoney: false,
  showSafe: false,
  nicknames: Object.create(null)
};

const guessMap = new Map();

// ---------- Helpers ----------
function toast(msg) {
  const el = document.getElementById("toast");
  if (!el || !msg) return;
  el.textContent = msg;
  el.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.style.opacity = "0";
  }, 3000);
}

function announce(msg) {
  const el = document.getElementById("srAnnounce");
  if (!el || !msg) return;
  el.textContent = "";
  requestAnimationFrame(() => {
    el.textContent = msg;
  });
}

function bytesToLatin1(bytes) {
  const CHUNK = 32768;
  if (bytes.byteLength <= CHUNK) {
    return String.fromCharCode.apply(null, bytes);
  }
  const parts = [];
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)));
  }
  return parts.join("");
}

/**
 * Fallback inline file parser used only if ES Module Worker construction fails
 * (for example, on restrictive origins or file:// previews).
 */
async function importFilesInline(files, gen, onProgress) {
  const csvLists = [];
  const receiptTrips = [];
  let uberEmails = 0;
  let parsedReceipts = 0;
  let notRideReceipt = 0;
  let csvTrips = 0;
  let lastCsvError = "";

  const isPrimaryZip = name => {
    const lo = name.toLowerCase();
    return /(?:^|\/)trips_data[^/]*\.csv$/.test(lo) || /\.mbox$/.test(lo) || /\.eml$/.test(lo);
  };
  const isFallbackZipCsv = name => {
    const lo = name.toLowerCase();
    return /\.csv$/.test(lo) && !/(?:^|\/)(?:eats|restaurant|profile|payment|communications|driver|support|marketing)\//i.test(lo);
  };

  for (let i = 0; i < files.length; i++) {
    if (gen !== importGen) return null;
    const f = files[i];
    const name = String(f?.name || "");
    const basePct = i / Math.max(1, files.length);
    onProgress(basePct, `Reading ${name}...`);

    const headBuf = await f.slice(0, 512).arrayBuffer();
    const headBytes = new Uint8Array(headBuf);
    const isZip = /\.zip$/i.test(name) || (headBytes.byteLength >= 4 && headBytes[0] === 0x50 && headBytes[1] === 0x4b);
    const headText = bytesToLatin1(headBytes);
    const isMbox = /\.mbox$/i.test(name) || /^From \S+/.test(headText);
    const isEml = /\.eml$/i.test(name) || f.type === "message/rfc822" || (/^[\w-]+:\s+\S/.test(headText) && /\r?\n[\w-]+:\s+\S/.test(headText));

    if (isZip) {
      const buf = await f.arrayBuffer();
      let entries = await extractZipEntries(buf, isPrimaryZip);
      if (!entries.length) entries = await extractZipEntries(buf, isFallbackZipCsv);
      if (!entries.length) {
        throw new Error(`No Uber trips CSV, .mbox, or .eml files were found inside ${name}.`);
      }
      for (const entry of entries) {
        if (gen !== importGen) return null;
        const lo = entry.name.toLowerCase();
        if (/\.csv$/.test(lo)) {
          try {
            const parsed = tripsFromCSV(decodeBytes(entry.bytes, "utf-8"));
            if (parsed.length) {
              csvLists.push(parsed);
              csvTrips += parsed.length;
            }
          } catch (err) {
            lastCsvError = err?.message || lastCsvError;
          }
        } else if (/\.mbox$/.test(lo)) {
          const sp = mboxSplitter(raw => {
            uberEmails++;
            const t = fromEml(raw);
            if (t) { receiptTrips.push(t); parsedReceipts++; }
            else notRideReceipt++;
          });
          sp.push(bytesToLatin1(entry.bytes));
          sp.end();
        } else if (/\.eml$/.test(lo)) {
          uberEmails++;
          const t = fromEml(bytesToLatin1(entry.bytes));
          if (t) { receiptTrips.push(t); parsedReceipts++; }
          else notRideReceipt++;
        }
      }
    } else if (isMbox) {
      const sp = mboxSplitter(raw => {
        uberEmails++;
        const t = fromEml(raw);
        if (t) { receiptTrips.push(t); parsedReceipts++; }
        else notRideReceipt++;
      });
      const buf = await f.arrayBuffer();
      sp.push(bytesToLatin1(new Uint8Array(buf)));
      sp.end();
    } else if (isEml) {
      uberEmails++;
      const buf = await f.arrayBuffer();
      const t = fromEml(bytesToLatin1(new Uint8Array(buf)));
      if (t) { receiptTrips.push(t); parsedReceipts++; }
      else notRideReceipt++;
    } else {
      try {
        const parsed = tripsFromCSV(await f.text());
        if (parsed.length) {
          csvLists.push(parsed);
          csvTrips += parsed.length;
        }
      } catch (err) {
        lastCsvError = err?.message || lastCsvError;
      }
    }
  }

  if (gen !== importGen) return null;
  const mergedReceipts = receiptTrips.length ? mergeTrips(receiptTrips) : [];
  const allLists = [...csvLists];
  if (mergedReceipts.length) allLists.push(mergedReceipts);
  const mergedAll = allLists.length ? mergeTripLists(...allLists) : [];

  if (!mergedAll.length) {
    if (lastCsvError && !uberEmails) throw new Error(lastCsvError);
    if (uberEmails > 0) throw new Error(`We read ${n0(uberEmails)} emails but found no Uber ride receipts in them.`);
    throw new Error("We could not find any Uber trips in those files.");
  }

  const clustered = clusterPlaces(mergedAll);
  return {
    trips: clustered,
    summary: {
      totalTrips: clustered.length,
      filesCount: files.length,
      fileNames: files.map(f => f.name),
      receiptsOnly: mergedReceipts.length > 0 && csvTrips === 0,
      uberEmails,
      parsedReceipts,
      notRideReceipt
    }
  };
}

// ---------- Distance units ----------
// The user's pick, kept in this browser, else km unless the browser says US, UK, Liberia or Myanmar.
const UNIT_KEY = "rearview-units";
function initialUnit() {
  try {
    const v = localStorage.getItem(UNIT_KEY);
    if (v === "mi" || v === "km") return v;
  } catch {
    // Storage blocked: fall through to the browser region.
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || "en-US"];
  for (const l of langs) {
    try {
      const reg = new Intl.Locale(l).maximize().region;
      if (reg) return ["US", "GB", "LR", "MM"].includes(reg) ? "mi" : "km";
    } catch {
      // Bad locale tag: try the next one.
    }
  }
  return "mi";
}

// ---------- Shared Context ----------
const ctx = {
  store,
  stats: null,
  life: null,
  prev: null,
  storyYear,
  dashScope,
  isSample,
  unit: initialUnit(),
  opts,
  redactor: null,
  cards: [],
  activeIdx: 0,
  guessMap,
  ybyMetric: "rides",
  toast,
  announce,
  renderAll,
  selectYear(yr) {
    storyYear = yr;
    dashScope = yr;
    ctx.storyYear = storyYear;
    ctx.dashScope = dashScope;
    renderAll({ resetPlayerIdx: true });
  },
  selectDashScope(sc, options = {}) {
    dashScope = sc;
    ctx.dashScope = sc;
    let resetPlayerIdx = false;
    if (sc !== "all" && sc !== storyYear) {
      storyYear = sc;
      ctx.storyYear = sc;
      resetPlayerIdx = true;
    }
    renderAll({ resetPlayerIdx, restoreTableFocusKey: options.restoreTableFocusKey ?? null });
  },
  onQuizResolved() {
    refreshCardsOnly(false);
  },
  onPrivacyToggle() {
    syncPrivacyCheckboxes();
    document.body.classList.toggle("show-safe", Boolean(opts.showSafe));
    renderAll({ keepPlayerIdx: true });
  },
  openImportDrawer() {
    drawer.open();
  },
  openShareSheet(cardIndex) {
    shareSheet.open(cardIndex);
  },
  startGmailImport(resumeFrom) {
    runGmailFlow(resumeFrom);
  },
  stopGmailImport() {
    if (gmailAbort) gmailAbort.abort();
  },
  importFiles(fileList, merge) {
    runFileImportFlow(fileList, merge);
  }
};

// Initialize UI modules
const tooltips = initTooltips();
const player = createPlayer(ctx);
const drawer = createImportDrawer(ctx);
const shareSheet = createShareSheet(ctx);

function syncPrivacyCheckboxes() {
  const hp = document.getElementById("hidePlaces");
  const hm = document.getElementById("hideMoney");
  const sf = document.getElementById("safeToggle");
  if (hp) hp.checked = Boolean(opts.hidePlaces);
  if (hm) hm.checked = Boolean(opts.hideMoney);
  if (sf) sf.checked = Boolean(opts.showSafe);
}

function renderPicker(el, items, current, onPick) {
  if (!el) return;
  el.innerHTML = items
    .map(([v, label]) => `<option value="${esc(v)}"${String(v) === String(current) ? " selected" : ""}>${esc(label)}</option>`)
    .join("");
  el.onchange = () => onPick(el.value === "all" ? "all" : Number(el.value));
}

function renderPills(el, items, current, onPick) {
  if (!el) return;
  el.innerHTML = items
    .map(([v, label]) => `<button type="button" class="pill" data-v="${esc(v)}" aria-pressed="${String(v) === String(current) ? "true" : "false"}">${esc(label)}</button>`)
    .join("");
  el.onclick = e => {
    const btn = e.target.closest(".pill[data-v]");
    if (!btn) return;
    onPick(btn.dataset.v === "all" ? "all" : Number(btn.dataset.v));
  };
}

function refreshCardsOnly(resetIdx = false) {
  ctx.life = store.getLife();
  ctx.stats = store.getStats(storyYear);
  ctx.prev = store.getPrevYtdStats(storyYear);
  ctx.redactor = createPrivacyRedactor(ctx.life, opts);
  ctx.cards = buildCardsData(ctx);
  renderPile(document.getElementById("pileGrid"), ctx.cards, resetIdx ? 0 : player.getIndex());
  player.setCards(ctx.cards, resetIdx);
  updateSaveAllLabel();
}

function updateSaveAllLabel() {
  const saveAllBtn = document.getElementById("saveAllBtn");
  if (saveAllBtn && !saveAllBtn.disabled) {
    const count = ctx.cards.length || 13;
    saveAllBtn.textContent = `Save all ${count} (.zip)`;
  }
}

function syncModeControls() {
  const primaryAction = document.getElementById("storyActionPrimary");
  const saveAction = document.getElementById("storyActionSave");
  const privacyAction = document.getElementById("storyActionPrivacy");
  const wipeTopBtn = document.getElementById("wipeTopBtn");
  const dropControls = $("#drop .controls");

  if (primaryAction) {
    primaryAction.textContent = isSample ? "Make mine" : "Share card";
  }
  if (saveAction) saveAction.hidden = isSample;
  if (privacyAction) privacyAction.hidden = isSample;
  if (wipeTopBtn) wipeTopBtn.hidden = isSample;
  if (dropControls) dropControls.hidden = isSample;

  document.querySelectorAll("[data-sample]").forEach(node => {
    node.hidden = !isSample;
  });
}

function renderAll(options = {}) {
  const { resetPlayerIdx = false, restoreTableFocusKey = null } = options;

  const ys = store.years;
  if (ys.length) {
    if (!ys.includes(storyYear)) storyYear = ys[ys.length - 1];
    if (dashScope !== "all" && !ys.includes(dashScope)) dashScope = ys[ys.length - 1];
  }
  ctx.store = store;
  ctx.storyYear = storyYear;
  ctx.dashScope = dashScope;
  ctx.isSample = isSample;
  ctx.life = store.getLife();
  ctx.stats = store.getStats(storyYear);
  ctx.prev = store.getPrevYtdStats(storyYear);
  ctx.redactor = createPrivacyRedactor(ctx.life, opts);

  const dashItems = [...ys.map(y => [y, String(y)]), ["all", "All time"]];
  renderPicker(
    document.getElementById("storyYears"),
    [...ys].reverse().map(y => [y, String(y)]),
    storyYear,
    v => ctx.selectYear(v)
  );
  renderPicker(
    document.getElementById("dashPick"),
    [...dashItems].reverse(),
    dashScope,
    v => ctx.selectDashScope(v)
  );
  renderPills(
    document.getElementById("dashYears"),
    dashItems,
    dashScope,
    v => ctx.selectDashScope(v)
  );

  ctx.cards = buildCardsData(ctx);
  const pileEl = document.getElementById("pileGrid");
  renderPile(pileEl, ctx.cards, resetPlayerIdx ? 0 : player.getIndex());
  player.setCards(ctx.cards, resetPlayerIdx);

  renderDashboard(ctx, { restoreTableFocusKey });
  syncModeControls();
  syncPrivacyCheckboxes();
  updateSaveAllLabel();
  shareSheet.refresh();
}

// ---------- Import Cancellation & Race Guard ----------
function cancelActiveImports() {
  importGen++;
  if (activeWorker) {
    try {
      activeWorker.terminate();
    } catch {
      // Ignore worker termination errors.
    }
    activeWorker = null;
  }
  if (gmailAbort) {
    try {
      gmailAbort.abort();
    } catch {
      // Ignore abort errors.
    }
    gmailAbort = null;
  }
  drawer.setGmailBusy(false);
}

function applyImportedTrips(rawTrips, sourceLabel, noteText, shouldMerge = false) {
  const { trips: importedTrips, note: fxNote } = toUSD(rawTrips);
  let finalTrips = importedTrips;
  if (shouldMerge && !isSample && trips.length) {
    finalTrips = clusterPlaces(mergeTripLists(trips, importedTrips));
  }
  trips = finalTrips;
  isSample = false;
  store = createTripStore(trips);
  player.clearQuiz();

  const ys = store.years;
  if (ys.length) {
    storyYear = ys[ys.length - 1];
    dashScope = storyYear;
  }

  const dataNote = document.getElementById("dataNote");
  if (dataNote) {
    const done = trips.filter(t => t.status === "completed");
    const noFare = done.filter(t => !(t.fare > 0)).length;
    const gaps = !noFare || !done.length ? ""
      : noFare === done.length ? " Uber's file has no prices for these rides, so we leave money out."
        : ` We have no price for ${n0(noFare)} of ${n0(done.length)} rides, so money totals count only the rest.`;
    dataNote.textContent = `Showing ${sourceLabel}: ${n0(trips.length)} ${plural(trips.length, "trip", "trips")}. ${noteText || "It lives only in this tab."}${fxNote ? " " + fxNote : ""}${gaps}`;
  }

  renderAll({ resetPlayerIdx: true });
  const latestCount = store.getStats(storyYear)?.rides || trips.length;
  const msg = `Loaded ${n0(latestCount)} ${plural(latestCount, "ride", "rides")} from ${storyYear}.`;
  toast(msg);
  announce(msg);
}

// ---------- Local File Import (Worker + Inline Fallback) ----------
function setThrottledPill(msg, err = false, force = false) {
  const now = Date.now();
  if (!force && now - lastPillEmitAt < 220) return;
  lastPillEmitAt = now;
  drawer.setPill(msg, err, 0);
}

async function runFileImportFlow(fileList, merge = false) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;

  cancelActiveImports();
  const gen = ++importGen;

  drawer.setFileStatus("Reading your file locally...", false);
  setThrottledPill("Reading your file...", false, true);

  const handleSuccess = (importedTrips, summary) => {
    if (gen !== importGen) return;
    const filesLabel = summary?.filesCount === 1
      ? summary.fileNames?.[0] || files[0].name
      : `${files.length} files`;
    const skipped = summary?.notRideReceipt || 0;
    const statusMsg = `Imported ${n0(importedTrips.length)} ${plural(importedTrips.length, "trip", "trips")} from ${filesLabel}.${skipped ? ` Skipped ${n0(skipped)} non-ride ${plural(skipped, "email", "emails")}.` : ""}`;
    drawer.setFileStatus(statusMsg, false);
    drawer.setPill(statusMsg, false, 9000);
    drawer.close();
    const note = summary?.receiptsOnly ? RECEIPT_NOTE : "It lives only in this tab.";
    applyImportedTrips(importedTrips, filesLabel, note, merge);
  };

  const handleError = (message) => {
    if (gen !== importGen) return;
    const errText = message || "Could not read that file.";
    drawer.setFileStatus(errText, true);
    drawer.setPill(errText, true, 0);
    toast(errText);
  };

  let startedWorker = false;
  if (typeof Worker === "function") {
    try {
      const worker = new Worker(new URL("./workers/import.worker.js", import.meta.url), { type: "module" });
      activeWorker = worker;
      startedWorker = true;
      let receivedAnyMessage = false;

      worker.onmessage = e => {
        const data = e?.data;
        if (!data || data.gen !== importGen) return;
        receivedAnyMessage = true;
        if (data.type === "progress") {
          drawer.setFileStatus(data.message, false);
          setThrottledPill(data.message, false, false);
        } else if (data.type === "done") {
          if (activeWorker === worker) activeWorker = null;
          worker.terminate();
          handleSuccess(data.trips, data.summary);
        } else if (data.type === "error") {
          if (activeWorker === worker) activeWorker = null;
          worker.terminate();
          handleError(data.message);
        }
      };

      worker.onerror = async () => {
        if (activeWorker === worker) activeWorker = null;
        worker.terminate();
        if (gen !== importGen) return;
        if (!receivedAnyMessage) {
          try {
            const fallbackRes = await importFilesInline(files, gen, (_pct, m) => {
              drawer.setFileStatus(m, false);
              setThrottledPill(m, false, false);
            });
            if (fallbackRes && gen === importGen) {
              handleSuccess(fallbackRes.trips, fallbackRes.summary);
            }
          } catch (err) {
            handleError(err?.message);
          }
        } else {
          handleError("File processing failed. Try a smaller selection or reload the tab.");
        }
      };

      worker.postMessage({ type: "import-files", gen, files });
    } catch {
      startedWorker = false;
    }
  }

  if (!startedWorker) {
    try {
      const res = await importFilesInline(files, gen, (_pct, m) => {
        drawer.setFileStatus(m, false);
        setThrottledPill(m, false, false);
      });
      if (res && gen === importGen) {
        handleSuccess(res.trips, res.summary);
      }
    } catch (err) {
      handleError(err?.message);
    }
  }
}

// ---------- Gmail Import Flow + 401 Resume ----------
async function runGmailFlow(resumeFrom = null) {
  cancelActiveImports();
  const gen = ++importGen;
  const controller = new AbortController();
  gmailAbort = controller;
  const shouldMerge = drawer.isMergeEnabled();

  drawer.setGmailBusy(true);
  drawer.setGmailProgress(0, resumeFrom ? "Reconnecting to Google to resume..." : "Waiting for Google sign-in...", false);

  try {
    const result = await runGmailImport({
      signal: controller.signal,
      resumeFrom,
      onProgress(info) {
        if (gen !== importGen) return;
        const now = Date.now();
        const isMilestone = info.phase !== "fetch" || info.pct >= 1 || info.done === 0;
        if (isMilestone || now - lastPillEmitAt >= 200) {
          lastPillEmitAt = now;
          drawer.setGmailProgress(info.pct ?? 0, info.message || "Reading Gmail receipts...", false);
        }
      }
    });

    if (gen !== importGen) return;

    if (result.authExpired) {
      drawer.showResume(result.checkpoint);
      const msg = "Google sign-in expired. Tap Resume to pick up where you left off.";
      drawer.setGmailProgress(0, msg, true);
      toast(msg);
      if (result.trips?.length) {
        applyImportedTrips(result.trips, "partial Gmail receipts", RECEIPT_NOTE, shouldMerge);
      }
      return;
    }

    if (result.aborted) {
      drawer.showResume(result.checkpoint);
      if (result.trips?.length) {
        const msg = `Stopped early. Kept ${n0(result.trips.length)} rides read so far.`;
        drawer.setGmailProgress(1, msg, false, 10000);
        applyImportedTrips(result.trips, "partial Gmail receipts", RECEIPT_NOTE, shouldMerge);
      } else {
        drawer.setGmailProgress(0, "Stopped. Nothing was kept.", false, 6000);
      }
      return;
    }

    drawer.showResume(null);
    if (!result.trips?.length) {
      const msg = "We found no Uber ride receipts in this Gmail account.";
      drawer.setGmailProgress(0, msg, true);
      toast(msg);
      return;
    }

    const skippedNote = result.notRideReceipt
      ? ` Skipped ${n0(result.notRideReceipt)} non-ride Uber ${plural(result.notRideReceipt, "email", "emails")}.`
      : "";
    const failedNote = result.failedCount
      ? ` ${n0(result.failedCount)} ${plural(result.failedCount, "message", "messages")} could not be fetched.`
      : "";
    const doneMsg = `Imported ${n0(result.trips.length)} ${plural(result.trips.length, "ride", "rides")} from Gmail.${skippedNote}${failedNote}`;

    drawer.setGmailProgress(1, doneMsg, false, 10000);
    drawer.close();
    applyImportedTrips(result.trips, "your Gmail receipts", RECEIPT_NOTE, shouldMerge);
  } catch (err) {
    if (gen !== importGen) return;
    const msg = err?.message || "Google sign-in did not finish.";
    drawer.setGmailProgress(0, msg, true);
    toast(msg);
  } finally {
    if (gmailAbort === controller) {
      gmailAbort = null;
      drawer.setGmailBusy(false);
    }
  }
}

// ---------- Atomic 2-Step Wipe ----------
const wipeConfirmWrap = document.getElementById("wipeConfirmWrap");
const wipeConfirmYes = document.getElementById("wipeConfirmYes");
const wipeConfirmNo = document.getElementById("wipeConfirmNo");

function openWipeConfirm(triggerEl) {
  if (isSample) {
    toast("Nothing to clear. You are looking at sample rides.");
    return;
  }
  wipeConfirmOrigin = triggerEl || document.activeElement;
  if (wipeConfirmWrap) {
    wipeConfirmWrap.hidden = false;
    if (wipeConfirmYes) wipeConfirmYes.focus({ preventScroll: true });
  }
}

function closeWipeConfirm() {
  if (wipeConfirmWrap) wipeConfirmWrap.hidden = true;
  if (wipeConfirmOrigin && wipeConfirmOrigin.isConnected) {
    wipeConfirmOrigin.focus({ preventScroll: true });
  }
  wipeConfirmOrigin = null;
}

async function performAtomicWipe() {
  cancelActiveImports();
  if (wipeConfirmYes) wipeConfirmYes.disabled = true;

  try {
    await Promise.allSettled([revokeActiveToken(), clearCheckpoint()]);
  } finally {
    if (wipeConfirmYes) wipeConfirmYes.disabled = false;
  }

  const fileEl = document.getElementById("file");
  if (fileEl) fileEl.value = "";

  opts.nicknames = Object.create(null);
  drawer.setMergeEnabled(false);
  drawer.showResume(null);
  drawer.hidePill();
  drawer.setFileStatus("", false);
  drawer.setGmailProgress(0, "", false);
  drawer.close();
  shareSheet.close();
  tooltips.hide();
  player.clearQuiz();

  trips = SAMPLE;
  isSample = true;
  store = createTripStore(trips);
  const ys = store.years;
  storyYear = ys[ys.length - 1] || 2026;
  dashScope = storyYear;

  const dataNote = document.getElementById("dataNote");
  if (dataNote) dataNote.textContent = SAMPLE_NOTE;

  if (wipeConfirmWrap) wipeConfirmWrap.hidden = true;
  wipeConfirmOrigin = null;

  renderAll({ resetPlayerIdx: true });
  const msg = "Cleared. Your ride data is gone from this tab.";
  toast(msg);
  announce(msg);
}

if (wipeConfirmYes) wipeConfirmYes.addEventListener("click", performAtomicWipe);
if (wipeConfirmNo) wipeConfirmNo.addEventListener("click", closeWipeConfirm);
if (wipeConfirmWrap) {
  wipeConfirmWrap.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeWipeConfirm();
    }
  });
}

// ---------- Wire Top Bar, Hero, Pile, and Bottom Controls ----------
const openImportBtns = ["openImportTop", "openImportHero", "openImportDash"];
openImportBtns.forEach(id => {
  const btn = document.getElementById(id);
  if (btn) btn.addEventListener("click", () => drawer.open());
});

const wipeTopBtn = document.getElementById("wipeTopBtn");
if (wipeTopBtn) wipeTopBtn.addEventListener("click", () => openWipeConfirm(wipeTopBtn));

const wipeBottomBtn = document.getElementById("wipe");
if (wipeBottomBtn) wipeBottomBtn.addEventListener("click", () => openWipeConfirm(wipeBottomBtn));

const useSampleBtn = document.getElementById("useSample");
if (useSampleBtn) {
  useSampleBtn.addEventListener("click", () => {
    cancelActiveImports();
    player.clearQuiz();
    trips = SAMPLE;
    isSample = true;
    store = createTripStore(trips);
    const ys = store.years;
    storyYear = ys[ys.length - 1] || 2026;
    dashScope = storyYear;
    const dataNote = document.getElementById("dataNote");
    if (dataNote) dataNote.textContent = SAMPLE_NOTE;
    const fileEl = document.getElementById("file");
    if (fileEl) fileEl.value = "";
    renderAll({ resetPlayerIdx: true });
    toast("Back to sample rides.");
  });
}

const exportJsonBtn = document.getElementById("exportJson");
if (exportJsonBtn) {
  exportJsonBtn.addEventListener("click", () => {
    if (!ctx.life) return;
    try {
      exportStatsJson(ctx.life, { ...ctx.opts, unit: ctx.unit }, ctx.redactor);
      toast("Stats JSON downloaded.");
    } catch (err) {
      toast(err?.message || "Could not export stats JSON.");
    }
  });
}

const storyActionPrimary = document.getElementById("storyActionPrimary");
if (storyActionPrimary) {
  storyActionPrimary.addEventListener("click", () => {
    if (isSample) {
      drawer.open();
    } else {
      shareSheet.open(player.getIndex());
    }
  });
}

const storyActionSave = document.getElementById("storyActionSave");
if (storyActionSave) {
  storyActionSave.addEventListener("click", async () => {
    storyActionSave.disabled = true;
    try {
      await downloadCardPng(player.getIndex(), ctx);
      toast("Saved 1080 by 1920 PNG.");
    } catch (err) {
      toast(err?.message || "Could not save card PNG.");
    } finally {
      storyActionSave.disabled = false;
    }
  });
}

const storyActionPrivacy = document.getElementById("storyActionPrivacy");
if (storyActionPrivacy) {
  storyActionPrivacy.addEventListener("click", () => {
    shareSheet.open(player.getIndex());
  });
}

const saveAllBtn = document.getElementById("saveAllBtn");
if (saveAllBtn) {
  saveAllBtn.addEventListener("click", async () => {
    if (!ctx.cards.length) return;
    saveAllBtn.disabled = true;
    const total = ctx.cards.length;
    saveAllBtn.textContent = `Packing 0 / ${total}...`;
    try {
      await downloadAllCardsZip(ctx, info => {
        const cur = typeof info === "object" && info !== null ? info.current : info;
        const tot = typeof info === "object" && info !== null ? info.total : total;
        saveAllBtn.textContent = info?.name === "zipping"
          ? "Building .zip..."
          : `Packing ${cur} / ${tot}...`;
      });
      toast(`Downloaded all ${total} cards as a .zip.`);
    } catch (err) {
      toast(err?.message || "Could not build the card zip.");
    } finally {
      saveAllBtn.disabled = false;
      updateSaveAllLabel();
    }
  });
}

// Unit toggle (mi / km)
const unitToggleEl = document.getElementById("unitToggle");
function syncUnitButtons() {
  unitToggleEl?.querySelectorAll("button[data-unit]").forEach(b => {
    b.setAttribute("aria-pressed", b.dataset.unit === ctx.unit ? "true" : "false");
  });
}
syncUnitButtons();
if (unitToggleEl) {
  unitToggleEl.addEventListener("click", e => {
    const btn = e.target.closest("button[data-unit]");
    if (!btn) return;
    const nextUnit = btn.dataset.unit === "km" ? "km" : "mi";
    if (nextUnit === ctx.unit) return;
    ctx.unit = nextUnit;
    try {
      localStorage.setItem(UNIT_KEY, nextUnit);
    } catch {
      // Storage blocked: the switch still works for this visit.
    }
    syncUnitButtons();
    renderAll({ keepPlayerIdx: true });
    announce(`Switched distance units to ${nextUnit === "km" ? "kilometers" : "miles"}.`);
  });
}

// Pile privacy toggles
const hidePlacesEl = document.getElementById("hidePlaces");
const hideMoneyEl = document.getElementById("hideMoney");
const safeToggleEl = document.getElementById("safeToggle");

if (hidePlacesEl) {
  hidePlacesEl.addEventListener("change", () => {
    opts.hidePlaces = hidePlacesEl.checked;
    ctx.onPrivacyToggle();
  });
}
if (hideMoneyEl) {
  hideMoneyEl.addEventListener("change", () => {
    opts.hideMoney = hideMoneyEl.checked;
    ctx.onPrivacyToggle();
  });
}
if (safeToggleEl) {
  safeToggleEl.addEventListener("change", () => {
    opts.showSafe = safeToggleEl.checked;
    ctx.onPrivacyToggle();
  });
}

// Pile click & keyboard selection
const pileGridEl = document.getElementById("pileGrid");
const playerWrapEl = document.getElementById("player");
if (pileGridEl) {
  const openSnap = snap => {
    const i = Number(snap.dataset.i);
    if (!Number.isFinite(i)) return;
    player.show(i, 0, true);
    if (playerWrapEl && typeof playerWrapEl.scrollIntoView === "function") {
      playerWrapEl.scrollIntoView({ behavior: calmMq.matches ? "auto" : "smooth", block: "center" });
    }
  };
  pileGridEl.addEventListener("click", e => {
    const snap = e.target.closest(".snap[data-i]");
    if (snap) openSnap(snap);
  });
  pileGridEl.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      const snap = e.target.closest(".snap[data-i]");
      if (snap) {
        e.preventDefault();
        openSnap(snap);
      }
    }
  });
}

// Hidden file input
const fileInputEl = document.getElementById("file");
if (fileInputEl) {
  fileInputEl.addEventListener("change", e => {
    const files = e.target.files;
    if (files && files.length) {
      runFileImportFlow(files, drawer.isMergeEnabled());
    }
    e.target.value = "";
  });
}

// ---------- Whole-Page Drag-and-Drop Veil (with blur / Escape / dragend reset) ----------
const dropZoneEl = document.getElementById("drop");
let dragDepth = 0;

function hasFileTransfer(e) {
  const types = e.dataTransfer?.types;
  return Boolean(types && Array.from(types).includes("Files"));
}

function resetDragVeil() {
  dragDepth = 0;
  document.body.classList.remove("dragging");
  if (dropZoneEl) dropZoneEl.classList.remove("over");
}

document.addEventListener("dragenter", e => {
  if (!hasFileTransfer(e)) return;
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("dragging");
  if (dropZoneEl) dropZoneEl.classList.add("over");
});

document.addEventListener("dragover", e => {
  if (hasFileTransfer(e)) e.preventDefault();
});

document.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    resetDragVeil();
  }
});

document.addEventListener("drop", e => {
  if (!hasFileTransfer(e)) return;
  e.preventDefault();
  resetDragVeil();
  if (e.dataTransfer?.files?.length) {
    runFileImportFlow(e.dataTransfer.files, drawer.isMergeEnabled());
  }
});

document.addEventListener("dragend", resetDragVeil);
window.addEventListener("blur", resetDragVeil);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && dragDepth > 0) {
    resetDragVeil();
  }
});

// ---------- Observers (Header height, Hero sticky state, Mobile breakpoint re-layout) ----------
const topBarEl = document.getElementById("topBar") || $(".top");
function updateHeaderHeight() {
  if (!topBarEl) return;
  document.documentElement.style.setProperty("--hdr", `${topBarEl.offsetHeight}px`);
}
updateHeaderHeight();

if (topBarEl && typeof ResizeObserver === "function") {
  new ResizeObserver(updateHeaderHeight).observe(topBarEl);
} else {
  window.addEventListener("resize", updateHeaderHeight, { passive: true });
}

const heroEl = $(".hero");
if (heroEl && typeof IntersectionObserver === "function") {
  new IntersectionObserver(
    entries => {
      const entry = entries[0];
      if (!entry) return;
      document.body.classList.toggle("past-hero", !entry.isIntersecting);
    },
    { rootMargin: "-60px 0px 0px" }
  ).observe(heroEl);
}

// Re-render responsive SVG viewBoxes (360 mobile vs 640/450 desktop) when crossing 640px
let wasMobileViewport = typeof window !== "undefined" && window.innerWidth < 640;
let resizeChartTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeChartTimer);
  resizeChartTimer = setTimeout(() => {
    const nowMobile = window.innerWidth < 640;
    if (nowMobile !== wasMobileViewport) {
      wasMobileViewport = nowMobile;
      renderDashboard(ctx);
    }
  }, 150);
}, { passive: true });

// ---------- Boot ----------
renderAll({ resetPlayerIdx: true });

// Check for saved Gmail resume checkpoint in IndexedDB
loadCheckpoint()
  .then(cp => {
    if (cp && Array.isArray(cp.ids) && cp.ids.length > 0) {
      drawer.showResume(cp);
    }
  })
  .catch(() => {});

// Preload Google Identity Services lazily during idle time so sign-in clicks stay synchronous
const scheduleIdle = typeof window.requestIdleCallback === "function"
  ? fn => window.requestIdleCallback(fn, { timeout: 4000 })
  : fn => setTimeout(fn, 2500);
scheduleIdle(() => {
  preloadGis().catch(() => {});
});
