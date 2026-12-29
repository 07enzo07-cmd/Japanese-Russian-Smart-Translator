const assert = require('node:assert/strict');
const path = require('node:path');
const store = new Map();
let request;
global.GM = {
  getValue: async (key, fallback) => structuredClone(store.get(key) ?? fallback),
  setValue: async (key, value) => { store.set(key, structuredClone(value)); },
  xmlHttpRequest: options => request(options),
};
const j = require(path.resolve(__dirname, '../azure-safari-pilot/Azure-Pilot.user.js'));
const { RequestQueue: queue, TranslationCache: cache, GeminiClient: gemini } = j;
const origRendererRender = j.Renderer.render.bind(j.Renderer);
const origGetTranslationQueue = j.VisibilityScheduler.getTranslationQueue.bind(j.VisibilityScheduler);
const origGeminiTranslate = gemini.translate.bind(gemini);

async function run() {
  const collector = j.SegmentCollector;
  assert.equal(collector.isCountdown('次回更新予定日まで残り約10日0時間7分8秒'), true);
  assert.equal(collector.isCountdown('駅まで徒歩8分'), false);
  assert.equal(collector.isCountdown('サービス紹介動画は30秒です。'), false);
  const attrs = new Map();
  const counter = { closest: () => null, querySelectorAll: () => [],
    hasAttribute: key => attrs.has(key), setAttribute: (key, value) => attrs.set(key, value) };
  assert.equal(collector.observeLiveChange(counter, '残り10件', '残り9件', 1000), false);
  assert.equal(collector.observeLiveChange(counter, '残り9件', '残り8件', 2000), true);
  assert.equal(counter.hasAttribute('data-jrt-live'), true);
  const cell = { closest: () => ({ getBoundingClientRect: () => ({ width: 75 }) }) };
  assert.equal(j.LayoutSafety.compactTableLabel(cell, '交通'), 'Проезд');
  assert.equal(j.LayoutSafety.compactTableLabel(cell, '東京都'), '');
  assert.equal(j.Glossary.reviewed('媒介', 'table-cell'), 'Через посредника');
  assert.equal(j.Glossary.reviewed('お部屋の近隣に駐車場があるか 聞いてみる', 'button'), 'Узнать о парковке рядом');
  assert.equal(j.Renderer._normalizeRussianProse('К\u2009в\u2009а\u2009р\u2009т\u2009и\u2009р\u2009а рядом'), 'Квартира рядом');
  assert.equal(j.Renderer._normalizeRussianProse('Дом в Ниси-Касаи и 10 000 иен'), 'Дом в Ниси-Касаи и 10 000 иен');
  const now = Date.UTC(2026, 10, 28);
  assert.equal((await queue._reserveRefinement(5000, now)).dayCalls, 1);
  assert.equal((await queue._reserveRefinement(5000, now + 100)).wait, 4900);
  for (let i = 1; i < 120; i++) assert.ok((await queue._reserveRefinement(5000, now + i * 60000)).dayCalls);
  const stop = await queue._reserveRefinement(5000, now + 120 * 60000);
  assert.equal(stop.field, 'dayTokens');
  assert.equal(stop.reset, now + 86400000);
  assert.equal(store.get(queue.AUTO_USAGE_KEY).dayCalls, 120);
  assert.equal((await queue._reserveRefinement(5000, now + 86400000)).dayCalls, 1);
  assert.equal((await queue._acquireCrossTabLease('tab1', now, 10000, true)).acquired, true);
  assert.equal((await queue._acquireCrossTabLease('tab2', now + 500, 10000, true)).acquired, false);
  await queue._releaseCrossTabLease('tab1');
  store.delete(queue.AUTO_USAGE_KEY);
  const resp = gemini._parseResponse({
    status: 429, responseHeaders: 'Retry-After: 45',
    responseText: JSON.stringify({ error: { message: 'Quota per month' } })
  }, []);
  assert.equal(resp.retryAfter, 45);
  assert.equal(resp.monthlyQuotaExhausted, true);
  assert.equal(queue._canRememberRefinement('礼金が必須です', { translation: 'Залог предусмотрен' }), false);
  assert.equal(queue._canRememberRefinement('礼金が必須です', { translation: 'Обязателен невозвратный взнос' }), true);
  assert.equal(queue._canRememberRefinement('家賃6万円', { translation: '70000 иен', numericWarn: true }), false);
  assert.equal(queue.canResolveInstantly({sourceText: '６．５万円（管理費：３，０００円）'}).translation,
    'Аренда — 65 000 иен. Обслуживание — 3 000 иен');
  assert.equal(j.Glossary.formatRentWithFee('家賃 6.5万円 管理費 3,000円'),
    'Аренда — 65 000 иен. Обслуживание — 3 000 иен');
  assert.equal(j.Glossary.formatRentWithFee('6.5万円 3,000円'), null);
  assert.equal(j.Glossary.formatRentWithFee('6.5万円(管理費込み)'), null);
  assert.equal(j.Glossary.formatRentWithFee('6.5万円(管理費3,000円から)'), null);
  assert.equal(queue._canRememberRefinement('64,000円と3,000円', {translation: '64 000 иен и 3 000 иен'}), true);
  assert.equal(queue._canRememberRefinement('64,000円と3,000円', {translation: '64 020 иен и 3 000 иен'}), false);
  assert.equal(queue._canRememberRefinement('3,000円と3,000円', {translation: '3 000 иен'}), false);
  assert.equal(queue._canRememberRefinement('65,000円', {translation: '65 тыс. иен'}), true);
  assert.equal(queue._canRememberRefinement('65,000円', {translation: '−65 000 иен'}), false);
  assert.equal(queue._canRememberRefinement('0円', {translation: '1 иена'}), false);


  request = options => options.onload({ status: 403, responseText: '{"error":{"code":403001}}' });
  assert.equal((await j.FastNMTClient.translateBatch([{ sourceText: '家賃' }], 'fixture')).blocked, true);
  request = options => options.onerror();
  await assert.rejects(j.FastNMTClient.translateBatch([{ sourceText: '家賃' }], 'fixture'), /Ошибка сети/);

  global.document = { hidden: false, title: '賃貸住宅' };
  global.window = { innerHeight: 800, innerWidth: 900 };
  global.location = {hostname: 'fixture.example', pathname: '/property/1'};
  const calc = { id: 'cost', querySelector: () => ({ textContent: '初期費用' }) };
  const navigation = { id: 'header', querySelector: () => null };
  const housingInfo = { id: 'description', querySelector: () => null };
  function makeSegment(id, text, block, role = 'text') {
    const element = { isConnected: true, tagName: 'P', closest: selector =>
        selector.startsWith('fieldset') ? block : null,
      textContent: text,
      getBoundingClientRect: () => ({top: 100, bottom: 150, left: 20, right: 320, width: 300, height: 50}) };
    return { id, role, sourceText: text, element, state: 'discovered', priority: 'visible' };
  }
  const localRent = makeSegment('local-rent', '6.5万円(管理費3,000円)', calc);
  const nav = makeSegment('nav', '会社案内', navigation, 'navigation');
  const total = makeSegment('t', '合計335,000円', calc);
  const headers = new Map();
  const table = {};
  const rentCell = {
    tagName: 'TD', textContent: total.sourceText,
    closest: selector => selector === 'table' ? table : null,
    getAttribute: name => name === 'headers' ? 'rent-header' : null,
    ownerDocument: { getElementById: id => headers.get(id) },
  };
  const label = {
    tagName: 'TH', textContent: '家賃',
    closest: selector => selector === 'table' ? table : null,
  };
  headers.set('rent-header', label);
  const originalClosest = total.element.closest;
  total.element.closest = selector => selector === 'td,th' ? rentCell : originalClosest(selector);
  const parkingButton = makeSegment('parking', '近隣の駐車場を確認する', calc, 'button');
  parkingButton.element.closest = selector => selector === 'td,th' ? rentCell :
    selector.startsWith('button') ? parkingButton.element : calc;
  rentCell.textContent = 'なし';
  label.textContent = '駐車場';
  assert.deepEqual(queue._refinementContext(parkingButton), {
    heading: '初期費用', labels: ['駐車場'], fieldValue: 'なし',
  });
  rentCell.textContent = total.sourceText;
  label.textContent = '家賃';
  const option = makeSegment('option', '指定なし', calc, 'option');
  const selectLabel = { textContent: '賃料の上限' };
  option.element.closest = selector => selector === 'select' ? { labels: [selectLabel] } :
    selector.startsWith('fieldset') ? calc : null;
  assert.deepEqual(queue._refinementContext(option), {
    heading: '初期費用', controlLabels: ['賃料の上限'],
  });
  const fee = makeSegment('fee', '仲介手数料を含みます', calc);
  const changed = makeSegment('changed', '清掃費用15,000円', calc);
  const nearby = makeSegment('nearby', '近隣の施設へ', housingInfo);
  const heading = makeSegment('heading', '周辺の施設', housingInfo, 'heading');
  j.State.active = true;
  j.State.settings = { model: 'gemini-test', apiKey: 'fixture', autoGeminiRefinement: true };
  for (const seg of [nav, total, fee, changed, nearby, heading, localRent]) j.SegmentCollector.segments.set(seg.id, seg);
  assert.equal(queue.canResolveInstantly({...nav,sourceText:'借りたい方 はこちら',element:{closest:()=>({})}}).translation,'Снять жильё');
  cache.set('内見予約・入居申込', 'gemini-test', 'Просмотр заявки', 'heading', 'nmt');
  assert.equal(queue.canResolveInstantly({...nav, role:'heading', sourceText:'内見予約・入居申込'}).translation,
    'Запись на просмотр и заявка на аренду');
  assert.equal(j.Glossary.reviewed('要確認 ３件（合計に含まない）'), 'Требуют уточнения (3). В итог не включены.');
  const rendered = [];
  j.Renderer.render = item => { rendered.push(item.id); };
  j.VisibilityScheduler.getTranslationQueue = () => [localRent, nav, total, fee, changed, nearby];
  j.FastNMTClient.translateBatch = () => new Promise(() => {});
  let reply;
  let calls = 0;
  gemini.translate = async (inputs, settings, meta) => {
    calls++;
    assert.equal(meta.singleRequest, true);
    assert.equal(meta.contextual, true);
    assert.deepEqual(inputs.map(input => input.id), calls === 1
      ? ['t', 'fee', 'changed', 'heading']
      : ['changed', 'heading']);
    const payload = gemini.buildPayload(inputs, settings, {contextual: true});
    assert.match(payload.systemInstruction.parts[0].text, /разным разделам/);
    const items = JSON.parse(payload.contents[0].parts[0].text).items;
    assert.equal(items[0].context, '初期費用');
    if (calls === 1) {
      assert.deepEqual(items[0].field, { labels: ['家賃'] });
      const groq = gemini.buildGroqPayload(inputs, 'groq:test', { contextual: true });
      assert.deepEqual(JSON.parse(groq.messages[1].content).items[0].field, items[0].field);
    }
    assert.notEqual(items[0].group, items.at(-1).group);
    return new Promise(resolve => { reply = resolve; });
  };
  assert.ok(queue._refinementPriority({sourceText:'駅から近く安心です。'.repeat(8)}) > queue._refinementPriority(total));
  // Safari can briefly report a focused page as hidden after reloading.
  global.document.hidden = true;
  global.document.hasFocus = () => true;
  queue.process();
  await new Promise(resolve => setTimeout(resolve, 1050));
  assert.equal(calls, 1, 'Gemini starts in the focused Safari page before Azure completes');
  global.document.hidden = false;
  delete global.document.hasFocus;
  assert.equal(localRent.resolvedVia, 'glossary', 'rent was rendered through the normal entry point without a model call');
  assert.deepEqual(rendered.splice(0), ['local-rent']);
  const response = { success: true, usage: { totalTokens: 386 }, items: [
    { id: 't', translation: 'Итого 335 000 иен' },
    { id: 'fee', translation: 'Включена комиссия агентства' },
    { id: 'changed', translation: 'Уборка — 15 000 иен' }
  ] };
  changed.element.textContent = '清掃費用25,000円';
  reply(response);
  await new Promise(resolve => setImmediate(resolve));
  clearTimeout(queue._refineTimer);
  queue._refineTimer = null;
  assert.deepEqual(rendered, ['t', 'fee'], 'unchanged fragments from the same response render');
  assert.equal(changed.translation, undefined);
  assert.equal(heading.refinementRetry.count, 1);
  changed.element.textContent = changed.sourceText;
  store.delete(queue.AUTO_USAGE_KEY);
  queue.scheduleVisibleRefinement();
  await new Promise(resolve => setTimeout(resolve, 1050));
  assert.equal(calls, 2);
  reply({success: true, usage: response.usage, items: [
    {id: 'changed', translation: 'Уборка — 14 999 иен'},
    {id: 't', translation: 'Лишний ответ за пределами запроса'},
  ]});
  await new Promise(resolve => setImmediate(resolve));
  clearTimeout(queue._refineTimer);
  queue._refineTimer = null;
  assert.deepEqual(rendered, ['t', 'fee']);
  assert.equal(heading.refinementRetry.count, 2);
  assert.equal(changed.refinementRetry.count, 1);
  assert.equal(store.get(queue.AUTO_USAGE_KEY).dayTokens, 386);
  assert.equal(queue.canResolveInstantly(total).via, 'cache-context');
  assert.equal(cache.get(total.sourceText, 'gemini-test'), null);
  cache.set(total.sourceText, 'gemini-test', 'Черновик Azure', total.role, 'nmt');
  location.search = '?unit=other';
  assert.equal(queue.canResolveInstantly(total).via, 'cache-nmt');
  location.search = '';
  assert.equal(queue.canResolveInstantly(total).via, 'cache-context');
  j.State.settings.model = 'groq:other-model';
  assert.equal(queue._cachedRefinement(total, j.State.settings.model), null);
  j.State.settings.model = 'gemini-test';
  label.textContent = '礼金';
  assert.equal(queue._cachedRefinement(total, 'gemini-test'), null, 'different field must miss the contextual cache');
  label.textContent = '家賃';
  await cache._persist();
  cache._cache = new Map();
  await cache.mergeFromStorage();
  assert.equal(queue.canResolveInstantly(total).translation, 'Итого 335 000 иен');
  location.pathname = '/property/2';
  assert.equal(queue.canResolveInstantly(total).via, 'cache-nmt', 'context cannot leak to a different property');
  location.pathname = '/property/1';
  await cache.forget(total.sourceText, 'gemini-test', total.role, total.refinementScope);
  cache._cache = new Map();
  await cache.mergeFromStorage();
  assert.equal(queue.canResolveInstantly(total).via, 'cache-nmt');
  const repeated = makeSegment('repeated',
    '当物件はオンラインまたはお近くの店舗でご相談お申込を承ります室内見学承ります・お客様のご都合に合わせてオンラインまたはお近くの店舗でご提案可・初期費用分割払い可・クレジットカード利用可・引越業者割引・初期費用のお見積や入居日のご相談もお気軽にお問合せください',
    housingInfo);
  const natural = 'Обсудите квартиру онлайн или в ближайшем офисе. Организуем просмотр. Первоначальные расходы можно оплатить в рассрочку или картой. Есть скидка на переезд. Уточните стоимость и дату заселения.';
  j.SegmentCollector.segments.clear();
  j.SegmentCollector.segments.set(repeated.id, repeated);
  store.delete(queue.AUTO_USAGE_KEY);
  gemini.translate = async inputs => {
    calls++;
    assert.deepEqual(inputs.map(input => input.id), ['repeated']);
    return { success: true, items: [{ id: 'repeated', translation: natural }] };
  };
  queue.scheduleVisibleRefinement();
  await new Promise(resolve => setTimeout(resolve, 1050));
  clearTimeout(queue._refineTimer);
  queue._refineTimer = null;
  assert.equal(calls, 3);
  assert.equal(repeated.translation, natural);
  cache._cache = new Map();
  await cache.mergeFromStorage();
  location.pathname = '/property/3';
  assert.equal(queue.canResolveInstantly(repeated).translation, natural);
  repeated.state = 'translated';
  repeated.resolvedVia = 'nmt-fast';
  repeated.translation = 'Черновик Azure';
  repeated.autoRefined = false;
  queue.scheduleVisibleRefinement();
  await new Promise(resolve => setTimeout(resolve, 1050));
  clearTimeout(queue._refineTimer);
  assert.equal(repeated.translation, natural);
  assert.equal(repeated.resolvedVia, 'cache-context');
  assert.equal(calls, 3, 'same paragraph on another page spends no Gemini request');
  assert.equal(queue.canResolveInstantly({...repeated, sourceText: repeated.sourceText + '。'}), null);
  location.hostname = 'another.example';
  assert.equal(queue.canResolveInstantly(repeated), null);
  assert.equal(queue._refinementDailyPause('gemini', Date.UTC(2026, 10, 28, 7, 30)), 1800000);
  location.hostname = 'fixture.example';
  const recovery = makeSegment('recovery', '契約条件は事前にご確認ください。', calc);
  j.SegmentCollector.segments.clear();
  j.SegmentCollector.segments.set(recovery.id, recovery);
  await j.Settings.setGroqApiKey('gsk_fixture');
  assert.equal(await j.Settings.getGroqApiKey(), 'gsk_fixture');
  queue._refineTimer = null;
  store.delete(queue.AUTO_USAGE_KEY);
  const routes = [];
  gemini.translate = async (inputs, settings, meta) => {
    routes.push(settings.model);
    if (routes.length === 1) return { success: false, statusCode: 429, retryAfter: 45 };
    if (routes.length === 2) {
      const payload = gemini.buildGroqPayload(inputs, settings.model, meta);
      assert.equal(JSON.parse(payload.messages[1].content).items[0].context, '初期費用');
    }
    return { success: true, items: [{ id: inputs[0].id, translation: 'Уточните условия заранее.' }] };
  };
  queue.scheduleVisibleRefinement();
  await new Promise(resolve => setTimeout(resolve, 1050));
  clearTimeout(queue._refineTimer);
  queue._refineTimer = null;
  assert.deepEqual(routes, ['gemini-test', 'groq:openai/gpt-oss-120b']);
  assert.equal(recovery.refinementProvider, 'groq');
  assert.equal(queue.canResolveInstantly(recovery).provider, 'groq');
  assert.equal(store.get(queue.AUTO_USAGE_KEY).blocked, true);
  const usage = store.get(queue.AUTO_USAGE_KEY);
  store.set(queue.AUTO_USAGE_KEY, { ...usage, resumeAt: Date.now() - 1 });
  const fresh = makeSegment('fresh', '契約条件についてご相談ください。', calc);
  j.SegmentCollector.segments.set(fresh.id, fresh);
  queue.scheduleVisibleRefinement();
  await new Promise(resolve => setTimeout(resolve, 1050));
  clearTimeout(queue._refineTimer);
  assert.equal(routes[2], 'gemini-test');
  assert.equal(fresh.refinementProvider, 'gemini');
  assert.equal(heading.refinementRetry.count, 2);
  location.pathname = '/property/1';
  const samples = [
    [fresh, 'gemini-auto'], [localRent, 'glossary'], [changed, 'nmt-fast'],
    [nearby, 'cache'], [heading, ''],
  ];
  j.SegmentCollector.segments.clear();
  for (const [seg, via] of samples) {
    seg.resolvedVia = via;
    seg.translation = via ? 'Перевод' : '';
    seg.element.getAttribute = key => key === 'data-jrt-state' && via ? 'translated' : null;
    j.SegmentCollector.segments.set(seg.id, seg);
  }
  const hidden = makeSegment('offscreen', '非表示', calc);
  hidden.element.getBoundingClientRect = () => ({ width: 300, height: 100, top: 900, bottom: 1000 });
  j.SegmentCollector.segments.set(hidden.id, hidden);
  const paragraph = {textContent: ''};
  j.UI._panelEl = {querySelector: selector => selector === '#jrt-visible-status' ? paragraph : null};
  j.UI._isOpen = true;
  assert.deepEqual(queue.visibleTranslationStatus(), {
    layoutFallback: 0, context: 1, glossary: 1, azure: 1, other: 1, pending: 1, failedRefinements: 1,
  });
  j.UI.updateContextStatus();
  assert.match(paragraph.textContent, /с контекстом — 1.*черновик Azure — 1.*Уточнение не удалось для 1/);
  j.UI._panelEl = null;

  const moving = makeSegment('azure-mutation', '家賃についての古い説明です。', calc);
  j.SegmentCollector.segments.clear();
  j.SegmentCollector.segments.set(moving.id, moving);
  j.VisibilityScheduler.getTranslationQueue = () => [moving];
  j.State.settings.autoGeminiRefinement = false;
  queue._azureBusy = false;
  j.FastNMTClient.translateBatch = async items => {
    assert.equal(items[0].sourceText, '家賃についての古い説明です。');
    moving.element.textContent = moving.sourceText = '家賃についての新しい説明です。';
    return { values: ['Старый перевод'] };
  };
  await queue.process();
  j.State.active = false;
  assert.equal(moving.translation, undefined, 'late Azure cannot write a translation for changed source');

  await runV210Tests();
  console.log('PASS — budget, exact facts, viewport status, stale response, draft priority, contextual reload and v2.1.0 suite');
}

