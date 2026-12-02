# Privacy-First Tech for an In-Browser Uber Data Explorer

Research date: 2026-12-02

## Goal

A user drops the zip they get from Uber's privacy portal onto a web page. The page opens the zip, parses the CSV files, finds common places, and draws charts and maps. No byte of the user's data goes to any server. The page should work offline once loaded, and users should be able to check the privacy claim for themselves.

## What is in the Uber export

- Users request the export at myprivacy.uber.com. It arrives as a .zip, often after about 24 hours.
- Uber's help page lists the rider file "Trips Data Summary": times and places when a trip was requested, started, and ended, plus distance. It also lists "Rider / Eater Saved Locations", "Rider App Analytics" (30 days of events, with time and location), Eats orders, and payment methods.
- Uber does not publish column names. The page does not say if places come as lat/lng, addresses, or both. Fare fields for riders are not promised.

Design advice: do not hard-code a schema. Find files by name pattern (for example `*trips*.csv`), read the header row, and map columns through an alias table (for example "begin trip lat", "pickup lat", "begintrip_lat" all map to `pickupLat`). Show the user a "we found these columns" screen when a match is unsure. Keep a small, fake sample zip in the repo for tests, since real exports hold private data.

Sources:
- https://help.uber.com/h/3d476006-87a4-4404-ac1e-216825414e05
- https://takeoutday.org/guides/how-to-export-uber-data
- https://rideshare-study.cs.princeton.edu/study/upload_data.html (a research project that also collects these exports; useful as a sign the format is stable enough to parse)

## 1. Reading the zip and CSV in the browser

### Getting the file

- **Drag and drop plus `<input type="file">`** work in every browser. Use both. The drop zone reads `event.dataTransfer.files`; the input is the fallback and the keyboard path.
- **File System Access API** (`showOpenFilePicker`) only ships in Chromium browsers (Chrome and Edge 86+). Firefox and Safari have negative positions on it, so it will likely never be Baseline. It adds little here: we only need to read one file once. Treat it as optional and feature-detect it with `'showOpenFilePicker' in window`.

Sources:
- https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API/File_drag_and_drop
- https://caniuse.com/mdn-api_window_showopenfilepicker
- https://web-platform-dx.github.io/web-features-explorer/features/file-system-access
- https://web.dev/articles/files/open-one-or-multiple-files

### Unzipping

| Library | Notes |
|---|---|
| **fflate** | Pure JS, small, fast. Has sync, async, and streaming `Unzip` APIs. Lets you filter which entries to inflate. In zip.js's own benchmark, fflate beat JSZip on speed and peak memory. |
| **JSZip** | The old standard. Simple, promise-based API. Slower and heavier than fflate. |
| **zip.js** | Strong streaming support and optional WebAssembly. Bigger than fflate. Good for very large archives. |
| **unzipit** | Random-access reader. Reads only the entries you ask for. |

Pick **fflate**. Uber exports are small to medium (a few MB to tens of MB), so `unzip` with a filter that skips files you do not need is enough. Use the streaming `Unzip` class only if you meet giant archives.

Sources:
- https://github.com/101arrowz/fflate
- https://jsr.io/@zip-js/zip-js/2.15.0/BENCHMARKS.md
- https://github.com/greggman/unzipit

### Parsing CSV

**PapaParse** is the safe pick. Key points from its docs and FAQ:

- `header: true` gives objects keyed by column name. `dynamicTyping: true` turns numbers into numbers.
- `worker: true` runs the parse in its own worker so the page stays smooth. With a worker, the call is async, so you need a `complete` callback.
- For big inputs, stream with `chunk` (preferred) or `step`. Do not use both. Pause and resume do not work in worker mode.
- Default chunk size for local files is 10 MB (`chunkSize` to change).

Since fflate hands you a `Uint8Array`, decode it with `TextDecoder` and pass the string to PapaParse. Strip a UTF-8 BOM if present.

Sources:
- https://www.papaparse.com/docs
- https://www.papaparse.com/faq
- https://github.com/mholt/PapaParse/issues/1011

### Web workers

Do the whole import (unzip, decode, parse, clean, cluster) in one module worker, not just the CSV step. This keeps the UI thread free and keeps the logic in one testable place.

