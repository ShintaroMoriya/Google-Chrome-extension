/**
 * src/options.js — 設定画面（APIキーの保存・削除・接続テスト）
 *
 * 設計上の制約:
 *   - 保存済みのキーは画面に戻さない（入力欄は常に空で、「保存済み（末尾4文字）」だけ表示）。
 *   - 削除は2度押し。
 *   - 接続テストは天気を1回だけ呼ぶ（最も軽い Essentials 呼び出し）。
 */
'use strict';

(function () {

const { store: storeMod, client: clientMod } = globalThis.AD;
const storage = storeMod.createStore();
const api = clientMod.createClient();
const $ = (id) => document.getElementById(id);

async function showStatus() {
  const key = await storage.getApiKey();
  $('status').textContent = key ? `保存済み（末尾 ${key.slice(-4)}）` : 'まだ保存されていません';
}

$('key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('key-input').value.trim();
  if (!v) { $('status').textContent = 'キーが空です'; return; }
  if (/\s/.test(v) || v.length < 20) { $('status').textContent = 'キーの形が正しくないようです（空白が入っていないか確認してください）'; return; }
  await storage.setApiKey(v);
  $('key-input').value = '';
  await showStatus();
  $('status').textContent += ' ✓ 保存しました';
});

$('toggle').addEventListener('click', (e) => {
  const input = $('key-input');
  input.type = input.type === 'password' ? 'text' : 'password';
  e.currentTarget.textContent = input.type === 'password' ? '表示' : '隠す';
});

$('remove').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  if (btn.dataset.armed === '1') {
    btn.dataset.armed = '';
    btn.classList.remove('armed');
    btn.textContent = '削除';
    storage.setApiKey('').then(showStatus);
    return;
  }
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  btn.textContent = 'もう一度押すと削除';
  setTimeout(() => {
    if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.classList.remove('armed'); btn.textContent = '削除'; }
  }, 3000);
});

$('test').addEventListener('click', async () => {
  const key = await storage.getApiKey();
  if (!key) { $('test-result').textContent = '先にキーを保存してください'; return; }
  $('test-result').textContent = 'テスト中…';
  try {
    const w = await api.weather({ kind: 'address', title: '東京都千代田区丸の内1丁目' }, key);
    $('test-result').textContent = `つながりました ✓（東京駅周辺: ${[w.condition, typeof w.temperatureC === 'number' ? `${Math.round(w.temperatureC)}℃` : ''].filter(Boolean).join(' ') || '天気を取得'}）`;
  } catch (err) {
    $('test-result').textContent = `失敗: ${err.message}`;
  }
});

showStatus();
})();
