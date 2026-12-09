import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeBrowserEvent } from "./error-monitoring";

function stubLocation(t: import("node:test").TestContext): void {
  const original = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://readora.example" } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "location", original);
    else Reflect.deleteProperty(globalThis, "location");
  });
}

test("browser diagnostic event keeps navigation categories and bundle location without private data", (t) => {
  stubLocation(t);
  const event = sanitizeBrowserEvent({
    request: { url: "https://readora.example/reader/123?token=secret" },
    user: { email: "private@example.test" },
    breadcrumbs: [
      { category: "navigation", data: { from: "/reader/123", to: "/book/123?token=secret" } },
      { category: "ui.click", message: "private" },
    ],
    exception: { values: [{ type: "RangeError", value: "Maximum call stack size exceeded", stacktrace: { frames: [{ filename: "https://readora.example/assets/index-test.js?token=secret", lineno: 42 }] } }] },
  });
  assert.ok(event);
  assert.deepEqual(event.breadcrumbs?.map(crumb => crumb.data), [{ from: "reader", to: "book" }]);
  assert.equal(event.exception?.values?.[0]?.value, "Maximum call stack size exceeded");
  assert.equal(event.exception?.values?.[0]?.stacktrace?.frames?.[0]?.filename, "https://readora.example/assets/index-test.js");
  assert.doesNotMatch(JSON.stringify(event), /secret|private|\/123/);
});

test("browser event with foreign-only stack frames is dropped", (t) => {
  stubLocation(t);
  const event = sanitizeBrowserEvent({
    exception: { values: [{ type: "RangeError", value: "Maximum call stack size exceeded", stacktrace: { frames: [
      { filename: "chrome-extension://abcdef/inject.js", lineno: 1 },
      { filename: "chrome-extension://abcdef/inject.js", lineno: 1 },
    ] } }] },
  });
  assert.equal(event, null);
});

test("browser event without stack frames is kept", (t) => {
  stubLocation(t);
  const event = sanitizeBrowserEvent({
    exception: { values: [{ type: "Error", value: "Ошибка клиентского приложения" }] },
  });
  assert.ok(event);
});