async function runV210Tests() {
  // Restore real Renderer.render for DOM fitting tests
  j.Renderer.render = origRendererRender;
  j.VisibilityScheduler.getTranslationQueue = origGetTranslationQueue;

  // --- Stage 3: PageProfileDetector & Glossary cleanup ---
  j.PageProfileDetector.reset();
  assert.equal(j.PageProfileDetector.detect({
    title: '中古MacBook 商品一覧',
    body: { textContent: 'カート 税込 在庫あり 中古品 美品 ランク 付属品 価格' }
  }, true), 'ecommerce');
  j.State.pageProfile = 'ecommerce';
  assert.equal(j.Glossary.lookup('224件'), '224 шт.');
  assert.equal(j.Glossary.lookup('総合'), null);
  assert.equal(j.Glossary.lookup('予約'), null);
  assert.equal(j.Glossary.lookup('円', { compact: true }), '¥');
  assert.equal(j.Glossary.lookup('クリア'), 'Сброс');

  const ecPayload = gemini.buildPayload([{ id: 'u1', sourceText: '表示', role: 'button' }], { model: 'gemini-test' }, { contextual: true });
  assert.match(ecPayload.systemInstruction.parts[0].text, /интернет-магазин/);
  assert.doesNotMatch(ecPayload.systemInstruction.parts[0].text, /敷金 — возвратный/);

  j.PageProfileDetector.reset();
  assert.equal(j.PageProfileDetector.detect({
    title: '東京の賃貸マンション',
    body: { textContent: '家賃 6.5万円 敷金 礼金 間取り 専有面積 築年' }
  }, true), 'real_estate');
  j.State.pageProfile = 'real_estate';
  assert.equal(j.Glossary.lookup('224件'), '224 объ.');

  // --- Stage 1: LayoutSafety inline-span, ellipsis, and Progressive Fitting Cascade ---
  const prevWin = global.window;
  const prevDoc = global.document;
  globalThis.__JRT_TEST_LAYOUT = true;

  function makeMockEl(tag, opts = {}) {
    const attrs = new Map(Object.entries(opts.attrs || {}));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      isConnected: true,
      children: opts.children || [],
      childNodes: opts.childNodes || [],
      parentElement: opts.parent || null,
      style: { setProperty() {}, ...(opts.style || {}) },
      _rect: opts.rect || { width: 100, height: 24, top: 10, bottom: 34, right: 110 },
      _scrollWidth: opts.scrollWidth ?? null,
      _clientWidth: opts.clientWidth ?? null,
      _scrollHeight: opts.scrollHeight ?? null,
      _clientHeight: opts.clientHeight ?? null,
      _computed: {
        display: opts.display || (tag === 'span' ? 'inline' : 'block'),
        position: opts.position || 'static',
        lineHeight: opts.lineHeight || '20px',
        fontSize: opts.fontSize || '14px',
        overflowX: opts.overflowX || 'visible',
        overflowY: opts.overflowY || 'visible',
        textOverflow: opts.textOverflow || 'clip',
        whiteSpace: opts.whiteSpace || 'normal',
        maxWidth: opts.maxWidth || 'none',
        webkitLineClamp: opts.webkitLineClamp || 'none',
        visibility: 'visible',
      },
      get scrollWidth() { return this._scrollWidth ?? this._rect.width; },
      get clientWidth() { return this._clientWidth ?? this._rect.width; },
      get scrollHeight() { return this._scrollHeight ?? this._rect.height; },
      get clientHeight() { return this._clientHeight ?? this._rect.height; },
      getBoundingClientRect() {
        if (typeof opts.dynamicRect === 'function') return opts.dynamicRect(el);
        return el._rect;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      matches(sel) {
        if (sel.includes(el.tagName.toLowerCase()) || sel.includes(el.tagName)) return true;
        return Boolean(opts.matchesFn?.(sel));
      },
      closest(sel) {
        for (let cur = el; cur; cur = cur.parentElement) {
          if (cur.matches?.(sel)) return cur;
        }
        return null;
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      ownerDocument: null,
    };
    el.ownerDocument = { body: { nodeType: 1, tagName: 'BODY' }, createElement: () => makeMockEl('span') };
    return el;
  }

  global.window = {
    innerWidth: 1200,
    innerHeight: 800,
    getComputedStyle: el => el._computed || {
      display: 'block', position: 'static', lineHeight: '20px', fontSize: '14px',
      overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', whiteSpace: 'normal', maxWidth: 'none',
    },
  };

  // 1a. Inline <span> inside wide <button> must NOT layout-fallback when <span> grows from 29px to 68px
  const wideBtn = makeMockEl('button', {
    display: 'inline-flex',
    rect: { width: 180, height: 36, top: 100, bottom: 136, right: 200 },
  });
  let spanTranslated = false;
  const innerSpan = makeMockEl('span', {
    display: 'inline',
    parent: wideBtn,
    dynamicRect: () => spanTranslated
      ? { width: 68, height: 20, top: 108, bottom: 128, right: 140 }
      : { width: 29, height: 20, top: 108, bottom: 128, right: 100 },
  });
  const spanBoxes = j.LayoutSafety.measureConstraints(innerSpan, false, false);
  spanTranslated = true;
  assert.equal(j.LayoutSafety.exceedsConstraints(spanBoxes), null, 'inline span inside wide button should not trigger false narrow width overflow');

  // 1b. Ellipsis container must NOT rollback
  const ellipsisBox = makeMockEl('div', {
    display: 'block',
    overflowX: 'hidden',
    textOverflow: 'ellipsis',
    rect: { width: 150, height: 20, top: 10, bottom: 30, right: 160 },
    scrollWidth: 260,
    clientWidth: 150,
  });
  const elBoxes = j.LayoutSafety.measureConstraints(ellipsisBox, false, false);
  assert.equal(j.LayoutSafety.exceedsConstraints(elBoxes), null, 'intentional text-overflow: ellipsis must not be treated as layout error');

  // 1c. Progressive Fitting Cascade: "52 800 иен" overflows 65px slot, "52 800 ¥" fits -> fitStrategy === 'compact-yen'
  j.State.settings = { ...j.DEFAULT_SETTINGS, displayMode: 'translation' };
  const priceTextNode = { nodeType: 3, nodeValue: '52,800円', parentElement: null };
  const priceEl = makeMockEl('div', {
    display: 'inline-block',
    whiteSpace: 'nowrap',
    childNodes: [priceTextNode],
    dynamicRect: el => {
      const txt = priceTextNode.nodeValue || '';
      const fitsCompact = txt.includes('¥') && el.getAttribute('data-jrt-fit') === 'wrap';
      return fitsCompact
        ? { width: 64, height: 20, top: 10, bottom: 30, right: 74 }
        : { width: txt.includes('иен') ? 96 : 64, height: 20, top: 10, bottom: 30, right: txt.includes('иен') ? 106 : 74 };
    },
  });
  priceTextNode.parentElement = priceEl;
  const priceSeg = { id: 'p1', sourceText: '52,800円', translation: '52 800 иен', element: priceEl, role: 'price-label', state: 'translated' };
  j.Renderer.render(priceSeg);
  assert.equal(priceSeg.renderMode, 'replace');
  assert.equal(priceSeg.fitStrategy, 'compact-yen');
  assert.equal(priceTextNode.nodeValue, '52 800 ¥');
  assert.equal(priceEl.hasAttribute('data-jrt-layout-fallback'), false);

  // 1d. Progressive Fitting Cascade: tight nav button fits at shrink-1
  const navTextNode = { nodeType: 3, nodeValue: 'お問合せ', parentElement: null };
  const navBtn = makeMockEl('button', {
    display: 'flex',
    childNodes: [navTextNode],
    dynamicRect: el => {
      const fit = el.getAttribute('data-jrt-fit') || '';
      const isOrig = navTextNode.nodeValue === 'お問合せ';
      if (isOrig || fit.includes('shrink-1')) {
        return { width: 60, height: 28, top: 10, bottom: 38, right: 70 };
      }
      return { width: 60, height: 75, top: 10, bottom: 85, right: 70 };
    },
  });
  navTextNode.parentElement = navBtn;
  const navSeg = { id: 'n1', sourceText: 'お問合せ', translation: 'Связаться с нами', element: navBtn, role: 'button', state: 'translated' };
  j.Renderer.render(navSeg);
  assert.equal(navSeg.renderMode, 'replace');
  assert.equal(navSeg.fitStrategy, 'shrink-1');
  assert.equal(navBtn.getAttribute('data-jrt-fit'), 'wrap shrink-1');
  assert.equal(navBtn.hasAttribute('data-jrt-layout-fallback'), false);

  // 1e. Progressive Fitting Cascade: clamp-2 saves vertically overflowing card heading even if scrollHeight > clientHeight
  const clampTextNode = { nodeType: 3, nodeValue: 'とても長い見出しテキストです', parentElement: null };
  const clampEl = makeMockEl('div', {
    display: 'block',
    overflowY: 'hidden',
    childNodes: [clampTextNode],
    dynamicRect: el => {
      const fit = el.getAttribute('data-jrt-fit') || '';
      if (clampTextNode.nodeValue.toLowerCase().includes('очень') && !fit.includes('clamp-2')) {
        return { width: 120, height: 60, top: 10, bottom: 70, right: 130 };
      }
      return { width: 120, height: 36, top: 10, bottom: 46, right: 130 };
    },
  });
  Object.defineProperty(clampEl, 'scrollHeight', { get: () => (clampTextNode.nodeValue.toLowerCase().includes('очень') ? 68 : 36) });
  Object.defineProperty(clampEl, 'clientHeight', { get: () => 36 });
  clampTextNode.parentElement = clampEl;
  const clampSeg = { id: 'cl1', sourceText: 'とても長い見出しテキストです', translation: 'Очень длинный заголовок карточки товара в несколько строк', element: clampEl, role: 'text', state: 'translated' };
  j.Renderer.render(clampSeg);
  assert.equal(clampSeg.renderMode, 'replace');
  assert.equal(clampSeg.fitStrategy, 'clamp-2');
  assert.equal(clampEl.hasAttribute('data-jrt-layout-fallback'), false);

  delete globalThis.__JRT_TEST_LAYOUT;
  global.window = prevWin;
  global.document = prevDoc;

  // --- Stage 2: detectRole for nested spans & deduplication in scheduleVisibleRefinement ---
  const btnParent = { tagName: 'BUTTON', matches: () => true, closest: s => s.includes('button') ? btnParent : null };
  const nestedSpan = { tagName: 'SPAN', className: '', closest: s => s.includes('button') ? btnParent : null };
  assert.equal(j.SegmentCollector.detectRole(nestedSpan), 'button');

  assert.ok(queue._refinementPriority({ sourceText: '美品中古', role: 'label', resolvedVia: 'nmt-fast', element: { closest: () => null } }) > 0);

  // Deduplication of 10 identical badges in scheduleVisibleRefinement
  j.State.active = true;
  j.State.settings = { model: 'gemini-test', apiKey: 'fixture', autoGeminiRefinement: true };
  j.SegmentCollector.segments.clear();
  store.delete(queue.AUTO_USAGE_KEY);
  queue._refineTimer = null;
  queue._refineBusy = false;
  queue.stats.totalTokens = 0;

  const badgeSegs = [];
  for (let i = 0; i < 10; i++) {
    const el = {
      isConnected: true, tagName: 'DIV', textContent: '中古Cランク',
      closest: () => null,
      getBoundingClientRect: () => ({ top: 100 + i * 20, bottom: 120 + i * 20, left: 10, right: 90, width: 80, height: 20 }),
    };
    const seg = { id: 'b' + i, role: 'text', sourceText: '中古Cランク', resolvedVia: 'nmt-fast', translation: 'Б/у С', element: el, state: 'translated', priority: 'visible' };
    j.SegmentCollector.segments.set(seg.id, seg);
    badgeSegs.push(seg);
  }
  const prevRenderFn = j.Renderer.render;
  j.Renderer.render = () => {};
  let dedupCalls = 0;
  gemini.translate = async inputs => {
    dedupCalls++;
    assert.equal(inputs.length, 1, '10 identical badges must deduplicate into 1 API item');
    return { success: true, usage: { totalTokens: 120 }, items: [{ id: inputs[0].id, translation: 'Б/у (класс C)' }] };
  };
  queue.scheduleVisibleRefinement(10);
  await new Promise(resolve => setTimeout(resolve, 1050));
  clearTimeout(queue._refineTimer);
  queue._refineTimer = null;
  assert.equal(dedupCalls, 1);
  assert.ok(badgeSegs.every(s => s.translation === 'Б/у (класс C)' && s.resolvedVia === 'gemini-auto'), 'all 10 deduplicated badges receive refined translation');
  assert.equal(queue.stats.totalTokens, 120, 'refinement tokens must be counted in stats.totalTokens');

  // --- Stage 4: UI scope survives filter search changes; Azure deduplicates across roles ---
  location.hostname = 'shop.example';
  location.pathname = '/items';
  location.search = '?min=50000';
  const filterScope1 = queue._refinementScope({
    id: 'f1', role: 'label', sourceText: '美品中古',
    element: { closest: s => s.includes('form') ? {} : null },
  });
  location.search = '?min=70000&sort=price';
  const filterScope2 = queue._refinementScope({
    id: 'f1', role: 'label', sourceText: '美品中古',
    element: { closest: s => s.includes('form') ? {} : null },
  });
  assert.equal(filterScope1, filterScope2, 'UI/filter scope must survive query param changes');

  // Azure groups identical sourceText across different roles
  j.SegmentCollector.segments.clear();
  const az1 = { id: 'az1', role: 'text', sourceText: '超美品バッテリー95%以上', state: 'discovered', priority: 'visible', element: { isConnected: true, tagName: 'DIV', textContent: '超美品バッテリー95%以上' } };
  const az2 = { id: 'az2', role: 'link', sourceText: '超美品バッテリー95%以上', state: 'discovered', priority: 'visible', element: { isConnected: true, tagName: 'A', textContent: '超美品バッテリー95%以上' } };
  j.SegmentCollector.segments.set('az1', az1);
  j.SegmentCollector.segments.set('az2', az2);
  j.VisibilityScheduler.getTranslationQueue = () => [az1, az2];
  j.State.settings.autoGeminiRefinement = false;
  j.State.settings.useFastNmt = true;
  queue._azureBusy = false;
  let azureSentCount = 0;
  j.FastNMTClient.translateBatch = async items => {
    azureSentCount = items.length;
    return { values: ['Отличное состояние, батарея от 95%'] };
  };
  await queue.process();
  assert.equal(azureSentCount, 1, 'Azure must deduplicate identical sourceText regardless of DOM role');
  assert.equal(az1.translation, 'Отличное состояние, батарея от 95%');
  assert.equal(az2.translation, 'Отличное состояние, батарея от 95%');
  j.Renderer.render = prevRenderFn;

  // --- Stage 5: Telemetry includes pageProfile and byFitStrategy ---
  const report = j.Telemetry.buildReport();
  assert.ok(report.counts.byFitStrategy, 'Telemetry counts must expose byFitStrategy');

  // --- Stage 6 (v2.1.2): Universal Filter-Link Container Split, Letter-Spacing CSS, Centered Capsule & Free Link Growth ---
  const cssDump = [];
  const origDocForCss = global.document;
  global.document = {
    getElementById: () => null,
    head: { appendChild: n => cssDump.push(n.textContent || '') },
    createElement: () => ({ id: '', textContent: '', setAttribute: () => {} }),
  };
  j.Renderer.installStyles();
  global.document = origDocForCss;
  const installedCss = cssDump.join('\n');
  assert.ok(installedCss.includes('orig-value'), 'installStyles must reset typography on input[data-jrt-orig-value]');
  assert.ok(installedCss.includes('option[data-jrt-orig-text]'), 'installStyles must reset typography on option');
  assert.ok(!/p\[data-jrt-orig-text\][\s\S]*?text-align:\s*left/.test(installedCss), 'must not force text-align: left on all p/div');
  assert.ok(installedCss.includes('data-jrt-justify-reset="1"'), 'must reset text-align only for justify elements');

  assert.equal(j.Glossary.lookup('ご利用ガイド'), 'Гид');
  assert.equal(j.Glossary.lookup('店舗情報'), 'Магазины');
  assert.equal(j.Glossary.lookup('その他メーカー'), 'Другие бренды');
  assert.equal(j.Glossary.lookup('新製品'), 'Новинки');

  // Filter container wrapping unit text + 2 Japanese <a> range links must be skipped so <a> links collect independently
  const prevDocTree = global.document;
  const makeLink = (txt) => {
    const tNode = { nodeType: 3, nodeValue: txt, parentElement: null };
    const linkEl = {
      nodeType: 1, tagName: 'A', hidden: false, children: [], childNodes: [tNode], textContent: txt,
      getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
      matches: sel => /\ba\b/i.test(sel),
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      ownerDocument: null,
    };
    tNode.parentElement = linkEl;
    return { tNode, linkEl };
  };
  const linkA1 = makeLink('1円〜100,000円');
  const linkA2 = makeLink('100,001円〜120,000円');
  const unitText = { nodeType: 3, nodeValue: '円〜 ', parentElement: null };
  const filterBox = {
    nodeType: 1, tagName: 'DD', hidden: false,
    children: [linkA1.linkEl, linkA2.linkEl],
    childNodes: [unitText, linkA1.linkEl, linkA2.linkEl],
    textContent: '円〜 1円〜100,000円 100,001円〜120,000円',
    getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
    matches: sel => /\bdd\b/i.test(sel),
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: sel => sel.includes('a,button') ? [linkA1.linkEl, linkA2.linkEl] : [],
  };
  unitText.parentElement = filterBox;
  const fakeWalker = (root, what, filter) => {
    const nodes = [];
    const walk = n => {
      const verdict = filter?.acceptNode ? filter.acceptNode(n) : 1;
      if (verdict === 2) return;
      if (verdict === 1 && n.nodeType === 3) nodes.push(n);
      for (const c of (n.childNodes || [])) walk(c);
    };
    for (const c of (root.childNodes || [])) walk(c);
    let idx = 0;
    return { nextNode: () => nodes[idx++] || null };
  };
  global.document = { createTreeWalker: fakeWalker };
  filterBox.ownerDocument = global.document;
  linkA1.linkEl.ownerDocument = global.document;
  linkA2.linkEl.ownerDocument = global.document;
  assert.equal(j.SegmentCollector.shouldCollectElement(filterBox, true), false, 'multi-link filter wrapper must NOT concatenate all <a> links');
  assert.equal(j.SegmentCollector.shouldCollectElement(linkA1.linkEl, true), true, 'individual filter <a> link must remain collectible');
  global.document = prevDocTree;

  // Unclipped <a> outside <nav> & medium <span> (60px) allow growWidth: true; centered prose keeps center align
  globalThis.__JRT_TEST_LAYOUT = true;
  const prevWin2 = global.window;
  const outerNavLink = {
    nodeType: 1, tagName: 'A', style: {}, children: [],
    scrollWidth: 65, clientWidth: 65, scrollHeight: 18, clientHeight: 18,
    ownerDocument: { body: { matches: () => false } }, parentElement: null,
    matches: () => false, closest: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ width: 65, height: 18, top: 10, bottom: 28, right: 75 }),
  };
  const mediumSpan = {
    nodeType: 1, tagName: 'SPAN', style: {}, children: [],
    scrollWidth: 60, clientWidth: 60, scrollHeight: 18, clientHeight: 18,
    ownerDocument: { body: { matches: () => false } }, parentElement: null,
    matches: () => false, closest: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ width: 60, height: 18, top: 10, bottom: 28, right: 70 }),
  };
  const centeredCopy = { style: new Map(), setProperty: null };
  centeredCopy.style.setProperty = (k, v) => centeredCopy.style.set(k, v);
  j.Renderer._styleRussianProse(centeredCopy, 'center');
  assert.equal(centeredCopy.style.get('text-align'), undefined, 'centered capsule must NOT be forced to start/left');
  const justifiedCopy = { style: new Map(), setProperty: null };
  justifiedCopy.style.setProperty = (k, v) => justifiedCopy.style.set(k, v);
  j.Renderer._styleRussianProse(justifiedCopy, 'justify');
  assert.equal(justifiedCopy.style.get('text-align'), 'start', 'justify paragraph must reset text-align to start');

  global.window = {
    innerWidth: 1200, innerHeight: 800,
    getComputedStyle: n => ({
      display: 'inline-block', position: 'static', lineHeight: '18px', fontSize: '14px',
      overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
      whiteSpace: 'normal', maxWidth: 'none', textAlign: 'center',
    }),
  };
  outerNavLink.parentElement = outerNavLink.ownerDocument.body;
  mediumSpan.parentElement = mediumSpan.ownerDocument.body;
  const linkBoxes = j.LayoutSafety.measureConstraints(outerNavLink, false, false);
  assert.equal(linkBoxes[0].growWidth, true, 'unclipped outer <a> link without explicitWidth allows growWidth');
  const medBoxes = j.LayoutSafety.measureConstraints(mediumSpan, false, false);
  assert.equal(medBoxes[0].fixedBudget, false, 'medium unclipped 60px inline-block span must NOT have fixedBudget');
  assert.equal(medBoxes[0].growWidth, true, 'medium unclipped 60px inline-block span must allow growWidth');
  delete globalThis.__JRT_TEST_LAYOUT;
  global.window = prevWin2;

  // --- Stage 7 (v2.1.3): Calendar year, weekday headers, SPA live overwrite stale detection, break-word CSS & free control growth ---
  assert.equal(j.Glossary.lookup('2026年'), '2026 г.');
  assert.equal(j.Glossary.lookup('2026年12月'), 'дек. 2026');
  assert.equal(j.Glossary.lookup('プラン(10)'), 'Тарифы (10)');
  assert.equal(j.Glossary.lookup('お部屋(2)'), 'Номера (2)');
  assert.equal(j.Glossary.lookup('空室検索'), 'Поиск мест');
  assert.equal(j.Glossary.lookup('こだわり検索'), 'Фильтры');
  assert.equal(j.Glossary.lookup('宿泊日未定'), 'Без дат');
  assert.equal(j.Glossary.lookup('表示切替 ：'), 'Вид:');

  // Curated UI beats stale cache-nmt
  cache.set('空室検索', 'gemini-test', 'Поиск вакансий', 'link', 'nmt');
  const staleVacSeg = { id: 'vac1', sourceText: '空室検索', role: 'link', element: { getBoundingClientRect: () => ({ width: 99 }), closest: () => null } };
  assert.equal(queue.canResolveInstantly(staleVacSeg, 'gemini-test')?.translation, 'Поиск мест');

  // Calendar weekday headers (日..土) collected when 3+ weekday cells share a row/header; standalone 日 skipped
  const wkRow = { nodeType: 1, tagName: 'TR', children: [], querySelectorAll: () => wkCells };
  const wkCells = ['日', '月', '火', '水', '木', '金', '土'].map(d => {
    const cell = {
      nodeType: 1, tagName: 'TH', textContent: d, isConnected: true, hidden: false,
      children: [], childNodes: [{ nodeType: 3, nodeValue: d }],
      getAttribute: () => null, hasAttribute: () => false, setAttribute: () => {},
      matches: s => /(?:^|,)\s*th\b/i.test(s), closest: s => (/(?:^|,)\s*tr\b/i.test(s) ? wkRow : null),
      querySelector: () => null, querySelectorAll: () => [],
      parentElement: wkRow, ownerDocument: { documentElement: { getAttribute: () => 'ja' }, createTreeWalker: null },
    };
    cell.childNodes[0].parentElement = cell;
    return cell;
  });
  wkRow.children = wkCells;
  j.SegmentCollector.reset();
  const collectedWkIds = j.SegmentCollector.collect({ isConnected: true, matches: () => false, querySelectorAll: () => wkCells, ownerDocument: wkCells[0].ownerDocument });
  assert.equal(collectedWkIds.length, 7, 'all 7 Japanese weekday headers must be collected');
  assert.equal(queue.canResolveInstantly(j.SegmentCollector.segments.get(collectedWkIds[0]))?.translation, 'Вс');

  // SPA overwriting translated `replace` element with new Japanese `プラン(10)` must trigger detectStale
  j.SegmentCollector.reset();
  j.State.settings = { displayMode: 'translation' };
  const spaAttrs = new Map([['data-jrt-orig-text', 'プラン(0)']]);
  const spaEl = {
    nodeType: 1, tagName: 'H3', isConnected: true,
    childNodes: [{ nodeType: 3, nodeValue: 'プラン(10)' }],
    textContent: 'プラン(10)',
    getAttribute: k => (spaAttrs.has(k) ? spaAttrs.get(k) : null),
    hasAttribute: k => spaAttrs.has(k),
    setAttribute: (k, v) => spaAttrs.set(k, String(v)),
    removeAttribute: k => spaAttrs.delete(k),
    matches: () => false, querySelectorAll: () => [],
  };
  spaEl.childNodes[0].parentElement = spaEl;
  const spaSeg = { id: 'spa1', element: spaEl, sourceText: 'プラン(0)', translation: 'План (0)', role: 'heading', state: 'translated', renderMode: 'replace', retries: 0 };
  j.SegmentCollector.segments.set('spa1', spaSeg);
  j.SegmentCollector.elementToId.set(spaEl, 'spa1');
  const staleRes = j.SegmentCollector.detectStale();
  assert.deepEqual(staleRes, ['spa1'], 'SPA live text update inside replaced element must re-queue');
  assert.equal(spaSeg.sourceText, 'プラン(10)');
  assert.equal(spaSeg.state, 'discovered');

  // break-word (no overflow-wrap: anywhere) & free control horizontal growth inside spacious container
  const cssDump2 = [];
  const prevDocCss2 = global.document;
  global.document = {
    getElementById: () => null,
    head: { appendChild: n => cssDump2.push(n.textContent || '') },
    createElement: () => ({ id: '', textContent: '', setAttribute: () => {} }),
  };
  j.Renderer.installStyles();
  global.document = prevDocCss2;
  assert.ok(!cssDump2.join('\n').includes('overflow-wrap: anywhere'), 'must NOT break Russian words mid-syllable with overflow-wrap: anywhere');

  globalThis.__JRT_TEST_LAYOUT = true;
  const prevWin3 = global.window;
  const parentBox = {
    nodeType: 1, tagName: 'DIV', style: {}, children: [],
    scrollWidth: 340, clientWidth: 340, scrollHeight: 40, clientHeight: 40,
    ownerDocument: { body: { matches: () => false } }, parentElement: null,
    matches: () => false, closest: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ width: 340, height: 40, top: 10, bottom: 50, left: 0, right: 340 }),
  };
  const labelCtrl = {
    nodeType: 1, tagName: 'LABEL', style: {}, children: [],
    scrollWidth: 74, clientWidth: 74, scrollHeight: 20, clientHeight: 20,
    ownerDocument: parentBox.ownerDocument, parentElement: parentBox,
    matches: sel => /\blabel\b/i.test(sel),
    closest: sel => (sel.includes('label') ? labelCtrl : null),
    querySelector: () => null,
    getBoundingClientRect: () => ({ width: 74, height: 20, top: 15, bottom: 35, left: 10, right: 84 }),
  };
  parentBox.parentElement = parentBox.ownerDocument.body;
  global.window = {
    innerWidth: 1200, innerHeight: 800,
    getComputedStyle: n => ({
      display: n === parentBox ? 'block' : 'inline-block',
      position: 'static', lineHeight: '20px', fontSize: '14px',
      overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
      whiteSpace: 'normal', maxWidth: 'none', flexWrap: 'nowrap',
    }),
  };
  const labelBoxes = j.LayoutSafety.measureConstraints(labelCtrl, false, false);
  assert.equal(labelBoxes[0].growWidth, true, 'unclipped non-nav control in spacious container allows growWidth');
  delete globalThis.__JRT_TEST_LAYOUT;
  global.window = prevWin3;

  // --- Stage 8 (v2.1.4): Card container-escape & sibling-collision prevent button overflow; stale Gemini lock resets on version bump ---
  const calYearSeg = {
    sourceText: '2026年', role: 'text',
    element: { getBoundingClientRect: () => ({ width: 50 }), closest: () => null, nextElementSibling: { textContent: 'Декабрь', getAttribute: () => '12月' } },
  };
  assert.equal(queue.canResolveInstantly(calYearSeg)?.translation, '2026 г. ', 'calendar year adds space before translated month sibling');

  // Stale error lock from previous version is cleared cleanly in _reserveRefinement
  store.set(queue.AUTO_USAGE_KEY, { month: '2099-12', day: '2099-12-08', dayCalls: 1, dayTokens: 500, blocked: true, resumeAt: Date.now() + 500000, schemaVersion: '2.1.3' });
  const revUsage = await queue._reserveRefinement(1000, Date.now(), 'gemini');
  assert.ok(!revUsage.blocked && !revUsage.wait, 'stale error lock from earlier version must NOT stay blocked after update');

  // Card button escaping card boundary / colliding with price sibling triggers container-escape & auto-wraps inside --jrt-fit-max-w
  globalThis.__JRT_TEST_LAYOUT = true;
  const prevWin4 = global.window;
  const card = {
    nodeType: 1, tagName: 'DIV', className: 'plan-card', style: {}, children: [],
    scrollWidth: 260, clientWidth: 260, scrollHeight: 300, clientHeight: 300,
    ownerDocument: { body: { matches: () => false } }, parentElement: null,
    matches: () => false, closest: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ left: 0, right: 260, top: 0, bottom: 300, width: 260, height: 300 }),
  };
  card.parentElement = card.ownerDocument.body;
  const footerRow = {
    nodeType: 1, tagName: 'DIV', className: 'footer-row', style: {}, children: [],
    scrollWidth: 240, clientWidth: 240, scrollHeight: 44, clientHeight: 44,
    ownerDocument: card.ownerDocument, parentElement: card,
    matches: () => false, closest: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ left: 10, right: 250, top: 240, bottom: 284, width: 240, height: 44 }),
  };
  const priceSib = {
    nodeType: 1, tagName: 'SPAN', style: {}, children: [],
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ left: 10, right: 110, top: 245, bottom: 279, width: 100, height: 34 }),
  };
  const cardBtnAttrs = new Map();
  const cardBtnStyleProps = new Map();
  const cardBtnText = { nodeType: 3, nodeValue: '部屋選択・詳細へ', parentElement: null };
  const cardBtn = {
    nodeType: 1, tagName: 'BUTTON', isConnected: true, children: [], childNodes: [cardBtnText],
    textContent: '部屋選択・詳細へ',
    style: { setProperty: (k, v) => cardBtnStyleProps.set(k, v), removeProperty: k => cardBtnStyleProps.delete(k) },
    scrollWidth: 110, clientWidth: 110, scrollHeight: 34, clientHeight: 34,
    ownerDocument: card.ownerDocument, parentElement: footerRow,
    getAttribute: k => (cardBtnAttrs.has(k) ? cardBtnAttrs.get(k) : null),
    setAttribute: (k, v) => cardBtnAttrs.set(k, String(v)),
    hasAttribute: k => cardBtnAttrs.has(k),
    removeAttribute: k => cardBtnAttrs.delete(k),
    matches: sel => /\bbutton\b/i.test(sel),
    closest: sel => (/\bbutton\b/i.test(sel) ? cardBtn : null),
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => {
      const fit = cardBtnAttrs.get('data-jrt-fit') || '';
      const txt = cardBtnText.nodeValue || '';
      if (txt.includes('Выбор') && !fit.includes('wrap') && !fit.includes('ellipsis')) {
        return { left: 130, right: 370, top: 245, bottom: 279, width: 240, height: 34 };
      }
      if (fit.includes('wrap')) {
        return { left: 130, right: 248, top: 243, bottom: 281, width: 118, height: 38 };
      }
      return { left: 130, right: 240, top: 245, bottom: 279, width: 110, height: 34 };
    },
  };
  cardBtnText.parentElement = cardBtn;
  footerRow.children = [priceSib, cardBtn];
  card.children = [footerRow];
  global.window = {
    innerWidth: 1200, innerHeight: 800,
    getComputedStyle: n => ({
      display: n === footerRow ? 'flex' : (n === card ? 'block' : 'inline-block'),
      position: 'static', lineHeight: '18px', fontSize: '14px',
      backgroundColor: n === cardBtn ? 'rgb(0, 112, 243)' : 'rgba(0, 0, 0, 0)',
      borderLeftWidth: '0px', borderRightWidth: '0px',
      overflowX: 'visible', overflowY: 'visible', textOverflow: 'clip', webkitLineClamp: 'none',
      whiteSpace: 'nowrap', maxWidth: 'none', flexWrap: 'nowrap',
    }),
  };
  j.State.settings = { ...j.DEFAULT_SETTINGS, displayMode: 'translation' };
  const btnSeg = { id: 'cb1', sourceText: '部屋選択・詳細へ', translation: 'Выбор номеров и подробности', element: cardBtn, role: 'button', state: 'translated' };
  j.Renderer.render(btnSeg);
  assert.equal(cardBtn.hasAttribute('data-jrt-layout-fallback'), false, 'card button must adapt without escaping or falling back');
  assert.ok(['wrap', 'shrink-1', 'shrink-2', 'clamp-2', 'ellipsis'].includes(btnSeg.fitStrategy), 'card button must apply fitting strategy');
  assert.ok(cardBtnStyleProps.get('--jrt-fit-max-w'), 'cascade must bound --jrt-fit-max-w to card slot width');
  delete globalThis.__JRT_TEST_LAYOUT;
  global.window = prevWin4;

  // --- Stage 9 (v2.1.5): Daily seamless RemoteUpdater & key preservation ---
  assert.equal(j.RemoteUpdater.compareVersions('2.1.10', '2.1.5'), 1);
  assert.equal(j.RemoteUpdater.compareVersions('2.1.5', '2.1.5'), 0);
  assert.equal(j.RemoteUpdater.parseMetaVersion('// @version   2.2.0\n'), '2.2.0');
  const validHeader = '// ==UserScript==\n// @namespace    personal.ja-ru-smart-translator\n// @version      9.9.9\n';
  const validRemoteBody = validHeader + 'const LanguageDetector={}; const RequestQueue={}; //' + 'x'.repeat(51000);
  assert.equal(j.RemoteUpdater.isValidRemoteScript(validRemoteBody, '9.9.9').valid, true);
  assert.equal(j.RemoteUpdater.isValidRemoteScript('not a userscript', '9.9.9').valid, false);

  store.set('jrt_pilot_apikey', 'AIza_preserved_gemini');
  store.set('jrt_pilot_groq_apikey', 'gsk_preserved_groq');
  store.delete('jrt_pilot_remote_runtime_v1');
  store.delete('jrt_pilot_remote_update_check_v1');
  const prevFetchText = j.RemoteUpdater._fetchText;
  let metaFetches = 0;
  let scriptFetches = 0;
  j.RemoteUpdater._fetchText = async url => {
    if (url.endsWith('.meta.js')) { metaFetches++; return validHeader; }
    scriptFetches++;
    return validRemoteBody;
  };
  const baseNow = Date.now();
  const upRes1 = await j.RemoteUpdater.checkDailyUpdate(baseNow);
  assert.equal(upRes1.status, 'cached-runtime');
  assert.equal(upRes1.version, '9.9.9');
  assert.equal(store.get('jrt_pilot_remote_runtime_v1')?.version, '9.9.9');
  // 24h cooldown prevents repeated fetches on same day
  const upRes2 = await j.RemoteUpdater.checkDailyUpdate(baseNow + 3600000);
  assert.equal(upRes2.skipped, 'cooldown');
  assert.equal(metaFetches, 1);
  assert.equal(scriptFetches, 1);
  // API keys remain intact in GM storage across updates
  assert.equal(await j.Settings.getApiKey(), 'AIza_preserved_gemini');
  assert.equal(await j.Settings.getGroqApiKey(), 'gsk_preserved_groq');
  j.RemoteUpdater._fetchText = prevFetchText;

  // --- Stage 10 (v2.2.0): Audit fixes verification & cross-branch shared-module parity ---
  const fs = require('node:fs');
  const pilotSrc = fs.readFileSync(path.resolve(__dirname, '../azure-safari-pilot/Azure-Pilot.user.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.resolve(__dirname, '../Japanese-Russian-Smart-Translator.user.js'), 'utf8');
  const txtSrc = fs.readFileSync(path.resolve(__dirname, '../Japanese-Russian-Smart-Translator.txt'), 'utf8');
  assert.equal(mainSrc, txtSrc, 'Japanese-Russian-Smart-Translator.user.js and .txt must stay byte-identical');

  const sliceBetween = (src, a, b) => {
    const s = src.indexOf(a);
    const e = src.indexOf(b, s);
    assert.ok(s !== -1 && e !== -1, `markers missing: ${a}`);
    return src.slice(s, e);
  };
  assert.equal(
    sliceBetween(pilotSrc, '  const LanguageDetector = {', '  const TranslationCache = {'),
    sliceBetween(mainSrc, '  const LanguageDetector = {', '  const TranslationCache = {'),
    'LanguageDetector..Glossary must stay byte-identical across Azure-Pilot and main'
  );
  assert.equal(
    sliceBetween(pilotSrc, '  const Renderer = {', '  // ============================================================\n  // MODULE 11 — UI'),
    sliceBetween(mainSrc, '  const Renderer = {', '  // ============================================================\n  // MODULE 11 — UI'),
    'Renderer..LayoutSafety must stay byte-identical across Azure-Pilot and main'
  );

  // 1. Default contextual refinement enabled + Nihombashi typo fixed + long pure-kanji headings accepted on JP pages
  assert.equal(j.DEFAULT_SETTINGS.autoGeminiRefinement, true, 'contextual LLM refinement must default to true');
  assert.equal(j.Glossary.lookup('日本橋駅 徒歩3分'), 'ст. Нихомбаси — 3 мин. пешком');
  assert.equal(j.LanguageDetector.isJapaneseText('個人情報保護方針・利用規約同意事項', true), true);
  assert.equal(j.LanguageDetector.isJapaneseText('朝阳区精装修一居室交通便利', true), false);

  // 2. Azure NMT cache persists across LLM model switches (gemini-3.5-flash-lite -> gemini-3.6-flash -> groq)
  cache.set('特選中古パソコン', 'azure-nmt', 'Отборные б/у ПК', 'heading', 'nmt');
  const azCacheSeg = { id: 'azc1', sourceText: '特選中古パソコン', role: 'heading', element: { getBoundingClientRect: () => ({ width: 200 }), closest: () => null } };
  assert.equal(queue.canResolveInstantly(azCacheSeg, 'gemini-3.5-flash-lite')?.translation, 'Отборные б/у ПК');
  assert.equal(queue.canResolveInstantly(azCacheSeg, 'gemini-3.6-flash')?.translation, 'Отборные б/у ПК');
  assert.equal(queue.canResolveInstantly(azCacheSeg, 'groq:openai/gpt-oss-120b')?.translation, 'Отборные б/у ПК');

  // 3. Gemini failover preserves contextual prompt + retries thinkingConfig 400 on fallbackModel without banning it
  gemini.translate = origGeminiTranslate;
  gemini._thinkingUnsupportedModels.clear();
  gemini._unavailableModels.clear();
  const fbCalls = [];
  request = opts => {
    fbCalls.push({ url: opts.url, body: JSON.parse(opts.data) });
    if (fbCalls.length === 1) return opts.onload({ status: 503, responseText: '{"error":{"message":"busy"}}' });
    if (fbCalls.length === 2) return opts.onload({ status: 400, responseText: '{"error":{"message":"thinkingConfig invalid"}}' });
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ id: 'fb1', translation: 'Нет залога' }] }) }] } }],
      }),
    });
  };
  const fbRes = await gemini.translate(
    [{ id: 'fb1', sourceText: 'なし', role: 'table-cell', fieldContext: { labels: ['敷金'] } }],
    { apiKey: 'AIza_pilot_fb', model: 'gemini-3.5-flash-lite', fallbackModel: 'gemini-3.6-flash' },
    { contextual: true, singleRequest: true, timeoutMs: 22000 }
  );
  assert.equal(fbRes.success, true);
  assert.equal(fbCalls.length, 3);
  assert.ok(fbCalls[1].body.systemInstruction.parts[0].text.includes('Поля field и context'));
  assert.equal(fbCalls[2].body.generationConfig.thinkingConfig, undefined);
  assert.equal(gemini._unavailableModels.has('gemini-3.6-flash'), false);

  // 4. Manual retranslateSegment sends full contextual payload
  let manualPayload = null;
  request = opts => {
    manualPayload = JSON.parse(opts.data);
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ id: 'man1', translation: 'Проверить парковку рядом' }] }) }] } }],
      }),
    });
  };
  j.State.settings = { ...j.DEFAULT_SETTINGS, apiKey: 'AIza_pilot_man', model: 'gemini-3.5-flash-lite', autoGeminiRefinement: true, displayMode: 'translation' };
  const manTable = {};
  const manHeader = { tagName: 'TH', textContent: '駐車場', closest: s => (s === 'table' ? manTable : null) };
  const manCell = {
    tagName: 'TD', textContent: 'なし',
    closest: s => (s === 'table' ? manTable : null),
    getAttribute: n => (n === 'headers' ? 'mh1' : null),
    ownerDocument: { getElementById: id => (id === 'mh1' ? manHeader : null) },
  };
  const manBlock = { id: 'man-sec', querySelector: () => ({ textContent: '設備' }) };
  const manEl = {
    isConnected: true, tagName: 'BUTTON', textContent: '近隣の駐車場を確認する',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: s => /\bbutton\b/i.test(s),
    closest: s => (s === 'td,th' ? manCell : (s.startsWith('fieldset') ? manBlock : (/\bbutton\b/i.test(s) ? manEl : null))),
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 100, bottom: 130, left: 10, right: 150, width: 140, height: 30 }),
  };
  j.SegmentCollector.segments.set('man1', { id: 'man1', role: 'button', sourceText: '近隣の駐車場を確認する', element: manEl, state: 'translated', priority: 'visible' });
  const manOk = await queue.retranslateSegment('man1');
  assert.equal(manOk, true);
  assert.ok(manualPayload.systemInstruction.parts[0].text.includes('Поля field и context'));
  assert.ok(manualPayload.contents[0].parts[0].text.includes('駐車場'));
  j.SegmentCollector.segments.delete('man1');

  // 4b. Explicit Groq selection in settings.model is preferred first over Gemini when both keys exist
  let calledUrl = '';
  request = opts => {
    calledUrl = opts.url;
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ items: [{ id: 'gq1', translation: 'Свободный просмотр квартиры по записи.' }] }) } }],
        usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
      }),
    });
  };
  for (const k of [...store.keys()]) if (k.startsWith(queue.AUTO_USAGE_KEY)) store.delete(k);
  queue._groqModelCooldowns.clear();
  j.SegmentCollector.segments.clear();
  j.State.active = true;
  j.State.settings = {
    ...j.DEFAULT_SETTINGS,
    apiKey: 'AIza_both_keys',
    groqApiKey: 'gsk_both_keys_12345678901234567890',
    model: 'groq:openai/gpt-oss-120b',
    autoGeminiRefinement: true,
    displayMode: 'translation',
  };
  const gqEl = {
    isConnected: true, tagName: 'P', textContent: '内見は事前予約制となっております。お気軽にお問い合わせください。',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 100, bottom: 140, left: 10, right: 310, width: 300, height: 40 }),
  };
  j.SegmentCollector.segments.set('gq1', {
    id: 'gq1', role: 'text', sourceText: gqEl.textContent, element: gqEl,
    state: 'translated', resolvedVia: 'nmt-fast', priority: 'visible',
  });
  queue.scheduleVisibleRefinement(10);
  await new Promise(r => setTimeout(r, 600));
  assert.ok(calledUrl.includes('api.groq.com'), 'explicit groq:* model must prioritize GroqCloud ahead of Gemini');
  j.SegmentCollector.segments.clear();

  // 5. Oversized paragraph (>1800 chars) sentence-split helper chunks cleanly with context
  const longJa = 'こちらは建物の詳細説明です。周辺環境や設備条件について詳しくご案内します。'.repeat(60);
  assert.ok(longJa.length > 1800);
  let splitChunks = 0;
  request = opts => {
    splitChunks++;
    const body = JSON.parse(opts.data);
    const id = JSON.parse(body.contents[0].parts[0].text).items[0].id;
    assert.ok(body.systemInstruction.parts[0].text.includes('Поля field и context'));
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ id, translation: `Часть ${splitChunks}.` }] }) }] } }],
        usageMetadata: { totalTokenCount: 150 },
      }),
    });
  };
  const splitOut = await queue._translateOversizedSegmentBySentences(
    { id: 'big1', sourceText: longJa, role: 'text', contextHint: '備考', fieldContext: {} },
    { apiKey: 'AIza_split', model: 'gemini-3.5-flash-lite', fallbackModel: 'gemini-3.6-flash' },
    { contextual: true }
  );
  assert.ok(splitOut && splitChunks >= 2 && splitOut.totalTokens === splitChunks * 150);

  // 6. Telemetry._buildCurrentTabSummary does NOT call getBoundingClientRect() (zero reflows during 300ms sync)
  let rectCallsInSummary = 0;
  j.SegmentCollector.segments.set('tel1', {
    id: 'tel1', priority: 'visible', state: 'translated', sourceText: 'テスト', translation: 'Тест',
    element: { tagName: 'P', getBoundingClientRect: () => { rectCallsInSummary++; return { width: 100, height: 20, top: 10 }; } },
  });
  j.Telemetry._buildCurrentTabSummary();
  assert.equal(rectCallsInSummary, 0, '_buildCurrentTabSummary must NOT force layout via getBoundingClientRect');
  j.SegmentCollector.segments.delete('tel1');

  // 7. RemoteUpdater keeps cached runtime intact on strict CSP (evalBlocked) and surfaces manual-required notice during cooldown
  store.set('jrt_pilot_remote_runtime_v1', { version: '9.9.9', code: validRemoteBody, savedAt: Date.now() });
  const prevValidate = j.RemoteUpdater.isValidRemoteScript;
  j.RemoteUpdater.isValidRemoteScript = () => ({ valid: false, evalBlocked: true, error: 'Refused to evaluate a string as JavaScript' });
  const origWinCsp = global.window;
  global.window = {};
  const prevCheck = store.get('jrt_pilot_remote_runtime_v1');
  assert.ok(prevCheck);
  // Simulate non-node check of evalBlocked branch directly:
  const checkBlocked = j.RemoteUpdater.isValidRemoteScript(validRemoteBody, '9.9.9');
  assert.equal(checkBlocked.evalBlocked, true);
  store.set('jrt_pilot_remote_update_check_v1', { lastCheckAt: Date.now(), availableVersion: '9.9.9', status: 'manual-required' });
  const cspCool = await j.RemoteUpdater.checkDailyUpdate(Date.now() + 5000);
  assert.equal(cspCool.skipped, 'cooldown');
  assert.equal(cspCool.pendingManualVersion, '9.9.9');
  assert.equal(store.get('jrt_pilot_remote_runtime_v1')?.version, '9.9.9', 'cached runtime must NOT be deleted on CSP evalBlocked');
  j.RemoteUpdater.isValidRemoteScript = prevValidate;
  global.window = origWinCsp;

  // --- Stage 11 (v2.3.0): Zero-Azure Dual-Engine, silent 401 failover, visible <option>, compact labels & SPA partial-JP recovery ---
  // 1. Default settings & v8 -> v9 migration disable Azure NMT by default and keep LLM refinement enabled
  assert.equal(j.DEFAULT_SETTINGS.useFastNmt, false, 'v2.3.0 must disable Azure NMT by default');
  assert.equal(j.DEFAULT_SETTINGS.settingsVersion, 9, 'v2.3.0 must bump settingsVersion to 9');
  store.set('jrt_pilot_settings', { settingsVersion: 8, useFastNmt: true, autoGeminiRefinement: false, model: 'gemini-3.5-flash-lite' });
  const migratedV9 = await j.Settings.load();
  assert.equal(migratedV9.useFastNmt, false, 'migration v8->v9 must switch useFastNmt to false');
  assert.equal(migratedV9.autoGeminiRefinement, true, 'migration v8->v9 must enable autoGeminiRefinement');
  assert.equal(migratedV9.settingsVersion, 9);

  // 2. Silent Azure HTTP 401 failover: if user explicitly had Azure on and gets 401 while Gemini/Groq key exists, do NOT pause with "Azure HTTP 401"
  j.SegmentCollector.segments.clear();
  queue._azureBlocked = false;
  queue._azureInFlight = 0;
  queue._azureResume = 0;
  queue._refineBusy = false;
  if (queue._refineTimer) { clearTimeout(queue._refineTimer); queue._refineTimer = null; }
  j.State.active = true;
  j.State.status = 'translating';
  j.State.statusMessage = '';
  j.State.settings = {
    ...j.DEFAULT_SETTINGS,
    useFastNmt: true,
    apiKey: 'AIza_failover_key',
    groqApiKey: 'gsk_failover_key_12345678901234567890',
    autoGeminiRefinement: true,
    displayMode: 'translation',
  };
  const prevFastBatch = j.FastNMTClient.translateBatch;
  j.FastNMTClient.translateBatch = async () => ({ status: 'Azure HTTP 401', blocked: true });
  const foEl = {
    isConnected: true, tagName: 'P', textContent: '在庫状況・出荷目安のご案内です。',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 120, bottom: 150, left: 10, right: 310, width: 300, height: 30 }),
  };
  const foSeg = {
    id: 'fo1', role: 'text', sourceText: foEl.textContent, element: foEl,
    state: 'discovered', priority: 'visible',
  };
  j.SegmentCollector.segments.set('fo1', foSeg);
  const prevGetQueue = j.VisibilityScheduler.getTranslationQueue;
  j.VisibilityScheduler.getTranslationQueue = () => [foSeg];
  await queue.process();
  assert.equal(queue._azureBlocked, true, '401 must mark Azure blocked');
  assert.notEqual(j.State.status, 'paused', 'Azure 401 with Gemini/Groq key must NOT pause status');
  assert.ok(!String(j.State.statusMessage || '').includes('401'), 'status message must not show Azure HTTP 401 when LLM keys exist');
  if (queue._refineTimer) { clearTimeout(queue._refineTimer); queue._refineTimer = null; }
  j.FastNMTClient.translateBatch = prevFastBatch;
  j.VisibilityScheduler.getTranslationQueue = prevGetQueue;

  // 3. Zero-Azure Dual-Engine immediate handoff: when Gemini is in RPM cooldown, Groq immediately translates discovered segments (including <option> & short labels)
  for (const k of [...store.keys()]) if (k.startsWith(queue.AUTO_USAGE_KEY)) store.delete(k);
  queue._groqModelCooldowns.clear();
  // Put Gemini in 4.5s RPM cooldown (not blocked, just rate-spaced)
  const nowDual = Date.now();
  const todayDual = new Date(nowDual).toISOString().slice(0, 10);
  store.set(queue.AUTO_USAGE_KEY, {
    schemaVersion: j.SCRIPT_VERSION, month: todayDual.slice(0, 7), day: todayDual,
    monthCalls: 1, monthTokens: 1000, dayCalls: 1, dayTokens: 1000,
    resumeAt: nowDual + 4500, blocked: false,
  });
  j.SegmentCollector.segments.clear();
  j.State.active = true;
  j.State.settings = {
    ...j.DEFAULT_SETTINGS,
    useFastNmt: false,
    apiKey: 'AIza_dual_key',
    groqApiKey: 'gsk_dual_key_12345678901234567890',
    model: 'gemini-3.5-flash-lite',
    autoGeminiRefinement: true,
    displayMode: 'translation',
  };
  const selectParent = {
    tagName: 'SELECT', hidden: false, options: { length: 5 }, labels: [],
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 200, bottom: 240, left: 10, right: 300, width: 290, height: 40 }),
  };
  const optAttrs = new Map();
  const optEl = {
    isConnected: true, tagName: 'OPTION', textContent: 'ラベンダーピンク【在庫有】',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: (k, v) => optAttrs.set(k, String(v)), removeAttribute: k => optAttrs.delete(k),
    hasAttribute: k => optAttrs.has(k), getAttribute: k => optAttrs.get(k) ?? null,
    matches: () => false, closest: sel => (sel === 'select' ? selectParent : null),
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
  };
  assert.equal(j.VisibilityScheduler.classifyElementPriority(optEl), 'visible', '<option> inside visible <select> must be classified as visible');
  const shortEl = {
    isConnected: true, tagName: 'SPAN', textContent: '予約商品',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 260, bottom: 280, left: 10, right: 120, width: 110, height: 20 }),
  };
  j.SegmentCollector.segments.set('opt1', {
    id: 'opt1', role: 'option', sourceText: optEl.textContent, element: optEl,
    state: 'discovered', priority: 'visible',
  });
  j.SegmentCollector.segments.set('sh1', {
    id: 'sh1', role: 'text', sourceText: shortEl.textContent, element: shortEl,
    state: 'discovered', priority: 'visible',
  });
  let dualUrl = '';
  let dualIds = [];
  request = opts => {
    dualUrl = opts.url;
    const body = JSON.parse(opts.data);
    const payload = JSON.parse(body.messages[1].content);
    dualIds = payload.items.map(i => i.id);
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ items: [
          { id: 'opt1', translation: 'Лавандово-розовый (в наличии)' },
          { id: 'sh1', translation: 'Предзаказ' },
        ] }) } }],
        usage: { total_tokens: 320 },
      }),
    });
  };
  queue.scheduleVisibleRefinement(10);
  await new Promise(r => setTimeout(r, 450));
  assert.ok(dualUrl.includes('api.groq.com'), 'during Gemini RPM cooldown in Zero-Azure mode, Groq must take over immediately');
  assert.ok(dualIds.includes('opt1'), 'visible <option> must be included in LLM translation batch');
  assert.ok(dualIds.includes('sh1'), 'short 4-char discovered segment must be translated in Zero-Azure mode');
  assert.equal(optEl.textContent, 'Лавандово-розовый (в наличии)', '<option> textContent must update to Russian');
  assert.equal(j.SegmentCollector.segments.get('opt1').state, 'translated');
  assert.equal(j.SegmentCollector.segments.get('sh1').state, 'translated');
  if (queue._refineTimer) { clearTimeout(queue._refineTimer); queue._refineTimer = null; }
  j.SegmentCollector.segments.clear();

  // 4. Compact e-commerce labels (数量 -> Кол-во, チャット -> Чат) & compact shipping/tax currency formatting
  assert.equal(j.Glossary.lookup('数量'), 'Кол-во');
  assert.equal(j.Glossary.lookup('チャット'), 'Чат');
  assert.equal(j.Glossary.lookup('【在庫有】'), '[В наличии]');
  const compactShip = j.Renderer._toCompactCurrency('Бесплатная доставка 7 999 иен (включая налоги)', 2);
  assert.ok(compactShip.includes('¥') && compactShip.includes('(с нал.)') && compactShip.includes('Дост. 0 ¥'),
    'compact currency cascade must shorten verbose shipping + tax text: ' + compactShip);

  // --- Stage 12 (v2.3.1): 3-model Groq rotation on 429, tight Qwen max_tokens, free GTX first pass, option LLM-quota saving & live <option> stale recovery ---
  // 1. Tight Qwen max_tokens for tiny 4-item (28-char) batch (never 700+ OTPM blowup)
  const tinyQwen = gemini.buildGroqPayload(
    [
      { id: 'q1', sourceText: 'チャット', role: 'button' },
      { id: 'q2', sourceText: '予約商品', role: 'text' },
      { id: 'q3', sourceText: '在庫あり', role: 'text' },
      { id: 'q4', sourceText: '送料確認', role: 'text' },
    ],
    'groq:qwen/qwen3.8-27b',
    { contextual: true }
  );
  assert.ok(tinyQwen.max_tokens <= 260, `tiny 4-item Qwen batch must keep max_tokens tight (got ${tinyQwen.max_tokens})`);

  // 2. 3-model Groq rotation on 429: gpt-oss-120b returns 429 -> immediately falls back to gpt-oss-20b in same pass
  store.clear();
  queue._groqModelCooldowns.clear();
  j.SegmentCollector.segments.clear();
  j.State.active = true;
  j.State.settings = {
    ...j.DEFAULT_SETTINGS,
    useFastNmt: false,
    apiKey: '',
    groqApiKey: 'gsk_rotate_test_12345678901234567890',
    model: 'gemini-3.5-flash-lite',
    autoGeminiRefinement: true,
    displayMode: 'translation',
  };
  const rotEl = {
    isConnected: true, tagName: 'P', textContent: '防音性・クッション性に優れた極厚ラグマットです。',
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 150, bottom: 180, left: 10, right: 310, width: 300, height: 30 }),
  };
  j.SegmentCollector.segments.set('rot1', {
    id: 'rot1', role: 'text', sourceText: rotEl.textContent, element: rotEl,
    state: 'discovered', priority: 'visible',
  });
  const triedGroqModels = [];
  request = opts => {
    const body = JSON.parse(opts.data);
    triedGroqModels.push(body.model);
    if (body.model === 'openai/gpt-oss-120b') {
      opts.onload({
        status: 429,
        responseHeaders: 'retry-after: 30\r\n',
        responseText: JSON.stringify({ error: { message: 'Rate limit reached' } }),
      });
      return;
    }
    opts.onload({
      status: 200,
      responseText: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ items: [{ id: 'rot1', translation: 'Толстый коврик с отличной шумоизоляцией и амортизацией.' }] }) } }],
        usage: { total_tokens: 210 },
      }),
    });
  };
  queue.scheduleVisibleRefinement(10);
  await new Promise(r => setTimeout(r, 450));
  assert.deepEqual(triedGroqModels, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'], '429 on gpt-oss-120b must rotate immediately to gpt-oss-20b');
  assert.equal(j.SegmentCollector.segments.get('rot1').state, 'translated');
  assert.ok((queue._groqModelCooldowns.get('openai/gpt-oss-120b') || 0) > Date.now(), 'rate-limited model must enter per-model cooldown');
  assert.equal(queue._groqModelCooldowns.get('openai/gpt-oss-20b'), undefined, 'healthy sibling model must NOT enter cooldown');
  if (queue._refineTimer) { clearTimeout(queue._refineTimer); queue._refineTimer = null; }

  // 3. Free Google GTX first pass translates color <option>s immediately AND skips expensive LLM refinement on already-translated short <option>s
  globalThis.__JRT_TEST_GTX = true;
  j.FastNMTClient._gtxPausedUntil = 0;
  j.FastNMTClient._gtxLastReqAt = 0;
  j.SegmentCollector.segments.clear();
  const cOptAttrs1 = new Map();
  const cOptAttrs2 = new Map();
  const cSelect = {
    tagName: 'SELECT', hidden: false, options: { length: 9 }, labels: [],
    getAttribute: () => null, hasAttribute: () => false, matches: () => false, closest: () => null,
    getBoundingClientRect: () => ({ top: 260, bottom: 300, left: 10, right: 300, width: 290, height: 40 }),
  };
  const makeOpt = (text, attrs) => ({
    isConnected: true, tagName: 'OPTION', textContent: text, selected: false,
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: (k, v) => attrs.set(k, String(v)), removeAttribute: k => attrs.delete(k),
    hasAttribute: k => attrs.has(k), getAttribute: k => attrs.get(k) ?? null,
    matches: () => false, closest: sel => (sel === 'select' ? cSelect : null),
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
  });
  const cOpt1 = makeOpt('スノーグレー【在庫有】', cOptAttrs1);
  const cOpt2 = makeOpt('ベージュ【在庫有】', cOptAttrs2);
  const cSeg1 = { id: 'co1', role: 'option', sourceText: cOpt1.textContent, element: cOpt1, state: 'discovered', priority: 'visible' };
  const cSeg2 = { id: 'co2', role: 'option', sourceText: cOpt2.textContent, element: cOpt2, state: 'discovered', priority: 'visible' };
  j.SegmentCollector.segments.set('co1', cSeg1);
  j.SegmentCollector.segments.set('co2', cSeg2);
  let gtxCalled = false;
  request = opts => {
    assert.ok(opts.url.includes('translate.googleapis.com/translate_a/single'));
    gtxCalled = true;
    opts.onload({
      status: 200,
      responseText: JSON.stringify([[['Белоснежно-серый [В наличии]\nБежевый [В наличии]', 'src']]]),
    });
  };
  const gtxCount = await queue._runGtxEmergencyBatch([cSeg1, cSeg2]);
  assert.equal(gtxCalled, true);
  assert.equal(gtxCount, 2);
  assert.equal(cOpt1.textContent, 'Белоснежно-серый [В наличии]');
  assert.equal(cOpt2.textContent, 'Бежевый [В наличии]');
  assert.equal(queue._refinementPriority(cSeg1), 0, 'short <option> already translated by GTX must NOT burn free LLM quota');
  delete globalThis.__JRT_TEST_GTX;

  // 4. Compact currency compresses "(с налогом)" as well as "(включая налоги)"
  const compactTax = j.Renderer._toCompactCurrency('Бесплатная доставка 8 999 иен (с налогом)');
  assert.ok(compactTax.includes('(с нал.)') && compactTax.includes('Дост. 0 ¥') && compactTax.includes('8 999 ¥'), compactTax);

  // --- Stage 13 (v2.4.1): Dual-Lane Parallel Pure-Neural (Groq Fast Lane + Gemini 3-model pool simultaneously, zero overlap) ---
  assert.equal(j.DEFAULT_SETTINGS.useGtxDraft, false, 'v2.4.1 must disable rough GTX draft by default');
  store.clear();
  queue._groqModelCooldowns.clear();
  queue._inFlightRefineIds.clear();
  queue._groqLaneBusy = false;
  j.SegmentCollector.segments.clear();
  j.State.active = true;
  j.State.settings = {
    ...j.DEFAULT_SETTINGS,
    useFastNmt: false,
    useGtxDraft: false,
    apiKey: 'AIza_dual_lane_test',
    groqApiKey: 'gsk_dual_lane_test_12345678901234567890',
    model: 'gemini-3.5-flash-lite',
    autoGeminiRefinement: true,
    displayMode: 'translation',
  };
  assert.equal(queue._isNeuralPrimary(), true, 'Pure-Neural mode must stay active when useGtxDraft is false');
  const makeLaneEl = (text, top) => ({
    isConnected: true, tagName: 'P', textContent: text,
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false, getAttribute: () => null,
    matches: () => false, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top, bottom: top + 24, left: 10, right: 300, width: 290, height: 24 }),
  });
  for (let i = 1; i <= 24; i++) {
    const el = makeLaneEl(`高反発ラグマットの特徴その${i}です。`, 100 + i * 30);
    j.SegmentCollector.segments.set(`dl${i}`, {
      id: `dl${i}`, role: 'text', sourceText: el.textContent, element: el,
      state: 'discovered', priority: 'visible',
    });
  }
  const groqSentIds = new Set();
  const geminiSentIds = new Set();
  let groqFastModel = '';
  request = opts => {
    const body = JSON.parse(opts.data);
    if (opts.url.includes('api.groq.com')) {
      groqFastModel = body.model;
      const items = JSON.parse(body.messages[1].content).items;
      items.forEach(it => groqSentIds.add(it.id));
      setTimeout(() => opts.onload({
        status: 200,
        responseText: JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ items: items.map(it => ({ id: it.id, translation: `Groq ${it.id}` })) }) } }],
          usage: { total_tokens: 240 },
        }),
      }), 40);
      return;
    }
    const items = JSON.parse(body.contents[0].parts[0].text).items;
    items.forEach(it => geminiSentIds.add(it.id));
    setTimeout(() => opts.onload({
      status: 200,
      responseText: JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ items: items.map(it => ({ id: it.id, translation: `Gemini ${it.id}` })) }) }] } }],
        usageMetadata: { totalTokenCount: 260 },
      }),
    }), 60);
  };
  globalThis.__JRT_TEST_DUAL_LANE = true;
  try {
    await queue.process();
    await new Promise(r => setTimeout(r, 450));
  } finally {
    delete globalThis.__JRT_TEST_DUAL_LANE;
  }
  assert.equal(groqFastModel, 'openai/gpt-oss-20b', 'parallel fast lane must lead with ultra-fast openai/gpt-oss-20b');
  assert.ok(groqSentIds.size >= 15, `Groq fast lane must take top ~18 items (got ${groqSentIds.size})`);
  assert.ok(geminiSentIds.size >= 1, `Gemini lane must concurrently take remaining items (got ${geminiSentIds.size})`);
  for (const id of groqSentIds) {
    assert.equal(geminiSentIds.has(id), false, `Dual-Lane must NEVER duplicate segment ${id} across Groq and Gemini`);
  }
  if (queue._refineTimer) { clearTimeout(queue._refineTimer); queue._refineTimer = null; }
  if (queue._groqLaneTimer) { clearTimeout(queue._groqLaneTimer); queue._groqLaneTimer = null; }

  // --- Stage 14 (v2.4.2): Gemma payload omits systemInstruction/responseSchema, Groq ceiling >100, failed 429 rolls back dayCalls ---
  const gemmaPayload = j.GeminiClient.buildPayload(
    [{ id: 'g1', sourceText: 'ソファ 通販', role: 'heading' }],
    { model: 'gemma-4-26b-a4b-it' },
    { contextual: true, modelOverride: 'gemma-4-26b-a4b-it' }
  );
  assert.equal(gemmaPayload.systemInstruction, undefined, 'Gemma payload must omit systemInstruction to prevent HTTP 400');
  assert.equal(gemmaPayload.generationConfig.responseSchema, undefined, 'Gemma payload must omit responseSchema');
  assert.equal(gemmaPayload.generationConfig.thinkingConfig, undefined, 'Gemma payload must omit thinkingConfig');
  assert.ok(gemmaPayload.contents[0].parts[0].text.includes('ソファ 通販'), 'Gemma user text must embed prompt + items');

  // Groq internal cap must allow >100 requests/day (950) and Gemma must allow 14000
  store.delete(queue._refinementUsageKey('groq_openai/gpt-oss-20b'));
  const groqSlot101 = await queue._reserveRefinement(500, Date.UTC(2026, 11, 29, 10, 0, 0), 'groq_openai/gpt-oss-20b');
  assert.equal(groqSlot101.dayCalls, 1);
  store.set(queue._refinementUsageKey('groq_openai/gpt-oss-20b'), {
    schemaVersion: j.SCRIPT_VERSION, month: '2026-12', day: '2026-12-29',
    monthCalls: 100, monthTokens: 50000, dayCalls: 100, dayTokens: 50000, resumeAt: 0,
  });
  const groqAfter100 = await queue._reserveRefinement(500, Date.UTC(2026, 11, 29, 10, 5, 0), 'groq_openai/gpt-oss-20b');
  assert.equal(groqAfter100.dayCalls, 101, 'Groq must NOT artificially stop at 100 calls/day');
  assert.equal(groqAfter100.reset, undefined);

  // Qwen max_tokens must stay <= 420 to prevent 1000-OTPM 429 storms
  const qwenPayload = j.GeminiClient.buildGroqPayload(
    Array.from({ length: 6 }, (_, idx) => ({ id: `q${idx}`, sourceText: '送料無料 ソファ 2人掛け コンパクト' })),
    'qwen/qwen3.8-27b',
    { contextual: true }
  );
  assert.ok(qwenPayload.max_tokens <= 420, `Qwen max_tokens must stay <= 420 (got ${qwenPayload.max_tokens})`);

  j.SegmentCollector.segments.clear();
  j.State.active = false;
}
run().catch(error => { console.error(error); process.exitCode = 1; });
