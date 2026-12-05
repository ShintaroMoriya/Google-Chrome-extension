/* セールスデスク - サイドパネル本体ロジック */

// ---------- 初期データ ----------
const DEFAULT_LINKS = [
  { name: "Gmail", url: "https://mail.google.com/", emoji: "✉️" },
  { name: "カレンダー", url: "https://calendar.google.com/", emoji: "📅" },
  { name: "ドライブ", url: "https://drive.google.com/", emoji: "📁" },
  { name: "スプレッドシート", url: "https://sheets.google.com/", emoji: "📊" },
  { name: "ドキュメント", url: "https://docs.google.com/", emoji: "📝" },
  { name: "Meet", url: "https://meet.google.com/", emoji: "🎥" }
];

const DEFAULT_TEMPLATES = [
  {
    title: "アポお礼",
    body: "{会社名}\n{名前}様\n\nお世話になっております。\n本日はお忙しい中、お時間をいただきありがとうございました。\n\n本日お話しした内容をもとに、改めてご提案資料をお送りいたします。\nご不明点があればいつでもご連絡ください。\n\n引き続きよろしくお願いいたします。"
  },
  {
    title: "日程調整",
    body: "{会社名}\n{名前}様\n\nお世話になっております。\nお打ち合わせの候補日をお送りいたします。\n\n・◯月◯日（◯）◯◯:◯◯〜\n・◯月◯日（◯）◯◯:◯◯〜\n・◯月◯日（◯）◯◯:◯◯〜\n\n上記でご都合いかがでしょうか。\n難しい場合は、ご都合のよい日時をいくつかいただけますと幸いです。"
  },
  {
    title: "リマインド（返信なし時）",
    body: "{会社名}\n{名前}様\n\nお世話になっております。\n先日お送りしたご提案の件、その後いかがでしょうか。\n\nご検討にあたり不足している情報などございましたら、\nお気軽にお申し付けください。\n\nお忙しいところ恐れ入りますが、よろしくお願いいたします。"
  }
];

// ---------- ユーティリティ ----------
const $ = (sel) => document.querySelector(sel);

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// 直近に自分が保存した内容。storage.onChanged は自分の保存でも発火するため、
// 自分の書き込みのエコーと、別ウィンドウのパネルによる変更を見分けるのに使う。
let lastSavedJson = null;

function persist() {
  const state = { links, templates, memo: $("#memoArea").value, todos };
  lastSavedJson = JSON.stringify(SDStore.toDoc(state));
  SDStore.save(state);
}

// 破壊的操作は2度押し。1回目で赤く変化して確認の文言に変わり、
// 3秒操作が無ければ自動的に元へ戻る。2回目で onConfirm を実行する。
function confirmTwice(el, armedText, onConfirm) {
  const disarm = () => {
    clearTimeout(Number(el.dataset.armTimer));
    el.textContent = el.dataset.armOriginal;
    el.classList.remove("danger-armed");
    delete el.dataset.armed;
    delete el.dataset.armTimer;
    delete el.dataset.armOriginal;
  };
  if (el.dataset.armed === "1") {
    disarm();
    onConfirm();
    return;
  }
  el.dataset.armed = "1";
  el.dataset.armOriginal = el.textContent;
  el.classList.add("danger-armed");
  el.textContent = armedText;
  el.dataset.armTimer = String(setTimeout(disarm, 3000));
}

let statusTimer = null;
function showStatus(elSelector, message) {
  clearTimeout(statusTimer);
  const el = $(elSelector);
  el.textContent = message;
  statusTimer = setTimeout(() => { el.textContent = ""; }, 2200);
}

// ---------- 日付表示 ----------
const now = new Date();
const days = ["日", "月", "火", "水", "木", "金", "土"];
$("#todayDate").textContent =
  `${now.getMonth() + 1}/${now.getDate()}（${days[now.getDay()]}）`;

// ---------- タブ切り替え ----------
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("is-active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("is-active"));
    tab.classList.add("is-active");
    $(`#panel-${tab.dataset.tab}`).classList.add("is-active");
  });
});

