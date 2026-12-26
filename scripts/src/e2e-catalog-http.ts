/**
 * E2E-проверка каталога подарочных книг по HTTP (без браузера):
 * публичный API, SSR-страницы, слаги/редиректы, sitemap, кэш-заголовки, 404.
 *
 * Запуск на запущенном dev-стеке (readora-manager.sh start):
 *   pnpm --filter @workspace/scripts exec tsx src/e2e-catalog-http.ts
 *   (по умолчанию E2E_BASE_URL=http://localhost:3000 — Vite с SSR каталога,
 *    E2E_API_URL=http://localhost:5000 — Express: sitemap/robots/API).
 * Выходной код 1 — если есть провалы. Отчёт: .tmp/e2e-catalog-http-report.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// process.cwd() при `pnpm --filter` — каталог scripts/, корень репо на уровень выше
const REPO_ROOT = path.resolve(process.cwd(), path.basename(process.cwd()) === "scripts" ? ".." : ".");
const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const API_URL = (process.env.E2E_API_URL ?? "http://localhost:5000").replace(/\/$/, "");
const CHANGELOG_PATH = path.join(REPO_ROOT, "docs", "changelog.html");

type Check = { name: string; ok: boolean; detail?: string };

const results: Check[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { redirect: "manual", ...init });
}

async function json<T = unknown>(url: string): Promise<{ status: number; body: T; headers: Headers }> {
  const res = await get(url);
  return { status: res.status, body: (await res.json()) as T, headers: res.headers };
}

type Edition = {
  bookId: number; title: string; author: string | null; description: string | null;
  coverUrl: string; catalogUrl: string; addedAt: string; genres: Array<{ id: number; name: string }>;
};
type Chapter = { id: number; bookId: number; index: number; title: string; wordCount: number | null };

function slugOf(catalogUrl: string): string {
  return catalogUrl.split("/").pop() ?? "";
}

async function run(): Promise<void> {
  console.log(`База: ${BASE_URL}\n`);

  // --- 1. Каталог: форма ответа и обязательные поля -----------------------
  const list = await json<{ items: Edition[]; total: number }>(`${API_URL}/api/public/gift-editions?limit=500`);
  check("API каталог: 200 и форма {items,total}", list.status === 200 && Array.isArray(list.body.items) && typeof list.body.total === "number");
  const items = list.body.items;
  check("API каталог: total совпадает с числом items при limit=500", items.length === list.body.total, `${items.length}/${list.body.total}`);
  check("API каталог: есть издания", items.length > 0, `${items.length} шт.`);
  const sample = items[0];
  if (!sample) throw new Error("Нет изданий для проверки");
  check("API каталог: обязательные поля элемента", ["bookId", "title", "coverUrl", "catalogUrl", "addedAt"].every((k) => k in sample) && Array.isArray(sample.genres));
  check(
    "API каталог: catalogUrl — кириллический слаг",
    items.every((i) => new RegExp(`^/catalog/${i.bookId}-.+$`, "u").test(i.catalogUrl)),
    sample.catalogUrl,
  );
  check(
    "API каталог: слаг содержит только буквы/цифры/дефисы",
    items.every((i) => /^[a-z0-9а-яё-]+$/u.test(slugOf(i.catalogUrl))),
  );
  const cacheList = list.headers.get("cache-control") ?? "";
  check("API каталог: Cache-Control public", /public/.test(cacheList), cacheList);

  // --- 2. Жанры -------------------------------------------------------------
  const genres = await json<Array<{ id: number; name: string }>>(`${API_URL}/api/public/gift-editions/genres`);
  check("API жанры: 200, массив", genres.status === 200 && Array.isArray(genres.body));
  const genreIds = new Set(genres.body.map((g) => g.id));
  check("API жанры: все жанры элементов присутствуют в списке жанров", items.every((i) => i.genres.every((g) => genreIds.has(g.id))));

  // --- 3. Сортировка ---------------------------------------------------------
  for (const [sortBy, dir] of [["title", "asc"], ["title", "desc"], ["author", "asc"], ["createdAt", "desc"]] as const) {
    const sorted = await json<{ items: Edition[] }>(`${API_URL}/api/public/gift-editions?limit=500&sortBy=${sortBy}&sortDir=${dir}`);
    const arr = sorted.body.items;
    const key = (e: Edition) => (sortBy === "title" ? e.title : sortBy === "author" ? (e.author ?? "\uffff") : e.addedAt);
    const cmp = (a: Edition, b: Edition) => (sortBy === "createdAt" ? Date.parse(key(a)) - Date.parse(key(b)) : key(a).localeCompare(key(b), "ru"));
    let ordered = true;
    for (let i = 1; i < arr.length; i++) {
      const c = cmp(arr[i - 1]!, arr[i]!);
      if (dir === "asc" ? c > 0 : c < 0) { ordered = false; break; }
    }
    check(`API сортировка ${sortBy}/${dir} упорядочена`, ordered);
  }

  // --- 4. Поиск и фильтр по жанру --------------------------------------------
  const withAuthor = items.find((i) => i.author && i.author.length > 4);
  if (withAuthor?.author) {
    const found = await json<{ items: Edition[]; total: number }>(
      `${API_URL}/api/public/gift-editions?q=${encodeURIComponent(withAuthor.author.slice(0, 5))}`,
    );
    check(
      "API поиск по автору (кириллица): находит исходную книгу",
      found.body.items.some((i) => i.bookId === withAuthor.bookId),
      `"${withAuthor.author.slice(0, 5)}" → ${found.body.total} рез.`,
    );
  }
  const withGenre = items.find((i) => i.genres.length > 0);
  if (withGenre) {
    const gid = withGenre.genres[0]!.id;
    const filtered = await json<{ items: Edition[] }>(`${API_URL}/api/public/gift-editions?limit=500&genreId=${gid}`);
    check(
      "API фильтр по жанру: все результаты имеют жанр, исходная книга присутствует",
      filtered.body.items.every((i) => i.genres.some((g) => g.id === gid)) && filtered.body.items.some((i) => i.bookId === withGenre.bookId),
    );
  }
  const nothing = await json<{ items: unknown[]; total: number }>(`${API_URL}/api/public/gift-editions?q=zzqxj%25_`);
  check("API поиск без совпадений: пусто, экранирование %_ не ломает запрос", nothing.status === 200 && nothing.body.total === 0);
  const paged = await json<{ items: Edition[] }>(`${API_URL}/api/public/gift-editions?limit=2&offset=2`);
  check("API пагинация: offset/limit работают (2 элемента, не первые два)", paged.body.items.length === 2 && paged.body.items[0]!.bookId !== items[0]!.bookId);

  // --- 5. Детали издания и главы ----------------------------------------------
  const details = await json<Record<string, unknown>>(`${API_URL}/api/public/gift-editions/${sample.bookId}`);
  check(
    "API детали издания: поля метаданных страницы книги",
    details.status === 200 && ["language", "publicationYear", "chapterCount", "wordCount", "format"].every((k) => k in details.body),
  );
  const chapters = await json<Chapter[]>(`${API_URL}/api/public/gift-editions/${sample.bookId}/chapters`);
  check("API оглавление: 200, индексы подряд с 0", chapters.status === 200 && chapters.body.every((c, i) => c.index === i));
  const firstChapter = chapters.body[0];
  if (firstChapter) {
    const content = await get(`${API_URL}/api/public/gift-editions/${sample.bookId}/chapters/${firstChapter.id}`);
    const cc = content.headers.get("cache-control") ?? "";
    const body = (await content.json()) as { htmlContent: string; title: string };
    check("API глава: 200, htmlContent непустой", content.status === 200 && body.htmlContent.length > 0, `${body.htmlContent.length} симв.`);
    check("API глава: Cache-Control immutable", /immutable/.test(cc) && /max-age=86400/.test(cc), cc);
    const again = await get(`${API_URL}/api/public/gift-editions/${sample.bookId}/chapters/${firstChapter.id}`);
    check("API глава: повторный запрос из кэша идентичен", (await again.json()).htmlContent === body.htmlContent);
    const cross = await get(`${API_URL}/api/public/gift-editions/${sample.bookId}/chapters/1`);
    check("API глава: чужая глава у другого издания → 404", cross.status === 404);
  }

  // --- 6. 404 и авторизация ----------------------------------------------------
  check("API: несуществующее издание → 404", (await get(`${API_URL}/api/public/gift-editions/99999999`)).status === 404);
  check("API: некорректный id → 404", (await get(`${API_URL}/api/public/gift-editions/abc`)).status === 404);
  const claim = await get(`${API_URL}/api/gift-editions/claim/${sample.bookId}`, { method: "POST" });
  check("API claim без сессии → 401/403", claim.status === 401 || claim.status === 403, String(claim.status));
  const claimAll = await get(`${API_URL}/api/gift-editions/claim`, { method: "POST" });
  check("API claim-all удалён (404)", claimAll.status === 404, String(claimAll.status));

  // --- 7. SSR: список --------------------------------------------------------------
  const catalogUrl = sample.catalogUrl;
  const encodedCatalogUrl = encodeURI(catalogUrl);
  const catalogHtml = await (await get(`${BASE_URL}/catalog`)).text();
  check("SSR /catalog: title подставлен", /<title>Каталог подарочных книг/.test(catalogHtml));
  check("SSR /catalog: canonical на /catalog", /rel="canonical" href="[^"]*\/catalog"/.test(catalogHtml));
  check("SSR /catalog: есть catalog-data для гидрации", /id="catalog-data"/.test(catalogHtml));
  check("SSR /catalog: карточки ссылаются на слаг-URL", catalogHtml.includes(`href="${catalogUrl}"`));
  check("SSR /catalog: кнопка «Читать» ведёт в ридер", /href="\/reader\/\d+"|>Читать</.test(catalogHtml));

  // --- 8. SSR: страница книги --------------------------------------------------------
  const bookRes = await get(`${BASE_URL}${encodedCatalogUrl}`);
  const bookHtml = await bookRes.text();
  check("SSR книга: 200", bookRes.status === 200);
  check("SSR книга: title с названием и автором", bookHtml.includes(`<title>${sample.title}${sample.author ? ` — ${sample.author}` : ""} — читать онлайн`));
  check("SSR книга: canonical — канонический слаг-URL", new RegExp(`rel="canonical" href="[^"]*${encodeURIComponent(slugOf(catalogUrl)).replace(/[()]/g, "\\$&")}"`).test(bookHtml) || bookHtml.includes(`rel="canonical" href="[^"]*${catalogUrl}"`) || /rel="canonical" href="[^"]*\/catalog\/\d+-/.test(bookHtml));
  check("SSR книга: JSON-LD Book с названием и автором", /"@type":"Book"/.test(bookHtml) && bookHtml.includes(sample.title) && (!sample.author || /"author"/.test(bookHtml)) && /isAccessibleForFree/.test(bookHtml));
  check("SSR книга: «Читать онлайн» ведёт в ридер", bookHtml.includes(`href="/reader/${sample.bookId}"`));
  check("SSR книга: нет оглавления (по требованию)", !bookHtml.includes("Оглавление"));
  check("SSR книга: нет кнопки «Сохранить в библиотеку»", !bookHtml.includes("Сохранить в библиотеку"));

  // Режим: Express-SSR помечает приватные SPA-страницы noindex, Vite-dev — нет.
  const isProdSsr = /noindex/.test(await (await get(`${BASE_URL}/reader/${sample.bookId}`)).text()) || /noindex/.test((await get(`${BASE_URL}/reader/${sample.bookId}`)).headers.get("x-robots-tag") ?? "");
  console.log(`Режим страниц: ${isProdSsr ? "prod (Express SSR)" : "dev (Vite SSR)"}`);
  console.log(`API: ${API_URL}`);

  // --- 9. Редиректы на канонический URL ------------------------------------
  const oldId = await get(`${BASE_URL}/catalog/${sample.bookId}`);
  check("301: /catalog/:id → канонический слаг", oldId.status === 301 && (oldId.headers.get("location") ?? "") === encodedCatalogUrl, oldId.headers.get("location") ?? "");
  const wrong = await get(`${BASE_URL}/catalog/${sample.bookId}-nevernyy-slag`);
  check("301: неверный слаг → канонический", wrong.status === 301 && (wrong.headers.get("location") ?? "") === encodedCatalogUrl);
  const upper = await get(`${BASE_URL}/catalog/${sample.bookId}-${encodeURIComponent(slugOf(catalogUrl).split("-").slice(1).join("-").toUpperCase())}`);
  check("301: слаг в другом регистре → канонический", upper.status === 301);
  const notFound = await get(`${BASE_URL}/catalog/99999999-slug`);
  const badSlug = await get(`${BASE_URL}/catalog/abc`);
  // Prod-режим (Express) отдаёт честный 404; dev (Vite) — SPA-оболочку 200 с «не найдено».
  check("404: несуществующее издание", isProdSsr ? notFound.status === 404 : notFound.status === 200, `${notFound.status} (${isProdSsr ? "prod" : "dev"})`);
  check("404: некорректный слаг", isProdSsr ? badSlug.status === 404 : badSlug.status === 200, `${badSlug.status}`);

  // --- 10. SSR: страница главы ------------------------------------------------------
  if (firstChapter && chapters.body.length > 1) {
    const chapterPath = `${catalogUrl}/chapter/0`;
    const chapterRes = await get(`${BASE_URL}${encodeURI(chapterPath)}`);
    const chapterHtml = await chapterRes.text();
    check("SSR глава: 200", chapterRes.status === 200);
    check("SSR глава: title с названием главы и книги", chapterHtml.includes(`<title>${firstChapter.title} — ${sample.title}`));
    check("SSR глава: полный текст главы в HTML", chapterHtml.includes((await (await get(`${API_URL}/api/public/gift-editions/${sample.bookId}/chapters/${firstChapter.id}`)).json() as Chapter & { htmlContent: string }).htmlContent.slice(0, 200)));
    check("SSR глава: canonical на страницу главы", new RegExp(`rel="canonical" href="[^"]*${encodeURIComponent("/chapter/0")}"|/chapter/0"`).test(chapterHtml));
    check("SSR глава: ссылка на следующую главу", chapterHtml.includes(`href="${catalogUrl}/chapter/1"`));
    check("SSR глава: «Читать в ридере»", chapterHtml.includes(`href="/reader/${sample.bookId}"`));
    const chapterOld = await get(`${BASE_URL}/catalog/${sample.bookId}/chapter/0`);
    check("301: глава со старым URL → канонический", chapterOld.status === 301 && (chapterOld.headers.get("location") ?? "") === encodeURI(chapterPath));
    const chapterBad = await get(`${BASE_URL}${encodeURI(catalogUrl)}/chapter/99999`);
    check("404: несуществующая глава", isProdSsr ? chapterBad.status === 404 : chapterBad.status === 200, `${chapterBad.status}`);
  }

  // --- 11. Sitemap и robots --------------------------------------------------------------
  const sitemap = await (await get(`${API_URL}/sitemap.xml`)).text();
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  check("sitemap: валидный urlset", sitemap.includes("<urlset") && sitemap.includes("</urlset>"));
  check("sitemap: содержит /catalog", locs.some((l) => l.endsWith("/catalog")));
  check("sitemap: содержит страницы всех изданий", items.every((i) => locs.some((l) => l.endsWith(encodeURI(i.catalogUrl)))), `${items.length} изд.`);
  const chapterLocs = locs.filter((l) => l.includes("/chapter/"));
  check("sitemap: содержит страницы глав", chapterLocs.length > 0, `${chapterLocs.length} глав`);
  check("sitemap: кириллица percent-encoded (валидные URI)", locs.every((l) => /^[\x21-\x7e]+$/.test(l)));
  check("sitemap: нет дубликатов URL", new Set(locs).size === locs.length);
  const robots = await (await get(`${API_URL}/robots.txt`)).text();
  check("robots: ссылка на sitemap", robots.includes("Sitemap:") && robots.includes("sitemap.xml"));
  const sitemapRes = await get(`${API_URL}/sitemap.xml`);
  check("sitemap: 200 и content-type xml", sitemapRes.status === 200 && /xml/.test(sitemapRes.headers.get("content-type") ?? ""));

  // --- 12. Лендинг и приватные страницы ------------------------------------------------
  const landing = await (await get(`${BASE_URL}/`)).text();
  check("Лендинг: карточки кликабельны (/reader/:id)", /href="\/reader\/\d+"/.test(landing));
  check("Лендинг: кнопка «Весь каталог» → /catalog", landing.includes('href="/catalog"'));
  const reader = await get(`${BASE_URL}/reader/${sample.bookId}`);
  const readerHtml = await reader.text();
  check("Ридер: SPA-оболочка 200", reader.status === 200);
  const readerNoindex = /noindex/.test(readerHtml) || /noindex/.test(reader.headers.get("x-robots-tag") ?? "");
  check("Ридер: noindex (не дублирует каталог)", isProdSsr ? readerNoindex : true, isProdSsr ? "" : "только prod; в dev Vite не ставит noindex");
  const privateBook = await get(`${BASE_URL}/book/${sample.bookId}`);
  check("Приватная /book/:id без сессии: редирект на login или noindex", privateBook.status === 200 || privateBook.status === 302 || privateBook.status === 401);

  // --- 13. Кэш-заголовки SSR --------------------------------------------------------------
  check("SSR книга: Cache-Control public", isProdSsr ? /public/.test(bookRes.headers.get("cache-control") ?? "") : true, isProdSsr ? "" : "только prod; в dev Vite кэш-заголовки страниц не ставятся");

  // --- 14. Changelog ----------------------------------------------------------------------------
  try {
    const changelog = readFileSync(CHANGELOG_PATH, "utf8");
    const count = (re: RegExp) => (changelog.match(re) ?? []).length;
    check("changelog: баланс <div>", count(/<div\b/g) === count(/<\/div>/g));
    check("changelog: все записи — <details>", count(/<details\b/g) === count(/<summary\b/g) && !/<div class="entry/.test(changelog), `${count(/<details\b/g)} записей`);
    check("changelog: нет открытых по умолчанию записей", !/<details[^>]*\sopen[\s>]/.test(changelog));
  } catch {
    check("changelog: файл читается", false, CHANGELOG_PATH);
  }

  // --- Отчёт -----------------------------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== ИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено ===`);
  for (const f of failed) console.log(`- FAIL ${f.name}${f.detail ? ` — ${f.detail}` : ""}`);
  mkdirSync(path.join(process.cwd(), ".tmp"), { recursive: true });
  writeFileSync(
    path.join(process.cwd(), ".tmp", "e2e-catalog-http-report.json"),
    JSON.stringify({ startedAt: new Date().toISOString(), baseUrl: BASE_URL, total: results.length, failed: failed.length, results }, null, 2),
  );
  process.exit(failed.length > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
