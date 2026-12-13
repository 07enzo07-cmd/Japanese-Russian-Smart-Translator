# Japanese → Russian Smart Translator (`v2.2.0`)

Быстрый, адаптивный к вёрстке и контекстный переводчик японских сайтов (JP → RU) для **Safari (macOS и iOS/iPhone)** через расширение **Userscripts** (а также Tampermonkey / Violentmonkey). Работает на любых японских доменах (`@match *://*/*`) без платного собственного сервера и без доменных костылей.

## Как устроен перевод (`v2.2.0`)

1. **Мгновенный локальный слой (0 мс, 0 API):** универсальный словарь, форматы цен/дат/японских эр/маршрутов/дней недели + двухтировый междоменный кэш в памяти Userscripts (`dynamic` 30 дн. и `template` 90 дн.).
2. **Быстрый первый проход (~0.3–0.5 с):**
   - **Основная рабочая сборка (рекомендуется):** [azure-safari-pilot/Azure-Pilot.user.js](azure-safari-pilot/Azure-Pilot.user.js) — прямой Azure Translator F0 (`northeurope`, 2 млн симв./мес бесплатно, до 2 параллельных пакетов), изолированный кэш `'azure-nmt'`.
   - **Классическая сборка (без Azure):** [Japanese-Russian-Smart-Translator.user.js](Japanese-Russian-Smart-Translator.user.js) (+ идентичная копия [Japanese-Russian-Smart-Translator.txt](Japanese-Russian-Smart-Translator.txt) для iOS) — Google GTX + прямая LLM-очередь.
   - Обе сборки используют **идентичные побайтово** универсальные модули (`LanguageDetector`, `PageProfileDetector`, `SegmentCollector`, `VisibilityScheduler`, `Glossary`, `Renderer`, `LayoutSafety`).
3. **Контекстное нейросетевое уточнение (Gemini → GroqCloud):**
   - Включено по умолчанию (`autoGeminiRefinement: true`, активируется автоматически при наличии ключа Gemini или Groq).
   - Передаёт в модель профиль страницы (`real_estate` / `ecommerce` / `general`), заголовок раздела, связанные заголовки таблиц (`<th>`), подписи форм (`<label>`) и значение ячейки для вложенных кнопок.
   - Автоматический failover (`gemini-3.5-flash-lite` → `gemini-3.6-flash` → GroqCloud `qwen/qwen3.8-27b` / `gpt-oss-120b`) с сохранением контекста, 3-уровневой проверкой чисел/сумм в иенах и разбиением длинных абзацев (>1800 симв.) по предложениям.
4. **Универсальная защита вёрстки (без правил по доменам):**
   - Поэтапный каскад подгонки `data-jrt-fit` (`compact-yen` → `wrap` → `shrink-1` → `shrink-2` → `clamp-2` → `ellipsis`) с поддержкой вложенных `<span>` внутри `<button>`/`<a>` (`data-jrt-fit-host="1"`), контролем границ карточек и столкновений с соседями.
   - Пакетная двухфазная отрисовка (`Renderer.renderBatch`) без layout thrashing на iPhone, изоляция русской прозы от CJK-разрядки, защита живых таймеров.
5. **Автообновление с GitHub и изоляция ключей:**
   - Манифесты `@updateURL`/`@downloadURL` + бесшовный `RemoteUpdater` (проверка раз в 24 часа после старта перевода, устойчив к строгому CSP).
   - Все API-ключи (Azure, Gemini, Groq) хранятся **только локально** в `GM`-памяти устройства и автоматически сохраняются при обновлениях.

## Установка (Safari macOS / iOS)

1. Установите расширение **Userscripts** для Safari.
2. Откройте прямую ссылку на скрипт (рекомендуется Azure + Gemini/Groq):
   - [Azure-Pilot.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.user.js)
   - или классическую сборку: [Japanese-Russian-Smart-Translator.user.js (raw)](https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/Japanese-Russian-Smart-Translator.user.js)
3. На любой японской странице нажмите синюю кнопку переводчика и сохраните бесплатные ключи:
   - **Azure Translator F0** (мгновенный первый экран),
   - **Google Gemini (AI Studio)** и/или **Groq Cloud** (контекстное качество).

## Проверка и документация

```bash
node tests/run_tests.js      # 83/83 регрессионных теста (включая ядро, вёрстку, LLM, RemoteUpdater)
node tests/azure_pilot.cjs   # Тесты Azure Pilot, контекстных пакетов и сверка идентичности общих модулей
```

- [ARCHITECTURE.md](ARCHITECTURE.md) — актуальная архитектура и модули
- [CHANGELOG.md](CHANGELOG.md) — полная история изменений (`1.0.0` → `2.2.0`)
- [DECISIONS.md](DECISIONS.md) — технические решения и компромиссы
- [PROGRESS.md](PROGRESS.md) — статус проверок и этапов
- [QUALITY-BENCHMARK.md](QUALITY-BENCHMARK.md) — эталонный корпус и протокол приёмки качества
- [AGENTS.md](AGENTS.md) — правила разработки, тестирования и деплоя
