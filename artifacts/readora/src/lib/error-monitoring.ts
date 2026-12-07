import type { ErrorEvent } from "@sentry/react";

let sdk: typeof import("@sentry/react") | undefined;
let initialization: Promise<void> | undefined;

export function sanitizeBrowserEvent(event: ErrorEvent): ErrorEvent {
  delete event.request;
  delete event.user;
  delete event.extra;
  delete event.message;
  delete event.transaction;
  delete event.tags;
  delete event.logentry;
  delete event.threads;
  // Сохраняем только категории переходов между страницами.
  event.breadcrumbs = event.breadcrumbs?.filter(crumb => crumb.category === "navigation")
    .map(crumb => ({ category: "navigation", timestamp: crumb.timestamp, data: {
      from: pageCategory(crumb.data?.from), to: pageCategory(crumb.data?.to),
    } }));
  for (const exception of event.exception?.values ?? []) {
    const message = exception.value;
    exception.value = message === "Maximum call stack size exceeded" || message === "Maximum update depth exceeded"
      ? message : message?.includes("Failed to fetch dynamically imported module")
        ? "Не удалось загрузить модуль приложения" : "Ошибка клиентского приложения";
    delete exception.mechanism;
    for (const frame of exception.stacktrace?.frames ?? []) {
      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
      const filename = frame.filename ?? "";
      try {
        const url = new URL(filename, location.origin);
        frame.filename = url.origin === location.origin && /^\/assets\/[\w.-]+\.js$/.test(url.pathname)
          ? url.origin + url.pathname : "<anonymous>";
      } catch { frame.filename = "<anonymous>"; }
      delete frame.abs_path;
    }
  }
  event.contexts = { browser: event.contexts?.browser ?? {}, os: event.contexts?.os ?? {} };
  return event;
}

function pageCategory(value: unknown): string {
  if (typeof value !== "string") return "other";
  try {
    const path = new URL(value, location.origin).pathname;
    return /^\/(reader|book|library|admin|profile|login|register)(\/|$)/.exec(path)?.[1] ?? "other";
  } catch { return "other"; }
}

export function initErrorMonitoring(): Promise<void> {
  if (initialization) return initialization;
  const dsn = document.querySelector<HTMLMetaElement>('meta[name="readora-sentry-dsn"]')?.content;
  if (!dsn) return Promise.resolve();
  initialization = startMonitoring(dsn);
  return initialization;
}

async function startMonitoring(dsn: string): Promise<void> {
  try {
    const sentry = await import("@sentry/react");
    sentry.init({
      dsn,
      release: document.querySelector<HTMLMetaElement>('meta[name="readora-sentry-release"]')?.content || undefined,
      environment: "production",
      tracesSampleRate: 0,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false, frameContextLines: 0 },
      integrations: defaults => [
        ...defaults.filter(item => ["InboundFilters", "EventFilters", "Dedupe", "GlobalHandlers", "BrowserContext", "LinkedErrors"].includes(item.name)),
        sentry.breadcrumbsIntegration({ dom: false, fetch: false, xhr: false, sentry: false, history: true }),
      ],
      beforeBreadcrumb: crumb => crumb.category === "navigation" ? crumb : null,
      beforeSend: sanitizeBrowserEvent,
      sendClientReports: false,
    });
    sdk = sentry;
  } catch { /* Приложение сохраняет работоспособность без мониторинга. */ }
}

export function captureBrowserError(error: unknown): void {
  if (!initialization) return;
  void initialization.then(() => {
    try { sdk?.captureException(error); } catch { /* Не нарушаем восстановление React. */ }
  });
}
