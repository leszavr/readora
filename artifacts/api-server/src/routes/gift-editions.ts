import { Router, type Request } from "express";
import fs from "node:fs";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, booksTable, chaptersTable, giftEditionsTable, type usersTable } from "@workspace/db";
import { requireAdmin, requireAuth, requireSystemAdmin } from "../middlewares/auth";
import {
  claimGiftEdition,
  countAvailableGiftEditions,
  getPublicGiftEdition,
  listPublicGiftEditions,
  listPublicGiftGenres,
  resolveGiftSourceBook,
  type PublicGiftSortBy,
} from "../lib/gift-editions-service";
import { getCachedGiftChapter, setCachedGiftChapter } from "../lib/gift-chapter-cache";
import { invalidatePopularBooksCache } from "../lib/popular-books-service";
import { resolveUploadPath } from "../lib/storage";

const router = Router();
type AuthReq = Request & { user: typeof usersTable.$inferSelect };

function parseId(value: unknown): number | null {
  const id = Number.parseInt(String(value), 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseSortOrder(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 10_000 ? parsed : Number.NaN;
}

function coverUrl(bookId: number, coverPath: string | null): string | null {
  return coverPath ? `/api/books/${bookId}/cover?v=${encodeURIComponent(coverPath)}` : null;
}

async function listEditions() {
  const copiesCount = sql<number>`(select count(*)::int from ${booksTable} as copies where copies.content_book_id = ${booksTable.id})`;
  const rows = await db
    .select({ edition: giftEditionsTable, book: booksTable, copiesCount })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .orderBy(desc(giftEditionsTable.createdAt), desc(giftEditionsTable.id));

  return rows.map(({ edition, book, copiesCount }) => ({
    id: edition.id,
    bookId: book.id,
    title: book.title,
    author: book.author ?? null,
    format: book.format,
    coverUrl: coverUrl(book.id, book.coverPath),
    ownerUserId: book.ownerUserId,
    sortOrder: edition.sortOrder,
    isPublished: edition.isPublished,
    copiesCount,
    createdAt: edition.createdAt,
  }));
}

// --- Пользователь ---

router.get("/gift-editions/available", requireAuth, async (req, res): Promise<void> => {
  res.json({ availableCount: await countAvailableGiftEditions((req as AuthReq).user.id) });
});

// Добавляет одно издание в библиотеку (или возвращает уже существующую копию).
router.post("/gift-editions/claim/:bookId", requireAuth, async (req, res): Promise<void> => {
  const bookId = parseId(req.params.bookId);
  if (!bookId) { res.status(400).json({ error: "Некорректный идентификатор книги" }); return; }

  const result = await claimGiftEdition((req as AuthReq).user.id, bookId);
  if (!result) { res.status(404).json({ error: "Подарочное издание не найдено" }); return; }
  res.json(result);
});

// --- Публичное ---

// Каталог подарочных изданий: пагинация, поиск по названию/автору, фильтр по жанру,
// сортировка (дата добавления/название/автор, по возрастанию/убыванию).
router.get("/public/gift-editions", async (req, res): Promise<void> => {
  const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? "24"), 10) || 24, 1), 500);
  const offset = Math.max(Number.parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
  const rawSearch = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const genreId = parseId(req.query.genreId);
  const sortBy: PublicGiftSortBy = req.query.sortBy === "title" || req.query.sortBy === "author" ? req.query.sortBy : "createdAt";
  const sortDir: "asc" | "desc" = req.query.sortDir === "asc" ? "asc" : "desc";

  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(await listPublicGiftEditions({
    limit,
    offset,
    search: rawSearch || null,
    genreId: genreId ?? null,
    sortBy,
    sortDir,
  }));
});

// Жанры опубликованных изданий (для фильтра каталога).
router.get("/public/gift-editions/genres", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "public, max-age=600");
  res.json(await listPublicGiftGenres());
});

// Метаданные издания для гостевого ридера.
router.get("/public/gift-editions/:bookId", async (req, res): Promise<void> => {
  const bookId = parseId(req.params.bookId);
  if (!bookId) { res.sendStatus(404); return; }

  const edition = await getPublicGiftEdition(bookId);
  if (!edition) { res.sendStatus(404); return; }

  res.setHeader("Cache-Control", "public, max-age=600");
  res.json(edition);
});

// Оглавление издания (гостевой ридер).
router.get("/public/gift-editions/:bookId/chapters", async (req, res): Promise<void> => {
  const bookId = parseId(req.params.bookId);
  if (!bookId) { res.sendStatus(404); return; }

  const edition = await getPublicGiftEdition(bookId);
  if (!edition) { res.sendStatus(404); return; }

  const chapters = await db
    .select({ id: chaptersTable.id, index: chaptersTable.index, title: chaptersTable.title, wordCount: chaptersTable.wordCount })
    .from(chaptersTable)
    .where(eq(chaptersTable.bookId, bookId))
    .orderBy(chaptersTable.index);

  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(chapters.map((chapter) => ({ ...chapter, bookId })));
});

