/**
 * Accessible SVG bar charts, weekly pickup heatmap, and passport route map / constellation.
 * Enforces proportional viewBox widths (640 / 450 / 360) so side-by-side charts share identical baselines and font sizes.
 */

import { esc, n0, plural, cityToIata } from "../domain/normalize.js";
import { DOW, DOW_LONG } from "../domain/time.js";

function niceMax(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function hourLabel(h) {
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function hourLong(h) {
  if (h === 0) return "12:00 AM";
  if (h === 12) return "12:00 PM";
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`;
}

/**
 * Renders a responsive, accessible SVG bar chart.
 * @param {object} opts
 * @param {number[]} opts.vals
 * @param {string[]} opts.labels
 * @param {(v:number, i:number)=>string} opts.fmt
 * @param {(i:number)=>string} opts.tipLabel
 * @param {number} [opts.labelEvery=1]
 * @param {(v:number)=>string} [opts.axisFmt]
 * @param {((peakIdx:number)=>string)|null} [opts.note=null]
 * @param {number|null} [opts.mark=null]
 * @param {number} [opts.viewW=640]
 * @param {number} [opts.viewH]
 * @param {boolean} [opts.mobile]
 * @param {boolean} [opts.clickable=false]
 * @param {Array<string|number>} [opts.keys]
 * @param {number} [opts.activeIndex=-1]
 * @param {string} [opts.title="Bar chart"]
 * @param {boolean} [opts.hideAxis=false]
 */
export function renderBarChart(opts) {
  const {
    vals = [],
    labels = [],
    fmt = v => n0(v),
    tipLabel = i => String(labels[i] ?? i),
    labelEvery = 1,
    axisFmt = fmt,
    note = null,
    mark = null,
    clickable = false,
    keys = [],
    activeIndex = -1,
    title = "Bar chart",
    hideAxis = false
  } = opts || {};

  if (!vals.length) {
    return `<p class="note">No data for this range.</p>`;
  }

  const isMobile = typeof opts.mobile === "boolean"
    ? opts.mobile
    : (typeof window !== "undefined" && window.innerWidth < 640);

  const W = isMobile ? 360 : (opts.viewW || 640);
  const H = isMobile ? (note ? 220 : 196) : (opts.viewH || (note ? 272 : 230));
  const L = hideAxis ? 14 : (isMobile ? 46 : 56);
  const R = 12;
  const B = 26;
  const T = note ? (isMobile ? 44 : 52) : 14;
  const iw = Math.max(40, W - L - R);
  const ih = Math.max(40, H - B - T);

  const maxVal = Math.max(...vals, 0);
  const peakIdx = mark !== null && mark !== undefined
    ? mark
    : (maxVal > 0 ? vals.indexOf(maxVal) : -1);
  const axisMax = niceMax(maxVal);

  const slotW = iw / vals.length;
  const gap = Math.min(6, slotW * 0.25);
  const maxBarW = isMobile ? 40 : 64;
  const barW = Math.max(2, Math.min(slotW - gap, maxBarW));
  const effEvery = isMobile && vals.length > 14 ? Math.max(labelEvery, 6) : labelEvery;

  let g = "";

  // Horizontal gridlines and Y-axis ticks
  for (let i = 0; i <= 4; i++) {
    const v = (axisMax * i) / 4;
    const y = T + ih - (ih * i) / 4;
    g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    if (!hideAxis) {
      g += `<text x="${L - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(axisFmt(v))}</text>`;
    }
  }

  // Bars
  vals.forEach((rawV, i) => {
    const v = Number.isFinite(rawV) && rawV > 0 ? rawV : 0;
    const slotX = L + i * slotW;
    const x = slotX + (slotW - barW) / 2;
    const bh = maxVal > 0 ? (v / axisMax) * ih : 0;
    const y = T + ih - bh;
    const rad = Math.min(4, barW / 2, bh);
    const d = bh > 0
      ? `M${x.toFixed(1)},${(T + ih).toFixed(1)} V${(y + rad).toFixed(1)} Q${x.toFixed(1)},${y.toFixed(1)} ${(x + rad).toFixed(1)},${y.toFixed(1)} H${(x + barW - rad).toFixed(1)} Q${(x + barW).toFixed(1)},${y.toFixed(1)} ${(x + barW).toFixed(1)},${(y + rad).toFixed(1)} V${(T + ih).toFixed(1)} Z`
      : "";

    const tipText = `${tipLabel(i)}: ${fmt(v, i)}`;
    const isPeak = i === peakIdx && v > 0;
    const isSelected = i === activeIndex;
    const keyAttr = keys[i] !== undefined ? ` data-bar-key="${esc(keys[i])}"` : "";
    const barClasses = `bar${isPeak ? " peak" : ""}${isSelected ? " selected" : ""}`;

    if (clickable) {
      g += `<g class="bar-btn${isSelected ? " is-selected" : ""}" tabindex="0" role="button" aria-pressed="${isSelected ? "true" : "false"}" aria-label="${esc(tipText)}" data-bar-idx="${i}"${keyAttr} data-tip="${esc(tipText)}">`
        + `<rect class="hit" x="${slotX.toFixed(1)}" y="${T}" width="${slotW.toFixed(1)}" height="${ih}"/>`
        + (d ? `<path class="${barClasses}" d="${d}"/>` : "")
        + `</g>`;
    } else {
      g += `<g tabindex="0" role="img" aria-label="${esc(tipText)}" data-tip="${esc(tipText)}">`
        + `<rect class="hit" x="${slotX.toFixed(1)}" y="${T}" width="${slotW.toFixed(1)}" height="${ih}"/>`
        + (d ? `<path class="${barClasses}" d="${d}"/>` : "")
        + `</g>`;
    }

    if (i % effEvery === 0) {
      g += `<text x="${(slotX + slotW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(labels[i] ?? "")}</text>`;
    }
  });

  // Handwritten peak callout annotation, strictly clamped inside the viewBox
  if (note && peakIdx >= 0 && peakIdx < vals.length && vals[peakIdx] > 0) {
    const noteText = String(note(peakIdx) || "");
    if (noteText) {
      const cx = L + peakIdx * slotW + slotW / 2;
      const top = T + ih - (vals[peakIdx] / axisMax) * ih;
      const estW = Math.min(iw * 0.72, noteText.length * (isMobile ? 9.5 : 11.2));
      const padX = 6;
      const rightSpace = (W - R - padX) - (cx + 22);
      const leftSpace = (cx - 22) - (L + padX);

      let tx;
      let anchor;
      let curveEndX;
      if (rightSpace >= estW) {
        anchor = "start";
        tx = Math.min(cx + 24, W - R - padX - estW);
        curveEndX = tx - 4;
      } else if (leftSpace >= estW) {
        anchor = "end";
        tx = Math.max(cx - 24, L + padX + estW);
        curveEndX = tx + 4;
      } else {
        anchor = "middle";
        const minMid = L + padX + estW / 2;
        const maxMid = W - R - padX - estW / 2;
        tx = Math.max(minMid, Math.min(cx, maxMid));
        curveEndX = cx;
      }

      const textY = isMobile ? 20 : 26;
      const arrowTipY = Math.max(textY + 10, top - 6);
      const ctrlX = (curveEndX + cx) / 2;
      const ctrlY = Math.min(textY + 4, arrowTipY - 12);

      g += `<g class="note" aria-hidden="true">`
        + `<path d="M${curveEndX.toFixed(1)},${(textY + 2).toFixed(1)} Q${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${cx.toFixed(1)},${arrowTipY.toFixed(1)}"/>`
        + `<path d="M${(cx - 5).toFixed(1)},${(arrowTipY - 7).toFixed(1)} L${cx.toFixed(1)},${(arrowTipY + 1).toFixed(1)} L${(cx + 5).toFixed(1)},${(arrowTipY - 6).toFixed(1)}"/>`
        + `<text x="${tx.toFixed(1)}" y="${textY}" text-anchor="${anchor}">${esc(noteText)}</text>`
        + `</g>`;
    }
  }

  const peakSummary = peakIdx >= 0 && vals[peakIdx] > 0
    ? ` Peak at ${tipLabel(peakIdx)} with ${fmt(vals[peakIdx], peakIdx)}.`
    : " All values are zero.";
  const ariaSummary = `${title}. ${vals.length} ${plural(vals.length, "bar", "bars")}.${peakSummary}`;

  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(ariaSummary)}">${g}</svg>`;
}

