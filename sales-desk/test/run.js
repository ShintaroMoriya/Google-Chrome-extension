'use strict';
/* 依存ゼロの単体テスト: node sales-desk/test/run.js
   store.js（schemaVersion付き永続化・旧形式からの引き継ぎ）を検証する。 */

const assert = require('assert');
const path = require('path');
const { SCHEMA_VERSION, freshState, migrate, fromLegacy, toDoc, normalizeUrl, adoptRemote } = require(path.join(__dirname, '..', 'store.js'));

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

test('freshState: links/templatesはundefined（呼び出し側が既定値を適用する）、todosは空配列', () => {
  const s = freshState();
  assert.strictEqual(s.links, undefined);
  assert.strictEqual(s.templates, undefined);
  assert.deepStrictEqual(s.todos, []);
  assert.strictEqual(s.memo, '');
});

test('migrate: 壊れたデータ・未知のバージョンは初期状態にフォールバックする', () => {
  assert.deepStrictEqual(migrate(null), freshState());
  assert.deepStrictEqual(migrate({ schemaVersion: 999 }), freshState());
});

test('migrate: ユーザーが全削除した空配列は、undefinedに巻き戻さずそのまま保持する', () => {
  const s = migrate({ schemaVersion: SCHEMA_VERSION, links: [], templates: [], memo: '', todos: [] });
  assert.deepStrictEqual(s.links, []);
  assert.deepStrictEqual(s.templates, []);
});

test('fromLegacy: 旧フラットキーの内容を引き継ぐ（初回移行時に消さない）', () => {
  const s = fromLegacy({
    links: [{ name: 'Gmail', url: 'https://mail.google.com/', emoji: '✉️' }],
    memo: '電話メモ',
    todos: [{ text: 'A社見積', done: false }]
  });
  assert.strictEqual(s.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(s.links.length, 1);
  assert.strictEqual(s.memo, '電話メモ');
  assert.strictEqual(s.todos.length, 1);
});

test('normalizeUrl: https:// を省いたURLは補って開ける形にする（拡張内の相対パスにならない）', () => {
  assert.deepStrictEqual(normalizeUrl('mail.google.com'), { ok: true, url: 'https://mail.google.com/' });
  assert.deepStrictEqual(normalizeUrl('  docs.google.com/spreadsheets/d/abc  '), { ok: true, url: 'https://docs.google.com/spreadsheets/d/abc' });
  assert.deepStrictEqual(normalizeUrl('example.com:8080/x'), { ok: true, url: 'https://example.com:8080/x' });
});

test('normalizeUrl: http/https はそのまま通す', () => {
  assert.deepStrictEqual(normalizeUrl('http://intra.example.jp/a?b=1'), { ok: true, url: 'http://intra.example.jp/a?b=1' });
  assert.deepStrictEqual(normalizeUrl('https://calendar.google.com/'), { ok: true, url: 'https://calendar.google.com/' });
});

test('normalizeUrl: javascript: など http/https 以外と、空・空白入りは弾く', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'ftp://x.com', 'chrome://settings']) {
    assert.strictEqual(normalizeUrl(bad).ok, false, bad);
  }
  assert.strictEqual(normalizeUrl('').ok, false);
  assert.strictEqual(normalizeUrl('日報 シート').ok, false);
});

test('toDoc: 保存ドキュメントにschemaVersionを付ける（エコー判定と保存で同じ形）', () => {
  const doc = toDoc({ links: [], templates: [], memo: 'a', todos: [] });
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(JSON.stringify(doc), JSON.stringify(toDoc({ links: [], templates: [], memo: 'a', todos: [] })));
});

test('adoptRemote: 別ウィンドウの追加・チェックを取り込む', () => {
  const remote = { schemaVersion: SCHEMA_VERSION, links: [{ name: 'A', url: 'https://a.jp/' }], templates: [], memo: '相手のメモ', todos: [{ text: 'B社', done: true }] };
  const s = adoptRemote(remote, { memo: '古いメモ' }, { keepLocalMemo: false });
  assert.strictEqual(s.links.length, 1);
  assert.strictEqual(s.todos[0].done, true);
  assert.strictEqual(s.memo, '相手のメモ');
});

test('adoptRemote: こちらでメモを入力中なら、打っている文字を上書きしない', () => {
  const remote = { schemaVersion: SCHEMA_VERSION, links: [], templates: [], memo: '相手のメモ', todos: [] };
  const s = adoptRemote(remote, { memo: '入力中の文字' }, { keepLocalMemo: true });
  assert.strictEqual(s.memo, '入力中の文字');
});

test('adoptRemote: 壊れたデータが届いても落ちずに初期状態として扱う', () => {
  const s = adoptRemote(null, { memo: 'x' }, { keepLocalMemo: false });
  assert.strictEqual(s.links, undefined);
  assert.deepStrictEqual(s.todos, []);
});

console.log(`${passed} 件成功`);
if (process.exitCode) {
  console.error('一部のテストが失敗しました');
} else {
  console.log('全テスト成功');
}
