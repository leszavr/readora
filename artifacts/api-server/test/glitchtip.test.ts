import assert from "node:assert/strict";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import { getGlitchTipErrorsSummary, resetGlitchTipSummaryCache } from "../src/lib/glitchtip";

const origin = "https://tracker.example.test";
const now = new Date("2026-12-07T12:00:00Z");
const cutoff = "2026-12-06T12:00:00Z";
const env = {
  GLITCHTIP_URL: origin,
  GLITCHTIP_TOKEN: "test-read-token",
  GLITCHTIP_ORG: "readora",
  GLITCHTIP_PROJECT: "readora-api",
};
const previousEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));

beforeEach(() => {
  Object.assign(process.env, env);
  resetGlitchTipSummaryCache();
});

afterEach(() => {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function issue(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id: String(id), title: "TypeError: original message", metadata: { type: "TypeError" },
    culprit: "server.ts", level: "error", count: "2", userCount: 1,
    firstSeen: cutoff, lastSeen: now.toISOString(),
    permalink: `${origin}/readora/issues/${id}`,
    ...overrides,
  };
}

function page(payload: unknown, next?: string) {
  const link = next ? `<${next}>; rel="next"; results="true"` : `</unused>; rel="next"; results="false"`;
  return Response.json(payload, { headers: { Link: `</unused>; rel="previous"; results="true", ${link}` } });
}

function upstream(t: TestContext, handler: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  return t.mock.method(globalThis, "fetch", (url: URL, init?: RequestInit) => handler(new URL(url), init));
}

test("following Link cursors counts unique groups and applies the inclusive 24h cutoff", async (t) => {
  t.mock.method(Date, "now", () => now.getTime());
  const fetch = upstream(t, (url, init) => {
    assert.equal(url.pathname, "/api/0/projects/readora/readora-api/issues/");
    assert.equal(url.searchParams.get("query"), "is:unresolved");
    assert.equal(url.searchParams.get("sort"), "-count");
    assert.equal(url.searchParams.get("limit"), "100");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-read-token");
    assert.equal(init?.redirect, "error");
    const cursor = url.searchParams.get("cursor");
    if (cursor === "2:1:0") {
      return page([issue(1), issue(3, { firstSeen: "2026-12-06T11:59:59Z" })]);
    }
    assert.equal(cursor, null);
    return page([issue(1), issue(2)], "?cursor=2%3A1%3A0");
  });
  const result = await getGlitchTipErrorsSummary();
  assert(result.available);
  assert.equal(result.unresolved, 3);
  assert.equal(result.unresolvedTruncated, false);
  assert.equal(result.new24h, 2);
  assert.equal(fetch.mock.callCount(), 2);
});

test("an explicit terminal Link is exact even when the page is full", async (t) => {
  const fetch = upstream(t, () => page(Array.from({ length: 100 }, (_, i) => issue(i + 1))));
  const result = await getGlitchTipErrorsSummary();
  assert(result.available);
  assert.equal(result.unresolved, 100);
  assert.equal(result.unresolvedTruncated, false);
  assert.equal(fetch.mock.callCount(), 1);
});

test("reads pagination headers wrapped by GlitchTip 6.2.6", async (t) => {
  const endpoint = `${origin}/api/0/projects/readora/readora-api/issues/`;
  const fetch = upstream(t, (url) => {
    const cursor = url.searchParams.get("cursor");
    const link = cursor
      ? `<${endpoint}>; rel="next"; results="false"`
      : `<${endpoint}?cursor=cD0>; rel="next"; results="true"; cursor="cD0"`;
    return Response.json([issue(cursor ? 2 : 1)], {
      headers: { Link: `{'<${endpoint}>; rel="previous"; results="false", ${link}'}` },
    });
  });
  const result = await getGlitchTipErrorsSummary();
  assert(result.available);
  assert.equal(result.unresolved, 2);
  assert.equal(result.unresolvedTruncated, false);
  assert.equal(fetch.mock.callCount(), 2);
});

test("the page budget returns lower bounds for both counters", async (t) => {
  t.mock.method(Date, "now", () => now.getTime());
  let n = 0;
  upstream(t, () => page([issue(++n)], `?cursor=${n}`));
  const result = await getGlitchTipErrorsSummary();
  assert(result.available);
  assert.equal(n, 3);
  assert.equal(result.unresolvedTruncated, true);
  assert.equal(result.unresolved, 3);
  assert.equal(result.new24h, 3);
});

test("multiple project slugs produce a single ranking, with safe links and original diagnostics", async (t) => {
  process.env.GLITCHTIP_PROJECT = " readora-api, readora-web, readora-api ";
  const fetch = upstream(t, (url) => page(url.pathname.includes("readora-web") ? [
    issue(3, { count: "300", permalink: "https://other.example.test/issues/3", userCount: null }),
  ] : [issue(1), issue(2, { count: "20" })]));
  const result = await getGlitchTipErrorsSummary();
  assert(result.available);
  assert.equal(result.unresolved, 3);
  assert.deepEqual(result.top.map((entry) => entry.id), [3, 2, 1]);
  assert.deepEqual(result.top[0], {
    id: 3, project: "readora-web", title: "TypeError: original message", errorType: "TypeError",
    culprit: "server.ts", level: "error", count: 300, userCount: null,
    firstSeen: cutoff, lastSeen: now.toISOString(), permalink: `${origin}/readora/issues/3`,
  });
  assert.equal(fetch.mock.callCount(), 2);
});

test("upstream payload validation rejects malformed pages as a whole", async (t) => {
  for (const payload of [
    { results: [] }, [null], [issue(1, { id: true })], [issue(1, { count: "1e2" })],
    [issue(1), issue(2, { firstSeen: "2026-02-30T12:00:00Z" })],
    [issue(1, { title: "   " })], [issue(1, { userCount: false })],
  ]) {
    resetGlitchTipSummaryCache();
    const fetch = upstream(t, () => page(payload));
    assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "unreachable" });
    fetch.mock.restore();
  }
});

