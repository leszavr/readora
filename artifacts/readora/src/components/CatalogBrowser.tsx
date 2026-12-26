import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listPublicGiftEditions, listPublicGiftGenres, type PublicGiftEdition } from "@workspace/api-client-react";
import { BookOpen, LayoutGrid, Layers, List, Loader2, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PublicDocumentShell } from "@/components/PublicDocumentShell";
import { CARD_GRID_CLASS } from "@/components/cardGrid";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import type {
  CatalogEdition,
  CatalogGenre,
  CatalogGroupBy,
  CatalogListData,
  CatalogSortBy,
  CatalogSortDir,
  CatalogViewMode,
} from "@/catalog-data";

const BROWSER_PAGE_LIMIT = 500;

type CatalogBrowserSeed = {
  items: CatalogEdition[];
  total: number;
  q: string;
  genreId: number | null;
  sortBy: CatalogSortBy;
  sortDir: CatalogSortDir;
  genres: CatalogGenre[];
};

function compareEditions(sortBy: CatalogSortBy, sortDir: CatalogSortDir) {
  const dir = sortDir === "asc" ? 1 : -1;
  return (a: CatalogEdition, b: CatalogEdition) => {
    switch (sortBy) {
      case "title":
        return a.title.localeCompare(b.title, "ru") * dir;
      case "author": {
        const aAuthor = a.author ?? "яя";
        const bAuthor = b.author ?? "яя";
        const byAuthor = aAuthor.localeCompare(bAuthor, "ru") * dir;
        return byAuthor !== 0 ? byAuthor : a.title.localeCompare(b.title, "ru") * dir;
      }
      default:
        return (Date.parse(a.addedAt) - Date.parse(b.addedAt)) * dir;
    }
  };
}

// Карточка каталога: клик по карточке — страница книги, кнопка «Читать» — ридер
// (паттерн карточки в библиотеке пользователя).
// Каталог — SSR-страница вне SPA-роутов приложения, поэтому переходы из карточек
// делаются обычными ссылками (полная загрузка), а не клиентской навигацией wouter.
export function CatalogGridCard({ edition }: Readonly<{ edition: CatalogEdition }>) {
  return (
    <div className="group h-full bg-card border border-border rounded-xl overflow-hidden hover:shadow-md hover:border-primary/30 transition-all cursor-pointer flex flex-col">
      <a href={edition.catalogUrl} className="block flex-1 flex flex-col">
        <div className="aspect-[3/4] shrink-0 bg-muted relative overflow-hidden">
          <img
            src={edition.coverUrl}
            alt={`Обложка: ${edition.title}`}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="p-3 pb-0 flex-1">
          <h2 className="font-semibold text-sm line-clamp-2 leading-tight">{edition.title}</h2>
          {edition.author && (
            <p className="text-xs text-muted-foreground line-clamp-1">{edition.author}</p>
          )}
        </div>
      </a>
      <div className="p-3 pt-2">
        <Button size="sm" className="h-8 w-full text-xs font-medium" asChild>
          <a href={`/reader/${edition.bookId}`} aria-label={`Читать: ${edition.title}`}>
            <BookOpen className="size-3.5" aria-hidden="true" />
            Читать
          </a>
        </Button>
      </div>
    </div>
  );
}

// Строка списка каталога: клик по строке — страница книги, кнопка «Читать» — ридер.
export function CatalogListRow({ edition }: Readonly<{ edition: CatalogEdition }>) {
  return (
    <div className="group flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-lg border bg-card transition-colors hover:border-primary/30">
      <a href={edition.catalogUrl} className="flex min-w-0 flex-1 items-center gap-3 md:gap-4 rounded-md">
        <div className="relative w-12 h-16 flex-shrink-0 rounded overflow-hidden bg-muted">
          <img src={edition.coverUrl} alt={`Обложка: ${edition.title}`} className="w-full h-full object-cover" loading="lazy" decoding="async" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-medium truncate">{edition.title}</h3>
          <p className="text-sm text-muted-foreground truncate">{edition.author ?? "Неизвестный автор"}</p>
          {edition.genres.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground truncate">{edition.genres.map((g) => g.name).join(" · ")}</p>
          )}
        </div>
      </a>
      <Button size="sm" className="shrink-0 gap-2" asChild>
        <a href={`/reader/${edition.bookId}`} aria-label={`Читать: ${edition.title}`}>
          <BookOpen className="size-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Читать</span>
        </a>
      </Button>
    </div>
  );
}

function CatalogItems({ editions, viewMode }: Readonly<{ editions: CatalogEdition[]; viewMode: CatalogViewMode }>) {
  if (viewMode === "list") {
    return (
      <div className="space-y-2">
        {editions.map((edition) => <CatalogListRow key={edition.bookId} edition={edition} />)}
      </div>
    );
  }
  return (
    <div className={CARD_GRID_CLASS}>
      {editions.map((edition) => <CatalogGridCard key={edition.bookId} edition={edition} />)}
    </div>
  );
}

