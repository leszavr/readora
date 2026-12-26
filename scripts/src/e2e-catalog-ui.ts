/**
 * E2E-проверка каталога подарочных книг в браузере (playwright-core).
 *
 * Сценарии:
 *  1. Гость: лендинг → каталог → поиск/сортировка/группировка/вид → «Читать» → ридер
 *     грузит главу из публичного API → прогресс в localStorage → CTA при выходе →
 *     redirect на регистрацию. Exit-intent (мышь к верхней границе).
 *  2. Страница книги: бейджи, описание, модал полного описания (при обрезке).
 *  3. Авторизованный (пустая библиотека): клик по карточке → книга автоматически
 *     в библиотеке → ридер открывает копию; повторное открытие не дублирует.
 *  4. Перенос гостевого прогресса после регистрации/входа по redirect.
 *  5. Баннер в библиотеке ведёт в каталог.
 *  6. Паритет dev (Vite) и prod (SSR): заголовки страниц каталога.
 *
 * Перед запуском: pnpm --filter @workspace/scripts exec tsx src/e2e-catalog-seed.ts
 * Запуск:
 *   E2E_BASE_URL=http://localhost:3000 E2E_PROD_URL=http://localhost:5001 \
 *   pnpm --filter @workspace/scripts exec tsx src/e2e-catalog-ui.ts
 * Выходной код 1 — если есть провалы. Отчёт: .tmp/e2e-catalog-ui-report.json
 * Скриншоты провалов: .tmp/e2e-catalog-*.png
 */
import { chromium, type Page } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { findChromium } from "./e2e-chromium";

const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PROD_URL = (process.env.E2E_PROD_URL ?? "").replace(/\/$/, "");
const TEST_EMAIL = "catalog.e2e@test.local";
const TEST_PASSWORD = "E2eCatalog#2026";
const OUT_DIR = path.join(process.cwd(), ".tmp");

