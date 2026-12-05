'use strict';
const assert = require('node:assert');
const { createClient } = require('../src/client.js');
const st = require('../src/store.js');
const fx = require('./fixtures.js');

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init: init || {} });
    for (const [match, respond] of routes) {
      if (url.includes(match)) {
        const { status, body } = typeof respond === 'function' ? respond(url, init) : respond;
        return { ok: status >= 200 && status < 300, status, json: async () => body };
      }
    }
    throw new Error(`unexpected url ${url}`);
  };
  fn.calls = calls;
  return fn;
}

const okRoutes = () => [
  ['AddressSearch', { status: 200, body: fx.gsiSearch }],
  ['LonLatToAddress', { status: 200, body: fx.gsiReverse }],
  ['openpoiapi.com/v1/search?q=', { status: 200, body: fx.poiStations }],
  ['openpoiapi.com/v1/search', { status: 200, body: fx.poiNearby }],
  [':searchText', { status: 200, body: fx.mapsSearch }],
  [':lookupWeather', { status: 200, body: fx.mapsWeather }],
  [':computeRoutes', { status: 200, body: fx.mapsRoutes }]
];

const area = { id: 'a', kind: 'address', title: '神奈川県川崎市宮前区宮前平', lat: fx.center.lat, lng: fx.center.lng };

module.exports = [
  { name: '住所→地点（国土地理院）', fn: async () => {
    const c = createClient(fakeFetch(okRoutes()));
    const p = await c.geocode('川崎市宮前区宮前平');
    assert.strictEqual(p.title, '神奈川県川崎市宮前区宮前平');
  } },
  { name: '見つからない住所は分かる言葉でエラー', fn: async () => {
    const c = createClient(fakeFetch([['AddressSearch', { status: 200, body: [] }]]));
    await assert.rejects(c.geocode('ほげ'), /見つかりませんでした/);
    await assert.rejects(c.geocode('  '), /入れてください/);
  } },
  { name: 'キーありで全項目そろう。キーは Google にだけ送る', fn: async () => {
    const f = fakeFetch(okRoutes());
    const c = createClient(f);
    const p = await c.profile(area, st.defaultSettings(), 'AIzaTESTKEY');
    for (const k of ['station', 'facilities', 'nearby', 'weather', 'commute']) assert.strictEqual(p[k].status, 'ok', k);
    assert.strictEqual(p.commute.data.minutes, 40);
    assert.strictEqual(p.station.data.name, '宮前平駅');
    assert.strictEqual(p.facilities.data.counts.grocery, 2);
    for (const call of f.calls) {
      const sent = JSON.stringify(call);
      if (call.url.startsWith('https://mapstools.googleapis.com/')) assert.ok(sent.includes('AIzaTESTKEY'));
      else assert.ok(!sent.includes('AIzaTESTKEY'), call.url);
    }
    const route = f.calls.find((x) => x.url.endsWith(':computeRoutes'));
    assert.deepStrictEqual(JSON.parse(route.init.body).destination, { address: '東京駅' });
  } },
  { name: 'キーなしでは Google を呼ばず、無料データだけ出す', fn: async () => {
    const f = fakeFetch(okRoutes());
    const p = await createClient(f).profile(area, st.defaultSettings(), '');
    assert.strictEqual(p.station.status, 'ok');
    assert.strictEqual(p.weather.status, 'skipped');
    assert.strictEqual(p.commute.status, 'skipped');
    assert.ok(!f.calls.some((x) => x.url.includes('mapstools')));
  } },
  { name: 'Google が403でも他の項目は残る', fn: async () => {
    const routes = okRoutes().map(([m, r]) => (m.startsWith(':') ? [m, { status: 403, body: { error: { message: 'denied' } } }] : [m, r]));
    const p = await createClient(fakeFetch(routes)).profile(area, st.defaultSettings(), 'k');
    assert.strictEqual(p.weather.status, 'error');
    assert.match(p.weather.error, /有効化/);
    assert.strictEqual(p.station.status, 'ok');
  } },
  { name: '施設が200件に達したら4分割で取り直す', fn: async () => {
    const many = { results: Array.from({ length: 200 }, (_, i) => fx.poiItem(`店${i}`, 'restaurant', fx.center.lat + i * 1e-6, fx.center.lng)) };
    const quarter = { results: [fx.poiItem('Q', 'grocery', fx.center.lat + 0.001, fx.center.lng + 0.001)] };
    const f = fakeFetch([['bbox=', { status: 200, body: quarter }], ['center=', { status: 200, body: many }]]);
    const r = await createClient(f).facilities(fx.center, 800);
    assert.strictEqual(f.calls.filter((x) => x.url.includes('bbox=')).length, 4);
    assert.strictEqual(r.truncated, false);
    assert.strictEqual(r.counts.grocery, 1); // 4つの箱が同じ1件を返しても重複は1件
  } },
  { name: '現在地は座標文字列で Google に渡す', fn: async () => {
    const f = fakeFetch(okRoutes());
    await createClient(f).weather({ kind: 'current', title: '宮前平二丁目', lat: 35.5866, lng: 139.5826 }, 'k');
    assert.deepStrictEqual(JSON.parse(f.calls[0].init.body).location, { address: '35.58660,139.58260' });
  } },
  { name: '逆ジオコーディングの失敗はラベルなしで続行', fn: async () => {
    const c = createClient(fakeFetch([['LonLatToAddress', { status: 500, body: {} }]]));
    assert.strictEqual(await c.reverseLabel({ lat: 35, lng: 139 }), null);
  } }
];
