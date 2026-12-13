# Журнал изменений (CHANGELOG) — Japanese–Russian Smart Translator

Единый лог версий и архитектурных этапов для обеих веток проекта:
- **Основная ветка:** [Japanese-Russian-Smart-Translator.user.js](Japanese-Russian-Smart-Translator.user.js) (+ идентичная копия [Japanese-Russian-Smart-Translator.txt](Japanese-Russian-Smart-Translator.txt) для iOS)
- **Экспериментальный пилот (Azure + контекстный LLM):** [azure-safari-pilot/Azure-Pilot.user.js](azure-safari-pilot/Azure-Pilot.user.js)

> Подробная история ранних этапов: [ИЗМЕНЕНИЯ-1.8.0.md](ИЗМЕНЕНИЯ-1.8.0.md), [ИЗМЕНЕНИЯ-1.8.1.md](ИЗМЕНЕНИЯ-1.8.1.md), [ИЗМЕНЕНИЯ-1.9.0.md](ИЗМЕНЕНИЯ-1.9.0.md), [ИЗМЕНЕНИЯ-1.9.2.md](ИЗМЕНЕНИЯ-1.9.2.md), [ИЗМЕНЕНИЯ-2.0.0.md](ИЗМЕНЕНИЯ-2.0.0.md), [ИЗМЕНЕНИЯ-2.0.1.md](ИЗМЕНЕНИЯ-2.0.1.md).

---

## [2.2.0] — 2026-12-13 (Полный технический аудит: обе ветки, единые общие модули)

### 1. Качество контекстного нейросетевого перевода (LLM)
- **Включён контекстный режим по умолчанию (`autoGeminiRefinement: true`):** новые установки (включая iPhone/Mac) сразу задействуют Gemini/Groq при наличии ключа; чекбокс `#jrt-auto-gemini` синхронизируется в `UI.populateFields()`.
- **Failover без потери контекста (`GeminiClient.translate`):** при `503`/`502`/`504`/`404` на основной модели Gemini запрос к `fallbackModel` (`gemini-3.6-flash`) сохраняет `contextual: meta.contextual` (`CONTEXT_PROMPT` + `fieldContext`) и `timeoutMs`, а при HTTP `400` из-за `thinkingConfig` сначала повторяется без `thinkingConfig` вместо бана резервной модели на всю сессию. Аналогично сохраняются `payloadOpts` и `timeoutMs` при всех повторах Groq.
- **Уважение выбора провайдера и контекст в ручном уточнении:** явный выбор `groq:*` в `#jrt-model-select` ставит GroqCloud первым в цепочке; `retranslateSegment()` («Уточнить один перевод» / `Alt+Click`) передаёт полный контекст раздела, табличных заголовков и полей и сохраняет перевод в контекстный кэш.
- **Поддержка длинных абзацев (>1800 символов):** в `scheduleVisibleRefinement` подключено разбиение по границам японских предложений (`_translateOversizedSegmentBySentences`, до 6000 симв.) с сохранением контекста.
- **Изоляция кэша Azure от смены LLM (`AZURE_NMT_CACHE_MODEL = 'azure-nmt'`):** переключение модели в панели (Gemini ↔ Groq / Flash-Lite ↔ Flash) больше не сбрасывает закэшированные переводы Azure и не тратит повторно квоту F0. Добавлено ограничение длины одиночного элемента Azure (`MAX_SINGLE_TEXT_CHARS = 9500`).

### 2. Универсальная адаптивная вёрстка и полнота перевода
- **Поддержка вложенных `<span>` внутри кнопок/ссылок (`Renderer._getFitControl`, `data-jrt-fit-host="1"`, `LayoutSafety.measureConstraints`):** кнопки вида `<button><svg/><span>Текст</span></button>` больше не выпадают из каскада — родительский контрол получает `data-jrt-fit-host="1"` и `--jrt-fit-max-w` без двойного уменьшения шрифта и не засчитывается как собственная жёсткая граница `tightestRight`, а шаг `ellipsis` работает и для вложенного `<span>`.
- **Чистый каскад без лишних перерисовок и зажимов:** сжатие `иен → ¥` выполняется один раз без повторного сброса `data-jrt-flow-field`; короткие кнопки (<75px) получили адекватный запас `maxSlotWidth` при наличии свободного места, а гибкие `<li>` в горизонтальных меню не дают ложных `:column-expand`.
- **Полнота перевода и словарь:** снят искусственный потолок `cjk <= 10` на подтверждённых японских страницах (длинные чисто иероглифические заголовки и адреса больше не пропускаются, при усиленной фильтрации упрощённого китайского); исправлена опечатка `Нихоombаси` → `Нихомбаси`.

