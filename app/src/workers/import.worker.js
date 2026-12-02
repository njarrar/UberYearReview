/* Rearview: Dedicated ES Module Worker for local file imports.
 *
 * Keeps CSV, ZIP, EML, MBOX parsing and place clustering completely off the main thread.
 * Supports:
 * - Uber Data Download .zip (trips_data*.csv) and Google Takeout .zip (.mbox / .eml)
 * - Multi-CSV selection (merges ALL selected CSV files)
 * - Multi-EML selection (8-way concurrent single-pass reads with throttled progress)
 * - Large .mbox streams (lossless raw-byte latin1 streaming into linear SKIP_MODE mboxSplitter)
 */

import { tripsFromCSV, mergeTripLists } from "../domain/csv.js";
import { mboxSplitter, decodeBytes } from "../domain/receipts/mime.js";
import { fromEml, mergeTrips } from "../domain/receipts/parser.js";
import { clusterPlaces } from "../domain/places.js";
import { extractZipEntries } from "../services/zip.js";

const EML_CONCURRENCY = 8;
const PROGRESS_THROTTLE_MS = 150;
const MBOX_SLICE_BYTES = 2 * 1024 * 1024;
const ZIP_MBOX_CHUNK_BYTES = 2 * 1024 * 1024;

let activeGen = 0;

