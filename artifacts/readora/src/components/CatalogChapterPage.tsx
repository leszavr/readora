import { BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicDocumentShell } from "@/components/PublicDocumentShell";
import type { CatalogChapterData } from "@/catalog-data";

// Статическая SSR-страница главы с полным текстом (SEO-поверхность).
// В браузере заменяется SPA-версией (App-роут /catalog/:id/chapter/:index).
export function CatalogChapterPage({ data }: Readonly<{ data: CatalogChapterData }>) {
  const { edition, chapter, chaptersCount } = data;
  const hasPrev = chapter.index > 0;
  const hasNext = chapter.index < chaptersCount - 1;

  return (
    <PublicDocumentShell>
      <section className="max-w-3xl mx-auto px-4 py-10 md:py-14">
        <a href={edition.catalogUrl} className="text-sm text-muted-foreground hover:text-foreground mb-8 inline-block">&larr; {edition.title}</a>

        <article>
          <header className="mb-8">
            <p className="text-sm text-muted-foreground mb-2">
              {edition.author && <>{edition.author} · </>}
              Глава {chapter.index + 1} из {chaptersCount}
            </p>
            <h1 className="text-2xl md:text-3xl font-bold">{chapter.title}</h1>
          </header>

          <div
            className="prose prose-base sm:prose-lg max-w-none break-words"
            dangerouslySetInnerHTML={{ __html: chapter.htmlContent }}
          />

          <nav className="mt-12 flex items-center justify-between gap-3 border-t border-border pt-6" aria-label="Навигация по главам">
            {hasPrev ? (
              <Button variant="outline" size="sm" className="gap-2" asChild>
                <a href={`${edition.catalogUrl}/chapter/${chapter.index - 1}`}>
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Предыдущая глава</span>
                  <span className="sm:hidden">Назад</span>
                </a>
              </Button>
            ) : <span />}
            <Button size="sm" className="gap-2" asChild>
              <a href={`/reader/${edition.bookId}`}><BookOpen className="w-4 h-4" /> Читать в ридере</a>
            </Button>
            {hasNext ? (
              <Button variant="outline" size="sm" className="gap-2" asChild>
                <a href={`${edition.catalogUrl}/chapter/${chapter.index + 1}`}>
                  <span className="hidden sm:inline">Следующая глава</span>
                  <span className="sm:hidden">Вперёд</span>
                  <ChevronRight className="w-4 h-4" />
                </a>
              </Button>
            ) : <span />}
          </nav>
        </article>
      </section>
    </PublicDocumentShell>
  );
}