### 3. Производительность (iPhone Safari), стабильность и `RemoteUpdater`
- **Устранение layout thrashing:** добавлена двухфазная пакетная отрисовка `Renderer.renderBatch()` (сначала замеры, затем запись, затем селективный каскад); предвычисление рангов перед `.sort()` в `VisibilityScheduler` и `scheduleVisibleRefinement`; кэш `extractText` на время прохода `SegmentCollector.collect()`; исключены 25 холостых `getBoundingClientRect()` каждые 300 мс в `Telemetry._buildCurrentTabSummary()`.
- **Устранение утечек наблюдателей/слушателей:** `VisibilityScheduler.init()` очищает предыдущие наблюдатели, `destroy()` снимает reveal-слушатели, `Lifecycle._listenEvents()` защищён флагом `_eventsBound`, а `_attrScanCooldown` в `MutationObserver` проверяется до `.closest(...)`.
- **Устойчивый `RemoteUpdater` при строгом CSP:** `EvalError` на одном сайте со строгим CSP больше не удаляет `REMOTE_RUNTIME_KEY` для остальных сайтов, а уведомление `manual-required` (`UI.showUpdateNotice`) сохраняется до фактической установки обновления.

### 4. Унификация кодовой базы и очистка мёртвого кода
- Из `Azure-Pilot.user.js` удалено ~865 строк мёртвого кода старой GTX-очереди и холостые чтения `GM` на старте; удалены последние доменные хаки (`isAtHome`, `isERoom`, `isSuumo`, `isHomes`) и конфликтующий устаревший `fitTranslatedElement()` из основной ветки.
- Все 6 общих универсальных модулей (`LanguageDetector`, `PageProfileDetector`, `SegmentCollector`, `VisibilityScheduler`, `Glossary`, `Renderer`, `LayoutSafety`) приведены к **100% побайтовой идентичности** между `Azure-Pilot.user.js` и `Japanese-Russian-Smart-Translator.user.js`, с автоматической проверкой паритета в `tests/azure_pilot.cjs`.

---

## [2.1.5] — 2026-12-08 (Обе ветки + GitHub автообновление)

### Автообновление с GitHub раз в сутки и сохранение ключей
- **Нативное автообновление Userscripts + лёгкие манифесты:** в обе ветки добавлены `@connect raw.githubusercontent.com`, `@updateURL` и `@downloadURL` (на `github.com/07enzo07-cmd/Japanese-Russian-Smart-Translator`), созданы лёгкие `.meta.js` файлы ([Azure-Pilot.meta.js](azure-safari-pilot/Azure-Pilot.meta.js), [Japanese-Russian-Smart-Translator.meta.js](Japanese-Russian-Smart-Translator.meta.js)).
- **Бесшовное фоновое самообновление (`RemoteUpdater`):**
  - При загрузке страницы на японском (если в `GM`-памяти есть уже скачанная более новая версия) скрипт запускает её за `~1–3 мс` без сетевых запросов (при ошибке или блокировке CSP безопасно откатывается на встроенный код).
  - Раз в сутки (`86 400 000 мс`), **после старта перевода** (`2500 мс` задержка — ноль задержки для первого экрана), скрипт проверяет `.meta.js` на GitHub и при выходе новой версии фоном скачивает, проверяет заголовок/компиляцию и сохраняет её в `GM` (`remote_runtime_v1`) для следующего открытия/обновления страницы. Если браузер блокирует динамический запуск по CSP (`EvalError`), в заголовке панели показывается 1-кликовая ссылка обновления (`UI.showUpdateNotice`).
- **Изоляция ключей:** все ключи (Azure, Gemini, Groq) и настройки хранятся только локально в памяти Safari Userscripts (`GM.getValue`/`GM.setValue`), в GitHub не публикуются и автоматически подхватываются новой версией.

---

## [2.1.4] — 2026-12-08 (Обе ветки: основная + Azure Pilot)

