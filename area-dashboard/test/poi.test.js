'use strict';
const assert = require('node:assert');
const poi = require('../src/poi.js');
const fx = require('./fixtures.js');

module.exports = [
  { name: '検索URLは経度が先（lng,lat）', fn: () => {
    const u = new URL(poi.searchUrl({ center: fx.center, radius: 800 }));
    assert.strictEqual(u.origin + u.pathname, 'https://api.openpoiapi.com/v1/search');
    assert.strictEqual(u.searchParams.get('center'), '139.585831,35.584839');
    assert.strictEqual(u.searchParams.get('radius'), '800');
    assert.strictEqual(u.searchParams.get('limit'), '200');
  } },
  { name: 'bbox指定ではcenterを送らない', fn: () => {
    const u = new URL(poi.searchUrl({ bbox: [139.5, 35.5, 139.6, 35.6] }));
    assert.strictEqual(u.searchParams.get('bbox'), '139.500000,35.500000,139.600000,35.600000');
    assert.strictEqual(u.searchParams.get('center'), null);
  } },
  { name: '4分割は中心を共有する4つの箱', fn: () => {
    const b = poi.quadrantBboxes(fx.center, 800);
    assert.strictEqual(b.length, 4);
    for (const box of b) assert.ok(box[0] < box[2] && box[1] < box[3]);
    assert.ok(Math.abs((b[1][2] - b[0][0]) / 2 - (b[1][2] - fx.center.lng)) < 1e-9);
  } },
  { name: '半径内だけをカテゴリ別に数え、座標なしは除く', fn: () => {
    const r = poi.countByGroup(fx.center, 800, poi.normalizeResults(fx.poiNearby), false);
    assert.strictEqual(r.counts.grocery, 2);
    assert.strictEqual(r.counts.convenience, 1);
    assert.strictEqual(r.counts.medical, 1);
    assert.strictEqual(r.counts.education, 0);
    assert.strictEqual(r.total, 4);
    assert.strictEqual(r.confidence, 'medium');
  } },
  { name: '取り切れなかったら確度low', fn: () => {
    const r = poi.countByGroup(fx.center, 800, [], true);
    assert.strictEqual(r.truncated, true);
    assert.strictEqual(r.confidence, 'low');
  } },
  { name: '重複（同名・同座標）は1件として数える', fn: () => {
    const a = fx.poiItem('X', 'grocery', 35.585, 139.586);
    const r = poi.countByGroup(fx.center, 800, poi.normalizeResults({ results: [a, a] }), false);
    assert.strictEqual(r.counts.grocery, 1);
  } },
  { name: '最寄り駅は駅カテゴリの中で最も近いもの', fn: () => {
    const s = poi.nearestStation(fx.center, fx.poiStations);
    assert.strictEqual(s.name, '宮前平駅');
    assert.ok(s.meters > 300 && s.meters < 500, String(s.meters));
    assert.strictEqual(s.walkMinutes, Math.ceil(s.meters / 80));
    assert.strictEqual(poi.nearestStation(fx.center, { results: [] }), null);
  } }
];
