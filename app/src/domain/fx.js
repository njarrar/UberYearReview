/* Rearview: every fare in US dollars.
 *
 * Uber's newer files carry a _usd figure for each ride, worked out by Uber on the day.
 * We use that first. Otherwise we divide by a yearly average rate (units per 1 US dollar).
 * Pegged currencies use the peg. Rates for 2025 and 2026 are rough.
 */

const PEG = { USD: 1, AED: 3.6725, SAR: 3.75, QAR: 3.64, JOD: 0.709, BHD: 0.376, OMR: 0.3845, HKD: 7.8, KWD: 0.305 };
const FX_FROM = 2012;
const FX = { // 2012 .. 2026
  EUR: [.778, .753, .754, .901, .904, .887, .847, .893, .877, .846, .951, .925, .924, .885, .86],
  GBP: [.633, .640, .608, .655, .741, .777, .750, .784, .780, .727, .811, .804, .783, .76, .75],
  CAD: [.999, 1.030, 1.105, 1.279, 1.325, 1.298, 1.296, 1.327, 1.341, 1.254, 1.301, 1.350, 1.370, 1.40, 1.38],
  AUD: [.966, 1.036, 1.109, 1.331, 1.345, 1.305, 1.339, 1.439, 1.453, 1.331, 1.442, 1.506, 1.516, 1.55, 1.52],
  CHF: [.938, .927, .916, .962, .985, .985, .978, .994, .939, .914, .955, .899, .881, .84, .80],
  JPY: [79.8, 97.6, 105.9, 121.0, 108.8, 112.2, 110.4, 109.0, 106.8, 109.8, 131.5, 140.5, 151.4, 150, 150],
  INR: [53.4, 58.6, 61.0, 64.2, 67.2, 65.1, 68.4, 70.4, 74.1, 73.9, 78.6, 82.6, 83.7, 86.5, 88],
  MXN: [13.17, 12.77, 13.30, 15.87, 18.69, 18.93, 19.24, 19.26, 21.49, 20.27, 20.13, 17.76, 18.30, 19.3, 18.5],
  BRL: [1.95, 2.16, 2.35, 3.33, 3.49, 3.19, 3.65, 3.94, 5.16, 5.40, 5.16, 5.00, 5.39, 5.6, 5.4],
  EGP: [6.06, 6.87, 7.08, 7.69, 10.0, 17.8, 17.8, 16.8, 15.8, 15.7, 19.2, 30.6, 45.4, 50.0, 48.5],
  ZAR: [8.21, 9.65, 10.85, 12.76, 14.71, 13.32, 13.23, 14.45, 16.46, 14.79, 16.36, 18.45, 18.33, 18.0, 17.6],
  TRY: [1.80, 1.90, 2.19, 2.72, 3.02, 3.65, 4.83, 5.67, 7.01, 8.85, 16.55, 23.8, 32.8, 39.5, 42],
  ILS: [3.86, 3.61, 3.58, 3.89, 3.84, 3.60, 3.59, 3.56, 3.44, 3.23, 3.36, 3.69, 3.70, 3.6, 3.4],
  SGD: [1.25, 1.25, 1.27, 1.37, 1.38, 1.38, 1.35, 1.36, 1.38, 1.34, 1.38, 1.34, 1.34, 1.31, 1.29],
  GHS: [1.80, 1.95, 2.90, 3.71, 3.91, 4.35, 4.58, 5.22, 5.60, 5.80, 8.27, 11.0, 14.5, 13.5, 11.0],
  KES: [84.5, 86.1, 87.9, 98.2, 101.5, 103.4, 101.3, 102.0, 106.5, 109.6, 117.9, 139.8, 134.8, 129.3, 129],
  NGN: [157, 157, 158, 193, 253, 305, 306, 307, 358, 401, 425, 646, 1480, 1530, 1450],
  PKR: [93.4, 101.6, 101.1, 102.8, 104.8, 105.5, 121.8, 150.0, 161.8, 162.9, 204.9, 280.4, 279, 281, 281]
};

/** Units of `cur` per 1 US dollar in `year`, or 0 when we have no rate. */
export function fxRate(cur, year) {
  if (PEG[cur]) return PEG[cur];
  const row = FX[cur];
  if (!row) return 0;
  return row[Math.max(0, Math.min(row.length - 1, year - FX_FROM))];
}

const r2 = v => Math.round(v * 100) / 100;
const n0 = v => Math.round(v).toLocaleString("en-US");

/**
 * Puts every fare in US dollars and says how.
 * Keeps the original as fareLocal / currencyLocal. Safe to run twice: converted trips are left alone.
 * @param {Array<object>} trips
 * @returns {{ trips: Array<object>, note: string }}
 */
export function toUSD(trips) {
  const n = { uber: 0, table: 0, lost: new Set(), lostN: 0 };
  const out = trips.map(t => {
    if (t.currencyLocal !== undefined) return t;
    const fareLocal = t.fare;
    const currencyLocal = t.currency || null;
    const base = { fareLocal, currencyLocal, currency: "USD" };
    const withFare = usd => ({ ...t, ...base, fare: usd, cancelFee: t.cancelFee > 0 ? usd : 0 });
    if (t.usd > 0) {
      if (currencyLocal && currencyLocal !== "USD") n.uber++;
      return withFare(r2(t.usd));
    }
    if (!(t.fare > 0) || !currencyLocal || currencyLocal === "USD") return { ...t, ...base };
    const rate = fxRate(currencyLocal, t.start.getUTCFullYear());
    if (!rate) {
      n.lost.add(currencyLocal);
      n.lostN++;
      return withFare(0);
    }
    n.table++;
    return withFare(r2(t.fare / rate));
  });
  const bits = [];
  if (n.uber) bits.push(`${n0(n.uber)} fares use Uber's own US dollar figure from the day`);
  if (n.table) bits.push(`${n0(n.table)} use a yearly average rate`);
  let note = bits.length ? `All money is in US dollars. ${bits.join(" and ")}.` : "";
  if (n.lostN) {
    note += ` We had no rate for ${[...n.lost].join(", ")}, so ${n.lostN === 1 ? "one fare is" : `${n0(n.lostN)} fares are`} left out.`;
  }
  return { trips: out, note: note.trim() };
}
