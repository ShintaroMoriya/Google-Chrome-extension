/* キーワード・ハイライター - 設定ポップアップ */

const $ = (sel) => document.querySelector(sel);

let keywords = [];
let enabled = true;
let statusTimer = null;

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function showStatus(message) {
  clearTimeout(statusTimer);
  const el = $("#inputStatus");
  el.textContent = message;
  statusTimer = setTimeout(() => { el.textContent = ""; }, 2200);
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

function persist() {
  KHStore.save({ schemaVersion: KHStore.SCHEMA_VERSION, keywords, enabled });
}

function render() {
  const list = $("#kwList");
  list.innerHTML = "";
  $("#emptyMsg").style.display = keywords.length ? "none" : "block";

  keywords.forEach((kw, i) => {
    const li = document.createElement("li");
    li.className = "kw-item";
    li.innerHTML =
      `<span class="kw-sample" style="background:${escapeHtml(kw.color)}">${escapeHtml(kw.word)}</span>` +
      `<span class="grow"></span>` +
      `<button class="kw-del" data-i="${i}" title="削除">✕</button>`;
    list.appendChild(li);
  });

  list.querySelectorAll(".kw-del").forEach((btn) => {
    btn.addEventListener("click", () => {
      confirmTwice(btn, "削除?", () => {
        keywords.splice(Number(btn.dataset.i), 1);
        persist();
        render();
      });
    });
  });
}

$("#addBtn").addEventListener("click", () => {
  const word = $("#newWord").value.trim();
  const color = $("#newColor").value;
  if (!word) {
    showStatus("キーワードを入力してください");
    return;
  }
  if (keywords.some((k) => k.word === word)) {
    showStatus(`「${word}」はすでに登録済みです`);
    return;
  }
  keywords.push({ word, color });
  persist();
  $("#newWord").value = "";
  render();
});

$("#newWord").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#addBtn").click();
});

$("#enabledToggle").addEventListener("change", (e) => {
  enabled = e.target.checked;
  persist();
});

KHStore.load().then(({ state, isNew }) => {
  // 初回インストール時は store.js が初期キーワード入りの状態を返す（ページ側と同じ）。
  // ユーザーが全キーワードを削除した状態（keywords: []）は isNew にならないので戻らない。
  keywords = state.keywords;
  enabled = state.enabled;
  if (isNew) persist();
  $("#enabledToggle").checked = enabled;
  render();
});
