> [!NOTE]
> **Архивный отчёт (`v1.7.0`, 17.11.2026).** Актуальный статус тестирования `v2.2.0` (83/83 `run_tests.js` + `azure_pilot.cjs` с проверкой паритета модулей) фиксируется в [PROGRESS.md](PROGRESS.md) и [CHANGELOG.md](CHANGELOG.md).

# Отчёт об автоматическом тестировании (`v1.7.0`)

- **Дата проверки**: 17 ноября 2026 г.
- **Версия скрипта**: `1.7.0` (`PROMPT_VERSION = v8`, `GLOSSARY_VERSION = v8`, `settingsVersion = 8`)
- **Результат прогона `node tests/run_tests.js`**: **43 из 43 тестов пройдено успешно (100% PASS)**

## Новые регрессионные тесты в `v1.7.0`

| Код | Проверяемый механизм | Статус |
| :--- | :--- | :--- |
| **T41** | Миграция настроек `settingsVersion: 8`: автозамена устаревших моделей Groq (`groq:qwen/qwen3-32b` → `groq:qwen/qwen3.8-27b`), `wave0MaxItems: 12`, `wave0MaxChars: 550`, `templateCacheTTLDays: 90` | PASS |
| **T42** | Groq payload (`sourceLanguage: 'jp'`, `reasoning_format: 'hidden'`, `reasoning_effort: 'none'`), откат при HTTP 400 на reasoning-полях и динамический failover через `GET /openai/v1/models` при 404 | PASS |
| **T43** | Раздельный кэш шаблонов (`jrt_template_cache`) и динамики (`jrt_cache`) с приоритетным вытеснением динамических записей при LRU | PASS |
| **T44** | Сброс типографики (`letter-spacing: 0 !important`, `SF Pro Text`, `input[data-jrt-orig-placeholder]`) и сохранение режима `bilingual` («Оригинал + перевод») в карточках | PASS |
| **T45** | Заголовок UI `Переводчик JP → RU`, актуальные модели Groq (`qwen3.8-27b`, `gpt-oss-120b`, `gpt-oss-20b`) и поднятая по умолчанию кнопка FAB (`bottom:84px`) | PASS |

## Предыдущие регрессионные тесты (`v1.6.0`)

| Код | Проверяемый механизм | Статус |
| :--- | :--- | :--- |
| **T37** | Устранение дублирования цифр (`66.41m²` и `335,000`) при замене текста в карточках + компактные шкалы слайдеров (`≤50к`, `100к ¥`, `400к+`) | PASS |
| **T38** | Накопление быстрых мутаций DOM в `_pendingDirtyRoots` без потери `<main>` и сбор тегов `<strong>`/`<b>`/`<time>` для динамических сайтов (NHK) | PASS |
| **T39** | Два независимых хранилища ключей (`jrt_apikey` для Gemini и `jrt_groq_apikey` для Groq) и автоматическая маршрутизация по выбранной модели | PASS |
| **T40** | Восстановление переводов через `Salvage JSON Parser` (`_extractItemsArray`) при обрезанном JSON или массиве верхнего уровня `[...]` | PASS |
