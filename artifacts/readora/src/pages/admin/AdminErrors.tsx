import { useQueryClient } from "@tanstack/react-query";
import { getGetAdminErrorsSummaryQueryKey, getGetAppSettingsQueryKey, useGetAdminErrorsSummary, useGetAppSettings, useUpdateAppSettings } from "@workspace/api-client-react";
import { Bug, CircleAlert, ExternalLink, Loader2, RefreshCcw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const numbers = new Intl.NumberFormat("ru-RU");
const dates = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });
const types = new Map([
  ["TypeError", "Ошибка типа"],
  ["ReferenceError", "Ошибка ссылки"],
  ["SyntaxError", "Синтаксическая ошибка"],
  ["RangeError", "Значение вне допустимого диапазона"],
  ["ChunkLoadError", "Ошибка загрузки модуля"],
  ["AbortError", "Операция прервана"],
  ["TimeoutError", "Превышено время ожидания"],
  ["NetworkError", "Сетевая ошибка"],
  ["Error", "Ошибка"],
]);
const levels = new Map([
  ["fatal", "Критическая"],
  ["error", "Ошибка"],
  ["warning", "Предупреждение"],
  ["info", "Информация"],
  ["debug", "Отладка"],
]);

export function AdminErrors() {
  const { data, isPending, isError, isFetching, refetch } = useGetAdminErrorsSummary({
    query: {
      queryKey: getGetAdminErrorsSummaryQueryKey(),
      staleTime: 60_000,
      refetchInterval: 60_000,
      retry: false,
      gcTime: 0,
    },
  });
  const { data: settings } = useGetAppSettings();
  const queryClient = useQueryClient();
  const { mutate: updateSettings, isPending: isToggling, error: toggleError } = useUpdateAppSettings({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getGetAppSettingsQueryKey() });
      },
    },
  });
  const trackingEnabled = settings?.errorTrackingEnabled ?? true;
  const disabled = data?.available === false && data.reason === "not_configured" && !isError;
  const unavailable = isError || (!isPending && !disabled && !data?.available);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bug className="h-4 w-4" aria-hidden="true" />
            Ошибки приложения
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="error-tracking-enabled"
                checked={trackingEnabled}
                disabled={isToggling || settings === undefined}
                onCheckedChange={(checked) => updateSettings({ data: { errorTrackingEnabled: checked } })}
              />
              <Label htmlFor="error-tracking-enabled" className="text-sm text-muted-foreground">
                Регистрация ошибок
              </Label>
            </div>
            {!disabled && (
              <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => void refetch()} disabled={isFetching}>
                <RefreshCcw className={cn("mr-1.5 h-3.5 w-3.5", isFetching && "animate-spin")} aria-hidden="true" />
                Обновить
              </Button>
            )}
          </div>
        </div>
        {toggleError && (
          <p role="alert" className="text-sm text-destructive">
            {toggleError instanceof Error && toggleError.message ? toggleError.message : "Не удалось изменить настройку"}
          </p>
        )}
        {!trackingEnabled && settings !== undefined && (
          <p className="text-sm text-muted-foreground">
            Регистрация ошибок выключена: новые инциденты сервера и браузера не отправляются в GlitchTip.
            Уже открытые вкладки продолжают отправлять ошибки до перезагрузки страницы.
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Загружаем сводку ошибок…
          </p>
        )}
        {disabled && <p className="text-sm text-muted-foreground">Мониторинг ошибок не настроен.</p>}
        {unavailable && (
          <Alert variant="destructive">
            <CircleAlert className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>Не удалось получить сводку ошибок. Попробуйте обновить данные позже.</AlertDescription>
          </Alert>
        )}
        {data?.available && !unavailable && (
          <>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { label: "Нерешённые группы ошибок", value: data.unresolved },
                { label: "Из них впервые за 24 часа", value: data.new24h },
              ].map(({ label, value }) => (
                <div key={label} className="flex flex-col rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-xl font-bold tabular-nums">
                    {data.unresolvedTruncated && <><span aria-hidden="true">≥ </span><span className="sr-only">Не менее </span></>}
                    {numbers.format(value)}
                  </dd>
                </div>
              ))}
            </dl>
            {data.unresolvedTruncated && (
              <p className="text-xs text-muted-foreground">Сводка неполная. Счётчики показывают минимальные значения.</p>
            )}
            {data.top.length === 0 && !data.unresolvedTruncated && (
              <p className="text-sm text-muted-foreground">Нерешённых ошибок нет.</p>
            )}
            {data.top.length > 0 && (
              <div>
                <h3 className="text-sm font-medium">Самые частые нерешённые ошибки</h3>
                <ul className="mt-2 divide-y rounded-lg border">
                  {data.top.map((issue) => {
                    const errorType = issue.errorType ?? issue.title.split(":", 1)[0];
                    const translated = /\bmaximum call stack size exceeded\b/i.test(issue.title)
                      ? "Переполнение стека вызовов"
                      : types.get(errorType);
                    return (
                      <li key={`${issue.project}:${issue.id}`} className="min-w-0 space-y-1.5 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <a
                            href={issue.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-w-0 items-start gap-1.5 text-sm font-medium text-primary hover:underline"
                          >
                            <span className="break-all">{translated ?? issue.title}</span>
                            <span className="sr-only"> (откроется в новой вкладке)</span>
                            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </a>
                          <Badge variant="outline">{levels.get(issue.level) ?? issue.level}</Badge>
                        </div>
                        {translated && <p className="break-all font-mono text-xs text-muted-foreground">{issue.title}</p>}
                        {issue.culprit && <p className="break-all font-mono text-xs text-muted-foreground">{issue.culprit}</p>}
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="break-all">{issue.project}</span>
                          <span>Событий: {numbers.format(issue.count)}</span>
                          <span>Последний раз: <time dateTime={issue.lastSeen}>{dates.format(new Date(issue.lastSeen))}</time></span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
