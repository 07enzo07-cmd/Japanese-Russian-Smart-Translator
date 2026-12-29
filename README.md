# JP-RU — Japanese → Russian Smart Translator (`v2.4.0`)

Быстрый, адаптивный к вёрстке и контекстный переводчик японских сайтов (JP → RU) для **Safari (macOS и iOS/iPhone)** через расширение **Userscripts** (а также Tampermonkey / Violentmonkey). Работает на любых японских доменах (`@match *://*/*`) полностью **бесплатно, без привязки банковских карт, без обязательного Azure и без доменных костылей**.

## Как устроен перевод (`v2.4.0`)

1. **Мгновенный локальный слой (0 мс, 0 API):** универсальный словарь (навигация, e-commerce, аренда, цены, даты, японские эры, маршруты, дни недели) + двухтировый междоменный кэш в памяти Userscripts (`dynamic` 30 дн. и `template` 90 дн.).
2. **Бесплатный быстрый первый проход + 3-модельный нейросетевой слой (`Zero-Azure Hybrid`):**
   - **Основная сборка для Safari (рекомендуется):** [azure-safari-pilot/Azure-Pilot.user.js](azure-safari-pilot/Azure-Pilot.user.js) — в режиме без Azure мгновенно переводит видимый экран и выпадающие списки через безключевой **Google GTX** (с препроцессингом японских сумм и терминов), а поверх запускает контекстное уточнение через **Gemini + 3 независимые модели Groq (`openai/gpt-oss-120b` → `openai/gpt-oss-20b` → `qwen/qwen3.8-27b`)** с авторотацией при `429`/`503`; при недоступности GTX работает напрямую через LLM. Azure Translator оставлен как опциональный модуль в `<details>`.
   - **Классическая сборка:** [Japanese-Russian-Smart-Translator.user.js](Japanese-Russian-Smart-Translator.user.js) (+ идентичная копия [Japanese-Russian-Smart-Translator.txt](Japanese-Russian-Smart-Translator.txt) для iOS).
   - Обе сборки используют **идентичные побайтово** универсальные модули (`LanguageDetector`, `PageProfileDetector`, `SegmentCollector`, `VisibilityScheduler`, `Glossary`, `Renderer`, `LayoutSafety`).
3. **Контекстное нейросетевое качество (Gemini ↔ GroqCloud):**
   - Передаёт в модель профиль страницы (`real_estate` / `ecommerce` / `general`), заголовок раздела, связанные заголовки таблиц (`<th>`), подписи форм (`<label>`), выпадающие списки (`<select>/<option>`) и значение ячейки для вложенных кнопок.
   - Автоматический failover (`gemini-3.5-flash-lite` → `gemini-3.6-flash` → GroqCloud `qwen/qwen3.8-27b` / `gpt-oss-120b`) с сохранением контекста, 3-уровневой проверкой чисел/сумм в иенах и разбиением длинных абзацев (>1800 симв.) по предложениям.
4. **Универсальная защита вёрстки (без правил по доменам):**
   - Поэтапный каскад подгонки `data-jrt-fit` (`compact-yen` со сжатием доставки/налогов → `wrap` → `shrink-1` → `shrink-2` → `clamp-2` → `ellipsis`) с поддержкой вложенных `<span>` внутри `<button>`/`<a>` (`data-jrt-fit-host="1"`), компактными узкими `<label>`, контролем границ карточек и столкновений с соседями.
   - Пакетная двухфазная отрисовка (`Renderer.renderBatch`) без layout thrashing на iPhone, пропуск `1×1 px` `sr-only`, защита живых таймеров и восстановление после частичной SPA-перезаписи.
5. **Автообновление с GitHub и изоляция ключей:**
   - Манифесты `@updateURL`/`@downloadURL` + бесшовный `RemoteUpdater` (проверка раз в 24 часа после старта перевода, устойчив к строгому CSP).
   - Все API-ключи (Gemini, Groq и опциональный Azure) хранятся **только локально** в `GM`-памяти устройства и автоматически сохраняются при обновлениях.

## Установка (Safari macOS / iOS)

1. Установите расширение **Userscripts** для Safari.
2. Откройте прямую ссылку на скрипт (рекомендуется Zero-Azure Dual-Engine):
   - [Azure-Pilot.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.user.js)
   - или классическую сборку: [Japanese-Russian-Smart-Translator.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/Japanese-Russian-Smart-Translator.user.js)
3. На любой японской странице нажмите синюю кнопку переводчика и сохраните бесплатные ключи (карты не требуются):
   - **Google Gemini (AI Studio)** и **Groq Cloud** — работают в паре для максимальной скорости и контекстного качества.

## Проверка и документация

```bash
node tests/run_tests.js      # 88/88 регрессионных теста (ядро, вёрстка, LLM, DOM, RemoteUpdater)
node tests/azure_pilot.cjs   # Тесты Zero-Azure Hybrid, 3-модельной ротации Groq, контекстных пакетов и паритета модулей
```

- [ARCHITECTURE.md](ARCHITECTURE.md) — актуальная архитектура и модули
- [CHANGELOG.md](CHANGELOG.md) — полная история изменений (`1.0.0` → `2.4.0`)
- [DECISIONS.md](DECISIONS.md) — технические решения и компромиссы
- [PROGRESS.md](PROGRESS.md) — статус проверок и этапов
- [QUALITY-BENCHMARK.md](QUALITY-BENCHMARK.md) — эталонный корпус и протокол приёмки качества
- [AGENTS.md](AGENTS.md) — правила разработки, тестирования и деплоя