/**
 * Renders the 7x24 weekly pickup heatmap with monotonic numeric bucket thresholds.
 * @param {HTMLElement} heatEl
 * @param {HTMLElement} legendEl
 * @param {object} stats
 */
export function renderHeatmap(heatEl, legendEl, stats) {
  if (!heatEl || !stats || !Array.isArray(stats.heat)) return;

  const flat = stats.heat.flat();
  const hmax = Math.max(...flat, 0);
  const isNarrow = typeof window !== "undefined" && window.innerWidth < 640;
  const labelStep = isNarrow ? 6 : 3;

  // Monotonic non-overlapping bucket thresholds
  let t1 = 1;
  let t2 = 2;
  let t3 = 3;
  let buckets;

  if (hmax <= 4) {
    t1 = 1;
    t2 = 2;
    t3 = 3;
    buckets = ["0", "1", "2", "3", "4+"];
  } else {
    t1 = Math.max(1, Math.round(hmax * 0.25));
    t2 = Math.max(t1 + 1, Math.round(hmax * 0.5));
    t3 = Math.max(t2 + 1, Math.round(hmax * 0.75));
    const rng = (lo, hi) => (lo === hi ? String(lo) : `${lo}-${hi}`);
    buckets = ["0", rng(1, t1), rng(t1 + 1, t2), rng(t2 + 1, t3), `${t3 + 1}+`];
  }

  const levelOf = v => {
    if (!v || v <= 0) return 0;
    if (v <= t1) return 1;
    if (v <= t2) return 2;
    if (v <= t3) return 3;
    return 4;
  };

  let peakDay = 1;
  let peakHour = 0;
  let peakCount = 0;
  for (let w = 0; w < 7; w++) {
    for (let h = 0; h < 24; h++) {
      const c = stats.heat[w]?.[h] || 0;
      if (c > peakCount) {
        peakCount = c;
        peakDay = w;
        peakHour = h;
      }
    }
  }

  let html = `<span aria-hidden="true"></span>`
    + Array.from({ length: 24 }, (_, h) => `<span class="hl" aria-hidden="true">${h % labelStep === 0 ? esc(hourLabel(h)) : ""}</span>`).join("");

  const order = [1, 2, 3, 4, 5, 6, 0];
  for (const w of order) {
    html += `<span class="lab" aria-hidden="true">${esc(DOW[w])}</span>`;
    const row = stats.heat[w] || Array(24).fill(0);
    for (let h = 0; h < 24; h++) {
      const v = row[h] || 0;
      const lvl = levelOf(v);
      const tipText = `${DOW_LONG[w]}, ${hourLong(h)}: ${n0(v)} ${plural(v, "ride", "rides")}`;
      html += `<span class="c s${lvl}" tabindex="0" role="img" data-tip="${esc(tipText)}" aria-label="${esc(tipText)}"></span>`;
    }
  }

  const summary = peakCount > 0
    ? `Weekly pickup heatmap across 7 days and 24 hours. Peak pickup time is ${DOW_LONG[peakDay]} at ${hourLong(peakHour)} with ${n0(peakCount)} ${plural(peakCount, "ride", "rides")}.`
    : "Weekly pickup heatmap across 7 days and 24 hours with no rides recorded.";

  heatEl.setAttribute("role", "region");
  heatEl.setAttribute("aria-label", summary);
  heatEl.innerHTML = html;

  if (legendEl) {
    legendEl.innerHTML = `<span class="legend-cap">Rides:</span>`
      + buckets.map((lab, i) => `<span class="legend-item"><i class="sw s${i}" style="background:var(--heat-${i})" aria-hidden="true"></i><span>${esc(lab)}</span></span>`).join("");
  }
}

