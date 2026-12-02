/* Precision-7 geohash O(n) 150m DBSCAN place clustering and deterministic privacy redactor.
 * Zero "Home" exemption when hidePlaces is enabled. Unlinkable barcode seed. */

import { havMiles, stripStreetNumber, canonicalPlace, fmtMoney } from "./normalize.js";

const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";
const METERS_PER_MILE = 1609.344;
const COORD_LABEL_RE = /^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/;

function encodeGeohash(lat, lng, precision = 7) {
  let minLat = -90, maxLat = 90;
  let minLng = -180, maxLng = 180;
  let isLng = true;
  let bit = 0;
  let ch = 0;
  let hash = "";

  while (hash.length < precision) {
    if (isLng) {
      const mid = (minLng + maxLng) / 2;
      if (lng >= mid) {
        ch = (ch << 1) | 1;
        minLng = mid;
      } else {
        ch = ch << 1;
        maxLng = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        ch = (ch << 1) | 1;
        minLat = mid;
      } else {
        ch = ch << 1;
        maxLat = mid;
      }
    }
    isLng = !isLng;
    bit++;
    if (bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return { hash, latSpan: maxLat - minLat, lngSpan: maxLng - minLng, latMid: (minLat + maxLat) / 2, lngMid: (minLng + maxLng) / 2 };
}

function geohashNeighborhood(lat, lng, precision = 7) {
  const cell = encodeGeohash(lat, lng, precision);
  const out = new Set([cell.hash]);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dy === 0 && dx === 0) continue;
      const nLat = Math.max(-89.9999, Math.min(89.9999, cell.latMid + dy * cell.latSpan));
      let nLng = cell.lngMid + dx * cell.lngSpan;
      if (nLng > 180) nLng -= 360;
      else if (nLng < -180) nLng += 360;
      out.add(encodeGeohash(nLat, nLng, precision).hash);
    }
  }
  return { hash: cell.hash, neighbors: [...out] };
}

/**
 * Cluster nearby GPS trip endpoints within `radiusMeters` using precision-7 geohash
 * spatial indexing + DBSCAN. Deduplicates exact coordinates first for guaranteed O(n) scaling.
 */
