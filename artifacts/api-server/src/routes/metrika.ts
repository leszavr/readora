import { Router } from "express";
import { requireSystemAdmin } from "../middlewares/auth";
import { getMetrikaDateRange, getRowMetric, getRowName, type MetrikaReportResponse } from "../lib/metrika";
import { logger } from "../lib/logger";

const router = Router();

let metrikaQueue: Promise<void> = Promise.resolve();

function enqueueMetrikaRequest<T>(task: () => Promise<T>): Promise<T> {
  const run = metrikaQueue.then(task, task);
  metrikaQueue = run.then(() => undefined, () => undefined);
  return run;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchMetrikaReport(
  token: string,
  counterId: string,
  date1: string,
  date2: string,
  params: URLSearchParams,
  reportPath = "data",
): Promise<MetrikaReportResponse> {
  params.set("id", counterId);
  params.set("date1", date1);
  params.set("date2", date2);
  params.set("timezone", "+03:00");
  params.set("lang", "ru");
  const url = `https://api-metrika.yandex.net/stat/v1/${reportPath}?${params.toString()}`;

  for (let attempt = 0; ; attempt++) {
    const response = await enqueueMetrikaRequest(() => fetch(url, {
      headers: { Authorization: `OAuth ${token}` },
      signal: AbortSignal.timeout(15_000),
    }));

    if (response.status === 429 && attempt < 2) {
      await response.body?.cancel().catch(() => undefined);
      await sleep(500 * (attempt + 1));
      continue;
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      logger.warn({ statusCode: response.status, body: body.slice(0, 500) }, "Yandex Metrika report request failed");
      throw new Error(`Yandex Metrika API returned ${response.status}`);
    }
    return await response.json() as MetrikaReportResponse;
  }
}

router.get("/admin/metrika", requireSystemAdmin, async (req, res): Promise<void> => {
  const token = process.env.YANDEX_METRIKA_TOKEN;
  const counterId = process.env.METRIKA_COUNTER_ID || process.env.YANDEX_METRIKA_COUNTER_ID;
  if (!token || !counterId) {
    res.status(503).json({ error: "Яндекс Метрика не настроена на сервере" });
    return;
  }

  const period = typeof req.query.period === "string" ? req.query.period : "30";
  const range = getMetrikaDateRange(
    period,
    typeof req.query.date1 === "string" ? req.query.date1 : undefined,
    typeof req.query.date2 === "string" ? req.query.date2 : undefined,
  );
  if (!range) {
    res.status(400).json({ error: "Укажите корректный период или диапазон дат" });
    return;
  }

  try {
    const trafficMetrics = "ym:s:visits,ym:s:users,ym:s:pageviews,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds";
    const [trafficSummary, traffic, sources, pages, devices, browsers] = await Promise.all([
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        metrics: trafficMetrics,
        limit: "1",
      })),
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        metrics: trafficMetrics,
        dimensions: "ym:s:datePeriodday",
        group: "day",
        limit: "100",
      }), "data/bytime"),
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        dimensions: "ym:s:lastsignTrafficSource",
        metrics: "ym:s:visits,ym:s:users",
        limit: "10",
        sort: "-ym:s:visits",
      })),
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        dimensions: "ym:pv:URLHash",
        metrics: "ym:pv:pageviews,ym:pv:users",
        limit: "10",
        sort: "-ym:pv:pageviews",
      })),
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        dimensions: "ym:s:deviceCategory",
        metrics: "ym:s:visits,ym:s:users",
        limit: "10",
        sort: "-ym:s:visits",
      })),
      fetchMetrikaReport(token, counterId, range.date1, range.date2, new URLSearchParams({
        dimensions: "ym:s:browser",
        metrics: "ym:s:visits,ym:s:users",
        limit: "10",
        sort: "-ym:s:visits",
      })),
    ]);

    const trend = (traffic.data ?? []).map((row) => ({
      date: getRowName(row),
      visits: getRowMetric(row, 0),
      users: getRowMetric(row, 1),
      pageviews: getRowMetric(row, 2),
      bounceRate: getRowMetric(row, 3),
      pageDepth: getRowMetric(row, 4),
      avgVisitDurationSeconds: getRowMetric(row, 5),
    }));
    const totals = Array.isArray(trafficSummary.totals)
      ? trafficSummary.totals
      : [];
    const staticTotals = totals.some((value) => Array.isArray(value))
      ? []
      : totals as number[];

    res.json({
      counterId,
      counterUrl: `https://metrika.yandex.ru/dashboard?id=${encodeURIComponent(counterId)}`,
      rangeStart: range.date1,
      rangeEnd: range.date2,
      periodLabel: range.periodLabel,
      summary: {
        visits: staticTotals[0] ?? trend.reduce((sum, item) => sum + item.visits, 0),
        users: staticTotals[1] ?? trend.reduce((sum, item) => sum + item.users, 0),
        pageviews: staticTotals[2] ?? trend.reduce((sum, item) => sum + item.pageviews, 0),
        bounceRate: staticTotals[3] ?? 0,
        avgVisitDurationSeconds: staticTotals[5] ?? 0,
      },
      trend,
      sources: (sources.data ?? []).map((row) => ({
        name: getRowName(row),
        visits: getRowMetric(row, 0),
        users: getRowMetric(row, 1),
      })),
      pages: (pages.data ?? []).map((row) => ({
        name: getRowName(row),
        pageviews: getRowMetric(row, 0),
        users: getRowMetric(row, 1),
      })),
      devices: (devices.data ?? []).map((row) => ({
        name: getRowName(row),
        visits: getRowMetric(row, 0),
        users: getRowMetric(row, 1),
      })),
      browsers: (browsers.data ?? []).map((row) => ({
        name: getRowName(row),
        visits: getRowMetric(row, 0),
        users: getRowMetric(row, 1),
      })),
      dataLagSeconds: Math.max(
        traffic.data_lag ?? 0,
        sources.data_lag ?? 0,
        pages.data_lag ?? 0,
        devices.data_lag ?? 0,
        browsers.data_lag ?? 0,
      ),
      sampled: [traffic, sources, pages, devices, browsers].some((report) => report.sampled === true),
      containsSensitiveData: [traffic, sources, pages, devices, browsers].some((report) => report.contains_sensitive_data === true),
    });
  } catch (error) {
    logger.error({ err: error }, "Yandex Metrika analytics request failed");
    res.status(502).json({ error: "Не удалось получить аналитику Яндекс Метрики" });
  }
});

export default router;
