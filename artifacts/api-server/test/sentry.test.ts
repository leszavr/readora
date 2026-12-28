import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

// sentry.ts импортирует @workspace/db (настройка errorTrackingEnabled), а db-клиент
// требует DATABASE_URL при загрузке. Пул подключается лениво, поэтому для
// юнит-тестов достаточно фиктивного URL.
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";

const { applySentryMetaTags, captureServerError, initSentry, sanitizeServerEvent, setErrorTrackingEnabledForTests } = await import("../src/lib/sentry");

test("only the browser public DSN is embedded in HTML", (t) => {
  const previous = { server: process.env.SENTRY_DSN, browser: process.env.SENTRY_BROWSER_DSN, release: process.env.SENTRY_RELEASE };
  t.after(() => {
    for (const [key, value] of Object.entries({ SENTRY_DSN: previous.server, SENTRY_BROWSER_DSN: previous.browser, SENTRY_RELEASE: previous.release })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const html = '<meta name="readora-sentry-dsn" content="" /><meta name="readora-sentry-release" content="" />';
  process.env.SENTRY_DSN = "https://server-key@example.test/1";
  delete process.env.SENTRY_BROWSER_DSN;
  assert.equal(applySentryMetaTags(html), html);
  process.env.SENTRY_BROWSER_DSN = "https://browserkey:secret@example.test/2";
  assert.equal(applySentryMetaTags(html), html);
  process.env.SENTRY_BROWSER_DSN = "https://browserkey@example.test/2";
  process.env.SENTRY_RELEASE = 'test"<';
  const result = applySentryMetaTags(html);
  assert.match(result, /browserkey@example\.test\/2/);
  assert.match(result, /test&quot;&lt;/);
  assert.doesNotMatch(result, /server-key|secret/);
});

test("DSN meta tags are not injected while error tracking is disabled", () => {
  setErrorTrackingEnabledForTests(false);
  try {
    const html = '<meta name="readora-sentry-dsn" content="" /><meta name="readora-sentry-release" content="" />';
    process.env.SENTRY_BROWSER_DSN = "https://browserkey@example.test/2";
    assert.equal(applySentryMetaTags(html), html);
  } finally {
    setErrorTrackingEnabledForTests(true);
  }
});

test("error event retains stack location but removes private request data", () => {
  const result = sanitizeServerEvent({
    request: { url: "https://example.test/private?token=secret", data: { book: "private" } },
    user: { email: "private@example.test" },
    extra: { book: "private" },
    exception: { values: [{ type: "Error", value: "private", stacktrace: { frames: [{ filename: "app.js", lineno: 42, vars: { token: "secret" } }] } }] },
  });
  assert.equal(result.exception?.values?.[0]?.stacktrace?.frames?.[0]?.lineno, 42);
  assert.doesNotMatch(JSON.stringify(result), /private|secret/);
});

test("SDK sends a sanitized exception envelope to a local Sentry-compatible receiver", async (t) => {
  let envelope = "";
  const receiver = createServer((request, response) => {
    request.setEncoding("utf8");
    request.on("data", chunk => { envelope += chunk; });
    request.on("end", () => response.writeHead(200).end("{}"));
  });
  await new Promise<void>(resolve => receiver.listen(0, "127.0.0.1", resolve));
  const address = receiver.address();
  assert.ok(address && typeof address !== "string");
  const previous = process.env.SENTRY_DSN;
  process.env.SENTRY_DSN = `http://abcdef123456@127.0.0.1:${address.port}/1`;
  t.after(async () => {
    const sentry = await import("@sentry/node");
    await sentry.close(1000);
    if (previous === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = previous;
    await new Promise<void>(resolve => receiver.close(() => resolve()));
  });
  await initSentry();
  captureServerError(new Error("private-test-value"));
  const sentry = await import("@sentry/node");
  assert.equal(await sentry.flush(3000), true);
  assert.match(envelope, /Ошибка серверного приложения/);
  assert.doesNotMatch(envelope, /private-test-value/);

  // Выключение сбора: captureServerError не отправляет события
  setErrorTrackingEnabledForTests(false);
  try {
    captureServerError(new Error("disabled-test-value"));
    assert.equal(await sentry.flush(3000), true);
    assert.doesNotMatch(envelope, /disabled-test-value/);
  } finally {
    setErrorTrackingEnabledForTests(true);
  }
});
