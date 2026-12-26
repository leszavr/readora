#!/usr/bin/env node
/**
 * Генерирует docs/changelog.md — Markdown-зеркало полного журнала docs/changelog.html.
 * HTML остаётся первоисточником (самодостаточная страница для браузера),
 * Markdown нужен для чтения в документации, на GitHub и в ревью.
 *
 * Запуск после каждого изменения docs/changelog.html:
 *   node scripts/changelog-to-md.mjs
 * Выходной код 1 — если HTML не удалось разобрать.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(repoRoot, "docs", "changelog.html");
const mdPath = path.join(repoRoot, "docs", "changelog.md");

const html = readFileSync(htmlPath, "utf8");

function decodeEntities(text) {
  const named = {
    "&nbsp;": " ", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…", "&laquo;": "«", "&raquo;": "»",
    "&ldquo;": "“", "&rdquo;": "”", "&lsquo;": "‘", "&rsquo;": "’", "&amp;": "&", "&lt;": "<",
    "&gt;": ">", "&quot;": '"', "&apos;": "'",
  };
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&[a-zA-Z]+;/g, (ent) => named[ent] ?? ent);
}

/** Инлайн-разметку (b/strong/code/a) приводим к Markdown, теги убираем */
function inlineMarkdown(raw) {
  let text = raw
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/g, "**$2**")
    .replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1>/g, "_$2_")
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/g, "`$1`")
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, "[$2]($1)")
    .replace(/<br\s*\/?>/g, "  \n")
    .replace(/<[^>]+>/g, "");
  text = decodeEntities(text);
  return text.replace(/\s+/g, " ").trim();
}

function sectionTitle(raw) {
  // <p class="section-title">Текст <span class="tag server">сервер</span></p>
  const tags = [...raw.matchAll(/<span class="tag[^"]*">\s*([^<]+?)\s*<\/span>/g)].map((m) => m[1]);
  let title = raw.replace(/<span class="tag[^"]*">[\s\S]*?<\/span>/g, "");
  title = inlineMarkdown(title);
  return { title, tags };
}

function entryTags(raw) {
  // Теги в заголовке записи (<p class="title">…<span class="tag admin">админ</span></p>)
  return [...raw.matchAll(/<span class="tag[^"]*">\s*([^<]+?)\s*<\/span>/g)].map((m) => m[1].trim());
}

function ulToMarkdown(ulHtml, indent = "") {
  const items = [...ulHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  return items.map((item) => {
    // Тег внутри <li> (как в записи запуска: <li><span class="tag admin">админ</span> Текст)
    const leadTag = item.match(/^\s*<span class="tag[^"]*">\s*([^<]+?)\s*<\/span>\s*/);
    const body = leadTag ? item.replace(leadTag[0], "") : item;
    const prefix = leadTag ? `**[${leadTag[1].trim()}]** ` : "";
    return `${indent}- ${prefix}${inlineMarkdown(body)}`;
  });
}

// --- Разбор записей -------------------------------------------------------
// Обычная запись: <details class="entry entry-group( milestone)?"><summary><div><p class="date">…</p><p class="title">…</p></div></summary><div class="group-body"><ul class="feat">…</ul></div></details>
// Сводная за день: та же обёртка, но внутри group-body — <div class="group-section"><p class="section-title">…</p><ul class="feat">…</ul></div>…
const entryRe = /<details class="entry entry-group( milestone)?">\s*<summary>\s*<div>\s*<p class="date">([\s\S]*?)<\/p>\s*<p class="title">([\s\S]*?)<\/p>\s*<\/div>\s*<\/summary>\s*<div class="group-body">([\s\S]*?)<\/div>\s*<\/details>/g;

const entries = [];
let match;
while ((match = entryRe.exec(html)) !== null) {
  const [, milestone, dateRaw, titleRaw, body] = match;
  const sections = [];
  const sectionRe = /<div class="group-section">\s*<p class="section-title">([\s\S]*?)<\/p>\s*<ul class="feat">([\s\S]*?)<\/ul>\s*<\/div>/g;
  let sec;
  while ((sec = sectionRe.exec(body)) !== null) {
    sections.push({ ...sectionTitle(sec[1]), items: ulToMarkdown(sec[2]) });
  }
  if (sections.length === 0) {
    // Обычная запись: один <ul class="feat"> с тегами в заголовке
    const ul = body.match(/<ul class="feat">([\s\S]*?)<\/ul>/);
    if (!ul) throw new Error(`Не найден список изменений в записи «${inlineMarkdown(titleRaw)}»`);
    sections.push({ title: "", tags: entryTags(titleRaw), items: ulToMarkdown(ul[1]) });
  }
  const tagsInTitle = /<span class="tag[^"]*">[\s\S]*?<\/span>/g;
  entries.push({
    date: decodeEntities(dateRaw).trim(),
    title: inlineMarkdown(titleRaw.replace(tagsInTitle, "")),
    tags: entryTags(titleRaw),
    milestone: !!milestone,
    sections,
  });
}

if (entries.length === 0) throw new Error("Записи не найдены — формат docs/changelog.html изменился");

const badge = (tag) => (tag === "админ" ? "`админ`" : tag === "сервер" ? "`сервер`" : `\`${tag}\``);

const lines = [
  "# Полный changelog Readora",
  "",
  "Markdown-зеркало [`docs/changelog.html`](./changelog.html) — полный журнал изменений платформы: пользовательские, админские, серверные, инфраструктурные и security-изменения, включая миграции БД.",
  "",
  "Первоисточник — `docs/changelog.html` (ведётся вручную). Этот файл генерируется командой `node scripts/changelog-to-md.mjs` и не редактируется напрямую.",
  "",
  "Обозначения: `админ` — изменения в админ-панели, `сервер` — серверные, инфраструктурные и security-изменения; без пометки — пользовательские.",
  "",
  "---",
  "",
];

let currentDate = "";
for (const entry of entries) {
  if (entry.date !== currentDate) {
    currentDate = entry.date;
    lines.push(`## ${entry.date}`, "");
  }
  const tags = entry.tags.length > 0 ? ` ${entry.tags.map(badge).join(" ")}` : "";
  lines.push(`### ${entry.title}${entry.milestone ? " ⭐" : ""}${tags}`, "");
  for (const section of entry.sections) {
    if (section.title) {
      const sectionTags = section.tags.length > 0 ? ` ${section.tags.map(badge).join(" ")}` : "";
      lines.push(`**${section.title}**${sectionTags}`, "");
    }
    lines.push(...section.items, "");
  }
}

lines.push(
  "---",
  "",
  "Хронология ведётся с 2 июня 2026 года. Пользовательская лента «Changelog» в приложении остаётся отдельным каналом (release-оповещения) и не заменяет этот журнал.",
  "",
);

writeFileSync(mdPath, lines.join("\n"));
console.log(`docs/changelog.md: записей ${entries.length}, строк ${lines.length}`);