/**
 * Renders the Card 13 Passport map visual:
 * 1) Redacted radar grid when hidePlaces is ON (zero GPS/city leak).
 * 2) Real GPS route map with radar graticules & terracotta #B84312 paths when hasMapPoints && !hidePlaces.
 * 3) Stylized City-Stamp Constellation when !hasMapPoints && !hidePlaces (receipts-only mode).
 */
export function renderRouteMapSvg(stats, redactor) {
  const W = 300;
  const H = 170;
  const cities = Array.isArray(stats?.cities) ? stats.cities : [];
  const cityCount = cities.length;

  // Shared subtle radar graticule background
  const graticule = (() => {
    let bg = "";
    for (let x = 30; x < W; x += 30) {
      bg += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="rgba(22,34,48,0.08)" stroke-width="0.7"/>`;
    }
    for (let y = 28; y < H; y += 28) {
      bg += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="rgba(22,34,48,0.08)" stroke-width="0.7"/>`;
    }
    bg += `<circle cx="${W / 2}" cy="${H / 2}" r="42" fill="none" stroke="rgba(22,34,48,0.08)" stroke-width="0.8" stroke-dasharray="3 3"/>`;
    bg += `<circle cx="${W / 2}" cy="${H / 2}" r="74" fill="none" stroke="rgba(22,34,48,0.06)" stroke-width="0.8"/>`;
    return bg;
  })();

  // State 1: Places hidden -> zero GPS or city leak in SVG or aria-label
  if (redactor?.isPlacesHidden) {
    const labelText = cityCount > 0
      ? `ROUTES REDACTED · ${n0(cityCount)} ${plural(cityCount, "CITY", "CITIES")}`
      : "ROUTES REDACTED";
    const aria = cityCount > 0
      ? `Routes redacted for privacy across ${n0(cityCount)} ${plural(cityCount, "city", "cities")}`
      : "Routes redacted for privacy";
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">`
      + graticule
      + `<line x1="${W / 2 - 12}" y1="${H / 2}" x2="${W / 2 + 12}" y2="${H / 2}" stroke="rgba(22,34,48,0.22)" stroke-width="1"/>`
      + `<line x1="${W / 2}" y1="${H / 2 - 12}" x2="${W / 2}" y2="${H / 2 + 12}" stroke="rgba(22,34,48,0.22)" stroke-width="1"/>`
      + `<rect x="44" y="${H / 2 - 15}" width="${W - 88}" height="30" rx="5" fill="rgba(247,245,238,0.92)" stroke="rgba(22,34,48,0.3)" stroke-width="1"/>`
      + `<text x="${W / 2}" y="${H / 2 + 4}" text-anchor="middle" fill="#1b2636" font-family="var(--mono)" font-size="9.5" font-weight="700" letter-spacing="1.2">${esc(labelText)}</text>`
      + `</svg>`;
  }

  // State 2: Real GPS route map
  const topCity = cities[0]?.k || null;
  const pts = (stats?.done || []).filter(t => t.a && t.b && (!topCity || t.city === topCity));
  const useGps = Boolean(stats?.hasMapPoints) && pts.length >= 3;

  if (useGps) {
    const allPts = pts.flatMap(t => [t.a, t.b]);
    const lat0 = allPts.reduce((acc, p) => acc + p.lat, 0) / allPts.length;
    const lng0 = allPts.reduce((acc, p) => acc + p.lng, 0) / allPts.length;
    const k = Math.cos((lat0 * Math.PI) / 180) || 1;
    const xs = allPts.map(p => p.lng * k);
    const ys = allPts.map(p => -p.lat);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const padX = 18;
    const padTop = 26;
    const padBot = 14;
    const spanX = maxX - minX || 0.01;
    const spanY = maxY - minY || 0.01;
    const sc = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
    const ox = padX + (W - 2 * padX - spanX * sc) / 2;
    const oy = padTop + (H - padTop - padBot - spanY * sc) / 2;
    const X = p => ox + (p.lng * k - minX) * sc;
    const Y = p => oy + (-p.lat - minY) * sc;

    const grouped = new Map();
    for (const t of pts) {
      const key = `${t.a.lat.toFixed(3)},${t.a.lng.toFixed(3)},${t.b.lat.toFixed(3)},${t.b.lng.toFixed(3)}`;
      const rec = grouped.get(key) || { a: t.a, b: t.b, n: 0 };
      rec.n++;
      grouped.set(key, rec);
    }
    const routes = [...grouped.values()].sort((a, b) => b.n - a.n).slice(0, 40);
    const maxN = routes[0]?.n || 1;

    let paths = "";
    const ends = new Map();
    for (const r of routes) {
      const x1 = X(r.a);
      const y1 = Y(r.a);
      const x2 = X(r.b);
      const y2 = Y(r.b);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const cx = mx - dy * 0.28;
      const cy = my + dx * 0.28 - Math.hypot(dx, dy) * 0.08;
      const sw = (0.9 + (2.2 * r.n) / maxN).toFixed(2);
      const op = (0.48 + (0.52 * r.n) / maxN).toFixed(2);
      paths += `<path class="r" pathLength="1" d="M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#B84312" stroke-width="${sw}" opacity="${op}"/>`;
      ends.set(`${r.a.lat.toFixed(3)}|${r.a.lng.toFixed(3)}`, r.a);
      ends.set(`${r.b.lat.toFixed(3)}|${r.b.lng.toFixed(3)}`, r.b);
    }

    let dots = "";
    for (const p of ends.values()) {
      dots += `<circle cx="${X(p).toFixed(1)}" cy="${Y(p).toFixed(1)}" r="2.6" fill="#B84312" stroke="#faf8f2" stroke-width="0.9"/>`;
    }

    const latLabel = `${Math.abs(lat0).toFixed(2)}°${lat0 >= 0 ? "N" : "S"}`;
    const lngLabel = `${Math.abs(lng0).toFixed(2)}°${lng0 >= 0 ? "E" : "W"}`;
    const cityLabel = redactor ? redactor.city(topCity || "Map") : (topCity || "Map");
    const hdr = `${latLabel} ${lngLabel} · ${cityLabel.toUpperCase()}`;

    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Route map of your most common rides in ${cityLabel}`)}">`
      + graticule
      + `<text x="12" y="15" fill="rgba(22,34,48,0.68)" font-family="var(--mono)" font-size="8.2" font-weight="700" letter-spacing="0.9">${esc(hdr)}</text>`
      + paths
      + dots
      + `</svg>`;
  }

  // State 3: City-Stamp Constellation fallback (Gmail receipts / CSV without lat/lng)
  const nodes = cities.slice(0, 6).map(c => ({
    code: c.iata || cityToIata(c.k),
    name: redactor ? redactor.city(c.k) : c.k,
    n: c.n
  }));

  if (!nodes.length) {
    nodes.push({ code: "RDE", name: "Your rides", n: stats?.rides || 0 });
  }

  const coords = [];
  const cx0 = W / 2;
  const cy0 = H / 2 + 4;
  if (nodes.length === 1) {
    coords.push({ x: cx0, y: cy0, ...nodes[0] });
  } else {
    // Primary hub near center-left, satellite cities arranged along elliptical orbits
    coords.push({ x: cx0 - 18, y: cy0 + 4, ...nodes[0] });
    const sats = nodes.slice(1);
    const angles = [-2.5, -0.65, 0.55, 2.3, -1.55];
    sats.forEach((node, idx) => {
      const a = angles[idx % angles.length];
      const rx = 92 + (idx % 2) * 16;
      const ry = 46 + (idx % 2) * 8;
      coords.push({
        x: Math.max(36, Math.min(W - 36, cx0 + Math.cos(a) * rx)),
        y: Math.max(34, Math.min(H - 28, cy0 + Math.sin(a) * ry)),
        ...node
      });
    });
  }

  let arcs = "";
  const hub = coords[0];
  for (let i = 1; i < coords.length; i++) {
    const t = coords[i];
    const mx = (hub.x + t.x) / 2;
    const my = (hub.y + t.y) / 2 - 14;
    arcs += `<path class="r" pathLength="1" d="M${hub.x.toFixed(1)} ${hub.y.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)}" stroke="#B84312" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.78"/>`;
  }

  // For single-city receipts, draw subtle spokes to top destinations
  if (coords.length === 1 && Array.isArray(stats?.dests) && stats.dests.length > 0) {
    const spokeCount = Math.min(6, stats.dests.length);
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2 - Math.PI / 2;
      const len = 34 + ((i * 19) % 28);
      const tx = cx0 + Math.cos(a) * len * 1.45;
      const ty = cy0 + Math.sin(a) * len * 0.85;
      arcs += `<path class="r" pathLength="1" d="M${cx0.toFixed(1)} ${cy0.toFixed(1)} L${tx.toFixed(1)} ${ty.toFixed(1)}" stroke="#B84312" stroke-width="1.2" opacity="0.62"/>`;
      arcs += `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2.2" fill="#B84312" stroke="#faf8f2" stroke-width="0.8"/>`;
    }
  }

  let marks = "";
  coords.forEach((pt, i) => {
    const r = i === 0 ? 5.5 : 3.8;
    const labelY = pt.y > H - 36 ? pt.y - 10 : pt.y + 14;
    marks += `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${r}" fill="#B84312" stroke="#faf8f2" stroke-width="1.4"/>`
      + `<text x="${pt.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="#1b2636" font-family="var(--mono)" font-size="8.5" font-weight="700">${esc(pt.code)} · ${n0(pt.n)}</text>`;
  });

  const citySummary = nodes.map(n => n.name).join(", ");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`City constellation for ${citySummary}`)}">`
    + graticule
    + `<text x="12" y="15" fill="rgba(22,34,48,0.68)" font-family="var(--mono)" font-size="8" font-weight="700" letter-spacing="0.9">CITY CONSTELLATION · RECEIPT MODE</text>`
    + arcs
    + marks
    + `</svg>`;
}
