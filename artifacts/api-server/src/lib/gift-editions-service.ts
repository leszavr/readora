import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { db, bookGenresTable, booksTable, chaptersTable, giftEditionsTable, genresTable } from "@workspace/db";
import { logger } from "./logger";
import { catalogBookPath } from "./slug";

type StoredBook = typeof booksTable.$inferSelect;

export const GIFT_SOURCE_IN_USE_MESSAGE =
  "Книга используется как подарочное издание в библиотеках пользователей. Снимите её с публикации в разделе «Подарочные издания» вместо удаления.";

/** Сколько новейших изданий автоматически выдаётся при регистрации. */
export const SIGNUP_GIFT_GRANT_LIMIT = 12;

/** Книга, из которой берутся главы: для подарочной копии — каноническая, иначе сама книга. */
export function getContentBookId(book: Pick<StoredBook, "id" | "contentBookId">): number {
  return book.contentBookId ?? book.id;
}

async function selectMissingEditions(userId: number, newestFirst = false) {
  const owned = db
    .select({ id: booksTable.contentBookId })
    .from(booksTable)
    .where(and(eq(booksTable.ownerUserId, userId), sql`${booksTable.contentBookId} is not null`));

  return db
    .select({ book: booksTable })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(and(
      eq(giftEditionsTable.isPublished, true),
      eq(booksTable.status, "active"),
      isNull(booksTable.contentBookId),
      sql`${booksTable.ownerUserId} <> ${userId}`,
      notInArray(booksTable.id, owned),
    ))
    .orderBy(newestFirst ? desc(giftEditionsTable.createdAt) : asc(giftEditionsTable.sortOrder), newestFirst ? desc(giftEditionsTable.id) : asc(giftEditionsTable.id));
}

export async function countAvailableGiftEditions(userId: number): Promise<number> {
  return (await selectMissingEditions(userId)).length;
}

async function insertGiftCopies(userId: number, editions: Array<{ book: StoredBook }>): Promise<number> {
  if (editions.length === 0) return 0;

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(booksTable)
      .values(editions.map(({ book }) => ({
        ownerUserId: userId,
        title: book.title,
        author: book.author,
        description: book.description,
        coverPath: book.coverPath,
        format: book.format,
        language: book.language,
        publicationYear: book.publicationYear,
        storageKey: book.storageKey,
        fileHash: book.fileHash,
        fileSize: book.fileSize,
        contentBookId: book.id,
      })))
      .onConflictDoNothing()
      .returning({ id: booksTable.id, contentBookId: booksTable.contentBookId });

    const sourceIds = inserted.map((row) => row.contentBookId).filter((id): id is number => id !== null);
    if (sourceIds.length > 0) {
      const genres = await tx
        .select()
        .from(bookGenresTable)
        .where(inArray(bookGenresTable.bookId, sourceIds));
      const copyIdBySource = new Map(inserted.map((row) => [row.contentBookId, row.id]));
      const genreRows = genres.flatMap((genre) => {
        const bookId = copyIdBySource.get(genre.bookId);
        return bookId ? [{ bookId, genreId: genre.genreId }] : [];
      });
      if (genreRows.length > 0) {
        await tx.insert(bookGenresTable).values(genreRows).onConflictDoNothing();
      }
    }

    return inserted.length;
  });
}

/** Добавляет пользователю недостающие опубликованные подарочные издания. Возвращает число добавленных книг. */
export async function grantGiftEditions(userId: number, limit?: number): Promise<number> {
  const editions = await selectMissingEditions(userId, limit !== undefined);
  const selected = limit !== undefined ? editions.slice(0, limit) : editions;
  return insertGiftCopies(userId, selected);
}

/**
 * Добавляет пользователю одно издание (или возвращает уже существующую копию).
 * Возвращает id копии в библиотеке пользователя и признак добавления; null — издание не найдено.
 */