- Vite turns `import Worker from './import.worker?worker'` into a Worker constructor with ES module support.
- **Comlink** (about 1.1 kB) wraps `postMessage` so you call worker functions like normal async functions, with types.
- Pass `ArrayBuffer`s as transferables to avoid copies.
- Post progress events ("Unzipping", "Parsing trips 40%") back to the UI.

Sources:
- https://vite.dev/guide/features.html#web-workers
- https://github.com/GoogleChromeLabs/comlink
- https://www.npmjs.com/package/vite-plugin-comlink

## 2. Storing data locally

### Where to store

- **localStorage**: strings only, sync (blocks the main thread), capped near 5 to 10 MiB per origin. Fine for small prefs like theme or "last tab". Not for trips.
- **IndexedDB**: async, stores structured objects, large quota (a share of free disk). Use this for trips, places, and labels.
- **Dexie.js** (v4) is a thin, typed wrapper over IndexedDB with schema versions, indexes, and live queries (`liveQuery`) that fit Svelte stores and React hooks well.
- Browsers may evict "best effort" data when disk is low. Call `navigator.storage.persist()` after the user saves real work (inside a click, not on load). Chromium decides silently; Firefox shows a prompt. Check with `navigator.storage.persisted()` and `navigator.storage.estimate()`.

Sources:
- https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- https://web.dev/articles/storage-for-the-web
- https://web.dev/articles/persistent-storage
- https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
- https://dexie.org/docs/Dexie.js

### Export and import as JSON

- **dexie-export-import** adds `db.export()` (returns a Blob) and `importDB(blob)` / `db.import(blob)`. It handles Dates and binary data. Works with Dexie 2 to 4.
- Or write your own: read each table, wrap in `{ version, exportedAt, trips, places, labels }`, and save with `URL.createObjectURL(new Blob([json]))` plus a download link. A custom format is easier to version and to read by hand.
- On import, check the `version` field and run a schema check (for example with Zod or Valibot) before writing anything.

Sources:
- https://dexie.org/docs/ExportImport/dexie-export-import
- https://www.npmjs.com/package/indexeddb-export-import

### "Delete my data" button

One button should wipe all of it:

1. `await db.delete()` (Dexie) to drop the IndexedDB database.
2. `localStorage.clear()` and `sessionStorage.clear()`.
3. `caches.keys()` then `caches.delete()` for any Cache Storage the app made for user data (keep the app shell cache if you want offline to keep working, or offer a "full reset" that also unregisters the service worker).
4. Reload to an empty state and show "All your data is gone from this browser."

Also tell users that browser "Clear site data" does the same thing.

## 3. Places without leaking data

### Reverse geocoding offline

Any online geocoder (Google, Mapbox, Nominatim) would send every trip point to a third party. Do not use one. Options:

| Option | What it gives | Notes |
|---|---|---|
| **offline-geocode-city** | Nearest city and country | About 217 kB, runs in browser and workers, uses S2 cells. Best fit for "you took trips in 14 cities." |
| **local-reverse-geocoder** | Nearest GeoNames place | Node-focused; would need the dataset trimmed and bundled. |
| **browser-reverse-geocoder** | Lookup in your own GeoJSON | Bring your own polygons (for example neighborhoods). |
| **fast-reverse-geocoder** | Country only | Natural Earth data, R-tree index. |
| Addresses in the CSV | Street address | If Uber's file has address columns, use them as is. No lookup needed. |

Street-level reverse geocoding offline needs a large dataset (hundreds of MB per country), which is too heavy for a browser app. The better path: city-level names from a small offline library, plus **user labels** for the places that matter.

Sources:
- https://www.npmjs.com/package/offline-geocode-city
- https://www.npmjs.com/package/local-reverse-geocoder
- https://socket.dev/npm/package/browser-reverse-geocoder
- https://www.npmjs.com/package/fast-reverse-geocoder

### Finding common destinations

Two steps work well:

