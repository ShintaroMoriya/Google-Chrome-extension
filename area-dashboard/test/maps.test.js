'use strict';
const assert = require('node:assert');
const maps = require('../src/maps.js');
const fx = require('./fixtures.js');

module.exports = [
  { name: '周辺検索は日本語・日本で、件数は5件まで（6件以上はPro課金なので上げない）', fn: () => {
    const r = maps.buildSearchText('宮前平 周辺のスーパー', 10);
    assert.strictEqual(r.url, 'https://mapstools.googleapis.com/v1:searchText');
    assert.deepStrictEqual(r.body, { textQuery: '宮前平 周辺のスーパー', languageCode: 'ja', regionCode: 'JP', pageSize: 5 });
    assert.ok(!('includeExtendedDetails' in r.body));
  } },
  { name: '天気はPro扱いの花粉を頼まない', fn: () => {
    const r = maps.buildLookupWeather('神奈川県川崎市宮前区宮前平');
    assert.deepStrictEqual(r.body.capabilities, ['WEATHER', 'AIR_QUALITY']);
    assert.strictEqual(r.body.languageCode, 'ja');
    assert.deepStrictEqual(r.body.location, { address: '神奈川県川崎市宮前区宮前平' });
  } },
  { name: '経路は交通状況を考慮しない（Proの routingPreference を送らない）', fn: () => {
    const r = maps.buildComputeRoutes('A', '東京駅', 'TRANSIT');
    assert.ok(!('routingPreference' in r.body));
    assert.strictEqual(r.body.travelMode, 'TRANSIT');
    assert.strictEqual(maps.buildComputeRoutes('A', 'B', 'ROCKET').body.travelMode, 'TRANSIT');
  } },
  { name: 'APIキーはヘッダで送る', fn: () => {
    assert.deepStrictEqual(maps.headers('k'), { 'Content-Type': 'application/json', 'X-Goog-Api-Key': 'k' });
  } },
  { name: 'AIまとめを太字・引用・文字に分解する', fn: () => {
    const t = maps.tokenizeSummary('A **B** [0] C [12]');
    assert.deepStrictEqual(t, [
      { type: 'text', text: 'A ' }, { type: 'bold', text: 'B' }, { type: 'text', text: ' ' },
      { type: 'cite', index: 0 }, { type: 'text', text: ' C ' }, { type: 'cite', index: 12 }
    ]);
    assert.deepStrictEqual(maps.tokenizeSummary(undefined), []);
  } },
  { name: '周辺検索の応答: https以外のリンクは捨て、出典は重複なし', fn: () => {
    const r = maps.parseSearchText(fx.mapsSearch);
    assert.strictEqual(r.places[0].placeUrl, 'https://maps.google.com/?cid=1');
    assert.strictEqual(r.places[1].placeUrl, null);
    assert.strictEqual(r.places[0].lat, 35.5852);
    assert.deepStrictEqual(r.attributions, [{ title: 'Google Maps', url: 'https://maps.google.com/?cid=1' }]);
  } },
  { name: '経路の応答: いちばん短い所要時間を分で返す', fn: () => {
    const r = maps.parseComputeRoutes(fx.mapsRoutes);
    assert.strictEqual(r.minutes, 40);
    assert.strictEqual(r.meters, 23000);
    assert.strictEqual(maps.parseComputeRoutes({}).minutes, null);
    assert.strictEqual(maps.parseDurationSeconds('12.5s'), 12.5);
    assert.strictEqual(maps.parseDurationSeconds('abc'), null);
  } },
  { name: '天気の応答: 気温・天気・Universal AQI を拾う', fn: () => {
    const w = maps.parseLookupWeather(fx.mapsWeather);
    assert.strictEqual(w.temperatureC, 9.6);
    assert.strictEqual(w.condition, '晴れ');
    assert.deepStrictEqual(w.aqi, { value: 78, name: 'Universal AQI', category: 'Good air quality', universal: true });
    assert.strictEqual(w.attributions.length, 2);
    assert.strictEqual(w.attributions[1].url, null);
  } },
  { name: '天気の応答が空でも落ちない', fn: () => {
    const w = maps.parseLookupWeather({});
    assert.strictEqual(w.temperatureC, null);
    assert.strictEqual(w.aqi, null);
  } },
  { name: 'エラーを日本語にする', fn: () => {
    assert.match(maps.describeError(400, { error: { message: 'API key not valid.' } }), /APIキー/);
    assert.match(maps.describeError(403, {}), /有効化/);
    assert.match(maps.describeError(429, null), /上限/);
  } }
];
