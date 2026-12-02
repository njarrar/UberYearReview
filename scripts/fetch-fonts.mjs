#!/usr/bin/env node
/**
 * Build-time font vendoring utility for Rearview.
 *
 * Downloads the 5 subsetted Latin WOFF2 binaries declared in app/fonts/fonts.css
 * so that Rearview serves all fonts from 'self' with zero external font calls
 * at runtime.
 *
 * Usage:
 *   npm run fetch-fonts
 *   node scripts/fetch-fonts.mjs --dry-run
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(__dirname, "..", "app", "fonts");
const DRY_RUN = process.argv.includes("--dry-run");

// Modern WOFF2-capable desktop UA so upstream CSS returns subsetted .woff2 URLs.
const WOFF2_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const TARGETS = [
  {
    file: "overpass-var.woff2",
    cssUrl: "https://fonts.googleapis.com/css2?family=Overpass:wght@400..800&display=swap",
    weightMatch: "400 800",
    label: "Overpass Variable (400-800, Latin)",
  },
  {
    file: "overpass-mono-500.woff2",
    cssUrl: "https://fonts.googleapis.com/css2?family=Overpass+Mono:wght@500&display=swap",
    weightMatch: "500",
    label: "Overpass Mono 500 (Latin)",
  },
  {
    file: "overpass-mono-700.woff2",
    cssUrl: "https://fonts.googleapis.com/css2?family=Overpass+Mono:wght@700&display=swap",
    weightMatch: "700",
    label: "Overpass Mono 700 (Latin)",
  },
  {
    file: "barlow-condensed-700.woff2",
    cssUrl: "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&display=swap",
    weightMatch: "700",
    label: "Barlow Condensed 700 (Latin)",
  },
  {
    file: "caveat-700.woff2",
    cssUrl: "https://fonts.googleapis.com/css2?family=Caveat:wght@700&display=swap",
    weightMatch: "700",
    label: "Caveat 700 (Latin)",
  },
];

/**
 * Extracts the Latin subset WOFF2 URL from a CSS2 response.
 * Prefers the block labeled "latin", falling back to the last matching @font-face block.
 */
function extractLatinWoff2Url(cssText, weightMatch) {
  const re = /(?:\/\*\s*([^*]+?)\s*\*\/\s*)?@font-face\s*\{([^}]+)\}/gi;
  let fallbackUrl = null;
  let match;

  while ((match = re.exec(cssText)) !== null) {
    const subset = (match[1] || "").trim().toLowerCase();
    const block = match[2];
    const urlMatch = /src:\s*url\(([^)]+\.woff2)\)\s*format\(['"]woff2['"]\)/i.exec(block);
    if (!urlMatch) continue;

    const cleanUrl = urlMatch[1].replace(/^['"]|['"]$/g, "");
    const hasWeight = !weightMatch || block.includes(`font-weight: ${weightMatch}`);
    if (hasWeight) fallbackUrl = cleanUrl;
    if (subset === "latin" && hasWeight) return cleanUrl;
  }

  return fallbackUrl;
}

function assertValidWoff2(bytes, fileName) {
  // WOFF2 signature is ASCII "wOF2" (0x77 0x4F 0x46 0x32).
  if (
    bytes.length < 48 ||
    bytes[0] !== 0x77 ||
    bytes[1] !== 0x4f ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x32
  ) {
    throw new Error(`${fileName}: downloaded payload is not a valid WOFF2 binary`);
  }
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": WOFF2_UA } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

async function fetchBytes(url) {
  const res = await fetch(url, { headers: { "User-Agent": WOFF2_UA } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function main() {
  await fs.mkdir(FONTS_DIR, { recursive: true });
  console.log(`Target directory: ${FONTS_DIR}`);

  if (DRY_RUN) {
    console.log("Dry run mode. Would vendor these 5 local WOFF2 files:");
    for (const t of TARGETS) {
      console.log(`  - ${t.file} (${t.label})`);
    }
    return;
  }

  let totalBytes = 0;

  for (const target of TARGETS) {
    const css = await fetchText(target.cssUrl);
    const woff2Url = extractLatinWoff2Url(css, target.weightMatch);
    if (!woff2Url) {
      throw new Error(`Could not locate Latin WOFF2 URL for ${target.file}`);
    }

    const bytes = await fetchBytes(woff2Url);
    assertValidWoff2(bytes, target.file);

    const outPath = path.join(FONTS_DIR, target.file);
    await fs.writeFile(outPath, bytes);

    const sha = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    totalBytes += bytes.length;
    console.log(
      `  [ok] ${target.file.padEnd(26)} ${(bytes.length / 1024).toFixed(1).padStart(6)} KB  sha256:${sha}`
    );
  }

  console.log(`Done. Vendored ${TARGETS.length} files (${(totalBytes / 1024).toFixed(1)} KB total).`);
}

main().catch((err) => {
  console.error(`fetch-fonts failed: ${err.message}`);
  process.exit(1);
});
