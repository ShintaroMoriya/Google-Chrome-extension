'use strict';
/* 各拡張機能の manifest.json が読めること、そこから参照しているファイル
   （content_scripts の js/css、background、popup/side_panel の HTML、アイコン、
   HTML の <script src>/<link href>、background.js の importScripts）が実在することを確かめる。
   ファイルを追加・改名したのに manifest や HTML を直し忘れると、拡張機能は
   読み込めても一部の機能が黙って動かなくなるため、CIで入り口で止める。
   使い方: node .github/scripts/check-manifests.js */

const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const problems = [];
let checked = 0;

function mustExist(extDir, rel, from) {
  const p = path.join(extDir, rel);
  if (!fs.existsSync(p)) problems.push(`${path.basename(extDir)}: ${from} が参照する ${rel} がありません`);
}

function checkHtml(extDir, rel) {
  mustExist(extDir, rel, 'manifest.json');
  const p = path.join(extDir, rel);
  if (!fs.existsSync(p)) return;
  const html = fs.readFileSync(p, 'utf8');
  const base = path.dirname(rel);
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) mustExist(extDir, path.join(base, m[1]), rel);
  for (const m of html.matchAll(/<link[^>]*\shref="([^"]+)"/g)) {
    if (!/^https?:/.test(m[1])) mustExist(extDir, path.join(base, m[1]), rel);
  }
}

for (const name of fs.readdirSync(repo).sort()) {
  const extDir = path.join(repo, name);
  const manifestPath = path.join(extDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) continue;
  checked++;
  let m;
  try {
    m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    problems.push(`${name}: manifest.json を読めません (${e.message})`);
    continue;
  }
  if (m.manifest_version !== 3) problems.push(`${name}: manifest_version が 3 ではありません`);
  if (!m.name || !m.version) problems.push(`${name}: name と version は必須です`);

  for (const cs of m.content_scripts || []) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) mustExist(extDir, f, 'content_scripts');
  }
  const sw = m.background && m.background.service_worker;
  if (sw) {
    mustExist(extDir, sw, 'background');
    const swPath = path.join(extDir, sw);
    if (fs.existsSync(swPath)) {
      for (const call of fs.readFileSync(swPath, 'utf8').matchAll(/importScripts\(([^)]*)\)/g)) {
        for (const f of call[1].matchAll(/['"]([^'"]+)['"]/g)) mustExist(extDir, f[1], sw);
      }
    }
  }
  if (m.action && m.action.default_popup) checkHtml(extDir, m.action.default_popup);
  if (m.side_panel && m.side_panel.default_path) checkHtml(extDir, m.side_panel.default_path);
  for (const icon of Object.values(m.icons || {})) mustExist(extDir, icon, 'icons');
  if (m.default_locale) mustExist(extDir, path.join('_locales', m.default_locale, 'messages.json'), 'default_locale');
}

if (problems.length) {
  problems.forEach((p) => console.error('NG: ' + p));
  process.exit(1);
}
console.log(`manifest チェック: ${checked} 件の拡張機能すべてOK`);
