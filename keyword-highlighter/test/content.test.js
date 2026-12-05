'use strict';
/* content.js（ページ上の色付け）を疑似DOMで動かして確かめる。
   run.js から呼ばれる。 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, FakeMutationObserver, Node, NodeFilter, resetObservers } = require('./fake-dom.js');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** content.js をページに注入した状態を作る */
async function boot({ keywords, enabled = true, build }) {
  resetObservers();
  const document = createDocument();
  if (build) build(document);
  let stored = { keywordHighlighter: undefined };
  const storageListeners = [];
  const sandbox = {
    document, Node, NodeFilter, MutationObserver: FakeMutationObserver,
    setTimeout, clearTimeout, console, Promise, Date, queueMicrotask,
    chrome: {
      storage: {
        local: {
          get: (keys, cb) => cb({ 'keywordHighlighter.v1': stored.keywordHighlighter })
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  stored.keywordHighlighter = { schemaVersion: 1, keywords, enabled };
  for (const f of ['store.js', 'match.js', 'content.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  }
  await sleep(5); // load() の解決を待つ
  return {
    document,
    async setState(next) {
      stored.keywordHighlighter = Object.assign({ schemaVersion: 1 }, next);
      storageListeners.forEach((fn) => fn({ 'keywordHighlighter.v1': { newValue: stored.keywordHighlighter } }, 'local'));
      await sleep(5);
    }
  };
}

function marks(document) {
  return document.body.querySelectorAll('.kwhl-mark').map((m) => m.textContent);
}

function addDiv(document, text, parent = document.body) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(text));
  parent.appendChild(div);
  return div;
}

module.exports = async function contentTests(testAsync) {
  await testAsync('content: 開いた時点のページを色付けし、重なる語は長いほうを優先する', async () => {
    const { document } = await boot({
      keywords: [{ word: '期限', color: '#ff0' }, { word: '期限切れ', color: '#f00' }],
      build: (d) => addDiv(d, '見積の期限切れと、提出期限の確認')
    });
    assert.deepStrictEqual(marks(document), ['期限切れ', '期限']);
  });

  await testAsync('content: 後から追加された部分だけを色付けし、ページ全体は走査し直さない', async () => {
    const { document } = await boot({ keywords: [{ word: '至急', color: '#f00' }], build: (d) => addDiv(d, '至急の件') });
    const walkersAfterBoot = document.stats.treeWalkers;
    const added = addDiv(document, '新着：至急ご確認ください');
    await sleep(400);
    assert.deepStrictEqual(marks(document), ['至急', '至急']);
    assert.strictEqual(added.querySelectorAll('.kwhl-mark').length, 1);
    // 追加ノード1つ分の走査だけで済む（以前は body 全体の走査が2回走っていた）
    assert.strictEqual(document.stats.treeWalkers - walkersAfterBoot, 1);
  });

  await testAsync('content: 自分の色付けで監視が再発火しない', async () => {
    const { document } = await boot({ keywords: [{ word: '至急', color: '#f00' }] });
    addDiv(document, '至急');
    await sleep(400);
    const walkers = document.stats.treeWalkers;
    await sleep(400);
    assert.strictEqual(document.stats.treeWalkers, walkers);
  });

  await testAsync('content: ページが更新され続けても、待ちすぎずに色付けする（Gmail対策）', async () => {
    const { document } = await boot({ keywords: [{ word: 'クレーム', color: '#f00' }] });
    addDiv(document, 'クレーム対応のお願い');
    // 200msおきに別の要素が増え続ける（以前の600msデバウンスでは一度も色付けされない）
    const start = Date.now();
    let seenAt = null;
    while (Date.now() - start < 2500) {
      addDiv(document, '更新 ' + (Date.now() - start));
      await sleep(200);
      if (seenAt === null && marks(document).length > 0) seenAt = Date.now() - start;
    }
    assert.ok(seenAt !== null && seenAt <= 2000, `色付けまで ${seenAt}ms`);
  });

  await testAsync('content: 入力欄・編集中の本文は色付けしない', async () => {
    const { document } = await boot({
      keywords: [{ word: '至急', color: '#f00' }],
      build: (d) => {
        const ta = d.createElement('textarea');
        ta.appendChild(d.createTextNode('至急'));
        d.body.appendChild(ta);
        const editor = d.createElement('div');
        editor.contentEditable = 'true';
        addDiv(d, '下書き：至急', editor);
        d.body.appendChild(editor);
      }
    });
    assert.deepStrictEqual(marks(document), []);
  });

  await testAsync('content: オフにすると色付けを外し、元の文字に戻す', async () => {
    const page = await boot({ keywords: [{ word: '見積', color: '#0f0' }], build: (d) => addDiv(d, 'A社見積の件') });
    assert.deepStrictEqual(marks(page.document), ['見積']);
    await page.setState({ keywords: [{ word: '見積', color: '#0f0' }], enabled: false });
    assert.deepStrictEqual(marks(page.document), []);
    assert.strictEqual(page.document.body.textContent, 'A社見積の件');
    // オフの間に増えた部分も色付けしない
    addDiv(page.document, '見積追加');
    await sleep(400);
    assert.deepStrictEqual(marks(page.document), []);
  });
};
