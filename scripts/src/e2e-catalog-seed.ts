/**
 * E2E-подготовка к проверке каталога: тестовый пользователь с ПУСТОЙ библиотекой
 * (чтобы проверить автоматическое добавление книги из каталога при открытии).
 * Не трогает seed reader.e2e@test.local (заметки/закладки).
 *
 * Запуск: pnpm --filter @workspace/scripts exec tsx src/e2e-catalog-seed.ts
 * Идемпотентно: пересоздаёт пользователя (каскад чистит его данные).
 */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

const TEST_EMAIL = "catalog.e2e@test.local";
const TEST_USERNAME = "E2E Catalog";
const TEST_PASSWORD = "E2eCatalog#2026";

async function main(): Promise<void> {
  await db.delete(usersTable).where(eq(usersTable.email, TEST_EMAIL));
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12);
  const [user] = await db
    .insert(usersTable)
    .values({
      email: TEST_EMAIL,
      username: TEST_USERNAME,
      passwordHash,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      analyticsOptIn: true,
    })
    .returning();
  if (!user) throw new Error("Не удалось создать тестового пользователя");
  console.log(`Тестовый пользователь каталога: id=${user.id} email=${TEST_EMAIL} (библиотека пуста)`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