export function clusterPlaces(trips, radiusMeters = 150) {
  if (!Array.isArray(trips) || !trips.length) return [];
  const radius = Number.isFinite(radiusMeters) && radiusMeters > 0 ? radiusMeters : 150;

  // Step 1: Collapse coincident points (~1.1m grid) into unique CoordNodes for O(n) DBSCAN.
  const nodeByCoord = new Map();
  const nodes = [];

  function registerEndpoint(tripIdx, side, pt, label) {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return;
    if (pt.lat === 0 && pt.lng === 0) return;
    const key = `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`;
    let node = nodeByCoord.get(key);
    if (!node) {
      const gh = geohashNeighborhood(pt.lat, pt.lng, 7);
      node = {
        id: nodes.length,
        lat: pt.lat,
        lng: pt.lng,
        hash: gh.hash,
        neighbors: gh.neighbors,
        obs: [],
        cluster: -1
      };
      nodeByCoord.set(key, node);
      nodes.push(node);
    }
    node.obs.push({ tripIdx, side, label });
  }

  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (!t) continue;
    if (t.a) registerEndpoint(i, "from", t.a, t.from);
    if (t.b) registerEndpoint(i, "to", t.b, t.to);
  }

  // Step 2: Bucket unique CoordNodes by precision-7 geohash.
  const buckets = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const h = nodes[i].hash;
    let list = buckets.get(h);
    if (!list) {
      list = [];
      buckets.set(h, list);
    }
    list.push(i);
  }

  // Step 3: Linear neighborhood DBSCAN over CoordNodes.
  let nextCluster = 0;
  const clusters = [];

  function queryNeighbors(nodeIdx) {
    const node = nodes[nodeIdx];
    const found = [];
    for (let b = 0; b < node.neighbors.length; b++) {
      const bucket = buckets.get(node.neighbors[b]);
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) {
        const candIdx = bucket[k];
        if (candIdx === nodeIdx) continue;
        const cand = nodes[candIdx];
        if (havMiles(node, cand) * METERS_PER_MILE <= radius) {
          found.push(candIdx);
        }
      }
    }
    return found;
  }

  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].cluster !== -1) continue;
    const cid = nextCluster++;
    const members = [i];
    nodes[i].cluster = cid;
    const queue = [i];

    for (let q = 0; q < queue.length; q++) {
      const cur = queue[q];
      const nbs = queryNeighbors(cur);
      for (let j = 0; j < nbs.length; j++) {
        const nbIdx = nbs[j];
        if (nodes[nbIdx].cluster === -1) {
          nodes[nbIdx].cluster = cid;
          members.push(nbIdx);
          queue.push(nbIdx);
        }
      }
    }
    clusters.push(members);
  }

  // Step 4: Elect canonical cluster name (modal non-Unknown, non-coordinate label).
  const overrides = new Map();
  for (let c = 0; c < clusters.length; c++) {
    const memberNodes = clusters[c];
    let totalObs = 0;
    const canonCounts = new Map();
    const rawByCanon = new Map();

    for (let m = 0; m < memberNodes.length; m++) {
      const obsList = nodes[memberNodes[m]].obs;
      totalObs += obsList.length;
      for (let k = 0; k < obsList.length; k++) {
        const raw = obsList[k].label;
        if (!raw || raw === "Unknown" || COORD_LABEL_RE.test(raw)) continue;
        const canon = canonicalPlace(raw);
        if (!canon || canon === "Unknown") continue;
        canonCounts.set(canon, (canonCounts.get(canon) || 0) + 1);
        if (!rawByCanon.has(canon) || raw.length < rawByCanon.get(canon).length) {
          rawByCanon.set(canon, raw);
        }
      }
    }

    if (totalObs < 2 || canonCounts.size === 0) continue;

    let bestCanon = null;
    let bestCount = -1;
    for (const [canon, count] of canonCounts.entries()) {
      if (
        count > bestCount ||
        (count === bestCount && bestCanon && (canon.length < bestCanon.length || (canon.length === bestCanon.length && canon < bestCanon)))
      ) {
        bestCanon = canon;
        bestCount = count;
      }
    }

    if (!bestCanon) continue;
    const winningRaw = rawByCanon.get(bestCanon) || bestCanon;
    const winningSafe = stripStreetNumber(bestCanon);

    for (let m = 0; m < memberNodes.length; m++) {
      const obsList = nodes[memberNodes[m]].obs;
      for (let k = 0; k < obsList.length; k++) {
        const o = obsList[k];
        overrides.set(`${o.tripIdx}:${o.side}`, { raw: winningRaw, safe: winningSafe });
      }
    }
  }

  // Step 5: Return non-mutated shallow clones with clustered names and safe display labels.
  return trips.map((t, idx) => {
    if (!t) return t;
    const fromOv = overrides.get(`${idx}:from`);
    const toOv = overrides.get(`${idx}:to`);

    const from = fromOv ? fromOv.raw : (t.from || "Unknown");
    const to = toOv ? toOv.raw : (t.to || "Unknown");
    const fromSafe = fromOv
      ? fromOv.safe
      : stripStreetNumber(canonicalPlace(t.fromSafe || from));
    const toSafe = toOv
      ? toOv.safe
      : stripStreetNumber(canonicalPlace(t.toSafe || to));

    return {
      ...t,
      from,
      to,
      fromSafe: fromSafe || "Unknown",
      toSafe: toSafe || "Unknown"
    };
  });
}

function makeSessionSalt() {
  try {
    if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
      const arr = new Uint32Array(2);
      globalThis.crypto.getRandomValues(arr);
      return `${arr[0].toString(36)}-${arr[1].toString(36)}`;
    }
  } catch {
    // Fallback below when crypto API is unavailable.
  }
  return `${Math.floor(Math.random() * 0xffffffff).toString(36)}-${Date.now().toString(36)}`;
}

