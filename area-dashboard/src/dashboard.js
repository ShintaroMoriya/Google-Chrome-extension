/**
 * src/dashboard.js — ダッシュボード画面（拡張機能ページ）
 *
 * 目的:
 *   地点の追加（住所入力・現在地・右クリックから）、地点ごとのダッシュボード、
 *   比較表、コピーを1画面で行う。
 *
 * 設計上の制約（なぜページ内パネルではないか）:
 *   このリポジトリの型は「ページ内フローティングパネル＋クリックで溜める」だが、
 *   この拡張は最大5地点×十数項目の表を広く見せるのが中心なので、専用タブにした。
 *   閲覧中のページへの干渉はゼロ（コンテンツスクリプトを持たない）で、住所の拾い上げは
 *   ユーザーが明示的に選ぶ右クリックメニューだけにしている。
 *   - 外部から来た文字列（住所・AIまとめ）は textContent でのみ描画し、innerHTML を使わない。
 *   - Google の出典は、その内容の直後に表示する（Maps の規約）。
 *   - 破壊的操作（削除・全消去）は2度押し。すべての操作にトーストかボタン文言で反応を返す。
 */
'use strict';

(function () {

const { geo, client: clientMod, store: storeMod, compare } = globalThis.AD;
const api = clientMod.createClient();
const storage = storeMod.createStore();

let state = storeMod.freshState();
let apiKey = '';
const loading = new Set();
const flashIds = new Set();

/* ---------- 小さなDOMヘルパ（textContent だけを使う） ---------- */

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const $ = (id) => document.getElementById(id);

let toastTimer = null;
function toast(msg, kind) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast show ${kind || ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

/** 2度押しボタン: 1回目で赤くなり、3秒以内にもう一度押すと実行。 */
function armTwice(btn, label, run) {
  if (btn.dataset.armed === '1') {
    btn.dataset.armed = '';
    btn.classList.remove('armed');
    run();
    return;
  }
  const original = btn.textContent;
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  btn.textContent = label;
  setTimeout(() => {
    if (btn.dataset.armed === '1') {
      btn.dataset.armed = '';
      btn.classList.remove('armed');
      btn.textContent = original;
    }
  }, 3000);
}

function attributionLine(attrs) {
  if (!attrs || attrs.length === 0) return null;
  return h('p', { class: 'gmp-attribution', translate: 'no' },
    ...attrs.map((a, i) => [
      i > 0 ? ' · ' : null,
      a.url ? h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer', text: a.title }) : a.title
    ]));
}

/* ---------- 状態の更新 ---------- */

function commit(next) {
  state = next;
  storage.save(state);
  render();
}

async function addAreaFromQuery(query) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) { toast('住所か市区町村名を入れてください', 'warn'); return false; }
  if (state.areas.length >= storeMod.MAX_AREAS) { toast(`比較できるのは${storeMod.MAX_AREAS}地点までです。どれかを消してから追加してください`, 'warn'); return false; }
  toast(`「${q}」を探しています…`);
  let hit;
  try {
    hit = await api.geocode(q);
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
  const area = { id: storeMod.newId(), kind: 'address', query: q, title: hit.title, lat: hit.lat, lng: hit.lng, confidence: hit.confidence, addedAt: new Date().toISOString() };
  return finishAdd(area);
}

function finishAdd(area) {
  const { state: next, result, id } = storeMod.addArea(state, area);
  if (result === 'duplicate') { toast('その地点はもう入っています', 'warn'); flash(id); return false; }
  if (result === 'full') { toast(`比較できるのは${storeMod.MAX_AREAS}地点までです`, 'warn'); return false; }
  commit(next);
  toast(result === 'replaced' ? '現在地を更新しました' : `${compare.areaLabel(area)} を追加しました`, 'ok');
  flash(id);
  refresh(id);
  return true;
}

function addCurrent() {
  if (!navigator.geolocation) { toast('このブラウザでは現在地を取れません', 'error'); return; }
  toast('現在地を取得しています…');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const label = await api.reverseLabel(p);
    finishAdd({
      id: storeMod.newId(), kind: 'current', query: '', title: label || '現在地', lat: p.lat, lng: p.lng,
      confidence: pos.coords.accuracy <= 200 ? 'high' : 'medium', accuracy: Math.round(pos.coords.accuracy),
      addedAt: new Date().toISOString()
    });
  }, (err) => {
    toast(err.code === 1 ? '位置情報の利用が許可されていません（アドレスバー左のアイコンから許可できます）' : '現在地を取得できませんでした', 'error');
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

async function refresh(id) {
  const area = state.areas.find((a) => a.id === id);
  if (!area || loading.has(id)) return;
  loading.add(id);
  render();
  const profile = await api.profile(area, state.settings, apiKey);
  loading.delete(id);
  const { state: next, result } = storeMod.setProfile(state, id, profile);
  if (result === 'updated') commit(next); else render();
  const errors = ['station', 'facilities', 'nearby', 'weather', 'commute'].filter((k) => profile[k].status === 'error');
  if (errors.length) toast(`${compare.areaLabel(area)}: 一部の項目を取得できませんでした`, 'warn');
}

function refreshMissing() {
  for (const a of state.areas) if (!state.profiles[a.id]) refresh(a.id);
}

function flash(id) {
  if (!id) return;
  flashIds.add(id);
  render();
  setTimeout(() => { flashIds.delete(id); render(); }, 900);
}

/* ---------- 描画 ---------- */

function confidenceBadge(c) {
  if (c === 'low') return h('span', { class: 'badge low', text: '要確認' });
  if (c === 'medium') return h('span', { class: 'badge medium', text: '推定' });
  return null;
}

function sectionBody(section, renderOk) {
  if (!section) return h('p', { class: 'muted', text: '未取得' });
  if (section.status === 'skipped') return h('p', { class: 'muted', text: `${section.reason}（設定画面でGoogle MapsのAPIキーを入れると表示）` });
  if (section.status === 'error') return h('p', { class: 'error-text', text: section.error });
  return renderOk(section.data);
}

function summaryNode(data) {
  const parts = data.tokens.map((t) => {
    if (t.type === 'bold') return h('strong', { text: t.text });
    if (t.type === 'cite') {
      const place = data.places[t.index];
      return place && place.placeUrl
        ? h('a', { class: 'cite', href: place.placeUrl, target: '_blank', rel: 'noopener noreferrer', text: `[${t.index + 1}]` })
        : null;
    }
    return t.text;
  });
  return h('div', { class: 'summary' },
    data.summary ? h('p', {}, ...parts) : h('p', { class: 'muted', text: '該当する場所が見つかりませんでした' }),
    attributionLine(data.attributions));
}

function areaCard(area) {
  const p = state.profiles[area.id];
  const busy = loading.has(area.id);
  const removeBtn = h('button', { type: 'button', class: 'btn small danger-soft', text: '削除' });
  removeBtn.addEventListener('click', () => armTwice(removeBtn, 'もう一度押すと削除', () => {
    commit(storeMod.removeArea(state, area.id).state);
    toast(`${compare.areaLabel(area)} を消しました`);
  }));

  const s = state.settings;
  const body = busy && !p
    ? h('p', { class: 'muted loading', text: '取得しています…' })
    : h('div', { class: 'metrics' },
      h('div', { class: 'metric' },
        h('h4', { text: '最寄り駅' }),
        sectionBody(p && p.station, (d) => h('p', {},
          h('strong', { text: d.name }), ` ${geo.formatDistance(d.meters)}・徒歩${d.walkMinutes}分`,
          h('span', { class: 'note', text: '直線距離から換算' })))),
      h('div', { class: 'metric' },
        h('h4', { text: `${s.commuteTo || '通勤先'}まで（${compare.MODE_LABEL[s.travelMode]}）` }),
        sectionBody(p && p.commute, (d) => h('div', {},
          h('p', {}, h('strong', { class: 'big', text: `${d.minutes}分` }), d.meters ? ` ${geo.formatDistance(d.meters)}` : ''),
          attributionLine(d.attributions)))),
      h('div', { class: 'metric wide' },
        h('h4', { text: `半径${s.radius}mの施設数` }),
        sectionBody(p && p.facilities, (d) => h('div', {},
          h('ul', { class: 'bars' }, ...globalThis.AD.poi.GROUPS.map((g) => {
            const n = d.counts[g.key];
            const max = Math.max(1, ...Object.values(d.counts));
            return h('li', {},
              h('span', { class: 'bar-label', text: g.label }),
              h('span', { class: 'bar' }, h('span', { class: 'bar-fill', style: `width:${Math.round((n / max) * 100)}%` })),
              h('span', { class: 'bar-num', text: d.truncated ? `${n}+` : String(n) }));
          })),
          d.truncated ? h('p', { class: 'note' }, confidenceBadge('low'), ' 施設が多く全件を取り切れていません（実際はもっと多い）') : null))),
      h('div', { class: 'metric' },
        h('h4', { text: '天気・大気質（取得時点）' }),
        sectionBody(p && p.weather, (d) => h('div', {},
          h('p', {}, [d.condition, typeof d.temperatureC === 'number' ? `${Math.round(d.temperatureC)}℃` : null].filter(Boolean).join(' ') || '—'),
          d.aqi ? h('p', {}, `${d.aqi.name}: `, h('strong', { text: String(d.aqi.value) }), d.aqi.category ? `（${d.aqi.category}）` : '') : null,
          attributionLine(d.attributions)))),
      h('div', { class: 'metric wide' },
        h('h4', { text: `Google マップで見た周辺の${s.nearbyQuery || '施設'}` }),
        sectionBody(p && p.nearby, summaryNode))
    );

  return h('article', { class: `card area${flashIds.has(area.id) ? ' flash' : ''}`, 'data-id': area.id },
    h('header', { class: 'area-head' },
      h('div', {},
        h('h3', {}, compare.areaLabel(area), ' ', confidenceBadge(area.confidence)),
        h('p', { class: 'muted small' },
          area.kind === 'address' && area.query !== area.title ? `入力: ${area.query} → ` : '',
          `${area.lat.toFixed(4)}, ${area.lng.toFixed(4)}`,
          area.kind === 'current' && area.accuracy ? `（誤差 約${area.accuracy}m）` : '',
          p ? `・${new Date(p.fetchedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}取得` : '')),
      h('div', { class: 'area-actions' },
        h('button', { type: 'button', class: 'btn small', disabled: busy, text: busy ? '取得中…' : '取り直す', onclick: () => refresh(area.id) }),
        removeBtn)),
    body);
}

function renderTable() {
  const table = compare.buildTable(state.areas, state.profiles, state.settings);
  const el = $('compare-table');
  el.replaceChildren(
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: '項目' }), ...table.columns.map((c) => h('th', { scope: 'col', text: c })), h('th', { scope: 'col', class: 'src', text: '出典' }))),
    h('tbody', {}, ...table.rows.map((r) => h('tr', {},
      h('th', { scope: 'row', text: r.label }),
      ...r.cells.map((c) => h('td', { class: c.best ? 'best' : '', title: c.note || '' }, c.text, c.confidence === 'low' ? [' ', confidenceBadge('low')] : null)),
      h('td', { class: 'src', text: r.source }))))
  );
}

