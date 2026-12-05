/**
 * src/store.js — 状態の保存/読込と、比較リストに対する純粋なリデューサ
 *
 * 目的:
 *   比較中の地点（最大5件）・取得済みプロフィール・設定を chrome.storage.local に
 *   schemaVersion 付きの1ドキュメントとして保存する。取得済みのデータを保存するのは、
 *   画面を開き直すたびに Google を呼んで無料枠を減らさないため。
 *
 * 設計上の制約:
 *   - APIキーは状態ドキュメントに入れず、別キーで保存する（状態を書き出しても鍵が混ざらない）。
 *     chrome.storage.sync には置かない（他の端末へ同期させない）。
 *   - 未知のバージョン・壊れたデータは初期状態にフォールバックする。
 *   - リデューサは { state, result } を返し、呼び出し側がトーストを出し分けられるようにする。
 *   - chrome.storage が無い環境（Node テスト）ではメモリ実装に切り替わる。
 */
'use strict';

(function () {

const SCHEMA_VERSION = 1;
const STORAGE_KEY = 'areaDashboard.state';
const API_KEY_STORAGE_KEY = 'areaDashboard.mapsApiKey';
const MAX_AREAS = 5;
const RADIUS_CHOICES = [500, 800, 1200];
const TRAVEL_MODE_CHOICES = ['TRANSIT', 'DRIVE', 'WALK'];

function defaultSettings() {
  return {
    commuteTo: '東京駅',
    travelMode: 'TRANSIT',
    radius: 800, // 徒歩10分圏（80m/分）
    nearbyQuery: 'スーパー'
  };
}

function freshState() {
  return { schemaVersion: SCHEMA_VERSION, areas: [], profiles: {}, settings: defaultSettings() };
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function normalizeSettings(raw) {
  const s = Object.assign(defaultSettings(), isPlainObject(raw) ? raw : {});
  if (!RADIUS_CHOICES.includes(s.radius)) s.radius = defaultSettings().radius;
  if (!TRAVEL_MODE_CHOICES.includes(s.travelMode)) s.travelMode = defaultSettings().travelMode;
  s.commuteTo = typeof s.commuteTo === 'string' ? s.commuteTo.slice(0, 100) : '';
  s.nearbyQuery = typeof s.nearbyQuery === 'string' ? s.nearbyQuery.slice(0, 40) : '';
  return s;
}

function isValidArea(a) {
  return isPlainObject(a) && typeof a.id === 'string' && typeof a.title === 'string' &&
    typeof a.lat === 'number' && typeof a.lng === 'number' &&
    (a.kind === 'address' || a.kind === 'current');
}

function migrate(raw) {
  if (!isPlainObject(raw) || raw.schemaVersion !== SCHEMA_VERSION) return freshState();
  const areas = Array.isArray(raw.areas) ? raw.areas.filter(isValidArea).slice(0, MAX_AREAS) : [];
  const ids = new Set(areas.map((a) => a.id));
  const profiles = {};
  if (isPlainObject(raw.profiles)) {
    for (const [id, p] of Object.entries(raw.profiles)) if (ids.has(id) && isPlainObject(p)) profiles[id] = p;
  }
  return { schemaVersion: SCHEMA_VERSION, areas, profiles, settings: normalizeSettings(raw.settings) };
}

/** 同じ地点の判定: 現在地同士、または約50m以内。 */
function isSameArea(a, b) {
  if (a.kind === 'current' && b.kind === 'current') return true;
  const dLat = (a.lat - b.lat) * 111320;
  const dLng = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return a.kind === b.kind && Math.hypot(dLat, dLng) < 50;
}

/** 地点を追加する。result: 'added' | 'duplicate' | 'full' | 'replaced'（現在地の更新） */
function addArea(state, area) {
  const existing = state.areas.find((a) => isSameArea(a, area));
  if (existing && area.kind === 'current') {
    const areas = state.areas.map((a) => (a.id === existing.id ? { ...area, id: existing.id } : a));
    const profiles = { ...state.profiles };
    delete profiles[existing.id];
    return { state: { ...state, areas, profiles }, result: 'replaced', id: existing.id };
  }
  if (existing) return { state, result: 'duplicate', id: existing.id };
  if (state.areas.length >= MAX_AREAS) return { state, result: 'full' };
  return { state: { ...state, areas: [...state.areas, area] }, result: 'added', id: area.id };
}

function removeArea(state, id) {
  if (!state.areas.some((a) => a.id === id)) return { state, result: 'missing' };
  const profiles = { ...state.profiles };
  delete profiles[id];
  return { state: { ...state, areas: state.areas.filter((a) => a.id !== id), profiles }, result: 'removed' };
}

function clearAreas(state) {
  return { state: { ...state, areas: [], profiles: {} }, result: 'cleared' };
}

function setProfile(state, id, profile) {
  if (!state.areas.some((a) => a.id === id)) return { state, result: 'missing' };
  return { state: { ...state, profiles: { ...state.profiles, [id]: profile } }, result: 'updated' };
}

/** 設定変更。通勤先・半径などが変わると取得済みデータは古くなるので捨てる。 */
function updateSettings(state, patch) {
  const settings = normalizeSettings({ ...state.settings, ...patch });
  const changed = JSON.stringify(settings) !== JSON.stringify(state.settings);
  return { state: { ...state, settings, profiles: changed ? {} : state.profiles }, result: changed ? 'updated' : 'unchanged' };
}

function newId() {
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/* ---------- 保存先（chrome.storage.local / メモリ） ---------- */

function createBackend() {
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  if (hasChrome) {
    return {
      get: (k) => chrome.storage.local.get(k).then((r) => r[k]),
      set: (k, v) => chrome.storage.local.set({ [k]: v }),
      remove: (k) => chrome.storage.local.remove(k)
    };
  }
  const mem = new Map();
  return {
    get: async (k) => mem.get(k),
    set: async (k, v) => { mem.set(k, v); },
    remove: async (k) => { mem.delete(k); }
  };
}

function createStore(backend) {
  const be = backend || createBackend();
  let timer = null;
  let pending = null;
  return {
    load: async () => migrate(await be.get(STORAGE_KEY)),
    /** 連続操作で毎回書かないよう 300ms デバウンスする。 */
    save(state) {
      pending = state;
      if (timer) clearTimeout(timer);
      return new Promise((resolve) => {
        timer = setTimeout(async () => {
          timer = null;
          await be.set(STORAGE_KEY, pending);
          resolve();
        }, 300);
      });
    },
    getApiKey: async () => {
      const v = await be.get(API_KEY_STORAGE_KEY);
      return typeof v === 'string' ? v : '';
    },
    setApiKey: (key) => {
      const k = String(key || '').trim();
      return k ? be.set(API_KEY_STORAGE_KEY, k) : be.remove(API_KEY_STORAGE_KEY);
    }
  };
}

const api = {
  SCHEMA_VERSION,
  STORAGE_KEY,
  API_KEY_STORAGE_KEY,
  MAX_AREAS,
  RADIUS_CHOICES,
  TRAVEL_MODE_CHOICES,
  freshState,
  defaultSettings,
  migrate,
  isSameArea,
  addArea,
  removeArea,
  clearAreas,
  setProfile,
  updateSettings,
  newId,
  createStore
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.store = api;
}
})();
