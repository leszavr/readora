import type { ErrorEvent } from "@sentry/node";
import { eq } from "drizzle-orm";
import { appSettingsTable, db } from "@workspace/db";

// Выключатель сбора ошибок (админка, «Мониторинг ошибок»). По умолчанию включён:
// ключ отсутствует или не "false". Действует без перезапуска: флаг обновляется
// при старте и после PATCH /admin/settings.

export const ERROR_TRACKING_ENABLED_KEY = "errorTrackingEnabled";

let trackingEnabled = true;

export async function refreshErrorTrackingEnabled(): Promise<void> {
  const [row] = await db
    .select({ value: appSettingsTable.value })
    .from(appSettingsTable)
    .where(eq(appSettingsTable.key, ERROR_TRACKING_ENABLED_KEY));
  trackingEnabled = row?.value !== "false";
}

export function isErrorTrackingEnabled(): boolean {
  return trackingEnabled;
}

export function setErrorTrackingEnabledForTests(value: boolean): void {
  trackingEnabled = value;
}

let sdk: typeof import("@sentry/node") | undefined;

export function publicBrowserDsn(): URL | undefined {
  try {
    const url = new URL(process.env.SENTRY_BROWSER_DSN ?? "");
    if (url.protocol !== "https:" || !/^[a-zA-Z0-9]+$/.test(url.username) || url.password || url.search || url.hash || !/\/\d+$/.test(url.pathname)) return;
    return url;
  } catch { return; }
}

// Сохраняем стек, исключая данные запросов и произвольные тексты исключений.
export function sanitizeServerEvent(event: ErrorEvent): ErrorEvent {
  delete event.request;
  delete event.user;
  delete event.extra;
  delete event.breadcrumbs;
  delete event.message;
  delete event.transaction;
  delete event.server_name;
  delete event.contexts;
  delete event.tags;
  delete event.logentry;
  delete event.threads;
  for (const exception of event.exception?.values ?? []) {
    exception.value = exception.value === "Maximum call stack size exceeded"
      ? exception.value : "Ошибка серверного приложения";
    delete exception.mechanism;
    for (const frame of exception.stacktrace?.frames ?? []) {
      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
      if (frame.filename) frame.filename = frame.filename.split(/[?#]/)[0];
      delete frame.abs_path;
    }
  }
  return event;
}

export async function initSentry(): Promise<void> {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    const sentry = await import("@sentry/node");
    const client = sentry.init({
      dsn,
      release: process.env.SENTRY_RELEASE || undefined,
      environment: process.env.NODE_ENV ?? "development",
      tracesSampleRate: 0,
      enableRuntimeChannelInjection: false,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false, stackFrameVariables: false, frameContextLines: 0 },
      integrations: defaults => defaults.filter(item => ["InboundFilters", "EventFilters", "Dedupe", "LinkedErrors", "OnUncaughtException", "OnUnhandledRejection"].includes(item.name)),
      beforeSend: event => isErrorTrackingEnabled() ? sanitizeServerEvent(event) : null,
      sendClientReports: false,
    });
    if (client && sentry.isEnabled()) sdk = sentry;
  } catch { console.warn("[GlitchTip] Не удалось включить сбор серверных ошибок"); }
}

export function captureServerError(error: unknown): void {
  if (!isErrorTrackingEnabled()) return;
  try { sdk?.captureException(error); } catch { /* Ошибка мониторинга не должна менять ответ API. */ }
}

export function applySentryMetaTags(html: string): string {
  if (!isErrorTrackingEnabled()) return html;
  const dsn = publicBrowserDsn();
  if (!dsn) return html;
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return html.replace('name="readora-sentry-dsn" content=""', () => `name="readora-sentry-dsn" content="${escape(dsn.href)}"`)
    .replace('name="readora-sentry-release" content=""', () => `name="readora-sentry-release" content="${escape(process.env.SENTRY_RELEASE ?? "")}"`);
}
