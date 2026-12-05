/**
 * background.js — アイコンクリックと右クリックメニューだけを扱う薄い層
 *
 * - アイコンを押す → ダッシュボードのタブを開く（既に開いていればそこへ移動）
 * - Webページ上の文字を選んで右クリック →「地域ダッシュボードで見る」→ その住所を追加
 *
 * 閲覧中のページには一切スクリプトを注入しない。選択文字列は Chrome が渡す
 * selectionText だけを使う（ページのDOMを読まない）。
 */
'use strict';

const DASHBOARD = chrome.runtime.getURL('dashboard.html');
const MENU_ID = 'area-dashboard-add';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: '地域ダッシュボードで見る:「%s」',
    contexts: ['selection']
  });
});

async function openDashboard(addQuery) {
  const url = addQuery ? `${DASHBOARD}?add=${encodeURIComponent(addQuery)}` : DASHBOARD;
  // 自分の拡張ページは runtime.getContexts で探せる（tabs 権限が要らない。Chrome 116+）
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  const existing = contexts.find((c) => c.documentUrl && c.documentUrl.startsWith(DASHBOARD) && c.tabId >= 0);
  if (existing) {
    await chrome.tabs.update(existing.tabId, addQuery ? { url, active: true } : { active: true });
    if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

chrome.action.onClicked.addListener(() => { openDashboard(null); });

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID) return;
  const text = String(info.selectionText || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (text) openDashboard(text);
});
