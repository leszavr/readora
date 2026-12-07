import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { GetAdminErrorsSummaryResponse } from "@workspace/api-zod";

test("only a system administrator can request the GlitchTip summary", async (t) => {
  const tracker = "https://tracker.example.test";
  const env = {
    DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/readora_test",
    GLITCHTIP_URL: tracker,
    GLITCHTIP_TOKEN: "server-only-token",
    GLITCHTIP_ORG: "readora",
    GLITCHTIP_PROJECT: "readora-web",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }

  const { db } = await import("@workspace/db");
  const { default: adminRoutes } = await import("../src/routes/admin");
  let role = "moderator";
  const select = t.mock.method(db, "select", () => ({
    from: () => ({ where: async () => [{ role, status: "active" }] }),
  }));
  const realFetch = globalThis.fetch;
  let upstreamRequests = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    if (new URL(input).origin !== tracker) return realFetch(input, init);
    upstreamRequests++;
    const seen = new Date(Date.now() - 60_000).toISOString();
    return Response.json([{
      id: "7", title: "ReferenceError: sample diagnostic", level: "error", count: "12", userCount: 2,
      firstSeen: seen, lastSeen: seen,
    }]);
  });

  const app = express();
  app.use((req, _res, next) => {
    req.session = { userId: req.get("x-test-session") ? 1 : undefined } as typeof req.session;
    next();
  });
  app.use("/api", adminRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/admin/errors/summary`;

  const anonymous = await fetch(url);
  assert.equal(anonymous.status, 401);
  assert.equal(select.mock.callCount(), 0);

  const headers = { "x-test-session": "1" };
  assert.equal((await fetch(url, { headers })).status, 403);
  role = "user";
  assert.equal((await fetch(url, { headers })).status, 403);
  assert.equal(upstreamRequests, 0);

  role = "admin";
  const admin = await fetch(url, { headers });
  assert.equal(admin.status, 200);
  assert.equal(admin.headers.get("cache-control"), "no-store");
  const body = await admin.text();
  assert(!body.includes(env.GLITCHTIP_TOKEN));
  const summary = GetAdminErrorsSummaryResponse.parse(JSON.parse(body));
  assert(summary.available);
  assert.equal(summary.unresolved, 1);
  assert.equal(summary.new24h, 1);
  assert.equal(summary.top[0].permalink, `${tracker}/readora/issues/7`);
  assert.equal(upstreamRequests, 1);

  delete process.env.GLITCHTIP_URL;
  const disabled = await fetch(url, { headers });
  assert.deepEqual(GetAdminErrorsSummaryResponse.parse(await disabled.json()), {
    available: false, reason: "not_configured",
  });
  assert.equal(upstreamRequests, 1);
});
