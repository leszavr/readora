// Слаг для публичных URL каталога: /catalog/:bookId-:slug.
// Кириллические слаги (стиль Википедии): читаемы для русскоязычной аудитории,
// Яндекс и Google индексируют их и показывают раскодированными в выдаче.
// Канонический URL строится из id + текущего названия; несовпадающий слаг
// редиректится 301 на канонический, поэтому переименование книги не ломает ссылки.

export function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "книга";
}

/** Канонический путь страницы книги (с исходной кириллицей, без кодирования). */
export function catalogBookPath(bookId: number, title: string): string {
  return `/catalog/${bookId}-${slugifyTitle(title)}`;
}

/** Разбирает «123-слаг» / «123» → 123; иначе null. */
export function parseCatalogBookIdParam(param: string): number | null {
  const match = /^(\d+)(?:-.*)?$/u.exec(param);
  if (!match) return null;
  const id = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