export async function claimGiftEdition(userId: number, bookId: number): Promise<{ bookId: number; added: boolean } | null> {
  const [edition] = await db
    .select({ book: booksTable })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(and(
      eq(giftEditionsTable.bookId, bookId),
      eq(giftEditionsTable.isPublished, true),
      eq(booksTable.status, "active"),
      isNull(booksTable.contentBookId),
    ))
    .limit(1);
  if (!edition) return null;

  const [existingCopy] = await db
    .select({ id: booksTable.id })
    .from(booksTable)
    .where(and(eq(booksTable.ownerUserId, userId), eq(booksTable.contentBookId, bookId)))
    .limit(1);
  if (existingCopy) return { bookId: existingCopy.id, added: false };

  await insertGiftCopies(userId, [edition]);
  const [copy] = await db
    .select({ id: booksTable.id })
    .from(booksTable)
    .where(and(eq(booksTable.ownerUserId, userId), eq(booksTable.contentBookId, bookId)))
    .limit(1);
  // copy отсутствует только при гонке с параллельным claim — копию создал конкурентный запрос.
  return copy ? { bookId: copy.id, added: true } : null;
}

/** Безопасная выдача при создании аккаунта: ошибка не должна ломать регистрацию. */
export async function grantGiftEditionsOnSignup(userId: number): Promise<void> {
  try {
    await grantGiftEditions(userId, SIGNUP_GIFT_GRANT_LIMIT);
  } catch (error) {
    logger.error({ err: error, userId }, "Failed to grant gift editions");
  }
}

/** Возвращает true, если среди удаляемых книг есть канонические, на которые ссылаются копии вне удаляемого набора. */
export async function hasGiftCopiesOutside(bookIds: number[]): Promise<boolean> {
  if (bookIds.length === 0) return false;
  const [row] = await db
    .select({ id: booksTable.id })
    .from(booksTable)
    .where(and(inArray(booksTable.contentBookId, bookIds), notInArray(booksTable.id, bookIds)))
    .limit(1);
  return Boolean(row);
}

/** То же для всех книг пользователя (перед удалением аккаунта). */
export async function userOwnsGiftSourcesInUse(userId: number): Promise<boolean> {
  const owned = db.select({ id: booksTable.id }).from(booksTable).where(eq(booksTable.ownerUserId, userId));
  const [row] = await db
    .select({ id: booksTable.id })
    .from(booksTable)
    .where(and(inArray(booksTable.contentBookId, owned), sql`${booksTable.ownerUserId} <> ${userId}`))
    .limit(1);
  return Boolean(row);
}

/**
 * Эталон подарочного издания всегда принадлежит администратору: книгу другого пользователя
 * клонируем в библиотеку администратора (файл и обложка общие, главы копируются один раз),
 * чтобы владелец мог свободно удалить свою книгу.
 */
export async function resolveGiftSourceBook(book: StoredBook, adminUserId: number): Promise<StoredBook> {
  if (book.ownerUserId === adminUserId) return book;

  if (book.fileHash) {
    const [existing] = await db
      .select()
      .from(booksTable)
      .where(and(
        eq(booksTable.ownerUserId, adminUserId),
        eq(booksTable.fileHash, book.fileHash),
        isNull(booksTable.contentBookId),
      ))
      .limit(1);
    if (existing) return existing;
  }

  return db.transaction(async (tx) => {
    const [clone] = await tx
      .insert(booksTable)
      .values({
        ownerUserId: adminUserId,
        title: book.title,
        author: book.author,
        description: book.description,
        coverPath: book.coverPath,
        format: book.format,
        language: book.language,
        publicationYear: book.publicationYear,
        storageKey: book.storageKey,
        fileHash: book.fileHash,
        fileSize: book.fileSize,
        hideFromPopular: true,
      })
      .returning();

    await tx.execute(sql`
      insert into ${chaptersTable} (book_id, "index", title, html_content, word_count)
      select ${clone.id}, "index", title, html_content, word_count from ${chaptersTable} where book_id = ${book.id}
    `);
    await tx.execute(sql`
      insert into ${bookGenresTable} (book_id, genre_id)
      select ${clone.id}, genre_id from ${bookGenresTable} where book_id = ${book.id}
      on conflict do nothing
    `);
    return clone;
  });
}

// --- Публичный каталог подарочных изданий ---

export type PublicGiftGenreRef = { id: number; name: string };

export type PublicGiftEdition = {
  bookId: number;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string;
  catalogUrl: string;
  addedAt: string;
  genres: PublicGiftGenreRef[];
};

