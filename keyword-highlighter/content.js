/* キーワード・ハイライター - コンテンツスクリプト
   ページ内のテキストから登録キーワードを探して色付けします。
   Gmailのような動的なページにも MutationObserver で追従します。

   動的ページでは「追加されたノードだけ」を処理する。以前はDOMが少しでも変わるたびに
   ページ全体を走査し直しており、さらに変化が600ms以上途切れないと一度も色付け
   されなかった（Gmailのように常に何か更新されるページで顕著）。
   自分の色付けによるDOM変更は監視を止めて行い、再発火させない。 */

(() => {
  const MARK_CLASS = "kwhl-mark";
  const QUIET_MS = 300;      // 変化が落ち着いたとみなす時間
  const MAX_WAIT_MS = 1500;  // 変化が続いても、これ以上は待たずに色付けする
  const FULL_SCAN_THRESHOLD = 300; // 追加ノードがこれを超えたら全体を走査し直す

  let keywords = []; // [{ word, color }]
  let enabled = true;
  let pending = new Set();
  let quietTimer = null;
  let firstPendingAt = 0;

  // ---------- ハイライト処理 ----------
  function shouldSkipElement(el) {
    if (!el) return true;
    const tag = el.tagName;
    return (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "NOSCRIPT" ||
      tag === "TEXTAREA" ||
      tag === "INPUT" ||
      el.isContentEditable ||
      el.classList.contains(MARK_CLASS)
    );
  }

  function highlightTextNode(textNode) {
    if (!textNode.parentNode || shouldSkipElement(textNode.parentElement)) return;
    const text = textNode.nodeValue;
    if (!KHMatch.containsAny(text, keywords)) return;
    const frag = document.createDocumentFragment();
    for (const seg of KHMatch.splitByKeywords(text, keywords)) {
      if (!seg.kw) {
        frag.appendChild(document.createTextNode(seg.text));
        continue;
      }
      const mark = document.createElement("mark");
      mark.className = MARK_CLASS;
      mark.style.backgroundColor = seg.kw.color;
      mark.textContent = seg.text;
      frag.appendChild(mark);
    }
    textNode.parentNode.replaceChild(frag, textNode);
  }

  function highlightWithin(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      highlightTextNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || shouldSkipElement(root)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (shouldSkipElement(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return KHMatch.containsAny(node.nodeValue, keywords)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      }
    });
    const targets = [];
    let node;
    while ((node = walker.nextNode())) targets.push(node);
    targets.forEach(highlightTextNode);
  }

  function clearHighlights(root = document.body) {
    if (!root) return;
    root.querySelectorAll(`.${MARK_CLASS}`).forEach((mark) => {
      const parent = mark.parentNode;
      parent.replaceChild(document.createTextNode(mark.textContent), mark);
      parent.normalize();
    });
  }

  // ---------- 動的ページへの追従 ----------
  function collect(mutations) {
    for (const m of mutations) {
      for (const n of m.addedNodes) pending.add(n);
    }
  }

  const observer = new MutationObserver((mutations) => {
    if (!enabled || keywords.length === 0) return;
    collect(mutations);
    if (pending.size === 0) return;
    if (!firstPendingAt) firstPendingAt = Date.now();
    clearTimeout(quietTimer);
    const waited = Date.now() - firstPendingAt;
    quietTimer = setTimeout(flushPending, Math.max(0, Math.min(QUIET_MS, MAX_WAIT_MS - waited)));
  });

  function startObserver() {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  // 自分の色付けでDOMを書き換えている間は監視を止め、再発火させない。
  function withObserverPaused(fn) {
    collect(observer.takeRecords()); // 止める前に届いていたページ側の変化は取りこぼさない
    observer.disconnect();
    try {
      fn();
    } finally {
      startObserver();
    }
  }

  function flushPending() {
    clearTimeout(quietTimer);
    quietTimer = null;
    firstPendingAt = 0;
    const nodes = pending;
    pending = new Set();
    if (!enabled || keywords.length === 0) return;
    withObserverPaused(() => {
      if (nodes.size > FULL_SCAN_THRESHOLD) {
        highlightWithin(document.body);
        return;
      }
      for (const n of nodes) {
        if (n.isConnected) highlightWithin(n);
      }
    });
    // 一時停止中に集めた変化が残っていれば続けて処理する
    if (pending.size > 0) {
      firstPendingAt = Date.now();
      quietTimer = setTimeout(flushPending, QUIET_MS);
    }
  }

  // ---------- 設定の読み込みと反映 ----------
  function loadAndRun() {
    KHStore.load().then(({ state }) => {
      keywords = state.keywords;
      enabled = state.enabled;
      pending.clear();
      withObserverPaused(() => {
        clearHighlights();
        if (enabled) highlightWithin(document.body);
      });
      pending.clear();
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[KHStore.STORAGE_KEY]) loadAndRun();
  });

  // ---------- 起動 ----------
  startObserver();
  loadAndRun();
})();
