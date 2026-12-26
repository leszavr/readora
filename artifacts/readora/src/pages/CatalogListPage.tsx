import { CatalogBrowser } from "@/components/CatalogBrowser";
import type { CatalogSortBy, CatalogSortDir } from "@/catalog-data";

// SPA-версия каталога для dev-режима (Vite): интерактивный каталог
// с данными из публичного API; в проде /catalog рендерится на сервере.
export default function CatalogListPage() {
  const search = new URLSearchParams(window.location.search);
  const q = (search.get("q") ?? "").trim().slice(0, 100);
  const genreParam = Number.parseInt(search.get("genre") ?? "", 10);
  const genreId = Number.isSafeInteger(genreParam) && genreParam > 0 ? genreParam : null;
  const sortBy: CatalogSortBy = search.get("sortBy") === "title" || search.get("sortBy") === "author" ? search.get("sortBy") as CatalogSortBy : "createdAt";
  const sortDir: CatalogSortDir = search.get("sortDir") === "asc" ? "asc" : "desc";

  return (
    <CatalogBrowser
      seed={{ items: [], total: 0, q, genreId, sortBy, sortDir, genres: [] }}
    />
  );
}