### Универсальные границы карточек/соседей и надёжный запуск Gemini
- **Геометрический контроль границ и столкновений (`LayoutSafety.measureConstraints`, `exceedsConstraints`):**
  - Вместо `freeControl` для кнопок/плашек введена реальная проверка окружающих границ (`boxes.meta`): до 10 предков-колонок/карточек (`columnAncestors`, `tightestRight`) и соседних элементов в той же горизонтальной полосе (`siblingGuards` слева/справа).
  - Любой выход переведённого элемента за границы своей колонки/карточки (`:container-escape`), распирание колонки (`:column-expand`) или перекрытие соседа в строке (`SIBLING:collision`) теперь гарантированно перехватываются даже при `overflow: visible`, а `<a>` с фоном/рамкой (`hasPillChrome`) больше не расширяются бесконтрольно.
- **Управляемое сжатие и перенос в пределах слота (`Renderer.installStyles`, `_applyDisplayMode`):**
  - При срабатывании ограничения ширины вычисляется `--jrt-fit-max-w` по доступной ширине слота (`maxSlotWidth`), `:is(button, a, label, [role="button"], [role="tab"], [role="menuitem"])[data-jrt-fit~="wrap"]` получает `max-width: var(--jrt-fit-max-w, 100%)`, `height: auto`, `min-width: 0`, `flex-shrink: 1` для аккуратного 2-строчного переноса внутри карточки; добавлен завершающий шаг `ellipsis` перед откатом в оригинал.
- **Устранение молчаливых сбоев Gemini (`GeminiClient.translate`, `RequestQueue._reserveRefinement`, `_refineVisible`):**
  - Снята блокировка `!meta.singleRequest` на повтор при HTTP `400` из-за `thinkingConfig` (сохраняя `contextual: meta.contextual`), таймаут контекстного запроса увеличен с `10 000 мс` до `22 000 мс`, размер пакета уточнения настроен на `16` элементов / `1300` символов для быстрого ответа, ошибка `400` даёт паузу `15 000 мс` вместо `600 000 мс`, а при обновлении `SCRIPT_VERSION` автоматически очищается устаревшая блокировка ошибок (`schemaVersion`).
  - В `SYSTEM_PROMPT` усилен запрет машинных калек и требование кратких 1–3-словных кнопок; в `Telemetry.apiSummary` добавлено поле `refinementStatus`.
- **Точечные универсальные уточнения:** пробел после `2026 г.` корректно добавляется и перед уже переведённым названием месяца (`Декабрь`), добавлены универсальные UI-кнопки (`部屋選択・詳細` → «Выбор номера», `1部屋あたり` → «За номер», `会員メニュー` → «Меню участника»).

---

## [2.1.3] — 2026-12-08 (Обе ветки: основная + Azure Pilot)

### Скорость и качество контекстного перевода + SPA/календари + типографика без обрыва слов
- **Устранена 95-секундная блокировка Gemini между вкладками (`RequestQueue._refineVisible`, `scheduleVisibleRefinement`):** TTL межоконного замка `_acquireCrossTabLease` снижен с `95 000 мс` до `12 000 мс`, ожидание при конфликте замка ограничено `3 000 мс`, стартовая задержка `scheduleVisibleRefinement` снижена до `350 мс`, а в контекстный запрос передаётся реальный `fallbackModel` для быстрого failover при 404/503.
- **Переотлов SPA-перезаписей текста на месте (`SegmentCollector.detectStale`, `extractText(..., ignoreOrigAttr)`, `VisibilityScheduler._setupMutationObserver`):** когда SPA/реактивный фреймворк обновляет уже переведённый в `replace`-режиме элемент новым японским текстом (например `プラン(0)` → `プラン(10)`, `お部屋(0)` → `お部屋(2)` или смена месяца в календаре), перевод не «залипает» под старым `data-jrt-orig-text` — изменение живого DOM сразу снимает старый снимок (с `preserveSiteText = true`) и переводит актуальный текст.
- **Календарные годы (`2026 г.`), дни недели (`日..土` → `Вс..Сб`) и приоритет качественного словаря (`Glossary`, `canResolveInstantly`):**
  - 4-значные календарные годы `1900–2100年` больше не переводятся как `2026 лет` (`→ 2026 г.`), поддерживается `YYYY年M月` (`дек. 2026`) и динамические счётчики вкладок `プラン(10)` / `お部屋(2)`.
  - `SegmentCollector.collect()` разрешает односимвольные заголовки дней недели (`日`, `月`, `火`, `水`, `木`, `金`, `土`), когда рядом в строке/таблице минимум 3 дня недели, и односимвольные статусы (`無`, `有`, `要`, `可`, `満`, `空`).
  - В словарь добавлены универсальные интерфейсные термины (`空室検索` → «Поиск мест» вместо машинного «Поиск вакансий», `こだわり検索` → «Фильтры», `宿泊日未定` → «Без дат», `表示切替：` → «Вид:», `プラン一覧` → «Тарифы», `予約確認` → «Мои брони», `選択なし`, `予約可能なもののみ表示` и др.), а `canResolveInstantly` проверяет эти курированные UI/календарные записи **до** сырого кэша `cache-nmt`.
