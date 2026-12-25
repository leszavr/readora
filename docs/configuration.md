# Readora — конфигурация и развёртывание

## Переменные окружения

### Обязательные

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | Подключение PostgreSQL 16 |
| `SESSION_SECRET` | Секрет cookie-сессий (обязателен в production) |
| `UPLOADS_DIR` | Каталог файлового хранилища книг (default `./uploads`) |

### Основные

| Переменная | Default | Назначение |
|---|---|---|
| `PORT` | 8080 | Порт API |
| `APP_ORIGIN` | — | CORS-origin фронтенда; база ссылок в письмах и OAuth-redirect |
| `APP_BASE_URL` | — | База URL email-сервиса |
| `PUBLIC_BASE_URL` | `APP_ORIGIN` | Публичные SEO-URL (robots/sitemap) |
| `LOG_LEVEL` | info | Уровень pino-логов |
| `NODE_ENV` | — | development/production |

### Интеграции

| Переменная | Назначение |
|---|---|
| `YANDEX_CLIENT_ID` / `YANDEX_CLIENT_SECRET` | Yandex OAuth: вход + Яндекс.Диск (scope `cloud_api:disk.read`) |
| `YANDEX_METRIKA_TOKEN` / `METRIKA_COUNTER_ID` | API Яндекс Метрики: только чтение счётчика (`metrika:read`) |
| `VK_CLIENT_ID` / `VK_CLIENT_SERVICE_TOKEN` | VK ID OAuth |
| `EXTERNAL_STORAGE_ENCRYPTION_KEY` | 64 hex-символа, AES-256-GCM для кредов внешних хранилищ |
| `ADMIN_EMAIL` / `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Одноразовый запуск `create-superadmin` |
| `E2E_BASE_URL` | Цель e2e-прогонов (scripts) |

### Планировщики (вкл/выкл)

| Переменная | Default | Управляет |
|---|---|---|
| `ANALYTICS_ROLLUP_ENABLED` | true | rollup аналитики (каждые 15 мин) |
| `UNVERIFIED_ACCOUNTS_CLEANUP_ENABLED` | true | напоминания/удаление неподтверждённых (03:00 UTC) |
| `ACCOUNT_DELETION_PURGE_ENABLED` | true | очистка удалённых аккаунтов (04:00 UTC) |

## Локальная разработка

```bash
pnpm install
pnpm run db:migrate            # применить миграции
pnpm run dev:server            # Express API
pnpm run dev:client            # Vite (PORT=3000)
pnpm run typecheck             # все пакеты
pnpm --filter @workspace/api-server test   # node:test
```

Суперадмин: `pnpm --filter @workspace/scripts start:create-superadmin` (или env-переменные выше).

## Production (Docker/CapRover)

- Образ собирается из `Dockerfile` (Node 24+, pnpm deploy, workspace-сборка); фронтенд собирается Vite и раздаётся Express из `client`.
- Миграции применяются командой `pnpm run db:migrate` в процессе деплоя — **не** из application startup.
- После выката — health-check `GET /healthz`.
- Один контейнер: приложение, клиентская статика, планировщики. PostgreSQL — внешний.

## Настройки приложения (app_settings, через админку)

Режим обслуживания (включение массово завершает сессии пользователей), разрешение регистрации, SMTP (хост/порт/учётка/from, тест письма, сохранённые письма), квоты библиотек (default и границы), лимит размера файла книги, бюджеты кэша внешних хранилищ (общий/per-user).

## Мониторинг

- `GET /healthz` — liveness.
- Админка → Обзор: метрики сервера (CPU/RAM/диск/uptime, автообновление 30с), пользователи онлайн (15с), статистика платформы.
- Логи: pino (`LOG_LEVEL`); секреты, содержимое книг и приватные метаданные в логи не пишутся.

### Необязательный GlitchTip в CapRover

Интеграция включается переменными окружения Readora. Для обычной установки GlitchTip не требуется.

На сервере с 2 vCPU, 4 ГБ RAM и диском 40 ГБ стартовые лимиты для GlitchTip и его БД суммарно составляют 1152 МБ RAM. После запуска проверьте RAM, CPU и свободное место во время обычной работы и сборки Readora. Для сравнения снимите показатели до подключения GlitchTip.

1. Создайте отдельное приложение PostgreSQL 16 с постоянным томом `/var/lib/postgresql/data`, отдельной БД и паролем. Задайте параметр запуска `-c max_locks_per_transaction=512`. Не публикуйте порт БД. Начальный лимит памяти 384 МБ.
2. Создайте приложение из закреплённого образа `glitchtip/glitchtip:6.2.6@sha256:a3d8eb1b36c1e1603d55ab32711ea3dd8115874742a781a57391a62a16e0dff6`. Внутренний HTTP-порт 8000, постоянный том `/code/uploads`, одна реплика, HTTPS на собственном домене. Начальный лимит памяти 768 МБ и CPU 0,75; контролируйте свободную память при миграциях и обработке событий.
3. Настройте переменные GlitchTip согласно [официальной инструкции](https://glitchtip.com/documentation/install). Пример для внутреннего сервиса БД `glitchtip-db` в CapRover:

```dotenv
DATABASE_URL=postgresql://glitchtip:<password>@glitchtip-db:5432/glitchtip
SECRET_KEY=<random-secret>
GLITCHTIP_DOMAIN=https://glitchtip.readora.ru
ALLOWED_HOSTS=glitchtip.readora.ru
CSRF_TRUSTED_ORIGINS=https://glitchtip.readora.ru
GLITCHTIP_EMBED_WORKER=True
VALKEY_URL=
VTASKS_CONCURRENCY=4
DATABASE_POOL_MAX_SIZE=5
GRANIAN_WORKERS=1
GLITCHTIP_RETENTION_DAYS=30
GLITCHTIP_ENABLE_UPTIME=True
GLITCHTIP_ENABLE_MCP=True
GLITCHTIP_ENABLE_LOGS=False
GLITCHTIP_ENABLE_DUCKDB=False
ENABLE_USER_REGISTRATION=False
EMAIL_URL=<smtp-url>
DEFAULT_FROM_EMAIL=<smtp-sender>
```

4. Используйте тот же SMTP-сервер, учётную запись и адрес отправителя, что настроены в Readora. У GlitchTip собственная конфигурация `EMAIL_URL` (для TLS на 465 используйте `smtp+ssl://`, для STARTTLS на 587 — `smtp+tls://`); кодируйте специальные символы пароля в URL. В GlitchTip создайте пользователя с нужным адресом уведомлений, добавьте его в организацию и настройте правила уведомлений о новых ошибках и регрессиях. SMTP Readora остаётся в её базе, автоматически передавать пароль между приложениями не требуется.
5. Создайте организацию и два проекта, например `readora-api` и `readora-web`. Разрешите origin сайта Readora в настройках браузерного проекта и скопируйте DSN каждого проекта. Создайте отдельный токен API с правом `event:read` и доступом к обоим проектам.
6. В переменных окружения приложения Readora в CapRover задайте:

```dotenv
SENTRY_DSN=<api-project-dsn>
SENTRY_BROWSER_DSN=<public-web-project-dsn>
SENTRY_RELEASE=<commit-sha>
GLITCHTIP_URL=https://glitchtip.readora.ru
GLITCHTIP_TOKEN=<read-only-token>
GLITCHTIP_ORG=<organization-slug>
GLITCHTIP_PROJECT=readora-api,readora-web
```

Перезапустите Readora после изменения параметров. Браузерный DSN передаётся через HTML при запуске, поэтому он должен быть публичным HTTPS DSN без пароля; административный токен и серверный DSN остаются на сервере. Сводка доступна системным администраторам в разделе «Мониторинг ошибок» (`/admin/errors`). SDK отправляют исключения и ограниченный диагностический контекст, включая категории переходов между страницами, без тел запросов, cookies, идентификаторов книг и записей действий пользователя. Произвольный текст исключения заменяется безопасным описанием, стек сохраняется. Счётчик уникальных пользователей при такой конфигурации не отражает реальное число пострадавших читателей.

Начните с 30 дней хранения, исключений и uptime. При достаточном запасе RAM/диска можно увеличить срок хранения, добавить Valkey и затем отдельно настроить выборочную трассировку, логи OTLP и DuckDB. SDK сейчас не отправляют транзакции и логи. Для читаемых минифицированных стеков настройте отдельную загрузку source maps при сборке релиза в GlitchTip, без публикации карт в клиентской статике.

Перед использованием в production проверьте тестовое исключение из API и браузера, появление обеих групп в админке, доставку письма на настроенный адрес и чтение ошибки через MCP.

#### MCP для Kilo

GlitchTip включает собственный Streamable HTTP MCP на `/mcp` (`GLITCHTIP_ENABLE_MCP=True`). Для подключения добавьте сервер в локальную конфигурацию Kilo `~/.config/kilo/kilo.jsonc` с отдельным токеном только для чтения (`org:read`, `project:read`, `event:read`) или OAuth, если клиент поддерживает его. Пример без секретов:

```json
{
  "mcp": {
    "glitchtip": {
      "type": "remote",
      "url": "https://glitchtip.readora.ru/mcp",
      "enabled": true,
      "timeout": 15000
    }
  },
  "permission": {
    "glitchtip_*": "ask",
    "glitchtip_update_issue": "deny"
  }
}
```

При использовании токена задайте заголовок `Authorization: Bearer ...` в локальном конфиге, вне Git. Храните токен в защищённом файле (например, `~/.config/readora/glitchtip-kilo-readonly.token`, режим `600`) и ограничьте права самого конфига: `chmod 600 ~/.config/kilo/kilo.jsonc`. Подключение к реальному серверу проверяется после его установки. Инструменты анализа производительности и логов потребуют соответствующих данных. Полное описание интеграции и MCP — в [error-monitoring.md](error-monitoring.md). См. [документацию MCP](https://glitchtip.com/documentation/mcp).
