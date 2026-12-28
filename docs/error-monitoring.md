# Readora — мониторинг ошибок и MCP GlitchTip

Readora использует self-hosted GlitchTip как необязательный слой отслеживания ошибок. Интеграция не требуется для обычной работы: без настроенных DSN сбор ошибок выключен, а раздел админки показывает «Мониторинг ошибок не настроен».

Документ описывает два независимых канала доступа к GlitchTip:

- серверный и браузерный SDK Readora — отправка исключений в проекты `readora-api` и `readora-web`;
- MCP-сервер GlitchTip — чтение групп ошибок агентом или IDE только на чтение.

Развёртывание самого GlitchTip в CapRover и переменные окружения — в [configuration.md](configuration.md#необязательный-glitchtip-в-caprover). Здесь — архитектура интеграции и подключение MCP.

## Выключение сбора ошибок

Вкладка «Мониторинг ошибок» (`/admin/errors`, только системный администратор) содержит переключатель «Регистрация ошибок». Настройка хранится в `app_settings` под ключом `errorTrackingEnabled`, по умолчанию сбор включён.

Выключение действует сразу, без перезапуска процесса:

- серверный SDK отбрасывает события в `beforeSend`, а `captureServerError` не отправляет их;
- HTML больше не получает мета-тег `readora-sentry-dsn`, поэтому браузерный SDK не инициализируется на новых загрузках страниц.

Ограничения: уже открытые вкладки продолжают отправлять ошибки до перезагрузки страницы, а HTML из кэша (каталог — до 5 минут, главы — до часа) может содержать DSN до истечения кэша. Сводка в админке продолжает читать GlitchTip напрямую и показывает накопленные ранее группы.

## Как устроена отправка ошибок

- `SENTRY_DSN` — серверный DSN проекта `readora-api`; используется `@sentry/node` в `artifacts/api-server/src/lib/sentry.ts`.
- `SENTRY_BROWSER_DSN` — публичный DSN проекта `readora-web`; передаётся в HTML через `<meta name="readora-sentry-dsn">` при отдаче `index.html` и подхватывается `@sentry/react` в `artifacts/readora/src/lib/error-monitoring.ts`.
- `SENTRY_RELEASE` — общий идентификатор версии (SHA коммита) для обоих SDK, попадает в мета-тег `readora-sentry-release`.

Оба SDK инициализируются лениво: при отсутствии DSN или ошибке загрузки модуля приложение продолжает работать без мониторинга.

### Санитизация событий

Перед отправкой события очищаются, чтобы не передавать приватные данные:

- удаляются тела запросов, cookies, заголовки, `user`, `extra`, `tags`, `contexts` (кроме браузера и ОС во фронтенде);
- произвольный текст исключения заменяется безопасным описанием («Ошибка серверного приложения» / «Ошибка клиентского приложения»), стек сохраняется;
- из кадров стека удаляются переменные и контекст строк кода;
- во фронтенде сохраняются только категории переходов между страницами (`navigation`), URL нормализуется до `<origin>/assets/...` или `<anonymous>`;
- фронтендовые события, чей стек целиком состоит из кадров вне origin приложения (инжект-код расширений, сторонние скрипты), отбрасываются целиком: собственные ошибки всегда несут хотя бы один кадр из `/assets/`; события без кадров стека не отбрасываются.

`tracesSampleRate = 0`, транзакции и логи не отправляются.

### Сводка в админке

- `GET /admin/errors/summary` (`requireSystemAdmin`) возвращает агрегат по настроенным проектам: число нерешённых групп, новые за 24 часа и топ-5 по частоте.
- Данные кэшируются в процессе на 60 с (15 с при ошибке), запрос к GlitchTip ограничен 5 с и тремя страницами пагинации на проект.
- UI — вкладка «Мониторинг ошибок» на `/admin/errors`; доступна только роли `admin`.
- `GLITCHTIP_TOKEN` на сервере нужен только для чтения API и в браузер не попадает.

## MCP-сервер GlitchTip

GlitchTip включает собственный Streamable HTTP MCP на `/mcp`. Он даёт агенту/IDE read-only доступ к ошибкам без прямого API-кода.

### Параметры сервера

| Параметр | Значение |
|---|---|
| Имя | `glitchtip` |
| Тип | `remote` |
| URL | `https://glitchtip.readora.ru/mcp` |
| Заголовок | `Authorization: Bearer <read-only-токен>` |
| Таймаут | 15000 мс |

MCP включается на стороне GlitchTip переменной `GLITCHTIP_ENABLE_MCP=True` (см. configuration.md).

### Токен только для чтения

Создайте в GlitchTip отдельный API-токен со scope `org:read`, `project:read`, `event:read` и доступом к обоим проектам. Токен храните локально и вне Git, например:

```bash
mkdir -p ~/.config/readora
# записать токен в файл без перевода строки в историю shell
install -m 600 /dev/null ~/.config/readora/glitchtip-kilo-readonly.token
# ...вставить значение в файл
chmod 600 ~/.config/readora/glitchtip-kilo-readonly.token
```

Токен не выводите в логи, чат и коммиты. Read-only токен не может менять issues: инструмент `update_issue` присутствует в списке, но запись отклоняется сервером.

### Подключение в Kilo (kilo.jsonc)

Добавьте сервер в существующую секцию `mcp` локального конфига `~/.config/kilo/kilo.jsonc` (не в репозиторий):

```json
{
  "mcp": {
    "glitchtip": {
      "type": "remote",
      "url": "https://glitchtip.readora.ru/mcp",
      "headers": {
        "Authorization": "Bearer <read-only-токен>"
      },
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

Рекомендуется запретить запись на уровне клиента (`glitchtip_update_issue: deny`) даже при наличии read-only токена.

После сохранения конфигурации выполните `Developer: Reload Window` в VS Code, чтобы Kilo перечитал сервер и подключил его инструменты.

### Защита локального конфига

В `kilo.jsonc` хранится заголовок авторизации, поэтому ограничьте права файла:

```bash
chmod 600 ~/.config/kilo/kilo.jsonc
```

Не коммитьте `kilo.jsonc`, токен-файл и резервные копии с секретами в репозиторий.

### Инструменты

| Инструмент | Назначение |
|---|---|
| `list_organizations` | список организаций, доступных токену |
| `list_projects` | проекты организации (нужен `organization_slug`) |
| `list_issues` | группы ошибок с фильтрами (проект, статус, период) |
| `get_issue` | детали конкретной группы (`issue_id`) |
| `get_latest_event` / `get_event` | последнее/конкретное событие группы |
| `update_issue` | смена статуса группы — недоступна read-only токену |
| `list_alerts` / `list_monitors` | правила алертов и uptime-мониторы |
| `list_transaction_groups` / `get_transaction_group` | группы транзакций (производительность) |
| `list_transaction_spans` / `list_span_groups` | спаны и медленные операции |
| `detect_n_plus_one` | поиск паттернов N+1 |
| `get_transaction_trend` | динамика транзакций по дням |

Инструменты производительности и логов требуют, чтобы соответствующие данные вообще отправлялись; текущие SDK Readora их не шлют.

### Проверка подключения

Проверьте endpoint до открытия UI, не выводя токен:

```bash
TOK=$(cat ~/.config/readora/glitchtip-kilo-readonly.token)
curl -sS --max-time 15 https://glitchtip.readora.ru/mcp \
  -H "Authorization: Bearer $TOK" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"kilo-check","version":"0.0.1"}}}'
```

Ожидаемо: HTTP 200, `serverInfo.name = glitchtip`. Дальше `tools/list` должен вернуть набор инструментов, а `list_organizations` — организацию Readora.

## Диагностика

| Симптом | Причина и действие |
|---|---|
| В админке «Мониторинг ошибок не настроен» | Не заданы `GLITCHTIP_URL`/`GLITCHTIP_TOKEN`/`GLITCHTIP_ORG`/`GLITCHTIP_PROJECT` |
| Сводка «Не удалось получить» | GlitchTip недоступен, токен истёк или нет прав чтения |
| MCP `initialize` возвращает 401 | Неверный/просроченный токен или отсутствует заголовок `Authorization` |
| `update_issue` возвращает 403 | Ожидаемо: токен read-only |
| Инструменты не появились в Kilo | Не выполнен `Developer: Reload Window` или конфиг невалиден |
| Пустые результаты по производительности/логам | SDK не отправляют транзакции и логи |