1. **Bucket with a geohash.** Encode each pickup and dropoff as a geohash. Length 7 is about 153 m by 153 m; length 8 is about 38 m by 19 m (worst case at the equator). Count points per cell. This is fast, simple, and easy to explain. Weak spot: a place on a cell edge splits in two. Fix this by merging each cell with its 8 neighbors.
2. **Refine with DBSCAN.** Run DBSCAN with a haversine distance, `eps` around 100 to 150 m and `minPts` around 3. It finds clusters of any shape and marks one-off trips as noise. For a few thousand trips, a plain O(n²) DBSCAN runs in well under a second in a worker. Use a geohash or a grid index for the neighbor search if counts grow.

Libraries: `density-clustering` (DBSCAN, OPTICS, k-means, Euclidean), `geodbscan` (TypeScript, geographic distance), `ngeohash` or `latlon-geohash` for encoding. DBSCAN is about 60 lines, so writing your own with haversine is also fine and drops a dependency.

For each cluster, store a centroid, trip count, first and last visit, and the most common hour and weekday. These drive "Your top 5 places" and "You go to Work on weekdays at 8am."

Sources:
- https://www.elastic.co/guide/en/elasticsearch/reference/5.6/search-aggregations-bucket-geohashgrid-aggregation.html (cell size table)
- https://en.wikipedia.org/wiki/Geohash
- https://www.npmjs.com/package/density-clustering
- https://github.com/HyperARCo/GeoDBSCAN
- https://www.npmjs.com/package/ngeohash

### Labeling places

- Show the top clusters in a list and on the map. Let the user name each one ("Home", "Work", "Gym") and pick an icon.
- Store labels in IndexedDB keyed by cluster id, plus the centroid, so labels survive a re-import (match the new cluster to the old label if centroids are within ~150 m).
- Suggest labels with simple rules ("most frequent night-time dropoff" is likely Home; "most frequent weekday-morning dropoff" is likely Work), but never apply them without a click.

### Drawing maps

**The leak.** A slippy map fetches tiles by `/{z}/{x}/{y}`. Those requests tell the tile host where the user is looking, at street-level zoom. For this app that means "where this person lives and works." Using a public tile server breaks the privacy promise. The OpenStreetMap tile servers also forbid heavy use and bulk prefetch, so they are a bad fit anyway.

**Options, from most private to least:**

1. **No basemap mode (default on first load).** Draw points and clusters on a plain canvas or SVG with no tiles. Charts like "trips by city" need no map at all.
2. **User-supplied map file.** Let the user drop a `.pmtiles` file for their region. The `pmtiles` JS library can read a local `File` (`FileSource`), so no network at all.
3. **PMTiles on your own origin.** Build one regional `.pmtiles` file with `pmtiles extract` from the Protomaps planet build, host it next to the app, and read it with HTTP range requests. No tile server needed. Note: range requests still tell your host which part of the file was read, which maps to a rough area. Your host's logs could see that. To close this, precache the whole file in the service worker on a "Download offline map" click, so map views make no requests.
4. **Low-zoom only.** Ship a tiny world or country file (zoom 0 to 6). It shows context without revealing street-level areas.

**Libraries:**

- **MapLibre GL JS**: WebGL vector maps, great with PMTiles via `addProtocol`. CSP: in v6 the CSP build is gone; self-host the worker and use `worker-src 'self'`. If the worker loads from a blob, allow `worker-src blob:`. Also needs `img-src data: blob:`. Self-host glyphs and sprites too, since the demo glyph URL points to a third-party server.
- **Leaflet** with **protomaps-leaflet**: lighter, Canvas-based, reads PMTiles. Good for simple, non-interactive basemaps with your own markers on top.
- For heat maps of many points, MapLibre's heatmap layer is built in.

Sources:
- https://operations.osmfoundation.org/policies/tiles/
- https://github.com/protomaps/PMTiles
- https://docs.protomaps.com/pmtiles/maplibre
- https://docs.protomaps.com/deploy/
- https://docs.protomaps.com/pmtiles/leaflet
- https://www.npmjs.com/package/protomaps-leaflet
- https://til.simonwillison.net/gis/pmtiles
- https://dev.to/ronitjadhav/how-to-host-and-test-pmtiles-on-github-pages-the-easiest-way-to-serve-maps-without-a-server-2ei8
- https://maplibre.org/maplibre-gl-js/docs/guides/v5-to-v6-migration-guide/

