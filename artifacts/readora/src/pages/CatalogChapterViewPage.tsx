import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { getPublicGiftEdition, getPublicGiftEditionChapter, listPublicGiftEditionChapters } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { CatalogChapterPage } from "@/components/CatalogChapterPage";
import type { CatalogChapterData } from "@/catalog-data";

// SPA-версия страницы главы для dev-режима (Vite): в проде
// /catalog/:id/chapter/:index рендерится на сервере с полным текстом.
export default function CatalogChapterViewPage() {
  const [, params] = useRoute("/catalog/:id/chapter/:index");
  const bookId = Number.parseInt(params?.id ?? "0", 10);
  const chapterIndex = Number.parseInt(params?.index ?? "-1", 10);
  const valid = Number.isSafeInteger(bookId) && bookId > 0 && Number.isSafeInteger(chapterIndex) && chapterIndex >= 0;

  const editionQuery = useQuery({
    queryKey: ["public-gift-edition", valid ? bookId : 0],
    queryFn: () => getPublicGiftEdition(bookId),
    enabled: valid,
    retry: false,
  });
  const chaptersQuery = useQuery({
    queryKey: ["public-gift-chapters", valid ? bookId : 0],
    queryFn: () => listPublicGiftEditionChapters(bookId),
    enabled: valid,
  });
  const chapterId = chaptersQuery.data?.find((chapter) => chapter.index === chapterIndex)?.id ?? 0;
  const chapterQuery = useQuery({
    queryKey: ["public-gift-chapter", valid ? bookId : 0, chapterId],
    queryFn: () => getPublicGiftEditionChapter(bookId, chapterId),
    enabled: valid && chapterId > 0,
    retry: false,
  });

  if (!valid || editionQuery.error || (chapterQuery.error && chapterId > 0)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-4 text-center">
        <BookOpen className="w-12 h-12 opacity-40" />
        <p className="text-muted-foreground">Глава не найдена</p>
        <Button variant="outline" asChild><a href="/catalog">В каталог подарочных книг</a></Button>
      </div>
    );
  }

  if (editionQuery.isLoading || !editionQuery.data || chaptersQuery.isLoading || chapterId === 0 || !chapterQuery.data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <Loader2 className="w-8 h-8 animate-spin opacity-40" />
      </div>
    );
  }

  const edition = editionQuery.data;
  const data: CatalogChapterData = {
    kind: "chapter",
    edition: {
      bookId: edition.bookId,
      title: edition.title,
      author: edition.author ?? null,
      coverUrl: edition.coverUrl,
      catalogUrl: edition.catalogUrl ?? `/catalog/${edition.bookId}`,
    },
    chapter: {
      index: chapterIndex,
      title: chapterQuery.data.title,
      htmlContent: chapterQuery.data.htmlContent ?? "",
    },
    chaptersCount: chaptersQuery.data?.length ?? chapterIndex + 1,
  };

  return <CatalogChapterPage data={data} />;
}
