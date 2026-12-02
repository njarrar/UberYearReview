/* Rearview: zero-dependency ES module ZIP reader and Store ZIP writer.
 *
 * - extractZipEntries(arrayBuffer, filterFn): reads Uber Data Download ZIPs and
 *   Google Takeout archives using Store (0) and raw Deflate (8) via browser
 *   DecompressionStream('deflate-raw') with node:zlib fallback for Node tests.
 * - buildStoreZip(files): packages already-compressed PNG cards into a valid
 *   Store-mode (method 0) ZIP archive with IEEE CRC32 checksums.
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;

const MAX_ENTRIES = 2000;
const MAX_ENTRY_BYTES = 250 * 1024 * 1024;
const MAX_COMMENT = 65535;

const textEncoder = new TextEncoder();
const textDecoderUtf8 = new TextDecoder("utf-8", { fatal: false });

let crcTableCache = null;

function getCrcTable() {
  if (crcTableCache) return crcTableCache;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  crcTableCache = table;
  return table;
}

function crc32(bytes) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (typeof input === "string") return textEncoder.encode(input);
  throw new TypeError("Expected an ArrayBuffer, TypedArray, or string.");
}

function isUnsafeOrIgnoredPath(rawName) {
  if (!rawName || rawName.indexOf("\0") >= 0) return true;
  const name = rawName.replace(/\\/g, "/");
  if (name.endsWith("/")) return true;
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return true;
  const parts = name.split("/");
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (seg === "..") return true;
    if (seg === "__MACOSX" || seg === ".DS_Store") return true;
  }
  const base = parts[parts.length - 1];
  if (!base || base.startsWith("._")) return true;
  return false;
}

function findEocd(view, len) {
  if (len < 22) return -1;
  const minPos = Math.max(0, len - 22 - MAX_COMMENT);
  for (let pos = len - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) !== SIG_EOCD) continue;
    const commentLen = view.getUint16(pos + 20, true);
    if (pos + 22 + commentLen === len) return pos;
  }
  return -1;
}

function readUint64AsNumber(view, offset) {
  const lo = view.getUint32(offset, true);
  const hi = view.getUint32(offset + 4, true);
  const val = hi * 4294967296 + lo;
  if (!Number.isSafeInteger(val)) {
    throw new Error("ZIP64 offset exceeds JavaScript safe integer range.");
  }
  return val;
}

function parseZip64Extra(view, extraStart, extraLen, fields) {
  let pos = extraStart;
  const end = extraStart + extraLen;
  while (pos + 4 <= end) {
    const headerId = view.getUint16(pos, true);
    const dataSize = view.getUint16(pos + 2, true);
    pos += 4;
    if (pos + dataSize > end) break;
    if (headerId === 0x0001) {
      let cur = pos;
      const limit = pos + dataSize;
      if (fields.uncompSize === 0xffffffff && cur + 8 <= limit) {
        fields.uncompSize = readUint64AsNumber(view, cur);
        cur += 8;
      }
      if (fields.compSize === 0xffffffff && cur + 8 <= limit) {
        fields.compSize = readUint64AsNumber(view, cur);
        cur += 8;
      }
      if (fields.localHeaderOffset === 0xffffffff && cur + 8 <= limit) {
        fields.localHeaderOffset = readUint64AsNumber(view, cur);
        cur += 8;
      }
      break;
    }
    pos += dataSize;
  }
}

async function inflateRawWithLimit(compBytes, maxBytes, entryName) {
  if (typeof DecompressionStream === "function") {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();

    const writePromise = (async () => {
      try {
        await writer.write(compBytes);
        await writer.close();
      } catch {
        // Reader abort or corrupt stream error will surface on the reader side.
      }
    })();

    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`ZIP entry exceeds 250 MB safety limit: ${entryName}`);
        }
        chunks.push(value);
      }
    } finally {
      await writePromise.catch(() => {});
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return out;
  }

  // Fallback for Node test environments without global DecompressionStream.
  try {
    const modName = "node:zlib";
    const zlib = await import(modName);
    const buf = zlib.inflateRawSync(compBytes, { maxOutputLength: maxBytes });
    if (buf.byteLength > maxBytes) {
      throw new Error(`ZIP entry exceeds 250 MB safety limit: ${entryName}`);
    }
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch (err) {
    if (err && /safety limit|maxOutputLength/i.test(String(err.message || ""))) {
      throw new Error(`ZIP entry exceeds 250 MB safety limit: ${entryName}`);
    }
    throw new Error(`Failed to decompress ZIP entry (${entryName}): ${err?.message || "unsupported environment"}`);
  }
}

/**
 * Extract matching entries from a ZIP archive ArrayBuffer.
 * @param {ArrayBuffer | ArrayBufferView} arrayBuffer
 * @param {(name: string) => boolean} [filterFn]
 * @returns {Promise<Array<{ name: string, bytes: Uint8Array }>>}
 */
