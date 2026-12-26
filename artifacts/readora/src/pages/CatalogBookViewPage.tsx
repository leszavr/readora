import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Loader2 } from "lucide-react";
import { getPublicGiftEdition } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { CatalogBookPage } from "@/components/CatalogBookPage";
import type { CatalogBookData } from "@/catalog-data";

// SPA-версия страницы книги каталога для dev-режима (Vite): в проде
// /catalog/:id рендерится на сервере, здесь данные приходят из публичного API.
export default function CatalogBookViewPage() {
  const [, params] = useRoute("/catalog/:id");
  const bookId = Number.parseInt(params?.id ?? "0", 10);
  const validId = Number.isSafeInteger(bookId) && bookId > 0;

  const editionQuery = useQuery({
    queryKey: ["public-gift-edition", validId ? bookId : 0],
    queryFn: () => getPublicGiftEdition(bookId),
    enabled: validId,
    retry: false,
  });

  if (!validId || editionQuery.error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-4 text-center">
        <BookOpen className="w-12 h-12 opacity-40" />
        <p className="text-muted-foreground">Книга не найдена</p>
        <Button variant="outline" asChild><a href="/catalog">В каталог подарочных книг</a></Button>
      </div>
    );
  }

  if (editionQuery.isLoading || !editionQuery.data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <Loader2 className="w-8 h-8 animate-spin opacity-40" />
      </div>
    );
  }

  const edition = editionQuery.data;
  const data: CatalogBookData = {
    kind: "book",
    edition: {
      bookId: edition.bookId,
      title: edition.title,
      author: edition.author ?? null,
      description: edition.description ?? null,
      coverUrl: edition.coverUrl,
      catalogUrl: edition.catalogUrl ?? `/catalog/${edition.bookId}`,
      format: edition.format ?? "",
      language: edition.language ?? null,
      publicationYear: edition.publicationYear ?? null,
      chapterCount: edition.chapterCount ?? 0,
      wordCount: edition.wordCount ?? 0,
      addedAt: edition.addedAt ?? new Date(0).toISOString(),
      genres: edition.genres ?? [],
    },
  };

  return <CatalogBookPage data={data} />;
}
