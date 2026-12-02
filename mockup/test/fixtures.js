/* Made-up Uber receipts, one per layout seen from 2013 to 2026.
 * The structure (labels, table rows, where the time and address sit) follows real
 * receipts; every name, address, amount and id here is invented. */
"use strict";

const row = (...cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
const table = (...rows) => `<table width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table>`;
const page = body => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>td{font-family:sans-serif}</style><title>Uber</title></head><body>${body}</body></html>`;

const R = [];

// 2013: plain text only, "Uber Ride Receipt", no pickup address
R.push({
  name: "2013-plain", from: "Uber <supportsf@uber.com>", subject: "Uber Ride Receipt", date: "Mon, 18 Feb 2013 20:32:55 +0000",
  text: `Receipt

Thanks for riding Uber!

Billed To: Sam Rider (sam@example.com)
Driver: Alex
Trip Request Date: February 18, 2013 at 12:17pm
Dropoff Location: 500 Pine Street, Downtown, San Francisco, CA
Credit Card: Personal MasterCard - 0000
Billed To Card: $21.00

FARE BREAKDOWN

Charges
Base Fare $5.75
Distance $15.95
Time $2.28
Charge subtotal $23.98

Totals
Total Fare $21.00

TRIP STATISTICS

Distance: 4.10 miles
Duration: 10 minutes, 46 seconds
Average Speed: 24.85 mph`,
  expect: { day: "2013-02-18", time: "12:17", to: "500 Pine Street", city: "San Francisco", miles: 4.1, mins: 11, fare: 21, currency: "USD", status: "completed" }
});

// 2016: Dubai, kilometers, "CAR UberSELECT", time and address in one cell
R.push({
  name: "2016-dubai", from: "Uber Receipts <receipts@uber.com>", subject: "Your Monday evening trip with Uber", date: "Mon, 22 Feb 2016 18:10:15 +0000",
  html: page(table(
    row("", "February 22, 2016"),
    row("AED58.50", "Thanks for choosing Uber, Sam"),
    row("", "09:01pm Jumeirah Beach Rd - Dubai - United Arab Emirates"),
    row("09:21pm Sheikh Zayed Rd - Dubai - United Arab Emirates"),
    row("CAR UberSELECT", "kilometers 19.40", "TRIP TIME 00:20:16"),
    row("Base Fare", "8.00"), row("Distance", "39.88"), row("Time", "10.13"),
    row("Subtotal", "AED58.01"),
    row("CHARGED Personal &bull;&bull;&bull;&bull; 0000", "AED58.50"),
    row(`Visit the <a href="https://riders.uber.com/trips/11111111-2222-4333-8444-555555555555">trip page</a>`)
  )),
  qp: true,
  expect: { day: "2016-02-22", time: "21:01", from: "Jumeirah Beach Rd", to: "Sheikh Zayed Rd", city: "Dubai", miles: 12.05, mins: 20, fare: 58.5, currency: "AED", product: "Select" }
});

// 2017: US, "SELECT / Car", "4.30 / miles", "00:08:45 / Trip time", time and address in two cells
R.push({
  name: "2017-us", from: "Uber Receipts <uber.us@uber.com>", subject: "Your Monday morning trip with Uber", date: "Mon, 06 Nov 2017 19:40:25 +0000",
  html: page(table(
    row("$31.20"), row("Thanks for choosing Uber, Sam"),
    row("November 6, 2017", "SELECT"),
    row("", "", "11:31am", "400 Hamilton Ave, Palo Alto, CA"),
    row("", "", "11:40am", "1500 Castro St, Mountain View, CA"),
    row("You rode with Pat"),
    row("4.30"), row("miles"), row("00:08:45"), row("Trip time"), row("SELECT"), row("Car"),
    row("Trip fare", "31.20"), row("Subtotal", "$31.20"),
    row("CHARGED", "$31.20"),
    row("xid22222222-3333-4444-8555-666666666666")
  )),
  expect: { id: "22222222-3333-4444-8555-666666666666", day: "2017-11-06", time: "11:31", from: "400 Hamilton Ave", to: "1500 Castro St", city: "Palo Alto", miles: 4.30, mins: 9, fare: 31.20, currency: "USD", product: "Select" }
});

// 2017: the tip email for the same trip; it replaces the first one
R.push({
  name: "2017-us-tip", from: "Uber Receipts <uber.us@uber.com>", subject: "Thanks for tipping! We've updated your Monday morning trip receipt", date: "Tue, 07 Nov 2017 09:00:00 +0000",
  html: R[R.length - 1].html.replace(/\$30\.84<\/td><\/tr><tr><td>Thanks/, "$35.20</td></tr><tr><td>Thanks").replace("<td>CHARGED</td><td>$31.20", "<td>CHARGED</td><td>$35.20"),
  expectMerged: { fare: 35.20 }
});

// 2019: UAE, "[Personal]" subject, "Total: AED24.75 Tue, Jul 16, 2019", "Select | 3.28 km | 13 min"
R.push({
  name: "2019-uae", from: "Uber Receipts <uber.uae@uber.com>", subject: "[Personal] Your Tuesday evening trip with Uber", date: "Tue, 16 Jul 2019 14:51:17 +0000",
  html: page(
    table(row("", "Total: AED24.75 Tue, Jul 16, 2019")) +
    table(row("Thanks for riding, Sam"), row("We hope you enjoyed your ride this evening.")) +
    table(row("Total", "AED24.75"), row("Base Fare", "AED10.60"), row("Subtotal", "AED21.02"), row("Booking Fee", "AED5.00")) +
    table(row("Amount Charged", ""), row("&bull;&bull;&bull;&bull; 0000"), row("AED24.75")) +
    table(row("Select", "3.28 km", "13 min")) +
    table(row("06:37pm"), row("Marina Walk Tower - Dubai - United Arab Emirates")) +
    table(row("06:51pm"), row("City Walk Hotel - Dubai - United Arab Emirates"))
  ),
  b64: true,
  expect: { day: "2019-07-16", time: "18:37", from: "Marina Walk Tower", to: "City Walk Hotel", city: "Dubai", miles: 2.04, mins: 13, fare: 24.75, currency: "AED", product: "Select" }
});

// 2020: canceled trip with a fee
R.push({
  name: "2020-cancel", from: "Uber Receipts <uber.jordan@uber.com>", subject: "Receipt for canceled trip on Friday evening", date: "Fri, 28 Feb 2020 15:46:22 +0000",
  html: page(table(
    row("Cancellation Fee: $2.50 Fri, Feb 28, 2020"),
    row("We'll connect another time, Sam"), row("Here's the receipt for your canceled trip."),
    row("Total", "$2.50")
  )),
  expect: { day: "2020-02-28", fare: 2.5, currency: "USD", status: "canceled" }
});

// 2020: fare in one currency, card charged in another; the total wins
R.push({
  name: "2020-jordan", from: "Uber Receipts <uber.jordan@uber.com>", subject: "[Personal] Your Saturday evening trip with Uber", date: "Sat, 01 Feb 2020 18:48:05 +0000",
  html: page(
    table(row("Total: $5.84 Sat, Feb 01, 2020")) +
    table(row("Total", "$5.84"), row("Trip Fare", "JOD4.140"), row("Subtotal", "JOD4.140")) +
    table(row("Comfort", "4.10 km", "12 min")) +
    table(row("08:12pm"), row("Rainbow St - Amman - Jordan")) +
    table(row("08:24pm"), row("Abdali Blvd - Amman - Jordan"))
  ),
  expect: { day: "2020-02-01", time: "20:12", city: "Amman", fare: 5.84, currency: "USD", product: "Comfort", mins: 12 }
});

// 2023: Saudi Arabia, "Total SAR 27.40November 15, 2023", kilometers, 12-hour times with a space
R.push({
  name: "2023-ksa", from: "Uber Receipts <noreply@uber.com>", subject: "Your Wednesday afternoon trip with Uber", date: "Wed, 15 Nov 2023 20:50:16 +0000",
  html: page(
    table(row("", "Total SAR 27.40November 15, 2023")) +
    table(row("Thanks for riding, Sam")) +
    table(row("Total", "SAR 27.40"), row("Trip fare", "SAR 25.63"), row("VAT", "SAR 3.42")) +
    table(row("Mastercard &bull;&bull;&bull;&bull;0000"), row("11/15/23 11:50 PM"), row("SAR 27.40")) +
    table(row("Comfort", "6.86 kilometers", "11 min")) +
    table(row("12:51 PM"), row("King Fahd Road, Olaya, Riyadh 12211, Saudi Arabia")) +
    table(row("1:03 PM"), row("Tahlia Street, Unit 4, Riyadh 12382, Saudi Arabia"))
  ),
  expect: { day: "2023-11-15", time: "12:51", from: "King Fahd Road", to: "Tahlia Street", city: "Riyadh", miles: 4.26, mins: 11, fare: 27.4, currency: "SAR", product: "Comfort" }
});

// 2026: current layout, "UberX" on its own line above "4.20 miles, 28 minutes", Trip ID
R.push({
  name: "2026-us", from: "Uber Receipts <noreply@uber.com>", subject: "Your Monday evening trip with Uber", date: "Tue, 10 Nov 2026 15:25:57 +0000",
  html: page(
    table(row("Nov 9, 2026 8:25 PM")) +
    table(row("Thanks for riding, Sam We hope you enjoyed your ride this evening.")) +
    table(row("Total", "$44.10"), row("Trip fare", "$41.97"), row("Booking Fee", "$5.45"), row("Membership Discount", "-$1.80")) +
    table(row("Payments"), row("Visa &bull;&bull;&bull;&bull;0000", "$44.10"), row("11/10/26 7:25 AM")) +
    table(row("Trip details"), row("UberX"), row("4.20 miles, 28 minutes"), row("License Plate:"), row("0ABC000")) +
    table(row("8:29 PM"), row("800 Fillmore St, San Francisco, CA 94117, USA")) +
    table(row("8:58 PM"), row("1 Market St, San Francisco, CA 94105, USA")) +
    table(row("Trip ID:", "33333333-4444-4555-8666-777777777777"))
  ),
  expect: { id: "33333333-4444-4555-8666-777777777777", day: "2026-11-09", time: "20:29", from: "800 Fillmore St", to: "1 Market St", city: "San Francisco", miles: 4.2, mins: 28, fare: 44.1, currency: "USD", product: "UberX" }
});

// 2026: asked for at 11:58 PM, picked up after midnight; the ride belongs to the next day
R.push({
  name: "2026-midnight", from: "Uber Receipts <noreply@uber.com>", subject: "Your Saturday night trip with Uber", date: "Sun, 15 Mar 2026 08:30:00 +0000",
  html: page(
    table(row("Mar 14, 2026 11:58 PM")) +
    table(row("Total", "£18.40")) +
    table(row("Trip details"), row("Comfort"), row("3.10 miles, 14 minutes")) +
    table(row("12:06 AM"), row("10 Upper Street, London N1 0PQ, UK")) +
    table(row("12:20 AM"), row("Heathrow Airport Terminal 5, Longford, Hounslow TW6 2GA, UK"))
  ),
  expect: { day: "2026-03-15", time: "00:06", from: "10 Upper Street", city: "London", fare: 18.4, currency: "GBP", product: "Comfort", airport: true }
});

// not a ride: an Uber Eats receipt must be skipped
R.push({
  name: "eats", from: "Uber Eats <noreply@uber.com>", subject: "Your Uber Eats order with Taco Place", date: "Fri, 01 Mar 2024 02:00:00 +0000",
  html: page(table(row("Total", "$21.00"), row("Thanks for ordering, Sam"))),
  expect: null
});

/* ---------- builders ---------- */
const b64 = s => Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
const qp = s => Buffer.from(s, "utf8").toString("latin1").replace(/[=\u0080-ÿ]/g, c => "=" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")).replace(/.{70}/g, "$&=\r\n");

function eml(r) {
  const head = `From: ${r.from}\r\nTo: sam@example.com\r\nSubject: ${r.subject}\r\nDate: ${r.date}\r\nMIME-Version: 1.0\r\n`;
  if (!r.html) return head + `Content-Type: text/plain; charset=UTF-8\r\n\r\n${r.text}\r\n`;
  const enc = r.b64 ? "base64" : r.qp ? "quoted-printable" : "8bit";
  const body = r.b64 ? b64(r.html) : r.qp ? qp(r.html) : r.html;
  return head + `Content-Type: multipart/alternative; boundary="b1_xyz"\r\n\r\n--b1_xyz\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nView this receipt in HTML.\r\n--b1_xyz\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: ${enc}\r\n\r\n${body}\r\n--b1_xyz--\r\n`;
}
function mbox(list) {
  return list.map(r => `From 1234567890@xxx ${new Date(r.date).toUTCString()}\r\n${eml(r).replace(/^(>*From )/gm, ">$1")}`).join("\r\n");
}
const b64url = s => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function gmail(r, i) {
  const headers = [{ name: "From", value: r.from }, { name: "Subject", value: r.subject }, { name: "Date", value: r.date }];
  const part = r.html
    ? { mimeType: "multipart/alternative", headers, parts: [
        { mimeType: "text/plain", headers: [{ name: "Content-Type", value: "text/plain; charset=UTF-8" }], body: { data: b64url("View this receipt in HTML.") } },
        { mimeType: "text/html", headers: [{ name: "Content-Type", value: "text/html; charset=UTF-8" }], body: { data: b64url(r.html) } }] }
    : { mimeType: "text/plain", headers: headers.concat([{ name: "Content-Type", value: "text/plain; charset=UTF-8" }]), body: { data: b64url(r.text) } };
  return { id: "m" + i, threadId: "t" + i, internalDate: String(Date.parse(r.date)), payload: part };
}

module.exports = { receipts: R, eml, mbox, gmail };
