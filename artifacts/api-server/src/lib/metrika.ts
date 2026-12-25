export interface MetrikaDateRange {
  date1: string;
  date2: string;
  periodLabel: string;
}

type MetrikaRow = {
  dimensions?: Array<{ name?: string; id?: string } | string>;
  metrics?: number[] | number[][];
};

export type MetrikaReportResponse = {
  data?: MetrikaRow[];
  totals?: number[] | number[][];
  data_lag?: number;
  sampled?: boolean;
  contains_sensitive_data?: boolean;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function utcDate(offsetDays: number): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function getMetrikaDateRange(
  period: unknown,
  date1: unknown,
  date2: unknown,
): MetrikaDateRange | null {
  const today = utcDate(0);
  if (period === "today") return { date1: today, date2: today, periodLabel: "Сегодня" };
  if (period === "yesterday") {
    const yesterday = utcDate(-1);
    return { date1: yesterday, date2: yesterday, periodLabel: "Вчера" };
  }
  if (period === "7" || period === "30" || period === "90") {
    const days = Number(period);
    return {
      date1: utcDate(-(days - 1)),
      date2: today,
      periodLabel: `${days} дней`,
    };
  }
  if (period === "custom" && typeof date1 === "string" && typeof date2 === "string") {
    if (!isIsoDate(date1) || !isIsoDate(date2) || date1 > date2) return null;
    return { date1, date2, periodLabel: `${date1} — ${date2}` };
  }
  return null;
}

export function getRowName(row: MetrikaRow, dimensionIndex = 0): string {
  const dimension = row.dimensions?.[dimensionIndex];
  if (typeof dimension === "string") return dimension;
  return dimension?.name || dimension?.id || "Не указано";
}

export function getRowMetric(row: MetrikaRow, metricIndex = 0): number {
  if (!row.metrics) return 0;
  const metric = Array.isArray(row.metrics[0])
    ? (() => {
        const values = (row.metrics as number[][])[metricIndex];
        return values?.at(-1);
      })()
    : (row.metrics as number[])[metricIndex];
  return typeof metric === "number" && Number.isFinite(metric) ? metric : 0;
}