// Контент главы (гостевой ридер). Главы опубликованных изданий не меняются —
// отдаём с длительным immutable-кэшем, а горячие главы держим в памяти:
// при кэш-попадании запрос не касается БД вообще.
router.get("/public/gift-editions/:bookId/chapters/:chapterId", async (req, res): Promise<void> => {
  const bookId = parseId(req.params.bookId);
  const chapterId = parseId(req.params.chapterId);
  if (!bookId || !chapterId) { res.sendStatus(404); return; }

  const cached = getCachedGiftChapter(chapterId);
  if (cached && cached.bookId === bookId) {
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.json(cached);
    return;
  }

  const edition = await getPublicGiftEdition(bookId);
  if (!edition) { res.sendStatus(404); return; }

  const [chapter] = await db
    .select({ index: chaptersTable.index, title: chaptersTable.title, htmlContent: chaptersTable.htmlContent, wordCount: chaptersTable.wordCount })
    .from(chaptersTable)
    .where(and(eq(chaptersTable.id, chapterId), eq(chaptersTable.bookId, bookId)));
  if (!chapter) { res.sendStatus(404); return; }

  const response = {
    id: chapterId,
    bookId,
    index: chapter.index,
    title: chapter.title,
    htmlContent: chapter.htmlContent,
    wordCount: chapter.wordCount ?? null,
  };
  setCachedGiftChapter(response);
  res.setHeader("Cache-Control", "public, max-age=86400, immutable");
  res.json(response);
});

// Обложка опубликованного подарочного издания для лендинга. Приватные
// книги без обложки сюда не попадают: проверка издания по bookId.
router.get("/public/gift-book-covers/:bookId", async (req, res): Promise<void> => {
  const bookId = parseId(req.params.bookId);
  if (!bookId) { res.sendStatus(404); return; }

  const [row] = await db
    .select({ coverPath: booksTable.coverPath })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(and(eq(giftEditionsTable.bookId, bookId), eq(giftEditionsTable.isPublished, true)));
  if (!row?.coverPath) { res.sendStatus(404); return; }

  const coverFilePath = resolveUploadPath(row.coverPath);
  if (!fs.existsSync(coverFilePath)) { res.sendStatus(404); return; }

  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Cache-Control", "public, max-age=3600");
  fs.createReadStream(coverFilePath).pipe(res);
});

// --- Администратор ---
// Управление изданиями (публикация чужих книг, снятие с публикации) — только
// системный администратор: moderator не может раскрыть приватную книгу
// пользователя всем пользователям.

router.get("/admin/gift-editions", requireAdmin, async (_req, res): Promise<void> => {
  res.json(await listEditions());
});

router.post("/admin/gift-editions", requireSystemAdmin, async (req, res): Promise<void> => {
  const user = (req as AuthReq).user;
  const bookId = parseId(req.body?.bookId);
  const sortOrder = parseSortOrder(req.body?.sortOrder);
  if (!bookId) { res.status(400).json({ error: "Выберите книгу" }); return; }
  if (Number.isNaN(sortOrder)) { res.status(400).json({ error: "Порядок должен быть целым числом от 0 до 10000" }); return; }

  const [book] = await db.select().from(booksTable).where(eq(booksTable.id, bookId));
  if (!book) { res.status(404).json({ error: "Книга не найдена" }); return; }
  if (book.contentBookId !== null) { res.status(400).json({ error: "Подарочную копию нельзя сделать подарочным изданием" }); return; }
  if (book.status !== "active") { res.status(400).json({ error: "Заблокированную книгу нельзя сделать подарочным изданием" }); return; }
  // Подарочное издание можно создать только из собственной книги администратора:
  // публикация чужих книг запрещена (приватность и авторские права).
  if (book.ownerUserId !== user.id) {
    res.status(403).json({ error: "Подарочным изданием можно сделать только книгу из своей библиотеки. Загрузите файл в свою библиотеку и повторите." });
    return;
  }

  const source = await resolveGiftSourceBook(book, user.id);

  const [edition] = await db
    .insert(giftEditionsTable)
    .values({ bookId: source.id, sortOrder: sortOrder ?? 0, isPublished: req.body?.isPublished !== false })
    .onConflictDoNothing()
    .returning();
  if (!edition) { res.status(409).json({ error: "Книга уже добавлена в подарочные издания" }); return; }

  invalidatePopularBooksCache();
  res.status(201).json((await listEditions()).find((item) => item.id === edition.id));
});

router.patch("/admin/gift-editions/:id", requireSystemAdmin, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Некорректный идентификатор" }); return; }

  const updates: Partial<typeof giftEditionsTable.$inferInsert> = {};
  const sortOrder = parseSortOrder(req.body?.sortOrder);
  if (Number.isNaN(sortOrder)) { res.status(400).json({ error: "Порядок должен быть целым числом от 0 до 10000" }); return; }
  if (sortOrder !== undefined) updates.sortOrder = sortOrder;
  if (typeof req.body?.isPublished === "boolean") updates.isPublished = req.body.isPublished;
  if (Object.keys(updates).length === 0) { res.status(400).json({ error: "Нет данных для обновления" }); return; }

  const [edition] = await db.update(giftEditionsTable).set(updates).where(eq(giftEditionsTable.id, id)).returning();
  if (!edition) { res.status(404).json({ error: "Подарочное издание не найдено" }); return; }

  invalidatePopularBooksCache();
  res.json((await listEditions()).find((item) => item.id === edition.id));
});

// Убирает книгу из списка выдачи. Уже выданные копии и каноническая книга остаются.
router.delete("/admin/gift-editions/:id", requireSystemAdmin, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Некорректный идентификатор" }); return; }
  const [edition] = await db.delete(giftEditionsTable).where(eq(giftEditionsTable.id, id)).returning();
  if (!edition) { res.status(404).json({ error: "Подарочное издание не найдено" }); return; }
  invalidatePopularBooksCache();
  res.sendStatus(204);
});

export default router;
