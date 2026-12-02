/**
 * Lifetime and single-year analytics dashboard renderer.
 * Ensures YTD-normalized deltas, per-year native currency formatting, side-by-side chart alignment,
 * privacy redaction, and full keyboard / screen-reader accessibility.
 */

import {
  esc,
  fmtMoney,
  n0,
  n1,
  pct,
  dur,
  plural
} from "../domain/normalize.js";
import {
  MON,
  MON_LONG,
  DOW_LONG,
  fmtTime,
  fmtDate,
  fmtDateY
} from "../domain/time.js";
import { safeDelta } from "../domain/stats.js";
import { renderBarChart, renderHeatmap } from "./charts.js";

const KM_PER_MI = 1.609344;

function bdi(text) {
  return `<bdi>${esc(text)}</bdi>`;
}

function distVal(miles, unit) {
  const m = Number.isFinite(miles) && miles > 0 ? miles : 0;
  return unit === "km" ? m * KM_PER_MI : m;
}

function hourShort(h) {
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function hourRange(h) {
  const fmt = hr => {
    const wrapped = hr % 24;
    if (wrapped === 0) return "12:00 AM";
    if (wrapped === 12) return "12:00 PM";
    return wrapped < 12 ? `${wrapped}:00 AM` : `${wrapped - 12}:00 PM`;
  };
  return `${fmt(h)} to ${fmt(h + 1)}`;
}

function deltaPillHtml(delta, opts = {}) {
  const { compareLabel = "", invert = false, fallback = "", hidden = false } = opts;
  if (hidden) {
    return `<span class="delta-pill neutral">Hidden</span>`;
  }
  if (!delta) {
    return fallback ? `<span class="delta-pill neutral">${esc(fallback)}</span>` : "";
  }
  let cls = "neutral";
  if (delta.dir === "up") cls = invert ? "down" : "up";
  else if (delta.dir === "down") cls = invert ? "up" : "down";
  const label = compareLabel ? ` ${compareLabel}` : "";
  return `<span class="delta-pill ${cls}">${esc(`${delta.pctText}${label}`)}</span>`;
}

function clearDashboardDom() {
  const ids = [
    "kpis",
    "ybyPick",
    "ybyChart",
    "ybySummary",
    "ybyTable",
    "spendChart",
    "hourChart",
    "heat",
    "heatLegend",
    "records",
    "dests",
    "routes",
    "rhythm",
    "products"
  ];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = "";
  }
  const currencyNote = document.getElementById("currencyNote");
  if (currencyNote) {
    currencyNote.hidden = true;
    currencyNote.textContent = "";
  }
  const moreRecs = document.getElementById("moreRecs");
  if (moreRecs) moreRecs.hidden = true;

  const kpis = document.getElementById("kpis");
  if (kpis) {
    kpis.innerHTML = `<p class="lede">No completed rides in this range.</p>`;
  }
}

/**
 * Renders the Year-by-Year comparison chart, lifetime summary strip, and interactive table.
 * @param {object} ctx
 * @param {string|number|null} [restoreFocusYear]
 */
