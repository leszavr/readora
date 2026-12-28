import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ExternalLink, RefreshCw, Users, Eye, MousePointerClick, TrendingDown, Clock3 } from "lucide-react";
import {
  getGetAdminMetrikaQueryKey,
  useGetAdminMetrika,
  type AdminMetrikaRow,
} from "@workspace/api-client-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

type MetrikaPeriod = "today" | "yesterday" | "7" | "30" | "90" | "custom";

const PERIODS: ReadonlyArray<{ value: MetrikaPeriod; label: string }> = [
  { value: "today", label: "Сегодня" },
  { value: "yesterday", label: "Вчера" },
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "90", label: "90 дней" },
];

const trendConfig = {
  visits: { label: "Визиты", color: "hsl(var(--primary))" },
  users: { label: "Посетители", color: "hsl(38 92% 50%)" },
  pageviews: { label: "Просмотры", color: "hsl(142 71% 45%)" },
} satisfies ChartConfig;

const barConfig = {
  visits: { label: "Визиты", color: "hsl(var(--primary))" },
  pageviews: { label: "Просмотры", color: "hsl(var(--primary))" },
} satisfies ChartConfig;

function formatNumber(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value);
}

function formatDuration(seconds: number): string {
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded} с`;
  const minutes = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${minutes} мин` : `${minutes} мин ${rest} с`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "short" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

function HorizontalRows({ rows, dataKey }: { rows: AdminMetrikaRow[]; dataKey: "visits" | "pageviews" }) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Данных за выбранный период нет.</p>;
  }
  return (
    <ChartContainer config={barConfig} className="h-64 w-full">
      <BarChart data={rows} layout="vertical" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" />
        <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
        <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={145} tick={{ fontSize: 11 }} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar dataKey={dataKey} fill={`var(--color-${dataKey})`} radius={[0, 6, 6, 0]} />
      </BarChart>
    </ChartContainer>
  );
}

