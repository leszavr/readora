import { renderToString } from "react-dom/server";
import { Router as WouterRouter } from "wouter";
import { AboutPage, aboutFaqItems } from "@/components/AboutPage";
import { AppProviders } from "@/components/AppProviders";
import { FeedbackPrompt } from "@/components/FeedbackPrompt";
import { LandingPage } from "@/components/LandingPage";
import { LegalDocumentPage, type LegalDocumentKind } from "@/components/LegalDocumentPage";
import { PublicDocumentShell } from "@/components/PublicDocumentShell";
import { ChangelogSsrContent } from "@/components/ChangelogContent";
import { CatalogPage } from "@/components/CatalogPage";
import { CatalogBookPage } from "@/components/CatalogBookPage";
import { CatalogChapterPage } from "@/components/CatalogChapterPage";
import type { LandingData } from "@/landing-data";
import type { CatalogBookData, CatalogChapterData, CatalogListData } from "@/catalog-data";

const homePageMetadata = {
  title: "Readora — личная библиотека книг FB2, EPUB, MOBI, CBZ и других форматов в браузере",
  description: "Readora — личная библиотека книг FB2 (в том числе fb2.zip/fbz), EPUB, MOBI, CBZ, TXT, MD и HTML в браузере. Настраиваемый ридер, автосохранение прогресса и синхронизация между устройствами. Бесплатно, без рекламы.",
  path: "/",
};

const aboutPageMetadata = {
  title: "О Readora.ru — независимая личная веб-библиотека FB2, EPUB, MOBI, CBZ и других форматов",
  description: "Readora.ru — самостоятельный веб-сервис для личной библиотеки и чтения FB2 (в том числе fb2.zip/fbz), EPUB, MOBI, CBZ, TXT, MD и HTML. Без платных подписок, рекламы и платёжных данных.",
  path: "/about",
};

const legalPageMetadata = {
  terms: {
    title: "Правила пользования Readora",
    description: "Правила пользования личной веб-библиотекой Readora.",
    path: "/terms",
  },
  privacy: {
    title: "Политика конфиденциальности Readora",
    description: "Политика обработки персональных данных пользователей Readora.",
    path: "/privacy",
  },
} as const;

const changelogPageMetadata = {
  title: "Changelog Readora — история обновлений платформы",
  description: "История обновлений Readora: новые функции, улучшения читалки и библиотеки, исправления.",
  path: "/changelog",
};

const catalogPageMetadata = {
  title: "Каталог подарочных книг — мировая классика в общественном достоянии",
  description: "Каталог произведений, перешедших в общественное достояние: мировая классика, доступная для чтения онлайн без регистрации. Читайте в браузере или сохраните книгу в свою библиотеку.",
  path: "/catalog",
};

export type ChangelogEntry = {
  id: number;
  severity: "info" | "warning";
  color: "yellow" | "green" | "blue" | "pink" | "purple";
  title: string;
  body: string;
  publishedAt: string;
};

type HomeDocumentInput = {
  template: string;
  publicBaseUrl: string;
  popularBooks: LandingData["popularBooks"];
  maintenanceStatus: LandingData["maintenanceStatus"];
  registrationStatus: LandingData["registrationStatus"];
};

type PageMetadata = typeof homePageMetadata | typeof aboutPageMetadata | typeof changelogPageMetadata | typeof catalogPageMetadata | (typeof legalPageMetadata)[LegalDocumentKind] | {
  title: string;
  description: string;
  path: string;
};

function serializeJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function renderJsonLd(data: unknown): string {
  return `<script type="application/ld+json">${serializeJson(data)}</script>`;
}

function renderTemplate(template: string, publicBaseUrl: string, metadata: PageMetadata, structuredData = ""): string {
  const canonicalUrl = `${publicBaseUrl}${metadata.path === "/" ? "/" : metadata.path}`;
  return template
    .replaceAll("__PUBLIC_BASE_URL__", publicBaseUrl)
    .replaceAll("__PAGE_TITLE__", metadata.title)
    .replaceAll("__PAGE_DESCRIPTION__", metadata.description)
    .replaceAll("__CANONICAL_URL__", canonicalUrl)
    .replace("<!--page-structured-data-->", structuredData);
}

function renderDocument(template: string, publicBaseUrl: string, metadata: PageMetadata, page: React.ReactNode, data = "", structuredData = ""): string {
  return renderTemplate(template, publicBaseUrl, metadata, structuredData)
    .replace("<!--app-html-->", renderToString(
      <AppProviders>
        <WouterRouter ssrPath={metadata.path}>
          <FeedbackPrompt />
          {page}
        </WouterRouter>
      </AppProviders>,
    ))
    .replace("<!--landing-data-->", data);
}

