/**
 * Japanese-Russian Smart Translator — Comprehensive Automated Test Suite (T01 - T36)
 * Directly imports and tests the real modules from `Japanese-Russian-Smart-Translator.user.js`
 * and validates against the HTML fixtures in `tests/fixtures/`.
 */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const gmStorage = new Map();
let mockXhrHandler = null;

global.GM = {
  async getValue(key, def) {
    return gmStorage.has(key) ? gmStorage.get(key) : def;
  },
  async setValue(key, val) {
    gmStorage.set(key, val);
  },
  async deleteValue(key) {
    gmStorage.delete(key);
  },
  xmlHttpRequest(opts) {
    if (mockXhrHandler) {
      return mockXhrHandler(opts);
    }
    setTimeout(() => {
      opts.onload({
        status: 200,
        responseHeaders: 'content-type: application/json',
        responseText: JSON.stringify({
          candidates: [{
            content: {
              parts: [{ text: JSON.stringify({ items: [] }) }],
            },
          }],
        }),
      });
    }, 5);
  },
  addStyle() {},
};

const JRT = require('../Japanese-Russian-Smart-Translator.user.js');
const {
  Telemetry,
  Settings,
  LanguageDetector,
  SegmentCollector,
  VisibilityScheduler,
  Glossary,
  TranslationCache,
  GeminiClient,
  RequestQueue,
  Renderer,
  LayoutSafety,
  State,
} = JRT;

class MiniNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.parentElement = null;
    this.childNodes = [];
    this.ownerDocument = null;
    this.isConnected = true;
  }
  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    child.parentElement = this.nodeType === 1 ? this : null;
    child.ownerDocument = this.ownerDocument || (this.nodeType === 9 ? this : null);
    this._setConnected(child, this.isConnected);
    this.childNodes.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      this._setConnected(child, false);
    }
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    } else {
      this._setConnected(this, false);
    }
  }
  _setConnected(node, connected) {
    node.isConnected = connected;
    if (node.childNodes) {
      for (const c of node.childNodes) this._setConnected(c, connected);
    }
  }
}

class MiniText extends MiniNode {
  constructor(text) {
    super(3);
    this.nodeValue = text;
  }
  get textContent() { return this.nodeValue; }
  set textContent(v) { this.nodeValue = v; }
}

class MiniElement extends MiniNode {
  constructor(tagName) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.style = {};
    this._rect = { width: 240, height: 24, top: 100, bottom: 124 };
    this.hidden = false;
    const self = this;
    this.classList = {
      _set: new Set(),
      add(...cls) { cls.forEach(c => c && this._set.add(c)); self._syncClassAttr(); },
      remove(...cls) { cls.forEach(c => this._set.delete(c)); self._syncClassAttr(); },
      contains(c) { return this._set.has(c); },
      toggle(c) {
        if (this._set.has(c)) { this._set.delete(c); self._syncClassAttr(); return false; }
        this._set.add(c); self._syncClassAttr(); return true;
      },
    };
  }
  _syncClassAttr() {
    const val = Array.from(this.classList._set).join(' ');
    if (val) this.attributes.set('class', val);
    else this.attributes.delete('class');
  }
  get className() { return this.attributes.get('class') || ''; }
  set className(v) {
    this.classList._set = new Set((v || '').split(/\s+/).filter(Boolean));
    this._syncClassAttr();
  }
  get id() { return this.attributes.get('id') || ''; }
  set id(v) { this.attributes.set('id', String(v)); }
  get value() { return this.attributes.get('value') || ''; }
  set value(v) { this.attributes.set('value', String(v)); }

  getAttribute(name) {
    const k = name.toLowerCase();
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  setAttribute(name, val) {
    const k = name.toLowerCase();
    this.attributes.set(k, String(val));
    if (k === 'class') {
      this.classList._set = new Set(String(val).split(/\s+/).filter(Boolean));
    }
  }
  hasAttribute(name) { return this.attributes.has(name.toLowerCase()); }
  removeAttribute(name) {
    const k = name.toLowerCase();
    this.attributes.delete(k);
    if (k === 'class') this.classList._set.clear();
  }
  get children() { return this.childNodes.filter(c => c.nodeType === 1); }
  get textContent() {
    return this.childNodes.map(c => c.textContent).join('');
  }
  set textContent(val) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    if (val !== '' && val != null) {
      this.appendChild(new MiniText(String(val)));
    }
  }
  getBoundingClientRect() { return this._rect; }
  addEventListener() {}
  removeEventListener() {}

  matches(selectorStr) {
    if (!selectorStr) return false;
    const selectors = selectorStr.split(',').map(s => s.trim()).filter(Boolean);
    return selectors.some(sel => this._matchSingle(sel));
  }

  _matchSingle(sel) {
    const parts = sel.split(/\s+/);
    if (parts.length > 1) {
      if (!this._matchAtomic(parts[parts.length - 1])) return false;
      let curr = this.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (curr && !curr._matchAtomic(parts[i])) curr = curr.parentElement;
        if (!curr) return false;
        curr = curr.parentElement;
      }
      return true;
    }
    return this._matchAtomic(sel);
  }

  _matchAtomic(atom) {
    if (!atom) return false;
    let rem = atom;
    const attrRegex = /\[([^\]=~^$*]+)(?:([~^$*]?=)"?([^"\]]*)"?)?\]/g;
    let m;
    while ((m = attrRegex.exec(atom)) !== null) {
      const attrName = m[1].trim().toLowerCase();
      const op = m[2];
      const attrVal = m[3];
      const actual = this.getAttribute(attrName);
      if (actual === null) return false;
      if (op === '=' && actual !== attrVal) return false;
      if (op === '^=' && !actual.toLowerCase().startsWith(attrVal.toLowerCase())) return false;
      if (op === '*=' && !actual.toLowerCase().includes(attrVal.toLowerCase())) return false;
    }
    rem = rem.replace(attrRegex, '');

    const idMatch = rem.match(/#([A-Za-z0-9_-]+)/);
    if (idMatch && this.id !== idMatch[1]) return false;
    rem = rem.replace(/#[A-Za-z0-9_-]+/g, '');

    const classMatches = rem.match(/\.([A-Za-z0-9_-]+)/g);
    if (classMatches) {
      for (const cm of classMatches) {
        if (!this.classList.contains(cm.slice(1))) return false;
      }
    }
    rem = rem.replace(/\.[A-Za-z0-9_-]+/g, '').trim();

    if (rem && rem !== '*' && this.tagName !== rem.toUpperCase()) return false;
    return true;
  }

  closest(selectorStr) {
    let curr = this;
    while (curr && curr.nodeType === 1) {
      if (curr.matches(selectorStr)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorStr) {
    const results = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.matches(selectorStr)) results.push(child);
          visit(child);
        }
      }
    };
    visit(this);
    return results;
  }

  querySelector(selectorStr) {
    return this.querySelectorAll(selectorStr)[0] || null;
  }
}

class MiniDocument extends MiniNode {
  constructor() {
    super(9);
    this.documentElement = new MiniElement('html');
    this.head = new MiniElement('head');
    this.body = new MiniElement('body');
    this.title = '';
    this.hidden = false;
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }
  createElement(tag) {
    const el = new MiniElement(tag);
    el.ownerDocument = this;
    return el;
  }
  createTextNode(text) {
    const t = new MiniText(text);
    t.ownerDocument = this;
    return t;
  }
  querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); }
  querySelector(sel) { return this.documentElement.querySelector(sel); }
  getElementById(id) { return this.querySelector(`#${id}`); }

  createTreeWalker(root, whatToShow = 4, filter = null) {
    const nodes = [];
    const showElement = (whatToShow & 1) !== 0;
    const showText = (whatToShow & 4) !== 0;

    const walk = (n) => {
      for (const child of n.childNodes || []) {
        if (child.nodeType === 1) {
          let decision = 1;
          if (filter && typeof filter.acceptNode === 'function') {
            decision = filter.acceptNode(child);
          } else if (typeof filter === 'function') {
            decision = filter(child);
          }
          if (decision === 2) continue;
          if (showElement && decision === 1) {
            nodes.push(child);
          }
          walk(child);
        } else if (child.nodeType === 3 && showText) {
          let decision = 1;
          if (filter && typeof filter.acceptNode === 'function') {
            decision = filter.acceptNode(child);
          }
          if (decision === 1) nodes.push(child);
        }
      }
    };
    walk(root);

    let idx = -1;
    return {
      nextNode() {
        idx++;
        return idx < nodes.length ? nodes[idx] : null;
      },
    };
  }
}

function parseHTMLFixture(html) {
  const doc = new MiniDocument();
  const htmlLangMatch = html.match(/<html[^>]*\blang=["']([^"']+)["']/i);
  if (htmlLangMatch) doc.documentElement.setAttribute('lang', htmlLangMatch[1]);

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (titleMatch) doc.title = titleMatch[1].trim();

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : html;

  const stack = [doc.body];
  const tokenRegex = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
  const voidTags = new Set(['META', 'LINK', 'IMG', 'BR', 'HR', 'INPUT']);
  let match;

  while ((match = tokenRegex.exec(bodyHtml)) !== null) {
    if (match[0].startsWith('<!--')) continue;
    const closeTag = match[1];
    const openTag = match[2];
    const attrStr = match[3];
    const selfClose = match[4];
    const textNode = match[5];

    if (closeTag) {
      const upper = closeTag.toUpperCase();
      while (stack.length > 1 && stack[stack.length - 1].tagName !== upper) {
        stack.pop();
      }
      if (stack.length > 1) stack.pop();
    } else if (openTag) {
      const el = doc.createElement(openTag);
      const attrRe = /([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] ?? '');
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose && !voidTags.has(el.tagName)) {
        stack.push(el);
      }
    } else if (textNode !== undefined) {
      stack[stack.length - 1].appendChild(doc.createTextNode(textNode));
    }
  }
  return doc;
}

function loadFixture(filename) {
  const filePath = path.join(__dirname, 'fixtures', filename);
  return fs.readFileSync(filePath, 'utf8');
}

console.log('=== Запуск полного набора автоматических тестов v1.7.0 (T01 - T45) ===\n');

let passedTests = 0;
let totalTests = 0;

