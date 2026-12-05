'use strict';
/* 依存ゼロの単体テスト: node keyword-highlighter/test/run.js
   store.js（schemaVersion付き永続化・旧形式からの引き継ぎ）を検証する。 */

const assert = require('assert');
const path = require('path');
const { SCHEMA_VERSION, STORAGE_KEY, DEFAULT_KEYWORDS, freshState, migrate, fromLegacy, load } = require(path.join(__dirname, '..', 'store.js'));
const { containsAny, splitByKeywords } = require(path.join(__dirname, '..', 'match.js'));
const contentTests = require('./content.test.js');

// chrome.storage.local の最小スタブ（load() の検証用）
function stubStorage(data) {
  global.chrome = { storage: { local: { get: (keys, cb) => cb(Object.assign({}, data)) } } };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`FAIL: ${name}\n  ${e.message}`);
    process.exitCode = 1;
  }
}

test('freshState: 初期状態はkeywordsが空でenabled=true', () => {
  const s = freshState();
  assert.deepStrictEqual(s.keywords, []);
  assert.strictEqual(s.enabled, true);
});

test('migrate: 壊れたデータは初期状態にフォールバックする', () => {
  assert.deepStrictEqual(migrate(null), freshState());
  assert.deepStrictEqual(migrate('broken'), freshState());
  assert.deepStrictEqual(migrate({ schemaVersion: 999 }), freshState());
});

test('migrate: word の無いエントリは除去する', () => {
  const s = migrate({ schemaVersion: SCHEMA_VERSION, keywords: [{ word: '至急', color: '#fff' }, { color: '#000' }], enabled: false });
  assert.strictEqual(s.keywords.length, 1);
  assert.strictEqual(s.enabled, false);
});

test('fromLegacy: 旧フラットキーの内容を引き継ぐ（初回インストール時に消さない）', () => {
  const s = fromLegacy({ keywords: [{ word: 'クレーム', color: '#f00' }], enabled: false });
  assert.strictEqual(s.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(s.keywords, [{ word: 'クレーム', color: '#f00' }]);
  assert.strictEqual(s.enabled, false);
});

// --- match.js ---------------------------------------------------------------

const join = (segs) => segs.map((s) => (s.kw ? `[${s.text}]` : s.text)).join('');

test('splitByKeywords: 当たった語を順に切り出し、元の文字列を失わない', () => {
  const kws = [{ word: '至急', color: '#f00' }, { word: '見積', color: '#0f0' }];
  const segs = splitByKeywords('至急：A社見積と見積書', kws);
  assert.strictEqual(join(segs), '[至急]：A社[見積]と[見積]書');
  assert.strictEqual(segs.map((s) => s.text).join(''), '至急：A社見積と見積書');
});

test('splitByKeywords: 同じ位置から当たる語は長いほうを優先する（登録順によらない）', () => {
  assert.strictEqual(join(splitByKeywords('期限切れです', [{ word: '期限' }, { word: '期限切れ' }])), '[期限切れ]です');
  assert.strictEqual(join(splitByKeywords('期限切れです', [{ word: '期限切れ' }, { word: '期限' }])), '[期限切れ]です');
});

test('splitByKeywords: 空の語・キーワードなしでも落ちない', () => {
  assert.strictEqual(join(splitByKeywords('abc', [{ word: '' }, null])), 'abc');
  assert.strictEqual(join(splitByKeywords('abc', [])), 'abc');
});

test('containsAny: どれか1つでも含むか', () => {
  assert.strictEqual(containsAny('A社クレーム', [{ word: '至急' }, { word: 'クレーム' }]), true);
  assert.strictEqual(containsAny('通常の連絡', [{ word: '至急' }]), false);
  assert.strictEqual(containsAny('', [{ word: '至急' }]), false);
});

// load() は非同期なので、同期テストの後にまとめて検証する。
async function asyncTests() {
  async function testAsync(name, fn) {
    try {
      await fn();
      passed++;
    } catch (e) {
      console.error(`FAIL: ${name}\n  ${e.message}`);
      process.exitCode = 1;
    }
  }

  await testAsync('load: 初回インストール（保存データなし）は初期キーワード入りで返す（ページ側もすぐ色付けできる）', async () => {
    stubStorage({});
    const { state, isNew } = await load();
    assert.strictEqual(isNew, true);
    assert.deepStrictEqual(state.keywords, DEFAULT_KEYWORDS);
    assert.strictEqual(state.enabled, true);
  });

  await testAsync('load: ユーザーが全キーワードを削除した状態は初期キーワードに戻さない', async () => {
    stubStorage({ [STORAGE_KEY]: { schemaVersion: SCHEMA_VERSION, keywords: [], enabled: true } });
    const { state, isNew } = await load();
    assert.strictEqual(isNew, false);
    assert.deepStrictEqual(state.keywords, []);
  });

  await contentTests(testAsync);
}

asyncTests().then(() => {
  console.log(`${passed} 件成功`);
  if (process.exitCode) {
    console.error('一部のテストが失敗しました');
  } else {
    console.log('全テスト成功');
  }
});
