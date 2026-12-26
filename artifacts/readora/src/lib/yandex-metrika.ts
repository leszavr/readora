const COUNTER_ID = 115622972;
const TRACKER_URL = "https://mc.yandex.ru/metrika/tag.js";
const PAGE_TITLE = "Readora";
const PUBLIC_PAGES = new Set(["/", "/about", "/help/external-storage", "/terms", "/privacy", "/changelog"]);

// Публичный каталог и его SSR-страницы (книга /catalog/:id-:slug, глава
// /catalog/:id-:slug/chapter/:n): считаем отдельными публичными страницами
// с webvisor — контент публичный, приватных данных на них нет.
const PUBLIC_CATALOG_PAGE = /^\/catalog(?:\/\d+(?:-[^/]*)?(?:\/chapter\/\d+)?)?\/?$/;

type MetrikaCommand = (counterId: number, method: string, ...args: unknown[]) => void;
type QueuedMetrikaCommand = MetrikaCommand & { a?: unknown[][]; l?: number };
type CurrentPage = { pathname: string; search: string; hash: string };

declare global {
  interface Window {
    ym?: QueuedMetrikaCommand;
  }
}

let activeWebvisor: boolean | null = null;
let previousPageUrl: string | null = null;
let currentPage: CurrentPage | null = null;
let webvisorPaused = false;

export function getMetrikaPage(pathname: string): { path: string; webvisor: boolean } {
  // Кириллические слаги каталога приходят percent-encoded — декодируем,
  // чтобы в отчётах Метрики пути были читаемыми.
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Оставляем как есть при некорректном кодировании.
  }
  const path = (decoded.split(/[?#]/, 1)[0] || "/").replace(/\/+$/, "") || "/";
  if (PUBLIC_PAGES.has(path) || PUBLIC_CATALOG_PAGE.test(path)) return { path, webvisor: true };

  if (
    path === "/login" ||
    path === "/register" ||
    path === "/forgot-password" ||
    /^\/(?:verify|reset-password|confirm-password-change)\/[^/]+\/?$/.test(path)
  ) {
    return { path: "/account", webvisor: false };
  }

  return { path: "/app", webvisor: false };
}

function getMetrikaCommand(): QueuedMetrikaCommand {
  if (window.ym) return window.ym;

  const ym: QueuedMetrikaCommand = (...args) => {
    ym.a ??= [];
    ym.a.push(args);
  };
  ym.l = Date.now();
  window.ym = ym;

  const script = document.createElement("script");
  script.async = true;
  script.src = TRACKER_URL;
  script.onerror = () => console.error("Failed to load Yandex Metrika");
  document.head.append(script);

  return ym;
}

function getExternalReferrer(): string | undefined {
  if (!document.referrer) return undefined;

  try {
    const referrer = new URL(document.referrer);
    if (referrer.protocol !== "http:" && referrer.protocol !== "https:") return undefined;
    if (referrer.origin === window.location.origin) return undefined;
    return `${referrer.origin}/`;
  } catch {
    return undefined;
  }
}

function configureWebvisor(ym: QueuedMetrikaCommand, webvisor: boolean): void {
  if (activeWebvisor === webvisor) return;
  if (activeWebvisor !== null) ym(COUNTER_ID, "destruct");
  ym(COUNTER_ID, "init", {
    defer: true,
    clickmap: false,
    trackLinks: false,
    accurateTrackBounce: true,
    webvisor,
  });
  activeWebvisor = webvisor;
}

function isWebvisorAllowed(page: CurrentPage): boolean {
  return getMetrikaPage(page.pathname).webvisor && page.search.length === 0 && page.hash.length === 0 && !webvisorPaused;
}

export function setMetrikaWebvisorPaused(paused: boolean): void {
  if (webvisorPaused === paused) return;
  webvisorPaused = paused;
  if (!currentPage || typeof window === "undefined") return;
  configureWebvisor(getMetrikaCommand(), isWebvisorAllowed(currentPage));
}

export function trackMetrikaPage(pathname: string, search: string, hash: string): void {
  if (typeof window === "undefined") return;

  currentPage = { pathname, search, hash };
  const page = getMetrikaPage(pathname);
  const ym = getMetrikaCommand();
  configureWebvisor(ym, isWebvisorAllowed(currentPage));

  const pageUrl = `${window.location.origin}${page.path}`;
  const referer = previousPageUrl ?? getExternalReferrer();
  ym(COUNTER_ID, "hit", pageUrl, {
    title: PAGE_TITLE,
    ...(referer ? { referer } : {}),
  });
  previousPageUrl = pageUrl;
}