test("the bearer token stays on the configured issue endpoint", async (t) => {
  for (const next of [
    "https://other.example.test/api/0/projects/readora/readora-api/issues/?cursor=next",
    "/api/0/projects/readora/other/issues/?cursor=next",
    "?query=other&cursor=next",
    "?cursor=",
  ]) {
    resetGlitchTipSummaryCache();
    const fetch = upstream(t, () => page([issue(1)], next));
    assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "unreachable" });
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

test("a failed later page yields unavailable, with no misleading partial counts", async (t) => {
  upstream(t, (url) => url.searchParams.has("cursor") ? new Response(null, { status: 503 }) : page([issue(1)], "?cursor=next"));
  assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "unreachable" });
});

test("disabled integration returns not_configured without contacting GlitchTip", async (t) => {
  process.env.GLITCHTIP_PROJECT = "  ";
  const fetch = upstream(t, () => page([]));
  assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "not_configured" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("overlapping refreshes share a request and success/failure use different cache TTLs", async (t) => {
  let clock = now.getTime();
  t.mock.method(Date, "now", () => clock);
  let fail = false;
  const fetch = upstream(t, () => fail ? new Response(null, { status: 502 }) : page([]));

  const results = await Promise.all([getGlitchTipErrorsSummary(), getGlitchTipErrorsSummary()]);
  assert.deepEqual(results[0], { available: true, unresolved: 0, unresolvedTruncated: false, new24h: 0, top: [] });
  assert.deepEqual(results[1], results[0]);
  clock += 59_999;
  await getGlitchTipErrorsSummary();
  assert.equal(fetch.mock.callCount(), 1);

  fail = true;
  clock += 1;
  assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "unreachable" });
  fail = false;
  clock += 14_999;
  assert.deepEqual(await getGlitchTipErrorsSummary(), { available: false, reason: "unreachable" });
  assert.equal(fetch.mock.callCount(), 2);

  clock += 1;
  assert((await getGlitchTipErrorsSummary()).available);
  assert.equal(fetch.mock.callCount(), 3);
});
