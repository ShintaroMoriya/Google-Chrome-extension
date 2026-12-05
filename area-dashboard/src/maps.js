/**
 * src/maps.js — Google Maps「Maps Experience agent tools」（REST）の要求組み立てと応答の解釈
 *
 * 目的:
 *   AIエージェント向けに公開された Maps のツール群（searchText / lookupWeather /
 *   computeRoutes）を、拡張機能の画面から直接呼ぶ。MCPではなくRESTを使うのは、
 *   拡張機能は自分でUIを持ち、どのツールを呼ぶかをコードで決められるため。
 *
 * 設計上の制約:
 *   - 通信はしない（client.js が fetch する）。ここは「どう頼むか」と「どう読むか」だけ。
 *   - 料金区分を上げない: searchText の pageSize は 5 以下（6以上は Pro 課金）、
 *     includeExtendedDetails は使わない、経路は交通状況を考慮しない（Pro回避）、
 *     天気は WEATHER と AIR_QUALITY だけ（POLLEN は Pro）。すべて Essentials 枠に収める。
 *   - 位置は住所文字列で渡す（座標の項目名は公式例で未確認のため。座標は "lat,lng" 文字列で渡す）。
 *   - 出典（attribution）は Google の規約上、内容の直後に表示する必要があるので必ず拾って返す。
 *   - AIまとめ（summary）は文字列のまま innerHTML に入れない。トークンに分解して返し、
 *     画面側で textContent として描画する（外部文字列からのXSSを構造で防ぐ）。
 */
'use strict';

