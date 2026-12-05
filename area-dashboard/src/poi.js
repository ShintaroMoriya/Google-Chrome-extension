/**
 * src/poi.js — OpenPOI API（日本全国の施設データ・無料・キー不要）の要求組み立てと集計
 *
 * 目的:
 *   「徒歩圏にスーパー・コンビニ・医療機関・学校がどれだけあるか」「最寄り駅はどこか」
 *   を件数と距離で出す。Google の検索は1回5件までなので、件数の比較は OpenPOI で行う。
 *
 * 設計上の制約:
 *   - 1回の検索は最大200件・ページングなし。200件に達したら範囲を4分割して取り直し、
 *     それでも溢れたら「◯件以上」として確度 low にする（数を作り出さない）。
 *   - 座標は API に「lng,lat」（経度が先）で渡す。逆だと400になる。
 *   - OpenPOI のカテゴリは約半数が unknown で、閉業施設も残る。件数は目安として扱う。
 *   - 通信はしない（client.js が fetch する）。
 */
'use strict';

(function () {

const geo = (typeof module !== 'undefined' && module.exports)
  ? require('./geo.js')
  : globalThis.AD.geo;

const BASE_URL = 'https://api.openpoiapi.com/v1/search';
const PAGE_LIMIT = 200;
const ATTRIBUTION = { title: 'OpenPOI API', url: 'https://openpoiapi.com/attribution.html' };

/** 比較に使うカテゴリ（表示名と OpenPOI の category 値）。 */
const GROUPS = [
  { key: 'grocery', label: 'スーパー・食料品', categories: ['grocery'] },
  { key: 'convenience', label: 'コンビニ', categories: ['convenience_store'] },
  { key: 'medical', label: '医療機関', categories: ['medical'] },
  { key: 'education', label: '教育施設', categories: ['education'] },
  { key: 'food', label: '飲食店', categories: ['restaurant', 'cafe', 'fast_food', 'bakery', 'bar_izakaya'] },
  { key: 'public', label: '公共施設', categories: ['public_facility'] }
];

function centerParam(p) {
  return `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;
}

function searchUrl({ q, center, radius, bbox, limit }) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (bbox) params.set('bbox', bbox.map((n) => n.toFixed(6)).join(','));
  else if (center) {
    params.set('center', centerParam(center));
    params.set('radius', String(Math.round(radius)));
  }
  params.set('limit', String(limit || PAGE_LIMIT));
  return `${BASE_URL}?${params.toString()}`;
}

/** 円を4つの bbox に分割する（[minLng,minLat,maxLng,maxLat]）。 */
function quadrantBboxes(center, radius) {
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.cos((center.lat * Math.PI) / 180));
  const { lat, lng } = center;
  return [
    [lng - dLng, lat, lng, lat + dLat],
    [lng, lat, lng + dLng, lat + dLat],
    [lng - dLng, lat - dLat, lng, lat],
    [lng, lat - dLat, lng + dLng, lat]
  ];
}

function toNumber(v) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v !== '' ? Number(v) : NaN);
  return isFinite(n) ? n : null;
}

/** API 応答の results を、座標のある施設だけに整える。 */
function normalizeResults(raw) {
  const list = Array.isArray(raw && raw.results) ? raw.results : [];
  return list
    .map((r) => ({
      name: r && typeof r.name === 'string' ? r.name : '',
      category: r && typeof r.category === 'string' ? r.category : 'unknown',
      lat: toNumber(r && r.lat),
      lng: toNumber(r && r.lng)
    }))
    .filter((r) => r.lat !== null && r.lng !== null);
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((r) => {
    const k = `${r.name}|${r.lat.toFixed(5)}|${r.lng.toFixed(5)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * 施設一覧（複数ページを合わせたもの）を半径内でカテゴリ別に数える。
 * truncated=true のときは「少なくともこの件数」と解釈する。
 */
function countByGroup(center, radius, items, truncated) {
  const inside = dedupe(items).filter((r) => geo.distanceMeters(center, r) <= radius);
  const counts = {};
  for (const g of GROUPS) {
    counts[g.key] = inside.filter((r) => g.categories.includes(r.category)).length;
  }
  return {
    radius,
    total: inside.length,
    counts,
    truncated: !!truncated,
    confidence: truncated ? 'low' : 'medium'
  };
}

/** 駅検索の結果から最寄り駅を選ぶ。 */
function nearestStation(center, raw) {
  const stations = normalizeResults(raw).filter((r) => r.category === 'station' && r.name);
  if (stations.length === 0) return null;
  const withDist = stations
    .map((s) => ({ name: s.name, meters: geo.distanceMeters(center, s) }))
    .sort((a, b) => a.meters - b.meters);
  const best = withDist[0];
  return {
    name: best.name,
    meters: Math.round(best.meters),
    walkMinutes: geo.walkMinutes(best.meters),
    confidence: 'medium' // 直線距離。出口位置や道のりは考慮しない。
  };
}

const api = {
  BASE_URL,
  PAGE_LIMIT,
  ATTRIBUTION,
  GROUPS,
  searchUrl,
  quadrantBboxes,
  normalizeResults,
  countByGroup,
  nearestStation
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.poi = api;
}
})();
