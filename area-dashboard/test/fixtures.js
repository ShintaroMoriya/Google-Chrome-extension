/**
 * test/fixtures.js — 公式ドキュメント・実際の応答の形に合わせた偽の応答
 *
 * GSI の2件は実際の応答（2026-12-06取得）をそのまま使う。Google と OpenPOI は
 * 公式リファレンスに載っているフィールド名で組み立てた架空の値。
 */
'use strict';

const gsiSearch = [{ geometry: { coordinates: [139.585831, 35.584839], type: 'Point' }, type: 'Feature', properties: { addressCode: '', title: '神奈川県川崎市宮前区宮前平' } }];
const gsiReverse = { results: { muniCd: '14136', lv01Nm: '宮前平二丁目' } };

function poiItem(name, category, lat, lng) {
  return { name, name_kana: '', prefecture: '神奈川県', city: '川崎市宮前区', address: '', category, business_type: category, lat, lng, level: '', source: 'overture', licenses: ['CDLA-Permissive-2.0'], attributions: ['Overture Maps Foundation, overturemaps.org'] };
}

const center = { lat: 35.584839, lng: 139.585831 };

const poiNearby = {
  count: 6, scope: 'place', results: [
    poiItem('スーパーA', 'grocery', 35.5852, 139.5862),
    poiItem('スーパーB', 'grocery', 35.5835, 139.5845),
    poiItem('コンビニC', 'convenience_store', 35.5849, 139.5859),
    poiItem('クリニックD', 'medical', 35.5860, 139.5870),
    poiItem('遠いスーパー', 'grocery', 35.6100, 139.6100), // 半径外
    poiItem('座標なし', 'grocery', '', '')
  ]
};

const poiStations = {
  count: 3, scope: 'place', results: [
    poiItem('宮前平駅', 'station', 35.5856, 139.5815),
    poiItem('鷺沼駅', 'station', 35.5790, 139.5730),
    poiItem('駅前ラーメン', 'restaurant', 35.5850, 139.5858)
  ]
};

const mapsSearch = {
  summary: '周辺には **スーパーA** [0] (4.1★ (320) · 宮前平) や **スーパーB** [1] があります。',
  contentToken: 'xyz',
  places: [
    { place: 'places/AAA', id: 'AAA', location: { latitude: 35.5852, longitude: 139.5862 }, googleMapsLinks: { placeUrl: 'https://maps.google.com/?cid=1' }, attribution: { title: 'Google Maps', url: 'https://maps.google.com/?cid=1' } },
    { place: 'places/BBB', id: 'BBB', location: { latitude: 35.5835, longitude: 139.5845 }, googleMapsLinks: { placeUrl: 'javascript:alert(1)' }, attribution: { title: 'Google Maps', url: 'https://maps.google.com/?cid=1' } }
  ]
};

const mapsWeather = {
  timeZone: 'Asia/Tokyo',
  weather: {
    dateTime: '2026-12-05T16:00:00Z',
    temperature: { unit: 'CELSIUS', degrees: 9.6 },
    weatherCondition: { iconBaseUri: 'https://maps.gstatic.com/weather/v1/sunny', description: { text: '晴れ', languageCode: 'ja' }, type: 'CLEAR' },
    relativeHumidity: 55,
    attribution: { title: 'Google Maps Weather', url: 'https://www.google.com/maps' }
  },
  airQuality: {
    hourlyResults: [{ dateTime: '2026-12-05T16:00:00Z', indexes: [
      { displayName: 'Universal AQI', value: 78, valueDisplay: '78', category: 'Good air quality', dominantPollutant: 'pm25' },
      { displayName: 'JP AQI', value: 30, category: '良い' }
    ] }],
    attribution: { title: 'Google Maps Air Quality' }
  }
};

const mapsRoutes = {
  routes: [
    { distanceMeters: 21000, duration: '2820s', attribution: { title: 'Google Maps', url: 'https://maps.google.com/' } },
    { distanceMeters: 23000, duration: '2400s', attribution: { title: 'Google Maps', url: 'https://maps.google.com/' } }
  ]
};

module.exports = { gsiSearch, gsiReverse, poiNearby, poiStations, center, poiItem, mapsSearch, mapsWeather, mapsRoutes };