(function () {

const BASE_URL = 'https://mapstools.googleapis.com/v1';
const MAX_ESSENTIALS_PAGE_SIZE = 5;

function headers(apiKey) {
  return { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey };
}

/** 周辺検索（AIまとめ付き）の要求。 */
function buildSearchText(textQuery, pageSize) {
  const size = Math.min(MAX_ESSENTIALS_PAGE_SIZE, Math.max(1, Number(pageSize) || MAX_ESSENTIALS_PAGE_SIZE));
  return {
    url: `${BASE_URL}:searchText`,
    body: { textQuery: String(textQuery), languageCode: 'ja', regionCode: 'JP', pageSize: size }
  };
}

/** 現在の天気＋大気質の要求。 */
function buildLookupWeather(address) {
  return {
    url: `${BASE_URL}:lookupWeather`,
    body: {
      location: { address: String(address) },
      capabilities: ['WEATHER', 'AIR_QUALITY'],
      weatherOptions: { unitsSystem: 'METRIC' },
      languageCode: 'ja'
    }
  };
}

const TRAVEL_MODES = ['TRANSIT', 'DRIVE', 'WALK', 'BICYCLE'];

/** 通勤時間の要求（交通状況を考慮しない＝Essentials）。 */
function buildComputeRoutes(originAddress, destinationAddress, travelMode) {
  const mode = TRAVEL_MODES.includes(travelMode) ? travelMode : 'TRANSIT';
  return {
    url: `${BASE_URL}:computeRoutes`,
    body: {
      origin: { address: String(originAddress) },
      destination: { address: String(destinationAddress) },
      travelMode: mode
    }
  };
}

function isHttpsUrl(u) {
  return typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
}

/** 出典 {title, url} を重複なしで集める。 */
function collectAttributions(list) {
  const out = [];
  const seen = new Set();
  for (const a of list) {
    if (!a || typeof a.title !== 'string' || !a.title) continue;
    const url = isHttpsUrl(a.url) ? a.url : null;
    const key = `${a.title}|${url || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: a.title, url });
  }
  return out;
}

/**
 * AIまとめ文字列をトークンに分解する。
 *   **太字** → { type: 'bold', text }
 *   [0]      → { type: 'cite', index: 0 }
 *   それ以外 → { type: 'text', text }
 */
function tokenizeSummary(summary) {
  const s = typeof summary === 'string' ? summary : '';
  const tokens = [];
  const re = /\*\*([^*]+)\*\*|\[(\d{1,2})\]/g;
  let last = 0;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', text: s.slice(last, m.index) });
    if (m[1] !== undefined) tokens.push({ type: 'bold', text: m[1] });
    else tokens.push({ type: 'cite', index: Number(m[2]) });
    last = re.lastIndex;
  }
  if (last < s.length) tokens.push({ type: 'text', text: s.slice(last) });
  return tokens;
}

function parseSearchText(raw) {
  const places = Array.isArray(raw && raw.places) ? raw.places : [];
  return {
    summary: typeof (raw && raw.summary) === 'string' ? raw.summary : '',
    tokens: tokenizeSummary(raw && raw.summary),
    places: places.map((p) => ({
      id: p && typeof p.id === 'string' ? p.id : null,
      placeUrl: p && p.googleMapsLinks && isHttpsUrl(p.googleMapsLinks.placeUrl) ? p.googleMapsLinks.placeUrl : null,
      lat: p && p.location && typeof p.location.latitude === 'number' ? p.location.latitude : null,
      lng: p && p.location && typeof p.location.longitude === 'number' ? p.location.longitude : null
    })),
    attributions: collectAttributions(places.map((p) => p && p.attribution))
  };
}

/** "1234s" / "1234.5s" → 秒 */
function parseDurationSeconds(d) {
  if (typeof d === 'number' && isFinite(d)) return d;
  if (typeof d !== 'string') return null;
  const m = /^(\d+(?:\.\d+)?)s$/.exec(d.trim());
  return m ? Number(m[1]) : null;
}

function parseComputeRoutes(raw) {
  const routes = Array.isArray(raw && raw.routes) ? raw.routes : [];
  const best = routes
    .map((r) => ({ seconds: parseDurationSeconds(r && r.duration), meters: r && typeof r.distanceMeters === 'number' ? r.distanceMeters : null }))
    .filter((r) => r.seconds !== null)
    .sort((a, b) => a.seconds - b.seconds)[0];
  return {
    minutes: best ? Math.round(best.seconds / 60) : null,
    meters: best ? best.meters : null,
    attributions: collectAttributions(routes.map((r) => r && r.attribution))
  };
}

function pickAqi(airQuality) {
  const hours = Array.isArray(airQuality && airQuality.hourlyResults) ? airQuality.hourlyResults : [];
  const first = hours[0];
  const idx = Array.isArray(first && first.indexes) ? first.indexes : [];
  const chosen = idx.find((i) => i && /universal/i.test(i.displayName || '')) || idx[0];
  if (!chosen || typeof chosen.value !== 'number') return null;
  return {
    value: chosen.value,
    name: typeof chosen.displayName === 'string' ? chosen.displayName : 'AQI',
    category: typeof chosen.category === 'string' ? chosen.category : '',
    universal: /universal/i.test(chosen.displayName || '')
  };
}

function parseLookupWeather(raw) {
  const w = (raw && raw.weather) || raw || {};
  const temp = w.temperature && typeof w.temperature.degrees === 'number' ? w.temperature.degrees : null;
  const cond = w.weatherCondition && w.weatherCondition.description &&
    typeof w.weatherCondition.description.text === 'string' ? w.weatherCondition.description.text : null;
  return {
    temperatureC: temp,
    condition: cond,
    humidity: typeof w.relativeHumidity === 'number' ? w.relativeHumidity : null,
    aqi: pickAqi(raw && raw.airQuality),
    attributions: collectAttributions([
      raw && raw.attribution,
      w && w.attribution,
      raw && raw.airQuality && raw.airQuality.attribution
    ])
  };
}

/** API エラー応答を人が読める日本語にする。 */
function describeError(status, raw) {
  const msg = raw && raw.error && typeof raw.error.message === 'string' ? raw.error.message : '';
  if (status === 400 && /API key/i.test(msg)) return 'APIキーが正しくありません。設定画面で確認してください。';
  if (status === 403) return 'このAPIキーでは Maps のエージェント向けツールが使えません（API未有効化か、キーの制限）。';
  if (status === 429) return '呼び出し回数の上限に達しました。時間をおいて試してください。';
  if (status >= 500) return 'Google 側で一時的なエラーが起きました。';
  return msg ? `Google Maps: ${msg}` : `Google Maps の呼び出しに失敗しました（${status}）。`;
}

const api = {
  BASE_URL,
  MAX_ESSENTIALS_PAGE_SIZE,
  TRAVEL_MODES,
  headers,
  buildSearchText,
  buildLookupWeather,
  buildComputeRoutes,
  tokenizeSummary,
  collectAttributions,
  parseSearchText,
  parseDurationSeconds,
  parseComputeRoutes,
  parseLookupWeather,
  describeError,
  isHttpsUrl
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.maps = api;
}
})();
