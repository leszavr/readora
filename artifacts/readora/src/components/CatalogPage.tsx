import { useEffect, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CatalogBrowser, CatalogGridCard, catalogBrowserSeedFromListData } from "@/components/CatalogBrowser";
import { PublicDocumentShell } from "@/components/PublicDocumentShell";
import { CARD_GRID_CLASS } from "@/components/cardGrid";
import type { CatalogListData } from "@/catalog-data";

function buildCatalogUrl(params: { q?: string; genreId?: number | null; page?: number; sortBy?: string; sortDir?: string }): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.genreId != null) search.set("genre", String(params.genreId));
  if (params.sortBy && params.sortBy !== "createdAt") search.set("sortBy", params.sortBy);
  if (params.sortDir && params.sortDir !== "desc") search.set("sortDir", params.sortDir);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/catalog?${query}` : "/catalog";
}

// Статический вид каталога (SSR, работает без JS): форма поиска и ссылки пагинации.
function StaticCatalogView({ data }: Readonly<{ data: CatalogListData }>) {
  const { items, total, page, pageSize, q, genreId, sortBy, sortDir, genres } = data;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <PublicDocumentShell>
      <section className="max-w-6xl mx-auto px-4 py-10 md:py-14">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold mb-3">Каталог подарочных книг</h1>
          <p className="text-muted-foreground max-w-2xl">
            Произведения, перешедшие в общественное достояние — мировая классика, доступная каждому. Читайте прямо в браузере без регистрации или добавьте книгу в свою библиотеку, чтобы сохранить прогресс.
          </p>
        </div>

        <form action="/catalog" method="get" className="mb-8 flex flex-col gap-3 lg:flex-row" role="search">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Название или автор"
              aria-label="Поиск по каталогу"
              className="w-full h-10 rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <select
            name="genre"
            defaultValue={genreId ?? ""}
            aria-label="Жанр"
            className="h-10 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-48"
          >
            <option value="">Все жанры</option>
            {genres.map((genre) => (
              <option key={genre.id} value={genre.id}>{genre.name}</option>
            ))}
          </select>
          <select
            name="sortBy"
            defaultValue={sortBy}
            aria-label="Сортировка"
            className="h-10 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-48"
          >
            <option value="createdAt">По дате добавления</option>
            <option value="title">По названию</option>
            <option value="author">По автору</option>
          </select>
          <select
            name="sortDir"
            defaultValue={sortDir}
            aria-label="Направление сортировки"
            className="h-10 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-44"
          >
            <option value="desc">По убыванию</option>
            <option value="asc">По возрастанию</option>
          </select>
          <Button type="submit" size="default" className="h-10">Найти</Button>
        </form>

        {items.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-40" aria-hidden="true" />
            <p>Ничего не найдено{q ? ` по запросу «${q}»` : ""}</p>
          </div>
        ) : (
          <div className={CARD_GRID_CLASS}>
            {items.map((book) => (
              <CatalogGridCard key={book.bookId} edition={book} />
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <nav className="mt-10 flex items-center justify-center gap-2" aria-label="Страницы каталога">
            {page > 1 && (
              <Button variant="outline" size="icon" asChild>
                <a href={buildCatalogUrl({ q, genreId, page: page - 1, sortBy, sortDir })} aria-label="Предыдущая страница">
                  <ChevronLeft className="h-4 w-4" />
                </a>
              </Button>
            )}
            <span className="text-sm text-muted-foreground px-2">Страница {page} из {totalPages}</span>
            {page < totalPages && (
              <Button variant="outline" size="icon" asChild>
                <a href={buildCatalogUrl({ q, genreId, page: page + 1, sortBy, sortDir })} aria-label="Следующая страница">
                  <ChevronRight className="h-4 w-4" />
                </a>
              </Button>
            )}
          </nav>
        )}
      </section>
    </PublicDocumentShell>
  );
}

// SSR-разметка гидрируется без расхождений, после монтирования заменяется
// интерактивным каталогом (поиск/сортировка/группировка/вид как в библиотеке).
export function CatalogPage({ data }: Readonly<{ data: CatalogListData }>) {
  const [upgraded, setUpgraded] = useState(false);
  useEffect(() => setUpgraded(true), []);
  if (upgraded) return <CatalogBrowser seed={catalogBrowserSeedFromListData(data)} />;
  return <StaticCatalogView data={data} />;
}
