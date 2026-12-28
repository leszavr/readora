import express, { type Express, type ErrorRequestHandler } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import session from "express-session";
import pgSession from "connect-pg-simple";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pool } from "@workspace/db";
import router from "./routes";
import { logger } from "./lib/logger";
import { emailService } from "./lib/email-service";
import { getMaintenanceStatus } from "./lib/maintenance-status";
import { getPopularBooks } from "./lib/popular-books-service";
import { getPublicBaseUrl } from "./lib/public-url";
import { isRegistrationEnabled } from "./lib/registration-status";
import { getPublicGiftEdition, getPublicGiftEditionChapterByIndex, listPublicGiftEditions, listPublicGiftGenres, type PublicGiftSortBy } from "./lib/gift-editions-service";
import { catalogBookPath, parseCatalogBookIdParam } from "./lib/slug";
import seoRouter from "./routes/seo";
import { getChangelogEntries } from "./lib/changelog-service";
import { applySentryMetaTags, captureServerError, initSentry, publicBrowserDsn, refreshErrorTrackingEnabled } from "./lib/sentry";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    yandexOAuthState?: string;
    yandexDiskConnectState?: string;
    vkOAuthState?: string;
    vkOAuthCodeVerifier?: string;
    // Одноразовый код подтверждения удаления аккаунта (модель GitHub):
    // выдаётся preview-эндпоинтом, погашается вводом в POST /auth/me/delete.
    deletionCode?: string;
    deletionCodeIssuedAt?: number;
  }
}

const app: Express = express();
await initSentry();
await refreshErrorTrackingEnabled().catch((error) => {
  logger.warn({ error }, "Failed to read errorTrackingEnabled setting, keeping error tracking on");
});
const browserMonitoringOrigin = publicBrowserDsn()?.origin;
const isProduction = process.env.NODE_ENV === "production";
const sessionSecret = process.env.SESSION_SECRET;

if (isProduction && !sessionSecret) {
  throw new Error("SESSION_SECRET is required in production");
}

const PgSessionStore = pgSession(session);
const runtimeRoot = resolve(import.meta.dirname, "..");
const clientDist = resolve(runtimeRoot, "client");
const clientServerDist = resolve(runtimeRoot, "client-server");
const hasClientDist = isProduction && existsSync(clientDist) && existsSync(clientServerDist);
type HomeRenderer = {
  renderHomeDocument(input: {
    template: string;
    publicBaseUrl: string;
    popularBooks: Awaited<ReturnType<typeof getPopularBooks>>;
    maintenanceStatus: Awaited<ReturnType<typeof getMaintenanceStatus>>;
    registrationStatus: { enabled: boolean };
  }): string;
  renderAboutDocument(input: {
    template: string;
    publicBaseUrl: string;
  }): string;
  renderLegalDocument(input: {
    template: string;
    publicBaseUrl: string;
    kind: "terms" | "privacy";
  }): string;
  renderChangelogDocument(input: {
    template: string;
    publicBaseUrl: string;
    items: {
      id: number;
      severity: "info" | "warning";
      color: "yellow" | "green" | "blue" | "pink" | "purple";
      title: string;
      body: string;
      publishedAt: string;
    }[];
  }): string;
  renderCatalogDocument(input: {
    template: string;
    publicBaseUrl: string;
    data: {
      kind: "list";
      items: Array<{ bookId: number; title: string; author: string | null; description: string | null; coverUrl: string; catalogUrl: string; addedAt: string; genres: Array<{ id: number; name: string }> }>;
      total: number;
      page: number;
      pageSize: number;
      q: string;
      genreId: number | null;
      sortBy: string;
      sortDir: string;
      genres: Array<{ id: number; name: string }>;
    };
  }): string;
  renderCatalogBookDocument(input: {
    template: string;
    publicBaseUrl: string;
    data: {
      kind: "book";
      edition: {
        bookId: number;
        title: string;
        author: string | null;
        description: string | null;
        coverUrl: string;
        catalogUrl: string;
        format: string;
        language: string | null;
        publicationYear: number | null;
        chapterCount: number;
        wordCount: number;
        addedAt: string;
        genres: Array<{ id: number; name: string }>;
      };
    };
  }): string;
  renderCatalogChapterDocument(input: {
    template: string;
    publicBaseUrl: string;
    data: {
      kind: "chapter";
      edition: { bookId: number; title: string; author: string | null; coverUrl: string; catalogUrl: string };
      chapter: { index: number; title: string; htmlContent: string };
      chaptersCount: number;
    };
  }): string;
  renderPrivateSpaDocument(input: {
    template: string;
    publicBaseUrl: string;
  }): string;
};
const homeRenderer: HomeRenderer | null = hasClientDist
  ? await import(pathToFileURL(resolve(clientServerDist, "entry-server.js")).href) as HomeRenderer
  : null;
