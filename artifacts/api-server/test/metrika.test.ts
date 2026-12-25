import assert from "node:assert/strict";
import test from "node:test";
import { getMetrikaDateRange, getRowMetric, isIsoDate } from "../src/lib/metrika";

test("isIsoDate accepts only real ISO calendar dates", () => {
  assert.equal(isIsoDate("2026-12-25"), true);
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("25-12-2026"), false);
});

test("getMetrikaDateRange supports today and yesterday", () => {
  assert.deepEqual(
    getMetrikaDateRange("today", undefined, undefined),
    { date1: getMetrikaDateRange("today", undefined, undefined)?.date1, date2: getMetrikaDateRange("today", undefined, undefined)?.date2, periodLabel: "Сегодня" },
  );

  const yesterday = getMetrikaDateRange("yesterday", undefined, undefined);
  assert.equal(yesterday?.date1, yesterday?.date2);
  assert.equal(yesterday?.periodLabel, "Вчера");
});

test("getMetrikaDateRange supports rolling periods", () => {
  const range = getMetrikaDateRange("7", undefined, undefined);
  assert.equal(range?.periodLabel, "7 дней");
  assert.equal(range?.date1 && range?.date2 && range.date1 < range.date2, true);
});

test("getMetrikaDateRange rejects reversed custom ranges", () => {
  assert.equal(getMetrikaDateRange("custom", "2026-12-25", "2026-12-24"), null);
  assert.equal(getMetrikaDateRange("custom", "2026-12-24", "2026-12-25")?.periodLabel, "2026-12-24 — 2026-12-25");
});

test("getRowMetric reads the latest point from by-time reports", () => {
  assert.equal(getRowMetric({
    metrics: [[0, 1], [0, 514]],
  }, 0), 1);
  assert.equal(getRowMetric({
    metrics: [[0, 1], [0, 514]],
  }, 1), 514);
});
