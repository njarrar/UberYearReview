# Getting Uber Ride Data for a Year in Review App

Research date: 2 December 2026.

## Short answer

The only reliable way for a rider to get a full ride history as data is Uber's own **Download your data** export. It gives a zip of CSV files. The rider file is `trips_data` (now `trips_data-0.csv`). There is no open public API a normal developer can use to read a rider's history today. Email receipts and the riders.uber.com trips page work as fallbacks, but they are slower and messier.

Plan for **two CSV schemas**. Older exports use Title Case headers like `Begin Trip Time`. Newer exports use snake_case headers like `begintrip_timestamp_utc`. A good parser reads the header row and maps both.

---

## 1. Uber "Download your data"

### Where it lives

- Web: `https://myprivacy.uber.com/exploreyourdata/download` (also seen as `https://myprivacy.uber.com/privacy/exploreyourdata/download`). Log in, click **Request**, then come back and click the download button when it is ready.
- App: the rider app settings hold a Privacy area with a "Download your data" option (one third-party summary gives the path as Settings > Privacy > Manage Your Data; exact menu labels are unconfirmed and may vary by app version).
- Uber's US privacy notice says: "You can also use our Download Your Data feature to download a copy of the most requested data."

### How long it takes

- Princeton's rideshare study tells users to expect 24 to 72 hours, and says it was closer to 24 hours in practice.
- Older reports say "a few hours" (2019 era) or "a few days".
- Uber sends an email when the file is ready. Princeton gives this Gmail search for it: `from:noreply@uber.com "data is ready for download"`.

### Format and zip layout

The download is a `.zip` of CSV files. Folder names seen in real exports:

| Folder | Files seen (new style) | Files seen (old style) |
|---|---|---|
| `Rider/` | `trips_data-0.csv`, `rider_app_analytics-0.csv`, `rider_lifetime_ratings_received-0.csv` | `trips_data.csv` |
| `Eats/` | `user_orders-0.csv` | `eats_order_details.csv`, `eats_restaurant_names.csv` |
| `Account and Profile/` | `user_profile-0.csv`, `customer_support_tickets-0.csv`, `rider_eater_saved_locations.csv` | |

Notes:

- The root folder is often `Uber Data/` (for example `Uber Data/Rider/trips_data.csv` in a 2019 export, and `Uber Data/Rider/trips_data-0.csv` in a newer one). Some tools also report a `Trip Data/` or `Eater/` folder. Do not hard-code paths. Search the zip for any file whose name matches `trips_data(-N)?.csv`.
- The `-0` suffix means a file may be split into parts (`-0`, `-1`, ...). Read all parts. (Splitting into more than one part is unconfirmed; the suffix suggests it.)
- Uber's help page lists these data groups: Account and Profile, Driver / Delivery Partner, Eater, Rider. The rider trip file is described as a "Trips Data Summary" with "when and where a trip was requested, started, and ended, plus distance traveled".
- App analytics files hold only the last 30 days.
- Not included: SSN, mailing address, full bank or card details, ETA and pricing math, promo details.

### Rider trip columns, old schema (confirmed)

Header confirmed in the y0nil Kusto blog (2019), the joshur19 heatmap README, and the srcole notebook (2019 export):

```
City, Product Type, Trip or Order Status, Request Time, Begin Trip Time,
Begin Trip Lat, Begin Trip Lng, Begin Trip Address, Dropoff Time,
Dropoff Lat, Dropoff Lng, Dropoff Address, Distance (miles),
Fare Amount, Fare Currency
```

That is 15 columns. A Brazil export from 2021 (faspy sample) has only 13: it drops `Begin Trip Address` and `Dropoff Address`, and `City` holds a number code (`458`), not a name.

Time format: `2019-06-22 16:21:40 +0000 UTC`.

### Rider trip columns, new schema (confirmed in several sources)

Confirmed by the University of Chicago DSAR schema repo (`schemas/Uber/Rider/trips_data-#.csv.schema.json`), the Princeton rideshare study site, and open-source parsers (rydsta, Companion-Memory, uber-wrapped). The core columns:

```
city_name, currency_code, timezone, flow, product_type_name, global_product_name,
request_timestamp_local, request_timestamp_utc, request_lat, request_lng,
begintrip_timestamp_local, begintrip_timestamp_utc, begintrip_lat, begintrip_lng,
begintrip_address, dropoff_timestamp_local, dropoff_timestamp_utc,
dropoff_lat, dropoff_lng, destination_lat, destination_lng, has_destination,
destination_string, dropoff_address, eta, surge_multiplier, is_surged,
is_pool_matched, request_to_begin_distance_miles,
request_to_begin_duration_seconds, trip_distance_miles, trip_duration_seconds,
status, is_completed, fare_amount, is_fare_split, is_flat_rate, is_cash_trip,
client_app_version, client_device, is_scheduled_trip, is_airport_trip,
is_multidestination, profile_type, card_number
```