export function renderYby(ctx, restoreFocusYear = null) {
  const pickEl = document.getElementById("ybyPick");
  const chartEl = document.getElementById("ybyChart");
  const summaryEl = document.getElementById("ybySummary");
  const tableEl = document.getElementById("ybyTable");

  const life = ctx.life;
  const store = ctx.store;
  if (!life || !store) {
    if (pickEl) pickEl.innerHTML = "";
    if (chartEl) chartEl.innerHTML = "";
    if (summaryEl) summaryEl.innerHTML = "";
    if (tableEl) tableEl.innerHTML = "";
    return;
  }

  const hideMoney = Boolean(ctx.redactor?.isMoneyHidden);
  const unit = ctx.unit === "km" ? "km" : "mi";
  const distCol = unit === "km" ? "Km" : "Miles";
  const distWord = unit === "km" ? "km" : "mi";
  const ys = Array.isArray(store.years) ? store.years : [];
  const per = ys
    .map(y => ({ y, s: store.getStats(y) }))
    .filter(item => item.s && item.s.rides > 0);

  if (!per.length) {
    if (pickEl) pickEl.innerHTML = "";
    if (chartEl) chartEl.innerHTML = "";
    if (summaryEl) summaryEl.innerHTML = "";
    if (tableEl) tableEl.innerHTML = "";
    return;
  }

  const lifeCur = life.currency || "USD";
  const metrics = {
    rides: {
      label: "Rides",
      isMoney: false,
      get: r => r.s.rides,
      fmt: v => n0(v),
      axisFmt: v => n0(v)
    },
    spend: {
      label: "Spent",
      isMoney: true,
      get: r => r.s.spend,
      fmt: (v, i) => hideMoney ? "Hidden" : fmtMoney(v, per[i]?.s.currency || lifeCur, false),
      axisFmt: v => hideMoney ? "" : fmtMoney(v, lifeCur, false)
    },
    miles: {
      label: distCol,
      isMoney: false,
      get: r => distVal(r.s.miles, unit),
      fmt: v => `${n0(v)} ${distWord}`,
      axisFmt: v => n0(v)
    },
    hours: {
      label: "Hours",
      isMoney: false,
      get: r => (r.s.mins || 0) / 60,
      fmt: v => `${n0(v)} h`,
      axisFmt: v => n0(v)
    },
    fare: {
      label: "Per ride",
      isMoney: true,
      get: r => r.s.avgFare,
      fmt: (v, i) => hideMoney ? "Hidden" : fmtMoney(v, per[i]?.s.currency || lifeCur, true),
      axisFmt: v => hideMoney ? "" : fmtMoney(v, lifeCur, false)
    },
    days: {
      label: "Active days",
      isMoney: false,
      get: r => r.s.activeDays,
      fmt: v => n0(v),
      axisFmt: v => n0(v)
    }
  };

  if (!ctx.ybyMetric || !metrics[ctx.ybyMetric]) {
    ctx.ybyMetric = "rides";
  }
  if (hideMoney && metrics[ctx.ybyMetric].isMoney) {
    ctx.ybyMetric = "rides";
  }

  const metricKeys = Object.keys(metrics).filter(k => !(hideMoney && metrics[k].isMoney));
  if (pickEl) {
    pickEl.innerHTML = metricKeys
      .map(k => `<button type="button" class="pill" data-v="${esc(k)}" aria-pressed="${k === ctx.ybyMetric ? "true" : "false"}">${esc(metrics[k].label)}</button>`)
      .join("");
    pickEl.onclick = e => {
      const btn = e.target.closest(".pill[data-v]");
      if (!btn) return;
      ctx.ybyMetric = btn.dataset.v;
      renderYby(ctx);
    };
  }

  const activeMetric = metrics[ctx.ybyMetric];
  const vals = per.map(activeMetric.get);
  const selIdx = per.findIndex(r => r.y === ctx.dashScope);

  if (chartEl) {
    chartEl.innerHTML = renderBarChart({
      vals,
      labels: per.map(r => `'${String(r.y).slice(-2)}`),
      fmt: activeMetric.fmt,
      axisFmt: activeMetric.axisFmt,
      tipLabel: i => String(per[i].y),
      labelEvery: 1,
      note: selIdx >= 0 ? i => `${per[i].y}: ${activeMetric.fmt(vals[i], i)}` : i => `Peak: ${per[i].y}`,
      mark: selIdx >= 0 ? selIdx : null,
      viewW: 640,
      clickable: true,
      keys: per.map(r => r.y),
      activeIndex: selIdx,
      title: `Year by year ${activeMetric.label.toLowerCase()}`
    });

    const activateBar = target => {
      const g = target?.closest?.("[data-bar-key]");
      if (!g) return;
      const yr = Number(g.getAttribute("data-bar-key"));
      if (Number.isFinite(yr)) {
        ctx.selectDashScope(yr);
      }
    };

    chartEl.onclick = e => activateBar(e.target);
    chartEl.onkeydown = e => {
      if (e.key === "Enter" || e.key === " ") {
        const g = e.target?.closest?.("[data-bar-key]");
        if (g) {
          e.preventDefault();
          activateBar(g);
        }
      }
    };
  }

  // Lifetime Summary Strip directly under chart (eliminates dead whitespace beside tall tables)
  if (summaryEl) {
    const peakYear = per.reduce((best, r) => (!best || r.s.rides > best.s.rides ? r : best), null);
    const avgRidesPerYear = life.rides / Math.max(1, per.length);
    const avgDistPerYear = distVal(life.miles / Math.max(1, per.length), unit);
    const spanText = per.length === 1
      ? String(per[0].y)
      : `${per[0].y} to ${per[per.length - 1].y}`;

    summaryEl.innerHTML = `<div class="yby-stat">`
      + `<span class="yby-stat-l">Busiest year</span>`
      + `<strong class="yby-stat-v">${esc(peakYear ? peakYear.y : "-")}</strong>`
      + `<span class="yby-stat-s">${esc(peakYear ? `${n0(peakYear.s.rides)} ${plural(peakYear.s.rides, "ride", "rides")}` : "")}</span>`
      + `</div>`
      + `<div class="yby-stat">`
      + `<span class="yby-stat-l">Yearly average</span>`
      + `<strong class="yby-stat-v">${esc(n0(avgRidesPerYear))} rides</strong>`
      + `<span class="yby-stat-s">${esc(`${n0(avgDistPerYear)} ${distWord} / yr`)}</span>`
      + `</div>`
      + `<div class="yby-stat">`
      + `<span class="yby-stat-l">History span</span>`
      + `<strong class="yby-stat-v">${esc(spanText)}</strong>`
      + `<span class="yby-stat-s">${esc(`${n0(per.length)} ${plural(per.length, "year", "years")} recorded`)}</span>`
      + `</div>`;
  }

  // Accessible Year-by-Year table with native per-year currency formatting and suppressed cross-currency YoY
  if (tableEl) {
    const formatYearSpend = (statsObj) => {
      if (hideMoney) return `<span class="redacted-bar sm" aria-label="Hidden"></span>`;
      if (!statsObj.currency && statsObj.spend === 0 && statsObj.paidRides === 0) {
        return `<span class="muted">-</span>`;
      }
      const rowCur = statsObj.currency || lifeCur;
      const formatted = esc(fmtMoney(statsObj.spend, rowCur, false));
      const extraTag = statsObj.isMultiCurrency
        ? `<span class="cur-plus" data-tip="${esc(`Primary currency ${rowCur}; additional currencies excluded from sum`)}" aria-label="Plus other currencies">+</span>`
        : "";
      return `${formatted}${extraTag}`;
    };

    const formatYoYCell = (i) => {
      if (i === 0) return `<td class="r muted">-</td>`;
      if (activeMetric.isMoney) {
        const curA = per[i].s.currency || lifeCur;
        const curB = per[i - 1].s.currency || lifeCur;
        if (curA !== curB) {
          return `<td class="r muted">diff currency</td>`;
        }
      }
      const d = safeDelta(vals[i], vals[i - 1]);
      if (!d) return `<td class="r muted">-</td>`;
      return `<td class="r">${esc(d.pctText)}</td>`;
    };

    const rowsHtml = per.map((r, i) => {
      const isSelected = r.y === ctx.dashScope;
      return `<tr data-y="${esc(r.y)}"${isSelected ? ' class="on"' : ""}>`
        + `<th scope="row"><button type="button" class="year-row-btn" data-y="${esc(r.y)}" aria-pressed="${isSelected ? "true" : "false"}">${esc(r.y)}</button></th>`
        + `<td class="r">${esc(n0(r.s.rides))}</td>`
        + `<td class="r">${formatYearSpend(r.s)}</td>`
        + `<td class="r">${esc(n0(distVal(r.s.miles, unit)))}</td>`
        + formatYoYCell(i)
        + `</tr>`;
    }).join("");

    const allSelected = ctx.dashScope === "all";
    const allRowHtml = `<tr data-y="all" class="sum${allSelected ? " on" : ""}">`
      + `<th scope="row"><button type="button" class="year-row-btn" data-y="all" aria-pressed="${allSelected ? "true" : "false"}">All time</button></th>`
      + `<td class="r">${esc(n0(life.rides))}</td>`
      + `<td class="r">${formatYearSpend(life)}</td>`
      + `<td class="r">${esc(n0(distVal(life.miles, unit)))}</td>`
      + `<td class="r"></td>`
      + `</tr>`;

    tableEl.innerHTML = `<caption class="sr-only">Year by year rides, spend, and distance summary</caption>`
      + `<thead><tr>`
      + `<th scope="col">Year</th>`
      + `<th scope="col" class="r">Rides</th>`
      + `<th scope="col" class="r">Spent</th>`
      + `<th scope="col" class="r">${esc(distCol)}</th>`
      + `<th scope="col" class="r">${esc(activeMetric.label)} vs prior</th>`
      + `</tr></thead>`
      + `<tbody>${rowsHtml}${allRowHtml}</tbody>`;

    tableEl.onclick = e => {
      const btn = e.target.closest("button.year-row-btn[data-y]") || e.target.closest("tr[data-y]");
      if (!btn) return;
      const rawY = btn.dataset.y;
      const nextScope = rawY === "all" ? "all" : Number(rawY);
      ctx.selectDashScope(nextScope, { restoreTableFocusKey: rawY });
    };

    if (restoreFocusYear !== null && restoreFocusYear !== undefined) {
      const focusBtn = tableEl.querySelector(`button.year-row-btn[data-y="${String(restoreFocusYear)}"]`);
      if (focusBtn) {
        focusBtn.focus({ preventScroll: true });
      }
    }
  }
}