export default function AdminMetrika() {
  const [period, setPeriod] = useState<MetrikaPeriod>("30");
  const [date1, setDate1] = useState("");
  const [date2, setDate2] = useState("");

  const params = useMemo(() => ({
    period,
    ...(period === "custom" ? { date1: date1 || undefined, date2: date2 || undefined } : {}),
  }), [period, date1, date2]);

  const { data, isError, isLoading, refetch, isFetching } = useGetAdminMetrika(
    params,
    {
      query: {
        queryKey: getGetAdminMetrikaQueryKey(params),
        retry: false,
        enabled: period !== "custom" || Boolean(date1 && date2),
      },
    },
  );

  if (period === "custom" && (!date1 || !date2)) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Яндекс Метрика</h2>
            <p className="text-sm text-muted-foreground">Произвольный диапазон дат</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-1" aria-label="Период Яндекс Метрики">
              {PERIODS.map((item) => (
                <Button
                  key={item.value}
                  type="button"
                  variant={period === item.value ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setPeriod(item.value)}
                >
                  {item.label}
                </Button>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => setPeriod("custom")}>
                Произвольный
              </Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Начало</span>
            <input className="h-9 rounded-md border bg-background px-3" type="date" value={date1} onChange={(event) => setDate1(event.target.value)} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Окончание</span>
            <input className="h-9 rounded-md border bg-background px-3" type="date" value={date2} onChange={(event) => setDate2(event.target.value)} />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">Выберите начало и окончание периода.</p>
      </div>
    );
  }

  if (isLoading) return <div className="h-72 animate-pulse rounded-xl bg-muted" />;
  if (isError || !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Не удалось загрузить Яндекс Метрику</AlertTitle>
        <AlertDescription className="flex items-center justify-between gap-4">
          <span>Проверьте токен и доступ к счётчику.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Повторить
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const cards = [
    { label: "Визиты", value: formatNumber(data.summary.visits), icon: MousePointerClick },
    { label: "Посетители", value: formatNumber(data.summary.users), icon: Users },
    { label: "Просмотры", value: formatNumber(data.summary.pageviews), icon: Eye },
    { label: "Отказы", value: `${formatNumber(data.summary.bounceRate)}%`, icon: TrendingDown },
    { label: "Средняя длительность", value: formatDuration(data.summary.avgVisitDurationSeconds), icon: Clock3 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">Яндекс Метрика</h2>
          <p className="text-sm text-muted-foreground">
            {data.periodLabel}: {formatDate(data.rangeStart)} — {formatDate(data.rangeEnd)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border p-1" aria-label="Период Яндекс Метрики">
            {PERIODS.map((item) => (
              <Button
                key={item.value}
                type="button"
                variant={period === item.value ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setPeriod(item.value)}
              >
                {item.label}
              </Button>
            ))}
            <Button type="button" variant={period === "custom" ? "secondary" : "ghost"} size="sm" onClick={() => setPeriod("custom")}>
              Произвольный
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Обновить Яндекс Метрику"
            title={isFetching ? "Обновление" : "Обновить"}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
          <Button type="button" variant="outline" size="sm" asChild>
            <a href={data.counterUrl} target="_blank" rel="noopener noreferrer">
              Открыть счётчик
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </a>
          </Button>
        </div>
      </div>

      {period === "custom" && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Начало</span>
            <input className="h-9 rounded-md border bg-background px-3" type="date" value={date1} onChange={(event) => setDate1(event.target.value)} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Окончание</span>
            <input className="h-9 rounded-md border bg-background px-3" type="date" value={date2} onChange={(event) => setDate2(event.target.value)} />
          </label>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardContent className="flex items-center gap-3 pb-4 pt-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-2xl font-bold">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {(data.sampled || data.containsSensitiveData) && (
        <Badge variant="outline" className="border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300">
          {data.sampled ? "Данные могут быть семплированными" : "Часть чувствительных данных может быть ограничена"}
        </Badge>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Динамика посещаемости</CardTitle>
          <CardDescription>Визиты, посетители и просмотры по дням.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.trend.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Данных за выбранный период нет.</p>
          ) : (
            <ChartContainer config={trendConfig} className="h-72 w-full">
              <LineChart data={data.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={(value) => formatDate(String(value))} />
                <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent labelFormatter={(value) => formatDate(String(value))} />} />
                <Line type="monotone" dataKey="visits" stroke="var(--color-visits)" strokeWidth={2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="users" stroke="var(--color-users)" strokeWidth={2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="pageviews" stroke="var(--color-pageviews)" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle>Источники трафика</CardTitle><CardDescription>Основные каналы посещений, сводно по источнику. Детализация — в Яндекс Метрике.</CardDescription></CardHeader>
          <CardContent><HorizontalRows rows={data.sources} dataKey="visits" /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3"><CardTitle>Популярные страницы</CardTitle><CardDescription>Полные адреса нормализованных страниц; параметры URL и приватные маршруты не передаются.</CardDescription></CardHeader>
          <CardContent>
            {data.pages.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Данных за выбранный период нет.</p>
            ) : (
              <ChartContainer config={barConfig} className="h-64 w-full">
                <BarChart data={data.pages} layout="vertical" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                  <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={145} tick={{ fontSize: 11 }} />
                  <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                  <Bar dataKey="pageviews" fill="var(--color-pageviews)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3"><CardTitle>Устройства</CardTitle><CardDescription>Визиты по типу устройства, сводно. Детализация — в Яндекс Метрике.</CardDescription></CardHeader>
          <CardContent><HorizontalRows rows={data.devices} dataKey="visits" /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3"><CardTitle>Браузеры</CardTitle><CardDescription>Визиты по браузеру, сводно. Детализация — в Яндекс Метрике.</CardDescription></CardHeader>
          <CardContent><HorizontalRows rows={data.browsers} dataKey="visits" /></CardContent>
        </Card>
      </div>
    </div>
  );
}