Fare breakdown columns come in `_local` and `_usd` pairs: `promotion`, `credits`, `client_upfront_fare`, `original_fare`, `base_fare`, `surge_fare`, `minimum_fare_roundup`, `per_mile_fare`, `per_minute_fare`, `cancellation_fee`, `rounding_down_amount`, `service_fee`, `toll_amount`, `booking_fee`, `earnings_boost`, `wait_time_fare`, `long_distance_surcharge`. Also `fare_distance_miles`, `fare_duration_minutes`, `wait_duration_minutes`, `driver_cancellation_reason`, `cancellation_type`, `ufp_type`, `has_client_upfront_fare`, `concierge_source_type`, `is_directed_dispatch_trip`.

The UChicago schema also lists the old column names (`city`, `product_type`, `request_time`, `begin_trip_time`, `dropoff_time`, `distance`, `fare_currency`) in lower case. That means their study saw both styles.

Things still unconfirmed:

- The date Uber switched from the old to the new schema.
- The exact timestamp text in the new schema. One parser says ISO 8601 such as `2019-01-16T11:33:09.000Z`; the Princeton page shows only clock times. Parse both.
- The full list of `status` values. Seen: `completed`, `rider_canceled`, `driver_canceled` (old schema: `COMPLETED`, `CANCELED`). Others such as `unfulfilled` appear in parser code only.
- What `card_number` holds (likely a masked or last-four value). Treat it as sensitive and drop it on load.

### Rider lifetime trips file (confirmed, December 2026 download)

Newer downloads name the trips file `Uber Data/Rider/rider_lifetime_trips-0.csv`. It uses the snake_case layout above, with these differences seen in a real file (format only, no values kept):

- No `fare_amount`, `begintrip_address` or `dropoff_address`. Places come from `begintrip_string` and `destination_string`, written as `Place - Area - City`.
- Price is `original_fare_local` / `original_fare_usd`, with `client_upfront_fare_local` / `_usd` when an upfront price was shown. Every money column has a `_usd` twin, so fares can be summed in US dollars without outside rates.
- The fare parts (`base_fare`, `per_mile_fare`, `per_minute_fare`, ...) are rates and pieces, not a total. They don't add up to the fare.
- Rides before about 2019 have no fare, no currency, no distance and no address text. They still have times and map points.
- `currency_code` is blank on many rows, including some with a fare.
- `status` values seen: `completed`, `rider_canceled`, `driver_canceled`, `unfulfilled`. `is_completed` is `true` or `false`.
- Times look like `2024-05-03 14:22:11`, with no zone. Both `_local` and `_utc` are given.
- The zip also holds `rider_app_analytics-0.csv` (large), `rider_lifetime_ratings_received-0.csv` and `Eats/eats_order_details-0.csv`.

### Uber Eats files

- New: `Eats/user_orders-0.csv` with `City_Name, Restaurant_Name, Request_Time_Local, Final_Delivery_Time_Local, Order_Status, Item_Name, Item_quantity, Customizations, Customization_Cost_Local, Special_Instructions, Item_Price, Order_Price, Currency`. One row per line item. `Order_Price` repeats on each item row, so group by order before you sum.
- Old: `Eats/eats_order_details.csv` (seen with `Territory, Restaurant ID, Order ID, Order Time, Order Status, Item Name, Customizations, Special Instructions, Item Price, Order Price, Currency` in one test fixture; unconfirmed against a real file) and `eats_restaurant_names.csv` (join on `Restaurant ID`).

---

## 2. Public API for rider history

**Status: not usable for a normal public app today.**

- The Riders API once had `GET /v1.1/history` (released 2014-09-12) and `GET /v1.2/history` ("User Activity v1.2", released 2015-04-21). `/v1/history` was deprecated on 2015-03-13.
- Scopes: `history` (trip times, product type, city) and `history_lite` (same, no city). Uber's scopes page still lists both as "General" scopes, with no deprecation note.
- On 2018-02-15 Uber announced deprecation of `/v1` and `/v1.1` endpoints and made several APIs private.
- Uber's FAQ says location data is given "only during active ride requests", so the history endpoint no longer returns pickup or dropoff locations.
- By June 2019 developers reported that server tokens were gone from the dashboard and that they were told to "reach out to your Uber BD Representative" (Home Assistant forum, 6 June 2019).
- Today the Riders API intro says: "Access to this API endpoint requires approval from Uber" and tells developers to "contact your Uber Business Development representative". The current API reference sidebar lists no history endpoint.
- The migration guide maps `GET /v1.2/history` to a new scope `ride_request.user_history` and says server tokens "are being completely deprecated". It gives no dates.

