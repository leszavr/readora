/**
 * Общий поиск Chromium для E2E-скриптов: ожидаемый playwright-core,
 * иначе новейший установленный в ~/.cache/ms-playwright.
 */
import { chromium } from "playwright-core";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export function findChromium(): string {
  const expected = chromium.executablePath();
  if (existsSync(expected)) return expected;

  const cacheDir = path.join(homedir(), ".cache", "ms-playwright");
  const candidates = existsSync(cacheDir)
    ? readdirSync(cacheDir)
        .filter((name) => /^chromium-\d+$/.test(name))
        .map((name) => path.join(cacheDir, name, "chrome-linux64", "chrome"))
        .filter((candidate) => existsSync(candidate))
    : [];
  const latest = candidates.sort(
    (a, b) =>
      Number.parseInt(b.match(/chromium-(\d+)/)?.[1] ?? "0", 10) -
      Number.parseInt(a.match(/chromium-(\d+)/)?.[1] ?? "0", 10),
  )[0];
  if (!latest) {
    throw new Error(`Chromium не найден: ${expected}. Выполните: npx playwright install chromium`);
  }
  return latest;
}