// ---------- ① ランチャー ----------
let links = [];

function renderLinks() {
  const grid = $("#launcherGrid");
  grid.innerHTML = "";
  links.forEach((link, i) => {
    const card = document.createElement("button");
    card.className = "launch-card";
    card.innerHTML =
      `<span class="emoji">${escapeHtml(link.emoji || "🔗")}</span>` +
      `${escapeHtml(link.name)}` +
      `<span class="del" data-i="${i}" title="削除">✕</span>`;
    card.addEventListener("click", (e) => {
      if (e.target.classList.contains("del")) {
        confirmTwice(e.target, "削除?", () => {
          links.splice(Number(e.target.dataset.i), 1);
          persist();
          renderLinks();
        });
        return;
      }
      // 以前に「https://」なしで登録されたリンクもここで補って開く。
      const normalized = SDStore.normalizeUrl(link.url);
      if (!normalized.ok) {
        showStatus("#linkStatus", `「${link.name}」のURLを開けません：${normalized.reason}`);
        return;
      }
      chrome.tabs.create({ url: normalized.url });
    });
    grid.appendChild(card);
  });
}

$("#addLinkBtn").addEventListener("click", () => {
  const name = $("#newLinkName").value.trim();
  const url = $("#newLinkUrl").value.trim();
  if (!name) {
    showStatus("#linkStatus", "表示名を入力してください");
    return;
  }
  const normalized = SDStore.normalizeUrl(url);
  if (!normalized.ok) {
    showStatus("#linkStatus", normalized.reason);
    return;
  }
  links.push({ name, url: normalized.url, emoji: "🔗" });
  persist();
  $("#newLinkName").value = "";
  $("#newLinkUrl").value = "";
  renderLinks();
});

// ---------- ② テンプレ ----------
let templates = [];

function applyVars(text) {
  const company = $("#varCompany").value.trim();
  const name = $("#varName").value.trim();
  let out = text;
  if (company) out = out.replaceAll("{会社名}", company);
  if (name) out = out.replaceAll("{名前}", name);
  return out;
}

function renderTemplates() {
  const list = $("#templateList");
  list.innerHTML = "";
  templates.forEach((tpl, i) => {
    const card = document.createElement("div");
    card.className = "tpl-card";
    card.innerHTML =
      `<div class="tpl-head">
         <span class="tpl-title">${escapeHtml(tpl.title)}</span>
         <span class="tpl-actions">
           <button class="btn-copy" data-i="${i}">コピー</button>
           <button class="btn-del" data-i="${i}">削除</button>
         </span>
       </div>
       <div class="tpl-body">${escapeHtml(tpl.body)}</div>`;
    list.appendChild(card);
  });

  list.querySelectorAll(".btn-copy").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tpl = templates[Number(btn.dataset.i)];
      const text = applyVars(tpl.body);
      let ok = true;
      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        // クリップボードAPIが使えない/拒否された場合のフォールバック。
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed; left:-9999px; top:0; opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        try {
          ok = document.execCommand("copy");
        } catch (_) {
          ok = false;
        }
        ta.remove();
      }
      if (ok) {
        btn.textContent = "コピー済み✓";
        btn.classList.add("copied");
        setTimeout(() => {
          btn.textContent = "コピー";
          btn.classList.remove("copied");
        }, 1500);
      } else {
        showStatus("#tplStatus", "コピーに失敗しました。手動で選択してコピーしてください");
      }
    });
  });

  list.querySelectorAll(".btn-del").forEach((btn) => {
    btn.addEventListener("click", () => {
      confirmTwice(btn, "もう一度で削除", () => {
        templates.splice(Number(btn.dataset.i), 1);
        persist();
        renderTemplates();
      });
    });
  });
}

$("#addTplBtn").addEventListener("click", () => {
  const title = $("#newTplTitle").value.trim();
  const body = $("#newTplBody").value.trim();
  if (!title) {
    showStatus("#tplStatus", "テンプレ名を入力してください");
    return;
  }
  if (!body) {
    showStatus("#tplStatus", "本文を入力してください");
    return;
  }
  templates.push({ title, body });
  persist();
  $("#newTplTitle").value = "";
  $("#newTplBody").value = "";
  renderTemplates();
});