- **Запрет разрыва русских слов по слогам и расширение свободных контролов (`Renderer.installStyles`, `LayoutSafety.measureConstraints`):**
  - `overflow-wrap: anywhere` заменён на `overflow-wrap: break-word` в `[data-jrt-flow-field]` и `[data-jrt-fit~="wrap"]` (убирает переносы вида `Переключ / ение / отображен / ия`).
  - Необрезанные `<button>`/`<label>`/`[role="button"]` без заданной ширины вне `header`/`nav`/`toolbar`/`tablist`/`table` разрешают `growWidth: true`, если справа в их контейнере есть `>= 36px` свободного места или перенос строки (`flex-wrap: wrap` / `block`).
- Синхронизирован `SCRIPT_VERSION = '2.1.3'` (и `GLOSSARY_VERSION = 'v10'`) с `@version 2.1.3`, а обновлённый [Azure-Pilot.user.js](azure-safari-pilot/Azure-Pilot.user.js) переустановлен в папку Safari Userscripts.

---

## [2.1.2] — 2026-12-03 (Обе ветки: основная + Azure Pilot)

### Универсальные исправления вёрстки, списков фильтров и типографики (по результатам живых замеров и телеметрии)
- **Раздельная коллекция списков ссылок и фильтров (`SegmentCollector.shouldCollectElement`, `extractText`, `_saveOriginalTextNodes`):** неинтерактивные контейнеры (`<div>`, `<dd>`, `<p>`, `<li>`, `DT`, `SECTION` и др.), содержащие интерактивные японские элементы (`<a>`, `<button>`, `<label>`, `<select>`, `[role="button"]`, `[role="link"]`) без связного японского прозаического текста вне их (например, блоки выбора цены `1円〜100,000円 >` рядом с `<input>` и единицей `円〜`), больше не склеиваются в один общий сегмент и не затирают дочерние ссылки. Дополнительно `extractText` и `_saveOriginalTextNodes` пропускают уже собранные вложенные сегменты (`[data-jrt-id]`), а `shouldCollectElement` расширена на `P`, `DT`, `SECTION`, `ARTICLE`, `FIGCAPTION`, `SUMMARY`, `SPAN`.
- **Прекращение цикличных скачков вёрстки раз в ~1 с (`detectStale`, `VisibilityScheduler._setupMutationObserver`):** элементы с `data-jrt-layout-fallback` защищены от повторного перезапуска в `detectStale()` и `characterData`/`childList`; мутации `class`/`style` игнорируют `BR/RT/RP/SUP/SUB` и узлы внутри `[data-jrt-state="translated"]`, `[data-jrt-orig-text]`, `[data-jrt-layout-fallback]`, а cooldown увеличен с `600 мс` до `1000 мс`.
- **Устранение растянутых интервалов букв в кнопках и `<select>` (`Renderer.installStyles`, `_applyDisplayMode`, `_renderInputPlaceholder`, `_renderOptionOrOptgroup`):** универсальный типографический сброс (`letter-spacing: 0 !important`, `word-spacing: normal !important`, `font-variant-east-asian: normal !important`) расширен на `input[data-jrt-orig-value]` (`[П о и с к]`), `select:has(> option[data-jrt-orig-text])`, `option[data-jrt-orig-text]` и текстовые контролы (`:is(button, a, label, dt, dd, td, th, li, p)[data-jrt-orig-text]`), при этом режим `original` выставляет `data-jrt-mode="original"` для точного восстановления исходного стиля сайта.
- **Сохранение выравнивания центрированных блоков (`Renderer.installStyles`, `_styleRussianProse`, `_renderReplace`, `_renderBilingual`):** удалено принудительное правило `text-align: left` / `text-align: start` для всех абзацев и блоков (из-за которого сдвигались центрированные плашки-капсулы); сброс `text-align: start !important` (`data-jrt-justify-reset="1"`) теперь применяется точечно только там, где исходный вычисленный стиль был `justify`.
- **Снятие ложного `A:width` / `SPAN:width` отката (`LayoutSafety.measureConstraints`) + универсальный словарь (`Glossary`):** необрезанные `<a>`-ссылки вне `<nav>` без жёстко заданной `width`/`max-width` разрешают `growWidth: true`, порог `narrow` для `inline-block` уменьшен с `75px` до `48px`, а в словарь добавлены `ご利用ガイド` («Гид»), `店舗情報` («Магазины»), `その他メーカー` («Другие бренды»), `新製品` («Новинки»), `新入荷` («Новые поступления»), `新品商品`, `中古商品`, `全ての商品`, `すべて表示`, `条件で絞り込む`, `この条件で絞り込む`, `買い物かご`, `レジへ進む`, `お問合わせ`.
- **Автодеплой в Safari Userscripts (Mac):** обновлённая копия `Azure-Pilot.user.js` (`2.1.2`) автоматически установлена в активную папку Userscripts.

