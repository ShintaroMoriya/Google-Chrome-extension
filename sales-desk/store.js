/* セールスデスク - 状態の保存/読込
   schemaVersion 付きの1ドキュメントとして永続化する。壊れたデータや
   未知のバージョンは安全側（初期状態）にフォールバックする。
   旧形式（フラットな "links" / "templates" / "memo" / "todos" キー）が
   残っている場合は1回だけ新形式へ引き継ぐ（既存ユーザーのデータを消さない）。
   「未設定（undefined）」と「ユーザーが意図的に空にした」を区別するため、
   各フィールドの既定値適用は呼び出し側（sidepanel.js）の責務とする
   （このファイルは保存されている値をそのまま運ぶだけ）。 */
'use strict';

(function () {

const SCHEMA_VERSION = 1;
const STORAGE_KEY = 'salesDesk.v1';
const LEGACY_KEYS = ['links', 'templates', 'memo', 'todos'];

function freshState() {
  return { schemaVersion: SCHEMA_VERSION, links: undefined, templates: undefined, memo: '', todos: [] };
}

/**
 * 保存済みデータを現在のスキーマに合わせて安全に読み込む。
 * @param {*} raw
 * @returns {object}
 */
function migrate(raw) {
  if (!raw || typeof raw !== 'object') return freshState();
  switch (raw.schemaVersion) {
    case SCHEMA_VERSION: {
      return {
        schemaVersion: SCHEMA_VERSION,
        links: Array.isArray(raw.links) ? raw.links : undefined,
        templates: Array.isArray(raw.templates) ? raw.templates : undefined,
        memo: typeof raw.memo === 'string' ? raw.memo : '',
        todos: Array.isArray(raw.todos) ? raw.todos : []
      };
    }
    default:
      return freshState();
  }
}

/**
 * 旧形式（フラットキー）から新形式へ変換する。
 * @param {{links?: Array, templates?: Array, memo?: string, todos?: Array}} legacy
 * @returns {object}
 */
function fromLegacy(legacy) {
  return {
    schemaVersion: SCHEMA_VERSION,
    links: Array.isArray(legacy.links) ? legacy.links : undefined,
    templates: Array.isArray(legacy.templates) ? legacy.templates : undefined,
    memo: typeof legacy.memo === 'string' ? legacy.memo : '',
    todos: Array.isArray(legacy.todos) ? legacy.todos : []
  };
}

/**
 * 保存済み状態を読み込む。新形式が無ければ旧形式からの引き継ぎを試みる。
 * @returns {Promise<object>}
 */
function load() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEY, ...LEGACY_KEYS], (result) => {
      if (result[STORAGE_KEY] !== undefined) {
        resolve(migrate(result[STORAGE_KEY]));
        return;
      }
      const hasLegacy = LEGACY_KEYS.some((k) => result[k] !== undefined);
      resolve(hasLegacy ? fromLegacy(result) : freshState());
    });
  });
}

/**
 * 保存するドキュメントの形を1か所で決める。save() と「自分が書いた変更か」の
 * 判定（sidepanel.js のエコー除け）が同じ形を使うため、純粋関数に切り出している。
 * @param {object} state
 * @returns {object}
 */
function toDoc(state) {
  return Object.assign({ schemaVersion: SCHEMA_VERSION }, state);
}

/**
 * 状態を保存する。
 * @param {object} state
 * @returns {Promise<void>}
 */
function save(state) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: toDoc(state) }, resolve);
  });
}

const ALLOWED_SCHEMES = ['http:', 'https:'];

/**
 * ランチャーに登録するURLを開ける形に整える。
 * 「mail.google.com」のようにスキームを省いて登録すると、chrome.tabs.create が
 * 拡張機能内の相対パスとして解釈し、壊れたページが開いていた。
 * スキームが無ければ https:// を補い、http/https 以外（javascript: など）は弾く。
 * @param {string} input
 * @returns {{ok: true, url: string} | {ok: false, reason: string}}
 */
function normalizeUrl(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: false, reason: 'URLを入力してください' };
  let candidate = raw;
  if (raw.startsWith('//')) {
    candidate = 'https:' + raw;
  } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    // 「javascript:」「mailto:」のような // を伴わないスキームは補完せずに弾く。
    // 「localhost:3000」「example.com:8080」はホスト名＋ポートなので補完対象。
    const m = raw.match(/^([a-z][a-z0-9+.-]*):/i);
    if (m && !/^\d/.test(raw.slice(m[0].length))) {
      return { ok: false, reason: 'http:// か https:// で始まるURLを入力してください' };
    }
    candidate = 'https://' + raw;
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch (_) {
    return { ok: false, reason: 'URLの形式が正しくありません' };
  }
  if (!ALLOWED_SCHEMES.includes(parsed.protocol)) {
    return { ok: false, reason: 'http:// か https:// で始まるURLを入力してください' };
  }
  if (!parsed.hostname) return { ok: false, reason: 'URLの形式が正しくありません' };
  return { ok: true, url: parsed.href };
}

/**
 * 別ウィンドウのサイドパネルが保存した内容を、このパネルの状態へ取り込む。
 * サイドパネルはウィンドウごとに開くため、取り込まないと古い画面のまま保存して
 * 相手の追加・チェックを上書きで消してしまう。
 * メモは「このパネルで入力中（未保存の変更あり）」のときだけ手元を優先する。
 * @param {*} remoteRaw storage に保存されていた生データ
 * @param {{memo: string}} local このパネルの現在値
 * @param {{keepLocalMemo: boolean}} opts
 * @returns {object} 取り込み後の状態（links/templates は未保存なら undefined のまま）
 */
function adoptRemote(remoteRaw, local, opts) {
  const remote = migrate(remoteRaw);
  return {
    schemaVersion: SCHEMA_VERSION,
    links: remote.links,
    templates: remote.templates,
    todos: remote.todos,
    memo: opts && opts.keepLocalMemo ? local.memo : remote.memo
  };
}

const api = { SCHEMA_VERSION, STORAGE_KEY, freshState, migrate, fromLegacy, toDoc, normalizeUrl, adoptRemote, load, save };
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.SDStore = api;
}

})();