/**
 * Lossless 1:1 raw byte -> JS string conversion (0x00..0xFF).
 * Avoids WHATWG TextDecoder("latin1"), which aliases windows-1252 and mutates 0x80..0x9F.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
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

function isZipMagic(headBytes) {
  return (
    headBytes.byteLength >= 4 &&
    headBytes[0] === 0x50 &&
    headBytes[1] === 0x4b &&
    (headBytes[2] === 0x03 || headBytes[2] === 0x05) &&
    (headBytes[3] === 0x04 || headBytes[3] === 0x06)
  );
}

async function classifyFile(file) {
  const name = String(file?.name || "");
  if (/\.zip$/i.test(name) || file.type === "application/zip" || file.type === "application/x-zip-compressed") {
    return "zip";
  }
  if (/\.mbox$/i.test(name)) return "mbox";
  if (/\.eml$/i.test(name) || file.type === "message/rfc822") return "eml";
  if (/\.csv$/i.test(name)) return "csv";

  // Sniff first 512 bytes for extensionless files.
  const headBuf = await file.slice(0, 512).arrayBuffer();
  const headBytes = new Uint8Array(headBuf);
  if (isZipMagic(headBytes)) return "zip";
  const headText = bytesToLatin1(headBytes);
  if (/^From \S+/.test(headText)) return "mbox";
  if (/^[\w-]+:\s+\S/.test(headText) && /\r?\n[\w-]+:\s+\S/.test(headText)) return "eml";
  return "csv";
}

function createProgressEmitter(gen) {
  let lastSent = 0;
  return (pct, message, force = false) => {
    if (gen !== activeGen) return;
    const now = Date.now();
    if (!force && now - lastSent < PROGRESS_THROTTLE_MS) return;
    lastSent = now;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
    self.postMessage({ type: "progress", gen, pct: clamped, message });
  };
}

function isPrimaryZipEntry(name) {
  const lower = name.toLowerCase();
  if (/(?:^|\/)(?:trips_data|rider_lifetime_trips)[^/]*\.csv$/.test(lower)) return true;
  if (/\.mbox$/.test(lower)) return true;
  if (/\.eml$/.test(lower)) return true;
  return false;
}

function isFallbackCsvEntry(name) {
  const lower = name.toLowerCase();
  if (!/\.csv$/.test(lower)) return false;
  if (/(?:^|\/)(?:eats|restaurant|profile|payment|communications|driver|support|marketing)\//i.test(lower)) {
    return false;
  }
  return true;
}

function createMboxProcessor(counters, receiptTrips) {
  return mboxSplitter((rawMsg) => {
    counters.uberEmails++;
    try {
      const trip = fromEml(rawMsg);
      if (trip) {
        receiptTrips.push(trip);
        counters.parsedReceipts++;
      } else {
        counters.notRideReceipt++;
      }
    } catch {
      counters.failedCount++;
    }
  });
}

async function processMboxFile(file, gen, basePct, spanPct, emitProgress, counters, receiptTrips) {
  const splitter = createMboxProcessor(counters, receiptTrips);
  const totalBytes = Math.max(1, file.size || 1);
  let readBytes = 0;

  if (typeof file.stream === "function") {
    const reader = file.stream().getReader();
    for (;;) {
      if (gen !== activeGen) {
        await reader.cancel().catch(() => {});
        return;
      }
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        readBytes += value.byteLength;
        splitter.push(bytesToLatin1(value));
        const frac = Math.min(0.99, readBytes / totalBytes);
        emitProgress(
          basePct + frac * spanPct,
          `Reading ${file.name}: ${Math.round(frac * 100)}%, ${counters.parsedReceipts.toLocaleString("en-US")} receipts found...`
        );
      }
    }
  } else {
    for (let offset = 0; offset < file.size; offset += MBOX_SLICE_BYTES) {
      if (gen !== activeGen) return;
      const chunkBuf = await file.slice(offset, offset + MBOX_SLICE_BYTES).arrayBuffer();
      const chunkBytes = new Uint8Array(chunkBuf);
      readBytes += chunkBytes.byteLength;
      splitter.push(bytesToLatin1(chunkBytes));
      const frac = Math.min(0.99, readBytes / totalBytes);
      emitProgress(
        basePct + frac * spanPct,
        `Reading ${file.name}: ${Math.round(frac * 100)}%, ${counters.parsedReceipts.toLocaleString("en-US")} receipts found...`
      );
    }
  }

  splitter.end();
  emitProgress(
    basePct + spanPct,
    `Finished ${file.name}: ${counters.parsedReceipts.toLocaleString("en-US")} ride receipts found.`,
    true
  );
}

function processMboxBytes(name, bytes, gen, basePct, spanPct, emitProgress, counters, receiptTrips) {
  const splitter = createMboxProcessor(counters, receiptTrips);
  const totalBytes = Math.max(1, bytes.byteLength);

  for (let offset = 0; offset < bytes.byteLength; offset += ZIP_MBOX_CHUNK_BYTES) {
    if (gen !== activeGen) return;
    const slice = bytes.subarray(offset, Math.min(bytes.byteLength, offset + ZIP_MBOX_CHUNK_BYTES));
    splitter.push(bytesToLatin1(slice));
    const frac = Math.min(0.99, (offset + slice.byteLength) / totalBytes);
    emitProgress(
      basePct + frac * spanPct,
      `Reading ${name}: ${Math.round(frac * 100)}%, ${counters.parsedReceipts.toLocaleString("en-US")} receipts found...`
    );
  }

  splitter.end();
}

async function processEmlFiles(emlFiles, gen, basePct, spanPct, emitProgress, counters, receiptTrips) {
  let cursor = 0;
  let completed = 0;
  const total = emlFiles.length;

  const worker = async () => {
    while (cursor < total && gen === activeGen) {
      const file = emlFiles[cursor++];
      try {
        // Single-pass lossless read into raw byte string.
        const buf = await file.arrayBuffer();
        const raw = bytesToLatin1(new Uint8Array(buf));
        counters.uberEmails++;
        const trip = fromEml(raw);
        if (trip) {
          receiptTrips.push(trip);
          counters.parsedReceipts++;
        } else {
          counters.notRideReceipt++;
        }
      } catch {
        counters.failedCount++;
      }
      completed++;
      const frac = completed / total;
      emitProgress(
        basePct + frac * spanPct,
        `Reading email files: ${completed.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} (${counters.parsedReceipts.toLocaleString("en-US")} rides)...`
      );
    }
  };

  const count = Math.min(EML_CONCURRENCY, total);
  await Promise.all(Array.from({ length: count }, () => worker()));
}

async function processZipFile(file, gen, basePct, spanPct, emitProgress, counters, csvLists, receiptTrips) {
  emitProgress(basePct, `Opening ${file.name}...`, true);
  const buf = await file.arrayBuffer();
  if (gen !== activeGen) return;

  let entries = await extractZipEntries(buf, isPrimaryZipEntry);
  let usedFallback = false;
  if (!entries.length) {
    entries = await extractZipEntries(buf, isFallbackCsvEntry);
    usedFallback = true;
  }

  if (!entries.length) {
    throw new Error(
      `No Uber trips CSV (trips_data.csv), .mbox, or .eml files were found inside ${file.name}.`
    );
  }

  const perEntrySpan = spanPct / entries.length;
  for (let i = 0; i < entries.length; i++) {
    if (gen !== activeGen) return;
    const entry = entries[i];
    const lower = entry.name.toLowerCase();
    const entryBase = basePct + i * perEntrySpan;

    if (/\.csv$/.test(lower)) {
      emitProgress(entryBase, `Reading ${entry.name}...`);
      try {
        const text = decodeBytes(entry.bytes, "utf-8");
        const parsed = tripsFromCSV(text);
        if (parsed && parsed.length) {
          csvLists.push(parsed);
          counters.csvFilesRead++;
          counters.csvTrips += parsed.length;
        }
      } catch (err) {
        if (!usedFallback) {
          counters.failedCount++;
          counters.lastCsvError = err?.message || counters.lastCsvError;
        }
      }
    } else if (/\.mbox$/.test(lower)) {
      processMboxBytes(entry.name, entry.bytes, gen, entryBase, perEntrySpan, emitProgress, counters, receiptTrips);
    } else if (/\.eml$/.test(lower)) {
      counters.uberEmails++;
      try {
        const raw = bytesToLatin1(entry.bytes);
        const trip = fromEml(raw);
        if (trip) {
          receiptTrips.push(trip);
          counters.parsedReceipts++;
        } else {
          counters.notRideReceipt++;
        }
      } catch {
        counters.failedCount++;
      }
      emitProgress(
        entryBase + perEntrySpan,
        `Reading zipped emails (${counters.parsedReceipts.toLocaleString("en-US")} rides)...`
      );
    }
  }
}

async function handleImportFiles(gen, rawFiles) {
  activeGen = gen;
  const emitProgress = createProgressEmitter(gen);
  const files = Array.from(rawFiles || []).filter(Boolean);

  if (!files.length) {
    self.postMessage({ type: "error", gen, message: "No files were selected." });
    return;
  }

  const buckets = { zip: [], csv: [], mbox: [], eml: [] };
  for (let i = 0; i < files.length; i++) {
    if (gen !== activeGen) return;
    const kind = await classifyFile(files[i]);
    buckets[kind].push(files[i]);
  }

  const csvLists = [];
  const receiptTrips = [];
  const counters = {
    csvFilesRead: 0,
    csvTrips: 0,
    uberEmails: 0,
    parsedReceipts: 0,
    notRideReceipt: 0,
    failedCount: 0,
    lastCsvError: ""
  };

  // Allocate progress budget across active file categories (0..0.90 parsing, 0.90..1.0 clustering).
  const activeGroups =
    (buckets.zip.length ? 1 : 0) +
    (buckets.csv.length ? 1 : 0) +
    (buckets.mbox.length ? 1 : 0) +
    (buckets.eml.length ? 1 : 0);
  const groupSpan = activeGroups > 0 ? 0.9 / activeGroups : 0.9;
  let cursorPct = 0;

  // 1. ZIP archives (Uber data exports and Google Takeout archives)
  if (buckets.zip.length) {
    const perZip = groupSpan / buckets.zip.length;
    for (let i = 0; i < buckets.zip.length; i++) {
      if (gen !== activeGen) return;
      await processZipFile(
        buckets.zip[i],
        gen,
        cursorPct + i * perZip,
        perZip,
        emitProgress,
        counters,
        csvLists,
        receiptTrips
      );
    }
    cursorPct += groupSpan;
  }

  // 2. Multi-CSV files (read and merge ALL selected CSV files)
  if (buckets.csv.length) {
    const perCsv = groupSpan / buckets.csv.length;
    for (let i = 0; i < buckets.csv.length; i++) {
      if (gen !== activeGen) return;
      const f = buckets.csv[i];
      emitProgress(
        cursorPct + i * perCsv,
        buckets.csv.length === 1
          ? `Reading ${f.name}...`
          : `Reading CSV ${i + 1} of ${buckets.csv.length} (${f.name})...`
      );
      try {
        const text = await f.text();
        const parsed = tripsFromCSV(text);
        if (parsed && parsed.length) {
          csvLists.push(parsed);
          counters.csvFilesRead++;
          counters.csvTrips += parsed.length;
        }
      } catch (err) {
        counters.failedCount++;
        counters.lastCsvError = err?.message || counters.lastCsvError;
      }
    }
    cursorPct += groupSpan;
  }

  // 3. MBOX files (stream raw bytes as latin1 into linear SKIP_MODE mboxSplitter)
  if (buckets.mbox.length) {
    const perMbox = groupSpan / buckets.mbox.length;
    for (let i = 0; i < buckets.mbox.length; i++) {
      if (gen !== activeGen) return;
      await processMboxFile(
        buckets.mbox[i],
        gen,
        cursorPct + i * perMbox,
        perMbox,
        emitProgress,
        counters,
        receiptTrips
      );
    }
    cursorPct += groupSpan;
  }

  // 4. EML files (8-way concurrent single-pass reads)
  if (buckets.eml.length) {
    await processEmlFiles(buckets.eml, gen, cursorPct, groupSpan, emitProgress, counters, receiptTrips);
    cursorPct += groupSpan;
  }

  if (gen !== activeGen) return;

  emitProgress(0.93, "Merging trips and grouping nearby places...", true);

  const mergedReceipts = receiptTrips.length ? mergeTrips(receiptTrips) : [];
  const allLists = [...csvLists];
  if (mergedReceipts.length) allLists.push(mergedReceipts);

  const mergedAll = allLists.length ? mergeTripLists(...allLists) : [];

  if (!mergedAll.length) {
    let msg = "We could not find any Uber trips in those files.";
    if (counters.lastCsvError && !counters.uberEmails) {
      msg = counters.lastCsvError;
    } else if (counters.uberEmails > 0) {
      msg = `We read ${counters.uberEmails.toLocaleString("en-US")} emails but found no Uber ride receipts in them.`;
    }
    self.postMessage({ type: "error", gen, message: msg });
    return;
  }

  const clustered = clusterPlaces(mergedAll);
  if (gen !== activeGen) return;

  emitProgress(1, `Ready: ${clustered.length.toLocaleString("en-US")} trips imported.`, true);

  const summary = {
    totalTrips: clustered.length,
    filesCount: files.length,
    fileNames: files.map((f) => f.name),
    csvFilesRead: counters.csvFilesRead,
    sources: {
      csv: counters.csvTrips,
      receipt: mergedReceipts.length
    },
    hasCsv: counters.csvTrips > 0,
    hasReceipts: mergedReceipts.length > 0,
    receiptsOnly: mergedReceipts.length > 0 && counters.csvTrips === 0,
    uberEmails: counters.uberEmails,
    parsedReceipts: counters.parsedReceipts,
    notRideReceipt: counters.notRideReceipt,
    failedCount: counters.failedCount
  };

  self.postMessage({ type: "done", gen, trips: clustered, summary });
}

self.onmessage = async (event) => {
  const data = event?.data;
  if (!data || data.type !== "import-files") return;
  const gen = data.gen ?? 0;
  try {
    await handleImportFiles(gen, data.files);
  } catch (err) {
    if (gen !== activeGen) return;
    self.postMessage({
      type: "error",
      gen,
      message: err?.message || "Could not read those files."
    });
  }
};