Conclusion: the history endpoint still appears in some docs, but access is gated behind a business deal. Even with access, it lacks location data. Whether any new app can get `history` or `ride_request.user_history` today is unconfirmed; assume no. Do not build on it.

---

## 3. Fallbacks

### Email receipts

- Gmail search: `from:noreply@uber.com subject:"trip with Uber"`. Ride receipt subjects look like "Your Tuesday morning trip with Uber". Older receipts (mid 2010s) came from `Uber Receipts <uber.us@uber.com>`, so search `from:(noreply@uber.com OR uber.us@uber.com)`.
- `noreply@uber.com` also sends marketing, Eats receipts, and the data-ready email. Filter by subject and body text such as "Thanks for riding".
- Fields a receipt holds: trip date, pickup time and address, dropoff time and address, total paid, fare breakdown (base, time, distance, fees, tolls, tip, promos), payment method, product type, and usually distance and trip length. Driver name is shown too. The layout changes by country and over time, so parse by label, not by position. Receipt times are local time.
- Distance and duration on receipts: commonly shown, but unconfirmed for every region and era.
- Spoofing: do not trust the From line alone; check DKIM or SPF if you ingest mail at scale.
- Gaps: receipts only exist for trips where email was on; cancelled trips with no fee may have no receipt.

### riders.uber.com trips page

- `https://riders.uber.com/trips` lists past trips. Each trip has "View Receipt" (print or PDF) and "Resend Receipt". There is no bulk download.
- Third-party tools scrape this page using the signed-in session: `andreykaipov/uber-receipts` (shell script using `sid` and `csid` cookies), RideShare Trip Stats browser extension (`jonluca/uber-trip-stats`). The extension notes the live feed "may expose only a recent window" of trips (unconfirmed by Uber).
- Scraping with session cookies may break Uber's terms and breaks when the page changes. Not a good base for a public app.

### Other third-party tools

- Tailride: connects Gmail or Outlook and a browser extension to pull Uber receipt PDFs and parse date, route, fare, tax, tip, surge, tolls. Paid per document.
- Ride Receipts (`ridereceipts` npm desktop app): downloads Uber invoices; last updated June 2022, likely stale.
- Open-source parsers of the export that confirm the formats above: `joshur19/uber-heatmap`, `dbabbs/mobility-map`, `skylerluk/uber-wrapped.vercel.app` (a browser-only "Wrapped" app, close to this project), `aksharahegde/rydsta`.

---

## 4. GDPR, CCPA, and region differences

- Uber's privacy notice: "Depending on where you are located, you may have the right to access your data and to portability of your data." Everyone, in any region, can view trip history in the app or website.
- EEA, UK, Switzerland (GDPR Art. 15 access, Art. 20 portability): a company must reply within one month, and may extend by two more months for hard cases. Users can also complain to their data protection authority.
- California (CCPA/CPRA) and other US states: Uber points to `privacy.uber.com/us`. The law gives 45 days, plus 45 more if needed.
- The self-serve download is the fast path in all regions. A formal request to Uber's Data Protection Officer can cover data the download leaves out.
- Retention: Uber keeps trip and order data for "the sooner of life of account or 7 years". Very old trips may be gone, and a deleted account loses history (deleted within about 90 days).
- Region quirks seen in real files: Brazil export with numeric `City` codes and no address columns; mixed currencies for people who travel.

---

## 5. Gotchas for the parser