export function renderHomeDocument({ template, publicBaseUrl, popularBooks, maintenanceStatus, registrationStatus }: HomeDocumentInput): string {
  const data = { popularBooks, maintenanceStatus, registrationStatus };
  return renderDocument(template, publicBaseUrl, homePageMetadata, <LandingPage popularBooks={popularBooks} maintenanceStatus={maintenanceStatus} registrationStatus={registrationStatus} />, `<script id="landing-data" type="application/json">${serializeJson(data)}</script>`);
}

export function renderAboutDocument({ template, publicBaseUrl }: Omit<HomeDocumentInput, "popularBooks">): string {
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: aboutFaqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: typeof item.answer === "string" ? item.answer : "Да. Readora распространяется как open-source проект — исходный код доступен в репозитории на GitHub (https://github.com/leszavr/readora).",
      },
    })),
  };
  return renderDocument(template, publicBaseUrl, aboutPageMetadata, <AboutPage />, "", renderJsonLd(faqSchema));
}

export function renderLegalDocument({ template, publicBaseUrl, kind }: Omit<HomeDocumentInput, "popularBooks"> & { kind: LegalDocumentKind }): string {
  return renderDocument(template, publicBaseUrl, legalPageMetadata[kind], <LegalDocumentPage kind={kind} />);
}

export function renderChangelogDocument({ template, publicBaseUrl, items }: Omit<HomeDocumentInput, "popularBooks"> & { items: ChangelogEntry[] }): string {
  const data = { items };
  return renderDocument(
    template,
    publicBaseUrl,
    changelogPageMetadata,
    <PublicDocumentShell>
      <ChangelogSsrContent items={items} />
    </PublicDocumentShell>,
    `<script id="changelog-data" type="application/json">${serializeJson(data)}</script>`,
  );
}

export function renderCatalogDocument({ template, publicBaseUrl, data }: { template: string; publicBaseUrl: string; data: CatalogListData }): string {
  return renderDocument(
    template,
    publicBaseUrl,
    catalogPageMetadata,
    <CatalogPage data={data} />,
    `<script id="catalog-data" type="application/json">${serializeJson(data)}</script>`,
  );
}

export function renderCatalogBookDocument({ template, publicBaseUrl, data }: { template: string; publicBaseUrl: string; data: CatalogBookData }): string {
  const { edition } = data;
  const metadata = {
    title: `${edition.title}${edition.author ? ` — ${edition.author}` : ""} — читать онлайн бесплатно | Readora`,
    description: edition.description
      ? `${edition.description.slice(0, 300)} Читайте онлайн бесплатно в ридере Readora.`
      : `${edition.title}${edition.author ? ` — ${edition.author}` : ""} — произведение из общественного достояния. Читайте онлайн бесплатно в ридере Readora.`,
    path: edition.catalogUrl,
  };
  const bookSchema = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: edition.title,
    ...(edition.author ? { author: { "@type": "Person", name: edition.author } } : {}),
    bookFormat: "https://schema.org/EBook",
    url: `${publicBaseUrl}${edition.catalogUrl}`,
    isAccessibleForFree: true,
  };
  return renderDocument(
    template,
    publicBaseUrl,
    metadata,
    <CatalogBookPage data={data} />,
    `<script id="catalog-data" type="application/json">${serializeJson(data)}</script>`,
    renderJsonLd(bookSchema),
  );
}

export function renderCatalogChapterDocument({ template, publicBaseUrl, data }: { template: string; publicBaseUrl: string; data: CatalogChapterData }): string {
  const { edition, chapter, chaptersCount } = data;
  const metadata = {
    title: `${chapter.title} — ${edition.title}${edition.author ? ` — ${edition.author}` : ""} — читать онлайн | Readora`,
    description: `${chapter.title} — глава ${chapter.index + 1} из ${chaptersCount} книги «${edition.title}»${edition.author ? ` (${edition.author})` : ""}. Читайте онлайн бесплатно в ридере Readora.`,
    path: `${edition.catalogUrl}/chapter/${chapter.index}`,
  };
  // Гидрация не нужна: в браузере страницу заменяет SPA-версия (App-роут),
  // SSR-разметка остаётся для поисковиков и пользователей без JS.
  return renderDocument(
    template,
    publicBaseUrl,
    metadata,
    <CatalogChapterPage data={data} />,
    "",
  );
}

export function renderPrivateSpaDocument({ template, publicBaseUrl }: Omit<HomeDocumentInput, "popularBooks">): string {
  return renderTemplate(template, publicBaseUrl, homePageMetadata)
    .replace("<!--app-html-->", "")
    .replace("<!--landing-data-->", "");
}
