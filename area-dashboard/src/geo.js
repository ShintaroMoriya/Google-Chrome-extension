/**
 * src/geo.js — 住所→座標の確定と、距離計算などの純粋関数
 *
 * 目的:
 *   住所文字列や現在地を「比較できる1地点」に確定する。住所検索には
 *   国土地理院の住所検索API（無料・キー不要・日本の住所に強い）を使う。
 *
 * 設計上の制約:
 *   - 通信はしない。レスポンスの解釈と計算だけを持ち、Nodeからテストできる形にする。
 *   - 確定できない値は作らない。候補が無ければ null を返し、呼び出し側でエラーを出す。
 *   - 「徒歩◯分」は不動産の表示規約と同じ 80m=1分（端数切り上げ）で換算する。
 *     ただしここで使うのは直線距離なので、実際の道のりより短めに出る（確度 medium）。
 */
'use strict';

(function () {

const WALK_METERS_PER_MIN = 80;

/** 2点間の直線距離（メートル）。ハバーサイン式。 */
function distanceMeters(a, b) {
  const R = 6371008.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** 距離（m）→ 徒歩分（80m/分・切り上げ）。 */
function walkMinutes(meters) {
  if (typeof meters !== 'number' || !isFinite(meters) || meters < 0) return null;
  return Math.max(1, Math.ceil(meters / WALK_METERS_PER_MIN));
}

function isValidLatLng(p) {
  return !!p && typeof p.lat === 'number' && typeof p.lng === 'number' &&
    isFinite(p.lat) && isFinite(p.lng) &&
    p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180;
}

/** 表記ゆれを吸収して比較するための正規化（全角英数・空白・ハイフン類）。 */
function normalizeAddress(s) {
  return String(s || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\s　]+/g, '')
    .replace(/[‐‑‒–—―−ー－]/g, '-')
    .replace(/丁目/g, '-')
    .trim();
}

/**
 * 国土地理院 AddressSearch のレスポンスから1地点を選ぶ。
 * 返り値: { lat, lng, title, confidence } または null
 *   high   … 候補の title が入力を（正規化後に）含む、または入力が title を含む
 *   medium … 候補はあるが一致が弱い（先頭候補を採用）
 */
function pickGsiResult(query, raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const q = normalizeAddress(query);
  const valid = raw.filter((f) => f && f.geometry && Array.isArray(f.geometry.coordinates) &&
    f.properties && typeof f.properties.title === 'string');
  if (valid.length === 0) return null;
  const toPoint = (f, confidence) => {
    const [lng, lat] = f.geometry.coordinates.map(Number);
    const p = { lat, lng, title: f.properties.title, confidence };
    return isValidLatLng(p) ? p : null;
  };
  const strong = valid.find((f) => {
    const t = normalizeAddress(f.properties.title);
    return t && (t.includes(q) || q.includes(t));
  });
  if (strong) return toPoint(strong, 'high');
  return toPoint(valid[0], 'medium');
}

/** 国土地理院 LonLatToAddress のレスポンスから「◯◯付近」のラベルを作る。 */
function labelFromReverse(raw) {
  const r = raw && raw.results;
  if (!r || typeof r.lv01Nm !== 'string' || !r.lv01Nm || r.lv01Nm === '－') return null;
  return r.lv01Nm;
}

/** 表示用: 1234 → "1.2km"、640 → "640m" */
function formatDistance(m) {
  if (typeof m !== 'number' || !isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m / 10) * 10}m`;
  return `${(m / 1000).toFixed(1)}km`;
}

/** 座標を Google 側に住所文字列として渡すときの表記（小数5桁≒1m）。 */
function latLngText(p) {
  return `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
}

const api = {
  WALK_METERS_PER_MIN,
  distanceMeters,
  walkMinutes,
  isValidLatLng,
  normalizeAddress,
  pickGsiResult,
  labelFromReverse,
  formatDistance,
  latLngText
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.geo = api;
}
})();