/** Расширенные метаданные издания для страницы книги. */
export type PublicGiftEditionDetails = PublicGiftEdition & {
  language: string | null;
  publicationYear: number | null;
  chapterCount: number;
  wordCount: number;
};

export type PublicGiftSortBy = "createdAt" | "title" | "author";

function publicEditionCoverUrl(bookId: number, coverVersion: Date): string {
  return `/api/public/gift-book-covers/${bookId}?v=${coverVersion.getTime()}`;
}

function publicEditionWhere() {
  // Публично показываем только опубликованные издания с обложкой (не нарушающей авторских прав).
  return and(
    eq(giftEditionsTable.isPublished, true),
    eq(booksTable.status, "active"),
    isNull(booksTable.contentBookId),
    isNotNull(booksTable.coverPath),
  );
}

async function loadEditionGenres(bookIds: number[]): Promise<Map<number, PublicGiftGenreRef[]>> {
  const byBook = new Map<number, PublicGiftGenreRef[]>();
  if (bookIds.length === 0) return byBook;

  const rows = await db
    .select({ bookId: bookGenresTable.bookId, id: genresTable.id, name: genresTable.name })
    .from(bookGenresTable)
    .innerJoin(genresTable, eq(bookGenresTable.genreId, genresTable.id))
    .where(inArray(bookGenresTable.bookId, bookIds));

  for (const row of rows) {
    const list = byBook.get(row.bookId) ?? [];
    list.push({ id: row.id, name: row.name });
    byBook.set(row.bookId, list);
  }
  return byBook;
}

export type PublicGiftCatalogQuery = {
  limit: number;
  offset: number;
  search: string | null;
  genreId: number | null;
  sortBy: PublicGiftSortBy;
  sortDir: "asc" | "desc";
};