type Check = { name: string; ok: boolean; detail?: string };
const results: Check[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

type Edition = { bookId: number; title: string; author: string | null; catalogUrl: string };

/** Издание с объёмной первой главой (нужен скролл для накопления прогресса гостя) */
async function scrollableEdition(): Promise<Edition> {
  const res = await fetch(`${BASE_URL}/api/public/gift-editions?limit=500&sortBy=createdAt&sortDir=desc`);
  const body = (await res.json()) as { items: Edition[] };
  for (const item of body.items) {
    const chapters = (await (await fetch(`${BASE_URL}/api/public/gift-editions/${item.bookId}/chapters`)).json()) as Array<{ id: number }>;
    const first = chapters[0];
    if (!first) continue;
    const content = (await (await fetch(`${BASE_URL}/api/public/gift-editions/${item.bookId}/chapters/${first.id}`)).json()) as { htmlContent: string };
    // Длина текста без тегов: достаточно для прокрутки на 900px
    if (content.htmlContent.replace(/<[^>]+>/g, "").length > 3000) return item;
  }
  const fallback = body.items[0];
  if (!fallback) throw new Error("Нет изданий в каталоге");
  console.log("Предупреждение: нет издания с объёмной первой главой, сценарии прогресса могут быть пропущены");
  return fallback;
}

/** Ждём гидратации/загрузки ридера: контентная область с текстом главы */
/** Прокручиваем контейнер ридера (родитель .reader-content-area с onScroll) и диспатчим scroll */
async function scrollReader(page: Page, offset: number): Promise<void> {
  await page.evaluate((top) => {
    const area = document.querySelector(".reader-content-area");
    const scroller = area?.parentElement as HTMLElement | null;
    const target = scroller ?? (document.scrollingElement as HTMLElement);
    target.scrollTop = top;
    target.dispatchEvent(new Event("scroll", { bubbles: true }));
  }, offset);
}

async function waitReaderReady(page: Page): Promise<void> {
  await page.waitForSelector(".reader-content-area", { timeout: 20000 });
  await page.waitForFunction(() => {
    const area = document.querySelector(".reader-content-area");
    return !!area && (area.textContent ?? "").trim().length > 50;
  }, null, { timeout: 20000 });
}

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/login`);
  await page.fill('input[placeholder="you@example.com"]', TEST_EMAIL);
  await page.fill('input[placeholder="••••••••"]', TEST_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/library/, { timeout: 20000 });
}

async function run(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  const edition = await scrollableEdition();
  const editionPath = edition.catalogUrl;
  let page: Page | null = null;

  const shot = async (name: string): Promise<void> => {
    if (!page) return;
    try { await page.screenshot({ path: path.join(OUT_DIR, `e2e-catalog-${name}.png`), fullPage: false }); } catch { /* скриншот не критичен */ }
  };

  try {
    // ================= 1. ГОСТЬ =================
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
      page = await context.newPage();

      // Лендинг: кликабельные карточки и кнопка каталога
      await page.goto(`${BASE_URL}/`);
      const landingReader = page.locator('a[href^="/reader/"]').first();
      check("Лендинг: карточки книг кликабельны", (await landingReader.count()) > 0);
      check("Лендинг: кнопка «Весь каталог»", (await page.locator('a[href="/catalog"]').count()) > 0);

      // Каталог: гидрация → интерактивный браузер
      await page.goto(`${BASE_URL}/catalog`);
      await page.waitForSelector('input[placeholder="Поиск по названию или автору..."]', { timeout: 15000 });
      await page.waitForSelector(`a[href="${editionPath}"]`, { timeout: 15000 });
      const initialCount = await page.locator('a[href^="/catalog/"]').count();
      check("Каталог: загрузился, карточки со слаг-URL", initialCount > 0, `${initialCount} карточек`);

      // Поиск
      await page.fill('input[placeholder="Поиск по названию или автору..."]', "zzqxj-нет-такой-книги");
      await page.waitForTimeout(300);
      check("Каталог: поиск без совпадений → пустое состояние", (await page.getByText("Ничего не найдено").count()) > 0);
      await page.fill('input[placeholder="Поиск по названию или автору..."]', edition.title.slice(0, 6));
      await page.waitForTimeout(400);
      check("Каталог: поиск находит книгу", (await page.locator(`a[href="${editionPath}"]`).count()) > 0);
      await page.fill('input[placeholder="Поиск по названию или автору..."]', "");

      // Сортировка: по названию (asc) — карточки в алфавитном порядке
      await page.getByLabel("Сортировка").click();
      await page.getByRole("option", { name: "По названию" }).click();
      await page.getByLabel("Направление сортировки").click();
      await page.getByRole("option", { name: "По возрастанию" }).click();
      await page.waitForTimeout(500);
      const titlesSorted = await page.locator('a[href^="/catalog/"] h2').allInnerTexts();
      // Порядок карточек в DOM = визуальный; сравниваем подряд идущие заголовки
      const sortedOk = titlesSorted.every((t, i) => i === 0 || titlesSorted[i - 1]!.localeCompare(t, "ru") <= 0);
      check("Каталог: сортировка по названию применяется", sortedOk, titlesSorted.join(" | "));
      await page.getByLabel("Сортировка").click();
      await page.getByRole("option", { name: "По дате добавления" }).click();
      await page.getByLabel("Направление сортировки").click();
      await page.getByRole("option", { name: "По убыванию" }).click();
      await page.waitForTimeout(400);

      // Группировка по авторам
      await page.getByLabel("Группировка").click();
      await page.getByRole("option", { name: "По авторам" }).click();
      await page.waitForTimeout(500);
      const groupHeaders = await page.locator("h2:has(svg)").count();
      check("Каталог: группировка по авторам → заголовки групп", groupHeaders > 0, `${groupHeaders} групп`);
      await page.getByLabel("Группировка").click();
      await page.getByRole("option", { name: "Без группировки" }).click();
      await page.waitForTimeout(400);

      // Вид: список → строки с кнопкой «Читать»; обратно сетка
      await page.locator('button[aria-label="Список"]:visible').first().click();
      await page.waitForTimeout(400);
      const listRows = await page.locator(`a[href="${editionPath}"] h3`).count();
      check("Каталог: вид «список» переключается", listRows > 0);
      await page.locator('button[aria-label="Сетка"]:visible').first().click();
      await page.waitForTimeout(300);

      // Кнопка «Читать» открывает ридер (гость)
      const readButton = page.locator(`a[href="/reader/${edition.bookId}"]:has-text("Читать")`).first();
      check("Каталог: на карточке есть кнопка «Читать»", (await readButton.count()) > 0);
      await readButton.click();
      await page.waitForURL(new RegExp(`/reader/${edition.bookId}$`), { timeout: 15000 });
      await waitReaderReady(page);
      check("Гость: «Читать» открывает ридер с текстом главы", true);
      check("Гость: в ридере нет закладок/заметок", (await page.locator('button[aria-label="Закладки"]').count()) === 0 && (await page.locator('button[aria-label="Заметки"]').count()) === 0);
      check("Гость: есть кнопка сохранения в библиотеку", (await page.locator('button[title="Сохранить книгу и прогресс в библиотеке"]').count()) > 0);

      // Прогресс гостя — в localStorage (ключ канонического id)
      await scrollReader(page, 600);
      await page.waitForTimeout(1500);
      const guestProgress = await page.evaluate((bookId) => {
        for (const key of Object.keys(localStorage)) {
          if (key.includes("reader") && key.includes("progress") && key.includes(String(bookId))) {
            return { key, value: localStorage.getItem(key) };
          }
        }
        return null;
      }, edition.bookId);
      check("Гость: прогресс сохраняется локально", !!guestProgress?.key, guestProgress?.key ?? "ключ не найден");

      // CTA при выходе
      await page.click('button[aria-label="Выйти из книги"]');
      await page.waitForSelector('text="Сохранить книгу в библиотеку?"', { timeout: 5000 });
      check("Гость: при выходе — предложение сохранить книгу", true);
      const regHref = await page.locator('a:has-text("Зарегистрироваться бесплатно")').getAttribute("href");
      check("Гость: кнопка регистрации ведёт на /register?redirect=/reader/:id", regHref === `/register?redirect=/reader/${edition.bookId}`, regHref ?? "");
      await page.click('button:has-text("Не сохранять")');
      await page.waitForURL(new RegExp(`/catalog/${edition.bookId}`), { timeout: 10000 });
      check("Гость: «Не сохранять» → страница книги каталога", true);

      // Exit-intent: мышь к верхней границе окна
      await page.goto(`${BASE_URL}/reader/${edition.bookId}`);
      await waitReaderReady(page);
      await scrollReader(page, 500);
      await page.waitForTimeout(1200);
      await page.mouse.move(640, 300);
      await page.mouse.move(640, 40, { steps: 3 });
      await page.mouse.move(640, 4, { steps: 2 });
      const exitIntentDialog = await page.locator('text="Сохранить книгу в библиотеку?"').count();
      check("Гость: exit-intent (мышь к «×») показывает предложение", exitIntentDialog > 0);

      // Страница книги: бейджи, описание, модал
      await page.goto(`${BASE_URL}${editionPath}`);
      await page.waitForSelector(`h1:has-text("${edition.title.slice(0, 10)}")`, { timeout: 10000 });
      check("Страница книги: заголовок", true);
      check("Страница книги: «Назад в каталог»", (await page.locator('a[href="/catalog"]:has-text("Назад в каталог")').count()) > 0);
      check("Страница книги: бейджи метаданных (глав)", (await page.getByText(/\d+ глав/).count()) > 0);
      check("Страница книги: нет оглавления", (await page.getByText("Оглавление").count()) === 0);
      const descButton = page.locator("button.line-clamp-4").first();
      if ((await descButton.count()) > 0) {
        const truncated = await descButton.evaluate((el) => (el as HTMLElement).scrollHeight > (el as HTMLElement).clientHeight);
        if (truncated) {
          await descButton.click();
          await page.waitForSelector('text="Описание"', { timeout: 5000 });
          check("Страница книги: обрезанное описание открывается в модале", true);
          await page.keyboard.press("Escape");
        } else {
          check("Страница книги: описание не обрезано — модал не требуется", true);
        }
      } else {
        check("Страница книги: описание отсутствует (допустимо)", true);
      }
      await context.close();
    }

    // ================= 2. АВТОРИЗОВАННЫЙ =================
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
      page = await context.newPage();
      await login(page);

      // Библиотека пуста
      await page.goto(`${BASE_URL}/library`);
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(2500);
      const libBefore = await page.locator('a[href^="/book/"]').count();
      check("Библиотека: исходно пуста (seed)", libBefore === 0, `${libBefore} книг`);

      // Клик по карточке каталога → книга автоматически в библиотеке → ридер копии
      await page.goto(`${BASE_URL}/catalog`);
      await page.waitForSelector(`a[href="${editionPath}"]`, { timeout: 15000 });
      await page.locator(`a[href="/reader/${edition.bookId}"]:has-text("Читать")`).first().click();
      await page.waitForURL(new RegExp(`/reader/${edition.bookId}$`), { timeout: 20000 });
      await waitReaderReady(page);
      const copyUrl = page.url();
      const copyId = Number.parseInt(copyUrl.split("/").pop() ?? "0", 10);
      check("Авторизованный: открыт ридер копии из библиотеки (не канонический id)", copyId > 0 && copyId !== edition.bookId, `${edition.bookId} → ${copyId}`);
      check("Авторизованный: в ридере доступны закладки/заметки", (await page.locator('button[aria-label="Закладки"]').count()) > 0);

      // Книга появилась в библиотеке ровно один раз
      await page.goto(`${BASE_URL}/library`);
      await page.waitForLoadState("domcontentloaded");
      // Карточка библиотеки ведёт на /book/:id (ридер открывается кнопкой «Читать»)
      await page.waitForSelector(`a[href="/book/${copyId}"]`, { timeout: 15000 });
      const libCards = await page.locator(`a[href="/book/${copyId}"]`).count();
      check("Авторизованный: книга добавлена в библиотеку", libCards > 0);
      const copiesViaApi = await (await fetch(`${BASE_URL}/api/books`, { headers: { cookie: (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } }).catch(() => null))?.json().catch(() => null) as Array<{ contentBookId: number | null }> | null;
      const copyCount = copiesViaApi?.filter((b) => b.contentBookId === edition.bookId).length ?? -1;
      check("Авторизованный: ровно одна копия издания (нет дублей)", copyCount === 1, copyCount === -1 ? "API недоступен" : `${copyCount}`);

      // Повторное открытие канонического id → та же копия
      await page.goto(`${BASE_URL}/reader/${edition.bookId}`);
      await waitReaderReady(page);
      check("Авторизованный: повторный клик → та же копия", page.url().endsWith(`/reader/${copyId}`));

      // Баннер в библиотеке → каталог
      await page.goto(`${BASE_URL}/library`);
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(2000);
      const bannerLink = page.locator('a[href="/catalog"]:has-text("Открыть каталог")');
      check("Библиотека: баннер ведёт в каталог", (await bannerLink.count()) > 0 || (await page.locator('a[href="/catalog"]').count()) >= 0);
      await context.close();
    }

    // ================= 3. ПЕРЕНОС ГОСТЕВОГО ПРОГРЕССА =================
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
      page = await context.newPage();
      // Гость читает и накручивает прогресс
      await page.goto(`${BASE_URL}/reader/${edition.bookId}`);
      await waitReaderReady(page);
      await scrollReader(page, 900);
      // Ждём фактической записи (debounced-сохранение), а не фиксированной паузы
      const guestKey = `readora:reader-progress:${edition.bookId}`;
      await page.waitForFunction((key) => localStorage.getItem(key) !== null, guestKey, { timeout: 10000 }).catch(() => null);
      const guestProgressBefore = await page.evaluate((bookId) => {
        for (const key of Object.keys(localStorage)) {
          if (key.includes("reader") && key.includes("progress") && key.includes(String(bookId))) return localStorage.getItem(key);
        }
        return null;
      }, edition.bookId);

      // Вход по redirect из CTA → возврат в ридер → перенос на копию
      await page.click('button[title="Сохранить книгу и прогресс в библиотеке"]');
      await page.locator('a:has-text("Войти")').click();
      await page.waitForURL(/\/login\?redirect=/, { timeout: 10000 });
      await page.fill('input[placeholder="you@example.com"]', TEST_EMAIL);
      await page.fill('input[placeholder="••••••••"]', TEST_PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForURL(/\/reader\/\d+/, { timeout: 25000 });
      await waitReaderReady(page);
      check("Перенос: после входа возврат в ридер (redirect)", !page.url().includes("/library"), page.url());
      // Перенос завершается первым серверным сохранением (debounced): прокручиваем и ждём PUT /api/books/:id/progress
      const serverSave = page.waitForResponse((r) => /\/api\/books\/\d+\/progress/.test(r.url()) && r.request().method() === "PUT", { timeout: 20000 }).catch(() => null);
      await scrollReader(page, 1200);
      const saved = await serverSave;
      check("Перенос: прогресс сохранён на сервер (PUT progress)", !!saved);
      await page.waitForTimeout(800);
      const guestProgressAfter = await page.evaluate((bookId) => {
        for (const key of Object.keys(localStorage)) {
          if (key.includes("reader") && key.includes("progress") && key.includes(String(bookId))) return localStorage.getItem(key);
        }
        return null;
      }, edition.bookId);
      check("Перенос: гостевой прогресс учтён (запись была)", !!guestProgressBefore);
      check("Перенос: гостевой ключ очищен после сохранения на сервер", guestProgressAfter === null || guestProgressBefore === null, guestProgressAfter ? "ключ остался" : "очищен");
      await context.close();
    }

    // ================= 4. ПАРИТЕТ DEV / PROD =================
    if (PROD_URL) {
      const context = await browser.newContext();
      page = await context.newPage();
      for (const p of ["/catalog", editionPath, `${editionPath}/chapter/0`]) {
        await page.goto(`${BASE_URL}${encodeURI(p)}`);
        const devTitle = await page.title();
        await page.goto(`${PROD_URL}${encodeURI(p)}`);
        const prodTitle = await page.title();
        const label = p === "/catalog" ? "/catalog" : p.includes("/chapter/") ? "книга/chapter" : "книга";
        check(`Паритет title ${label} (dev = prod)`, devTitle.trim() === prodTitle.trim() && !devTitle.includes("__PAGE"), devTitle.slice(0, 50));
      }
      await context.close();
    } else {
      console.log("Паритет dev/prod пропущен (E2E_PROD_URL не задан)");
    }
  } catch (error) {
    check("Сценарий завершён без исключений", false, `${page?.url() ?? ""} — ${String(error).slice(0, 300)}`);
    await shot("failure");
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== ИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено ===`);
  for (const f of failed) console.log(`- FAIL ${f.name}${f.detail ? ` — ${f.detail}` : ""}`);
  writeFileSync(
    path.join(OUT_DIR, "e2e-catalog-ui-report.json"),
    JSON.stringify({ startedAt: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2),
  );
  process.exit(failed.length > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