---

## [2.1.1] — 2026-12-03 (Обе ветки: основная + Azure Pilot)

### Исправления стабильности каскада и наблюдателя
- **`clamp-2` при вертикальном переполнении:** `LayoutSafety.exceedsConstraints` теперь принимает флаг `clamped` и при попытке `clamp-2` (`-webkit-line-clamp: 2`) не отклоняет целевой элемент из-за `vertical-overflow`, позволяя обрезать длинный текст с многоточием и сохранять полный перевод в `title` вместо отката в `layout-fallback`.
- **Cooldown в `MutationObserver`:** для атрибутов `class` и `style` добавлен `WeakMap`-кулдаун `600 мс` на узел (`_attrScanCooldown`), чтобы частые анимационные/скролловые классы на контейнерах не запускали лишних сканирований.
- **Убран дублирующий шаг в каскаде:** при срабатывании `compact-yen` (`иен` → `¥` в `wrap`) каскад сразу переходит к `shrink-1`, не повторяя шаг `wrap` дважды.
- **Исправление в основной ветке:** устранены старый баг `{ node: n }` → `{ node: c }` в `_saveOriginalTextNodes` и старый префикс атрибута `mode` → `data-jrt-mode` в `_removeTranslation`/`removeAll`.
- **Перенос улучшений 2.1.0 в основную ветку:** все универсальные модули (каскад вёрстки `data-jrt-fit`, `PageProfileDetector`, профильные промпты и словарь, `detectRole`, `MutationObserver`/`SPA`, дедупликация по `sourceText`) перенесены в `Japanese-Russian-Smart-Translator.user.js` и синхронизированы в `.txt` (без замены Google GTX на Azure).

---

## [2.1.0] — 2026-12-03 (Azure Pilot)

### 1. Универсальная адаптивная вёрстка (`LayoutSafety` + `Renderer`)
- Разделён замер `inline`-потомков (`<span>` внутри просторных кнопок/ссылок больше не считаются `narrow`-ограничителями) и реальных геометрических контейнеров.
- Штатный `text-overflow: ellipsis` и `-webkit-line-clamp` не считаются ошибкой переполнения (`hasEllipsis: true`).
- Внедрён поэтапный каскад подгонки перед откатом в подсказку (`data-jrt-fit`):
  1. `compact-yen`: сжатие `иен` → `¥` (`_toCompactCurrency`)
  2. `wrap`: мягкий перенос + `line-height: 1.15`
  3. `shrink-1` / `shrink-2`: ступенчатое уменьшение кегля (до `10px` / `9px`)
  4. `clamp-2`: ограничение до 2 строк + полный перевод в `title`
  5. `layout-fallback`: только если не помог ни один шаг.
- Исправлен учёт `segment.renderMode = 'replace'` в режиме `displayMode === 'translation'`.

### 2. Универсальный контекстный отбор LLM и дедупликация (`SegmentCollector`, `RequestQueue`)
- `SegmentCollector.detectRole` корректно определяет роль вложенных `<span>`/`<div>` внутри `<button>`, `<a>`, `<label>`, `[role="tab"]`, `[role="menuitem"]`.
- `RequestQueue._refinementPriority` больше не привязан к терминам недвижимости: все видимые UI-элементы, фильтры, вкладки, табличные ячейки и переведённые Azure фрагменты получают приоритет `>= 2` (финансы/условия — `4–6`, навигация/формы/заголовки — `3`, прочие NMT — `2`).
- В `scheduleVisibleRefinement` внедрена дедупликация одинаковых кандидатов в рамках пакета, размер пакета увеличен с `12` до `24` уникальных элементов, а токены контекстного уточнения учитываются в `stats.totalTokens`.

