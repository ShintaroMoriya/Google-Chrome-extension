'use strict';
/**
 * 画面（src/dashboard.js）の描画経路を、最小限の偽DOMの上で通しで動かす煙テスト。
 * 実ブラウザの代わりではない。描画中に例外が出ないこと・表と出典が出ることだけを見る。
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fx = require('./fixtures.js');

class Node {}
class El extends Node {
  constructor(tag) {
    super();
    this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {};
    this.className = ''; this.hidden = false; this.value = ''; this.dataset = {}; this._text = '';
    this.classList = { add: (c) => { this.className += ` ${c}`; }, remove: (c) => { this.className = this.className.replace(c, ''); } };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this._text = ''; this.children = n; }
  remove() {}
  select() {}
  all(pred, out = []) { for (const c of this.children) if (c instanceof El) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
}
class Text extends Node { constructor(t) { super(); this.textContent = t; } }

function routes() {
  return [
    ['AddressSearch', fx.gsiSearch],
    ['openpoiapi.com/v1/search?q=', fx.poiStations],
    ['openpoiapi.com/v1/search', fx.poiNearby],
    [':searchText', fx.mapsSearch],
    [':lookupWeather', fx.mapsWeather],
    [':computeRoutes', fx.mapsRoutes]
  ];
}

const tick = () => new Promise((r) => setTimeout(r, 30));

async function boot(apiKey) {
    const byId = {};
    const document = {
      getElementById: (id) => (byId[id] = byId[id] || new El(`#${id}`)),
      createElement: (t) => new El(t),
      createTextNode: (t) => new Text(t),
      body: new El('body'),
      execCommand: () => true
    };
    const fetch = async (url) => {
      const hit = routes().find(([m]) => url.includes(m));
      if (!hit) throw new Error(url);
      return { ok: true, status: 200, json: async () => hit[1] };
    };
    const mem = new Map(apiKey ? [['areaDashboard.mapsApiKey', apiKey]] : []);
    const chrome = { storage: { local: { get: async (k) => ({ [k]: mem.get(k) }), set: async (o) => { for (const [k, v] of Object.entries(o)) mem.set(k, v); }, remove: async (k) => { mem.delete(k); } }, onChanged: { addListener() {} } } };
    const ctx = { chrome,
      document, Node, fetch, URLSearchParams, setTimeout, clearTimeout, console, JSON, Promise, Math, Date, Object, Array, String, Number, Set, Map, Error,
      location: { search: '', pathname: '/dashboard.html' }, history: { replaceState() {} },
      navigator: { clipboard: { writeText: async () => {} } }, encodeURIComponent
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['geo', 'maps', 'poi', 'client', 'store', 'compare', 'dashboard']) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', `${f}.js`), 'utf8'), ctx, { filename: `${f}.js` });
    }
    await tick();
    return { byId, document };
}

module.exports = [
  { name: '住所を追加するとカードと比較表が描画され、重複・コピーにも反応する', fn: async () => {
    const { byId, document } = await boot('');
    await tick();
    document.getElementById('add-input').value = '川崎市宮前区宮前平';
    byId['add-form'].listeners.submit[0]({ preventDefault() {} });
    await tick(); await tick();
    const cards = byId.cards.children;
    assert.strictEqual(cards.length, 1);
    const text = byId.cards.textContent;
    assert.ok(text.includes('神奈川県川崎市宮前区宮前平'), text);
    assert.ok(text.includes('宮前平駅'), text);
    assert.ok(text.includes('APIキー未設定'), 'キーなしでは Google の項目が未設定表示');
    assert.strictEqual(byId.compare.hidden, false);
    assert.ok(byId['compare-table'].textContent.includes('スーパー・食料品（半径800m）'));
    assert.strictEqual(byId.counter.textContent, '1 / 5 地点');
    // 同じ住所の2回目は重複
    document.getElementById('add-input').value = '川崎市宮前区宮前平';
    byId['add-form'].listeners.submit[0]({ preventDefault() {} });
    await tick();
    assert.strictEqual(byId.cards.children.length, 1);
    assert.match(byId.toast.textContent, /もう入っています/);
    // コピー
    const btn = byId['copy-tsv'];
    btn.textContent = '表をコピー';
    await btn.listeners.click[0]({ currentTarget: btn });
    assert.strictEqual(btn.textContent, 'コピーしました ✓');
  } },
  { name: 'APIキーありの画面: AIまとめの引用リンクと Google の出典が出る', fn: async () => {
    const { byId, document } = await boot('AIzaTESTKEY');
    assert.strictEqual(byId['key-status'].textContent, 'Google Maps: 接続設定あり');
    document.getElementById('add-input').value = '川崎市宮前区宮前平';
    byId['add-form'].listeners.submit[0]({ preventDefault() {} });
    await tick(); await tick();
    const links = byId.cards.all((e) => e.tagName === 'a');
    assert.ok(links.some((a) => a.className === 'cite' && a.attrs.href === 'https://maps.google.com/?cid=1'), 'https の引用だけリンクになる');
    assert.ok(!links.some((a) => String(a.attrs.href).startsWith('javascript:')));
    const attrs = byId.cards.all((e) => e.className === 'gmp-attribution');
    assert.ok(attrs.length >= 3, `出典の行: ${attrs.length}`);
    assert.ok(attrs.every((e) => e.attrs.translate === 'no'));
    assert.ok(byId.cards.textContent.includes('40分'));
  } },
  { name: 'APIキーありの通し: Googleの項目が比較表とTSVにそろう', fn: async () => {
    const st = require('../src/store.js');
    const cmp = require('../src/compare.js');
    // 純粋関数側で、Googleの項目がすべて ok のときに表がそろうことを確認
    const { createClient } = require('../src/client.js');
    const fetch = async (url) => ({ ok: true, status: 200, json: async () => routes().find(([m]) => url.includes(m))[1] });
    const area = { id: 'a', kind: 'address', title: '神奈川県川崎市宮前区宮前平', lat: fx.center.lat, lng: fx.center.lng };
    const p = await createClient(fetch).profile(area, st.defaultSettings(), 'k');
    const t = cmp.buildTable([area], { a: p }, st.defaultSettings());
    const txt = cmp.toTsv(t);
    assert.ok(txt.includes('東京駅まで（公共交通）\t40分\tGoogle Maps'), txt);
    assert.ok(txt.includes('78（Good air quality）'), txt);
    assert.ok(txt.includes('晴れ 10℃'), txt);
  } }
];
