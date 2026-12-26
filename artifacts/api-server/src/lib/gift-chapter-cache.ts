// Оперативный LRU-кэш глав публичных подарочных изданий (контент + метаданные).
// Одна «горячая» книга при наплыве гостей читается из памяти, а не из БД.

const TTL_MS = 10 * 60 * 1000;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;

export type CachedGiftChapter = {
  id: number;
  bookId: number;
  index: number;
  title: string;
  htmlContent: string;
  wordCount: number | null;
};

type Entry = { chapter: CachedGiftChapter; bytes: number; expiresAt: number };

const entries = new Map<number, Entry>();
let totalBytes = 0;

function chapterBytes(chapter: CachedGiftChapter): number {
  // Длина строк в UTF-16 кодовых единицах — достаточная оценка для бюджета памяти.
  return (chapter.htmlContent.length + chapter.title.length) * 2 + 64;
}

export function getCachedGiftChapter(chapterId: number): CachedGiftChapter | null {
  const entry = entries.get(chapterId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(chapterId);
    totalBytes -= entry.bytes;
    return null;
  }
  // LRU: перекладываем в конец Map.
  entries.delete(chapterId);
  entries.set(chapterId, entry);
  return entry.chapter;
}

export function setCachedGiftChapter(chapter: CachedGiftChapter): void {
  const bytes = chapterBytes(chapter);
  if (bytes > MAX_TOTAL_BYTES) return;

  const existing = entries.get(chapter.id);
  if (existing) totalBytes -= existing.bytes;

  entries.set(chapter.id, { chapter, bytes, expiresAt: Date.now() + TTL_MS });
  totalBytes += bytes;

  // Выселение старейших записей за бюджетом.
  while (totalBytes > MAX_TOTAL_BYTES) {
    const oldest = entries.keys().next();
    if (oldest.done) break;
    const entry = entries.get(oldest.value);
    entries.delete(oldest.value);
    if (entry) totalBytes -= entry.bytes;
  }
}