const spaRoutes = [
  /^\/login$/,
  /^\/register$/,
  /^\/verify\/[^/]+$/,
  /^\/forgot-password$/,
  /^\/reset-password\/[^/]+$/,
  /^\/confirm-password-change\/[^/]+$/,
  /^\/library$/,
  /^\/book\/\d+$/,
  /^\/reader\/\d+$/,
  /^\/profile$/,
  /^\/admin(?:\/errors)?\/?$/,
];

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'", "https://mc.yandex.ru"],
      connectSrc: ["'self'", "https://mc.yandex.ru", ...(browserMonitoringOrigin ? [browserMonitoringOrigin] : [])],
      imgSrc: ["'self'", "data:", "blob:", "https://mc.yandex.ru"],
      frameSrc: ["'self'", "https://mc.yandex.ru"],
    },
  },
}));
app.use(cors({
  origin(origin, callback) {
    const allowedOrigin = process.env.APP_ORIGIN;
    if (!isProduction || !allowedOrigin || !origin || origin === allowedOrigin) {
      callback(null, true);
      return;
    }

    callback(new Error("CORS origin is not allowed"));
  },
  credentials: true,
}));
app.use("/api/analytics", express.json({ limit: "64kb" }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(seoRouter);

app.use(
  session({
    store: new PgSessionStore({
      pool,
      tableName: "user_sessions",
      // Таблица user_sessions создаётся миграцией 0001, а не приложением:
      // в собранном бандле нет table.sql из connect-pg-simple, поэтому
      // автосоздание всё равно падало с ENOENT при каждой очистке сессий.
      createTableIfMissing: false,
      // Автоматическая очистка просроченных сессий каждые 15 минут
      pruneSessionInterval: 15 * 60,
    }),
    secret: sessionSecret ?? "readora-secret-dev",
    resave: false,
    saveUninitialized: false,
    rolling: true, // Продлевать сессию при каждой активности
    name: "readora.sid",
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 дней (увеличено с 7)
    },
  }),
);

// Initialize email service
await emailService.initialize().catch((error) => {
  logger.error({ error }, "Failed to initialize email service");
});

// Автоматическое восстановление сессии из remember token (ПЕРЕД роутами)
const { autoRestoreSession } = await import("./middlewares/auto-restore-session");
app.use("/api", autoRestoreSession);

app.use("/api", router);

if (hasClientDist && homeRenderer) {
  // Мета-теги Sentry подставляются на каждый запрос: выключение сбора ошибок
  // в админке действует сразу, без перезапуска процесса.
  const rawIndexHtml = readFileSync(resolve(clientDist, "index.html"), "utf8");
  const indexHtml = () => applySentryMetaTags(rawIndexHtml);
  const privateSpaBase = homeRenderer.renderPrivateSpaDocument({
    template: rawIndexHtml.replace("<meta name=\"robots\" content=\"index, follow\" />", "<meta name=\"robots\" content=\"noindex, nofollow\" />"),
    publicBaseUrl: getPublicBaseUrl(),
  });
  app.get("/", async (_req, res, next) => {
    try {
      res.type("html").send(homeRenderer.renderHomeDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        popularBooks: await getPopularBooks(6),
        maintenanceStatus: await getMaintenanceStatus(),
        registrationStatus: { enabled: await isRegistrationEnabled() },
      }));
    } catch (error) {
      next(error);
    }
  });
  app.get("/about", (_req, res, next) => {
    try {
      res.type("html").send(homeRenderer.renderAboutDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
      }));
    } catch (error) {
      next(error);
    }
  });
  app.get("/terms", (_req, res, next) => {
    try {
      res.type("html").send(homeRenderer.renderLegalDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        kind: "terms",
      }));
    } catch (error) {
      next(error);
    }
  });
  app.get("/privacy", (_req, res, next) => {
    try {
      res.type("html").send(homeRenderer.renderLegalDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        kind: "privacy",
      }));
    } catch (error) {
      next(error);
    }
  });
  app.get("/changelog", async (_req, res, next) => {
    try {
      const rows = await getChangelogEntries();
      res.type("html").send(homeRenderer.renderChangelogDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        items: rows.map((row) => ({ ...row, publishedAt: row.publishedAt.toISOString() })),
      }));
    } catch (error) {
      next(error);
    }
  });
  const CATALOG_PAGE_SIZE = 24;
  app.get("/catalog", async (req, res, next) => {
    try {
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
      const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
      const genreParam = Number.parseInt(String(req.query.genre ?? ""), 10);
      const genreId = Number.isSafeInteger(genreParam) && genreParam > 0 ? genreParam : null;
      const sortBy: PublicGiftSortBy = req.query.sortBy === "title" || req.query.sortBy === "author" ? req.query.sortBy : "createdAt";
      const sortDir: "asc" | "desc" = req.query.sortDir === "asc" ? "asc" : "desc";
      const [result, genres] = await Promise.all([
        listPublicGiftEditions({
          limit: CATALOG_PAGE_SIZE,
          offset: (page - 1) * CATALOG_PAGE_SIZE,
          search: q || null,
          genreId,
          sortBy,
          sortDir,
        }),
        listPublicGiftGenres(),
      ]);
      res.setHeader("Cache-Control", "public, max-age=300");
      res.type("html").send(homeRenderer.renderCatalogDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        data: {
          kind: "list",
          items: result.items,
          total: result.total,
          page,
          pageSize: CATALOG_PAGE_SIZE,
          q,
          genreId,
          sortBy,
          sortDir,
          genres,
        },
      }));
    } catch (error) {
      next(error);
    }
  });
  // Страница книги: /catalog/:bookId-:slug. Несовпадающий/отсутствующий слаг —
  // 301 на канонический URL, поэтому старые ссылки и переименования не ломаются.
  app.get("/catalog/:idSlug", async (req, res, next) => {
    try {
      const bookId = parseCatalogBookIdParam(req.params.idSlug);
      const edition = bookId !== null ? await getPublicGiftEdition(bookId) : null;
      if (!edition) {
        // Неизвестный id — отдаём 404 через SPA-fallback (noindex).
        next();
        return;
      }
      const canonical = catalogBookPath(edition.bookId, edition.title);
      if (decodeURIComponent(req.path) !== canonical) {
        res.redirect(301, encodeURI(canonical));
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=600");
      res.type("html").send(homeRenderer.renderCatalogBookDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        data: {
          kind: "book",
          edition: {
            bookId: edition.bookId,
            title: edition.title,
            author: edition.author,
            description: edition.description,
            coverUrl: edition.coverUrl,
            catalogUrl: edition.catalogUrl,
            format: edition.format,
            language: edition.language,
            publicationYear: edition.publicationYear,
            chapterCount: edition.chapterCount,
            wordCount: edition.wordCount,
            addedAt: edition.addedAt,
            genres: edition.genres,
          },
        },
      }));
    } catch (error) {
      next(error);
    }
  });
  // SSR-страница главы с полным текстом (SEO-поверхность для редких книг).
  app.get("/catalog/:idSlug/chapter/:index", async (req, res, next) => {
    try {
      const bookId = parseCatalogBookIdParam(req.params.idSlug);
      const chapterIndex = Number.parseInt(String(req.params.index), 10);
      const edition = bookId !== null ? await getPublicGiftEdition(bookId) : null;
      const chapter = bookId !== null && edition && Number.isSafeInteger(chapterIndex) && chapterIndex >= 0
        ? await getPublicGiftEditionChapterByIndex(bookId, chapterIndex)
        : null;
      if (!edition || !chapter) {
        next();
        return;
      }
      const canonical = `${catalogBookPath(edition.bookId, edition.title)}/chapter/${chapter.index}`;
      if (decodeURIComponent(req.path) !== canonical) {
        res.redirect(301, encodeURI(canonical));
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.type("html").send(homeRenderer.renderCatalogChapterDocument({
        template: indexHtml(),
        publicBaseUrl: getPublicBaseUrl(),
        data: {
          kind: "chapter",
          edition: {
            bookId: edition.bookId,
            title: edition.title,
            author: edition.author,
            coverUrl: edition.coverUrl,
            catalogUrl: edition.catalogUrl,
          },
          chapter: { index: chapter.index, title: chapter.title, htmlContent: chapter.htmlContent },
          chaptersCount: chapter.chaptersCount,
        },
      }));
    } catch (error) {
      next(error);
    }
  });
  app.use(express.static(clientDist));
  app.use((req, res) => {
    if (req.method !== "GET" || req.path.startsWith("/api/")) {
      res.status(404).end();
      return;
    }
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.status(spaRoutes.some((route) => route.test(req.path)) ? 200 : 404).type("html").send(applySentryMetaTags(privateSpaBase));
  });
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return;
  const message = err instanceof Error ? err.message : "Ошибка сервера";
  // CORS-отклонения — ожидаемое поведение, не ошибка приложения
  if (message === "CORS origin is not allowed") {
    logger.warn({ origin: _req.headers.origin }, "CORS origin rejected");
    res.status(403).json({ error: "Origin not allowed" });
    return;
  }
  if (message.includes("File too large")) {
    res.status(413).json({ error: "Файл слишком большой" });
    return;
  }
  if (message.includes("Поддерживаются только")) {
    res.status(400).json({ error: message });
    return;
  }
  logger.error({ err }, "Unhandled API error");
  captureServerError(err);
  res.status(500).json({ error: "Ошибка сервера" });
};

app.use(errorHandler);

export default app;
