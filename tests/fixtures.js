/* Synthetic Uber receipts, multilingual layouts, hostile security inputs, and CSV fixtures.
 * Every name, address, amount, and identifier here is invented for testing. */

export const row = (...cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
export const table = (...rows) => `<table width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table>`;
export const page = body =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><style>td{font-family:sans-serif}</style><title>Uber</title></head><body>${body}</body></html>`;

/* ---------- MIME / EML / MBOX / Gmail builders ---------- */

export const b64 = s =>
  Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");

export const qp = s =>
  Buffer.from(s, "utf8")
    .toString("latin1")
    .replace(/[=\u0080-\u00ff]/g, c => "=" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"))
    .replace(/.{70}/g, "$&=\r\n");

export const b64url = s =>
  Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function eml(r) {
  const extraHead = r.extraHeaders ? `${r.extraHeaders.replace(/\r?\n$/, "")}\r\n` : "";
  const head =
    `${extraHead}From: ${r.from}\r\nTo: sam@example.com\r\nSubject: ${r.subject}\r\nDate: ${r.date}\r\nMIME-Version: 1.0\r\n`;
  if (!r.html) {
    const cs = r.charset || "UTF-8";
    const te = r.qp ? "Content-Transfer-Encoding: quoted-printable\r\n" : "";
    const body = r.rawText !== undefined ? r.rawText : (r.qp ? qp(r.text) : r.text);
    return `${head}Content-Type: text/plain; charset=${cs}\r\n${te}\r\n${body}\r\n`;
  }
  const cs = r.charset || "UTF-8";
  const enc = r.b64 ? "base64" : r.qp ? "quoted-printable" : "8bit";
  const body = r.rawHtml !== undefined ? r.rawHtml : (r.b64 ? b64(r.html) : r.qp ? qp(r.html) : r.html);
  const tail = r.noTrailingNewline ? "" : "\r\n";
  return (
    `${head}Content-Type: multipart/alternative; boundary="b1_xyz"\r\n\r\n` +
    `--b1_xyz\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nView this receipt in HTML.\r\n` +
    `--b1_xyz\r\nContent-Type: text/html; charset="${cs}"\r\nContent-Transfer-Encoding: ${enc}\r\n\r\n` +
    `${body}\r\n--b1_xyz--${tail}`
  );
}

export function mbox(list) {
  return list
    .map(r => `From 1234567890@xxx ${new Date(r.date).toUTCString()}\r\n${eml(r).replace(/^(>*From )/gm, ">$1")}`)
    .join("\r\n");
}

export function gmail(r, i = 0, opts = {}) {
  const authenticated = opts.authenticated !== undefined ? Boolean(opts.authenticated) : true;
  const headers = [
    { name: "From", value: r.from },
    { name: "Subject", value: r.subject },
    { name: "Date", value: r.date }
  ];
  if (opts.authHeader !== undefined) {
    if (opts.authHeader) headers.push({ name: "Authentication-Results", value: opts.authHeader });
  } else if (authenticated) {
    headers.push({
      name: "Authentication-Results",
      value: "mx.google.com; dkim=pass header.i=@uber.com header.s=s1; spf=pass smtp.mailfrom=bounces@uber.com; dmarc=pass header.from=uber.com"
    });
  }
  if (Array.isArray(opts.extraHeaders)) {
    for (const h of opts.extraHeaders) headers.push(h);
  }
  const part = r.html
    ? {
        mimeType: "multipart/alternative",
        headers,
        parts: [
          {
            mimeType: "text/plain",
            headers: [{ name: "Content-Type", value: "text/plain; charset=UTF-8" }],
            body: { data: b64url("View this receipt in HTML.") }
          },
          {
            mimeType: "text/html",
            headers: [{ name: "Content-Type", value: `text/html; charset=${r.charset || "UTF-8"}` }],
            body: { data: b64url(r.html) }
          }
        ]
      }
    : {
        mimeType: "text/plain",
        headers: headers.concat([{ name: "Content-Type", value: "text/plain; charset=UTF-8" }]),
        body: { data: b64url(r.text || "") }
      };
  return {
    id: `m${i}`,
    threadId: `t${i}`,
    internalDate: String(Date.parse(r.date)),
    payload: part
  };
}

/* ---------- 1. Legacy Uber receipt fixtures (2013 to 2026 + fixed 2017 tip + Eats) ---------- */

const legacy2017UsHtml = page(
  table(
    row("$31.20"),
    row("Thanks for choosing Uber, Sam"),
    row("November 6, 2017", "SELECT"),
    row("", "", "11:31am", "400 Hamilton Ave, Palo Alto, CA"),
    row("", "", "11:40am", "1500 Castro St, Mountain View, CA"),
    row("You rode with Pat"),
    row("4.30"),
    row("miles"),
    row("00:08:45"),
    row("Trip time"),
    row("SELECT"),
    row("Car"),
    row("Trip fare", "31.20"),
    row("Subtotal", "$31.20"),
    row("CHARGED", "$31.20"),
    row("xid22222222-3333-4444-8555-666666666666")
  )
);

export const receipts = [
  // 2013: plain text only, "Uber Ride Receipt", no pickup address
  {
    name: "2013-plain",
    from: "Uber <supportsf@uber.com>",
    subject: "Uber Ride Receipt",
    date: "Mon, 18 Feb 2013 20:32:55 +0000",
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
    expect: {
      day: "2013-02-18",
      time: "12:17",
      to: "500 Pine Street",
      city: "San Francisco",
      miles: 4.1,
      mins: 11,
      fare: 21,
      currency: "USD",
      status: "completed"
    }
  },

  // 2016: Dubai, kilometers, "CAR UberSELECT", raw HTML href Trip UUID extraction
  {
    name: "2016-dubai",
    from: "Uber Receipts <receipts@uber.com>",
    subject: "Your Monday evening trip with Uber",
    date: "Mon, 22 Feb 2016 18:10:15 +0000",
    html: page(
      table(
        row("", "February 22, 2016"),
        row("AED58.50", "Thanks for choosing Uber, Sam"),
        row("", "09:01pm Jumeirah Beach Rd - Dubai - United Arab Emirates"),
        row("09:21pm Sheikh Zayed Rd - Dubai - United Arab Emirates"),
        row("CAR UberSELECT", "kilometers 19.40", "TRIP TIME 00:20:16"),
        row("Base Fare", "8.00"),
        row("Distance", "39.88"),
        row("Time", "10.13"),
        row("Subtotal", "AED58.01"),
        row("CHARGED Personal &bull;&bull;&bull;&bull; 0000", "AED58.50"),
        row('Visit the <a href="https://riders.uber.com/trips/11111111-2222-4333-8444-555555555555">trip page</a>')
      )
    ),
    qp: true,
    expect: {
      id: "11111111-2222-4333-8444-555555555555",
      day: "2016-02-22",
      time: "21:01",
      from: "Jumeirah Beach Rd",
      to: "Sheikh Zayed Rd",
      city: "Dubai",
      miles: 12.05,
      mins: 20,
      fare: 58.5,
      currency: "AED",
      product: "Select"
    }
  },

  // 2017: US, "SELECT / Car", "4.30 / miles", "00:08:45 / Trip time"
  {
    name: "2017-us",
    from: "Uber Receipts <uber.us@uber.com>",
    subject: "Your Monday morning trip with Uber",
    date: "Mon, 06 Nov 2017 19:40:25 +0000",
    html: legacy2017UsHtml,
    expect: {
      id: "22222222-3333-4444-8555-666666666666",
      day: "2017-11-06",
      time: "11:31",
      from: "400 Hamilton Ave",
      to: "1500 Castro St",
      city: "Palo Alto",
      miles: 4.3,
      mins: 9,
      fare: 31.2,
      currency: "USD",
      product: "Select"
    }
  },

  // 2017: fixed tip update email (correctly updates both header $31.20 and CHARGED $31.20 to $35.20)
  {
    name: "2017-us-tip",
    from: "Uber Receipts <uber.us@uber.com>",
    subject: "Thanks for tipping! We've updated your Monday morning trip receipt",
    date: "Tue, 07 Nov 2017 09:00:00 +0000",
    html: legacy2017UsHtml
      .replace("$31.20</td></tr><tr><td>Thanks", "$35.20</td></tr><tr><td>Thanks")
      .replace("<td>CHARGED</td><td>$31.20", "<td>CHARGED</td><td>$35.20"),
    expectMerged: { fare: 35.2 }
  },

  // 2019: UAE, "[Personal]" subject, base64, "Select | 3.28 km | 13 min"
  {
    name: "2019-uae",
    from: "Uber Receipts <uber.uae@uber.com>",
    subject: "[Personal] Your Tuesday evening trip with Uber",
    date: "Tue, 16 Jul 2019 14:51:17 +0000",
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
    expect: {
      day: "2019-07-16",
      time: "18:37",
      from: "Marina Walk Tower",
      to: "City Walk Hotel",
      city: "Dubai",
      miles: 2.04,
      mins: 13,
      fare: 24.75,
      currency: "AED",
      product: "Select"
    }
  },

  // 2020: canceled trip with a fee
  {
    name: "2020-cancel",
    from: "Uber Receipts <uber.jordan@uber.com>",
    subject: "Receipt for canceled trip on Friday evening",
    date: "Fri, 28 Feb 2020 15:46:22 +0000",
    html: page(
      table(
        row("Cancellation Fee: $2.50 Fri, Feb 28, 2020"),
        row("We'll connect another time, Sam"),
        row("Here's the receipt for your canceled trip."),
        row("Total", "$2.50")
      )
    ),
    expect: {
      day: "2020-02-28",
      fare: 2.5,
      cancelFee: 2.5,
      currency: "USD",
      status: "canceled"
    }
  },

  // 2020: Jordan fare in JOD4.140, card charged in USD $5.84; Total wins
  {
    name: "2020-jordan",
    from: "Uber Receipts <uber.jordan@uber.com>",
    subject: "[Personal] Your Saturday evening trip with Uber",
    date: "Sat, 01 Feb 2020 18:48:05 +0000",
    html: page(
      table(row("Total: $5.84 Sat, Feb 01, 2020")) +
      table(row("Total", "$5.84"), row("Trip Fare", "JOD4.140"), row("Subtotal", "JOD4.140")) +
      table(row("Comfort", "4.10 km", "12 min")) +
      table(row("08:12pm"), row("Rainbow St - Amman - Jordan")) +
      table(row("08:24pm"), row("Abdali Blvd - Amman - Jordan"))
    ),
    expect: {
      day: "2020-02-01",
      time: "20:12",
      city: "Amman",
      fare: 5.84,
      currency: "USD",
      product: "Comfort",
      mins: 12
    }
  },

  // 2023: Saudi Arabia, "Total SAR 27.40November 15, 2023", kilometers
  {
    name: "2023-ksa",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Your Wednesday afternoon trip with Uber",
    date: "Wed, 15 Nov 2023 20:50:16 +0000",
    html: page(
      table(row("", "Total SAR 27.40November 15, 2023")) +
      table(row("Thanks for riding, Sam")) +
      table(row("Total", "SAR 27.40"), row("Trip fare", "SAR 25.63"), row("VAT", "SAR 3.42")) +
      table(row("Mastercard &bull;&bull;&bull;&bull;0000"), row("11/15/23 11:50 PM"), row("SAR 27.40")) +
      table(row("Comfort", "6.86 kilometers", "11 min")) +
      table(row("12:51 PM"), row("King Fahd Road, Olaya, Riyadh 12211, Saudi Arabia")) +
      table(row("1:03 PM"), row("Tahlia Street, Unit 4, Riyadh 12382, Saudi Arabia"))
    ),
    expect: {
      day: "2023-11-15",
      time: "12:51",
      from: "King Fahd Road",
      to: "Tahlia Street",
      city: "Riyadh",
      miles: 4.26,
      mins: 11,
      fare: 27.4,
      currency: "SAR",
      product: "Comfort"
    }
  },

  // 2026: current layout, "UberX" above "4.20 miles, 28 minutes", Trip ID
  {
    name: "2026-us",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Your Monday evening trip with Uber",
    date: "Tue, 10 Nov 2026 15:25:57 +0000",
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
    expect: {
      id: "33333333-4444-4555-8666-777777777777",
      day: "2026-11-09",
      time: "20:29",
      from: "800 Fillmore St",
      to: "1 Market St",
      city: "San Francisco",
      miles: 4.2,
      mins: 28,
      fare: 44.1,
      currency: "USD",
      product: "UberX"
    }
  },

  // 2026: requested at 11:58 PM, picked up after midnight; ride belongs to the next day
  {
    name: "2026-midnight",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Your Saturday night trip with Uber",
    date: "Sun, 15 Mar 2026 08:30:00 +0000",
    html: page(
      table(row("Mar 14, 2026 11:58 PM")) +
      table(row("Total", "£18.40")) +
      table(row("Trip details"), row("Comfort"), row("3.10 miles, 14 minutes")) +
      table(row("12:06 AM"), row("10 Upper Street, London N1 0PQ, UK")) +
      table(row("12:20 AM"), row("Heathrow Airport Terminal 5, Longford, Hounslow TW6 2GA, UK"))
    ),
    expect: {
      day: "2026-03-15",
      time: "00:06",
      from: "10 Upper Street",
      city: "London",
      fare: 18.4,
      currency: "GBP",
      product: "Comfort",
      airport: true
    }
  },

  // Not a ride: Uber Eats receipt must be skipped
  {
    name: "eats",
    from: "Uber Eats <noreply@uber.com>",
    subject: "Your Uber Eats order with Taco Place",
    date: "Fri, 01 Mar 2024 02:00:00 +0000",
    html: page(table(row("Total", "$21.00"), row("Thanks for ordering, Sam"))),
    expect: null
  }
];

/* ---------- 2. Multilingual receipt fixtures (AR, FR, ES, DE, PT) ---------- */

export const multilingualReceipts = [
  {
    name: "ar-dubai",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "رحلتك مع أوبر يوم السبت",
    date: "Sat, 15 Mar 2025 18:00:00 +0000",
    html: page(
      table(row("١٥ مارس ٢٠٢٥")) +
      table(row("شكراً لاختيارك أوبر")) +
      table(row("الإجمالي", "د.إ 45.50")) +
      table(row("Comfort", "8.5 كم", "22 دقيقة")) +
      table(row("٨:٣٠ م", "Dubai Mall - Dubai - United Arab Emirates")) +
      table(row("٨:٥٢ م", "Dubai Marina - Dubai - United Arab Emirates"))
    ),
    expect: {
      day: "2025-03-15",
      time: "20:30",
      from: "Dubai Mall",
      to: "Dubai Marina",
      city: "Dubai",
      miles: 5.28,
      mins: 22,
      fare: 45.5,
      currency: "AED",
      product: "Comfort"
    }
  },
  {
    name: "fr-paris",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Votre course avec Uber lundi soir",
    date: "Mon, 14 Jul 2025 17:15:00 +0000",
    html: page(
      table(row("14 juillet 2025")) +
      table(row("Merci d'avoir choisi Uber, Camille")) +
      table(row("Montant total", "24,50 €")) +
      table(row("Comfort", "6,4 km", "18 min")) +
      table(row("18h30", "10 Rue de Rivoli, Paris, France")) +
      table(row("18h48", "Gare du Nord, Paris, France"))
    ),
    expect: {
      day: "2025-07-14",
      time: "18:30",
      from: "10 Rue de Rivoli",
      to: "Gare du Nord",
      city: "Paris",
      miles: 3.98,
      mins: 18,
      fare: 24.5,
      currency: "EUR",
      product: "Comfort"
    }
  },
  {
    name: "es-madrid",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Tu viaje con Uber el lunes por la noche",
    date: "Mon, 20 Oct 2025 20:00:00 +0000",
    html: page(
      table(row("20 de octubre de 2025")) +
      table(row("Gracias por viajar con Uber, Lucia")) +
      table(row("Importe total", "18,75 €")) +
      table(row("UberX", "5,2 kilómetros", "15 minutos")) +
      table(row("21:10", "Gran Vía 28, Madrid, España")) +
      table(row("21:25", "Aeropuerto Barajas Terminal 4, Madrid, España"))
    ),
    expect: {
      day: "2025-10-20",
      time: "21:10",
      from: "Gran Vía 28",
      to: "Aeropuerto Barajas Terminal 4",
      city: "Madrid",
      miles: 3.23,
      mins: 15,
      fare: 18.75,
      currency: "EUR",
      product: "UberX",
      airport: true
    }
  },
  {
    name: "de-berlin",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Deine Fahrt mit Uber am Mittwoch",
    date: "Wed, 05 Mar 2025 14:00:00 +0000",
    html: page(
      table(row("5. März 2025")) +
      table(row("Vielen Dank fuer deine Fahrt mit Uber")) +
      table(row("Gesamtbetrag", "29,40 €")) +
      table(row("Comfort", "9,8 km", "24 Minuten")) +
      table(row("14:15", "Alexanderplatz 1, Berlin, Deutschland")) +
      table(row("14:39", "Kurfürstendamm 20, Berlin, Deutschland"))
    ),
    expect: {
      day: "2025-03-05",
      time: "14:15",
      from: "Alexanderplatz 1",
      to: "Kurfürstendamm 20",
      city: "Berlin",
      miles: 6.09,
      mins: 24,
      fare: 29.4,
      currency: "EUR",
      product: "Comfort"
    }
  },
  {
    name: "pt-saopaulo",
    from: "Uber Receipts <noreply@uber.com>",
    subject: "Sua viagem com a Uber na quarta-feira",
    date: "Wed, 12 Mar 2025 13:00:00 +0000",
    html: page(
      table(row("12 de março de 2025")) +
      table(row("Obrigado por viajar com a Uber")) +
      table(row("Valor total", "R$ 34,90")) +
      table(row("UberX", "7,5 quilômetros", "19 minutos")) +
      table(row("09:20", "Av. Paulista 1000, Sao Paulo, Brasil")) +
      table(row("09:39", "Aeroporto de Congonhas, Sao Paulo, Brasil"))
    ),
    expect: {
      day: "2025-03-12",
      time: "09:20",
      from: "Av. Paulista 1000",
      to: "Aeroporto de Congonhas",
      city: "Sao Paulo",
      miles: 4.66,
      mins: 19,
      fare: 34.9,
      currency: "BRL",
      product: "UberX",
      airport: true
    }
  }
];

/* ---------- 3. Multi-stop receipt fixture ---------- */

export const multiStopReceipt = {
  name: "2025-multistop",
  from: "Uber Receipts <noreply@uber.com>",
  subject: "Your Friday evening trip with Uber",
  date: "Fri, 18 Apr 2025 22:05:00 +0000",
  html: page(
    table(row("Apr 18, 2025 6:05 PM")) +
    table(row("Thanks for riding, Sam")) +
    table(row("Total", "$38.50")) +
    table(row("Trip details"), row("UberX Priority"), row("8.40 miles, 35 minutes")) +
    table(row("6:10 PM"), row("200 Main St, Seattle, WA 98104, USA")) +
    table(row("6:22 PM"), row("400 Pike St, Seattle, WA 98101, USA")) +
    table(row("6:45 PM"), row("1500 Ballard Ave, Seattle, WA 98107, USA")) +
    table(row("Trip ID:", "44444444-5555-4666-8777-888888888888"))
  ),
  expect: {
    id: "44444444-5555-4666-8777-888888888888",
    day: "2025-04-18",
    time: "18:10",
    endTime: "18:45",
    from: "200 Main St",
    to: "1500 Ballard Ave",
    city: "Seattle",
    miles: 8.4,
    mins: 35,
    fare: 38.5,
    currency: "USD",
    product: "UberX Priority"
  }
};

/* ---------- 4. Hostile security & edge-case fixtures ---------- */

export const hostileFixtures = {
  xssCurrencyCsv: [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,currency_code,begintrip_address,dropoff_address,product_type_name,city_name",
    'completed,2025-06-01 09:00:00,2025-06-01 09:20:00,4.5,28.50,"<img src=x onerror=alert(1)>","100 <script>alert(1)</script> St, Seattle, WA","<svg onload=alert(2)> Plaza, Seattle, WA","<img src=x onerror=alert(3)>","<img src=x onerror=alert(4)>"',
    'completed,2025-06-02 18:10:00,2025-06-02 18:35:00,6.2,34.00,USD,"100 <script>alert(1)</script> St, Seattle, WA","<img src=x onerror=alert(5)> Cafe, Seattle, WA",UberX,"<b onmouseover=alert(6)>Seattle</b>"',
    'completed,2025-06-03 22:30:00,2025-06-03 22:45:00,2.1,16.75,USD,"200 ""quoted"" <img src=1 onerror=alert(7)> Ave","<svg/onload=alert(8)> Terminal 1",Comfort,Seattle',
    'completed,2025-06-04 08:15:00,2025-06-04 08:30:00,3.3,22.00,USD,"300 Market St, Seattle, WA","400 Pine St, Seattle, WA",UberX,Seattle',
    'completed,2025-06-05 12:00:00,2025-06-05 12:25:00,5.0,31.00,USD,"300 Market St, Seattle, WA","500 Olive Way, Seattle, WA",UberXL,Seattle',
    'completed,2025-06-06 19:00:00,2025-06-06 19:20:00,4.1,26.00,USD,"300 Market St, Seattle, WA","600 Broadway, Seattle, WA",Black,Seattle'
  ].join("\n"),

  spoofedYear2099: {
    name: "spoofed-2099",
    from: '"uber.com" <evil@attacker.test>',
    subject: "Your Monday evening trip with Uber",
    date: "Mon, 01 Jan 2099 12:00:00 +0000",
    html: page(
      table(
        row("Jan 1, 2099 12:00 PM"),
        row("Thanks for riding, Victim"),
        row("Total", "$9999.00"),
        row("UberX", "10.0 miles", "30 min"),
        row("12:00 PM", "1 Evil Way, Nowhere, US"),
        row("12:30 PM", "2 Attacker Blvd, Nowhere, US")
      )
    )
  },

  // 40 KB hostile input targeting comment/tag/money/date regex backtracking
  redosHtml40kb:
    "<!DOCTYPE html><html><body>" +
    "<!-- " + "a".repeat(12000) +
    "<style>" + "x: 1; ".repeat(2000) +
    "<div " + "attr='".repeat(1500) +
    "Total " + " ".repeat(8000) + "USD " + "9".repeat(2000) +
    "<table><tr><td>" + "Total ".repeat(1000) + "$12.34</td></tr></table>" +
    "</body></html>",

  // EOF closing MIME boundary with ZERO trailing newline
  eofClosingBoundaryEml: [
    "From: Uber Receipts <noreply@uber.com>",
    "To: sam@example.com",
    "Subject: Your Thursday trip with Uber",
    "Date: Thu, 10 Apr 2025 18:00:00 +0000",
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="b_eof_99"',
    "",
    "--b_eof_99",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "View in HTML",
    "--b_eof_99",
    "Content-Type: text/html; charset=UTF-8",
    "",
    page(
      table(
        row("Apr 10, 2025 5:30 PM"),
        row("Thanks for riding, Sam"),
        row("Total", "$19.25"),
        row("UberX", "2.80 miles", "11 min"),
        row("5:32 PM", "100 First Ave, Seattle, WA"),
        row("5:43 PM", "500 Terry Ave, Seattle, WA")
      )
    ),
    "--b_eof_99--"
  ].join("\r\n"),

  // 4-byte UTF-8 emoji in quoted-printable + soft line break with trailing space (= \r\n)
  emojiQpEml: [
    "From: Uber Receipts <noreply@uber.com>",
    "To: sam@example.com",
    "Subject: Your Friday evening trip with Uber",
    "Date: Fri, 11 Apr 2025 20:00:00 +0000",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<!DOCTYPE html><html><body><table>",
    "<tr><td>April 11, 2025</td></tr>",
    "<tr><td>Thanks for riding =F0=9F=9A=95 \uD83D\uDE97= \r\nwith Uber!</td></tr>",
    "<tr><td>Total</td><td>$15.75</td></tr>",
    "<tr><td>UberX</td><td>3.00 miles</td><td>12 min</td></tr>",
    "<tr><td>7:15 PM</td><td>100 Taxi =F0=9F=9A=95 Plaza, Seattle, WA</td></tr>",
    "<tr><td>7:27 PM</td><td>200 Harbor =F0=9F=8C=8A View, Seattle, WA</td></tr>",
    "</table></body></html>"
  ].join("\r\n"),

  // Latin-1 / Windows-1252 charset with raw pound (0xA3) and euro (0x80) in QP
  latin1PoundEml: [
    "From: Uber Receipts <noreply@uber.com>",
    "To: sam@example.com",
    "Subject: Your Tuesday trip with Uber",
    "Date: Tue, 08 Apr 2025 11:00:00 +0000",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=iso-8859-1",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<!DOCTYPE html><html><body><table>" +
      "<tr><td>April 8, 2025</td></tr>" +
      "<tr><td>Thanks for riding, Sam</td></tr>" +
      "<tr><td>Total</td><td>=A322.50</td></tr>" +
      "<tr><td>UberX</td><td>4.10 miles</td><td>16 min</td></tr>" +
      "<tr><td>10:00 AM</td><td>10 Downing St, London SW1A 2AA, UK</td></tr>" +
      "<tr><td>10:16 AM</td><td>King's Cross, London N1C 4TB, UK</td></tr>" +
      "</table></body></html>"
  ].join("\r\n"),

  // ISO-8859-15 (Latin-9) charset with euro byte 0xA4
  latin9EuroEml: [
    "From: Uber Receipts <noreply@uber.com>",
    "To: sam@example.com",
    "Subject: Your Wednesday trip with Uber",
    "Date: Wed, 09 Apr 2025 11:00:00 +0000",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=iso-8859-15",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<!DOCTYPE html><html><body><table>" +
      "<tr><td>April 9, 2025</td></tr>" +
      "<tr><td>Thanks for riding, Sam</td></tr>" +
      "<tr><td>Total</td><td>=A431,20</td></tr>" +
      "<tr><td>Comfort</td><td>5.00 km</td><td>14 min</td></tr>" +
      "<tr><td>10:00 AM</td><td>10 Rue de la Paix, Paris, France</td></tr>" +
      "<tr><td>10:14 AM</td><td>Louvre Museum, Paris, France</td></tr>" +
      "</table></body></html>"
  ].join("\r\n"),

  // Windows-1252 / Latin-1 aliased charset with euro byte 0x80 (WHATWG Encoding Standard)
  latin1EuroEml: [
    "From: Uber Receipts <noreply@uber.com>",
    "To: sam@example.com",
    "Subject: Your Wednesday trip with Uber",
    "Date: Wed, 09 Apr 2025 11:00:00 +0000",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=windows-1252",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<!DOCTYPE html><html><body><table>" +
      "<tr><td>April 9, 2025</td></tr>" +
      "<tr><td>Thanks for riding, Sam</td></tr>" +
      "<tr><td>Total</td><td>=8031,20</td></tr>" +
      "<tr><td>Comfort</td><td>5.00 km</td><td>14 min</td></tr>" +
      "<tr><td>10:00 AM</td><td>10 Rue de la Paix, Paris, France</td></tr>" +
      "<tr><td>10:14 AM</td><td>Louvre Museum, Paris, France</td></tr>" +
      "</table></body></html>"
  ].join("\r\n"),

  // 10 KB ARC/DKIM header block + unescaped "\nFrom " line in body
  buildLongHeaderAndUnescapedFromMbox() {
    const bigArc =
      "ARC-Seal: i=1; a=rsa-sha256; t=1700000000; cv=none;\r\n" +
      Array.from({ length: 140 }, (_, idx) => ` b${idx}=${"A".repeat(70)};`).join("\r\n") +
      "\r\n";

    const msg1 =
      `From 111@xxx Mon Apr 14 12:00:00 2025\r\n` +
      bigArc +
      `From: Uber Receipts <noreply@uber.com>\r\n` +
      `Subject: Your Monday trip with Uber\r\n` +
      `Date: Mon, 14 Apr 2025 12:00:00 +0000\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
      `April 14, 2025\r\n` +
      `Thanks for riding, Sam\r\n` +
      `From downtown to the pier was smooth.\r\n` +
      `Total $18.00\r\n` +
      `UberX | 3.2 miles | 14 min\r\n` +
      `11:10 AM | 100 Pine St, Seattle, WA\r\n` +
      `11:24 AM | 200 Pier Way, Seattle, WA\r\n`;

    const nonUberMsg =
      `From 222@xxx Mon Apr 14 13:00:00 2025\r\n` +
      bigArc +
      `From: Newsletter <news@example.org>\r\n` +
      `Subject: Weekly Digest\r\n` +
      `Date: Mon, 14 Apr 2025 13:00:00 +0000\r\n\r\n` +
      `Just a regular newsletter.\r\n`;

    return msg1 + "\r\n" + nonUberMsg;
  }
};

