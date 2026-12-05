/**
 * src/compare.js — 比較表の組み立て（行の定義・最良値の判定・TSV書き出し）
 *
 * 目的:
 *   地点ごとのプロフィールを「行=項目・列=地点」の表にする。画面表示とコピー（TSV）は
 *   必ずこのファイルの同じ関数から作る（表示とコピーで中身がずれないように）。
 *
 * 設計上の制約:
 *   - 値が取れなかったセルは「—」と理由にし、推測で埋めない。
 *   - 「最良」は数値が2つ以上そろった行だけで判定する。天気のように良し悪しを
 *     決められない行は判定しない。
 *   - 各セルは確度（high/medium/low）を持ち、low のセルには画面で「要確認」を付ける。
 */
'use strict';

(function () {

const isNode = typeof module !== 'undefined' && module.exports;
const geo = isNode ? require('./geo.js') : globalThis.AD.geo;
const poi = isNode ? require('./poi.js') : globalThis.AD.poi;

const MODE_LABEL = { TRANSIT: '公共交通', DRIVE: '車', WALK: '徒歩', BICYCLE: '自転車' };

function areaLabel(area) {
  if (area.kind === 'current') return area.title && area.title !== '現在地' ? `現在地（${area.title}付近）` : '現在地';
  return area.title;
}

function empty(section) {
  if (!section) return { value: null, text: '未取得', confidence: null, note: '再取得してください' };
  if (section.status === 'skipped') return { value: null, text: '—', confidence: null, note: section.reason };
  if (section.status === 'error') return { value: null, text: '—', confidence: null, note: section.error };
  return null;
}

function rowDefs(settings) {
  const rows = [
    {
      key: 'station', label: '最寄り駅（直線・徒歩換算）', source: 'OpenPOI', better: 'min',
      cell: (p) => empty(p && p.station) || (() => {
        const s = p.station.data;
        return {
          value: s.meters,
          text: `${s.name} ${geo.formatDistance(s.meters)}（徒歩${s.walkMinutes}分）`,
          confidence: s.confidence,
          note: '80m=1分で換算した直線距離。実際の道のりはこれより長い'
        };
      })()
    },
    {
      key: 'commute',
      label: `${settings.commuteTo || '通勤先'}まで（${MODE_LABEL[settings.travelMode] || settings.travelMode}）`,
      source: 'Google Maps', better: 'min',
      cell: (p) => empty(p && p.commute) || {
        value: p.commute.data.minutes,
        text: `${p.commute.data.minutes}分`,
        confidence: 'high',
        note: '交通状況を考慮しない標準所要時間'
      }
    }
  ];
  for (const g of poi.GROUPS) {
    rows.push({
      key: `fac_${g.key}`,
      label: `${g.label}（半径${settings.radius}m）`,
      source: 'OpenPOI', better: 'max',
      cell: (p) => empty(p && p.facilities) || (() => {
        const f = p.facilities.data;
        const n = f.counts[g.key];
        return {
          value: typeof n === 'number' ? n : null,
          text: f.truncated ? `${n}件以上` : `${n}件`,
          confidence: f.confidence,
          note: f.truncated ? '施設が多く全件を取り切れていない' : 'オープンデータの件数。閉業・未分類を含みうる目安'
        };
      })()
    });
  }
  rows.push(
    {
      key: 'weather', label: '天気（取得時点）', source: 'Google Maps', better: null,
      cell: (p) => empty(p && p.weather) || (() => {
        const w = p.weather.data;
        const parts = [w.condition, typeof w.temperatureC === 'number' ? `${Math.round(w.temperatureC)}℃` : null].filter(Boolean);
        return parts.length
          ? { value: null, text: parts.join(' '), confidence: 'high', note: '' }
          : { value: null, text: '—', confidence: null, note: '天気が返りませんでした' };
      })()
    },
    {
      key: 'aqi', label: '大気質（取得時点）', source: 'Google Maps', better: 'max',
      cell: (p) => empty(p && p.weather) || (() => {
        const a = p.weather.data.aqi;
        if (!a) return { value: null, text: '—', confidence: null, note: '大気質が返りませんでした' };
        return {
          // Universal AQI は高いほど良い（100が最良）。地域独自の指数は向きが違うので比較しない。
          value: a.universal ? a.value : null,
          text: `${a.value}${a.category ? `（${a.category}）` : ''}`,
          confidence: 'high',
          note: a.name
        };
      })()
    }
  );
  return rows;
}

/** 行ごとに最良セルの添字を返す（2つ以上の数値がある行だけ）。 */
function bestIndexes(cells, better) {
  if (!better) return [];
  const nums = cells.map((c, i) => ({ v: c.value, i })).filter((x) => typeof x.v === 'number');
  if (nums.length < 2) return [];
  const target = better === 'min' ? Math.min(...nums.map((x) => x.v)) : Math.max(...nums.map((x) => x.v));
  const winners = nums.filter((x) => x.v === target).map((x) => x.i);
  return winners.length === nums.length ? [] : winners; // 全員同点なら強調しない
}

/** 表全体を組み立てる。 */
function buildTable(areas, profiles, settings) {
  const rows = rowDefs(settings).map((def) => {
    const cells = areas.map((a) => def.cell(profiles[a.id]));
    const best = bestIndexes(cells, def.better);
    return { key: def.key, label: def.label, source: def.source, cells: cells.map((c, i) => ({ ...c, best: best.includes(i) })) };
  });
  return { columns: areas.map(areaLabel), rows };
}

function tsvCell(s) {
  return String(s == null ? '' : s).replace(/[\t\r\n]+/g, ' ');
}

/** スプレッドシートや提案書に貼れる TSV。 */
function toTsv(table) {
  const lines = [['項目', ...table.columns, '出典'].map(tsvCell).join('\t')];
  for (const r of table.rows) lines.push([r.label, ...r.cells.map((c) => c.text), r.source].map(tsvCell).join('\t'));
  return lines.join('\n');
}

const api = { MODE_LABEL, areaLabel, rowDefs, bestIndexes, buildTable, toTsv };

if (isNode) {
  module.exports = api;
} else {
  globalThis.AD = globalThis.AD || {};
  globalThis.AD.compare = api;
}
})();