## 4. Charts

| Library | Size (gzip, approx.) | Strengths | Weak spots |
|---|---|---|---|
| **uPlot** | ~22 KB | Fastest for time series with many points | Time series and bars only; plain look; more code for custom charts |
| **Chart.js** | ~45 to 60 KB | Familiar, good docs, canvas, many plugins | Less flexible for custom layouts |
| **Observable Plot** | ~85 to 95 KB | Short, clear code for histograms, heat grids (hour x weekday), faceting; SVG so easy to style and print | Not built for huge live data |
| **ECharts** | ~150 KB+ (tree-shaken) | Huge chart catalog, calendar heatmaps, rich interaction | Heaviest; config-object style |

A dashboard of a few thousand trips is small data. Speed will not decide this. Pick for how fast the team can build clear charts. **Observable Plot** fits best: one line for "trips per month", "spend by weekday and hour", "trip length histogram." Add **uPlot** only if a chart with tens of thousands of points gets slow. Avoid ECharts unless you need its calendar or sankey charts.

All four run fully offline and make no network calls. Check that no chart theme loads web fonts from a CDN.

Sources:
- https://tanstack.com/charts/latest/docs/comparison
- https://github.com/leeoniya/uPlot
- https://observablehq.com/plot/
- https://www.chartjs.org/docs/latest/
- https://echarts.apache.org/en/index.html
- https://apexcharts.com/blog/javascript-chart-library-benchmark/

## 5. Hosting and proving nothing leaves the browser

### Static hosts

| Host | Custom headers (CSP) | Notes |
|---|---|---|
| **Cloudflare Pages** | Yes, via `_headers` file | Free, fast, supports range requests for PMTiles. |
| **Netlify** | Yes, via `_headers` or `netlify.toml` | Do not set CSP in both files; one overrides the other. |
| **GitHub Pages** | No custom headers | Use a `<meta http-equiv="Content-Security-Policy">` tag. It works for `connect-src` and `default-src`, but not for `frame-ancestors`, `report-uri`, or `sandbox`. |

Pick **Cloudflare Pages** (or Netlify) so the CSP is a real header. Also add the meta tag, so the policy holds even if someone mirrors the files.

Sources:
- https://developers.cloudflare.com/pages/configuration/headers/
- https://docs.netlify.com/manage/routing/headers/
- https://github.com/orgs/community/discussions/54257
- https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy

### Content Security Policy

`connect-src` controls `fetch`, XHR, WebSocket, EventSource, and `sendBeacon`. Set it to `'self'` (needed for same-origin PMTiles and the service worker) or `'none'` if the app needs no fetches at all. A starting policy:

```
Content-Security-Policy:
  default-src 'none';
  script-src 'self';
  worker-src 'self' blob:;
  style-src 'self';
  img-src 'self' data: blob:;
  font-src 'self';
  connect-src 'self';
  manifest-src 'self';
  base-uri 'none';
  form-action 'none';
  frame-ancestors 'none'
```

Notes:
- `form-action 'none'` stops form posts. `img-src 'self'` stops the classic "load an image with data in the URL" leak.
- Drop `blob:` from `worker-src` if you self-host every worker file.
- Add `Referrer-Policy: no-referrer` and a tight `Permissions-Policy` (camera, mic, geolocation all off).
- Svelte and Vite builds can run without `'unsafe-inline'` scripts. Check styles: some libraries inject inline styles; use hashes if needed.
- Test with `Content-Security-Policy-Report-Only` first, but do not add a `report-uri` to a third party.

Sources:
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/default-src
- https://web.dev/articles/csp
- https://developer.chrome.com/docs/privacy-security/csp

### No analytics

Ship no analytics, no error tracker, no third-party fonts, and no CDN scripts. Bundle every dependency. If the team needs usage numbers, use the host's server-side page-view counts (Cloudflare Web Analytics in server mode or plain access logs), which see only that the page loaded, never the user's data. Say this in the privacy page.

### PWA offline mode

- **vite-plugin-pwa** (Workbox `generateSW`) precaches the app shell. By default it only precaches JS, CSS, and HTML. Add `globPatterns` for icons, fonts, WASM, and the geocoder data.
- With the app shell cached, the user can turn off Wi-Fi and still use the app. This is also a strong privacy demo.
- Large map files: do not precache by default. Offer a button that caches them on demand.

