import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Calendar, FileText, Globe, Layers, Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PublicDocumentShell } from "@/components/PublicDocumentShell";
import type { CatalogBookData } from "@/catalog-data";

function formatWordCount(wordCount: number): string | null {
  if (wordCount <= 0) return null;
  if (wordCount < 1000) return `${wordCount} слов`;
  return `≈${Math.round(wordCount / 1000)} тыс. слов`;
}

// Страница книги каталога по образцу страницы книги в библиотеке (/book/:id):
// обложка, бейджи метаданных, жанры, описание с модалом полного текста.
// Прогресс и редактирование недоступны — страница публичная и сессионно-нейтральна.
export function CatalogBookPage({ data }: Readonly<{ data: CatalogBookData }>) {
  const { edition } = data;
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [descriptionTruncated, setDescriptionTruncated] = useState(false);
  const descriptionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const description = descriptionRef.current;
    if (!description) {
      setDescriptionTruncated(false);
      return;
    }

    const measure = () => {
      setDescriptionTruncated(description.scrollHeight > description.clientHeight);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(description);
    return () => observer.disconnect();
  }, [edition.description]);

  const wordCountLabel = formatWordCount(edition.wordCount);

  return (
    <PublicDocumentShell>
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Back */}
        <a href="/catalog">
          <Button variant="ghost" size="sm" className="gap-2 mb-6 -ml-2">
            <ArrowLeft className="w-4 h-4" /> Назад в каталог
          </Button>
        </a>

        <div className="flex flex-col md:flex-row gap-8">
          {/* Cover */}
          <div className="md:w-56 shrink-0">
            <div className="aspect-[2/3] bg-muted rounded-xl overflow-hidden shadow-md">
              <img src={edition.coverUrl} alt={edition.title} className="w-full h-full object-cover" decoding="async" />
            </div>
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold leading-tight mb-1">{edition.title}</h1>

            {edition.author && (
              <p className="text-muted-foreground mb-4">{edition.author}</p>
            )}

            {/* Meta */}
            <div className="flex flex-wrap gap-3 mb-4">
              <Badge variant="outline" className="gap-1">
                <FileText className="w-3 h-3" />
                {edition.format?.toUpperCase()}
              </Badge>
              {edition.language && (
                <Badge variant="outline" className="gap-1">
                  <Globe className="w-3 h-3" />
                  {edition.language}
                </Badge>
              )}
              {edition.publicationYear && (
                <Badge variant="outline" className="gap-1">
                  <Calendar className="w-3 h-3" />
                  {edition.publicationYear}
                </Badge>
              )}
              {edition.chapterCount > 0 && (
                <Badge variant="outline" className="gap-1">
                  <Layers className="w-3 h-3" />
                  {edition.chapterCount} глав
                </Badge>
              )}
              {wordCountLabel && (
                <Badge variant="outline">{wordCountLabel}</Badge>
              )}
            </div>

            {/* Genres */}
            {edition.genres.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-4">
                {edition.genres.map((genre) => (
                  <Badge key={genre.id} className="gap-1 text-xs">
                    <Tag className="w-3 h-3" />{genre.name}
                  </Badge>
                ))}
              </div>
            )}

            {/* Description */}
            {edition.description && (
              <button
                ref={descriptionRef}
                type="button"
                disabled={!descriptionTruncated}
                onClick={() => setDescriptionOpen(true)}
                className="mb-4 line-clamp-4 text-left text-sm leading-relaxed text-muted-foreground disabled:cursor-default"
                title={descriptionTruncated ? "Открыть полное описание" : undefined}
              >
                {edition.description}
              </button>
            )}

            {/* Read: у зарегистрированных книга автоматически появится
                в библиотеке при открытии, гостю предложим сохранение
                при выходе из ридера */}
            <a href={`/reader/${edition.bookId}`}>
              <Button className="gap-2" size="lg">
                <BookOpen className="w-5 h-5" />
                Читать онлайн
              </Button>
            </a>
          </div>
        </div>
      </div>

      <Dialog open={descriptionOpen} onOpenChange={setDescriptionOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Описание</DialogTitle>
          </DialogHeader>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
            {edition.description}
          </p>
        </DialogContent>
      </Dialog>
    </PublicDocumentShell>
  );
}
