export type CatalogGenre = {
  id: number;
  name: string;
};

export type CatalogEdition = {
  bookId: number;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string;
  catalogUrl: string;
  addedAt: string;
  genres: CatalogGenre[];
};

export type CatalogSortBy = "createdAt" | "title" | "author";
export type CatalogSortDir = "asc" | "desc";
export type CatalogGroupBy = "none" | "genre" | "author";
export type CatalogViewMode = "grid" | "list";

export type CatalogListData = {
  kind: "list";
  items: CatalogEdition[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  genreId: number | null;
  sortBy: CatalogSortBy;
  sortDir: CatalogSortDir;
  genres: CatalogGenre[];
};

export type CatalogBookData = {
  kind: "book";
  edition: {
    bookId: number;
    title: string;
    author: string | null;
    description: string | null;
    coverUrl: string;
    catalogUrl: string;
    format: string;
    language: string | null;
    publicationYear: number | null;
    chapterCount: number;
    wordCount: number;
    addedAt: string;
    genres: CatalogGenre[];
  };
};

export type CatalogChapterData = {
  kind: "chapter";
  edition: {
    bookId: number;
    title: string;
    author: string | null;
    coverUrl: string;
    catalogUrl: string;
  };
  chapter: {
    index: number;
    title: string;
    htmlContent: string;
  };
  chaptersCount: number;
};

export type CatalogData = CatalogListData | CatalogBookData | CatalogChapterData;