function render() {
  $('counter').textContent = `${state.areas.length} / ${storeMod.MAX_AREAS} 地点`;
  $('empty').hidden = state.areas.length > 0;
  $('compare').hidden = state.areas.length === 0;
  $('cards').replaceChildren(...state.areas.map(areaCard));
  if (state.areas.length) renderTable();

  const ks = $('key-status');
  ks.textContent = apiKey ? 'Google Maps: 接続設定あり' : 'Google Maps: APIキー未設定';
  ks.className = `pill ${apiKey ? 'ok' : 'warn'}`;

  $('foot').replaceChildren(
    '出典: 住所検索 ',
    h('a', { href: clientMod.GSI_ATTRIBUTION.url, target: '_blank', rel: 'noopener noreferrer', text: '国土地理院' }),
    '・施設データ ',
    h('a', { href: globalThis.AD.poi.ATTRIBUTION.url, target: '_blank', rel: 'noopener noreferrer', text: 'OpenPOI API' }),
    '・天気/経路/周辺まとめ Google Maps（各項目の直下に表示）'
  );
}

function fillSettingsForm() {
  const s = state.settings;
  $('set-commute').value = s.commuteTo;
  $('set-mode').value = s.travelMode;
  $('set-radius').value = String(s.radius);
  $('set-nearby').value = s.nearbyQuery;
}

