'use strict';
/* content.js を Node で動かすための最小限の疑似DOM（依存ゼロ）。
   content.js が使う API だけを実装する: テキスト/要素/フラグメントの生成と差し替え、
   クラス指定の querySelectorAll、TreeWalker(SHOW_TEXT)、MutationObserver(childList, subtree)。
   ブラウザの完全な再現ではない。挙動の確認はブラウザでも行うこと。 */

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const DOCUMENT_FRAGMENT_NODE = 11;

const observers = new Set();

class FakeNode {
  constructor(nodeType, ownerDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === ELEMENT_NODE ? this.parentNode : null;
  }
  get isConnected() {
    let n = this;
    while (n) {
      if (n === this.ownerDocument.body) return true;
      n = n.parentNode;
    }
    return false;
  }
  _takeChildren(node) {
    if (node.nodeType === DOCUMENT_FRAGMENT_NODE) {
      const kids = node.childNodes.slice();
      node.childNodes = [];
      return kids;
    }
    if (node.parentNode) node.parentNode._removeSilently(node);
    return [node];
  }
  _removeSilently(child) {
    const i = this.childNodes.indexOf(child);
    if (i !== -1) this.childNodes.splice(i, 1);
    child.parentNode = null;
  }
  appendChild(node) {
    const added = this._takeChildren(node);
    for (const n of added) {
      n.parentNode = this;
      this.childNodes.push(n);
    }
    notify(this, added, []);
    return node;
  }
  replaceChild(newNode, oldNode) {
    const i = this.childNodes.indexOf(oldNode);
    if (i === -1) throw new Error('replaceChild: not a child');
    const added = this._takeChildren(newNode);
    const at = this.childNodes.indexOf(oldNode);
    this.childNodes.splice(at, 1, ...added);
    added.forEach((n) => { n.parentNode = this; });
    oldNode.parentNode = null;
    notify(this, added, [oldNode]);
    return oldNode;
  }
  normalize() {
    const merged = [];
    for (const n of this.childNodes) {
      const prev = merged[merged.length - 1];
      if (n.nodeType === TEXT_NODE && prev && prev.nodeType === TEXT_NODE) {
        prev.nodeValue += n.nodeValue;
        n.parentNode = null;
      } else if (n.nodeType === TEXT_NODE && n.nodeValue === '') {
        n.parentNode = null;
      } else {
        merged.push(n);
      }
    }
    this.childNodes = merged;
  }
}

class FakeText extends FakeNode {
  constructor(doc, value) {
    super(TEXT_NODE, doc);
    this.nodeValue = String(value);
  }
  get textContent() { return this.nodeValue; }
}

class FakeElement extends FakeNode {
  constructor(doc, tagName) {
    super(ELEMENT_NODE, doc);
    this.tagName = tagName.toUpperCase();
    this.className = '';
    this.style = {};
    this.contentEditable = 'inherit';
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(/\s+/).includes(c)
    };
  }
  get isContentEditable() {
    if (this.contentEditable === 'true') return true;
    if (this.contentEditable === 'false') return false;
    return this.parentElement ? this.parentElement.isContentEditable : false;
  }
  get textContent() {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(v) {
    this.childNodes.forEach((n) => { n.parentNode = null; });
    this.childNodes = [];
    this.appendChild(new FakeText(this.ownerDocument, v));
  }
  querySelectorAll(selector) {
    const m = /^\.([\w-]+)$/.exec(selector);
    if (!m) throw new Error('fake-dom: unsupported selector ' + selector);
    const out = [];
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === ELEMENT_NODE) {
          if (c.classList.contains(m[1])) out.push(c);
          walk(c);
        }
      }
    })(this);
    return out;
  }
}

class FakeFragment extends FakeNode {
  constructor(doc) { super(DOCUMENT_FRAGMENT_NODE, doc); }
}

function notify(target, addedNodes, removedNodes) {
  for (const obs of observers) obs._maybeRecord(target, addedNodes, removedNodes);
}

class FakeMutationObserver {
  constructor(callback) {
    this.callback = callback;
    this.root = null;
    this.records = [];
    this.scheduled = false;
  }
  observe(root) {
    this.root = root;
    observers.add(this);
  }
  disconnect() {
    observers.delete(this);
    this.root = null;
    this.records = [];
  }
  takeRecords() {
    const r = this.records;
    this.records = [];
    return r;
  }
  _maybeRecord(target, addedNodes, removedNodes) {
    let n = target;
    while (n && n !== this.root) n = n.parentNode;
    if (!n) return;
    this.records.push({ type: 'childList', target, addedNodes, removedNodes });
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        const recs = this.takeRecords();
        if (recs.length) this.callback(recs, this);
      });
    }
  }
}

function createDocument() {
  const doc = {
    stats: { treeWalkers: 0 },
    createTextNode: (v) => new FakeText(doc, v),
    createElement: (t) => new FakeElement(doc, t),
    createDocumentFragment: () => new FakeFragment(doc),
    createTreeWalker(root, _whatToShow, filter) {
      doc.stats.treeWalkers++;
      const list = [];
      (function walk(n) {
        for (const c of n.childNodes) {
          if (c.nodeType === TEXT_NODE) {
            if (filter.acceptNode(c) === 1) list.push(c);
          } else if (c.nodeType === ELEMENT_NODE) {
            walk(c);
          }
        }
      })(root);
      let i = 0;
      return { nextNode: () => (i < list.length ? list[i++] : null) };
    }
  };
  doc.body = new FakeElement(doc, 'body');
  return doc;
}

module.exports = {
  createDocument,
  FakeMutationObserver,
  Node: { ELEMENT_NODE, TEXT_NODE, DOCUMENT_FRAGMENT_NODE },
  NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
  resetObservers: () => observers.clear()
};
