/* キーワード・ハイライター - 文字列の分割（content.js から使う。Nodeでテスト可能な純粋関数）
   テキストを「キーワードに当たった部分」と「それ以外」に分ける。
   同じ位置から複数のキーワードが当たるときは長いほうを優先する
   （「期限」と「期限切れ」を両方登録したとき、「期限切れ」全体を色付けする）。 */
'use strict';

(function () {

/**
 * @param {string} text
 * @param {Array<{word: string}>} keywords
 * @returns {boolean} どれか1つでも含むか
 */
function containsAny(text, keywords) {
  if (!text) return false;
  for (const kw of keywords) {
    if (kw && kw.word && text.includes(kw.word)) return true;
  }
  return false;
}

/**
 * @param {string} text
 * @param {Array<{word: string, color: string}>} keywords
 * @returns {Array<{text: string, kw: object|null}>} 元の順に並んだ断片。kw があれば色付け対象
 */
function splitByKeywords(text, keywords) {
  const segments = [];
  const usable = (keywords || []).filter((kw) => kw && kw.word);
  let cursor = 0;
  while (cursor < text.length) {
    let best = null;
    for (const kw of usable) {
      const idx = text.indexOf(kw.word, cursor);
      if (idx === -1) continue;
      if (best === null || idx < best.idx || (idx === best.idx && kw.word.length > best.kw.word.length)) {
        best = { idx, kw };
      }
    }
    if (!best) {
      segments.push({ text: text.slice(cursor), kw: null });
      break;
    }
    if (best.idx > cursor) segments.push({ text: text.slice(cursor, best.idx), kw: null });
    segments.push({ text: best.kw.word, kw: best.kw });
    cursor = best.idx + best.kw.word.length;
  }
  return segments;
}

const api = { containsAny, splitByKeywords };
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.KHMatch = api;
}

})();
