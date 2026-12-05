'use strict';
const assert = require('node:assert');
const st = require('../src/store.js');

function area(id, lat, lng, kind) {
  return { id, kind: kind || 'address', title: id, query: id, lat, lng, confidence: 'high' };
}

module.exports = [
  { name: '未知のバージョン・壊れたデータは初期状態', fn: () => {
    assert.deepStrictEqual(st.migrate(undefined), st.freshState());
    assert.deepStrictEqual(st.migrate({ schemaVersion: 99, areas: [area('a', 1, 1)] }), st.freshState());
    assert.deepStrictEqual(st.migrate('x'), st.freshState());
  } },
  { name: '読み込み時に不正な地点と孤立したプロフィールを捨てる', fn: () => {
    const s = st.migrate({ schemaVersion: 1, areas: [area('a', 35, 139), { id: 'bad' }], profiles: { a: { x: 1 }, zzz: { y: 1 } }, settings: { radius: 999, travelMode: 'X' } });
    assert.deepStrictEqual(s.areas.map((a) => a.id), ['a']);
    assert.deepStrictEqual(Object.keys(s.profiles), ['a']);
    assert.strictEqual(s.settings.radius, 800);
    assert.strictEqual(s.settings.travelMode, 'TRANSIT');
  } },
  { name: '追加・重複（50m以内）・上限', fn: () => {
    let s = st.freshState();
    let r = st.addArea(s, area('a', 35.0, 139.0));
    assert.strictEqual(r.result, 'added');
    s = r.state;
    r = st.addArea(s, area('b', 35.0002, 139.0));
    assert.strictEqual(r.result, 'duplicate');
    assert.strictEqual(r.id, 'a');
    for (let i = 1; i < st.MAX_AREAS; i++) s = st.addArea(s, area(`x${i}`, 35 + i * 0.1, 139)).state;
    assert.strictEqual(s.areas.length, st.MAX_AREAS);
    assert.strictEqual(st.addArea(s, area('over', 30, 130)).result, 'full');
  } },
  { name: '現在地は1つだけ持ち、2回目は置き換える（古い取得データも捨てる）', fn: () => {
    let s = st.addArea(st.freshState(), area('c1', 35, 139, 'current')).state;
    s = st.setProfile(s, 'c1', { old: true }).state;
    const r = st.addArea(s, area('c2', 36, 140, 'current'));
    assert.strictEqual(r.result, 'replaced');
    assert.strictEqual(r.state.areas.length, 1);
    assert.strictEqual(r.state.areas[0].id, 'c1');
    assert.strictEqual(r.state.areas[0].lat, 36);
    assert.deepStrictEqual(r.state.profiles, {});
  } },
  { name: '削除・全消去でプロフィールも消える', fn: () => {
    let s = st.addArea(st.freshState(), area('a', 35, 139)).state;
    s = st.setProfile(s, 'a', { p: 1 }).state;
    const r = st.removeArea(s, 'a');
    assert.strictEqual(r.result, 'removed');
    assert.deepStrictEqual(r.state.profiles, {});
    assert.strictEqual(st.removeArea(s, 'nope').result, 'missing');
    assert.deepStrictEqual(st.clearAreas(s).state.areas, []);
  } },
  { name: '条件を変えると取得済みデータは古いので捨てる', fn: () => {
    let s = st.addArea(st.freshState(), area('a', 35, 139)).state;
    s = st.setProfile(s, 'a', { p: 1 }).state;
    assert.strictEqual(st.updateSettings(s, { radius: 800 }).result, 'unchanged');
    const r = st.updateSettings(s, { commuteTo: '渋谷駅' });
    assert.strictEqual(r.result, 'updated');
    assert.deepStrictEqual(r.state.profiles, {});
  } },
  { name: 'APIキーは状態ドキュメントとは別の場所に保存し、保存はデバウンスされる', fn: async () => {
    const mem = new Map();
    const be = { get: async (k) => mem.get(k), set: async (k, v) => { mem.set(k, v); }, remove: async (k) => { mem.delete(k); } };
    const store = st.createStore(be);
    await store.setApiKey('  AIzaTESTKEY  ');
    assert.strictEqual(await store.getApiKey(), 'AIzaTESTKEY');
    const s = st.addArea(st.freshState(), area('a', 35, 139)).state;
    store.save(st.freshState());
    await store.save(s);
    assert.ok(!JSON.stringify(mem.get(st.STORAGE_KEY)).includes('AIzaTESTKEY'));
    assert.strictEqual((await store.load()).areas.length, 1);
    await store.setApiKey('');
    assert.strictEqual(await store.getApiKey(), '');
  } }
];
