/* Rearview canonical data shapes and validators. */

export const MIN_YEAR = 2009;
const CACHED_MAX_YEAR = new Date().getUTCFullYear() + 1;

export function maxValidYear() {
  return CACHED_MAX_YEAR;
}

export const TRIP_STATUS = Object.freeze({
  COMPLETED: "completed",
  CANCELED: "canceled",
  UNFULFILLED: "unfulfilled"
});

export const TRIP_SOURCE = Object.freeze({
  SAMPLE: "sample",
  CSV: "csv",
  RECEIPT: "receipt"
});

export const CANONICAL_PRODUCTS = Object.freeze([
  "UberX",
  "UberX Priority",
  "UberXL",
  "Comfort",
  "Black",
  "Green",
  "Select",
  "UberPool",
  "Unknown"
]);

export function isValidCoord(pt) {
  if (!pt || typeof pt !== "object") return false;
  const { lat, lng } = pt;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

export function isValidTrip(t) {
  return Boolean(
    t &&
    t.start instanceof Date &&
    !Number.isNaN(t.start.getTime()) &&
    Number.isInteger(t.year) &&
    t.year >= MIN_YEAR &&
    t.year <= maxValidYear()
  );
}

/**
 * Build a canonical Trip matching Rearview's shared contract.
 * `start` and `end` must be civil wall-clock Date objects stored in a UTC container.
 */
export function makeTrip(fields) {
  const start = fields.start instanceof Date && !Number.isNaN(fields.start.getTime())
    ? fields.start
    : null;
  const end = fields.end instanceof Date && !Number.isNaN(fields.end.getTime())
    ? fields.end
    : null;
  const status = fields.status === TRIP_STATUS.CANCELED || fields.status === TRIP_STATUS.UNFULFILLED
    ? fields.status
    : TRIP_STATUS.COMPLETED;
  const source = fields.source === TRIP_SOURCE.CSV || fields.source === TRIP_SOURCE.RECEIPT
    ? fields.source
    : TRIP_SOURCE.SAMPLE;

  const isCompleted = status === TRIP_STATUS.COMPLETED;
  const rawMiles = Number.isFinite(fields.miles) && fields.miles > 0 ? fields.miles : 0;
  const rawMins = Number.isFinite(fields.mins) && fields.mins > 0 ? Math.round(fields.mins) : 0;
  const rawFare = Number.isFinite(fields.fare) && fields.fare > 0 ? fields.fare : 0;
  const rawCancel = Number.isFinite(fields.cancelFee) && fields.cancelFee > 0 ? fields.cancelFee : 0;

  const fare = isCompleted
    ? Math.round(rawFare * 1000) / 1000
    : Math.round((rawCancel || rawFare) * 1000) / 1000;
  const cancelFee = isCompleted ? 0 : fare;

  const from = typeof fields.from === "string" && fields.from.trim() ? fields.from.trim() : "Unknown";
  const to = typeof fields.to === "string" && fields.to.trim() ? fields.to.trim() : "Unknown";
  const fromSafe = typeof fields.fromSafe === "string" && fields.fromSafe.trim() ? fields.fromSafe.trim() : from;
  const toSafe = typeof fields.toSafe === "string" && fields.toSafe.trim() ? fields.toSafe.trim() : to;

  return {
    id: typeof fields.id === "string" && fields.id.trim() ? fields.id.trim().toLowerCase() : null,
    start,
    end: isCompleted ? end : null,
    year: start ? start.getUTCFullYear() : 0,
    mins: isCompleted ? rawMins : 0,
    miles: isCompleted ? Math.round(rawMiles * 100) / 100 : 0,
    fare,
    cancelFee,
    currency: typeof fields.currency === "string" && fields.currency ? fields.currency : null,
    usd: Number.isFinite(fields.usd) && fields.usd > 0 ? Math.round(fields.usd * 100) / 100 : 0,
    from,
    to,
    fromSafe,
    toSafe,
    a: isValidCoord(fields.a) ? { lat: fields.a.lat, lng: fields.a.lng } : null,
    b: isValidCoord(fields.b) ? { lat: fields.b.lat, lng: fields.b.lng } : null,
    wait: Number.isFinite(fields.wait) && fields.wait > 0 ? Math.round(fields.wait) : 0,
    surge: Number.isFinite(fields.surge) && fields.surge >= 1 ? Math.round(fields.surge * 100) / 100 : 1,
    airport: Boolean(fields.airport),
    product: typeof fields.product === "string" && fields.product.trim() ? fields.product.trim() : "Unknown",
    city: typeof fields.city === "string" && fields.city.trim() ? fields.city.trim() : "Unknown",
    status,
    source
  };
}
