import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { readFile } from "node:fs/promises";

const rawPort = process.env.PORT ?? "3000";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";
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

function landingSsrPlugin(): Plugin {
  return {
    name: "readora-landing-ssr",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) {
          next();
          return;
        }

        const pathname = new URL(req.url, "http://localhost").pathname;
        const isCatalogPage = pathname === "/catalog" || /^\/catalog\/[^/]+(?:\/chapter\/\d+)?\/?$/.test(pathname);
        if (pathname !== "/" && pathname !== "/about" && pathname !== "/changelog" && pathname !== "/terms" && pathname !== "/privacy" && !isCatalogPage && !spaRoutes.some((route) => route.test(pathname))) {
          next();
          return;
        }

        try {
          const template = await readFile(path.resolve(import.meta.dirname, "index.html"), "utf8");
          const transformedTemplate = await server.transformIndexHtml(pathname, template);
          const { renderAboutDocument, renderCatalogBookDocument, renderCatalogChapterDocument, renderCatalogDocument, renderChangelogDocument, renderHomeDocument, renderLegalDocument, renderPrivateSpaDocument } = await server.ssrLoadModule("/src/entry-server.tsx");
          const publicBaseUrl = (process.env.PUBLIC_BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, "");
          const api = process.env.API_PROXY_TARGET ?? "http://localhost:5000";
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          if (pathname === "/about") {
            res.end(renderAboutDocument({ template: transformedTemplate, publicBaseUrl }));
            return;
          }

          if (isCatalogPage) {
            // Каталог в dev рендерится так же, как на проде (SSR + данные из API).
            type Genre = { id: number; name: string };
            type Edition = {
              bookId: number; title: string; author?: string | null; description?: string | null; coverUrl: string;
              catalogUrl?: string; format?: string; language?: string | null; publicationYear?: number | null;
              chapterCount?: number; wordCount?: number; addedAt?: string; genres?: Genre[];
            };
            type ListItem = Omit<Edition, "format" | "language" | "publicationYear" | "chapterCount" | "wordCount"> & { addedAt: string; genres: Genre[] };
            const url = new URL(req.url ?? "/", "http://localhost");
            const getJson = async <T>(path: string, fallback: T): Promise<T> =>
              fetch(`${api}${path}`).then(async (response) => response.ok ? response.json() as T : fallback).catch(() => fallback);

            if (pathname === "/catalog") {
              const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
              const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
              const genreParam = Number.parseInt(url.searchParams.get("genre") ?? "", 10);
              const genreId = Number.isSafeInteger(genreParam) && genreParam > 0 ? genreParam : null;
              const sortByParam = url.searchParams.get("sortBy");
              const sortBy = sortByParam === "title" || sortByParam === "author" ? sortByParam : "createdAt";
              const sortDir = url.searchParams.get("sortDir") === "asc" ? "asc" : "desc";
              const query = new URLSearchParams({ limit: "24", offset: String((page - 1) * 24), sortBy, sortDir });
              if (q) query.set("q", q);
              if (genreId !== null) query.set("genreId", String(genreId));
              const [list, genres] = await Promise.all([
                getJson<{ items: ListItem[]; total: number }>(`/api/public/gift-editions?${query}`, { items: [], total: 0 }),
                getJson<Genre[]>("/api/public/gift-editions/genres", []),
              ]);
              res.end(renderCatalogDocument({
                template: transformedTemplate,
                publicBaseUrl,
                data: {
                  kind: "list",
                  items: list.items.map((item) => ({
                    bookId: item.bookId, title: item.title, author: item.author ?? null, description: item.description ?? null,
                    coverUrl: item.coverUrl, catalogUrl: item.catalogUrl ?? `/catalog/${item.bookId}`, addedAt: item.addedAt, genres: item.genres ?? [],
                  })),
                  total: list.total, page, pageSize: 24, q, genreId, sortBy, sortDir, genres,
                },
              }));
              return;
            }

            const chapterMatch = /^\/catalog\/([^/]+)\/chapter\/(\d+)$/.exec(pathname);
            const bookIdMatch = /^(\d+)(?:-.*)?$/.exec((chapterMatch?.[1] ?? pathname.split("/")[2] ?? "").replace(/\/$/, ""));
            const bookId = bookIdMatch ? Number.parseInt(bookIdMatch[1], 10) : 0;
            const edition = bookId > 0 ? await getJson<Edition | null>(`/api/public/gift-editions/${bookId}`, null) : null;
            if (!edition) {
              next();
              return;
            }
            const canonicalBase = edition.catalogUrl ?? `/catalog/${bookId}`;
            const canonical = chapterMatch ? `${canonicalBase}/chapter/${chapterMatch[2]}` : canonicalBase;
            if (decodeURIComponent(pathname) !== canonical) {
              res.statusCode = 301;
              res.setHeader("Location", encodeURI(canonical));
              res.end();
              return;
            }

            if (!chapterMatch) {
              res.end(renderCatalogBookDocument({
                template: transformedTemplate,
                publicBaseUrl,
                data: {
                  kind: "book",
                  edition: {
                    bookId: edition.bookId,
                    title: edition.title,
                    author: edition.author ?? null,
                    description: edition.description ?? null,
                    coverUrl: edition.coverUrl,
                    catalogUrl: canonicalBase,
                    format: edition.format ?? "",
                    language: edition.language ?? null,
                    publicationYear: edition.publicationYear ?? null,
                    chapterCount: edition.chapterCount ?? 0,
                    wordCount: edition.wordCount ?? 0,
                    addedAt: edition.addedAt ?? new Date(0).toISOString(),
                    genres: edition.genres ?? [],
                  },
                },
              }));
              return;
            }

            const chapters = await getJson<Array<{ id: number; index: number }>>(`/api/public/gift-editions/${bookId}/chapters`, []);
            const chapterMeta = chapters.find((chapter) => chapter.index === Number.parseInt(chapterMatch[2], 10));
            const chapter = chapterMeta
              ? await getJson<{ index: number; title: string; htmlContent: string } | null>(`/api/public/gift-editions/${bookId}/chapters/${chapterMeta.id}`, null)
              : null;
            if (!chapter) {
              next();
              return;
            }
            res.end(renderCatalogChapterDocument({
              template: transformedTemplate,
              publicBaseUrl,
              data: {
                kind: "chapter",
                edition: { bookId, title: String(edition.title), author: (edition.author as string | null) ?? null, coverUrl: String(edition.coverUrl), catalogUrl: canonicalBase },
                chapter: { index: chapter.index, title: chapter.title, htmlContent: chapter.htmlContent },
                chaptersCount: chapters.length,
              },
            }));
            return;
          }

          if (pathname === "/changelog") {
            const items = await fetch(`${process.env.API_PROXY_TARGET ?? "http://localhost:5000"}/api/announcements/changelog`)
              .then(async (response) => response.ok ? response.json() : { items: [] })
              .catch(() => ({ items: [] }));
            res.end(renderChangelogDocument({ template: transformedTemplate, publicBaseUrl, items: items.items ?? [] }));
            return;
          }

          if (pathname === "/terms" || pathname === "/privacy") {
            res.end(renderLegalDocument({
              template: transformedTemplate,
              publicBaseUrl,
              kind: pathname === "/terms" ? "terms" : "privacy",
            }));
            return;
          }

          if (spaRoutes.some((route) => route.test(pathname))) {
            res.end(renderPrivateSpaDocument({ template: transformedTemplate, publicBaseUrl }));
            return;
          }

          const popularBooks = await fetch(`${process.env.API_PROXY_TARGET ?? "http://localhost:5000"}/api/public/popular-books?limit=6`)
            .then(async (response) => response.ok ? response.json() : [])
            .catch(() => []);
          const maintenanceStatus = await fetch(`${process.env.API_PROXY_TARGET ?? "http://localhost:5000"}/api/public/maintenance-status`)
            .then(async (response) => response.ok ? response.json() : { enabled: false, reason: null, eta: null, message: null })
            .catch(() => ({ enabled: false, reason: null, eta: null, message: null }));
          const registrationStatus = await fetch(`${process.env.API_PROXY_TARGET ?? "http://localhost:5000"}/api/public/registration-status`)
            .then(async (response) => response.ok ? response.json() : { enabled: true })
            .catch(() => ({ enabled: true }));
          res.end(renderHomeDocument({ template: transformedTemplate, publicBaseUrl, popularBooks, maintenanceStatus, registrationStatus }));
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    landingSsrPlugin(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  ssr: {
    noExternal: command === "build" ? true : ["@workspace/api-client-react"],
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET ?? "http://localhost:5000",
        changeOrigin: true,
      },
    },
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
}));