function normalizeEdition(edition: PublicGiftEdition): CatalogEdition {
  return {
    bookId: edition.bookId,
    title: edition.title,
    author: edition.author ?? null,
    description: edition.description ?? null,
    coverUrl: edition.coverUrl,
    catalogUrl: edition.catalogUrl ?? `/catalog/${edition.bookId}`,
    addedAt: edition.addedAt ?? new Date(0).toISOString(),
    genres: edition.genres ?? [],
  };
}

// Интерактивный каталог: как фильтры в библиотеке пользователя — поиск, жанр,
// сортировка, группировка, вид сетка/список. Работает по полному списку изданий.
export function CatalogBrowser({ seed }: Readonly<{ seed: CatalogBrowserSeed }>) {
  const [search, setSearch] = useState(seed.q);
  const [genreFilter, setGenreFilter] = useLocalStorageState<string>("readora.catalog.genreFilter", seed.genreId !== null ? String(seed.genreId) : "all");
  const [sortBy, setSortBy] = useLocalStorageState<CatalogSortBy>("readora.catalog.sortBy", seed.sortBy);
  const [sortDir, setSortDir] = useLocalStorageState<CatalogSortDir>("readora.catalog.sortDir", seed.sortDir);
  const [groupBy, setGroupBy] = useLocalStorageState<CatalogGroupBy>("readora.catalog.groupBy", "none");
  const [viewMode, setViewMode] = useLocalStorageState<CatalogViewMode>("readora.catalog.viewMode", "grid");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const editionsQuery = useQuery({
    queryKey: ["catalog-browser"],
    queryFn: () => listPublicGiftEditions({ limit: BROWSER_PAGE_LIMIT, sortBy, sortDir }),
    initialData: { items: seed.items, total: seed.total },
    // Данные из SSR-разметки показываются сразу, но считаются устаревшими:
    // иначе глобальный staleTime блокирует загрузку полного списка.
    initialDataUpdatedAt: 0,
  });
  const genresQuery = useQuery({
    queryKey: ["catalog-genres"],
    queryFn: () => listPublicGiftGenres(),
    initialData: seed.genres,
    initialDataUpdatedAt: 0,
  });

  useEffect(() => {
    const desktopMedia = window.matchMedia("(min-width: 640px)");
    const closeOnDesktop = () => {
      if (desktopMedia.matches) setFiltersOpen(false);
    };
    closeOnDesktop();
    desktopMedia.addEventListener("change", closeOnDesktop);
    return () => desktopMedia.removeEventListener("change", closeOnDesktop);
  }, []);

  const allEditions = useMemo(
    () => (editionsQuery.data?.items ?? []).map(normalizeEdition),
    [editionsQuery.data],
  );
  const genres = genresQuery.data ?? [];
  // С initialData isLoading всегда false: пустой seed + идущая загрузка
  // должны показывать спиннер, а не «Ничего не найдено».
  const isLoading = editionsQuery.isFetching && allEditions.length === 0;

  const activeFilterCount = [
    genreFilter !== "all",
    sortBy !== "createdAt",
    sortDir !== "desc",
    groupBy !== "none",
  ].filter(Boolean).length;

  const resetFilters = () => {
    setGenreFilter("all");
    setSortBy("createdAt");
    setSortDir("desc");
    setGroupBy("none");
  };

  const visibleEditions = useMemo(() => {
    const query = search.trim().toLowerCase();
    const genreId = genreFilter !== "all" ? Number.parseInt(genreFilter, 10) : null;
    const filtered = allEditions.filter((edition) => {
      if (query && !`${edition.title} ${edition.author ?? ""}`.toLowerCase().includes(query)) return false;
      if (genreId !== null && !edition.genres.some((g) => g.id === genreId)) return false;
      return true;
    });
    return [...filtered].sort(compareEditions(sortBy, sortDir));
  }, [allEditions, search, genreFilter, sortBy, sortDir]);

  const grouped = useMemo(() => {
    if (groupBy === "none") return null;
    const groups = new Map<string, CatalogEdition[]>();
    for (const edition of visibleEditions) {
      if (groupBy === "author") {
        const key = edition.author ?? "Автор не указан";
        groups.set(key, [...(groups.get(key) ?? []), edition]);
      } else {
        const editionGenres = edition.genres.length > 0 ? edition.genres : [{ id: 0, name: "Без жанра" }];
        for (const genre of editionGenres) {
          groups.set(genre.name, [...(groups.get(genre.name) ?? []), edition]);
        }
      }
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "ru"));
  }, [groupBy, visibleEditions]);

  const renderFilterControls = (mobile = false) => (
    <>
      <Select value={genreFilter} onValueChange={setGenreFilter}>
        <SelectTrigger className={mobile ? "w-full" : "w-44"} aria-label="Жанр">
          <SelectValue placeholder="Жанр" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Все жанры</SelectItem>
          {genres.map((genre) => (
            <SelectItem key={genre.id} value={String(genre.id)}>{genre.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={sortBy} onValueChange={(v) => setSortBy(v as CatalogSortBy)}>
        <SelectTrigger className={mobile ? "w-full" : "w-44"} aria-label="Сортировка">
          <SlidersHorizontal className="w-3 h-3 mr-1" />
          <SelectValue placeholder="Сортировка" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="createdAt">По дате добавления</SelectItem>
          <SelectItem value="title">По названию</SelectItem>
          <SelectItem value="author">По автору</SelectItem>
        </SelectContent>
      </Select>

      <Select value={sortDir} onValueChange={(value) => setSortDir(value as CatalogSortDir)}>
        <SelectTrigger className={mobile ? "w-full" : "w-44"} aria-label="Направление сортировки">
          <SelectValue placeholder="Направление" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="asc">По возрастанию</SelectItem>
          <SelectItem value="desc">По убыванию</SelectItem>
        </SelectContent>
      </Select>

      <Select value={groupBy} onValueChange={(v) => setGroupBy(v as CatalogGroupBy)}>
        <SelectTrigger className={mobile ? "w-full" : "w-44"} aria-label="Группировка">
          <Layers className="w-3 h-3 mr-1" />
          <SelectValue placeholder="Группировка" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Без группировки</SelectItem>
          <SelectItem value="genre">По жанрам</SelectItem>
          <SelectItem value="author">По авторам</SelectItem>
        </SelectContent>
      </Select>
    </>
  );

  const viewToggle = (
    <div className="flex gap-1 border rounded-md p-1">
      <Button variant={viewMode === "grid" ? "secondary" : "ghost"} size="sm" onClick={() => setViewMode("grid")} className="h-8 w-8 p-0" aria-label="Сетка">
        <LayoutGrid className="w-4 h-4" />
      </Button>
      <Button variant={viewMode === "list" ? "secondary" : "ghost"} size="sm" onClick={() => setViewMode("list")} className="h-8 w-8 p-0" aria-label="Список">
        <List className="w-4 h-4" />
      </Button>
    </div>
  );

  return (
    <PublicDocumentShell>
      <section className="max-w-6xl mx-auto px-4 py-10 md:py-14">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold mb-3">Каталог подарочных книг</h1>
          <p className="text-muted-foreground max-w-2xl">
            Произведения, перешедшие в общественное достояние — мировая классика, доступная каждому. Читайте прямо в браузере без регистрации или добавьте книгу в свою библиотеку, чтобы сохранить прогресс.
          </p>
        </div>

        <div className="mb-6">
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Поиск по названию или автору..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="mt-3 flex items-center gap-2 sm:hidden">
            <Button type="button" variant="outline" size="sm" className="flex-1" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal className="w-4 h-4" />
              Фильтры{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </Button>
            {viewToggle}
          </div>

          <div className="mt-3 hidden flex-wrap gap-3 sm:flex">
            {renderFilterControls()}
            {viewToggle}
          </div>

          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetContent side="bottom" className="rounded-t-xl p-4">
              <SheetHeader className="pr-8 text-left">
                <SheetTitle>Фильтры</SheetTitle>
                <SheetDescription>Настройте отображение книг в каталоге.</SheetDescription>
              </SheetHeader>
              <div className="grid gap-3 py-4">
                {renderFilterControls(true)}
              </div>
              <SheetFooter className="gap-2 sm:flex-row">
                <Button type="button" variant="ghost" onClick={resetFilters} disabled={activeFilterCount === 0}>
                  Сбросить
                </Button>
                <SheetClose asChild>
                  <Button type="button">Готово</Button>
                </SheetClose>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin opacity-40" />
          </div>
        ) : visibleEditions.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-40" aria-hidden="true" />
            <p>Ничего не найдено{search.trim() ? ` по запросу «${search.trim()}»` : ""}</p>
          </div>
        ) : grouped ? (
          <div className="space-y-8">
            {grouped.map(([groupName, groupEditions]) => (
              <div key={groupName}>
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Layers className="w-5 h-5" />
                  {groupName}
                  <span className="text-sm text-muted-foreground font-normal">({groupEditions.length})</span>
                </h2>
                <CatalogItems editions={groupEditions} viewMode={viewMode} />
              </div>
            ))}
          </div>
        ) : (
          <CatalogItems editions={visibleEditions} viewMode={viewMode} />
        )}
      </section>
    </PublicDocumentShell>
  );
}

// Полные данные SSR-страницы для апгрейда в браузере.
export function catalogBrowserSeedFromListData(data: CatalogListData): CatalogBrowserSeed {
  return {
    items: data.items,
    total: data.total,
    q: data.q,
    genreId: data.genreId,
    sortBy: data.sortBy,
    sortDir: data.sortDir,
    genres: data.genres,
  };
}