// ---------- ③ メモ（自動保存） ----------
let memoTimer = null;
function flushMemoSave() {
  clearTimeout(memoTimer);
  memoTimer = null;
  persist();
  const st = $("#memoStatus");
  st.textContent = "保存しました ✓";
  setTimeout(() => (st.textContent = ""), 1500);
}
$("#memoArea").addEventListener("input", () => {
  clearTimeout(memoTimer);
  memoTimer = setTimeout(flushMemoSave, 400);
});
// サイドパネルが閉じる／隠れる瞬間に、保留中の保存を即座に確定する。
// デバウンス待ち（400ms）の間に閉じると入力が失われるため。
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && memoTimer) {
    flushMemoSave();
  }
});

// ---------- ④ TODO ----------
let todos = [];

function renderTodos() {
  const list = $("#todoList");
  list.innerHTML = "";
  todos.forEach((todo, i) => {
    const li = document.createElement("li");
    if (todo.done) li.classList.add("done");
    li.innerHTML =
      `<input type="checkbox" ${todo.done ? "checked" : ""} data-i="${i}">` +
      `<span>${escapeHtml(todo.text)}</span>`;
    list.appendChild(li);
  });
  list.querySelectorAll("input[type=checkbox]").forEach((cb) => {
    cb.addEventListener("change", () => {
      todos[Number(cb.dataset.i)].done = cb.checked;
      persist();
      renderTodos();
    });
  });
}

function addTodo() {
  const text = $("#newTodoText").value.trim();
  if (!text) {
    showStatus("#todoStatus", "内容を入力してください");
    return;
  }
  todos.push({ text, done: false });
  persist();
  $("#newTodoText").value = "";
  renderTodos();
}
$("#addTodoBtn").addEventListener("click", addTodo);
$("#newTodoText").addEventListener("keydown", (e) => {
  if (e.key === "Enter") addTodo();
});

const clearDoneBtn = $("#clearDoneBtn");
clearDoneBtn.addEventListener("click", () => {
  confirmTwice(clearDoneBtn, "もう一度押すと片付けます", () => {
    todos = todos.filter((t) => !t.done);
    persist();
    renderTodos();
  });
});

// ---------- 状態の反映 ----------
function applyState(data, { replaceMemo }) {
  // 「未保存（undefined）」の場合だけ初期セットを使う。ユーザーが全削除した
  // 結果（空配列）まで初期セットへ戻してしまわないようにする。
  links = data.links === undefined ? DEFAULT_LINKS.slice() : data.links;
  templates = data.templates === undefined ? DEFAULT_TEMPLATES.slice() : data.templates;
  todos = data.todos || [];
  if (replaceMemo) $("#memoArea").value = data.memo || "";
  renderLinks();
  renderTemplates();
  renderTodos();
}

// ---------- 起動時ロード ----------
SDStore.load().then((data) => applyState(data, { replaceMemo: true }));

// ---------- 別ウィンドウのパネルとの同期 ----------
// サイドパネルはウィンドウごとに開く。別ウィンドウで追加・チェックされた内容を
// 取り込まないと、こちらの古い画面のまま保存したときに相手の変更を消してしまう。
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[SDStore.STORAGE_KEY]) return;
  const next = changes[SDStore.STORAGE_KEY].newValue;
  if (next === undefined || JSON.stringify(next) === lastSavedJson) return; // 自分の保存のエコー
  const memoArea = $("#memoArea");
  // メモを入力中（保存待ち or カーソルがある）なら、打っている文字を消さない。
  const keepLocalMemo = memoTimer !== null || document.activeElement === memoArea;
  const merged = SDStore.adoptRemote(next, { memo: memoArea.value }, { keepLocalMemo });
  applyState(merged, { replaceMemo: !keepLocalMemo });
});