1. **Time zones.** Old schema times are UTC (`+0000 UTC` suffix). To get local time you must convert by place; there is no time zone column, so use the trip lat/lng or city. New schema gives both `_utc` and `_local` plus a `timezone` column; prefer `_local` for "time of day" charts. One Princeton example shows `timezone` as `EST`, not an IANA name, so handle short codes too.
2. **Cancelled trips.** They stay in the file. Old schema: status `CANCELED`, begin and dropoff times set to `1970-01-01 00:00:00`, zero distance and fare. New schema: `status` like `rider_canceled`, `is_completed` false, empty begin and dropoff times, but a `cancellation_fee_local` may be charged. Count cancellation fees as spend if you want true totals.
3. **Status case.** `COMPLETED` (old) vs `completed` (new). Compare in lower case and match `/cancel/`.
4. **Currency mix.** Each row has its own currency (`Fare Currency` or `currency_code`). Do not sum across currencies. Either group by currency or convert with a rate on the trip date. The new schema has `_usd` columns for fare parts, which help, but `fare_amount` itself has no `_usd` twin.
5. **Missing distance and coordinates.** Distance is 0 for cancelled trips. One 554-row export had 29 rows with empty lat/lng. Some trips lack addresses entirely (Brazil sample). Fall back to a straight-line distance from lat/lng, or skip.
6. **Miles only.** Distance is in miles in both schemas, even outside the US. Convert for km users (x 1.60934).
7. **Addresses vs lat/lng.** Addresses are strings and can be blank, and the old schema has no request point. Lat/lng is more reliable for maps. Dropoff coordinates are where the ride ended, which may differ from the destination entered (`destination_lat/lng` in the new schema).
8. **Product names drift.** `UberX` vs `uberX`, `Express Pool: MATCHED`, `UberEATS Marketplace`. Normalize case and map to a few groups. Old exports may mix Eats rows into the trips file; check product type.
9. **Header row and split files.** Read headers by name, not position. Merge `trips_data-0.csv`, `-1`, and so on.
10. **Privacy.** The file has home and work addresses, exact coordinates, and a `card_number` column. Parse in the browser, drop `card_number`, and never upload raw rows.
11. **Old data limit.** History may stop at 7 years back.

---

## Sources

Uber official

- What's in your data download: https://help.uber.com/h/3d476006-87a4-4404-ac1e-216825414e05
- How to get a trip receipt: https://help.uber.com/h/846f6cad-6f27-492a-9e0b-d2f056e1298e
- Uber US privacy notice: https://www.uber.com/legal/en/document/?name=privacy-notice&country=united-states&lang=en
- Riders API intro (approval needed): https://developer.uber.com/docs/riders/introduction
- Riders API scopes: https://developer.uber.com/docs/riders/guides/scopes
- Riders API change log: https://developer.uber.com/docs/riders/change-log
- Migration steps (server tokens, `ride_request.user_history`): https://developer.uber.com/docs/riders/guides/migration-steps
- Developer FAQ (no location in history): https://developer.uber.com/docs/faq

Research and community

- Princeton rideshare study, request steps: https://github.com/jane2620/rideshare-delivery-site/blob/main/eta/request.html
- Princeton rideshare study, field list: https://github.com/jane2620/rideshare-delivery-site/blob/main/eta/info.html
- Princeton request guide (PDF, now 404): https://rideshare-study.cs.princeton.edu/resources/request_data_guide.pdf
- UChicago DSAR export schemas: https://github.com/UChicagoSUPERgroup/dsar-export-schemas
- Home Assistant forum, API pulled (June 2019): https://community.home-assistant.io/t/uber-public-apis-no-longer-available/120457
- GDPR Art. 15: https://gdpr-info.eu/art-15-gdpr/

Parsers and samples on GitHub

- y0nil Kusto blog (old header, UTC, cancelled rows): https://y0nil.github.io/kusto.blog/blog-posts/analyzing-uber-rides-history.html
- joshur19/uber-heatmap (old header): https://github.com/joshur19/uber-heatmap
- faspy Brazil sample CSV: https://raw.githubusercontent.com/faspy/raw_data/main/trips_data.csv
- srcole/personal-data-requests (2019 export path, mixed currency): https://github.com/srcole/personal-data-requests/blob/master/Uber.ipynb
- dbabbs/mobility-map: https://github.com/dbabbs/mobility-map
- aksharahegde/rydsta format doc (new schema, Eats columns): https://github.com/aksharahegde/rydsta/blob/main/docs/ride-data-format.md
- Companion-Memory Uber importer (both schemas): https://github.com/companionintelligence/Companion-Memory/blob/main/backend/apps/api/src/domains/import/datasources/uber.ts
- skylerluk/uber-wrapped.vercel.app: https://github.com/skylerluk/uber-wrapped.vercel.app
- jonluca/uber-trip-stats: https://github.com/jonluca/uber-trip-stats
- stephenthoma/uber-lunchmoney-importer (old Eats paths): https://github.com/stephenthoma/uber-lunchmoney-importer
- ahhh/trip-receipts (CSV plus PDF receipt dedupe): https://github.com/ahhh/trip-receipts
- andreykaipov/uber-receipts: https://github.com/andreykaipov/uber-receipts
- Towards Data Science EDA article (missing lat/lng count): https://towardsdatascience.com/exploratory-data-analysis-eda-a-pratical-approach-using-your-uber-rides-dataset-5e9f0e892149/
- Tailride: https://tailride.so/from/uber
- ridereceipts on npm: https://www.npmjs.com/package/ridereceipts
