/* 期限みえるくん - バッジ表示の判定（background.js から使う。Nodeでテスト可能な純粋関数）
   未完了タスクの危険度からバッジの色と数字を決める。
   赤：今日が期限 or 超過 / 黄：3日以内 / 緑：余裕あり / 未完了なし：非表示 */
'use strict';

(function () {

const COLORS = { red: '#D7263D', yellow: '#E8A100', green: '#1F7A4D' };

/**
 * @param {Array<{due: string, done?: boolean}>} tasks
 * @param {(due: string) => number} daysUntil 今日からの日数差（0=今日、マイナス=超過）
 * @returns {{text: string, color: string|null}}
 */
function badgeFor(tasks, daysUntil) {
  const open = (tasks || []).filter((t) => t && !t.done);
  const overdueOrToday = open.filter((t) => daysUntil(t.due) <= 0);
  if (overdueOrToday.length > 0) return { text: String(overdueOrToday.length), color: COLORS.red };
  const soon = open.filter((t) => {
    const d = daysUntil(t.due);
    return d > 0 && d <= 3;
  });
  if (soon.length > 0) return { text: String(soon.length), color: COLORS.yellow };
  if (open.length > 0) return { text: String(open.length), color: COLORS.green };
  return { text: '', color: null };
}

const api = { COLORS, badgeFor };
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.KigenBadge = api;
}

})();