Sources:
- https://vite-pwa-org.netlify.app/guide/
- https://www.npmjs.com/package/vite-plugin-pwa

### How users can check the claim

Give users layered proof, from easy to strong:

1. **Offline test.** "Load this page, turn off your internet, then drop your zip. It still works." Put this on the home page.
2. **Network tab test.** A short guide with screenshots: open DevTools, clear the Network tab, drop the zip, see zero new requests.
3. **CSP.** Show the policy on the privacy page, and explain that the browser itself blocks any upload. Any try would show as a CSP error in the console.
4. **Open source.** Publish the code (MIT or similar). Keep the dependency list short and listed on the privacy page.
5. **Reproducible builds.** Build in CI from a tagged commit, publish the hash of each built file, and let anyone rebuild and compare. This closes the gap that "the served code may not match the repo." Browsers do not check this on their own yet, so document the steps.
6. **Optional download.** Offer the built site as a zip so users can run it from `file://` or a local server.

Sources:
- https://dev.to/szp2005/making-files-never-leave-your-browser-verifiable-with-devtools-and-csp-4n99
- https://www.w3.org/2023/03/secure-the-web-forward/talks/source-code-transparency.html
- https://tinfoil.sh/blog/2025-01-13-how-tinfoil-builds-trust

## 6. Suggested stack for a small team

| Layer | Pick | Why |
|---|---|---|
| Build | **Vite** | Fast dev server, built-in worker imports, good PWA plugin |
| UI | **Svelte 5 + TypeScript** (or React + TypeScript if the team already knows React) | Small bundles, little boilerplate, simple stores for live Dexie queries |
| Routing / app | SvelteKit with `adapter-static` (or plain Vite SPA) | Outputs plain static files |
| Worker RPC | **Comlink** | Typed calls into the import worker |
| Unzip | **fflate** | Fast, small, filter entries |
| CSV | **PapaParse** | Robust, handles quotes, BOM, odd rows |
| Validation | **Zod** or **Valibot** | Check rows and imported JSON |
| Storage | **Dexie 4** + `liveQuery` | Typed IndexedDB, reactive |
| Clustering | Geohash buckets + small custom haversine DBSCAN | Few deps, easy to explain |
| Place names | **offline-geocode-city** + user labels | City-level, no network |
| Maps | **MapLibre GL JS** + **PMTiles** on same origin or from a user file; "no basemap" default | No third-party tile calls |
| Charts | **Observable Plot** (add uPlot only if needed) | Fast to build clear charts |
| Offline | **vite-plugin-pwa** | Precache app shell |
| Host | **Cloudflare Pages** with `_headers` CSP | Real CSP header, range requests |
| Tests | Vitest for parsing and clustering, Playwright for the drop flow with a fake export, plus a Playwright check that asserts zero outbound requests | Guards the privacy promise in CI |

### Data flow

```
User drops zip
  -> main thread passes File to import worker (Comlink)
  -> worker: fflate unzip (only *.csv we know)
  -> worker: TextDecoder + PapaParse (header: true)
  -> worker: map columns by alias table, clean, type rows
  -> worker: geohash + DBSCAN -> clusters; offline-geocode-city -> city names
  -> worker: Dexie bulkPut trips, clusters
  -> UI: liveQuery -> Observable Plot charts + MapLibre layer
User labels places -> Dexie
Export -> JSON Blob download; Import -> validate -> Dexie
Delete -> db.delete() + clear storage
```

### Risks and open questions

- **Uber schema drift.** Column names may change or differ by region. Mitigate with the alias table, a column-mapping screen, and clear errors.
- **Lat/lng may be missing.** If the export only has addresses, cluster on normalized address strings instead, and skip the map or show city-level points.
- **Map file size.** A city extract at full zoom can be tens of MB. Offer it on demand, not in the default precache.
- **Safari storage.** Safari may clear site data for sites not used in a while. Push users to export a JSON backup and to install the PWA.
- **Trust.** Users cannot see that the served code matches the repo without reproducible builds. Plan for them early.
