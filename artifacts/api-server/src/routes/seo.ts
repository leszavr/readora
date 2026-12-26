import { Router } from "express";
import { getPublicBaseUrl } from "../lib/public-url";
import { listPublicGiftChapterEntries, listPublicGiftEditionsForSitemap } from "../lib/gift-editions-service";
import { catalogBookPath } from "../lib/slug";

const router = Router();

router.get("/robots.txt", (_req, res) => {
  const baseUrl = getPublicBaseUrl();
  res.type("text/plain").send(`User-agent: *\nDisallow: /api/\nSitemap: ${baseUrl}/sitemap.xml\n`);
});

const SITEMAP_TTL_MS = 10 * 60 * 1000;
let sitemapCache: string | null = null;
let sitemapExpiresAt = 0;

async function buildSitemap(): Promise<string> {
  const baseUrl = getPublicBaseUrl();
  const staticPaths = ["", "/about", "/changelog", "/terms", "/privacy", "/catalog"];
  const [editions, chapterEntries] = await Promise.all([
    listPublicGiftEditionsForSitemap().catch(() => [] as Array<{ bookId: number; title: string }>),
    listPublicGiftChapterEntries().catch(() => [] as Array<{ bookId: number; title: string; chapterIndex: number }>),
  ]);
  const urls = [
    ...staticPaths,
    ...editions.map((edition) => catalogBookPath(edition.bookId, edition.title)),
    ...chapterEntries.map((entry) => `${catalogBookPath(entry.bookId, entry.title)}/chapter/${entry.chapterIndex}`),
  ];
  // Кириллические слаги в sitemap должны быть percent-encoded (валидный URI).
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((path) => `<url><loc>${baseUrl}${path === "" ? "/" : encodeURI(path)}</loc></url>`).join("")}</urlset>`;
}

router.get("/sitemap.xml", async (_req, res) => {
  const now = Date.now();
  if (!sitemapCache || sitemapExpiresAt <= now) {
    sitemapCache = await buildSitemap();
    sitemapExpiresAt = now + SITEMAP_TTL_MS;
  }
  res.type("application/xml").send(sitemapCache);
});

export default router;
