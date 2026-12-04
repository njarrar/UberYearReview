import test from "node:test";
import assert from "node:assert/strict";

import { GMAIL_QUERY } from "../app/src/domain/receipts/sender.js";
import { rangeQuery, normalizeRange, runGmailImport } from "../app/src/services/gmail.js";

test("rangeQuery: all years uses the plain query with no cap", () => {
  const r = rangeQuery("all");
  assert.equal(r.query, GMAIL_QUERY);
  assert.equal(r.maxEmails, Infinity);
});

test("rangeQuery: year ranges add an after: date", () => {
  const now = new Date(2026, 11, 4);
  assert.equal(rangeQuery("1y", now).query, `${GMAIL_QUERY} after:2025/12/04`);
  assert.equal(rangeQuery("3y", now).query, `${GMAIL_QUERY} after:2023/12/04`);
});

test("rangeQuery: newest 100 caps the count", () => {
  assert.equal(rangeQuery("100").maxEmails, 100);
  assert.equal(normalizeRange("bogus"), "all");
  assert.equal(normalizeRange(undefined), "all");
});

function fakeGoogle() {
  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: "tok" })
          }),
          hasGrantedAllScopes: () => true
        }
      }
    },
    addEventListener() {}
  };
}

test("runGmailImport: newest 100 lists and reads only 100 emails", async () => {
  fakeGoogle();
  const realFetch = globalThis.fetch;
  const listSizes = [];
  let reads = 0;
  let inFlight = 0;
  let peak = 0;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.hostname === "oauth2.googleapis.com") return new Response("", { status: 200 });
    if (u.pathname.endsWith("/messages")) {
      const n = Number(u.searchParams.get("maxResults"));
      listSizes.push(n);
      const messages = Array.from({ length: n }, (_, i) => ({ id: `m${i}` }));
      return Response.json({ messages, nextPageToken: "more" });
    }
    reads++;
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return Response.json({ id: "x", internalDate: "0", payload: { headers: [] } });
  };
  try {
    const result = await runGmailImport({ range: "100" });
    assert.deepEqual(listSizes, [100]);
    assert.equal(reads, 100);
    assert.equal(result.notRideReceipt + result.failedCount, 100);
    assert.ok(peak > 6, `expected more than 6 reads at once, saw ${peak}`);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.window;
  }
});
