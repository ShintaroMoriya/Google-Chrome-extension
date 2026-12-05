'use strict';
const assert = require('node:assert');
const geo = require('../src/geo.js');
const fx = require('./fixtures.js');

module.exports = [
  { name: '東京駅→新宿駅の直線距離は約6km', fn: () => {
    const d = geo.distanceMeters({ lat: 35.681236, lng: 139.767125 }, { lat: 35.690921, lng: 139.700258 });
    assert.ok(d > 6000 && d < 6300, String(d));
  } },
  { name: '徒歩分は80m=1分の切り上げ', fn: () => {
    assert.strictEqual(geo.walkMinutes(640), 8);
    assert.strictEqual(geo.walkMinutes(641), 9);
    assert.strictEqual(geo.walkMinutes(10), 1);
    assert.strictEqual(geo.walkMinutes(-1), null);
    assert.strictEqual(geo.walkMinutes(NaN), null);
  } },
  { name: '国土地理院の応答: 入力と一致すれば確度high（経度が先の座標を正しく読む）', fn: () => {
    const p = geo.pickGsiResult('川崎市宮前区宮前平', fx.gsiSearch);
    assert.deepStrictEqual(p, { lat: 35.584839, lng: 139.585831, title: '神奈川県川崎市宮前区宮前平', confidence: 'high' });
  } },
  { name: '全角数字・丁目表記の違いを吸収して一致判定する', fn: () => {
    const raw = [{ geometry: { coordinates: [139.58, 35.58] }, properties: { title: '神奈川県川崎市宮前区宮前平二丁目' } },
      { geometry: { coordinates: [139.6, 35.6] }, properties: { title: '神奈川県川崎市宮前区宮前平2-3' } }];
    assert.strictEqual(geo.pickGsiResult('宮前平２丁目３', raw).title, '神奈川県川崎市宮前区宮前平2-3');
  } },
  { name: '一致が弱ければ先頭候補を確度mediumで返す', fn: () => {
    const p = geo.pickGsiResult('みやまえだいら', fx.gsiSearch);
    assert.strictEqual(p.confidence, 'medium');
  } },
  { name: '候補なし・壊れた応答は null（場所を作らない）', fn: () => {
    assert.strictEqual(geo.pickGsiResult('x', []), null);
    assert.strictEqual(geo.pickGsiResult('x', { error: 1 }), null);
    assert.strictEqual(geo.pickGsiResult('x', [{ geometry: { coordinates: [999, 999] }, properties: { title: 'x' } }]), null);
  } },
  { name: '逆ジオコーディングから町名ラベル', fn: () => {
    assert.strictEqual(geo.labelFromReverse(fx.gsiReverse), '宮前平二丁目');
    assert.strictEqual(geo.labelFromReverse({ results: { lv01Nm: '－' } }), null);
    assert.strictEqual(geo.labelFromReverse(null), null);
  } },
  { name: '距離の表示', fn: () => {
    assert.strictEqual(geo.formatDistance(643), '640m');
    assert.strictEqual(geo.formatDistance(1234), '1.2km');
    assert.strictEqual(geo.formatDistance(null), '—');
  } }
];
