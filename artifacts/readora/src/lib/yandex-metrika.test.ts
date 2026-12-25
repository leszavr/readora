import assert from "node:assert/strict";
import test from "node:test";
import { getMetrikaPage } from "./yandex-metrika";

test("uses Webvisor only on public pages", () => {
  assert.deepEqual(getMetrikaPage("/about"), { path: "/about", webvisor: true });
  assert.deepEqual(getMetrikaPage("/about/"), { path: "/about", webvisor: true });
  assert.deepEqual(getMetrikaPage("/reader/123?chapter=secret"), { path: "/app", webvisor: false });
  assert.deepEqual(getMetrikaPage("/book/456"), { path: "/app", webvisor: false });
});

test("removes account tokens and unknown paths from tracked URLs", () => {
  assert.deepEqual(getMetrikaPage("/reset-password/private-token"), { path: "/account", webvisor: false });
  assert.deepEqual(getMetrikaPage("/register?email=private@example.com"), { path: "/account", webvisor: false });
  assert.deepEqual(getMetrikaPage("/unknown/private-id"), { path: "/app", webvisor: false });
});
