/**
 * src/client.js — 通信の窓口（国土地理院・OpenPOI・Google Maps）
 *
 * 目的:
 *   1地点の「地域プロフィール」を集める。各データ源は独立に成功/失敗し、
 *   1つが落ちても他の項目は表示できるようにする（Promise.allSettled）。
 *
 * 設計上の制約:
 *   - fetch は引数で受け取る（テストでは偽の fetch を渡し、通信なしで流れを検証する）。
 *   - APIキーはここで保持しない。呼び出しのたびに渡す（保存場所は store.js が持つ）。
 *   - APIキーが無いときは Google の項目を「未設定」として飛ばす。無料のデータ源だけでも動く。
 *   - Google の呼び出しは1地点につき最大3回（周辺まとめ・天気・通勤）。すべて Essentials 区分。
 */
'use strict';

(function () {

const isNode = typeof module !== 'undefined' && module.exports;
const geo = isNode ? require('./geo.js') : globalThis.AD.geo;
const maps = isNode ? require('./maps.js') : globalThis.AD.maps;
const poi = isNode ? require('./poi.js') : globalThis.AD.poi;

const GSI_SEARCH = 'https://msearch.gsi.go.jp/address-search/AddressSearch';
const GSI_REVERSE = 'https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress';
const GSI_ATTRIBUTION = { title: '国土地理院', url: 'https://maps.gsi.go.jp/development/ichiran.html' };

class UserFacingError extends Error {}

function createClient(fetchImpl) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));

  async function getJson(url) {
    let res;
    try {
      res = await doFetch(url, { method: 'GET' });
    } catch (_e) {
      throw new UserFacingError('通信できませんでした。ネットワークを確認してください。');
    }
    if (!res.ok) throw new UserFacingError(`データの取得に失敗しました（${res.status}）。`);
    return res.json();
  }

  async function postMaps(req, apiKey) {
    let res;
    try {
      res = await doFetch(req.url, { method: 'POST', headers: maps.headers(apiKey), body: JSON.stringify(req.body) });
    } catch (_e) {
      throw new UserFacingError('Google Maps に接続できませんでした。');
    }
    let json = null;
    try { json = await res.json(); } catch (_e) { json = null; }
    if (!res.ok) throw new UserFacingError(maps.describeError(res.status, json));
    return json || {};
  }

  /** 住所・地名 → 地点。見つからなければ UserFacingError。 */
  async function geocode(query) {
    const q = String(query || '').trim();
    if (!q) throw new UserFacingError('住所か市区町村名を入れてください。');
    const raw = await getJson(`${GSI_SEARCH}?q=${encodeURIComponent(q)}`);
    const hit = geo.pickGsiResult(q, raw);
    if (!hit) throw new UserFacingError(`「${q}」の場所が見つかりませんでした。番地を省くか、市区町村から入れてみてください。`);
    return hit;
  }

  /** 座標 → 「◯◯付近」。失敗しても null を返すだけ（ラベルは任意）。 */
  async function reverseLabel(p) {
    try {
      const raw = await getJson(`${GSI_REVERSE}?lat=${p.lat.toFixed(6)}&lon=${p.lng.toFixed(6)}`);
      return geo.labelFromReverse(raw);
    } catch (_e) {
      return null;
    }
  }

  async function facilities(center, radius) {
    const first = poi.normalizeResults(await getJson(poi.searchUrl({ center, radius })));
    if (first.length < poi.PAGE_LIMIT) return poi.countByGroup(center, radius, first, false);
    // 200件に達した: 4分割で取り直す
    const pages = await Promise.all(
      poi.quadrantBboxes(center, radius).map((bbox) => getJson(poi.searchUrl({ bbox })))
    );
    const items = pages.map(poi.normalizeResults);
    const truncated = items.some((list) => list.length >= poi.PAGE_LIMIT);
    return poi.countByGroup(center, radius, items.flat(), truncated);
  }

  async function station(center) {
    const raw = await getJson(poi.searchUrl({ q: '駅', center, radius: 3000, limit: 100 }));
    const s = poi.nearestStation(center, raw);
    if (!s) throw new UserFacingError('3km以内に駅が見つかりませんでした。');
    return s;
  }

  async function nearby(area, query, apiKey) {
    const text = `${placeText(area)} 周辺の${query}`;
    return maps.parseSearchText(await postMaps(maps.buildSearchText(text, 5), apiKey));
  }

  async function weather(area, apiKey) {
    return maps.parseLookupWeather(await postMaps(maps.buildLookupWeather(placeText(area)), apiKey));
  }

  async function commute(area, destination, mode, apiKey) {
    const r = maps.parseComputeRoutes(await postMaps(maps.buildComputeRoutes(placeText(area), destination, mode), apiKey));
    if (r.minutes === null) throw new UserFacingError(`「${destination}」までの経路が見つかりませんでした。`);
    return r;
  }

  /**
   * 1地点の全項目を集める。返り値の各項目は
   *   { status: 'ok', data } | { status: 'error', error } | { status: 'skipped', reason }
   */
  async function profile(area, settings, apiKey) {
    const center = { lat: area.lat, lng: area.lng };
    const hasKey = typeof apiKey === 'string' && apiKey.trim() !== '';
    const skip = () => Promise.resolve({ skipped: 'APIキー未設定' });
    const jobs = {
      station: station(center),
      facilities: facilities(center, settings.radius),
      nearby: hasKey && settings.nearbyQuery ? nearby(area, settings.nearbyQuery, apiKey) : skip(),
      weather: hasKey ? weather(area, apiKey) : skip(),
      commute: hasKey && settings.commuteTo ? commute(area, settings.commuteTo, settings.travelMode, apiKey) : skip()
    };
    const keys = Object.keys(jobs);
    const settled = await Promise.allSettled(keys.map((k) => jobs[k]));
    const out = { fetchedAt: new Date().toISOString(), settingsUsed: { ...settings } };
    keys.forEach((k, i) => {
      const s = settled[i];
      if (s.status === 'fulfilled' && s.value && s.value.skipped) out[k] = { status: 'skipped', reason: s.value.skipped };
      else if (s.status === 'fulfilled') out[k] = { status: 'ok', data: s.value };
      else out[k] = { status: 'error', error: s.reason instanceof UserFacingError ? s.reason.message : '取得中に想定外のエラーが起きました。' };
    });
    return out;
  }

  return { geocode, reverseLabel, facilities, station, nearby, weather, commute, profile };
}

/** Google に渡す地点の文字列。住所が確定していれば住所、現在地は座標文字列。 */
function placeText(area) {
  return area.kind === 'current' ? geo.latLngText(area) : area.title;
}

const api = { createClient, placeText, UserFacingError, GSI_ATTRIBUTION };

if (isNode) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.client = api;
}
})();