/* ---------- 起動 ---------- */

async function init() {
  state = await storage.load();
  apiKey = await storage.getApiKey();
  fillSettingsForm();
  render();

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('add-input');
    addAreaFromQuery(input.value).then((added) => { if (added) input.value = ''; });
  });
  $('add-current').addEventListener('click', addCurrent);

  $('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const { state: next, result } = storeMod.updateSettings(state, {
      commuteTo: $('set-commute').value.trim(),
      travelMode: $('set-mode').value,
      radius: Number($('set-radius').value),
      nearbyQuery: $('set-nearby').value.trim()
    });
    if (result === 'unchanged') { toast('条件は変わっていません'); return; }
    commit(next);
    fillSettingsForm();
    toast('条件を反映しました。取り直しています…', 'ok');
    refreshMissing();
  });

  $('copy-tsv').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const tsv = compare.toTsv(compare.buildTable(state.areas, state.profiles, state.settings));
    try {
      await navigator.clipboard.writeText(tsv);
    } catch (_e) {
      const ta = h('textarea', {});
      ta.value = tsv;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const original = btn.textContent;
    btn.textContent = 'コピーしました ✓';
    setTimeout(() => { btn.textContent = original; }, 1200);
  });

  $('clear-all').addEventListener('click', (e) => armTwice(e.currentTarget, 'もう一度押すとすべて消去', () => {
    commit(storeMod.clearAreas(state).state);
    toast('すべての地点を消しました');
  }));

  // 右クリックメニューから来た住所
  const params = new URLSearchParams(location.search);
  const incoming = params.get('add');
  if (incoming) {
    history.replaceState(null, '', location.pathname);
    addAreaFromQuery(incoming);
  }

  // 設定画面でAPIキーが変わったら反映
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[storeMod.API_KEY_STORAGE_KEY]) return;
      apiKey = changes[storeMod.API_KEY_STORAGE_KEY].newValue || '';
      render();
      toast(apiKey ? 'APIキーを読み込みました。「取り直す」でGoogleの項目が出ます' : 'APIキーが外されました');
    });
  }

  refreshMissing();
}

init();
})();