### 3. Профили страниц и очистка словаря (`PageProfileDetector`, `Glossary`, `GeminiClient`)
- Добавлен `PageProfileDetector` (`real_estate` / `ecommerce` / `general`) по текстовым сигналам страницы без привязки к доменам.
- `GeminiClient.getSystemPrompt()` и единица `件` (`объ.` для недвижимости, `шт.` для остальных сайтов) адаптируются к профилю страницы.
- Из глобального `Glossary._entries` убраны контекстно-ложные записи (`総合` → `Общий (G)`, `予約` → `Предзаказ`), добавлены универсальные UI/e-commerce кнопки/фильтры (`クリア`, `表示`, `フリーワード検索`, `並び順`, `価格が安い順` и др.) и поддержка одиночного `円` рядом с `<input>`.

### 4. Умный кэш и ускорение Azure (`RequestQueue`)
- `_refinementScope` отвязывает UI/фильтры/навигацию (`context-ui-v1`) и короткие переиспользуемые бейджи без цен/договорных условий (`context-short-v1`) от `location.search` и `pathname`. Расчётные/договорные блоки сохраняют привязку к URL.
- `RequestQueue.process` группирует Azure-сегменты только по `sourceText` и допускает до `2` параллельных потоков для видимой области.

### 5. Динамические раскрытия, SPA и телеметрия (`VisibilityScheduler`, `Lifecycle`, `Telemetry`)
- В `MutationObserver` добавлены `class` и `style` (для новых/раскрывшихся видимых узлов вне собственных элементов скрипта) и расширены `reveal`-слушатели на клики по табам/кнопкам/аккордеонам.
- В `Lifecycle._onNavigate` добавлены сброс `PageProfileDetector` и отложенные пересканы (`350 мс`, `1200 мс`).
- В телеметрию добавлены `pageProfile` и `counts.byFitStrategy`.

---

## [2.0.2 – 2.0.33] — 2026-11-27 .. 2026-11-30 (Azure Pilot)
- **2.0.2 – 2.0.7:** Прямое подключение к Azure Translator F0 (`northeurope`), снятие ограничений по доменам (`@match *://*/*`), вшиваемый личный ключ `AZURE_PERSONAL_KEY`, проверка ключа в панели, телеметрия расхода.
- **2.0.8 – 2.0.14:** Умная память переводов до 2 МиБ (промоут повторяющихся фраз в 90-дневные шаблоны), общий бюджет фонового Gemini на устройство, резервный провайдер GroqCloud, переиспользование консультационных абзацев между карточками одного сайта.
- **2.0.15 – 2.0.18:** Защита живых таймеров (`data-jrt-live`), разделение кнопок и значений в ячейках таблиц, изоляция длинной русской прозы без межбуквенной разрядки и выравнивания `justify`.
- **2.0.19 – 2.0.21:** Контекстные пакеты с передачей заголовка раздела и подписей полей (`fieldContext`), локальная нормализация аренды+сбора, валидация сумм в иенах, привязка расчётного кэша к параметрам URL, статус видимых фрагментов в панели.
- **2.0.22 – 2.0.33:** Проверка геометрии до/после перевода (`LayoutSafety.measureConstraints` / `exceedsConstraints`), общие правила переноса в таблицах и строках «подпись — значение», перевод раскрытых меню, запуск очереди при ложном `document.hidden` в сфокусированной вкладке Safari.

---

## [1.0.0 – 2.0.1] — 2026-11-16 .. 2026-11-27 (Основная ветка)
- Самостоятельный userscript для Safari (Mac & iPhone) на базе Gemini + Groq + быстрый первый проход Google GTX (`FastNMTClient`), гибридный `Glossary`, LRU-кэш, 3-уровневый валидатор чисел (`validateNumbersDetailed`), межвкладочная аренда (`_acquireCrossTabLease`), спасение обрезанных ответов (`_extractItemsArray`, `failed_generation`), адаптивная мобильная панель (`100dvh`), 75 автотестов.