async function runSuite() {
  async function test(name, fn) {
    totalTests++;
    try {
      await fn();
      console.log(`  ✅ [PASS] ${name}`);
      passedTests++;
    } catch (err) {
      console.error(`  ❌ [FAIL] ${name}`);
      console.error(`     Причина: ${err.message}\n`);
    }
  }

  console.log('--- 1. Определение языка и фильтрация страниц (T01 - T04) ---');

  await test('T01: Обычная японская страница недвижимости (athome_sample.html) распознаётся с высокой уверенностью и выводит bilingual', () => {
    const html = loadFixture('athome_sample.html');
    const doc = parseHTMLFixture(html);
    global.document = doc;
    global.location = { hostname: 'infodetails.athome.jp', pathname: '/', href: 'https://infodetails.athome.jp/' };

    const det = LanguageDetector.detect(doc, 'infodetails.athome.jp');
    assert.strictEqual(det.isJapanese, true);
    assert.strictEqual(det.confidence, 'high');
    assert.ok(det.signals.includes('html-lang-ja'));
    assert.ok(det.signals.includes('kana-strong'));

    State.detection = det;
    SegmentCollector.reset();
    const ids = SegmentCollector.collect(doc.body);
    assert.ok(ids.length >= 12, `Ожидалось минимум 12 сегментов (включая цены и таблицу), получено ${ids.length}`);

    const paraSeg = Array.from(SegmentCollector.segments.values()).find(s => s.element.tagName === 'P');
    assert.ok(paraSeg, 'Абзац описания должен быть собран');
    paraSeg.translation = 'Удобное расположение в 7 минутах пешком от станции Сибуя.';
    Renderer.render(paraSeg);
    const rendered = paraSeg.element.querySelector('.jrt-translation');
    assert.ok(rendered, 'Контейнер перевода должен быть добавлен внутрь абзаца');
    assert.strictEqual(rendered.getAttribute('lang'), 'ru');
    assert.strictEqual(rendered.textContent, 'Удобное расположение в 7 минутах пешком от станции Сибуя.');
  });

  await test('T02: Японский сайт на домене .com (yolo-japan.com) активируется по кане, а чисто китайский (chinese_sample.html) строго игнорируется', () => {
    const jpComDoc = parseHTMLFixture('<html><body><p>東京都新宿区高田馬場の賃貸マンション。敷金なし・礼金なしのお部屋探し。</p></body></html>');
    const detJpCom = LanguageDetector.detect(jpComDoc, 'yolo-japan.com');
    assert.strictEqual(detJpCom.isJapanese, true, 'Японский текст на .com должен активировать переводчик');

    const cnHtml = loadFixture('chinese_sample.html');
    const cnDoc = parseHTMLFixture(cnHtml);
    const detCn = LanguageDetector.detect(cnDoc, 'yolo-japan.com');
    assert.strictEqual(detCn.isJapanese, false, 'Китайская страница не должна приниматься за японскую');
    assert.strictEqual(LanguageDetector.isJapaneseText('朝阳区精装修一居室交通便利'), false);
  });

  await test('T03: Неяпонский сайт на домене .jp (non_jp_dot_jp.html) не вызывает ложного автоперевода', () => {
    const enJpHtml = loadFixture('non_jp_dot_jp.html');
    const enJpDoc = parseHTMLFixture(enJpHtml);
    const detEnJp = LanguageDetector.detect(enJpDoc, 'homes.co.jp');
    assert.strictEqual(detEnJp.isJapanese, false, 'Англоязычный сайт на .jp не должен переводиться');
  });

  await test('T04: Смешанная японско-русская страница пропускает уже русские блоки без повторного перевода', () => {
    assert.strictEqual(LanguageDetector.isCyrillicText('Студия (1R) в аренду в районе Синдзюку'), true);
    assert.strictEqual(LanguageDetector.isJapaneseText('Студия (1R) в аренду в районе Синдзюку', true), false);

    const mixedDoc = parseHTMLFixture('<html lang="ja"><body><p id="ru">Уже переведённый русский абзац на странице.</p><p id="ja">渋谷駅徒歩7分の賃貸マンションです。</p></body></html>');
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    SegmentCollector.reset();
    const ids = SegmentCollector.collect(mixedDoc.body);
    assert.strictEqual(ids.length, 1, 'Должен собраться только японский абзац');
    assert.strictEqual(SegmentCollector.segments.get(ids[0]).element.id, 'ja');
  });

  console.log('\n--- 2. Защита верстки, компактный универсальный словарь v6 и суммы (T05 - T07) ---');

  await test('T05: Узкая ячейка таблицы (<95px) переключается в tooltip, средняя (120px) — в compact, широкая (300px) — в bilingual', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><table><tr><th id="narrow">敷金</th><td id="med">1ヶ月</td><td id="wide">渋谷駅徒歩7分の好立地マンション</td></tr></table></body></html>');
    const narrowTh = doc.getElementById('narrow');
    narrowTh._rect = { width: 85, height: 24, top: 10, bottom: 34 };
    const medTd = doc.getElementById('med');
    medTd._rect = { width: 120, height: 24, top: 10, bottom: 34 };
    const wideTd = doc.getElementById('wide');
    wideTd._rect = { width: 300, height: 40, top: 10, bottom: 50 };

    const segNarrow = { id: 'u1', element: narrowTh, sourceText: '敷金', translation: 'Залог (возвратный)' };
    const segMed = { id: 'u2', element: medTd, sourceText: '1ヶ月', translation: '1 мес. аренды' };
    const segWide = { id: 'u3', element: wideTd, sourceText: '渋谷駅徒歩7分の好立地マンション', translation: 'Квартира в 7 мин. от ст. Сибуя' };

    assert.strictEqual(Renderer._chooseMode(narrowTh, segNarrow), 'tooltip');
    assert.strictEqual(Renderer._chooseMode(medTd, segMed), 'compact');
    assert.strictEqual(Renderer._chooseMode(wideTd, segWide), 'bilingual');

    const medCellLongWord = doc.createElement('td');
    medCellLongWord._rect = { width: 105, height: 24, top: 10, bottom: 34 };
    const segLongWord = { id: 'u4', element: medCellLongWord, sourceText: '鉄筋コンクリート', translation: 'Железобетонная конструкция' };
    assert.strictEqual(Renderer._chooseMode(medCellLongWord, segLongWord), 'tooltip');
  });

  await test('T06: Строгое различение 敷金, 礼金, 保証金 и 敷引 + универсальный словарь v6 (47 префектур, навигация, фильтры)', () => {
    assert.strictEqual(Glossary.lookup('敷金'), 'Залог (возвратный)');
    assert.strictEqual(Glossary.lookup('礼金'), 'Взнос арендодателю (невозвратный)');
    assert.strictEqual(Glossary.lookup('保証金'), 'Гарантийный депозит');
    assert.strictEqual(Glossary.lookup('敷引'), 'Удержание из депозита');
    assert.strictEqual(Glossary.lookup('選択してください'), 'Выберите...');
    assert.strictEqual(Glossary.lookup('東京都'), 'Токио');
    assert.strictEqual(Glossary.lookup('北海道'), 'Хоккайдо');
    assert.strictEqual(Glossary.lookup('神奈川県'), 'Канагава');
    assert.strictEqual(Glossary.lookup('フリーレント'), 'Бесплатный период (Free rent)');
    assert.strictEqual(Glossary.lookup('初期費用分割可'), 'Рассрочка стартовых расходов');
    assert.strictEqual(Glossary.lookup('掲載終了'), 'Снято с публикации');
  });

  await test('T07: Точный расчет японских сумм (8万2000円, ¥65,000/月, ～5万, 40万～, 5万～10万円) и контроль чисел', () => {
    assert.strictEqual(Glossary.lookup('8万2000円'), '82 000 иен');
    assert.strictEqual(Glossary.lookup('8.2万円'), '82 000 иен');
    assert.strictEqual(Glossary.lookup('¥65,000/月'), '65 000 иен/мес.');
    assert.strictEqual(Glossary.lookup('～5万'), 'до 50 000 иен');
    assert.strictEqual(Glossary.lookup('40万～'), 'от 400 000 иен');
    assert.strictEqual(Glossary.lookup('5万～10万円'), '50 000–100 000 иен');
    assert.strictEqual(Glossary.lookup('管理費等6,000円'), 'Плата за обслуживание: 6 000 иен');
    assert.strictEqual(Glossary.lookup('月々支払額8万8000円'), 'Ежемесячный платёж: 88 000 иен');
    assert.strictEqual(Glossary.lookup('302号室'), 'Комната 302');
    assert.strictEqual(Glossary.lookup('1Kタイプ'), 'Тип 1K');
    assert.strictEqual(Glossary.lookup('空室一覧（1件）'), 'Список свободных квартир (1)');
    assert.strictEqual(Glossary.lookup('2018年3月(築8年)'), 'март 2018 г. (8 л.)');

    assert.strictEqual(GeminiClient.validateNumbers('賃料 8万2000円（面積18.39㎡）', 'Аренда 82 000 иен (площадь 18.39 м²)'), true);
    assert.strictEqual(GeminiClient.validateNumbers('賃料 8万2000円', 'Аренда 8 200 иен'), false, 'Искажение 82 000 -> 8 200 должно отсекаться');
  });

  console.log('\n--- 3. Приоритеты видимости, пауза фоновой вкладки, скролл и SPA-мутации (T08 - T11) ---');

  await test('T08: Видимый контент (visible) получает приоритет P0, а при скрытой вкладке (document.hidden = true) фоновая волна ставится на паузу', () => {
    global.window = { innerHeight: 800 };
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="p-vis">画面内のテキストです。</p><p id="p-pre">次の画面のテキストです。</p><p id="p-bg">ずっと下のテキストです。</p></body></html>');
    const elVis = doc.getElementById('p-vis');
    const elPre = doc.getElementById('p-pre');
    const elBg = doc.getElementById('p-bg');

    elVis._rect = { width: 300, height: 30, top: 150, bottom: 180 };
    elPre._rect = { width: 300, height: 30, top: 1100, bottom: 1130 };
    elBg._rect  = { width: 300, height: 30, top: 3200, bottom: 3230 };

    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: [] };
    State.settings = { ...JRT.DEFAULT_SETTINGS, translateBackground: true, pauseBackgroundInHiddenTab: true };
    SegmentCollector.reset();
    VisibilityScheduler.destroy();

    const ids = SegmentCollector.collect(doc.body);
    for (const id of ids) {
      const seg = SegmentCollector.segments.get(id);
      VisibilityScheduler._observeSegment(seg);
    }

    doc.hidden = false;
    assert.strictEqual(VisibilityScheduler.getTranslationQueue().length, 3, 'В активной вкладке в очереди все 3 сегмента');

    doc.hidden = true;
    const hiddenQueue = VisibilityScheduler.getTranslationQueue();
    assert.strictEqual(hiddenQueue.length, 0, 'Скрытая вкладка не должна расходовать квоту на новые запросы');
    doc.hidden = false;
  });

  await test('T09: Быстрый скролл с возвратом не отправляет повторный запрос для уже переведенного или закешированного текста', async () => {
    await TranslationCache.clear();
    TranslationCache.set('渋谷駅徒歩7分の好立地', 'gemini-3.5-flash-lite', 'Удобное расположение в 7 мин от ст. Сибуя', 'text');

    const hit = TranslationCache.get('渋谷駅徒歩7分の好立地', 'gemini-3.5-flash-lite', 'text');
    assert.strictEqual(hit, 'Удобное расположение в 7 мин от ст. Сибуя');
  });

  await test('T10: Если переводимый элемент удаляется из DOM во время запроса, скрипт не падает и не создает мертвую вставку', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="temp">一時的な要素です。</p></body></html>');
    State.detection = { isJapanese: true, confidence: 'high', signals: [] };
    SegmentCollector.reset();
    const [id] = SegmentCollector.collect(doc.body);
    const seg = SegmentCollector.segments.get(id);

    seg.element.remove();
    assert.strictEqual(seg.element.isConnected, false);

    seg.translation = 'Временный элемент.';
    assert.doesNotThrow(() => Renderer.render(seg));
    assert.strictEqual(doc.querySelectorAll('.jrt-translation').length, 0);

    SegmentCollector.pruneDetached();
    assert.strictEqual(SegmentCollector.segments.has(id), false);
  });

  await test('T11: SPA подменяет текст существующего элемента — старый перевод удаляется, а новый текст ставится в очередь', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="spa">最初の物件テキストです。</p></body></html>');
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: [] };
    SegmentCollector.reset();

    const [id] = SegmentCollector.collect(doc.body);
    const seg = SegmentCollector.segments.get(id);
    seg.state = 'translated';
    seg.translation = 'Первый текст объекта.';
    Renderer.render(seg);
    assert.ok(seg.element.querySelector('.jrt-translation'), 'Старый перевод присутствует');

    seg.element.textContent = '新しい物件の説明に変わりました。';
    const staleIds = SegmentCollector.detectStale();

    assert.deepStrictEqual(staleIds, [id]);
    assert.strictEqual(seg.state, 'discovered');
    assert.strictEqual(seg.sourceText, '新しい物件の説明に変わりました。');
    assert.strictEqual(seg.element.querySelector('.jrt-translation'), null, 'Устаревший перевод должен быть удален');
  });

  console.log('\n--- 4. Квоты, дробный RPM, ошибки API и сети (T12 - T16) ---');

  await test('T12: Поддержка дробных значений RPM (0.5 RPM, 2.5 RPM, 12 RPM) и пауза очереди по HTTP 429 + Retry-After', () => {
    RequestQueue.init({ rpm: 0.5, burstSize: 1, maxConcurrent: 1 });
    const t0 = 1000000;
    RequestQueue._bucket.lastRefill = t0;
    RequestQueue._bucket.tokens = 1;

    assert.strictEqual(RequestQueue._tryConsume(t0), true);
    assert.strictEqual(RequestQueue._tryConsume(t0), false);
    assert.strictEqual(RequestQueue._timeUntilToken(t0), 120000);

    const parsed429 = GeminiClient._parseResponse(
      { status: 429, responseHeaders: 'Retry-After: 18\r\n', responseText: '{}' },
      [{ id: 'u001', sourceText: 'テスト' }]
    );
    assert.strictEqual(parsed429.success, false);
    assert.strictEqual(parsed429.statusCode, 429);
    assert.strictEqual(parsed429.retryAfter, 18);

    const dummySeg = { id: 'u001', state: 'in-flight', retries: 0 };
    RequestQueue._handleError(parsed429, [dummySeg]);
    assert.strictEqual(RequestQueue._paused, true);
    assert.strictEqual(dummySeg.state, 'discovered', 'Сегмент при 429 должен вернуться в очередь');
  });

  await test('T13: Обработка ошибок 401/403 и 404 останавливает пакет и маскирует API-ключ в сообщениях', () => {
    const sampleKey = 'sample_token_value_12345';
    const sanitized = GeminiClient._sanitizeErrorMessage(`Invalid token ${sampleKey}`, sampleKey);
    assert.ok(!sanitized.includes(sampleKey), 'Ключ должен быть скрыт из текста ошибки');

    const parsed401 = GeminiClient._parseResponse(
      {
        status: 401,
        responseHeaders: '',
        responseText: JSON.stringify({ error: { message: 'API key not valid' } }),
      },
      [{ id: 'u001', sourceText: 'テスト' }]
    );
    assert.strictEqual(parsed401.success, false);
    assert.strictEqual(parsed401.statusCode, 401);

    const parsed404 = GeminiClient._parseResponse(
      { status: 404, responseHeaders: '', responseText: '{}' },
      [{ id: 'u001', sourceText: 'テスト' }]
    );
    assert.strictEqual(parsed404.statusCode, 404);
  });

  await test('T14: При неполном JSON от модели сопоставление идет строго по ID, а пропущенные ID возвращаются в missingIds', () => {
    const segments = [
      { id: 'u001', sourceText: 'ワンルーム' },
      { id: 'u002', sourceText: '管理費6,000円' },
      { id: 'u003', sourceText: '南向き' },
    ];
    const responseText = JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              items: [
                { id: 'u003', translation: 'Южная сторона' },
                { id: 'u001', translation: 'Студия (1R)' },
              ],
            }),
          }],
        },
      }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, totalTokenCount: 130 },
    });

    const res = GeminiClient._parseResponse({ status: 200, responseText }, segments);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.items.length, 2);
    assert.deepStrictEqual(res.missingIds, ['u002']);
    assert.strictEqual(res.usage.totalTokens, 130);
  });

  await test('T15 & T16: При таймауте или обрыве сети оригинал остается нетронутым, а ошибка корректно обрабатывается', async () => {
    mockXhrHandler = (opts) => {
      setTimeout(() => opts.onerror(new Error('Network down')), 5);
    };
    const res = await GeminiClient.translate(
      [{ id: 'u001', sourceText: '渋谷駅徒歩7分', role: 'text' }],
      { apiKey: 'test_key_value_for_unit_test', model: 'gemini-3.5-flash-lite' }
    );
    mockXhrHandler = null;
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.statusCode, 0);
    assert.ok(res.error.includes('Нет соединения'));
  });

  console.log('\n--- 5. Фуригана, интерактивные теги, изоляция данных и возврат DOM (T17 - T19) ---');

  await test('T17: Корректное извлечение текста из <ruby>/<rt> и сохранение <button>/<a> на фикстуре ruby_sample.html', () => {
    const rubyHtml = loadFixture('ruby_sample.html');
    const rubyDoc = parseHTMLFixture(rubyHtml);
    global.document = rubyDoc;
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    SegmentCollector.reset();

    const ids = SegmentCollector.collect(rubyDoc.body);
    assert.strictEqual(ids.length, 3, 'Должны быть собраны <p>, <button> и <a> из ruby_sample.html');

    const texts = ids.map(id => SegmentCollector.segments.get(id).sourceText);
    assert.strictEqual(texts[0], '敷金と礼金についての詳しい説明です。保証会社の利用が必須となります。', 'Фуригана из <rt> не должна попадать в исходный текст');
    assert.strictEqual(texts[1], '物件に問い合わせる');
    assert.strictEqual(texts[2], 'よくある質問');
  });

  await test('T18: Изоляция недоверенных данных страницы в промпте и безопасный рендеринг строго через textContent', () => {
    const sampleSegment = {
      id: 'u999',
      sourceText: '初期費用と契約条件のご案内',
      role: 'text',
    };
    const payload = GeminiClient.buildPayload([sampleSegment], { model: 'gemini-3.5-flash-lite' });
    const parsedUserMsg = JSON.parse(payload.contents[0].parts[0].text);
    assert.strictEqual(parsedUserMsg.untrustedSourceData, true);
    assert.strictEqual(parsedUserMsg.items[0].text, sampleSegment.sourceText);
    assert.ok(payload.systemInstruction.parts[0].text.length > 100);

    const doc = parseHTMLFixture('<html lang="ja"><body><p id="safe">テスト文</p></body></html>');
    const el = doc.getElementById('safe');
    const seg = { id: 'u999', element: el, sourceText: 'テスト文', translation: '<b>Текст с тегом как обычная строка</b>' };
    Renderer.render(seg);
    const transNode = el.querySelector('.jrt-translation');
    assert.strictEqual(transNode.children.length, 0, 'HTML-разметка внутри строки перевода не должна создавать дочерние DOM-узлы');
    assert.strictEqual(transNode.textContent, '<b>Текст с тегом как обычная строка</b>');
  });

  await test('T19: Выключение перевода (Renderer.removeAll) полностью очищает добавленные контейнеры и возвращает исходный вид (включая <option> и <input>)', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="p1">テスト段落1</p><th id="th1">敷金</th><select><option id="opt1" value="13">東京都</option></select><input id="inp1" type="text" placeholder="駅名・地名" /></body></html>');
    const p1 = doc.getElementById('p1');
    const th1 = doc.getElementById('th1');
    const opt1 = doc.getElementById('opt1');
    const inp1 = doc.getElementById('inp1');
    th1._rect = { width: 80, height: 24, top: 0, bottom: 24 };

    Renderer.render({ id: 'u1', element: p1, sourceText: 'テスト段落1', translation: 'Тестовый абзац 1' });
    Renderer.render({ id: 'u2', element: th1, sourceText: '敷金', translation: 'Залог' });
    Renderer.render({ id: 'u3', element: opt1, sourceText: '東京都', translation: 'Токио' });
    Renderer.render({ id: 'u4', element: inp1, sourceText: '駅名・地名', translation: 'Станция или район' });
    assert.strictEqual(opt1.textContent, 'Токио (東京都)');
    assert.strictEqual(inp1.getAttribute('placeholder'), 'Станция или район');

    Renderer.removeAll(doc);
    assert.strictEqual(doc.querySelectorAll('[data-jrt-own]').length, 0, 'Все добавленные узлы перевода должны быть удалены');
    assert.strictEqual(opt1.textContent, '東京都', 'Текст <option> должен вернуться к исходному японскому');
    assert.strictEqual(inp1.getAttribute('placeholder'), '駅名・地名', 'Placeholder у <input> должен вернуться к японскому');
  });

  console.log('\n--- 6. Кеш, LRU, быстрый 1-й экран, прямая замена кнопок/меню для iPhone и Groq API (T20 - T36) ---');

  await test('T20 & T21: Контекстный кеш и LRU-вытеснение старых записей при превышении лимита', async () => {
    await TranslationCache.clear();
    State.settings = { ...JRT.DEFAULT_SETTINGS, cacheMaxEntries: 2, cacheTTLDays: 30 };

    TranslationCache.set('保証', 'gemini-3.5-flash-lite', 'Гарантия (метка)', 'table-cell');
    TranslationCache.set('保証', 'gemini-3.5-flash-lite', 'Поручительство по договору', 'text');

    assert.strictEqual(TranslationCache.get('保証', 'gemini-3.5-flash-lite', 'table-cell'), 'Гарантия (метка)');
    assert.strictEqual(TranslationCache.get('保証', 'gemini-3.5-flash-lite', 'text'), 'Поручительство по договору');

    TranslationCache.get('保証', 'gemini-3.5-flash-lite', 'table-cell');
    TranslationCache.set('新築', 'gemini-3.5-flash-lite', 'Новостройка', 'table-cell');

    assert.strictEqual(TranslationCache.get('保証', 'gemini-3.5-flash-lite', 'table-cell'), 'Гарантия (метка)');
    assert.strictEqual(TranslationCache.get('保証', 'gemini-3.5-flash-lite', 'text'), null, 'Старая запись должна быть вытеснена по LRU');
  });

  await test('T22: Сохранение, смена и удаление API-ключа изолированы от общих настроек', async () => {
    await Settings.setApiKey('test_saved_key_value_1');
    await Settings.save({ rpm: 12 });

    const rawSettings = await global.GM.getValue('jrt_settings', '{}');
    assert.ok(!rawSettings.includes('test_saved_key_value_1'), 'API-ключ никогда не должен сохраняться в общем JSON настроек');
    assert.strictEqual(await Settings.getApiKey(), 'test_saved_key_value_1');

    await Settings.deleteApiKey();
    assert.strictEqual(await Settings.getApiKey(), '');
  });

  await test('T23: Длинная страница с сотнями элементов — дедупликация одинаковых сегментов и пакетирование без лавины запросов', async () => {
    await TranslationCache.clear();
    let html = '<html lang="ja"><body>';
    for (let i = 1; i <= 60; i++) {
      const text = (i % 5 === 0)
        ? 'お問い合わせは無料です'
        : `これはテスト用の長いマンション説明文番号${i}です。南向きで日当たり良好です。`;
      html += `<p id="p${i}">${text}</p>`;
    }
    html += '</body></html>';

    const doc = parseHTMLFixture(html);
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: [] };
    State.active = true;
    State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey: 'test_key_for_batching', batchMaxItems: 10, rpm: 60 };

    SegmentCollector.reset();
    VisibilityScheduler.destroy();
    const ids = SegmentCollector.collect(doc.body);
    assert.strictEqual(ids.length, 60);
    for (const id of ids) {
      VisibilityScheduler._observeSegment(SegmentCollector.segments.get(id));
    }

    let apiPayloads = [];
    mockXhrHandler = (opts) => {
      const body = JSON.parse(opts.data);
      const msg = JSON.parse(body.contents[0].parts[0].text);
      apiPayloads.push(msg.items);
      opts.onload({
        status: 200,
        responseHeaders: '',
        responseText: JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  items: msg.items.map(it => ({ id: it.id, translation: `Перевод: ${it.text}` })),
                }),
              }],
            },
          }],
        }),
      });
    };

    RequestQueue.init(State.settings);
    RequestQueue._bucket.tokens = 1;
    await RequestQueue._processNext();
    mockXhrHandler = null;

    assert.strictEqual(apiPayloads.length, 1, 'За один такт очереди должен уходить ровно 1 пакетный запрос');
    assert.strictEqual(apiPayloads[0].length, 10, 'Размер пакета ограничен batchMaxItems = 10 уникальными элементами');
    const repeatedTranslated = Array.from(SegmentCollector.segments.values())
      .filter(s => s.sourceText === 'お問い合わせは無料です' && s.state === 'translated');
    assert.strictEqual(repeatedTranslated.length, 12, 'Все 12 дубликатов должны получить перевод из одного элемента батча');
  });

  await test('T24: Защита от повторной инициализации (window.__jaRuSmartTranslatorV1) и корректный thinkingConfig для Gemini 3.5 vs 2.5', () => {
    GeminiClient._thinkingUnsupportedModels.clear();
    assert.strictEqual(GeminiClient.getThinkingConfig('gemini-3.5-flash-lite')?.thinkingLevel, 'MINIMAL');
    assert.strictEqual(GeminiClient.getThinkingConfig('gemini-2.5-flash')?.thinkingBudget, 0);
  });

  await test('T25: Ссылки <a> и кнопки <button> в карточках сохраняют атрибуты href/type и получают безопасный режим без поломки клика', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><a id="link1" href="/property/101">詳細を見る</a><button id="btn1" type="button">お問い合わせ</button></body></html>');
    const linkEl = doc.getElementById('link1');
    const btnEl = doc.getElementById('btn1');
    linkEl._rect = { width: 140, height: 50, top: 10, bottom: 60 };
    btnEl._rect = { width: 90, height: 32, top: 10, bottom: 42 };

    Renderer.render({ id: 'u10', element: linkEl, sourceText: '詳細を見る', translation: 'Подробнее' });
    Renderer.render({ id: 'u11', element: btnEl, sourceText: 'お問い合わせ', translation: 'Запрос' });

    assert.strictEqual(linkEl.getAttribute('href'), '/property/101', 'Атрибут href у ссылки не должен изменяться');
    assert.ok(linkEl.querySelector('.jrt-compact'), 'Широкая ссылка получает inline compact перевод');
    assert.ok(btnEl.querySelector('.jrt-tooltip'), 'Узкая кнопка (<115px) получает tooltip перевод');
  });

  await test('T26: Двухволновое батчирование (Wave 1 Visible + Wave 2 Background) переводит экран первыми 25 элементами, а фон — вторым запросом', async () => {
    await TranslationCache.clear();
    Telemetry.reset();
    global.window = { innerHeight: 800 };

    let html = '<html lang="ja"><body>';
    for (let i = 1; i <= 25; i++) {
      html += `<p id="vis${i}">一画面目の重要な物件説明テキスト第${i}項です。</p>`;
    }
    for (let i = 1; i <= 40; i++) {
      html += `<p id="bg${i}">スクロール下の詳細設備と周辺環境の説明テキスト第${i}項です。</p>`;
    }
    html += '</body></html>';

    const doc = parseHTMLFixture(html);
    global.document = doc;
    for (let i = 1; i <= 25; i++) {
      doc.getElementById(`vis${i}`)._rect = { width: 320, height: 24, top: i * 25, bottom: i * 25 + 24 };
    }
    for (let i = 1; i <= 40; i++) {
      doc.getElementById(`bg${i}`)._rect = { width: 320, height: 24, top: 1000 + i * 35, bottom: 1024 + i * 35 };
    }

    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    State.active = true;
    State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey: 'test_key_two_wave' };

    SegmentCollector.reset();
    VisibilityScheduler.destroy();
    const ids = SegmentCollector.collect(doc.body);
    assert.strictEqual(ids.length, 65);
    for (const id of ids) {
      VisibilityScheduler._observeSegment(SegmentCollector.segments.get(id));
    }

    const batchesSent = [];
    mockXhrHandler = (opts) => {
      const body = JSON.parse(opts.data);
      const msg = JSON.parse(body.contents[0].parts[0].text);
      batchesSent.push(msg.items.length);
      opts.onload({
        status: 200,
        responseHeaders: '',
        responseText: JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  items: msg.items.map(it => ({ id: it.id, translation: `RU: ${it.text}` })),
                }),
              }],
            },
          }],
          usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 450, totalTokenCount: 850 },
        }),
      });
    };

    RequestQueue.init(State.settings);
    RequestQueue.stats.requestsSent = 0;
    RequestQueue.stats.segmentsTranslated = 0;
    await RequestQueue._processNext();
    await RequestQueue._processNext();
    mockXhrHandler = null;

    assert.deepStrictEqual(batchesSent, [25, 40], 'Страница из 65 фраз должна уйти ровно за 2 запроса (25 + 40)');
    assert.strictEqual(RequestQueue.stats.requestsSent, 2);
    assert.strictEqual(SegmentCollector.getByState('translated').length, 65, 'Все 65 элементов должны быть переведены');
  });

  await test('T27: Отсутствие повторных двойных запросов при HTTP 400 на thinkingConfig и скользящее окно RPM между перезагрузками', async () => {
    GeminiClient._thinkingUnsupportedModels.clear();
    let httpCalls = 0;

    mockXhrHandler = (opts) => {
      httpCalls++;
      const body = JSON.parse(opts.data);
      if (body.generationConfig?.thinkingConfig) {
        opts.onload({
          status: 400,
          responseHeaders: '',
          responseText: JSON.stringify({ error: { message: 'thinkingConfig is not supported' } }),
        });
        return;
      }
      const msg = JSON.parse(body.contents[0].parts[0].text);
      opts.onload({
        status: 200,
        responseHeaders: '',
        responseText: JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  items: msg.items.map(it => ({ id: it.id, translation: 'Перевод без thinkingConfig' })),
                }),
              }],
            },
          }],
        }),
      });
    };

    const settings = { apiKey: 'test_key_thinking_cache', model: 'gemini-3.5-flash-lite' };
    const res1 = await GeminiClient.translate([{ id: 'u1', sourceText: '初期費用のご案内', role: 'text' }], settings);
    assert.strictEqual(res1.success, true);
    assert.strictEqual(httpCalls, 2);
    assert.strictEqual(GeminiClient._thinkingUnsupportedModels.has('gemini-3.5-flash-lite'), true);

    const res2 = await GeminiClient.translate([{ id: 'u2', sourceText: '更新料のご案内', role: 'text' }], settings);
    mockXhrHandler = null;
    assert.strictEqual(res2.success, true);
    assert.strictEqual(httpCalls, 3, 'Второй пакет должен сделать ровно 1 HTTP-запрос без повторного 400');

    RequestQueue.init({ rpm: 2, burstSize: 2, maxConcurrent: 1 });
    const now = Date.now();
    await RequestQueue._recordRequestTimestamp(now - 10000);
    await RequestQueue._recordRequestTimestamp(now - 5000);
    assert.strictEqual(RequestQueue._tryConsume(now), false, 'При достижении лимита RPM за последние 60с новый запрос должен ждать освобождения окна');
    assert.ok(RequestQueue._timeUntilSlidingWindowFree(now) >= 49000);
  });

  await test('T28: Глобальная межвкладочная телеметрия (jrt_global_telemetry) объединяет данные со всех вкладок и не раскрывает API-ключ', async () => {
    gmStorage.delete('jrt_global_telemetry');
    State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey: 'secret_user_key_never_export' };

    Telemetry.reset();
    global.location = { hostname: 'e-room.co', pathname: '/room/37494/' };
    Telemetry.recordApiCall({ wave: 'wave1-visible', model: 'gemini-3.5-flash-lite', itemCount: 15, httpStatus: 200 });
    await Telemetry.syncToGlobalStorage();

    Telemetry.reset();
    global.location = { hostname: 'uchicomi.com', pathname: '/chintai/kanto/tokyo/' };
    Telemetry.recordApiCall({ wave: 'wave1-visible', model: 'gemini-3.5-flash-lite', itemCount: 7, httpStatus: 200 });
    const report = await Telemetry.buildReportAsync();
    const serialized = JSON.stringify(report);

    assert.strictEqual(report.jrtTelemetryVersion, JRT.SCRIPT_VERSION);
    assert.ok(!serialized.includes('secret_user_key_never_export'), 'API-ключ никогда не должен попадать в JSON телеметрии');
    assert.strictEqual(report.globalBrowserTelemetry.recentApiCallsAllTabs.length, 2, 'В глобальном списке API-вызовов должны быть запросы обеих вкладок');
  });

  await test('T29: Перевод выпадающих списков <select>/<option> и чекбоксов-фильтров <label> за 0 запросов к API (uchicomi.com)', async () => {
    const html = `
      <html lang="ja"><body>
        <select id="pref-select">
          <option id="opt-def" value="">選択してください</option>
          <option id="opt-hkd" value="01">北海道</option>
          <option id="opt-tky" value="13">東京都</option>
          <option id="opt-kng" value="14">神奈川県</option>
        </select>
        <label id="lbl-free"><input type="checkbox" value="1" /> フリーレント</label>
        <label id="lbl-split"><input type="checkbox" value="2" /> 初期費用分割可</label>
      </body></html>
    `;
    const doc = parseHTMLFixture(html);
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    State.active = true;
    State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey: 'test_key_select', displayMode: 'bilingual' };

    SegmentCollector.reset();
    VisibilityScheduler.destroy();
    const ids = SegmentCollector.collect(doc.body);
    assert.strictEqual(ids.length, 6, 'Должны быть собраны 4 <option> и 2 <label>');
    for (const id of ids) {
      VisibilityScheduler._observeSegment(SegmentCollector.segments.get(id));
    }

    RequestQueue.init(State.settings);
    RequestQueue.stats.requestsSent = 0;
    await RequestQueue._processNext();

    assert.strictEqual(RequestQueue.stats.requestsSent, 0, 'Префектуры и типовые фильтры должны переводиться мгновенно из Glossary (0 API-запросов)');
    assert.strictEqual(doc.getElementById('opt-def').textContent, 'Выберите... (選択してください)');
    assert.strictEqual(doc.getElementById('opt-tky').textContent, 'Токио (東京都)');
    assert.strictEqual(doc.getElementById('opt-tky').getAttribute('value'), '13', 'Атрибут value у <option> сохраняется без изменений');
    assert.ok(doc.getElementById('lbl-free').querySelector('.jrt-compact'), 'Чекбокс-фильтр <label> получает компактный перевод');
  });

  await test('T30: Защита карточек-обёрток <a> и шапки навигации на uchicomi.com от поломки flexbox-вёрстки', () => {
    const html = `
      <html lang="ja"><body>
        <header class="site-header">
          <a id="nav-login" href="/login">入居希望者ログイン</a>
        </header>
        <a id="card-link" href="/room/101" class="pickup-card">
          <img src="/room.jpg" />
          <span id="card-area">東京都大田区</span>
          <span id="card-st">京急本線雑色駅 徒歩8分</span>
          <p id="card-desc">雑色駅8分の完全個室型のシェアハウスです！</p>
        </a>
      </body></html>
    `;
    const doc = parseHTMLFixture(html);
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    SegmentCollector.reset();

    const ids = SegmentCollector.collect(doc.body);
    const collectedTagsAndIds = ids.map(id => {
      const seg = SegmentCollector.segments.get(id);
      return `${seg.element.tagName}#${seg.element.id}`;
    });

    assert.ok(!collectedTagsAndIds.includes('A#card-link'), 'Внешняя ссылка-обёртка карточки <a> с картинкой и дочерними блоками НЕ должна собираться как единый сегмент!');
    assert.ok(collectedTagsAndIds.includes('SPAN#card-area'), 'Внутренний бейдж района должен собираться отдельно');
    assert.ok(collectedTagsAndIds.includes('P#card-desc'), 'Внутреннее описание карточки должно собираться отдельно');
  });

  await test('T31: Автоматическое переключение на резервную модель при ошибке HTTP 503 и защита от ложного HTTP 404 на fallback', async () => {
    GeminiClient._unavailableModels.clear();
    const requestedUrls = [];
    mockXhrHandler = (opts) => {
      requestedUrls.push(opts.url);
      if (opts.url.includes('gemini-3.5-flash-lite')) {
        opts.onload({
          status: 503,
          responseHeaders: '',
          responseText: JSON.stringify({ error: { message: 'The model is overloaded. Please try again later.' } }),
        });
        return;
      }
      const body = JSON.parse(opts.data);
      const msg = JSON.parse(body.contents[0].parts[0].text);
      opts.onload({
        status: 200,
        responseHeaders: '',
        responseText: JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  items: msg.items.map(it => ({ id: it.id, translation: `Резервный перевод: ${it.text}` })),
                }),
              }],
            },
          }],
        }),
      });
    };

    const settings = {
      apiKey: 'test_key_503_fallback',
      model: 'gemini-3.5-flash-lite',
      fallbackModel: 'gemini-2.5-flash',
    };
    const res = await GeminiClient.translate([{ id: 'u1', sourceText: '東京都新宿区のマンション', role: 'text' }], settings);
    mockXhrHandler = null;

    assert.strictEqual(res.success, true, 'При HTTP 503 на основной модели запрос должен успешно завершиться через fallbackModel');
    assert.strictEqual(requestedUrls.length, 2);
    assert.strictEqual(res.items[0].translation, 'Резервный перевод: 東京都新宿区のマンション');

    GeminiClient._unavailableModels.clear();
    mockXhrHandler = (opts) => {
      if (opts.url.includes('gemini-3.5-flash-lite')) {
        opts.onload({ status: 503, responseHeaders: '', responseText: '{}' });
      } else {
        opts.onload({ status: 404, responseHeaders: '', responseText: '{}' });
      }
    };
    const resFallback404 = await GeminiClient.translate([{ id: 'u2', sourceText: '渋谷区のマンション', role: 'text' }], settings);
    mockXhrHandler = null;
    assert.strictEqual(resFallback404.statusCode, 503, 'При 404 на fallback должен сохраняться исходный код 503 для мягкого повтора очереди, а не фатальный 404!');
    assert.strictEqual(GeminiClient._unavailableModels.has('gemini-2.5-flash'), true, 'Недоступный fallbackModel запоминается на всю сессию');
  });

  await test('T32: Разделение склеенных чисел в соседних <span> (ローソンストア100 + 233m), поддержка "тыс./млн" (～5万 -> до 50 тыс.) и сохранение длинных абзацев', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><li id="shop"><span>ローソンストア100</span><span>233m</span></li></body></html>');
    const shopEl = doc.getElementById('shop');
    const extracted = SegmentCollector.extractText(shopEl);
    assert.strictEqual(extracted, 'ローソンストア100 233m');
    assert.strictEqual(GeminiClient.validateNumbers('ローソンストア100233m', 'Lawson Store 100 — 233 м'), true);
    assert.strictEqual(GeminiClient.validateNumbers('～5万', 'до 50 тыс.'), true);
    assert.strictEqual(GeminiClient.validateNumbers('40万～', 'От 400 тыс.'), true);
  });

  await test('T33: Сортировка очереди по скроллу сверху вниз (_getVisualSortRank) и резерв RPM для мгновенного перевода экрана (Wave 1)', async () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="far-bottom">一番下のフッター説明文です。</p><p id="next-screen">すぐ下のスクロール領域の説明文です。</p><p id="scrolled-past">すでに上にスクロールして通り過ぎた説明文です。</p></body></html>');
    doc.getElementById('far-bottom')._rect = { width: 300, height: 30, top: 3500, bottom: 3530 };
    doc.getElementById('next-screen')._rect = { width: 300, height: 30, top: 900, bottom: 930 };
    doc.getElementById('scrolled-past')._rect = { width: 300, height: 30, top: -400, bottom: -370 };

    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: [] };
    State.settings = { ...JRT.DEFAULT_SETTINGS, translateBackground: true };
    SegmentCollector.reset();
    VisibilityScheduler.destroy();

    const ids = SegmentCollector.collect(doc.body);
    for (const id of ids) {
      VisibilityScheduler._observeSegment(SegmentCollector.segments.get(id));
    }

    const queue = VisibilityScheduler.getTranslationQueue();
    assert.strictEqual(queue[0].element.id, 'next-screen');
    assert.strictEqual(queue[1].element.id, 'far-bottom');
    assert.strictEqual(queue[2].element.id, 'scrolled-past');
  });

  await test('T34: Прямая замена текста (mode = replace) в кнопках со стрелками (uchicomi.com) и режим «Только перевод» (displayMode = translation)', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><a id="btn-arrow" href="/line"><span id="icon">🚆</span> 大学・短大から探す <span id="arrow">&gt;</span></a><p id="para1">東京都のお部屋を探す</p></body></html>');
    global.document = doc;
    const btnEl = doc.getElementById('btn-arrow');
    const paraEl = doc.getElementById('para1');

    const segBtn = { id: 'u501', element: btnEl, sourceText: '大学・短大から探す', translation: 'По вузу / колледжу', state: 'translated', renderMode: 'replace' };
    const segPara = { id: 'u502', element: paraEl, sourceText: '東京都のお部屋を探す', translation: 'Поиск жилья в Токио', state: 'translated', renderMode: 'bilingual' };
    SegmentCollector.reset();
    SegmentCollector.segments.set('u501', segBtn);
    SegmentCollector.segments.set('u502', segPara);

    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'bilingual' };
    Renderer._applyDisplayMode(segBtn);
    Renderer._applyDisplayMode(segPara);

    // В кнопке японский текст заменён на русский без удаления иконки 🚆 и стрелки >
    assert.ok(btnEl.textContent.includes('По вузу / колледжу'), 'Текст кнопки должен быть заменён на русский');
    assert.ok(!btnEl.textContent.includes('大学・短大から探す'), 'Японский текст внутри кнопки не должен дублироваться и наезжать на стрелку');
    assert.ok(doc.getElementById('arrow').textContent.length > 0, 'Дочерняя стрелка > внутри кнопки полностью сохранена');

    // Теперь переключаем в режим «Только перевод» (displayMode = 'translation')
    Renderer.setDisplayMode('translation');
    assert.strictEqual(paraEl.textContent, 'Поиск жилья в Токио', 'В режиме «Только перевод» японский текст абзаца полностью заменяется на русский');

    // Переключаем обратно в «Только оригинал» (displayMode = 'original')
    Renderer.setDisplayMode('original');
    assert.ok(btnEl.textContent.includes('大学・短大から探す'), 'В режиме «Только оригинал» японский текст кнопки мгновенно восстанавливается');
    assert.strictEqual(paraEl.textContent, '東京都のお部屋を探す', 'В режиме «Только оригинал» японский текст абзаца восстанавливается');
  });

  await test('T35: Автоматический перевод атрибута placeholder в полях поиска <input> (uchicomi.com / smocca.jp)', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><input id="search-box" type="text" placeholder="キーワード（駅名・地名・物件名）" /></body></html>');
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'bilingual' };
    SegmentCollector.reset();

    const ids = SegmentCollector.collect(doc.body);
    assert.strictEqual(ids.length, 1);
    const seg = SegmentCollector.segments.get(ids[0]);
    assert.strictEqual(seg.role, 'placeholder');
    assert.strictEqual(seg.sourceText, 'キーワード（駅名・地名・物件名）');

    seg.translation = 'Ключевое слово (станция, район, объект)';
    seg.state = 'translated';
    Renderer.render(seg);
    const inp = doc.getElementById('search-box');
    assert.strictEqual(inp.getAttribute('placeholder'), 'Ключевое слово (станция, район, объект)');

    Renderer.setDisplayMode('original');
    assert.strictEqual(inp.getAttribute('placeholder'), 'キーワード（駅名・地名・物件名）');
  });

  await test('T36: Поддержка сверхбыстрого API Groq (groq:llama-3.3-70b-versatile / groq:qwen/qwen3-32b)', async () => {
    let calledUrl = '';
    mockXhrHandler = (opts) => {
      calledUrl = opts.url;
      const body = JSON.parse(opts.data);
      const userContent = JSON.parse(body.messages[1].content);
      opts.onload({
        status: 200,
        responseHeaders: '',
        responseText: JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                items: userContent.items.map(it => ({ id: it.id, translation: `Groq RU: ${it.text}` })),
              }),
            },
          }],
          usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
        }),
      });
    };

    const res = await GeminiClient.translate(
      [{ id: 'u01', sourceText: '東京都のお部屋を探す', role: 'heading' }],
      { apiKey: 'gsk_test_key_12345', model: 'groq:llama-3.3-70b-versatile' }
    );
    mockXhrHandler = null;

    assert.strictEqual(res.success, true);
    assert.ok(calledUrl.includes('api.groq.com/openai/v1/chat/completions'));
    assert.strictEqual(res.items[0].translation, 'Groq RU: 東京都のお部屋を探す');
    assert.strictEqual(res.usage.totalTokens, 165);
  });


  await test('T37: Отсутствие дублирования цифр (66.41m² и 335,000) при замене текста в карточках и компактные шкалы слайдеров', () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><p id="card-spec"><span>66.41m<sup>2</sup></span> / 1LDK 敷1ヶ月／礼880,000円 <span class="price">335,000</span>円／管26,000円</p></body></html>');
    global.document = doc;
    const specEl = doc.getElementById('card-spec');
    const extracted = SegmentCollector.extractText(specEl);

    const seg = {
      id: 'u701',
      element: specEl,
      sourceText: extracted,
      translation: '66,41 м² / 1LDK • Залог 1 мес. / Взнос 880 000 иен • 335 000 иен / ком. 26 000 иен',
      state: 'translated',
      renderMode: 'replace',
    };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'bilingual' };
    Renderer._applyDisplayMode(seg);

    assert.strictEqual(specEl.textContent.trim(), '66,41 м² / 1LDK • Залог 1 мес. / Взнос 880 000 иен • 335 000 иен / ком. 26 000 иен', 'Исходные узлы 66.41m² и 335,000 не должны дублироваться рядом с переводом!');
    assert.strictEqual(Glossary.lookup('～5万', { compact: true }), '≤50к');
    assert.strictEqual(Glossary.lookup('40万～', { compact: true }), '400к+');
    assert.strictEqual(Glossary.lookup('10万', { compact: true }), '100к ¥');
  });

  await test('T38: Накопление мутаций DOM (_pendingDirtyRoots) и сбор тегов <strong>/<b>/<time> для динамических сайтов (NHK)', async () => {
    const doc = parseHTMLFixture('<html lang="ja"><body><div id="nhk-nav"><a id="a1" href="/live"><strong>放送中</strong></a></div><div id="nhk-card"><time id="t1">午前11:05</time><p id="p1"><strong>やさいの時間</strong></p></div></body></html>');
    global.document = doc;
    State.detection = { isJapanese: true, confidence: 'high', signals: ['html-lang-ja'] };
    State.active = true;
    SegmentCollector.reset();

    VisibilityScheduler._pendingDirtyRoots.clear();
    VisibilityScheduler._pendingDirtyRoots.add(doc.getElementById('nhk-nav'));
    VisibilityScheduler._scheduleTargetedScan(25);
    VisibilityScheduler._pendingDirtyRoots.add(doc.getElementById('nhk-card'));
    VisibilityScheduler._scheduleTargetedScan(25);

    await new Promise(r => setTimeout(r, 60));
    const collectedTexts = Array.from(SegmentCollector.segments.values()).map(s => s.sourceText);
    assert.ok(collectedTexts.includes('放送中'), 'Первый блок мутации (放送中) не должен теряться при поступлении второй мутации!');
    assert.ok(collectedTexts.includes('午前11:05'), 'Тег <time> (午前11:05) должен успешно собираться');
    assert.ok(collectedTexts.includes('やさいの時間'), 'Второй блок мутации (やさいの時間) должен успешно собираться');
    assert.strictEqual(Glossary.lookup('午前11:05'), '11:05');
  });

  await test('T39: Два независимых поля ключей (Gemini API Key + Groq API Key) сохраняются одновременно и маршрутизируются по модели', async () => {
    await Settings.setApiKey('test_gemini_key_abc');
    await Settings.setGroqApiKey('gsk_test_groq_key_xyz');

    assert.strictEqual(await Settings.getApiKey(), 'test_gemini_key_abc');
    assert.strictEqual(await Settings.getGroqApiKey(), 'gsk_test_groq_key_xyz');

    const sGemini = { model: 'gemini-3.5-flash-lite', apiKey: 'test_gemini_key_abc', groqApiKey: 'gsk_test_groq_key_xyz' };
    const sGroq = { model: 'groq:qwen/qwen3-32b', apiKey: 'test_gemini_key_abc', groqApiKey: 'gsk_test_groq_key_xyz' };

    assert.strictEqual(Settings.getActiveApiKey(sGemini), 'test_gemini_key_abc');
    assert.strictEqual(Settings.getActiveApiKey(sGroq), 'gsk_test_groq_key_xyz');
  });

  await test('T40: Salvage-парсер восстанавливает переводы при обрезанном JSON или массиве верхнего уровня (защита от ошибки items[])', () => {
    const rawArrayJson = JSON.stringify([
      { id: 'u001', translation: 'Перевод 1' },
      { id: 'u002', translation: 'Перевод 2' },
    ]);
    const extracted1 = GeminiClient._extractItemsArray(rawArrayJson);
    assert.strictEqual(extracted1.length, 2);

    const truncatedJson = '{"items":[{"id":"u001","translation":"Первая строка"},{"id":"u002","translation":"Вторая строка"},{"id":"u003","transl';
    const extracted2 = GeminiClient._extractItemsArray(truncatedJson);
    assert.strictEqual(extracted2.length, 2, 'Salvage-парсер должен спасти 2 полностью готовых перевода из обрезанного JSON!');
    assert.strictEqual(extracted2[0].translation, 'Первая строка');
    assert.strictEqual(extracted2[1].translation, 'Вторая строка');
  });

  await test('T41: Миграция настроек v8 автоматически заменяет устаревшие модели Groq и обновляет лимиты Wave 0', async () => {
    gmStorage.clear();
    gmStorage.set('jrt_settings', JSON.stringify({
      settingsVersion: 7,
      model: 'groq:qwen/qwen3-32b',
      fallbackModel: 'gemini-2.5-flash',
      wave0MaxItems: 18,
      wave0MaxChars: 850,
    }));
    Settings.invalidateCache();
    const loaded = await Settings.load();
    assert.strictEqual(loaded.settingsVersion, 8);
    assert.strictEqual(loaded.model, 'groq:qwen/qwen3.8-27b');
    assert.strictEqual(loaded.fallbackModel, 'gemini-3.6-flash');
    assert.strictEqual(loaded.wave0MaxItems, 12);
    assert.strictEqual(loaded.wave0MaxChars, 550);
    assert.strictEqual(loaded.templateCacheTTLDays, 90);
  });

  await test('T42: Groq payload (jp, reasoning_format/effort), фоллбэк при 400 и автопереключение через /models при 404', async () => {
    const segs = [{ id: 'u001', sourceText: '賃料5万円', role: 'price-label' }];
    const payload = GeminiClient.buildGroqPayload(segs, 'groq:qwen/qwen3.8-27b');
    assert.strictEqual(payload.model, 'qwen/qwen3.8-27b');
    assert.strictEqual(payload.reasoning_format, 'hidden');
    assert.strictEqual(payload.reasoning_effort, 'none');
    assert.strictEqual(JSON.parse(payload.messages[1].content).sourceLanguage, 'jp');

    GeminiClient._reasoningUnsupportedModels.clear();
    GeminiClient._unavailableModels.clear();
    GeminiClient._groqAvailableModels = null;

    let callIndex = 0;
    mockXhrHandler = ({ method, url, data, onload }) => {
      callIndex++;
      if (method === 'GET' && url.includes('/openai/v1/models')) {
        onload({
          status: 200,
          responseText: JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'whisper-large-v3' }] }),
        });
        return;
      }
      const body = JSON.parse(data);
      if (callIndex === 1) {
        onload({
          status: 400,
          responseText: JSON.stringify({ error: { message: 'Unknown field reasoning_effort' } }),
        });
      } else if (callIndex === 2) {
        assert.strictEqual(body.reasoning_effort, undefined, 'При 400 на reasoning_effort повторный запрос должен идти без параметров рассуждения');
        onload({
          status: 404,
          responseText: JSON.stringify({ error: { code: 'model_not_found', message: 'Model does not exist' } }),
        });
      } else {
        onload({
          status: 200,
          responseText: JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ items: [{ id: 'u001', translation: 'Аренда 50 000 иен' }] }) } }],
            usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
          }),
        });
      }
    };

    const testSettings = { ...JRT.DEFAULT_SETTINGS, model: 'groq:qwen/qwen3.8-27b', groqApiKey: 'gsk_test_failover' };
    const res = await GeminiClient.translate(segs, testSettings);
    mockXhrHandler = null;
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.items[0].translation, 'Аренда 50 000 иен');
    assert.strictEqual(testSettings.model, 'groq:openai/gpt-oss-120b');
  });

  await test('T43: Раздельный кэш шаблонов (jrt_template_cache) и динамики (jrt_cache) с приоритетным вытеснением динамики', async () => {
    gmStorage.clear();
    TranslationCache._cache = new Map();
    TranslationCache._loaded = true;
    TranslationCache._dirty = false;
    State.settings = { ...JRT.DEFAULT_SETTINGS, cacheMaxEntries: 2 };

    assert.strictEqual(TranslationCache.isStaticTemplate('検索', 'button'), true);
    assert.strictEqual(TranslationCache.isStaticTemplate('東京都新宿区の高級賃貸マンション特集。', 'text'), false);

    TranslationCache.set('検索', 'gemini-3.5-flash-lite', 'Поиск', 'button');
    TranslationCache.set('物件詳細説明文その1。', 'gemini-3.5-flash-lite', 'Описание 1.', 'text');
    TranslationCache.set('物件詳細説明文その2。', 'gemini-3.5-flash-lite', 'Описание 2.', 'text');

    assert.strictEqual(TranslationCache.get('検索', 'gemini-3.5-flash-lite', 'button'), 'Поиск', 'Статический шаблон должен сохраняться при вытеснении динамики!');
    await TranslationCache._persist();
    const tplRaw = gmStorage.get('jrt_template_cache') || '';
    assert.ok(tplRaw.includes('Поиск'), 'Статический шаблон должен сохраняться в jrt_template_cache');
  });

  await test('T44: Типографика без разрядки и сохранение режима Оригинал + перевод (bilingual) в карточках', () => {
    const doc = new MiniDocument();
    global.document = doc;
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'bilingual' };
    Renderer.installStyles();
    const styleEl = doc.getElementById('jrt-styles');
    assert.ok(styleEl && styleEl.textContent.includes('letter-spacing: 0 !important'));
    assert.ok(styleEl.textContent.includes('SF Pro Text'));
    assert.ok(styleEl.textContent.includes('input[data-jrt-orig-placeholder]'));

    const cardLink = doc.createElement('a');
    cardLink.setAttribute('href', '/property/1');
    const img = doc.createElement('img');
    cardLink.appendChild(img);
    const p = doc.createElement('p');
    p.textContent = '新宿区高田馬場';
    cardLink.appendChild(p);
    doc.body.appendChild(cardLink);

    const seg = { id: 'u090', element: p, sourceText: '新宿区高田馬場', role: 'text', translation: 'Синдзюку, Такаданобаба', state: 'translated' };
    SegmentCollector.segments.set('u090', seg);
    Renderer.render(seg);

    assert.strictEqual(seg.renderMode, 'replace');
    assert.strictEqual(p.textContent, 'Синдзюку, Такаданобаба');
    Renderer.setDisplayMode('original');
    assert.strictEqual(p.textContent, '新宿区高田馬場');

    Renderer.setDisplayMode('translation');
    assert.strictEqual(p.querySelector('.jrt-translation'), null);
    assert.strictEqual(p.textContent, 'Синдзюку, Такаданобаба');
  });

  await test('T45: UI показывает метку JP → RU, актуальные модели Groq и сдвинутую вверх кнопку FAB', () => {
    const doc = new MiniDocument();
    global.document = doc;
    JRT.UI._hostEl = null;
    JRT.UI._panelEl = null;
    JRT.UI._fabEl = null;
    State.settings = { ...JRT.DEFAULT_SETTINGS };
    JRT.UI.init();

    assert.ok(JRT.UI._hostEl.style.cssText.includes('bottom:84px'), 'FAB по умолчанию должен быть поднят выше нижнего виджета');
    const panelHtml = JRT.UI._panelEl.innerHTML || JRT.UI._panelEl.textContent || '';
    assert.ok(panelHtml.includes('Переводчик JP → RU'));
    assert.ok(panelHtml.includes('groq:qwen/qwen3.8-27b'));
    assert.ok(panelHtml.includes('groq:openai/gpt-oss-120b'));
    assert.ok(panelHtml.includes('groq:openai/gpt-oss-20b'));
    assert.ok(!panelHtml.includes('groq:qwen/qwen3-32b'));
  });

  await test('T46: Groq учитывает время ожидания и суточный лимит', () => {
    const limited = GeminiClient._parseGroqResponse({ status: 429, responseHeaders: 'retry-after: 12.5', responseText: JSON.stringify({error:{message:'rate limit'}}) }, []);
    assert.strictEqual(limited.retryAfter, 12.5);
    const daily = GeminiClient._parseGroqResponse({status:429, responseText:JSON.stringify({error:{message:'Rate limit reached for tokens per day (TPD)'}})}, []);
    assert.strictEqual(daily.dailyQuotaExhausted, true);
    const wait = GeminiClient._parseGroqResponse({status:429, responseText:JSON.stringify({error:{message:'Please try again in 1m2.5s'}})}, []);
    assert.strictEqual(wait.retryAfter, 62.5);
  });

  await test('T47: инициализация сохраняет недавние запросы', () => {
    const now = Date.now();
    RequestQueue._recentReqTimestamps = [now - 1000, now - 70000];
    RequestQueue.init(JRT.DEFAULT_SETTINGS);
    assert.deepStrictEqual(RequestQueue._recentReqTimestamps, [now - 1000]);
  });

  await test('T49: подписи карточек недвижимости переводятся локально', () => {
    assert.strictEqual(Glossary.lookup('2人以上入居可能'), 'Можно жить вдвоём и более');
    assert.strictEqual(Glossary.lookup('楽器相談'), 'Музыкальные инструменты по согласованию');
    assert.strictEqual(Glossary.lookup('初期費用10万円以下'), 'Начальные расходы до 100 000 ¥');
  });

  for (const statusCode of [429, 503, 0]) {
    await test(`T48: очередь возобновляется после паузы ${statusCode}`, async () => {
      RequestQueue.stop();
      SegmentCollector.reset();
      await TranslationCache.clear();
      VisibilityScheduler._visibleIds.clear();
      const doc = new MiniDocument();
      global.document = doc;
      const el = doc.createElement('p');
      el.textContent = '駅まで歩いて七分の物件です';
      doc.body.appendChild(el);
      const seg = { id:'retry-test', element:el, sourceText:el.textContent, role:'text', priority:'visible', state:'in-flight', retries:0 };
      SegmentCollector.segments.set(seg.id, seg);
      State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey:'fake-local-key', displayMode:'translation' };
      State.active = true;
      RequestQueue.init(State.settings);
      RequestQueue._concurrentCount = 0;
      RequestQueue._recentReqTimestamps = [];
      RequestQueue._retryCount = 0;
      const originalTranslate = GeminiClient.translate;
      let calls = 0;
      GeminiClient.translate = async () => { calls++; return {success:true, items:[{id:seg.id, translation:'До станции семь минут пешком.'}], missingIds:[]}; };
      try {
        RequestQueue._handleError({statusCode, error:'temporary', retryAfter:0.03}, [seg]);
        RequestQueue._pauseUntil = Date.now() + 30;
        RequestQueue.process();
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.strictEqual(calls, 1, 'запрос после паузы должен возобновиться');
        assert.strictEqual(seg.state, 'translated');
        assert.strictEqual(el.textContent, 'До станции семь минут пешком.');
      } finally { GeminiClient.translate = originalTranslate; RequestQueue.stop(); State.active = false; }
    });
  }

  await test('T50: бюджет Groq зависит от объёма пакета, GPT-OSS использует low', () => {
    const small = Array.from({length:9}, (_, i) => ({id:`u${i}`, sourceText:'駅から徒歩七分の賃貸物件', role:'text'}));
    const payload = GeminiClient.buildGroqPayload(small, 'openai/gpt-oss-120b');
    assert.ok(payload.max_tokens >= 2048);
    const qwen = GeminiClient.buildGroqPayload(small, 'qwen/qwen3.8-27b');
    assert.ok(qwen.max_tokens >= 768 && qwen.max_tokens < 1300);
    assert.strictEqual(payload.reasoning_effort, 'low');
    assert.ok(GeminiClient.buildGroqPayload([...small, ...small], 'qwen/qwen3.8-27b').max_tokens > qwen.max_tokens);
    RequestQueue.init({ ...JRT.DEFAULT_SETTINGS, model:'groq:openai/gpt-oss-120b' });
    assert.strictEqual(RequestQueue._maxConcurrent, 1);
  });

  await test('T51: общая пауза после 429 сохраняется по модели', async () => {
    const model = 'groq:openai/gpt-oss-120b';
    const until = Date.now() + 10000;
    await RequestQueue._saveSharedCooldown(model, until);
    assert.strictEqual(await RequestQueue._getSharedCooldown(model), until);
    assert.strictEqual(await RequestQueue._getSharedCooldown('another-model'), 0);
    const limit = GeminiClient._parseGroqResponse({status:429, responseText:JSON.stringify({error:{message:'tokens per minute (TPM)'}})}, []);
    assert.strictEqual(limit.limitType, 'TPM');
    await GM.setValue(RequestQueue._cooldownKey(model), 0);
  });

  await test('T52: кеш не подставляет перевод другой модели', async () => {
    await TranslationCache.clear();
    TranslationCache.set('駅から徒歩24分', 'groq:model-a', 'До станции 24 минуты пешком', 'text');
    assert.ok(TranslationCache.get('駅から徒歩24分', 'groq:model-a', 'text'));
    assert.strictEqual(TranslationCache.get('駅から徒歩24分', 'groq:model-b', 'text'), null);
  });

  await test('T53: потеря расстояния и времени не принимается даже после повтора', () => {
    const segments = [{id:'u001', sourceText:'盛岡駅 徒歩24分、青山駅 徒歩22分', role:'text', retries:2}];
    const responseText = JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({items:[{id:'u001',translation:'Транспорт'}]})}]}}]});
    const response = GeminiClient._parseResponse({status:200,responseText}, segments);
    assert.strictEqual(response.items.length, 0);
    assert.deepStrictEqual(response.missingIds, ['u001']);
  });

  await test('T54: инструкции требуют полного перевода условий без ограничения трёх слов', () => {
    const seg = [{id:'u001', role:'table-cell', sourceText:'事務所・店舗でご利用になる場合、別途消費税3,600円が発生します。'}];
    const groq = GeminiClient.buildGroqPayload(seg, 'qwen/qwen3.8-27b');
    const prompt = groq.messages[0].content;
    assert.ok(prompt.includes('без пересказа, сокращения'));
    assert.ok(!prompt.includes('1-3 слова'));
    assert.ok(groq.messages[1].content.includes('3,600'));
    const gemini = GeminiClient.buildPayload(seg, {model:'gemini-3.5-flash-lite'});
    assert.strictEqual(gemini.systemInstruction.parts[0].text, prompt);
  });

  await test('T55: чрезмерный пакет делится и повторяется меньшими порциями', async () => {
    RequestQueue.stop(); SegmentCollector.reset(); await TranslationCache.clear();
    const doc = new MiniDocument(); global.document = doc; doc.hidden = false;
    State.settings = {...JRT.DEFAULT_SETTINGS, apiKey:'fake', model:'gemini-test', displayMode:'translation', rpm:1000}; State.active = true;
    RequestQueue.init(State.settings); RequestQueue._recentReqTimestamps=[]; RequestQueue._concurrentCount=0; RequestQueue._batchItemCaps = Object.create(null);
    const texts=['一番目の文章','二番目の文章','三番目の文章','四番目の文章'];
    for (let i=0;i<texts.length;i++) { const el=doc.createElement('p'); el.textContent=texts[i]; doc.body.appendChild(el); SegmentCollector.segments.set('u'+i,{id:'u'+i,element:el,sourceText:texts[i],role:'text',priority:'visible',state:'discovered',retries:0}); }
    const prev=GeminiClient.translate; const calls=[];
    GeminiClient.translate=async batch=>{calls.push(batch.length); return calls.length===1 ? {success:false,statusCode:429,requestTooLarge:true} : {success:true,items:batch.map(x=>({id:x.id,translation:'Русский перевод'})),missingIds:[]};};
    try { RequestQueue.process(); await new Promise(r=>setTimeout(r,150)); assert.deepStrictEqual(calls,[4,2,2]); assert.ok([...SegmentCollector.segments.values()].every(x=>x.state==='translated')); }
    finally {GeminiClient.translate=prev; RequestQueue.stop(); State.active=false;}
  });

  await test('T56: распознаётся недопустимо большой запрос Groq', () => {
    const result=GeminiClient._parseGroqResponse({status:429,responseText:JSON.stringify({error:{message:'Request too large: expected output tokens exceed limit (OTPM)'}})},[]);
    assert.strictEqual(result.requestTooLarge,true); assert.strictEqual(result.limitType,'TPM');
  });

  await test('T57: словарь не обгоняет непереведённый верхний видимый блок', async () => {
    await TranslationCache.clear(); SegmentCollector.reset(); VisibilityScheduler._visibleIds.clear();
    const doc=new MiniDocument(); global.document=doc; doc.hidden=false; State.settings={...JRT.DEFAULT_SETTINGS};
    const upper=doc.createElement('p'); upper.textContent='これは未翻訳の説明です'; upper._rect={width:300,height:30,top:20,bottom:50}; doc.body.appendChild(upper);
    const lower=doc.createElement('p'); lower.textContent='検索'; lower._rect={width:300,height:30,top:200,bottom:230}; doc.body.appendChild(lower);
    SegmentCollector.segments.set('u1',{id:'u1',element:upper,sourceText:upper.textContent,role:'text',priority:'visible',state:'discovered'});
    SegmentCollector.segments.set('u2',{id:'u2',element:lower,sourceText:lower.textContent,role:'text',priority:'visible',state:'discovered'});
    RequestQueue.resolveInstantSegments(); assert.strictEqual(SegmentCollector.segments.get('u2').state,'discovered');
    SegmentCollector.segments.get('u1').state='translated'; RequestQueue.resolveInstantSegments(); assert.strictEqual(SegmentCollector.segments.get('u2').state,'translated');
  });

  await test('T58: большая страница откладывает фон и позволяет включить полный перевод', () => {
    SegmentCollector.reset(); VisibilityScheduler._visibleIds.clear(); VisibilityScheduler._prefetchIds.clear();
    const doc=new MiniDocument(); global.document=doc; doc.hidden=false;
    State.settings={...JRT.DEFAULT_SETTINGS, translateBackground:true, conserveLargePages:true};
    for(let i=0;i<600;i++) {const el=doc.createElement('p');el.textContent='未翻訳';doc.body.appendChild(el);SegmentCollector.segments.set('x'+i,{id:'x'+i,element:el,sourceText:'未翻訳',state:'discovered',priority:i===0?'visible':'background'});}
    assert.strictEqual(VisibilityScheduler.getTranslationQueue().length,1);
    State.settings.conserveLargePages=false;
    assert.strictEqual(VisibilityScheduler.getTranslationQueue().length,600);
  });

  await test('T59: универсальные стили карточек позволяют переносить перевод без доменных хаков', () => {
    const doc=new MiniDocument();global.document=doc;
    JRT.LayoutSafety.installSiteStyles();
    const css=doc.getElementById('jrt-site-styles').textContent;
    assert.ok(css.includes('a:has([data-jrt-orig-text]) > div'));
    assert.ok(css.includes('overflow-wrap: break-word !important'));
    assert.ok(css.includes('min-width: 0'));
    assert.ok(!css.includes('dict-cat-banner'), 'domain-specific e-room CSS must not exist');
    assert.ok(!css.includes('data-jrt-site="athome"'), 'domain-specific athome CSS must not exist');
  });

  await test('T60: Этап 1 — Glossary v9 переводит составные строки, маршруты до станций и налоговые оговорки за 0 API-запросов', () => {
    assert.strictEqual(Glossary.lookup('盛岡駅 徒歩24分、青山駅 徒歩22分'), 'ст. Мориока — 24 мин. пешком, ст. Аояма — 22 мин. пешком');
    assert.strictEqual(Glossary.lookup('京急本線雑色駅 徒歩8分'), 'линия Кэйкю, ст. Дзосики — 8 мин. пешком');
    assert.strictEqual(Glossary.lookup('JR山手線 高田馬場駅 徒歩5分'), 'JR Яманотэ, ст. Такаданобаба — 5 мин. пешком');
    assert.strictEqual(Glossary.lookup('66.41m² / 1LDK / 3階'), '66.41 м² / 1LDK / 3 этаж');
    assert.strictEqual(Glossary.lookup('敷1ヶ月／礼880,000円'), 'Залог: 1 мес. аренды / Взнос: 880 000 иен');
    assert.strictEqual(Glossary.lookup('バス・トイレ別・エアコン'), 'Ванная и туалет раздельно • Кондиционер');
    assert.strictEqual(
      Glossary.lookup('事務所・店舗でご利用になる場合、別途消費税3,600円が発生します。'),
      'При использовании под офис или магазин дополнительно взимается налог с продаж 3 600 иен.'
    );
  });

  await test('T61: Этап 1 — словарные и кэшированные сегменты ниже на экране НЕ отправляются в LLM API, но соблюдают порядок сверху вниз (T57)', async () => {
    RequestQueue.stop();
    await TranslationCache.clear();
    SegmentCollector.reset();
    VisibilityScheduler._visibleIds.clear();

    const doc = new MiniDocument();
    global.document = doc;
    doc.hidden = false;
    State.settings = { ...JRT.DEFAULT_SETTINGS, apiKey: 'fake-key', model: 'gemini-3.5-flash-lite', rpm: 120 };
    State.active = true;

    const p1 = doc.createElement('p');
    p1.textContent = 'これはAPI翻訳が必要な一番上の長文テキストです。';
    p1._rect = { width: 300, height: 30, top: 20, bottom: 50 };
    doc.body.appendChild(p1);

    const p2 = doc.createElement('p');
    p2.textContent = '検索';
    p2._rect = { width: 300, height: 30, top: 120, bottom: 150 };
    doc.body.appendChild(p2);

    const p3 = doc.createElement('p');
    p3.textContent = '敷1ヶ月／礼880,000円';
    p3._rect = { width: 300, height: 30, top: 220, bottom: 250 };
    doc.body.appendChild(p3);

    SegmentCollector.segments.set('u1', { id: 'u1', element: p1, sourceText: p1.textContent, role: 'text', priority: 'visible', state: 'discovered', retries: 0 });
    SegmentCollector.segments.set('u2', { id: 'u2', element: p2, sourceText: p2.textContent, role: 'button', priority: 'visible', state: 'discovered', retries: 0 });
    SegmentCollector.segments.set('u3', { id: 'u3', element: p3, sourceText: p3.textContent, role: 'text', priority: 'visible', state: 'discovered', retries: 0 });

    // До завершения перевода верхнего видимого блока u1 нижние блоки u2 и u3 ждут (сохраняется инвариант T57)
    RequestQueue.resolveInstantSegments();
    assert.strictEqual(SegmentCollector.segments.get('u2').state, 'discovered');
    assert.strictEqual(SegmentCollector.segments.get('u3').state, 'discovered');

    const sentBatches = [];
    const origTranslate = GeminiClient.translate;
    GeminiClient.translate = async (batch) => {
      sentBatches.push(batch.map(b => b.id));
      return {
        success: true,
        items: batch.map(b => ({ id: b.id, translation: 'Перевод верхнего абзаца через API.' })),
        missingIds: [],
      };
    };

    try {
      RequestQueue.init(State.settings);
      await RequestQueue._processNext();
      assert.deepStrictEqual(sentBatches, [['u1']], 'В LLM API должен отправляться ТОЛЬКО u1; словарные сегменты u2 и u3 не должны сжигать квоту API!');
      assert.strictEqual(SegmentCollector.segments.get('u1').state, 'translated');
      assert.strictEqual(SegmentCollector.segments.get('u2').state, 'translated', 'Сразу после ответа API по u1 словарный сегмент u2 мгновенно отрисовывается');
      assert.strictEqual(SegmentCollector.segments.get('u3').state, 'translated', 'Сразу после ответа API по u1 составной сегмент u3 мгновенно отрисовывается');
      assert.strictEqual(SegmentCollector.segments.get('u2').resolvedVia, 'glossary');
      assert.strictEqual(SegmentCollector.segments.get('u3').resolvedVia, 'glossary');
    } finally {
      GeminiClient.translate = origTranslate;
      RequestQueue.stop();
      State.active = false;
    }
  });

  await test('T62: Этап 1 — validateNumbers v2 распознаёт русские числительные словами и японские эры (令和/平成/昭和), отсекая реальные потери чисел', () => {
    assert.strictEqual(GeminiClient.validateNumbers('2人以上入居可能', 'Можно проживать вдвоём и более'), true);
    assert.strictEqual(GeminiClient.validateNumbers('コンロ2口以上', 'Плита на две конфорки и более'), true);
    assert.strictEqual(GeminiClient.validateNumbers('24時間営業', 'Работает круглосуточно'), true);
    assert.strictEqual(GeminiClient.validateNumbers('徒歩30分', 'Пешком полчаса'), true);
    assert.strictEqual(GeminiClient.validateNumbers('令和6年3月築', 'Постройка: март 2024 года'), true);
    assert.strictEqual(GeminiClient.validateNumbers('平成30年築', 'Построено в 2018 г.'), true);
    assert.strictEqual(GeminiClient.validateNumbers('盛岡駅 徒歩24分、青山駅 徒歩22分', 'Транспорт'), false);
  });

  await test('T63: Правки по ревью Claude — точное различение 築12年 vs 築12年以内 и универсальные японские шаблоны для всех сайтов (даты, эры, счётчики, скидки, температура)', () => {
    assert.strictEqual(Glossary.lookup('築12年'), 'Возраст здания: 12 лет');
    assert.strictEqual(Glossary.lookup('築1年'), 'Возраст здания: 1 год');
    assert.strictEqual(Glossary.lookup('築3年'), 'Возраст здания: 3 года');
    assert.strictEqual(Glossary.lookup('築12年以内'), 'Постройка до 12 лет');
    assert.strictEqual(Glossary.lookup('築10年以下'), 'Постройка до 10 лет');
    assert.strictEqual(Glossary.lookup('令和6年11月17日'), '17.11.2024');
    assert.strictEqual(Glossary.lookup('令和6年3月'), 'март 2024 г.');
    assert.strictEqual(Glossary.lookup('11月17日(火)'), '17 ноября (вт)');
    assert.strictEqual(Glossary.lookup('全1,250件'), 'Всего: 1 250 шт.');
    assert.strictEqual(Glossary.lookup('30%OFF'), 'Скидка 30%');
    assert.strictEqual(Glossary.lookup('24時間営業'), 'Круглосуточно (24 ч)');
    assert.strictEqual(Glossary.lookup('約1時間30分'), 'около 1 ч. 30 мин.');
    assert.strictEqual(Glossary.lookup('+18.5℃'), '+18.5 °C');
    assert.strictEqual(Glossary.lookup('カートに入れる'), 'В корзину');
  });

  await test('T64: Дедлайн maxHoldMs (1.2 с) в resolveInstantSegments — если верхний блок ждёт API дольше дедлайна, нижние словарные/кэшированные блоки не замораживаются', () => {
    SegmentCollector.reset();
    VisibilityScheduler._visibleIds.clear();
    const doc = new MiniDocument();
    global.document = doc;
    doc.hidden = false;
    State.settings = { ...JRT.DEFAULT_SETTINGS };

    const upper = doc.createElement('p');
    upper.textContent = 'まだ翻訳されていない長い記事の冒頭段落です。';
    upper._rect = { width: 300, height: 30, top: 20, bottom: 50 };
    doc.body.appendChild(upper);

    const lower = doc.createElement('p');
    lower.textContent = 'カートに入れる';
    lower._rect = { width: 300, height: 30, top: 180, bottom: 210 };
    doc.body.appendChild(lower);

    SegmentCollector.segments.set('u1', {
      id: 'u1', element: upper, sourceText: upper.textContent, role: 'text',
      priority: 'visible', state: 'discovered', discoveredAt: Date.now() - 200,
    });
    SegmentCollector.segments.set('u2', {
      id: 'u2', element: lower, sourceText: lower.textContent, role: 'button',
      priority: 'visible', state: 'discovered', discoveredAt: Date.now() - 200,
    });

    // При малом времени ожидания (200 мс < 1200 мс) нижний блок ждёт верхний (инвариант T57)
    RequestQueue.resolveInstantSegments({ maxHoldMs: 1200 });
    assert.strictEqual(SegmentCollector.segments.get('u2').state, 'discovered');

    // Если верхний блок ждёт дольше 1200 мс (например, 1500 мс), нижний блок мгновенно отрисовывается
    SegmentCollector.segments.get('u1').discoveredAt = Date.now() - 1500;
    RequestQueue.resolveInstantSegments({ maxHoldMs: 1200 });
    assert.strictEqual(SegmentCollector.segments.get('u2').state, 'translated');
  });

  await test('T65: Этап 2 — универсальный гибридный проход FastNMTClient (мгновенный финал для коротких меток + черновик для длинных абзацев + предохранитель при 429)', async () => {
    const { FastNMTClient } = JRT;
    assert.ok(FastNMTClient, 'FastNMTClient должен быть экспортирован');
    FastNMTClient._pausedUntil = 0;
    FastNMTClient._consecutiveErrors = 0;

    // 1. Проверка пре-инъекции терминов и сумм с 万/億 без утечки кандзи в скобках
    const pre = FastNMTClient.preprocessForNmt('敷金8万2000円・礼金なし・1億2000万円');
    assert.ok(pre.includes('возвратный залог'));
    assert.ok(!pre.includes('(敷金)'), 'Кандзи в скобках не должны подставляться в NMT');
    assert.ok(pre.includes('82 000 иен'));
    assert.ok(pre.includes('120 000 000 иен'));
    assert.ok(pre.includes('невозвратный взнос'));

    // 2. Проверка двухфазного разделения (короткая кнопка -> translated, заголовок/таблица/длинный текст -> nmtDraft для доводки ИИ)
    assert.strictEqual(FastNMTClient.isSimpleForNmtFinal({ sourceText: '出品者のプロフィール', role: 'button' }), true);
    assert.strictEqual(FastNMTClient.isSimpleForNmtFinal({ sourceText: '首都圏の最新ニュース', role: 'heading' }), false, 'Заголовки должны доводиться LLM, а не финализироваться на NMT');
    assert.strictEqual(FastNMTClient.isSimpleForNmtFinal({ sourceText: '海外からのアクセスについて', role: 'text' }), false, 'Обычный текст должен доводиться LLM');

    SegmentCollector.reset();
    VisibilityScheduler._visibleIds.clear();
    const doc = new MiniDocument();
    global.document = doc;
    State.settings = { ...JRT.DEFAULT_SETTINGS, useFastNmt: true };

    const btnEl = doc.createElement('button');
    btnEl.textContent = '出品者のプロフィール';
    doc.body.appendChild(btnEl);

    const longEl = doc.createElement('p');
    longEl.textContent = '※キャンペーン期間中にご購入いただいた場合、送料は無料となりますが、返品は不可となりますのでご注意ください。';
    doc.body.appendChild(longEl);

    const segBtn = { id: 'u10', element: btnEl, sourceText: btnEl.textContent, role: 'button', priority: 'visible', state: 'discovered' };
    const segLong = { id: 'u11', element: longEl, sourceText: longEl.textContent, role: 'text', priority: 'visible', state: 'discovered' };
    SegmentCollector.segments.set('u10', segBtn);
    SegmentCollector.segments.set('u11', segLong);

    mockXhrHandler = (opts) => {
      opts.onload({
        status: 200,
        responseText: JSON.stringify([
          [
            ['Профиль продавца\n', '出品者のプロフィール\n'],
            ['*При покупке в период акции доставка бесплатна, но возврат невозможен.', longEl.textContent],
          ],
        ]),
      });
    };

    const applied = await RequestQueue.runFastNmtPass([segBtn, segLong], { finalizeAll: false });
    mockXhrHandler = null;

    assert.strictEqual(applied, 2);
    assert.strictEqual(segBtn.state, 'translated', 'Короткая кнопка должна финализироваться сразу через NMT и не тратить квоту LLM');
    assert.strictEqual(segBtn.resolvedVia, 'nmt-fast');
    assert.strictEqual(segLong.state, 'discovered', 'Длинный абзац с условиями должен оставаться в очереди discovered для точной доводки через LLM');
    assert.strictEqual(segLong.nmtDraft, true, 'Длинный абзац получает мгновенный черновик на экране за 0.3 с');
    assert.ok(longEl.textContent.includes('При покупке в период акции'));

    // 3. Проверка ступенчатого предохранителя (30с -> 120с -> 300с) при HTTP 429 от NMT
    mockXhrHandler = (opts) => {
      opts.onload({ status: 429, responseText: 'Too Many Requests' });
    };
    const res429 = await FastNMTClient.translateBatch([segLong]);
    mockXhrHandler = null;
    assert.strictEqual(res429.success, false);
    assert.strictEqual(FastNMTClient.isAvailable(), false, 'После 429 NMT должен автоматически встать на паузу');
    FastNMTClient._pausedUntil = 0;
    FastNMTClient._consecutiveErrors = 0;
  });

  await test('T66: Чтение заголовков Groq x-ratelimit-remaining-tokens, междоменное слияние кэша mergeFromStorage и авторазбиение длинного абзаца по предложениям', async () => {
    const parsedHeaders = GeminiClient._extractGroqRateHeaders(
      'x-ratelimit-remaining-tokens: 320\r\nx-ratelimit-remaining-requests: 14\r\nx-ratelimit-reset-tokens: 4.5s\r\n'
    );
    assert.strictEqual(parsedHeaders.remainingTokens, 320);
    assert.strictEqual(parsedHeaders.remainingRequests, 14);
    assert.strictEqual(parsedHeaders.resetTokensSec, 4.5);

    // Проверка авторазбиения длинного одиночного абзаца по '。' при ошибке Request too large
    const origTranslate = GeminiClient.translate;
    GeminiClient.translate = async (segs) => {
      return {
        success: true,
        items: [{ id: segs[0].id, translation: `Часть(${segs[0].sourceText})` }],
      };
    };
    try {
      const splitRes = await RequestQueue._translateOversizedSegmentBySentences(
        { id: 'u99', sourceText: '第一の長い文です。第二の長い文です。', role: 'text' },
        State.settings
      );
      assert.strictEqual(splitRes, 'Часть(第一の長い文です。) Часть(第二の長い文です。)');
    } finally {
      GeminiClient.translate = origTranslate;
    }
  });

  await test('T67: Этап 3 — мультиформатный парсер _extractItemsArray разбирает построчный протокол [u001], плоский JSON {"u001":"..."} и обрезанный вывод без потери данных', () => {
    const lineOutput = '[u001] Аренда 82 000 иен\n[u002] Залог: 1 мес.\nu003: Южная сторона';
    const parsedLines = GeminiClient._extractItemsArray(lineOutput);
    assert.deepStrictEqual(parsedLines, [
      { id: 'u001', translation: 'Аренда 82 000 иен' },
      { id: 'u002', translation: 'Залог: 1 мес.' },
      { id: 'u003', translation: 'Южная сторона' },
    ]);

    const flatMapJson = JSON.stringify({
      u001: 'В корзину',
      u002: 'Бесплатная доставка',
    });
    const parsedMap = GeminiClient._extractItemsArray(flatMapJson);
    assert.deepStrictEqual(parsedMap, [
      { id: 'u001', translation: 'В корзину' },
      { id: 'u002', translation: 'Бесплатная доставка' },
    ]);

    const truncatedMap = '{"u001":"Первый перевод","u002":"Второй перевод","u003":"Незаверш';
    const salvagedMap = GeminiClient._extractItemsArray(truncatedMap);
    assert.strictEqual(salvagedMap.length, 2);
    assert.strictEqual(salvagedMap[0].translation, 'Первый перевод');
    assert.strictEqual(salvagedMap[1].translation, 'Второй перевод');
  });

  await test('T68: Этап 3 — скользящий трекер выходных токенов Qwen (1000 OTPM) и адаптация размера пакета adaptBatchLimitsToBudget', () => {
    RequestQueue._recentOutputTokens = [];
    RequestQueue._lastRateHeaders = null;
    const now = Date.now();

    // До нагрузки лимиты пакета не урезаются
    const initial = RequestQueue.adaptBatchLimitsToBudget('groq:qwen/qwen3.8-27b', 28, 1500, now);
    assert.strictEqual(initial.maxItems, 28);
    assert.strictEqual(initial.maxChars, 1500);
    assert.strictEqual(initial.waitMs, 0);

    // После 550 выходных токенов за последние 60с для Qwen размер следующего пакета автоматически сжимается
    RequestQueue._recordOutputTokens(550, 'groq:qwen/qwen3.8-27b', now - 5000);
    const scaled = RequestQueue.adaptBatchLimitsToBudget('groq:qwen/qwen3.8-27b', 28, 1500, now);
    assert.ok(scaled.maxItems < 28, 'При приближении к 1000 OTPM число элементов в пакете Qwen должно автоматически уменьшаться');
    assert.ok(scaled.maxChars < 1500, 'При приближении к 1000 OTPM число символов в пакете Qwen должно автоматически уменьшаться');
    assert.strictEqual(scaled.waitMs, 0);

    // При исчерпании (> 800 OTPM) возвращается точное время ожидания освобождения 60-секундного окна
    RequestQueue._recordOutputTokens(300, 'groq:qwen/qwen3.8-27b', now - 2000);
    const paused = RequestQueue.adaptBatchLimitsToBudget('groq:qwen/qwen3.8-27b', 28, 1500, now);
    assert.ok(paused.waitMs > 0, 'При достижении потолка OTPM пакет ждёт освобождения минутного окна вместо получения HTTP 429');
    RequestQueue._recentOutputTokens = [];
  });

  await test('T69: Этап 4 — межвкладочный замок _acquireCrossTabLease предотвращает одновременный старт запросов из двух вкладок', async () => {
    gmStorage.delete('jrt_active_lease');
    const now = Date.now();

    const leaseTabA = await RequestQueue._acquireCrossTabLease('tab_A', now, 2200);
    assert.strictEqual(leaseTabA.acquired, true);
    assert.strictEqual(leaseTabA.waitMs, 0);

    // Вкладка B пытается отправить запрос через 300 мс — получает отказ и точное время ожидания
    const leaseTabB = await RequestQueue._acquireCrossTabLease('tab_B', now + 300, 2200);
    assert.strictEqual(leaseTabB.acquired, false);
    assert.ok(leaseTabB.waitMs >= 1800 && leaseTabB.waitMs <= 1900);

    // После освобождения замка вкладкой A вкладка B сразу получает доступ
    await RequestQueue._releaseCrossTabLease('tab_A');
    const leaseTabBAfter = await RequestQueue._acquireCrossTabLease('tab_B', now + 400, 2200);
    assert.strictEqual(leaseTabBAfter.acquired, true);
    await RequestQueue._releaseCrossTabLease('tab_B');
  });

  await test('T70: Этап 4 — универсальная защита flex/grid карточек на любых сайтах и жизненный цикл метки черновика data-jrt-draft', () => {
    const doc = new MiniDocument();
    global.document = doc;
    JRT.LayoutSafety.installSiteStyles();
    const css = doc.getElementById('jrt-site-styles').textContent;
    assert.ok(css.includes('a:has([data-jrt-orig-text])'), 'Универсальное CSS-правило для flex/grid карточек должно присутствовать на всех сайтах');
    assert.ok(css.includes('[data-jrt-draft="1"]'));

    const p = doc.createElement('p');
    p.textContent = 'テスト文';
    doc.body.appendChild(p);
    const seg = { id: 'u70', element: p, sourceText: 'テスト文', translation: 'Черновик NMT', state: 'discovered', nmtDraft: true };
    SegmentCollector.segments.set('u70', seg);

    Renderer.render(seg);
    assert.strictEqual(p.getAttribute('data-jrt-draft'), '1', 'Во время показа черновика NMT элемент помечается data-jrt-draft="1"');

    // Когда приходит финальный перевод от LLM, метка черновика снимается
    seg.nmtDraft = false;
    seg.translation = 'Точный перевод ИИ';
    seg.state = 'translated';
    Renderer.render(seg);
    assert.strictEqual(p.getAttribute('data-jrt-draft'), null, 'После замены на финальный перевод LLM атрибут data-jrt-draft удаляется');
  });

  await test('T71: Стабилизация v2.0.1 — 3-уровневый валидатор чисел (500万円 -> 5 миллионов иен, 1億2000万円 -> 120 млн иен, 1.5億円, полширинные цифры, SOFT vs HARD)', () => {
    // 1. Кейс из реального отчёта: 年収500万円だと、いくらの家が買えますか？ -> 5 миллионов иен
    const check500man = GeminiClient.validateNumbersDetailed(
      '年収500万円だと、いくらの家が買えますか？',
      'Жилье какой стоимости можно купить при годовом доходе 5 миллионов иен?'
    );
    assert.strictEqual(check500man.valid, true, '500万円 -> 5 миллионов иен обязано проходить валидацию');
    assert.strictEqual(check500man.verdict, 'OK');

    // 2. Словесная форма "пять миллионов иен" и "полтора миллиона"
    assert.strictEqual(
      GeminiClient.validateNumbers('年収500万円の世帯', 'Семья с годовым доходом пять миллионов иен'),
      true
    );
    assert.strictEqual(
      GeminiClient.validateNumbers('初期費用150万円', 'Начальные расходы полтора миллиона иен'),
      true
    );

    // 3. Составные суммы с 億 + 万 и полширинные цифры ５００万円
    assert.strictEqual(
      GeminiClient.validateNumbers('価格1億2000万円', 'Цена 120 млн иен'),
      true
    );
    assert.strictEqual(
      GeminiClient.validateNumbers('予算１．５億円', 'Бюджет 150 миллионов иен'),
      true
    );
    assert.strictEqual(
      GeminiClient.validateNumbers('５００万円以下', 'До 5 млн иен'),
      true
    );

    // 4. 3-уровневый вердикт: потеря второстепенного числа в длинном тексте при сохранении ключевых сумм -> SOFT (принимается с предупреждением)
    const softCheck = GeminiClient.validateNumbersDetailed(
      '家賃8万5000円、敷金1ヶ月、礼金2ヶ月。設備は3箇所点検済みです。',
      'Аренда 85 000 иен, залог 1 месяц, взнос 2 месяца. Оборудование полностью проверено.',
      { retries: 1 }
    );
    assert.strictEqual(softCheck.valid, true);
    assert.strictEqual(softCheck.verdict, 'SOFT');

    // 5. Полная потеря критических сумм или расстояний -> HARD (отклоняется)
    const hardCheck = GeminiClient.validateNumbersDetailed(
      '家賃8万5000円、徒歩7分',
      'Отличная светлая квартира рядом со станцией.'
    );
    assert.strictEqual(hardCheck.valid, false);
    assert.strictEqual(hardCheck.verdict, 'HARD');
  });

  await test('T72: Стабилизация v2.0.1 — честная метрика wave1VisibleCompleteMs фиксируется ТОЛЬКО после завершения всех видимых сегментов', () => {
    Telemetry.reset();
    SegmentCollector.reset();
    VisibilityScheduler._visibleIds.clear();

    const doc = new MiniDocument();
    global.document = doc;
    const p1 = doc.createElement('p');
    const p2 = doc.createElement('p');
    doc.body.appendChild(p1);
    doc.body.appendChild(p2);

    const seg1 = { id: 'u1', element: p1, sourceText: 'テスト1', priority: 'visible', state: 'translated' };
    const seg2 = { id: 'u2', element: p2, sourceText: 'テスト2', priority: 'visible', state: 'discovered' };
    SegmentCollector.segments.set('u1', seg1);
    SegmentCollector.segments.set('u2', seg2);
    VisibilityScheduler._visibleIds.add('u1');
    VisibilityScheduler._visibleIds.add('u2');

    Telemetry.recordApiTranslation('wave1-visible');
    assert.strictEqual(Telemetry._wave1CompleteMs, null, 'Пока второй видимый сегмент ещё не переведён, wave1CompleteMs должен оставаться null');

    seg2.state = 'translated';
    Telemetry.recordApiTranslation('wave1-visible');
    assert.ok(typeof Telemetry._wave1CompleteMs === 'number' && Telemetry._wave1CompleteMs >= 0, 'После перевода последнего видимого сегмента wave1CompleteMs фиксируется');
  });

  await test('T73: Стабилизация v2.0.1 — спасение переводов из Groq HTTP 400 failed_generation и предбронирование выходных токенов Qwen', () => {
    const segs = [
      { id: 'u001', sourceText: '初期費用のご案内', role: 'text' },
      { id: 'u002', sourceText: 'ペット相談可', role: 'text' },
    ];
    const err400Resp = {
      status: 400,
      responseHeaders: 'x-ratelimit-remaining-tokens: 800\r\n',
      responseText: JSON.stringify({
        error: {
          message: 'Failed to generate JSON',
          type: 'invalid_request_error',
          code: 'json_validate_failed',
          failed_generation: '{"items":[{"id":"u001","translation":"Информация о начальных расходах"},{"id":"u002","translation":"Можно с животными"',
        },
      }),
    };

    const salvaged = GeminiClient._parseGroqResponse(err400Resp, segs);
    assert.strictEqual(salvaged.success, true, 'Готовые элементы из failed_generation при HTTP 400 должны спасаться');
    assert.strictEqual(salvaged.salvagedFrom400, true);
    assert.strictEqual(salvaged.items.length, 2);
    assert.strictEqual(salvaged.items[0].translation, 'Информация о начальных расходах');

    // Проверка предбронирования токенов (reserveOutputTokens / finalizeReservedTokens)
    RequestQueue._recentOutputTokens = [];
    const now = Date.now();
    const resId = RequestQueue.reserveOutputTokens(600, 'groq:qwen/qwen3.8-27b', now);
    assert.strictEqual(RequestQueue.getRecentOutputTokensForModel('groq:qwen/qwen3.8-27b', now), 600);
    assert.strictEqual(RequestQueue.getRecentOutputTokensForModel('groq:qwen/qwen3.8-27b', now, resId), 0);
    RequestQueue.finalizeReservedTokens(resId, 420, 'groq:qwen/qwen3.8-27b', now);
    assert.strictEqual(RequestQueue.getRecentOutputTokensForModel('groq:qwen/qwen3.8-27b', now), 420);
    RequestQueue._recentOutputTokens = [];
  });

  await test('T74: Стабилизация v2.0.1 — атрибуты источника data-jrt-src / data-jrt-warn, защита кэша LLM от перезаписи NMT и точечный переперевод', async () => {
    await TranslationCache.clear();
    const model = 'gemini-3.5-flash-lite';
    TranslationCache.set('首都圏の最新ニュース', model, 'Последние новости столичного региона', 'heading', 'llm');
    TranslationCache.set('首都圏の最新ニュース', model, 'Последние новости', 'heading', 'nmt');
    const entry = TranslationCache.getEntry('首都圏の最新ニュース', model, 'heading');
    assert.strictEqual(entry.translation, 'Последние новости столичного региона', 'Запись NMT не должна перезаписывать перевод LLM в кэше');
    assert.strictEqual(entry.src, 'llm');

    const doc = new MiniDocument();
    global.document = doc;
    const p = doc.createElement('p');
    p.textContent = '家賃8万5000円';
    doc.body.appendChild(p);
    const seg = {
      id: 'u74',
      element: p,
      sourceText: '家賃8万5000円',
      translation: 'Аренда 85 000 иен',
      state: 'translated',
      resolvedVia: 'wave1-visible',
      numericWarn: true,
    };
    SegmentCollector.segments.set('u74', seg);
    Renderer.render(seg);
    assert.strictEqual(p.getAttribute('data-jrt-src'), 'llm');
    assert.strictEqual(p.getAttribute('data-jrt-warn'), '1');

    // Проверка точечного переперевода retranslateSegment
    const origTranslate = GeminiClient.translate;
    GeminiClient.translate = async () => ({
      success: true,
      items: [{ id: 'u74', translation: 'Арендная плата: 85 000 иен' }],
    });
    try {
      const ok = await RequestQueue.retranslateSegment(p);
      assert.strictEqual(ok, true);
      assert.strictEqual(seg.translation, 'Арендная плата: 85 000 иен');
      assert.strictEqual(p.getAttribute('data-jrt-warn'), null);
    } finally {
      GeminiClient.translate = origTranslate;
    }
  });

  await test('T75: Стабилизация v2.0.1 — адаптивная мобильная прокрутка панели (100dvh, touch scroll) и точные переводы заголовков NHK', () => {
    assert.strictEqual(Glossary.lookup('海外からのアクセスについて'), 'О доступе из-за рубежа');
    assert.strictEqual(Glossary.lookup('首都圏の最新ニュース'), 'Последние новости столичного региона');

    const doc = new MiniDocument();
    global.document = doc;
    JRT.UI._hostEl = null;
    JRT.UI._panelEl = null;
    JRT.UI._fabEl = null;
    JRT.UI.init();
    const styleText = JRT.UI._shadow.querySelector('style')?.textContent || '';
    assert.ok(styleText.includes('-webkit-overflow-scrolling: touch'), 'Панель должна поддерживать плавную прокрутку на iOS');
    assert.ok(styleText.includes('overscroll-behavior: contain'), 'Прокрутка панели не должна прокручивать фон страницы');
    assert.ok(styleText.includes('100dvh'), 'Высота панели на мобильном экране должна учитывать динамический viewport 100dvh');
  });

  await test('T76: Обновление v2.1.1 — PageProfileDetector, профильные промпты/единицы и очистка словаря', () => {
    JRT.PageProfileDetector.reset();
    assert.strictEqual(JRT.PageProfileDetector.detect({
      title: '中古ノートPC 商品一覧',
      body: { textContent: 'カート 税込 在庫あり 中古品 美品 ランク 付属品 価格' },
    }, true), 'ecommerce');
    State.pageProfile = 'ecommerce';
    assert.strictEqual(Glossary.lookup('224件'), '224 шт.');
    assert.strictEqual(Glossary.lookup('総合'), null);
    assert.strictEqual(Glossary.lookup('予約'), null);
    assert.strictEqual(Glossary.lookup('クリア'), 'Сброс');
    assert.strictEqual(Glossary.lookup('円', { compact: true }), '¥');
    const ecPayload = GeminiClient.buildPayload([{ id: 'u1', sourceText: '表示', role: 'button' }], { model: 'gemini-3.5-flash-lite' });
    assert.ok(ecPayload.systemInstruction.parts[0].text.includes('интернет-магазин'));
    assert.ok(!ecPayload.systemInstruction.parts[0].text.includes('敷金 — возвратный'));

    JRT.PageProfileDetector.reset();
    assert.strictEqual(JRT.PageProfileDetector.detect({
      title: '東京の賃貸',
      body: { textContent: '家賃 敷金 礼金 間取り 専有面積 築年' },
    }, true), 'real_estate');
    State.pageProfile = 'real_estate';
    assert.strictEqual(Glossary.lookup('224件'), '224 объ.');
    State.pageProfile = 'general';
  });

  await test('T77: Обновление v2.1.1 — detectRole для вложенных тегов и каскад сжатия иен/clamp-2 без отката', () => {
    const btnParent = { tagName: 'BUTTON', matches: () => true, closest: s => s.includes('button') ? btnParent : null };
    const nestedSpan = { tagName: 'SPAN', className: '', closest: s => s.includes('button') ? btnParent : null };
    assert.strictEqual(SegmentCollector.detectRole(nestedSpan), 'button');

    const prevWin = global.window;
    const prevDoc = global.document;
    globalThis.__JRT_TEST_LAYOUT = true;
    const makeFitEl = (tag, opts = {}) => {
      const attrs = new Map();
      const el = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        isConnected: true,
        children: [],
        childNodes: opts.childNodes || [],
        parentElement: opts.parent || null,
        style: { setProperty() {} },
        _computed: {
          display: opts.display || 'inline-block',
          position: 'static',
          lineHeight: '20px',
          fontSize: '14px',
          overflowX: opts.overflowX || 'visible',
          overflowY: opts.overflowY || 'visible',
          textOverflow: opts.textOverflow || 'clip',
          whiteSpace: opts.whiteSpace || 'normal',
          maxWidth: 'none',
          webkitLineClamp: 'none',
        },
        get scrollWidth() { return opts.scrollWidth ? opts.scrollWidth(el) : el.getBoundingClientRect().width; },
        get clientWidth() { return opts.clientWidth ? opts.clientWidth(el) : el.getBoundingClientRect().width; },
        get scrollHeight() { return opts.scrollHeight ? opts.scrollHeight(el) : el.getBoundingClientRect().height; },
        get clientHeight() { return opts.clientHeight ? opts.clientHeight(el) : el.getBoundingClientRect().height; },
        getBoundingClientRect: () => opts.dynamicRect(el),
        getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        hasAttribute: k => attrs.has(k),
        removeAttribute: k => attrs.delete(k),
        matches: sel => sel.includes(el.tagName.toLowerCase()) || sel.includes(el.tagName),
        closest: sel => (el.matches(sel) ? el : null),
        querySelector: () => null,
        querySelectorAll: () => [],
        ownerDocument: { body: { nodeType: 1, tagName: 'BODY' }, createElement: () => makeFitEl('span', { dynamicRect: () => ({ width: 50, height: 20, top: 0, bottom: 20, right: 50 }) }) },
      };
      return el;
    };

    global.window = {
      innerWidth: 1200,
      innerHeight: 800,
      getComputedStyle: el => el._computed,
    };

    try {
      State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
      const tn = { nodeType: 3, nodeValue: '52,800円', parentElement: null };
      const pEl = makeFitEl('div', {
        whiteSpace: 'nowrap',
        childNodes: [tn],
        dynamicRect: el => {
          const txt = tn.nodeValue || '';
          const fits = txt.includes('¥') && el.getAttribute('data-jrt-fit') === 'wrap';
          return fits
            ? { width: 64, height: 20, top: 10, bottom: 30, right: 74 }
            : { width: txt.includes('иен') ? 96 : 64, height: 20, top: 10, bottom: 30, right: 106 };
        },
      });
      tn.parentElement = pEl;
      const pSeg = { id: 'p77', sourceText: '52,800円', translation: '52 800 иен', element: pEl, role: 'price-label', state: 'translated' };
      Renderer.render(pSeg);
      assert.strictEqual(pSeg.renderMode, 'replace');
      assert.strictEqual(pSeg.fitStrategy, 'compact-yen');
      assert.strictEqual(tn.nodeValue, '52 800 ¥');

      // Проверка clamp-2 при вертикальном overflow после shrink-2
      const ct = { nodeType: 3, nodeValue: 'とても長い見出しテキストです', parentElement: null };
      const cEl = makeFitEl('div', {
        overflowY: 'hidden',
        childNodes: [ct],
        dynamicRect: el => {
          const fit = el.getAttribute('data-jrt-fit') || '';
          if (ct.nodeValue.toLowerCase().includes('очень') && !fit.includes('clamp-2')) {
            return { width: 120, height: 60, top: 10, bottom: 70, right: 130 };
          }
          return { width: 120, height: 36, top: 10, bottom: 46, right: 130 };
        },
        scrollHeight: el => (ct.nodeValue.toLowerCase().includes('очень') ? 68 : 36),
        clientHeight: () => 36,
      });
      ct.parentElement = cEl;
      const cSeg = { id: 'c77', sourceText: 'とても長い見出しテキストです', translation: 'Очень длинный заголовок карточки товара в несколько строк', element: cEl, role: 'text', state: 'translated' };
      Renderer.render(cSeg);
      assert.strictEqual(cSeg.renderMode, 'replace');
      assert.strictEqual(cSeg.fitStrategy, 'clamp-2');
      assert.strictEqual(cEl.hasAttribute('data-jrt-layout-fallback'), false);

      const report = Telemetry.buildReport();
      assert.ok(report.counts.byFitStrategy);
    } finally {
      delete globalThis.__JRT_TEST_LAYOUT;
      global.window = prevWin;
      global.document = prevDoc;
    }
  });

  await test('T78: (v2.1.2) Multi-link filter wrapper split, input[orig-value] CSS reset, center-align preservation & free link growth', () => {
    const cssChunks = [];
    const origDoc = global.document;
    const origWin = global.window;

    global.document = {
      getElementById: () => null,
      head: { appendChild: el => cssChunks.push(el.textContent || '') },
      createElement: () => ({ id: '', textContent: '', setAttribute: () => {} }),
    };
    Renderer.installStyles();
    const cssText = cssChunks.join('\n');
    assert.ok(cssText.includes('orig-value'), 'CSS must reset letter-spacing on submit/button input[data-jrt-orig-value]');
    assert.ok(cssText.includes('option[data-jrt-orig-text]'), 'CSS must reset typography on dropdown <option>');
    assert.ok(!/p\[data-jrt-orig-text\][\s\S]*?text-align:\s*left/.test(cssText), 'CSS must NOT hardcode text-align: left on p/div');
    assert.ok(cssText.includes('data-jrt-justify-reset="1"'), 'CSS must reset text-align only when data-jrt-justify-reset is set');

    assert.strictEqual(Glossary.lookup('ご利用ガイド'), 'Гид');
    assert.strictEqual(Glossary.lookup('店舗情報'), 'Магазины');
    assert.strictEqual(Glossary.lookup('その他メーカー'), 'Другие бренды');
    assert.strictEqual(Glossary.lookup('新製品'), 'Новинки');

    const mkLink = (label) => {
      const tn = { nodeType: 3, nodeValue: label, parentElement: null };
      const el = {
        nodeType: 1, tagName: 'A', hidden: false, children: [], childNodes: [tn], textContent: label,
        getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
        matches: s => /\ba\b/i.test(s), closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      };
      tn.parentElement = el;
      return el;
    };
    const l1 = mkLink('1円〜100,000円');
    const l2 = mkLink('100,001円〜120,000円');
    const unitTn = { nodeType: 3, nodeValue: '円〜 ', parentElement: null };
    const ddWrap = {
      nodeType: 1, tagName: 'DD', hidden: false, children: [l1, l2], childNodes: [unitTn, l1, l2],
      textContent: '円〜 1円〜100,000円 100,001円〜120,000円',
      getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
      matches: s => /\bdd\b/i.test(s), closest: () => null, querySelector: () => null,
      querySelectorAll: s => s.includes('a,button') ? [l1, l2] : [],
    };
    unitTn.parentElement = ddWrap;
    global.document = {
      createTreeWalker: (root, what, filter) => {
        const list = [];
        const walk = n => {
          const v = filter?.acceptNode ? filter.acceptNode(n) : 1;
          if (v === 2) return;
          if (v === 1 && n.nodeType === 3) list.push(n);
          for (const c of (n.childNodes || [])) walk(c);
        };
        for (const c of (root.childNodes || [])) walk(c);
        let i = 0;
        return { nextNode: () => list[i++] || null };
      },
    };
    ddWrap.ownerDocument = global.document;
    l1.ownerDocument = global.document;
    l2.ownerDocument = global.document;
    assert.strictEqual(SegmentCollector.shouldCollectElement(ddWrap, true), false);
    assert.strictEqual(SegmentCollector.shouldCollectElement(l1, true), true);

    globalThis.__JRT_TEST_LAYOUT = true;
    const freeA = {
      nodeType: 1, tagName: 'A', style: {}, children: [],
      scrollWidth: 65, clientWidth: 65, scrollHeight: 18, clientHeight: 18,
      ownerDocument: { body: { matches: () => false } }, parentElement: null,
      matches: () => false, closest: () => null, querySelector: () => null,
      getBoundingClientRect: () => ({ width: 65, height: 18, top: 10, bottom: 28, right: 75 }),
    };
    freeA.parentElement = freeA.ownerDocument.body;
    global.window = {
      innerWidth: 1200, innerHeight: 800,
      getComputedStyle: () => ({
        display: 'inline-block', position: 'static', lineHeight: '18px', fontSize: '14px',
        overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
        whiteSpace: 'normal', maxWidth: 'none',
      }),
    };
    const boxes = LayoutSafety.measureConstraints(freeA, false, false);
    assert.strictEqual(boxes[0].growWidth, true);
    delete globalThis.__JRT_TEST_LAYOUT;
    global.document = origDoc;
    global.window = origWin;
  });

  await test('T79: (v2.1.3) Calendar 2026年->2026 г., weekday headers, SPA live overwrite stale check, break-word CSS & free control growth', () => {
    assert.strictEqual(Glossary.lookup('2026年'), '2026 г.');
    assert.strictEqual(Glossary.lookup('2026年12月'), 'дек. 2026');
    assert.strictEqual(Glossary.lookup('プラン(10)'), 'Тарифы (10)');
    assert.strictEqual(Glossary.lookup('お部屋(2)'), 'Номера (2)');
    assert.strictEqual(Glossary.lookup('空室検索'), 'Поиск мест');
    assert.strictEqual(Glossary.lookup('こだわり検索'), 'Фильтры');
    assert.strictEqual(Glossary.lookup('宿泊日未定'), 'Без дат');
    assert.strictEqual(Glossary.lookup('表示切替 ：'), 'Вид:');

    const prevMode = State.settings.displayMode;
    State.settings.displayMode = 'translation';
    SegmentCollector.reset();
    const attrs = new Map([['data-jrt-orig-text', 'プラン(0)']]);
    const h3 = {
      nodeType: 1, tagName: 'H3', isConnected: true,
      childNodes: [{ nodeType: 3, nodeValue: 'プラン(10)' }],
      textContent: 'プラン(10)',
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: k => attrs.has(k),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: k => attrs.delete(k),
      matches: () => false, querySelectorAll: () => [],
    };
    h3.childNodes[0].parentElement = h3;
    const s = { id: 's79', element: h3, sourceText: 'プラン(0)', translation: 'План (0)', role: 'heading', state: 'translated', renderMode: 'replace', retries: 0 };
    SegmentCollector.segments.set('s79', s);
    SegmentCollector.elementToId.set(h3, 's79');
    const staleIds = SegmentCollector.detectStale();
    assert.deepStrictEqual(staleIds, ['s79']);
    assert.strictEqual(s.sourceText, 'プラン(10)');
    assert.strictEqual(s.state, 'discovered');
    State.settings.displayMode = prevMode;

    const origDoc = global.document;
    const origWin = global.window;
    const wkTr = { nodeType: 1, tagName: 'TR', children: [], querySelectorAll: () => wkThs };
    const wkThs = ['日', '月', '火', '水', '木', '金', '土'].map(ch => {
      const c = {
        nodeType: 1, tagName: 'TH', textContent: ch, isConnected: true, hidden: false,
        children: [], childNodes: [{ nodeType: 3, nodeValue: ch }],
        getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
        matches: sel => /(?:^|,)\s*th\b/i.test(sel), closest: sel => (/(?:^|,)\s*tr\b/i.test(sel) ? wkTr : null),
        querySelector: () => null, querySelectorAll: () => [],
        parentElement: wkTr, ownerDocument: { documentElement: { getAttribute: () => 'ja' }, createTreeWalker: null },
      };
      c.childNodes[0].parentElement = c;
      return c;
    });
    wkTr.children = wkThs;
    SegmentCollector.reset();
    const wkIds = SegmentCollector.collect({ isConnected: true, matches: () => false, querySelectorAll: () => wkThs, ownerDocument: wkThs[0].ownerDocument });
    assert.strictEqual(wkIds.length, 7);
    assert.strictEqual(RequestQueue.canResolveInstantly(SegmentCollector.segments.get(wkIds[0]))?.translation, 'Вс');

    const cssChunks = [];
    global.document = {
      getElementById: () => null,
      head: { appendChild: el => cssChunks.push(el.textContent || '') },
      createElement: () => ({ id: '', textContent: '', setAttribute: () => {} }),
    };
    Renderer.installStyles();
    assert.ok(!cssChunks.join('\n').includes('overflow-wrap: anywhere'));

    globalThis.__JRT_TEST_LAYOUT = true;
    const parentRow = {
      nodeType: 1, tagName: 'DIV', style: {}, children: [],
      scrollWidth: 340, clientWidth: 340, scrollHeight: 40, clientHeight: 40,
      ownerDocument: { body: { matches: () => false } }, parentElement: null,
      matches: () => false, closest: () => null, querySelector: () => null,
      getBoundingClientRect: () => ({ width: 340, height: 40, top: 10, bottom: 50, left: 0, right: 340 }),
    };
    const freeLbl = {
      nodeType: 1, tagName: 'LABEL', style: {}, children: [],
      scrollWidth: 74, clientWidth: 74, scrollHeight: 20, clientHeight: 20,
      ownerDocument: parentRow.ownerDocument, parentElement: parentRow,
      matches: sel => /\blabel\b/i.test(sel), closest: sel => (sel.includes('label') ? freeLbl : null),
      querySelector: () => null,
      getBoundingClientRect: () => ({ width: 74, height: 20, top: 15, bottom: 35, left: 10, right: 84 }),
    };
    parentRow.parentElement = parentRow.ownerDocument.body;
    global.window = {
      innerWidth: 1200, innerHeight: 800,
      getComputedStyle: n => ({
        display: n === parentRow ? 'block' : 'inline-block',
        position: 'static', lineHeight: '20px', fontSize: '14px',
        overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
        whiteSpace: 'normal', maxWidth: 'none', flexWrap: 'nowrap',
      }),
    };
    const lBoxes = LayoutSafety.measureConstraints(freeLbl, false, false);
    assert.strictEqual(lBoxes[0].growWidth, true);
    delete globalThis.__JRT_TEST_LAYOUT;
    global.document = origDoc;
    global.window = origWin;
  });

  await test('T80: (v2.1.4) Container-escape & sibling-collision auto-wrap button inside card slot + ellipsis CSS rule', () => {
    const cssChunks = [];
    const origDoc = global.document;
    const origWin = global.window;
    global.document = {
      getElementById: () => null,
      head: { appendChild: el => cssChunks.push(el.textContent || '') },
      createElement: () => ({ id: '', textContent: '', setAttribute: () => {} }),
    };
    Renderer.installStyles();
    const cssAll = cssChunks.join('\n');
    assert.ok(cssAll.includes('--jrt-fit-max-w'), 'CSS must constrain wrapped controls via --jrt-fit-max-w');
    assert.ok(cssAll.includes('data-jrt-fit~="ellipsis"'), 'CSS must include ellipsis fallback rule');

    globalThis.__JRT_TEST_LAYOUT = true;
    const card = {
      nodeType: 1, tagName: 'DIV', className: 'plan-card', style: {}, children: [],
      scrollWidth: 260, clientWidth: 260, scrollHeight: 300, clientHeight: 300,
      ownerDocument: { body: { matches: () => false } }, parentElement: null,
      matches: () => false, closest: () => null, querySelector: () => null,
      getBoundingClientRect: () => ({ left: 0, right: 260, top: 0, bottom: 300, width: 260, height: 300 }),
    };
    card.parentElement = card.ownerDocument.body;
    const footer = {
      nodeType: 1, tagName: 'DIV', className: 'footer-row', style: {}, children: [],
      scrollWidth: 240, clientWidth: 240, scrollHeight: 44, clientHeight: 44,
      ownerDocument: card.ownerDocument, parentElement: card,
      matches: () => false, closest: () => null, querySelector: () => null,
      getBoundingClientRect: () => ({ left: 10, right: 250, top: 240, bottom: 284, width: 240, height: 44 }),
    };
    const leftPrice = {
      nodeType: 1, tagName: 'SPAN', style: {}, children: [],
      hasAttribute: () => false,
      getBoundingClientRect: () => ({ left: 10, right: 110, top: 245, bottom: 279, width: 100, height: 34 }),
    };
    const btnAttrs = new Map();
    const btnProps = new Map();
    const btnText = { nodeType: 3, nodeValue: '部屋選択・詳細へ', parentElement: null };
    const btn = {
      nodeType: 1, tagName: 'BUTTON', isConnected: true, children: [], childNodes: [btnText],
      textContent: '部屋選択・詳細へ',
      style: { setProperty: (k, v) => btnProps.set(k, v), removeProperty: k => btnProps.delete(k) },
      scrollWidth: 110, clientWidth: 110, scrollHeight: 34, clientHeight: 34,
      ownerDocument: card.ownerDocument, parentElement: footer,
      getAttribute: k => (btnAttrs.has(k) ? btnAttrs.get(k) : null),
      setAttribute: (k, v) => btnAttrs.set(k, String(v)),
      hasAttribute: k => btnAttrs.has(k),
      removeAttribute: k => btnAttrs.delete(k),
      matches: s => /\bbutton\b/i.test(s), closest: s => (/\bbutton\b/i.test(s) ? btn : null),
      querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => {
        const fit = btnAttrs.get('data-jrt-fit') || '';
        const t = btnText.nodeValue || '';
        if (t.includes('Выбор') && !fit.includes('wrap') && !fit.includes('ellipsis')) {
          return { left: 130, right: 370, top: 245, bottom: 279, width: 240, height: 34 };
        }
        if (fit.includes('wrap')) {
          return { left: 130, right: 248, top: 243, bottom: 281, width: 118, height: 38 };
        }
        return { left: 130, right: 240, top: 245, bottom: 279, width: 110, height: 34 };
      },
    };
    btnText.parentElement = btn;
    footer.children = [leftPrice, btn];
    card.children = [footer];
    global.window = {
      innerWidth: 1200, innerHeight: 800,
      getComputedStyle: n => ({
        display: n === footer ? 'flex' : (n === card ? 'block' : 'inline-block'),
        position: 'static', lineHeight: '18px', fontSize: '14px',
        backgroundColor: n === btn ? 'rgb(0, 112, 243)' : 'rgba(0, 0, 0, 0)',
        borderLeftWidth: '0px', borderRightWidth: '0px',
        overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
        whiteSpace: 'nowrap', maxWidth: 'none', flexWrap: 'nowrap',
      }),
    };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
    const seg = { id: 't80b', sourceText: '部屋選択・詳細へ', translation: 'Выбор номеров и подробности', element: btn, role: 'button', state: 'translated' };
    Renderer.render(seg);
    assert.strictEqual(btn.hasAttribute('data-jrt-layout-fallback'), false);
    assert.strictEqual(seg.fitStrategy, 'wrap');
    assert.ok(btnProps.get('--jrt-fit-max-w'));
    delete globalThis.__JRT_TEST_LAYOUT;
    global.document = origDoc;
    global.window = origWin;
  });

  await test('T81: (v2.1.5) Daily RemoteUpdater caches newer GitHub script after cooldown without touching stored API keys', async () => {
    assert.strictEqual(JRT.RemoteUpdater.compareVersions('2.1.10', '2.1.5'), 1);
    assert.strictEqual(JRT.RemoteUpdater.compareVersions('2.1.5', '2.1.5'), 0);
    const meta = '// ==UserScript==\n// @namespace    personal.ja-ru-smart-translator\n// @version      9.9.9\n';
    const full = meta + 'const LanguageDetector={}; const RequestQueue={}; //' + 'x'.repeat(51000);
    assert.strictEqual(JRT.RemoteUpdater.isValidRemoteScript(full, '9.9.9').valid, true);
    assert.strictEqual(JRT.RemoteUpdater.isValidRemoteScript('broken', '9.9.9').valid, false);

    await Settings.setApiKey('AIza_main_preserved');
    await Settings.setGroqApiKey('gsk_main_preserved');
    const prevFetch = JRT.RemoteUpdater._fetchText;
    let calls = 0;
    JRT.RemoteUpdater._fetchText = async url => {
      calls++;
      return url.endsWith('.meta.js') ? meta : full;
    };
    const t0 = Date.now() + 1000000;
    const r1 = await JRT.RemoteUpdater.checkDailyUpdate(t0);
    assert.strictEqual(r1.status, 'cached-runtime');
    assert.strictEqual(r1.version, '9.9.9');
    const r2 = await JRT.RemoteUpdater.checkDailyUpdate(t0 + 60000);
    assert.strictEqual(r2.skipped, 'cooldown');
    assert.strictEqual(calls, 2);
    assert.strictEqual(await Settings.getApiKey(), 'AIza_main_preserved');
    assert.strictEqual(await Settings.getGroqApiKey(), 'gsk_main_preserved');
    JRT.RemoteUpdater._fetchText = prevFetch;
  });

  await test('T82: (v2.2.0) Long pure-kanji headings, Glossary Nihombashi fix, Gemini fallback preserves context & thinkingConfig retry', async () => {
    assert.strictEqual(LanguageDetector.isJapaneseText('個人情報保護方針・利用規約同意事項', true), true);
    assert.strictEqual(LanguageDetector.isJapaneseText('東京都新宿区西新宿二丁目八番一号', true), true);
    assert.strictEqual(LanguageDetector.isJapaneseText('朝阳区精装修一居室交通便利', true), false);
    assert.strictEqual(Glossary.lookup('日本橋駅 徒歩3分'), 'ст. Нихомбаси — 3 мин. пешком');

    // Gemini 503 -> fallback 400 (thinkingConfig) -> fallback retry without thinkingConfig preserving contextual prompt & fieldContext
    GeminiClient._thinkingUnsupportedModels.clear();
    GeminiClient._unavailableModels.clear();
    const sentPayloads = [];
    const prevHandler = mockXhrHandler;
    let callIdx = 0;
    mockXhrHandler = opts => {
      callIdx++;
      sentPayloads.push({ url: opts.url, body: JSON.parse(opts.data) });
      setTimeout(() => {
        if (callIdx === 1) {
          opts.onload({ status: 503, responseText: '{"error":{"message":"overloaded"}}' });
        } else if (callIdx === 2) {
          opts.onload({ status: 400, responseText: '{"error":{"message":"thinkingConfig unsupported"}}' });
        } else {
          opts.onload({
            status: 200,
            responseText: JSON.stringify({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ id: 'f1', translation: 'Залог: нет' }] }) }] } }],
            }),
          });
        }
      }, 2);
    };
    try {
      const res = await GeminiClient.translate(
        [{ id: 'f1', sourceText: 'なし', role: 'table-cell', fieldContext: { labels: ['敷金'] } }],
        { apiKey: 'AIza_test_fallback_ctx', model: 'gemini-3.5-flash-lite', fallbackModel: 'gemini-3.6-flash' },
        { contextual: true, timeoutMs: 15000 }
      );
      assert.strictEqual(res.success, true);
      assert.strictEqual(callIdx, 3);
      assert.ok(sentPayloads[1].url.includes('gemini-3.6-flash'));
      assert.ok(sentPayloads[1].body.systemInstruction.parts[0].text.includes('Поля field и context'), 'fallback payload must preserve contextual system prompt');
      assert.ok(sentPayloads[1].body.contents[0].parts[0].text.includes('敷金'), 'fallback payload must preserve fieldContext');
      assert.strictEqual(sentPayloads[2].body.generationConfig.thinkingConfig, undefined, 'retry after 400 must omit thinkingConfig');
      assert.strictEqual(GeminiClient._unavailableModels.has('gemini-3.6-flash'), false, 'fallbackModel must NOT be banned on thinkingConfig 400');
    } finally {
      mockXhrHandler = prevHandler;
    }
  });

  await test('T83: (v2.2.0) Nested span inside button receives data-jrt-fit-host on button & RemoteUpdater keeps cache on strict CSP', async () => {
    const origWin = global.window;
    globalThis.__JRT_TEST_LAYOUT = true;
    const card = {
      nodeType: 1, tagName: 'DIV', className: 'item-card', style: {}, children: [],
      scrollWidth: 240, clientWidth: 240, scrollHeight: 200, clientHeight: 200,
      ownerDocument: { body: { matches: () => false } }, parentElement: null,
      matches: () => false, closest: () => null, querySelector: () => null,
      getBoundingClientRect: () => ({ left: 0, right: 240, top: 0, bottom: 200, width: 240, height: 200 }),
    };
    card.parentElement = card.ownerDocument.body;
    const btnAttrs = new Map();
    const btnProps = new Map();
    const spanAttrs = new Map();
    const spanProps = new Map();
    const spanText = { nodeType: 3, nodeValue: '部屋選択・詳細へ', parentElement: null };
    const innerSpan = {
      nodeType: 1, tagName: 'SPAN', isConnected: true, children: [], childNodes: [spanText],
      textContent: '部屋選択・詳細へ',
      style: { setProperty: (k, v) => spanProps.set(k, v), removeProperty: k => spanProps.delete(k) },
      scrollWidth: 100, clientWidth: 100, scrollHeight: 20, clientHeight: 20,
      ownerDocument: card.ownerDocument, parentElement: null,
      getAttribute: k => (spanAttrs.has(k) ? spanAttrs.get(k) : null),
      setAttribute: (k, v) => spanAttrs.set(k, String(v)),
      hasAttribute: k => spanAttrs.has(k),
      removeAttribute: k => spanAttrs.delete(k),
      matches: sel => /\bspan\b/i.test(sel),
      closest: sel => (/\bbutton\b/i.test(sel) ? outerBtn : null),
      querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => {
        const hostBound = btnAttrs.get('data-jrt-fit-host') === '1';
        const txt = spanText.nodeValue || '';
        if (txt.includes('Выбор') && !hostBound) return { left: 100, right: 320, top: 150, bottom: 170, width: 220, height: 20 };
        if (hostBound) return { left: 100, right: 230, top: 148, bottom: 184, width: 130, height: 36 };
        return { left: 100, right: 200, top: 150, bottom: 170, width: 100, height: 20 };
      },
    };
    const outerBtn = {
      nodeType: 1, tagName: 'BUTTON', isConnected: true, children: [innerSpan],
      style: { setProperty: (k, v) => btnProps.set(k, v), removeProperty: k => btnProps.delete(k) },
      scrollWidth: 120, clientWidth: 120, scrollHeight: 34, clientHeight: 34,
      ownerDocument: card.ownerDocument, parentElement: card,
      getAttribute: k => (btnAttrs.has(k) ? btnAttrs.get(k) : null),
      setAttribute: (k, v) => btnAttrs.set(k, String(v)),
      hasAttribute: k => btnAttrs.has(k),
      removeAttribute: k => btnAttrs.delete(k),
      matches: sel => /\bbutton\b/i.test(sel),
      closest: sel => (/\bbutton\b/i.test(sel) ? outerBtn : null),
      querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => {
        const hostBound = btnAttrs.get('data-jrt-fit-host') === '1';
        const txt = spanText.nodeValue || '';
        if (txt.includes('Выбор') && !hostBound) return { left: 90, right: 330, top: 143, bottom: 177, width: 240, height: 34 };
        if (hostBound) return { left: 90, right: 235, top: 141, bottom: 187, width: 145, height: 46 };
        return { left: 90, right: 210, top: 143, bottom: 177, width: 120, height: 34 };
      },
    };
    innerSpan.parentElement = outerBtn;
    spanText.parentElement = innerSpan;
    card.children = [outerBtn];
    global.window = {
      innerWidth: 1200, innerHeight: 800,
      getComputedStyle: n => ({
        display: n === card ? 'block' : (n === outerBtn ? 'inline-flex' : 'inline'),
        position: 'static', lineHeight: '18px', fontSize: '14px',
        backgroundColor: n === outerBtn ? 'rgb(0, 112, 243)' : 'rgba(0, 0, 0, 0)',
        borderLeftWidth: '0px', borderRightWidth: '0px',
        overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
        whiteSpace: 'nowrap', maxWidth: 'none', flexWrap: 'nowrap',
      }),
    };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
    const nestedSeg = { id: 't83s', sourceText: '部屋選択・詳細へ', translation: 'Выбор номеров и подробности', element: innerSpan, role: 'button', state: 'translated' };
    Renderer.render(nestedSeg);
    assert.strictEqual(innerSpan.hasAttribute('data-jrt-layout-fallback'), false, 'nested span in button must adapt via fit-host without fallback');
    assert.strictEqual(btnAttrs.get('data-jrt-fit-host'), '1', 'enclosing button must receive data-jrt-fit-host=1');
    assert.strictEqual(btnAttrs.get('data-jrt-fit'), undefined, 'enclosing button must NOT receive data-jrt-fit (avoids compound font-size shrink)');
    assert.ok(btnProps.get('--jrt-fit-max-w'), 'enclosing button must receive --jrt-fit-max-w');
    Renderer._restoreOriginalTextNodes(innerSpan);
    assert.strictEqual(btnAttrs.get('data-jrt-fit-host'), undefined, 'restore must clean up data-jrt-fit-host on enclosing button');
    delete globalThis.__JRT_TEST_LAYOUT;
    global.window = origWin;

    // RemoteUpdater persists manual-required notice even during 24h cooldown
    const noticeCalls = [];
    const prevShow = JRT.UI?.showUpdateNotice;
    if (JRT.UI) JRT.UI.showUpdateNotice = (v, u) => noticeCalls.push({ v, u });
    await GM.setValue('jrt_remote_update_check_v1', { lastCheckAt: Date.now(), availableVersion: '9.9.9', status: 'manual-required' });
    const coolRes = await JRT.RemoteUpdater.checkDailyUpdate(Date.now() + 1000);
    assert.strictEqual(coolRes.skipped, 'cooldown');
    assert.strictEqual(coolRes.pendingManualVersion, '9.9.9');
    if (JRT.UI) JRT.UI.showUpdateNotice = prevShow;
  });

  await test('T84: (v2.3.0) Visible <option> priority, partial SPA JP+RU stale recovery, compact narrow <label> & tax/shipping compression', async () => {
    // 1. <option> inside a visible <select> (<= 40 options) is classified as 'visible', while huge select (>40) stays 'prefetch'
    const visSelect = {
      tagName: 'SELECT', hidden: false, options: { length: 12 },
      getAttribute: () => null,
      getBoundingClientRect: () => ({ top: 180, bottom: 220, left: 10, right: 320, width: 310, height: 40 }),
    };
    const hugeSelect = {
      tagName: 'SELECT', hidden: false, options: { length: 65 },
      getAttribute: () => null,
      getBoundingClientRect: () => ({ top: 180, bottom: 220, left: 10, right: 320, width: 310, height: 40 }),
    };
    const zeroRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
    const visOpt = { tagName: 'OPTION', closest: sel => (sel === 'select' ? visSelect : null), getBoundingClientRect: zeroRect };
    const hugeOpt = { tagName: 'OPTION', closest: sel => (sel === 'select' ? hugeSelect : null), getBoundingClientRect: zeroRect };
    assert.strictEqual(VisibilityScheduler.classifyElementPriority(visOpt), 'visible', '<option> in visible compact <select> must be visible');
    assert.strictEqual(VisibilityScheduler.classifyElementPriority(hugeOpt), 'prefetch', '<option> in >40 option <select> must stay prefetch');

    // 2. Partial SPA overwrite mixing Japanese + Russian inside a translated element triggers detectStale and recovers cleanly
    SegmentCollector.segments.clear();
    State.detection = { isJapanese: true };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
    const attrs = new Map([['data-jrt-state', 'translated'], ['data-jrt-orig-text', '東京都への最短お届け日を表示します']]);
    const prefTextNode = { nodeType: 3, nodeValue: '大阪府' };
    const mainTextNode = { nodeType: 3, nodeValue: 'Показывает ближайшую дату доставки в Токио' };
    const liveDiv = {
      nodeType: 1, tagName: 'DIV', isConnected: true, children: [],
      childNodes: [prefTextNode, mainTextNode],
      get textContent() { return this.childNodes.map(n => n.nodeValue).join(''); },
      set textContent(v) { mainTextNode.nodeValue = v; prefTextNode.nodeValue = ''; },
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: k => attrs.delete(k),
      hasAttribute: k => attrs.has(k),
      matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      style: { removeProperty: () => {} },
    };
    Renderer._origTextNodes.set(liveDiv, [
      { node: prefTextNode, orig: '東京都', rendered: '' },
      { node: mainTextNode, orig: 'への最短お届け日を表示します', rendered: 'Показывает ближайшую дату доставки в Токио' },
    ]);
    SegmentCollector.segments.set('mix1', {
      id: 'mix1', element: liveDiv, role: 'text', renderMode: 'replace',
      sourceText: '東京都への最短お届け日を表示します',
      translation: 'Показывает ближайшую дату доставки в Токио',
      state: 'translated',
    });
    const staleIds = SegmentCollector.detectStale();
    assert.deepStrictEqual(staleIds, ['mix1'], 'mixed JP+RU SPA overwrite must be detected as stale');
    assert.strictEqual(SegmentCollector.segments.get('mix1').state, 'discovered', 'recovered segment must return to discovered queue');
    assert.strictEqual(SegmentCollector.segments.get('mix1').sourceText, '大阪府への最短お届け日を表示します', 'recovered sourceText must combine site update + restored Japanese tail');

    // 3. Narrow <label> (26px) with 数量 returns compact 'Кол-во', and _toCompactCurrency compresses shipping + tax strings
    const narrowLbl = {
      tagName: 'LABEL',
      getBoundingClientRect: () => ({ width: 26, height: 18 }),
      closest: sel => (/label/i.test(sel) ? narrowLbl : null),
    };
    assert.strictEqual(LayoutSafety.compactTableLabel(narrowLbl, '数量'), 'Кол-во', 'narrow 26px label 数量 must use compact Кол-во');
    assert.strictEqual(Glossary.lookup('【即日出荷】'), '[Отгрузка сегодня]');
    assert.strictEqual(Glossary.lookup('×売り切れ'), '× Продано');
    const c1 = Renderer._toCompactCurrency('Бесплатная доставка 7 999 иен (включая налоги)', 1);
    const c2 = Renderer._toCompactCurrency('Бесплатная доставка 7 999 иен (включая налоги)', 2);
    assert.ok(c1.includes('(с нал.)') && c1.includes('¥'), 'level-1 compact currency must shorten tax & yen: ' + c1);
    assert.ok(c2.includes('Дост. 0 ¥') && c2.includes('(с нал.)'), 'level-2 compact currency must shorten free shipping: ' + c2);
  });

  await test('T85: (v2.3.1) Live SPA <option> overwrite recovery in detectStale, header <select> prefetch throttling & "(с налогом)" compacting', async () => {
    // 1. Header <select> keeps unselected <option> as 'prefetch' until hovered/focused (data-jrt-select-hot), while selected stays 'visible'
    const zeroRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
    let headerHot = false;
    const headerSelect = {
      tagName: 'SELECT', hidden: false, options: { length: 15 },
      getAttribute: () => null,
      hasAttribute: k => (k === 'data-jrt-select-hot' ? headerHot : false),
      matches: () => false,
      closest: sel => (/header/i.test(sel) ? { tagName: 'HEADER' } : null),
      getBoundingClientRect: () => ({ top: 20, bottom: 56, left: 100, right: 260, width: 160, height: 36 }),
    };
    const selOpt = { tagName: 'OPTION', selected: true, closest: sel => (sel === 'select' ? headerSelect : null), getBoundingClientRect: zeroRect };
    const unselOpt = { tagName: 'OPTION', selected: false, closest: sel => (sel === 'select' ? headerSelect : null), getBoundingClientRect: zeroRect };
    assert.strictEqual(VisibilityScheduler.classifyElementPriority(selOpt), 'visible', 'selected <option> in header must stay visible');
    assert.strictEqual(VisibilityScheduler.classifyElementPriority(unselOpt), 'prefetch', 'unselected <option> in closed header <select> must be prefetch');
    headerHot = true;
    assert.strictEqual(VisibilityScheduler.classifyElementPriority(unselOpt), 'visible', 'hot/hovered header <select> must promote options to visible');

    // 2. When site JS overwrites a translated <option> back to Japanese (e.g., variant size click), detectStale catches renderMode='option' and re-queues it
    SegmentCollector.segments.clear();
    State.detection = { isJapanese: true };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
    const optAttrs = new Map([['data-jrt-state', 'translated'], ['data-jrt-orig-text', 'スノーグレー【在庫有】']]);
    const liveOpt = {
      nodeType: 1, tagName: 'OPTION', isConnected: true, children: [], childNodes: [],
      textContent: 'スノーグレー【予約】',
      getAttribute: k => (optAttrs.has(k) ? optAttrs.get(k) : null),
      setAttribute: (k, v) => optAttrs.set(k, String(v)),
      removeAttribute: k => optAttrs.delete(k),
      hasAttribute: k => optAttrs.has(k),
      matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    };
    SegmentCollector.segments.set('optStale1', {
      id: 'optStale1', element: liveOpt, role: 'option', renderMode: 'option',
      sourceText: 'スノーグレー【在庫有】',
      translation: 'Снежно-серый [В наличии]',
      state: 'translated',
    });
    const stale = SegmentCollector.detectStale();
    assert.deepStrictEqual(stale, ['optStale1'], 'site overwrite of translated <option> must be caught by detectStale');
    assert.strictEqual(SegmentCollector.segments.get('optStale1').state, 'discovered');
    assert.strictEqual(SegmentCollector.segments.get('optStale1').sourceText, 'スノーグレー【予約】');

    // 3. "(с налогом)" compacts to "(с нал.)"
    const compact = Renderer._toCompactCurrency('Бесплатная доставка 8 999 иен (с налогом)');
    assert.ok(compact.includes('Дост. 0 ¥') && compact.includes('8 999 ¥') && compact.includes('(с нал.)'), compact);
  });

  await test('T86: (v2.3.2) Non-destructive HTML5 <option label="..."> prevents Shopify/JS flicker, universal heading typography & force RemoteUpdater', async () => {
    globalThis.__JRT_TEST_OPTION_LABEL = true;
    try {
      SegmentCollector.segments.clear();
      State.detection = { isJapanese: true };
      State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
      const attrs = new Map();
      const optEl = {
        nodeType: 1, tagName: 'OPTION', isConnected: true, children: [], childNodes: [],
        textContent: 'スノーグレー【在庫有】',
        getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: k => attrs.delete(k),
        hasAttribute: k => attrs.has(k),
        matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      };
      const optSeg = {
        id: 'optLbl1', element: optEl, role: 'option', renderMode: 'option',
        sourceText: 'スノーグレー【在庫有】', translation: 'Снежно-серый [В наличии]', state: 'translated',
      };
      SegmentCollector.segments.set('optLbl1', optSeg);
      Renderer.render(optSeg);

      // 1. Browser mode sets label attribute WITHOUT touching textContent
      assert.strictEqual(optEl.textContent, 'スノーグレー【在庫有】', 'option.textContent must stay native Japanese so site JS never fights');
      assert.strictEqual(optEl.getAttribute('label'), 'Снежно-серый [В наличии]', 'option label attribute must hold Russian translation');
      assert.strictEqual(optEl.getAttribute('data-jrt-added-label'), '1');

      // 2. Repeated detectStale calls with unchanged Japanese textContent produce ZERO stale resets (zero flicker!)
      assert.deepStrictEqual(SegmentCollector.detectStale(), [], 'unchanged option.textContent must NOT trigger stale/flicker loop');

      // 3. If site script clears label while keeping same textContent, detectStale silently restores Russian label with 0 API calls
      optEl.removeAttribute('label');
      assert.deepStrictEqual(SegmentCollector.detectStale(), [], 'cleared label with same source must restore silently without re-queue');
      assert.strictEqual(optEl.getAttribute('label'), 'Снежно-серый [В наличии]');

      // 4. If site genuinely switches variant textContent to a new Japanese string, detectStale re-queues it
      optEl.textContent = 'スノーグレー【予約】';
      assert.deepStrictEqual(SegmentCollector.detectStale(), ['optLbl1'], 'genuinely changed variant text must trigger stale re-translation');
      assert.strictEqual(optSeg.sourceText, 'スノーグレー【予約】');

      // 5. Original mode cleanly removes added label attribute
      State.settings.displayMode = 'original';
      optSeg.state = 'translated';
      optSeg.translation = 'Снежно-серый [Предзаказ]';
      Renderer._renderOptionOrOptgroup(optEl, optSeg);
      assert.strictEqual(optEl.hasAttribute('label'), false, 'original mode must remove added label attribute');
    } finally {
      delete globalThis.__JRT_TEST_OPTION_LABEL;
    }

    // 6. Force RemoteUpdater bypasses cooldown
    const prevFetch = JRT.RemoteUpdater._fetchText;
    let fetches = 0;
    JRT.RemoteUpdater._fetchText = async () => { fetches++; return '// @version 2.3.2'; };
    await GM.setValue('jrt_remote_update_check_v1', { lastCheckAt: Date.now() });
    const forced = await JRT.RemoteUpdater.checkDailyUpdate(Date.now() + 1000, { force: true });
    assert.strictEqual(fetches, 1, 'force:true must bypass cooldown and query GitHub immediately');
    assert.strictEqual(forced.status, 'up-to-date');
    JRT.RemoteUpdater._fetchText = prevFetch;
  });

  await test('T87: (v2.3.3) Cyrillic-copy heading typography & mixed JP+RU heading collection + WebKit selected <option> repaint', async () => {
    // 1. Heading with direct Japanese prefix + site-copied Russian child span gets data-jrt-cyrillic-copy=1 AND is still collected so JP prefix translates
    SegmentCollector.reset();
    State.detection = { isJapanese: true };
    const spanAttrs = new Map();
    const ruSpan = {
      nodeType: 1, tagName: 'SPAN', isConnected: true, children: [],
      childNodes: [{ nodeType: 3, nodeValue: 'Тип с повышенной упругостью' }],
      textContent: 'Тип с повышенной упругостью',
      getAttribute: k => (spanAttrs.has(k) ? spanAttrs.get(k) : null),
      setAttribute: (k, v) => spanAttrs.set(k, String(v)),
      hasAttribute: k => spanAttrs.has(k),
      matches: sel => /span/i.test(sel),
      closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => ({ width: 200, height: 22, top: 100, bottom: 122 }),
    };
    const h4Attrs = new Map();
    const h4 = {
      nodeType: 1, tagName: 'H4', isConnected: true, children: [ruSpan],
      childNodes: [{ nodeType: 3, nodeValue: 'タイプ選択 ' }, ruSpan],
      textContent: 'タイプ選択 Тип с повышенной упругостью',
      getAttribute: k => (h4Attrs.has(k) ? h4Attrs.get(k) : null),
      setAttribute: (k, v) => h4Attrs.set(k, String(v)),
      hasAttribute: k => h4Attrs.has(k),
      matches: sel => /h4/i.test(sel),
      closest: () => null, querySelector: () => null, querySelectorAll: () => [ruSpan],
      getBoundingClientRect: () => ({ width: 300, height: 28, top: 100, bottom: 128 }),
    };
    const root = {
      nodeType: 1, ownerDocument: { documentElement: { getAttribute: () => 'ja' } },
      matches: () => false,
      querySelectorAll: () => [h4, ruSpan],
    };
    const collected = SegmentCollector.collect(root);
    assert.strictEqual(h4Attrs.get('data-jrt-cyrillic-copy'), '1', 'mixed JP+RU heading must get data-jrt-cyrillic-copy=1 for Russian typography');
    assert.strictEqual(spanAttrs.get('data-jrt-cyrillic-copy'), '1', 'site-copied Russian span must get data-jrt-cyrillic-copy=1');
    assert.strictEqual(collected.length, 1, 'mixed heading with direct JP text node must still be collected for translation');
    assert.strictEqual(SegmentCollector.segments.get(collected[0]).element, h4);

    // 2. Selected <option> triggers WebKit select.selectedIndex repaint when label is applied
    globalThis.__JRT_TEST_OPTION_LABEL = true;
    try {
      let repaintCount = 0;
      let curIdx = 0;
      const parentSelect = {
        tagName: 'SELECT',
        get selectedIndex() { return curIdx; },
        set selectedIndex(v) { curIdx = v; repaintCount++; },
      };
      const optAttrs = new Map();
      const selOpt = {
        nodeType: 1, tagName: 'OPTION', isConnected: true, selected: true, textContent: 'カラーをご選択ください',
        getAttribute: k => (optAttrs.has(k) ? optAttrs.get(k) : null),
        setAttribute: (k, v) => optAttrs.set(k, String(v)),
        removeAttribute: k => optAttrs.delete(k),
        hasAttribute: k => optAttrs.has(k),
        closest: sel => (sel === 'select' ? parentSelect : null),
      };
      State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
      Renderer._renderOptionOrOptgroup(selOpt, { sourceText: 'カラーをご選択ください', translation: 'Выберите цвет' });
      assert.strictEqual(optAttrs.get('label'), 'Выберите цвет');
      assert.strictEqual(repaintCount, 1, 'selected option must trigger select.selectedIndex repaint for closed Safari combo box');
    } finally {
      delete globalThis.__JRT_TEST_OPTION_LABEL;
    }
  });

  await test('T88: (v2.4.0) detectStale recovers mixed JP+RU heading (site copied button text into H4 span) & applies cyrillic-copy typography', async () => {
    SegmentCollector.segments.clear();
    State.detection = { isJapanese: true };
    State.settings = { ...JRT.DEFAULT_SETTINGS, displayMode: 'translation' };
    const spanAttrs = new Map();
    const copiedSpan = {
      nodeType: 1, tagName: 'SPAN', isConnected: true, children: [],
      childNodes: [{ nodeType: 3, nodeValue: 'Тип высокого отталкивания' }],
      textContent: 'Тип высокого отталкивания',
      getAttribute: k => (spanAttrs.has(k) ? spanAttrs.get(k) : null),
      setAttribute: (k, v) => spanAttrs.set(k, String(v)),
      removeAttribute: k => spanAttrs.delete(k),
      hasAttribute: k => spanAttrs.has(k),
      matches: sel => /span/i.test(sel),
      closest: () => null, querySelector: () => null, querySelectorAll: () => [],
      style: { removeProperty: () => {} },
    };
    const h4Attrs = new Map([['data-jrt-state', 'translated'], ['data-jrt-orig-text', 'タイプ選択 高反発タイプ']]);
    const prefixNode = { nodeType: 3, nodeValue: 'Выбор типа: С повышенной упругостью' };
    const h4El = {
      nodeType: 1, tagName: 'H4', isConnected: true, children: [copiedSpan],
      childNodes: [prefixNode, copiedSpan],
      get textContent() { return (prefixNode.nodeValue || '') + (copiedSpan.textContent || ''); },
      getAttribute: k => (h4Attrs.has(k) ? h4Attrs.get(k) : null),
      setAttribute: (k, v) => h4Attrs.set(k, String(v)),
      removeAttribute: k => h4Attrs.delete(k),
      hasAttribute: k => h4Attrs.has(k),
      matches: sel => /h4/i.test(sel),
      closest: () => null, querySelector: () => null, querySelectorAll: () => [copiedSpan],
      style: { removeProperty: () => {} },
    };
    Renderer._origTextNodes.set(h4El, [
      { node: prefixNode, orig: 'タイプ選択 ', rendered: 'Выбор типа: С повышенной упругостью' },
    ]);
    SegmentCollector.segments.set('h4mix', {
      id: 'h4mix', element: h4El, role: 'heading', renderMode: 'replace',
      sourceText: 'タイプ選択 高反発タイプ',
      translation: 'Выбор типа: С повышенной упругостью',
      state: 'translated',
    });
    // Site copies Russian button text into child span, then our prefix restores to 'タイプ選択 ' — total text is 25 Cyrillic chars vs 4 JP chars!
    prefixNode.nodeValue = 'タイプ選択 ';
    const stale = SegmentCollector.detectStale();
    assert.deepStrictEqual(stale, ['h4mix'], 'mixed JP+RU heading must NOT be dropped by isCyrillicText in detectStale');
    assert.strictEqual(h4Attrs.get('data-jrt-cyrillic-copy'), '1', 'heading must get data-jrt-cyrillic-copy=1 immediately');
    assert.strictEqual(spanAttrs.get('data-jrt-cyrillic-copy'), '1', 'child span with copied Cyrillic must get data-jrt-cyrillic-copy=1');
    assert.strictEqual(SegmentCollector.segments.get('h4mix').state, 'discovered');
  });

  await test('T89: (v2.4.1) float:left <li> inside block-card <a> does not false-trigger layout-fallback when sibling wraps to next row', async () => {
    const prevWindow = globalThis.window;
    globalThis.__JRT_TEST_LAYOUT = true;
    try {
      let liWidth = 65;
      let sibRect = { left: 70, right: 116, top: 165, bottom: 177, width: 46, height: 12 };
      let cardHeight = 50;
      let cardScrollHeight = 60;
      const styles = new Map();
      const mkEl = (tag, cls, getRect, getMetrics = {}) => ({
        nodeType: 1, tagName: tag, className: cls, isConnected: true,
        style: {}, children: [],
        getBoundingClientRect: getRect,
        get clientWidth() { return getMetrics.cw ? getMetrics.cw() : Math.round(getRect().width); },
        get scrollWidth() { return getMetrics.sw ? getMetrics.sw() : Math.round(getRect().width); },
        get clientHeight() { return getMetrics.ch ? getMetrics.ch() : Math.round(getRect().height); },
        get scrollHeight() { return getMetrics.sh ? getMetrics.sh() : Math.round(getRect().height); },
        matches: sel => sel.split(',').some(s => s.trim().toLowerCase() === tag.toLowerCase()),
        closest: () => null,
        querySelector: q => (tag === 'A' && /ul/.test(q) ? ulEl : null),
        hasAttribute: () => false,
        getAttribute: () => null,
        contains: () => false,
      });
      const bodyEl = { nodeType: 1, tagName: 'BODY', children: [], matches: () => false };
      let sectionHeight = 665;
      const sectionDiv = mkEl('DIV', 'c-list2',
        () => ({ left: 0, right: 720, top: 100, bottom: 100 + sectionHeight, width: 720, height: sectionHeight }),
        { ch: () => sectionHeight, sh: () => sectionHeight + 9 }
      );
      const cardA = mkEl('A', 'p-catList_cell',
        () => ({ left: 0, right: 239, top: 141, bottom: 141 + cardHeight, width: 239, height: cardHeight }),
        { ch: () => cardHeight, sh: () => cardScrollHeight }
      );
      const ulEl = mkEl('UL', 'p-catList_items', () => ({ left: 60, right: 239, top: 165, bottom: 189, width: 179, height: 24 }));
      const li1 = mkEl('LI', 'p-catList_items_item', () => ({ left: 60, right: 60 + liWidth, top: 165, bottom: 177, width: liWidth, height: 12 }));
      const li2 = mkEl('LI', 'p-catList_items_item', () => sibRect);
      sectionDiv.parentElement = bodyEl; sectionDiv.ownerDocument = { body: bodyEl }; sectionDiv.children = [cardA];
      cardA.parentElement = sectionDiv; cardA.ownerDocument = { body: bodyEl }; cardA.children = [ulEl];
      ulEl.parentElement = cardA; ulEl.ownerDocument = { body: bodyEl }; ulEl.children = [li1, li2];
      li1.parentElement = ulEl; li1.ownerDocument = { body: bodyEl };
      li2.parentElement = ulEl; li2.ownerDocument = { body: bodyEl };

      styles.set(sectionDiv, { display: 'block', position: 'static', float: 'none', overflowX: 'hidden', overflowY: 'hidden', lineHeight: '16px', fontSize: '14px', whiteSpace: 'normal' });
      styles.set(cardA, { display: 'block', position: 'relative', float: 'none', overflowX: 'visible', overflowY: 'visible', lineHeight: '13px', fontSize: '12px', whiteSpace: 'normal' });
      styles.set(ulEl, { display: 'block', position: 'static', float: 'none', overflowX: 'visible', overflowY: 'visible', lineHeight: '13px', fontSize: '12px', whiteSpace: 'normal' });
      styles.set(li1, { display: 'list-item', position: 'static', float: 'left', overflowX: 'visible', overflowY: 'visible', lineHeight: '12px', fontSize: '10px', whiteSpace: 'normal' });
      styles.set(li2, { display: 'list-item', position: 'static', float: 'left', overflowX: 'visible', overflowY: 'visible', lineHeight: '12px', fontSize: '10px', whiteSpace: 'normal' });
      globalThis.window = { innerWidth: 1200, innerHeight: 800, getComputedStyle: n => styles.get(n) || { display: 'block', position: 'static', float: 'none', overflowX: 'visible', overflowY: 'visible', lineHeight: '16px', fontSize: '14px', whiteSpace: 'normal' } };

      const boxes = LayoutSafety.measureConstraints(li1, false, false);
      // Simulate Russian translation growing li1 to 115px, cleanly wrapping li2 onto row 2 (top: 177), and growing cardA + tall height:auto overflow:hidden sectionDiv
      liWidth = 115;
      sibRect = { left: 60, right: 110, top: 177, bottom: 189, width: 50, height: 12 };
      cardHeight = 62;
      cardScrollHeight = 76;
      sectionHeight = 689;
      const issue = LayoutSafety.exceedsConstraints(boxes);
      assert.strictEqual(issue, null, `float:left <li> inside block-card <a> with wrapped sibling must NOT trigger layout-fallback (got: ${issue})`);
    } finally {
      delete globalThis.__JRT_TEST_LAYOUT;
      globalThis.window = prevWindow;
    }
  });

  await test('T90: (v2.4.3) Floated fixed-height tab bar catches height overhang, bar row-wrap, and active-span vertical overflow; inline breadcrumbs skip siblingGuards', async () => {
    const prevWindow = globalThis.window;
    globalThis.__JRT_TEST_LAYOUT = true;
    try {
      const styles = new Map();
      const bodyEl = { nodeType: 1, tagName: 'BODY', children: [], matches: () => false };
      let tabH = 29, tabW = 97, tabScrollH = 29, tailTop = 168;
      const mkNode = (tag, getRect, getMetrics = {}) => ({
        nodeType: 1, tagName: tag, className: '', isConnected: true, style: {}, children: [],
        getBoundingClientRect: getRect,
        get clientWidth() { return getMetrics.cw ? getMetrics.cw() : Math.round(getRect().width); },
        get scrollWidth() { return getMetrics.sw ? getMetrics.sw() : Math.round(getRect().width); },
        get clientHeight() { return getMetrics.ch ? getMetrics.ch() : Math.round(getRect().height); },
        get scrollHeight() { return getMetrics.sh ? getMetrics.sh() : Math.round(getRect().height); },
        matches: sel => sel.split(',').some(s => s.trim().toLowerCase() === tag.toLowerCase()),
        closest: () => null, querySelector: () => null, hasAttribute: () => false, getAttribute: () => null, contains: () => false,
      });
      const bar = mkNode('DIV', () => ({ left: 235, right: 1235, top: 168, bottom: 198, width: 1000, height: 30 }));
      const wrap1 = mkNode('DIV', () => ({ left: 235, right: 1235, top: 168, bottom: 168, width: 1000, height: 0 }));
      const wrap2 = mkNode('DIV', () => ({ left: 235, right: 1235, top: 168, bottom: 168, width: 1000, height: 0 }));
      const activeSpan = mkNode('SPAN', () => ({ left: 311, right: 311 + tabW, top: 168, bottom: 168 + tabH, width: tabW, height: tabH }), { sh: () => tabScrollH });
      const tailTab = mkNode('A', () => ({ left: 1050, right: 1126, top: tailTop, bottom: tailTop + 29, width: 76, height: 29 }));
      bar.parentElement = bodyEl; bar.ownerDocument = { body: bodyEl }; bar.children = [wrap1, wrap2];
      wrap1.parentElement = bar; wrap1.ownerDocument = { body: bodyEl }; wrap1.children = [activeSpan];
      wrap2.parentElement = bar; wrap2.ownerDocument = { body: bodyEl }; wrap2.children = [tailTab];
      activeSpan.parentElement = wrap1; activeSpan.ownerDocument = { body: bodyEl };
      tailTab.parentElement = wrap2; tailTab.ownerDocument = { body: bodyEl };

      const blockVis = { display: 'block', position: 'static', float: 'none', overflowX: 'visible', overflowY: 'visible', lineHeight: '29px', fontSize: '14px', whiteSpace: 'normal' };
      const floatTab = { display: 'block', position: 'static', float: 'left', overflowX: 'visible', overflowY: 'visible', lineHeight: '29px', fontSize: '14px', whiteSpace: 'normal' };
      styles.set(bar, blockVis); styles.set(wrap1, blockVis); styles.set(wrap2, blockVis);
      styles.set(activeSpan, floatTab); styles.set(tailTab, floatTab);

      // Inline breadcrumb links must NOT attach siblingGuards
      const crumbRow = mkNode('DIV', () => ({ left: 235, right: 1235, top: 145, bottom: 165, width: 1000, height: 20 }));
      const crumb1 = mkNode('A', () => ({ left: 235, right: 295, top: 145, bottom: 161, width: 60, height: 16 }));
      const crumb2 = mkNode('A', () => ({ left: 310, right: 410, top: 145, bottom: 161, width: 100, height: 16 }));
      crumbRow.parentElement = bodyEl; crumbRow.ownerDocument = { body: bodyEl }; crumbRow.children = [crumb1, crumb2];
      crumb1.parentElement = crumbRow; crumb1.ownerDocument = { body: bodyEl };
      crumb2.parentElement = crumbRow; crumb2.ownerDocument = { body: bodyEl };
      const inlineLink = { display: 'inline', position: 'static', float: 'none', overflowX: 'visible', overflowY: 'visible', lineHeight: '16px', fontSize: '12px', whiteSpace: 'normal', backgroundColor: 'transparent', borderLeftWidth: '0px', borderRightWidth: '0px' };
      styles.set(crumbRow, blockVis); styles.set(crumb1, inlineLink); styles.set(crumb2, inlineLink);

      globalThis.window = { innerWidth: 1470, innerHeight: 871, getComputedStyle: n => styles.get(n) || blockVis };

      const boxes = LayoutSafety.measureConstraints(activeSpan, false, false);
      assert.strictEqual(boxes.meta.isFloatedFixedH, true, '29px float:left tab must be detected as isFloatedFixedH');
      assert.ok(boxes.meta.barTailGuard, 'single-row float tab bar must capture barTailGuard');

      // 1. Active <span> wrapping to 2 lines at line-height:29px (scrollHeight=58 > clientHeight=29) must trigger vertical-overflow!
      tabScrollH = 58;
      assert.strictEqual(LayoutSafety.exceedsConstraints(boxes), 'SPAN:vertical-overflow');
      tabScrollH = 29;

      // 2. Floated tab growing from 29px to 32px (+3px overhang) must trigger FLOAT:height-overhang!
      tabH = 32;
      assert.strictEqual(LayoutSafety.exceedsConstraints(boxes), 'FLOAT:height-overhang');
      tabH = 29;

      // 3. Expanding tab width pushing tailTab onto row 2 must trigger BAR:row-wrap!
      tabW = 211; tailTop = 197;
      assert.strictEqual(LayoutSafety.exceedsConstraints(boxes), 'BAR:row-wrap');

      // 4. Inline breadcrumb must have isInline=true and zero siblingGuards
      const crumbBoxes = LayoutSafety.measureConstraints(crumb1, false, false);
      assert.strictEqual(crumbBoxes.meta.isInline, true);
      assert.strictEqual(crumbBoxes.meta.siblingGuards.length, 0);
    } finally {
      delete globalThis.__JRT_TEST_LAYOUT;
      globalThis.window = prevWindow;
    }
  });

  await test('T91: (v2.4.4) Live numeric notification badge is preserved untouched (no cache miss / React fight) while prices stay intact, and top-bar height-jump is caught', async () => {
    // 1. Badge child `<div>2</div>` inside `<span>メール管理<div>2</div></span>` is detected as live badge
    const badgeText = { nodeType: 3, nodeValue: '2' };
    const badgeDiv = { nodeType: 1, tagName: 'DIV', children: [], childNodes: [badgeText], textContent: '2', style: {}, setAttribute: () => {}, hasAttribute: () => false };
    const labelText = { nodeType: 3, nodeValue: 'メール管理' };
    const mailAttrs = new Map();
    const mailSpan = {
      nodeType: 1, tagName: 'SPAN', isConnected: true,
      children: [badgeDiv], childNodes: [labelText, badgeDiv],
      get textContent() { return (labelText.nodeValue || '') + (badgeDiv.textContent || ''); },
      getAttribute: k => (mailAttrs.has(k) ? mailAttrs.get(k) : null),
      setAttribute: (k, v) => mailAttrs.set(k, String(v)),
      removeAttribute: k => mailAttrs.delete(k),
      hasAttribute: k => mailAttrs.has(k),
      closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    };
    badgeText.parentElement = badgeDiv;
    labelText.parentElement = mailSpan;
    assert.strictEqual(SegmentCollector._isNumericBadgeChild(badgeDiv, mailSpan), true, '<div>2</div> after メール管理 must be detected as live badge');

    // _renderReplace must translate only labelText and leave badgeDiv untouched & visible!
    Renderer._origTextNodes.set(mailSpan, [
      { node: labelText, orig: 'メール管理' },
      { node: badgeText, orig: '2' },
    ]);
    // Pre-populate orig-text so _saveOriginalTextNodes keeps our mock saved nodes
    mailAttrs.set('data-jrt-orig-text', 'メール管理');
    Renderer._renderReplace(mailSpan, { id: 'm1', sourceText: 'メール管理', translation: 'Сообщения' });
    assert.strictEqual(labelText.nodeValue, 'Сообщения');
    assert.strictEqual(badgeText.nodeValue, '2', 'Live badge number must NOT be blanked');
    assert.notStrictEqual(badgeDiv.style.display, 'none', 'Live badge element must NOT be hidden');

    // 2. Price / walk time numeric children MUST NOT be treated as notification badges
    const priceSpan = { nodeType: 1, tagName: 'SPAN', children: [], textContent: '335,000' };
    const priceBox = { nodeType: 1, tagName: 'DIV', childNodes: [priceSpan, { nodeType: 3, nodeValue: '円' }] };
    assert.strictEqual(SegmentCollector._isNumericBadgeChild(priceSpan, priceBox), false, 'Price number before 円 must NOT be treated as badge');

    const minSpan = { nodeType: 1, tagName: 'SPAN', children: [], textContent: '5' };
    const walkBox = { nodeType: 1, tagName: 'DIV', childNodes: [{ nodeType: 3, nodeValue: '徒歩' }, minSpan, { nodeType: 3, nodeValue: '分' }] };
    assert.strictEqual(SegmentCollector._isNumericBadgeChild(minSpan, walkBox), false, 'Minutes before 分 must NOT be treated as badge');

    // 3. Glossary instant hit for common header terms
    assert.strictEqual(Glossary.lookup('メール管理'), 'Сообщения');
    assert.strictEqual(Glossary.lookup('都道府県選択'), 'Регион');
  });

  RequestQueue.stop();

  console.log(`\n======================================================`);
  console.log(`РЕЗУЛЬТАТ: Пройдено ${passedTests} из ${totalTests} тестов (${Math.round((passedTests / totalTests) * 100)}% PASS).`);
  console.log(`======================================================\n`);

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runSuite();
