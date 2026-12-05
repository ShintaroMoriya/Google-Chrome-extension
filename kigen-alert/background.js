/* 期限みえるくん - バックグラウンド
   30分ごとに期限をチェックして、バッジの色・数字・通知を更新します。 */

importScripts('date.js', 'store.js', 'badge.js');
const { daysUntil, localDateKey } = KigenDate;

const CHECK_ALARM = "kigen-check";
const CHECK_PERIOD_MINUTES = 30;

async function updateBadge() {
  const { state } = await KAStore.load();
  const { text, color } = KigenBadge.badgeFor(state.tasks, (due) => daysUntil(due));
  if (color) chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
}

async function notifyIfNeeded() {
  const { state } = await KAStore.load();
  const { notified = {} } = await chrome.storage.local.get(["notified"]);
  const todayKey = localDateKey();

  for (const t of state.tasks) {
    if (t.done) continue;
    const d = daysUntil(t.due);
    // 当日と前日に1回ずつ通知（同日中の重複通知は防ぐ）
    if (d === 0 || d === 1) {
      const nKey = `${t.id}-${todayKey}`;
      if (!notified[nKey]) {
        chrome.notifications.create(nKey, {
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: d === 0 ? "⚠️ 今日が期限です" : "🔔 明日が期限です",
          message: t.title,
          priority: 2
        });
        notified[nKey] = true;
      }
    }
  }

  // 古い通知記録を掃除（当日分以外は捨てる）
  const cleaned = {};
  for (const key of Object.keys(notified)) {
    if (key.endsWith(todayKey)) cleaned[key] = true;
  }
  await chrome.storage.local.set({ notified: cleaned });
}

async function runCheck() {
  await updateBadge();
  await notifyIfNeeded();
}

// 30分ごとのチェック用アラームを、無ければ作る。
// アラームはブラウザの再起動や拡張の更新で消えることがある（Chromeの仕様で保証されない）。
// 以前は onInstalled でしか作っていなかったため、再起動後にバッジと通知が
// 更新されなくなることがあった。サービスワーカーが起きるたびに確認する。
async function ensureAlarm() {
  const existing = await chrome.alarms.get(CHECK_ALARM);
  if (!existing) {
    await chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_PERIOD_MINUTES });
  }
}

// インストール時・起動時・30分ごと
chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  runCheck();
});
chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  runCheck();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM) runCheck();
});
ensureAlarm();

// 通知をクリックしたら一覧（ポップアップ）を開き、通知は閉じる。
// 以前はクリックしても何も起きなかった。openPopup が使えない環境では閉じるだけ。
chrome.notifications.onClicked.addListener((notificationId) => {
  chrome.notifications.clear(notificationId);
  if (chrome.action.openPopup) {
    chrome.action.openPopup().catch(() => {});
  }
});

// ポップアップでタスクが変わったら即反映
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[KAStore.STORAGE_KEY]) updateBadge();
});