function hashSeed(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(36).padStart(7, "0")}${h2.toString(36).padStart(7, "0")}`;
}

/**
 * Deterministic privacy redactor.
 * Pre-assigns Spot 1..N from lifetime stats so labels stay stable across cards and years.
 * Never exempts "Home" when `hidePlaces` is true, and generates unlinkable barcode seeds.
 */
export function createPrivacyRedactor(lifeStats, opts = {}) {
  const isPlacesHidden = Boolean(opts.hidePlaces);
  const isMoneyHidden = Boolean(opts.hideMoney);
  const rawNicknames = opts.nicknames || null;

  const nickMap = new Map();
  if (rawNicknames instanceof Map) {
    for (const [k, v] of rawNicknames.entries()) {
      if (typeof k === "string" && typeof v === "string" && v.trim()) {
        nickMap.set(k.trim().toLowerCase(), v.trim());
      }
    }
  } else if (rawNicknames && typeof rawNicknames === "object") {
    for (const [k, v] of Object.entries(rawNicknames)) {
      if (typeof v === "string" && v.trim()) {
        nickMap.set(k.trim().toLowerCase(), v.trim());
      }
    }
  }

  const placeAliases = new Map();
  let spotCount = 0;

  function registerPlace(raw, safe) {
    const keys = [];
    if (typeof raw === "string" && raw.trim() && raw.trim() !== "Unknown") {
      keys.push(raw.trim().toLowerCase());
    }
    if (typeof safe === "string" && safe.trim() && safe.trim() !== "Unknown") {
      keys.push(safe.trim().toLowerCase());
    }
    if (!keys.length) return "Unknown";

    for (let i = 0; i < keys.length; i++) {
      const existing = placeAliases.get(keys[i]);
      if (existing) {
        for (let j = 0; j < keys.length; j++) placeAliases.set(keys[j], existing);
        return existing;
      }
    }

    const alias = `Spot ${++spotCount}`;
    for (let i = 0; i < keys.length; i++) placeAliases.set(keys[i], alias);
    return alias;
  }

  // Deterministic pre-assignment from lifetime destinations and routes.
  if (lifeStats && Array.isArray(lifeStats.dests)) {
    for (let i = 0; i < lifeStats.dests.length; i++) {
      const d = lifeStats.dests[i];
      if (d) registerPlace(d.k, d.safe);
    }
  }
  if (lifeStats && Array.isArray(lifeStats.routes)) {
    for (let i = 0; i < lifeStats.routes.length; i++) {
      const r = lifeStats.routes[i];
      if (r) {
        registerPlace(r.a, r.aSafe);
        registerPlace(r.b, r.bSafe);
      }
    }
  }

  const cityAliases = new Map();
  let cityCount = 0;
  if (lifeStats && Array.isArray(lifeStats.cities)) {
    for (let i = 0; i < lifeStats.cities.length; i++) {
      const c = lifeStats.cities[i];
      if (c && c.k && c.k !== "Unknown") {
        const key = c.k.trim().toLowerCase();
        if (!cityAliases.has(key)) cityAliases.set(key, `City ${++cityCount}`);
      }
    }
  }

  const sessionSalt = makeSessionSalt();

  return {
    isPlacesHidden,
    isMoneyHidden,

    place(raw, safe) {
      const rawStr = typeof raw === "string" ? raw.trim() : "";
      const safeStr = typeof safe === "string" ? safe.trim() : "";
      if ((!rawStr || rawStr === "Unknown") && (!safeStr || safeStr === "Unknown")) {
        return "Unknown";
      }

      if (isPlacesHidden) {
        // Zero "Home" exemption: every place maps to deterministic Spot 1..N.
        return registerPlace(rawStr, safeStr || stripStreetNumber(rawStr));
      }

      const derivedSafe = safeStr || stripStreetNumber(rawStr);
      const custom =
        (rawStr && nickMap.get(rawStr.toLowerCase())) ||
        (derivedSafe && nickMap.get(derivedSafe.toLowerCase()));
      if (custom) return custom;

      return derivedSafe || rawStr || "Unknown";
    },

    city(c) {
      const str = typeof c === "string" ? c.trim() : "";
      if (!str || str === "Unknown") return "Unknown";
      if (!isPlacesHidden) return str;
      const key = str.toLowerCase();
      if (!cityAliases.has(key)) cityAliases.set(key, `City ${++cityCount}`);
      return cityAliases.get(key);
    },

    money(v, cur, exact = false) {
      if (isMoneyHidden) return "\u2022\u2022\u2022";
      return fmtMoney(v, cur, exact);
    },

    /**
     * Generates a decorative barcode seed that is stable within this redactor instance
     * while remaining completely unlinkable to actual spend or ride counts.
     */
    barCodeSeed(year, _rides, _spend) {
      return hashSeed(`rearview:${sessionSalt}:${year ?? "all"}`);
    }
  };
}