/**
 * Renders the full dashboard for ctx.dashScope (a specific year or "all").
 * Clears every panel cleanly when no completed rides exist in scope.
 * @param {object} ctx
 * @param {object} [options]
 */
export function renderDashboard(ctx, options = {}) {
  const store = ctx.store;
  const sc = ctx.dashScope;
  const s = store ? store.getStats(sc) : null;
  const life = ctx.life;

  if (!s || !s.rides) {
    clearDashboardDom();
    return;
  }

  renderYby(ctx, options.restoreTableFocusKey ?? null);

  const redactor = ctx.redactor;
  const hideMoney = Boolean(redactor?.isMoneyHidden);
  const hidePlaces = Boolean(redactor?.isPlacesHidden);
  const unit = ctx.unit === "km" ? "km" : "mi";
  const distWord = unit === "km" ? "km" : "mi";
  const distTitle = unit === "km" ? "Kilometers" : "Miles";
  const speedUnit = unit === "km" ? "km/h" : "mph";
  const cur = s.currency || "USD";

  const placeHtml = (raw, safe) => bdi(redactor ? redactor.place(raw, safe) : (safe || raw || "Unknown"));
  const moneyText = (val, c = cur, exact = false) => (hideMoney ? "Hidden" : (redactor ? redactor.money(val, c, exact) : fmtMoney(val, c, exact)));
  const moneyHtml = (val, c = cur, exact = false) => (hideMoney
    ? `<span class="redacted-bar" aria-label="Hidden amount"></span>`
    : esc(moneyText(val, c, exact)));

  // 1. Multi-currency disclosure banner
  const currencyNoteEl = document.getElementById("currencyNote");
  if (currencyNoteEl) {
    if (s.isMultiCurrency && Array.isArray(s.currencies) && s.currencies.length > 1) {
      const primary = s.currencies[0];
      const others = s.currencies.slice(1).map(c => `${n0(c.rides)} in ${c.cur}`).join(", ");
      currencyNoteEl.textContent = hideMoney
        ? `Rides in this range span ${s.currencies.length} currencies (${s.currencies.map(c => c.cur).join(", ")}).`
        : `Money totals show your primary currency, ${primary.cur} (${n0(primary.rides)} rides). Additional currencies (${others}) are kept separate so currencies are never mixed.`;
      currencyNoteEl.hidden = false;
    } else {
      currencyNoteEl.hidden = true;
      currencyNoteEl.textContent = "";
    }
  }

  // 2. Asymmetric KPI row with YTD-normalized safe deltas
  const prevYtd = sc === "all" ? null : store.getPrevYtdStats(sc);
  const hasMoneyData = Boolean(s.currency && (s.paidRides > 0 || s.spend > 0));
  const prevHasMoneyData = Boolean(prevYtd && prevYtd.currency && (prevYtd.paidRides > 0 || prevYtd.spend > 0));
  const sameCurrencyPrev = Boolean(hasMoneyData && prevHasMoneyData && prevYtd.currency === s.currency);
  const yearCount = Object.keys(s.years || {}).length;
  const compareLbl = sc === "all"
    ? ""
    : s.isPartialYear
      ? `vs ${sc - 1} YTD`
      : `vs ${sc - 1}`;
  const fallbackLbl = sc === "all"
    ? `${n0(yearCount)} ${plural(yearCount, "year", "years")}`
    : "first year";
  const moneyFallbackLbl = !hasMoneyData
    ? "not in file"
    : !prevYtd
      ? fallbackLbl
      : !prevHasMoneyData
        ? "no prior fares"
        : sameCurrencyPrev
          ? fallbackLbl
          : "diff currency";

  const kpiCard = (label, valueHtml, deltaHtml) =>
    `<div class="kpi"><span class="l">${esc(label)}</span><span class="v">${valueHtml}</span><div class="d-wrap">${deltaHtml}</div></div>`;

  const kpisEl = document.getElementById("kpis");
  if (kpisEl) {
    kpisEl.innerHTML = [
      kpiCard(
        "Rides",
        esc(n0(s.rides)),
        deltaPillHtml(prevYtd ? safeDelta(s.rides, prevYtd.rides) : null, { compareLabel: compareLbl, fallback: fallbackLbl })
      ),
      kpiCard(
        "Spent",
        hasMoneyData || hideMoney ? moneyHtml(s.spend, cur, false) : `<span class="muted">-</span>`,
        deltaPillHtml(
          sameCurrencyPrev && !hideMoney ? safeDelta(s.spend, prevYtd.spend) : null,
          { compareLabel: compareLbl, invert: true, fallback: moneyFallbackLbl, hidden: hideMoney }
        )
      ),
      kpiCard(
        distTitle,
        esc(n0(distVal(s.miles, unit))),
        deltaPillHtml(prevYtd ? safeDelta(s.miles, prevYtd.miles) : null, { compareLabel: compareLbl, fallback: fallbackLbl })
      ),
      kpiCard(
        "Hours",
        esc(n0((s.mins || 0) / 60)),
        deltaPillHtml(prevYtd ? safeDelta(s.mins, prevYtd.mins) : null, { compareLabel: compareLbl, fallback: fallbackLbl })
      ),
      kpiCard(
        "Per ride",
        hasMoneyData || hideMoney ? moneyHtml(s.avgFare, cur, true) : `<span class="muted">-</span>`,
        deltaPillHtml(
          sameCurrencyPrev && !hideMoney ? safeDelta(s.avgFare, prevYtd.avgFare) : null,
          { compareLabel: compareLbl, invert: true, fallback: moneyFallbackLbl, hidden: hideMoney }
        )
      )
    ].join("");
  }

  // 3. Side-by-side aligned charts: Spend (w7, viewW 640) & Pickup Hours (w5, viewW 450)
  const spendTitleEl = document.getElementById("spendTitle");
  const spendChartEl = document.getElementById("spendChart");
  if (spendTitleEl) {
    spendTitleEl.textContent = sc === "all" ? "Spend by year" : "Spend by month";
  }
  if (spendChartEl) {
    if (hideMoney) {
      spendChartEl.innerHTML = `<div class="chart-redacted" role="status">Spend chart is hidden while <strong>Hide money</strong> is turned on.</div>`;
    } else {
      const mfmt = v => fmtMoney(v, cur, false);
      const afmt = v => {
        if (v >= 1000) {
          const k = v / 1000;
          return `${fmtMoney(k, cur, k % 1 !== 0)}k`;
        }
        return fmtMoney(v, cur, false);
      };
      if (sc === "all") {
        const ys = Object.keys(s.years || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
        spendChartEl.innerHTML = renderBarChart({
          vals: ys.map(y => s.years[y]?.spend || 0),
          labels: ys.map(y => `'${String(y).slice(-2)}`),
          fmt: mfmt,
          axisFmt: afmt,
          tipLabel: i => `${ys[i]}, ${n0(s.years[ys[i]]?.rides || 0)} rides`,
          labelEvery: 1,
          note: i => `${ys[i]} cost the most`,
          viewW: 640,
          title: "Spend by year"
        });
      } else {
        spendChartEl.innerHTML = renderBarChart({
          vals: s.months || Array(12).fill(0),
          labels: MON.map(m => m[0]),
          fmt: mfmt,
          axisFmt: afmt,
          tipLabel: i => `${MON_LONG[i]}, ${n0(s.monthRides?.[i] || 0)} rides`,
          labelEvery: 1,
          note: i => `${MON_LONG[i]} cost the most`,
          viewW: 640,
          title: `Spend by month in ${sc}`
        });
      }
    }
  }

  const hourChartEl = document.getElementById("hourChart");
  if (hourChartEl) {
    const hrsArr = Array.isArray(s.hours) && s.hours.length === 24 ? s.hours : Array(24).fill(0);
    hourChartEl.innerHTML = renderBarChart({
      vals: hrsArr,
      labels: hrsArr.map((_, h) => hourShort(h)),
      fmt: v => `${n0(v)} ${plural(v, "ride", "rides")}`,
      axisFmt: v => n0(v),
      tipLabel: i => hourRange(i),
      labelEvery: 6,
      note: i => `Rush hour: ${hourShort(i)}`,
      viewW: 450,
      title: "Rides by hour of pickup"
    });
  }

  // 4. Monotonic Pickup Heatmap
  renderHeatmap(
    document.getElementById("heat"),
    document.getElementById("heatLegend"),
    s
  );

  // 5. Records (null-guarded, hides Fare & Most-per-mile under hideMoney, hairline divider on Odd ones)
  const recordsEl = document.getElementById("records");
  const moreRecsBtn = document.getElementById("moreRecs");
  if (recordsEl) {
    const rt = t => `${placeHtml(t.from, t.fromSafe)} &rarr; ${placeHtml(t.to, t.toSafe)}`;
    const side = (label, valHtml, trip, isEnd = false) => {
      if (!trip) return "";
      return `<div class="side${isEnd ? " end" : ""}">`
        + `<span class="l">${esc(label)}</span>`
        + `<span class="v">${valHtml}</span>`
        + `<span class="w">${esc(fmtDateY(trip.start))}<br>${rt(trip)}</span>`
        + `</div>`;
    };
    const sideDay = (label, trip, isEnd = false) => {
      if (!trip) return "";
      return `<div class="side${isEnd ? " end" : ""}">`
        + `<span class="l">${esc(label)}</span>`
        + `<span class="v">${esc(fmtDate(trip.start))}</span>`
        + `<span class="w">${esc(`${trip.start.getUTCFullYear()}, ${fmtTime(trip.start)}`)}<br>${rt(trip)}</span>`
        + `</div>`;
    };
    const pair = (heading, leftHtml, rightHtml, optsPair = {}) => {
      if (!leftHtml && !rightHtml) return "";
      const { more = false, odd = false } = optsPair;
      const divider = leftHtml && rightHtml
        ? (odd ? `<span class="hairline" aria-hidden="true"></span>` : `<span class="rule" aria-hidden="true"></span>`)
        : "";
      return `<div class="pair${more ? " more" : ""}${odd ? " odd" : ""}">`
        + `<h4>${esc(heading)}</h4>`
        + `<div class="ends">${leftHtml}${divider}${rightHtml}</div>`
        + `</div>`;
    };

    const distPair = pair(
      "Distance",
      s.shortMi ? side("Shortest", esc(`${n1(distVal(s.shortMi.miles, unit))} ${distWord}`), s.shortMi) : "",
      s.longMi ? side("Longest", esc(`${n1(distVal(s.longMi.miles, unit))} ${distWord}`), s.longMi, true) : ""
    );
    const timePair = pair(
      "Time in the car",
      s.shortMin ? side("Shortest", esc(`${n0(s.shortMin.mins)} min`), s.shortMin) : "",
      s.longMin ? side("Longest", esc(dur(s.longMin.mins)), s.longMin, true) : ""
    );
    const farePair = hideMoney
      ? ""
      : pair(
          "Fare",
          s.cheapest ? side("Cheapest", esc(fmtMoney(s.cheapest.fare, cur, true)), s.cheapest) : "",
          s.priciest ? side("Priciest", esc(fmtMoney(s.priciest.fare, cur, true)), s.priciest, true) : ""
        );
    const clockPair = pair(
      "Pickup time",
      s.earliest ? side("Earliest", esc(fmtTime(s.earliest.start)), s.earliest) : "",
      s.latest ? side("Latest", esc(fmtTime(s.latest.start)), s.latest, true) : ""
    );
    const bookendPair = pair(
      "First and last",
      s.first ? sideDay("First ride", s.first) : "",
      s.last ? sideDay("Most recent", s.last, true) : "",
      { more: true }
    );

    const worstPerDist = !hideMoney && s.worstPerMi && s.worstPerMi.miles > 0
      ? (() => {
          const perUnit = s.worstPerMi.fare / distVal(s.worstPerMi.miles, unit);
          return side(`Most per ${distWord}`, esc(`${fmtMoney(perUnit, cur, true)}/${distWord}`), s.worstPerMi);
        })()
      : "";
    const fastestSide = s.fastest && s.fastest.mins > 0
      ? (() => {
          const spd = distVal(s.fastest.miles, unit) / (s.fastest.mins / 60);
          return side("Fastest", esc(`${Math.round(spd)} ${speedUnit}`), s.fastest, Boolean(worstPerDist));
        })()
      : "";
    const oddPair = pair("Odd ones", worstPerDist, fastestSide, { more: true, odd: true });

    const allPairs = [distPair, timePair, farePair, clockPair, bookendPair, oddPair].filter(Boolean);
    recordsEl.innerHTML = allPairs.length ? allPairs.join("") : `<p class="note">No record rides available in this range.</p>`;

    if (moreRecsBtn) {
      const hasMore = Boolean(recordsEl.querySelector(".pair.more"));
      const isOpen = recordsEl.classList.contains("open");
      moreRecsBtn.hidden = !hasMore || isOpen;
      moreRecsBtn.onclick = () => {
        recordsEl.classList.add("open");
        moreRecsBtn.hidden = true;
      };
    }
  }

  // 6. Top Places table (accessible <caption>/<th scope>, inline proportional share bars + Avg column)
  const destsEl = document.getElementById("dests");
  if (destsEl) {
    const destList = Array.isArray(s.dests) ? s.dests.slice(0, 8) : [];
    const maxDestN = destList[0]?.n || 1;
    if (!destList.length) {
      destsEl.innerHTML = `<caption class="sr-only">Top destination places</caption><tbody><tr><td>No named destinations recorded.</td></tr></tbody>`;
    } else {
      const rows = destList.map(d => {
        const sharePct = Math.max(4, Math.round((d.n / maxDestN) * 100));
        const avgVal = d.paidN > 0 ? d.spend / d.paidN : null;
        const avgCell = hideMoney
          ? `<span class="redacted-bar sm" aria-label="Hidden"></span>`
          : (avgVal !== null ? esc(fmtMoney(avgVal, cur, true)) : "-");
        const spentCell = hideMoney
          ? `<span class="redacted-bar sm" aria-label="Hidden"></span>`
          : esc(fmtMoney(d.spend, cur, false));
        return `<tr>`
          + `<th scope="row" class="place-cell">`
          + `<span class="place-name">${placeHtml(d.k, d.safe)}</span>`
          + `<span class="place-share-track" aria-hidden="true"><span class="place-share-fill" style="width:${sharePct}%"></span></span>`
          + `</th>`
          + `<td class="r">${esc(n0(d.n))}</td>`
          + `<td class="r">${avgCell}</td>`
          + `<td class="r">${spentCell}</td>`
          + `</tr>`;
      }).join("");

      destsEl.innerHTML = `<caption class="sr-only">Top destination places by ride count</caption>`
        + `<thead><tr>`
        + `<th scope="col">Place</th>`
        + `<th scope="col" class="r">Rides</th>`
        + `<th scope="col" class="r">Avg</th>`
        + `<th scope="col" class="r">Spent</th>`
        + `</tr></thead>`
        + `<tbody>${rows}</tbody>`;
    }
  }

  // 7. Top Routes (recessed tracks)
  const routesEl = document.getElementById("routes");
  if (routesEl) {
    const routeList = Array.isArray(s.routes) ? s.routes.slice(0, 6) : [];
    const rmax = routeList[0]?.n || 1;
    if (!routeList.length) {
      routesEl.innerHTML = `<p class="note">No repeated routes recorded.</p>`;
    } else {
      routesEl.innerHTML = routeList.map(r => {
        const fromRaw = r.a ?? (r.k ? r.k.split("\u0000")[0] : "Unknown");
        const toRaw = r.b ?? (r.k ? r.k.split("\u0000")[1] : "Unknown");
        const fromLabel = redactor ? redactor.place(fromRaw, r.aSafe) : (r.aSafe || fromRaw);
        const toLabel = redactor ? redactor.place(toRaw, r.bSafe) : (r.bSafe || toRaw);
        const avgMi = r.milesN > 0 ? r.miles / r.milesN : (r.n > 0 ? r.miles / r.n : 0);
        const tip = avgMi > 0
          ? `${fromLabel} to ${toLabel}: ${n0(r.n)} ${plural(r.n, "ride", "rides")}, ${n1(distVal(avgMi, unit))} ${distWord} on average`
          : `${fromLabel} to ${toLabel}: ${n0(r.n)} ${plural(r.n, "ride", "rides")}`;
        const wPct = Math.max(4, Math.round((r.n / rmax) * 100));
        return `<div class="hbar route" tabindex="0" data-tip="${esc(tip)}">`
          + `<span class="hbar-lbl">${bdi(fromLabel)} &rarr; ${bdi(toLabel)}</span>`
          + `<span class="track recessed" aria-hidden="true"><span class="fill" style="width:${wPct}%"></span></span>`
          + `<span class="n">${esc(n0(r.n))}</span>`
          + `</div>`;
      }).join("");
    }
  }

  // 8. Rhythm (masks city names to count under hidePlaces)
  const rhythmEl = document.getElementById("rhythm");
  if (rhythmEl) {
    const cityList = Array.isArray(s.cities) ? s.cities : [];
    let citiesHtml;
    if (hidePlaces) {
      citiesHtml = esc(`${n0(cityList.length)} ${plural(cityList.length, "city", "cities")} (hidden)`);
    } else if (!cityList.length) {
      citiesHtml = esc("Not recorded");
    } else {
      const shown = cityList.slice(0, 4).map(c => bdi(redactor ? redactor.city(c.k) : c.k)).join(", ");
      const extra = cityList.length > 4 ? ` +${n0(cityList.length - 4)}` : "";
      citiesHtml = `${shown}${esc(extra)}`;
    }

    const totalReqs = s.rides + (s.canceled || 0);
    const canceledVal = totalReqs > 0
      ? `${n0(s.canceled || 0)}, ${pct((s.canceled || 0) / totalReqs)} of requests`
      : "0";
    const personaVal = Array.isArray(s.persona) && s.persona.length
      ? s.persona.map(p => p[0]).join(", ")
      : "Steady Rider";
    const busyDayVal = s.busyDay
      ? `${n0(s.busyDay.n)} ${plural(s.busyDay.n, "ride", "rides")}, ${fmtDateY(s.busyDay.date)}`
      : "Not recorded";

    const items = [
      ["Favorite day", esc(DOW_LONG[s.busyDow] || "-")],
      ["Busiest month", esc(MON_LONG[s.busyMonth] || "-")],
      ["Busiest single day", esc(busyDayVal)],
      ["Longest streak", esc(`${n0(s.streak || 0)} ${plural(s.streak || 0, "day", "days")} in a row`)],
      ["Days with a ride", esc(n0(s.activeDays || 0))],
      ["Cities", citiesHtml],
      ["Rider type", esc(personaVal)],
      ["Canceled", esc(canceledVal)]
    ];

    rhythmEl.innerHTML = items
      .map(([dt, ddHtml]) => `<div><dt>${esc(dt)}</dt><dd>${ddHtml}</dd></div>`)
      .join("");
  }

  // 9. Ride types (recessed tracks, excludes "Unknown", no money leak in tooltips)
  const productsEl = document.getElementById("products");
  if (productsEl) {
    const prods = (Array.isArray(s.products) ? s.products : [])
      .filter(p => p && p.k && p.k !== "Unknown")
      .slice(0, 6);
    if (!prods.length) {
      productsEl.innerHTML = `<p class="note">Ride types were not recorded in this file.</p>`;
    } else {
      const pmax = prods[0].n || 1;
      productsEl.innerHTML = prods.map(p => {
        const wPct = Math.max(4, Math.round((p.n / pmax) * 100));
        const tip = hideMoney
          ? `${p.k}: ${n0(p.n)} ${plural(p.n, "ride", "rides")} (${pct(p.n / s.rides)})`
          : `${p.k}: ${n0(p.n)} ${plural(p.n, "ride", "rides")}, ${fmtMoney(p.spend, cur, false)}`;
        return `<div class="hbar" tabindex="0" data-tip="${esc(tip)}">`
          + `<span class="hbar-lbl">${bdi(p.k)}</span>`
          + `<span class="track recessed" aria-hidden="true"><span class="fill" style="width:${wPct}%"></span></span>`
          + `<span class="n">${esc(pct(p.n / s.rides))}</span>`
          + `</div>`;
      }).join("");
    }
  }
}