/* ---------- 5. Domain & CSV fixtures ---------- */

export const csvFixtures = {
  // 4-year multi-currency traveler: 2022 USD, 2023 AED, 2024 JPY, 2025 GBP + cancel fees
  multiCurrencyCsv: [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,cancellation_fee_local,currency_code,begintrip_address,dropoff_address,product_type_name,city_name",
    'completed,2022-03-10 08:30:00,2022-03-10 08:50:00,5.0,25.00,0,USD,"100 Main St, Seattle, WA","200 Office Way, Seattle, WA",UberX,Seattle',
    'completed,2022-07-15 19:00:00,2022-07-15 19:25:00,7.5,35.00,0,USD,"200 Office Way, Seattle, WA","300 Pike St, Seattle, WA",Comfort,Seattle',
    'canceled,2022-09-01 10:00:00,,0,0,5.00,USD,"100 Main St, Seattle, WA",,UberX,Seattle',
    'completed,2023-02-11 20:10:00,2023-02-11 20:30:00,8.0,60.00,0,AED,"Dubai Mall, Dubai, UAE","Marina Walk, Dubai, UAE",Select,Dubai',
    'completed,2023-06-20 14:00:00,2023-06-20 14:25:00,10.0,75.00,0,AED,"Marina Walk, Dubai, UAE","DXB Terminal 3, Dubai, UAE",Black,Dubai',
    'canceled,2023-08-05 09:00:00,,0,0,15.00,AED,"Marina Walk, Dubai, UAE",,Select,Dubai',
    'completed,2024-04-03 11:00:00,2024-04-03 11:20:00,4.0,2800,0,JPY,"Shibuya Station, Tokyo, Japan","Shinjuku Tower, Tokyo, Japan",Black,Tokyo',
    'completed,2024-10-12 22:00:00,2024-10-12 22:30:00,6.5,4200,0,JPY,"Ginza Six, Tokyo, Japan","Haneda Airport, Tokyo, Japan",Comfort,Tokyo',
    'completed,2025-05-02 09:15:00,2025-05-02 09:40:00,4.2,24.50,0,GBP,"10 Baker St, London, UK","Canary Wharf, London, UK",UberX,London',
    'completed,2025-05-10 17:30:00,2025-05-10 18:00:00,5.8,31.20,0,GBP,"Canary Wharf, London, UK","Heathrow Airport, London, UK",Comfort,London',
    'completed,2025-05-18 21:00:00,2025-05-18 21:20:00,3.1,18.30,0,GBP,"Soho Square, London, UK","10 Baker St, London, UK",UberX,London'
  ].join("\n"),

  // All 5 TZ/DST cases in CSV format
  tzDstCsv: [
    "status,begintrip_timestamp_utc,dropoff_timestamp_utc,begintrip_timestamp_local,dropoff_timestamp_local,begintrip_lat,begintrip_lng,dropoff_lat,dropoff_lng,trip_distance_miles,fare_amount,currency_code,begintrip_address,dropoff_address,product_type_name",
    // Case 1: Cross-midnight UTC -> Dubai local (22:30 UTC on Jan 10 -> 02:30 AM Jan 11 in Asia/Dubai UTC+4)
    'completed,2025-01-10 22:30:00 +0000 UTC,2025-01-10 22:50:00 +0000 UTC,,,25.2048,55.2708,25.1972,55.2744,4.0,42.00,AED,"DIFC, Dubai, UAE","Dubai Mall, Dubai, UAE",UberX',
    // Case 2: DST summer in New York (2025-07-15 16:00 UTC -> 12:00 PM EDT, immune to viewer TZ)
    'completed,2025-07-15 16:00:00Z,2025-07-15 16:25:00Z,,,40.7128,-74.0060,40.7580,-73.9855,3.5,28.00,USD,"SoHo, New York, NY","Midtown, New York, NY",UberX',
    // Case 3: Epoch-0 / 1969-12-31 sentinel rows must be rejected
    'completed,1969-12-31 23:59:59 +0000 UTC,1970-01-01 00:10:00 +0000 UTC,,,47.61,-122.33,47.62,-122.34,1.0,10.00,USD,"Bad Row","Bad Row",UberX',
    'completed,1970-01-01 00:00:00Z,1970-01-01 00:15:00Z,,,47.61,-122.33,47.62,-122.34,1.0,10.00,USD,"Epoch Zero","Epoch Zero",UberX',
    // Case 4: Spaced offset -05:00 without coordinates preserves wall-clock hour (19:45)
    'completed,2025-02-14 19:45:00 -05:00,2025-02-14 20:05:00 -05:00,,,,,,,2.4,19.50,USD,"Beacon Hill, Boston, MA","Back Bay, Boston, MA",Comfort',
    // Case 5: Mixed local begin + UTC dropoff only (no local dropoff, no UTC begin) -> MUST NOT subtract across clocks
    'completed,,2025-05-01 16:20:00Z,2025-05-01 20:00:00,,25.2048,55.2708,25.1972,55.2744,3.0,30.00,AED,"Downtown, Dubai, UAE","Marina, Dubai, UAE",UberX'
  ].join("\n"),

  // Rides with zero miles, zero mins, zero fare (null safety)
  zeroStatsCsv: [
    "status,begintrip_timestamp_local,dropoff_timestamp_local,trip_distance_miles,fare_amount,currency_code,begintrip_address,dropoff_address,product_type_name",
    "completed,2025-03-01 10:00:00,,0,0,USD,,,",
    "completed,2025-03-02 11:00:00,,0,0,USD,,,",
    "completed,2025-03-03 12:00:00,,0,0,USD,,,",
    "completed,2025-03-04 13:00:00,,0,0,USD,,,",
    "completed,2025-03-05 14:00:00,,0,0,USD,,,",
    "completed,2025-03-06 15:00:00,,0,0,USD,,,"
  ].join("\n"),

  // All-canceled CSV (empty completed state)
  allCanceledCsv: [
    "status,request_timestamp_local,cancellation_fee_local,currency_code,product_type_name",
    "canceled,2025-04-01 08:00:00,5.00,USD,UberX",
    "rider_canceled,2025-04-02 09:00:00,0,USD,UberX",
    "UNCOMPLETED,2025-04-03 10:00:00,5.00,USD,Comfort",
    "NOT_COMPLETED,2025-04-04 11:00:00,0,USD,UberXL"
  ].join("\n")
};