export async function extractZipEntries(arrayBuffer, filterFn) {
  const bytes = toUint8Array(arrayBuffer);
  const len = bytes.byteLength;
  const view = new DataView(bytes.buffer, bytes.byteOffset, len);

  const eocdPos = findEocd(view, len);
  if (eocdPos < 0) {
    throw new Error("This file is not a valid ZIP archive.");
  }

  let totalEntries = view.getUint16(eocdPos + 10, true);
  let cdSize = view.getUint32(eocdPos + 12, true);
  let cdOffset = view.getUint32(eocdPos + 16, true);

  // Support ZIP64 archives (e.g., large Google Takeout exports).
  if (
    (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocdPos >= 20 &&
    view.getUint32(eocdPos - 20, true) === SIG_ZIP64_LOCATOR
  ) {
    const z64Offset = readUint64AsNumber(view, eocdPos - 12);
    if (z64Offset + 56 <= len && view.getUint32(z64Offset, true) === SIG_ZIP64_EOCD) {
      totalEntries = readUint64AsNumber(view, z64Offset + 32);
      cdSize = readUint64AsNumber(view, z64Offset + 40);
      cdOffset = readUint64AsNumber(view, z64Offset + 48);
    }
  }

  if (totalEntries > MAX_ENTRIES) {
    throw new Error(`ZIP archive has too many entries (limit is ${MAX_ENTRIES.toLocaleString("en-US")}).`);
  }
  if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > len) {
    throw new Error("ZIP archive directory is truncated or corrupted.");
  }

  const cdEnd = cdOffset + cdSize;
  const results = [];
  let offset = cdOffset;
  let seen = 0;

  while (offset + 46 <= cdEnd && seen < totalEntries) {
    if (view.getUint32(offset, true) !== SIG_CENTRAL) {
      throw new Error("ZIP archive central directory header is corrupted.");
    }
    seen++;
    if (seen > MAX_ENTRIES) {
      throw new Error(`ZIP archive has too many entries (limit is ${MAX_ENTRIES.toLocaleString("en-US")}).`);
    }

    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const fields = {
      compSize: view.getUint32(offset + 20, true),
      uncompSize: view.getUint32(offset + 24, true),
      localHeaderOffset: view.getUint32(offset + 42, true)
    };
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);

    const nameStart = offset + 46;
    const extraStart = nameStart + nameLen;
    const nextOffset = extraStart + extraLen + commentLen;
    if (nextOffset > cdEnd) {
      throw new Error("ZIP archive central directory entry is truncated.");
    }

    const name = textDecoderUtf8.decode(bytes.subarray(nameStart, extraStart));
    if (
      fields.compSize === 0xffffffff ||
      fields.uncompSize === 0xffffffff ||
      fields.localHeaderOffset === 0xffffffff
    ) {
      parseZip64Extra(view, extraStart, extraLen, fields);
    }

    offset = nextOffset;

    if (isUnsafeOrIgnoredPath(name)) continue;
    const normalizedName = name.replace(/\\/g, "/");
    if (typeof filterFn === "function" && !filterFn(normalizedName)) continue;

    if ((flags & 1) !== 0) {
      throw new Error(`Password-protected ZIP entry is not supported: ${normalizedName}`);
    }
    if (fields.uncompSize > MAX_ENTRY_BYTES) {
      throw new Error(`ZIP entry exceeds 250 MB safety limit: ${normalizedName}`);
    }

    const lfh = fields.localHeaderOffset;
    if (lfh < 0 || lfh + 30 > len || view.getUint32(lfh, true) !== SIG_LOCAL) {
      throw new Error(`ZIP local file header is invalid for: ${normalizedName}`);
    }
    const lfhNameLen = view.getUint16(lfh + 26, true);
    const lfhExtraLen = view.getUint16(lfh + 28, true);
    const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + fields.compSize;
    if (dataStart < 0 || dataEnd < dataStart || dataEnd > len) {
      throw new Error(`ZIP file data is truncated for: ${normalizedName}`);
    }

    const compSlice = bytes.subarray(dataStart, dataEnd);
    let outBytes;
    if (method === 0) {
      if (compSlice.byteLength > MAX_ENTRY_BYTES) {
        throw new Error(`ZIP entry exceeds 250 MB safety limit: ${normalizedName}`);
      }
      outBytes = new Uint8Array(compSlice.byteLength);
      outBytes.set(compSlice);
    } else if (method === 8) {
      outBytes = await inflateRawWithLimit(compSlice, MAX_ENTRY_BYTES, normalizedName);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for: ${normalizedName}`);
    }

    results.push({ name: normalizedName, bytes: outBytes });
  }

  return results;
}

function dosTimestamp(date = new Date()) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

/**
 * Build a standard Store-mode (method 0) ZIP archive from in-memory files.
 * Ideal for already-compressed PNG images.
 * @param {Array<{ name: string, bytes: Uint8Array | ArrayBuffer | string }>} files
 * @returns {Uint8Array}
 */
export function buildStoreZip(files) {
  const list = Array.isArray(files) ? files : [];
  const { dosDate, dosTime } = dosTimestamp();

  const prepared = list.map((f, idx) => {
    const safeName = String(f?.name || `file-${idx + 1}`).replace(/\\/g, "/").replace(/^\/+/, "");
    const nameBytes = textEncoder.encode(safeName);
    const data = toUint8Array(f?.bytes ?? new Uint8Array(0));
    const crc = crc32(data);
    return { nameBytes, data, crc, localOffset: 0 };
  });

  let localTotal = 0;
  let cdTotal = 0;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    item.localOffset = localTotal;
    localTotal += 30 + item.nameBytes.length + item.data.length;
    cdTotal += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + cdTotal + 22);
  const view = new DataView(out.buffer);
  let pos = 0;

  // Write Local File Headers and file payloads.
  for (let i = 0; i < prepared.length; i++) {
    const { nameBytes, data, crc } = prepared[i];
    view.setUint32(pos, SIG_LOCAL, true);
    view.setUint16(pos + 4, 20, true); // version needed
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true); // Store method
    view.setUint16(pos + 10, dosTime, true);
    view.setUint16(pos + 12, dosDate, true);
    view.setUint32(pos + 14, crc, true);
    view.setUint32(pos + 18, data.length, true);
    view.setUint32(pos + 22, data.length, true);
    view.setUint16(pos + 26, nameBytes.length, true);
    view.setUint16(pos + 28, 0, true); // extra length
    pos += 30;
    out.set(nameBytes, pos);
    pos += nameBytes.length;
    out.set(data, pos);
    pos += data.length;
  }

  const cdOffset = pos;

  // Write Central Directory Headers.
  for (let i = 0; i < prepared.length; i++) {
    const { nameBytes, data, crc, localOffset } = prepared[i];
    view.setUint32(pos, SIG_CENTRAL, true);
    view.setUint16(pos + 4, 20, true); // version made by
    view.setUint16(pos + 6, 20, true); // version needed
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(pos + 10, 0, true); // Store method
    view.setUint16(pos + 12, dosTime, true);
    view.setUint16(pos + 14, dosDate, true);
    view.setUint32(pos + 16, crc, true);
    view.setUint32(pos + 20, data.length, true);
    view.setUint32(pos + 24, data.length, true);
    view.setUint16(pos + 28, nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // extra length
    view.setUint16(pos + 32, 0, true); // comment length
    view.setUint16(pos + 34, 0, true); // disk start
    view.setUint16(pos + 36, 0, true); // internal attrs
    view.setUint32(pos + 38, 0, true); // external attrs
    view.setUint32(pos + 42, localOffset, true);
    pos += 46;
    out.set(nameBytes, pos);
    pos += nameBytes.length;
  }

  // Write End of Central Directory record.
  view.setUint32(pos, SIG_EOCD, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, cdTotal, true);
  view.setUint32(pos + 16, cdOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}