export async function listPublicGiftEditions({ limit, offset, search, genreId, sortBy, sortDir }: PublicGiftCatalogQuery): Promise<{ items: PublicGiftEdition[]; total: number }> {
  const conditions = [publicEditionWhere()];
  if (search) {
    const pattern = `%${search.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    conditions.push(or(ilike(booksTable.title, pattern), ilike(booksTable.author, pattern))!);
  }
  if (genreId !== null) {
    conditions.push(exists(
      db
        .select({ one: sql`1` })
        .from(bookGenresTable)
        .where(and(eq(bookGenresTable.bookId, booksTable.id), eq(bookGenresTable.genreId, genreId))),
    ));
  }
  const where = and(...conditions);

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(where);

  const orderBy = (() => {
    const dir = sortDir === "asc" ? asc : desc;
    switch (sortBy) {
      case "title": return [dir(booksTable.title), dir(booksTable.id)];
      case "author": return [dir(booksTable.author), dir(booksTable.title), dir(booksTable.id)];
      default: return [dir(giftEditionsTable.createdAt), dir(giftEditionsTable.id)];
    }
  })();

  const rows = await db
    .select({
      bookId: booksTable.id,
      title: booksTable.title,
      author: booksTable.author,
      description: booksTable.description,
      coverVersion: booksTable.updatedAt,
      addedAt: giftEditionsTable.createdAt,
    })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(where)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset);

  const genresByBook = await loadEditionGenres(rows.map((row) => row.bookId));

  return {
    items: rows.map((row) => ({
      bookId: row.bookId,
      title: row.title,
      author: row.author ?? null,
      description: row.description ?? null,
      coverUrl: publicEditionCoverUrl(row.bookId, row.coverVersion),
      catalogUrl: catalogBookPath(row.bookId, row.title),
      addedAt: row.addedAt.toISOString(),
      genres: genresByBook.get(row.bookId) ?? [],
    })),
    total: countRow?.count ?? 0,
  };
}

export async function getPublicGiftEdition(bookId: number): Promise<(PublicGiftEditionDetails & { format: string }) | null> {
  const [row] = await db
    .select({
      bookId: booksTable.id,
      title: booksTable.title,
      author: booksTable.author,
      description: booksTable.description,
      format: booksTable.format,
      language: booksTable.language,
      publicationYear: booksTable.publicationYear,
      coverVersion: booksTable.updatedAt,
      addedAt: giftEditionsTable.createdAt,
    })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(and(eq(giftEditionsTable.bookId, bookId), publicEditionWhere()))
    .limit(1);

  if (!row) return null;
  const genresByBook = await loadEditionGenres([row.bookId]);
  const [stats] = await db
    .select({
      chapterCount: sql<number>`count(*)::int`,
      wordCount: sql<number>`coalesce(sum(${chaptersTable.wordCount}), 0)::int`,
    })
    .from(chaptersTable)
    .where(eq(chaptersTable.bookId, bookId));

  return {
    bookId: row.bookId,
    title: row.title,
    author: row.author ?? null,
    description: row.description ?? null,
    format: row.format,
    language: row.language ?? null,
    publicationYear: row.publicationYear ?? null,
    chapterCount: stats?.chapterCount ?? 0,
    wordCount: stats?.wordCount ?? 0,
    coverUrl: publicEditionCoverUrl(row.bookId, row.coverVersion),
    catalogUrl: catalogBookPath(row.bookId, row.title),
    addedAt: row.addedAt.toISOString(),
    genres: genresByBook.get(row.bookId) ?? [],
  };
}

/** Жанры, встречающиеся у опубликованных изданий (для фильтра каталога). */
export async function listPublicGiftGenres(): Promise<Array<{ id: number; name: string }>> {
  return db
    .selectDistinct({ id: genresTable.id, name: genresTable.name })
    .from(genresTable)
    .innerJoin(bookGenresTable, eq(bookGenresTable.genreId, genresTable.id))
    .innerJoin(giftEditionsTable, eq(giftEditionsTable.bookId, bookGenresTable.bookId))
    .innerJoin(booksTable, eq(booksTable.id, giftEditionsTable.bookId))
    .where(and(eq(genresTable.isActive, true), publicEditionWhere()))
    .orderBy(asc(genresTable.name));
}

/** Опубликованные издания для sitemap: [{bookId, title}]. */
export async function listPublicGiftEditionsForSitemap(): Promise<Array<{ bookId: number; title: string }>> {
  return db
    .select({ bookId: giftEditionsTable.bookId, title: booksTable.title })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(publicEditionWhere())
    .orderBy(desc(giftEditionsTable.createdAt), desc(giftEditionsTable.id));
}

export type PublicGiftChapterView = {
  index: number;
  title: string;
  htmlContent: string;
  chaptersCount: number;
};

/** Глава издания по порядковому индексу (для SSR-страницы главы). */
export async function getPublicGiftEditionChapterByIndex(bookId: number, chapterIndex: number): Promise<PublicGiftChapterView | null> {
  const [edition] = await db
    .select({ one: sql`1` })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .where(and(eq(giftEditionsTable.bookId, bookId), publicEditionWhere()))
    .limit(1);
  if (!edition) return null;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(chaptersTable)
    .where(eq(chaptersTable.bookId, bookId));

  const [chapter] = await db
    .select({ index: chaptersTable.index, title: chaptersTable.title, htmlContent: chaptersTable.htmlContent })
    .from(chaptersTable)
    .where(and(eq(chaptersTable.bookId, bookId), eq(chaptersTable.index, chapterIndex)));

  if (!chapter) return null;
  return {
    index: chapter.index,
    title: chapter.title,
    htmlContent: chapter.htmlContent ?? "",
    chaptersCount: countRow?.count ?? 0,
  };
}

/** Главы всех опубликованных изданий (для sitemap): [{bookId, title, chapterIndex}]. */
export async function listPublicGiftChapterEntries(): Promise<Array<{ bookId: number; title: string; chapterIndex: number }>> {
  return db
    .select({ bookId: giftEditionsTable.bookId, title: booksTable.title, chapterIndex: chaptersTable.index })
    .from(giftEditionsTable)
    .innerJoin(booksTable, eq(giftEditionsTable.bookId, booksTable.id))
    .innerJoin(chaptersTable, eq(chaptersTable.bookId, booksTable.id))
    .where(publicEditionWhere())
    .orderBy(asc(giftEditionsTable.createdAt), asc(chaptersTable.index));
}
