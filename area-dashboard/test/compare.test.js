'use strict';
const assert = require('node:assert');
const cmp = require('../src/compare.js');
const st = require('../src/store.js');

const settings = st.defaultSettings();
const areas = [
  { id: 'a', kind: 'address', title: '神奈川県川崎市宮前区宮前平', lat: 35.58, lng: 139.58 },
  { id: 'b', kind: 'address', title: '東京都世田谷区', lat: 35.64, lng: 139.65 },
  { id: 'c', kind: 'current', title: '宮前平二丁目', lat: 35.586, lng: 139.582 }
];
function prof(stationM, minutes, grocery, truncated, aqi) {
  return {
    station: { status: 'ok', data: { name: 'X駅', meters: stationM, walkMinutes: Math.ceil(stationM / 80), confidence: 'medium' } },
    commute: minutes === null ? { status: 'skipped', reason: 'APIキー未設定' } : { status: 'ok', data: { minutes, meters: 1000, attributions: [] } },
    facilities: { status: 'ok', data: { radius: 800, total: 10, truncated, confidence: truncated ? 'low' : 'medium', counts: { grocery, convenience: 2, medical: 1, education: 0, food: 3, public: 0 } } },
    weather: { status: 'ok', data: { temperatureC: 9.6, condition: '晴れ', aqi: { value: aqi, name: 'Universal AQI', category: 'Good', universal: true }, attributions: [] } },
    nearby: { status: 'skipped', reason: 'APIキー未設定' }
  };
}

module.exports = [
  { name: '列は地点、現在地は「付近」付き', fn: () => {
    const t = cmp.buildTable(areas, {}, settings);
    assert.deepStrictEqual(t.columns, ['神奈川県川崎市宮前区宮前平', '東京都世田谷区', '現在地（宮前平二丁目付近）']);
  } },
  { name: '未取得のセルは値を作らない', fn: () => {
    const t = cmp.buildTable(areas, {}, settings);
    for (const r of t.rows) for (const c of r.cells) { assert.strictEqual(c.value, null); assert.strictEqual(c.best, false); }
  } },
  { name: '駅は近いほど、施設は多いほど、AQIは高いほど最良', fn: () => {
    const t = cmp.buildTable(areas, { a: prof(400, 40, 5, false, 70), b: prof(900, 30, 9, false, 80), c: prof(400, 50, 1, false, 60) }, settings);
    const row = (k) => t.rows.find((r) => r.key === k).cells.map((c) => c.best);
    assert.deepStrictEqual(row('station'), [true, false, true]);
    assert.deepStrictEqual(row('commute'), [false, true, false]);
    assert.deepStrictEqual(row('fac_grocery'), [false, true, false]);
    assert.deepStrictEqual(row('aqi'), [false, true, false]);
    assert.deepStrictEqual(row('weather'), [false, false, false]);
  } },
  { name: '全員同点・数値1つだけの行は強調しない', fn: () => {
    assert.deepStrictEqual(cmp.bestIndexes([{ value: 1 }, { value: 1 }], 'max'), []);
    assert.deepStrictEqual(cmp.bestIndexes([{ value: 1 }, { value: null }], 'max'), []);
  } },
  { name: 'APIキー未設定の行は理由つきの「—」', fn: () => {
    const t = cmp.buildTable([areas[0]], { a: prof(400, null, 5, false, 70) }, settings);
    const c = t.rows.find((r) => r.key === 'commute').cells[0];
    assert.strictEqual(c.text, '—');
    assert.strictEqual(c.note, 'APIキー未設定');
  } },
  { name: '取り切れない件数は「以上」と確度low', fn: () => {
    const t = cmp.buildTable([areas[0]], { a: prof(400, 40, 120, true, 70) }, settings);
    const c = t.rows.find((r) => r.key === 'fac_grocery').cells[0];
    assert.strictEqual(c.text, '120件以上');
    assert.strictEqual(c.confidence, 'low');
  } },
  { name: '通勤先と半径が行名に入る', fn: () => {
    const t = cmp.buildTable([], {}, { ...settings, commuteTo: '渋谷駅', travelMode: 'DRIVE', radius: 500 });
    assert.ok(t.rows.some((r) => r.label === '渋谷駅まで（車）'));
    assert.ok(t.rows.some((r) => r.label === 'スーパー・食料品（半径500m）'));
  } },
  { name: 'TSVは見出し＋行＋出典列、タブ・改行は潰す', fn: () => {
    const t = { columns: ['A\tB'], rows: [{ label: 'x\ny', source: 'S', cells: [{ text: '1' }] }] };
    assert.strictEqual(cmp.toTsv(t), '項目\tA B\t出典\nx y\t1\tS');
  } }
];
