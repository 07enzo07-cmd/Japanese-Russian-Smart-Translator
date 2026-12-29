# JP-RU — Japanese → Russian Smart Translator (`v2.4.2`)

Быстрый, адаптивный к вёрстке и контекстный переводчик японских сайтов (JP → RU) для **Safari (macOS и iOS/iPhone)** через расширение **Userscripts** (а также Tampermonkey / Violentmonkey). Работает на любых японских доменах (`@match *://*/*`) полностью **бесплатно, без привязки банковских карт, без обязательного Azure и без доменных костылей**.

## Как устроен перевод (`v2.4.2`)

1. **Мгновенный локальный слой (0 мс, 0 API):** универсальный словарь (навигация, e-commerce, аренда, цены, даты, японские эры, маршруты, дни недели) + двухтировый междоменный кэш в памяти Userscripts (`dynamic` 30 дн. и `template` 90 дн.).
2. **Параллельный двухпоточный чистый нейроперевод (`Dual-Lane Pure-Neural Groq + Gemini/Gemma`, 12 пулов квот):**
   - **Основная сборка для Safari (рекомендуется):** [azure-safari-pilot/Azure-Pilot.user.js](azure-safari-pilot/Azure-Pilot.user.js) — переводит видимый экран **сразу напрямую нейросетями без корявых машинных черновиков GTX** по двум параллельным дорожкам на непересекающихся фрагментах: быстрая дорожка **GroqCloud** (`openai/gpt-oss-20b` → `openai/gpt-oss-120b` → `qwen/qwen3.8-27b`) + контекстная дорожка **Google Gemini / Gemma** (`gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-2.5-flash-lite` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-2.5-flash` → `gemma-4-26b-a4b-it` → `gemma-4-31b-it` → `gemma-3-27b-it`). Двенадцать независимых бесплатных пулов квот с автоматической ротацией при `429`/`503` (ошибочные запросы не списывают суточный лимит). Google GTX и Azure Translator оставлены только как опциональный резерв в `<details>`.
   - **Классическая сборка:** [Japanese-Russian-Smart-Translator.user.js](Japanese-Russian-Smart-Translator.user.js) (+ идентичная копия [Japanese-Russian-Smart-Translator.txt](Japanese-Russian-Smart-Translator.txt) для iOS).
   - Обе сборки используют **идентичные побайтово** универсальные модули (`LanguageDetector`, `PageProfileDetector`, `SegmentCollector`, `VisibilityScheduler`, `Glossary`, `Renderer`, `LayoutSafety`).
3. **Контекстное нейросетевое качество (Gemini + GroqCloud):**
   - Передаёт в модель профиль страницы (`real_estate` / `ecommerce` / `general`), заголовок раздела, связанные заголовки таблиц (`<th>`), подписи форм (`<label>`), выпадающие списки (`<select>/<option>`) и значение ячейки для вложенных кнопок.
   - Автоматический failover между 3 моделями Gemini и 3 моделями GroqCloud с сохранением контекста, 3-уровневой проверкой чисел/сумм в иенах и разбиением длинных абзацев (>1800 симв.) по предложениям.
4. **Универсальная защита вёрстки (без правил по доменам):**
   - Поэтапный каскад подгонки `data-jrt-fit` (`compact-yen` со сжатием доставки/налогов → `wrap` → `shrink-1` → `shrink-2` → `clamp-2` → `ellipsis`) с поддержкой вложенных `<span>` внутри `<button>`/`<a>` (`data-jrt-fit-host="1"`), компактными узкими `<label>`, неразрушающим HTML5 `<option label="...">` без мерцания, контролем границ карточек и `sameRow`-проверкой столкновений с соседями.
   - Корректная работа с многострочными карточками-ссылками `<a style="display: block">`, обтекаемыми `float: left` каталогами и высокими `height: auto; overflow: hidden` секциями, пропуск скрытых CSS-спрайтов (`text-indent: -9999px` / `height: 0; padding-top`) и `1×1 px` `sr-only`.
5. **Автообновление с GitHub и изоляция ключей:**
   - Манифесты `@updateURL`/`@downloadURL` + бесшовный `RemoteUpdater` (проверка раз в 4 часа + ручная кнопка + крупный баннер обновления при строгом CSP).
   - Все API-ключи (Gemini и Groq) хранятся **только локально** в `GM`-памяти устройства (привязаны к постоянному `@name`) и автоматически сохраняются при обновлениях.

## Установка (Safari macOS / iOS)

1. Установите расширение **Userscripts** для Safari.
2. Откройте прямую ссылку на скрипт (рекомендуется Dual-Lane Pure-Neural):
   - [Azure-Pilot.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.user.js)
   - или классическую сборку: [Japanese-Russian-Smart-Translator.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/Japanese-Russian-Smart-Translator.user.js)
3. На любой японской странице нажмите синюю кнопку переводчика и сохраните бесплатные ключи (карты не требуются):
   - **Google Gemini (AI Studio)** и **Groq Cloud** — работают параллельно в две дорожки для максимальной скорости и контекстного качества.

## Проверка и документация

```bash
node tests/run_tests.js      # 89/89 регрессионных тестов (ядро, вёрстка, LLM, DOM, RemoteUpdater)
node tests/azure_pilot.cjs   # Тесты Dual-Lane Pure-Neural, 6-модельной ротации, контекстных пакетов и паритета модулей
```

- [ARCHITECTURE.md](ARCHITECTURE.md) — актуальная архитектура и модули
- [CHANGELOG.md](CHANGELOG.md) — полная история изменений (`1.0.0` → `2.4.1`)
- [DECISIONS.md](DECISIONS.md) — технические решения и компромиссы
- [PROGRESS.md](PROGRESS.md) — статус проверок и этапов
- [QUALITY-BENCHMARK.md](QUALITY-BENCHMARK.md) — эталонный корпус и протокол приёмки качества
- [AGENTS.md](AGENTS.md) — правила разработки, тестирования и деплоя
