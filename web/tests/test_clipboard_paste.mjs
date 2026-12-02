#!/usr/bin/env node
/**
 * web/tests/test_clipboard_paste.mjs
 * Clipboard image paste (refresh #42 Slice 3 / PR #25, ported from
 * upstream PR #37 §1i).
 *
 * Drives web/generated/patches/mobile_bridge.js (clipboard-only bundle:
 * config.js + composer.js + clipboard_image.js + public-api.js) in a
 * node:vm sandbox with a stub DOM, and proves:
 *   1. Direct delivery (__agDeliverPastedImage, the native IME
 *      commitContent / OnReceiveContentListener path) fires a synthetic
 *      ClipboardEvent('paste') on the Lexical composer and attaches once
 *      (no double-attach via drop).
 *   2. An empty WebView `paste` event falls back to
 *      Android.readClipboardImage(token) and delivers the image.
 *   3. A native WebView paste that already carries an image does NOT
 *      trigger a duplicate Android clipboard read.
 *   4. A synthetic paste (__agSyntheticPaste) is never re-intercepted.
 *   5. Text-only paste with no native image is left alone (normal text
 *      paste runs); text paste WITH a native image is intercepted.
 *   6. When the composer ignores paste, the drop fallback attaches once;
 *      when it ignores drop too, the <input type="file"> fallback fires.
 *   7. Empty clipboard / non-image clipboard report no_image and attach
 *      nothing; invalid base64 reports invalid_base64.
 *   8. The object payload form {base64, mime, name} works, and
 *      __agMobileBridge.pasteImageFromClipboard() reads the native
 *      clipboard and delivers.
 *   9. The __installed guard makes a second load a no-op.
 *
 * Deliberately NOT covered here (they belong to later #37 slices, not
 * this one): the Quick Controls "Paste Image" button — there is no drawer
 * in the clipboard-only bundle, so §1i's button case is replaced by case
 * 8's direct pasteImageFromClipboard() call.
 *
 * Mock DOM adapted from #37's test_web_patches.mjs createMockDom, with
 * one extension: matchesSimple now handles input[type="file"] (needed
 * for the file-input fallback case).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '..');
const GEN_DIR = path.join(WEB_DIR, 'generated');

function createMockDom() {
  const listeners = new Map();
  let activeElement = null;
  const elementsById = new Map();
  const allElements = [];

  class MockEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = !!init.bubbles;
      this.cancelable = !!init.cancelable;
      this.composed = !!init.composed;
      this.defaultPrevented = false;
      this.target = null;
      this.currentTarget = null;
      Object.assign(this, init);
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
    stopPropagation() {}
    stopImmediatePropagation() {}
  }

  class MockInputEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.inputType = init.inputType || '';
      this.data = init.data ?? null;
    }
  }

  class MockElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this.style = {};
      this._id = '';
      this._className = '';
      this._value = '';
      this._textContent = '';
      this._listeners = new Map();
      this.isConnected = false;
      this.disabled = false;
      this.readOnly = false;
      this.type = tagName.toUpperCase() === 'INPUT' ? 'text' : '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.dispatched = [];
      this.classList = {
        _set: new Set(),
        add: (...cls) => {
          cls.forEach((c) => this.classList._set.add(c));
          this._className = Array.from(this.classList._set).join(' ');
        },
        remove: (...cls) => {
          cls.forEach((c) => this.classList._set.delete(c));
          this._className = Array.from(this.classList._set).join(' ');
        },
        contains: (c) => this.classList._set.has(c)
      };
    }
    get id() { return this._id; }
    set id(v) {
      if (this._id) elementsById.delete(this._id);
      this._id = String(v);
      if (this._id) elementsById.set(this._id, this);
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v);
      this.classList._set = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    get value() { return this._value; }
    set value(v) {
      this._value = String(v);
      this.selectionStart = this._value.length;
      this.selectionEnd = this._value.length;
    }
    get textContent() {
      if (this._textContent) return this._textContent;
      return this.children.map((c) => c.textContent || '').join(' ');
    }
    set textContent(v) { this._textContent = String(v); }
    get isContentEditable() { return this.getAttribute('contenteditable') === 'true'; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      markConnected(child, true);
      if (!allElements.includes(child)) allElements.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      markConnected(child, false);
      if (child._id) elementsById.delete(child._id);
      return child;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      const parts = selector.split(',').map((s) => s.trim());
      let cur = this;
      while (cur) {
        for (const p of parts) {
          if (matchesSimple(cur, p)) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selector) {
      const list = this.querySelectorAll(selector);
      return list[0] || null;
    }
    querySelectorAll(selector) {
      const parts = selector.split(',').map((s) => s.trim());
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((p) => matchesSimple(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    focus() {
      activeElement = this;
      const ev = new MockEvent('focusin', { bubbles: true });
      ev.target = this;
      document.dispatchEvent(ev);
    }
    setSelectionRange(s, e) {
      this.selectionStart = s;
      this.selectionEnd = e;
    }
    getBoundingClientRect() {
      return { top: 400, left: 10, right: 350, bottom: 520, width: 340, height: 120 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      ev.currentTarget = this;
      this.dispatched.push(ev);
      const arr = this._listeners.get(ev.type) || [];
      for (const fn of [...arr]) fn(ev);
      return !ev.defaultPrevented;
    }
  }

  function markConnected(node, connected) {
    node.isConnected = connected;
    if (node._id) {
      if (connected) elementsById.set(node._id, node);
      else elementsById.delete(node._id);
    }
    for (const ch of node.children || []) markConnected(ch, connected);
  }

  function matchesSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('[')) {
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (!m) return false;
      return m[2] === undefined ? el.hasAttribute(m[1]) : el.getAttribute(m[1]) === m[2];
    }
    if (sel.startsWith('input[type="')) {
      const m = sel.match(/^input\[type="([^"]+)"\]$/);
      if (!m) return false;
      return el.tagName === 'INPUT' && (el.type || 'text') === m[1];
    }
    if (sel === 'input:not([type])') return el.tagName === 'INPUT' && !el.hasAttribute('type');
    if (sel === 'textarea') return el.tagName === 'TEXTAREA';
    if (sel === '[role="textbox"]') return el.getAttribute('role') === 'textbox';
    if (sel === '[contenteditable="true"]') return el.getAttribute('contenteditable') === 'true';
    return el.tagName === sel.toUpperCase();
  }

  const head = new MockElement('head');
  const body = new MockElement('body');
  const documentElement = new MockElement('html');
  documentElement.isConnected = true;
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const document = {
    readyState: 'complete',
    head,
    body,
    documentElement,
    cookie: '',
    get activeElement() { return activeElement; },
    createElement(tag) { return new MockElement(tag); },
    createTextNode(txt) { return { nodeType: 3, textContent: txt }; },
    getElementById(id) { return elementsById.get(id) || null; },
    querySelector(sel) { return documentElement.querySelector(sel); },
    querySelectorAll(sel) { return documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = listeners.get(ev.type) || [];
      for (const fn of [...arr]) fn(ev);
      return !ev.defaultPrevented;
    }
  };

  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };

  const windowObj = {
    document,
    localStorage,
    innerHeight: 800,
    innerWidth: 400,
    location: { search: '', href: 'https://127.0.0.1:45157/' },
    URL,
    URLSearchParams,
    Event: MockEvent,
    InputEvent: MockInputEvent,
    ClipboardEvent: MockEvent,
    DragEvent: MockEvent,
    File: globalThis.File,
    atob: globalThis.atob,
    Uint8Array: globalThis.Uint8Array,
    HTMLTextAreaElement: MockElement,
    HTMLInputElement: MockElement,
    navigator: { maxTouchPoints: 5 },
    console,
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' })
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;

  return { windowObj, document, body, MockElement, MockEvent };
}

// ---------------------------------------------------------------------------
// Clipboard paste
// ---------------------------------------------------------------------------
{
  const { windowObj, document, body } = createMockDom();
  const calls = { clipboardReads: [], hasClipboard: [] };
  let mockClipboardImg = null;

  windowObj.__AG_NATIVE_BRIDGE_TOKEN__ = 'tok-secret-123';
  windowObj.Android = {
    isDesktopMode: () => false,
    setDesktopMode: () => true,
    hasClipboardImage: () => {
      calls.hasClipboard.push(true);
      return !!mockClipboardImg;
    },
    readClipboardImage: (tok) => {
      calls.clipboardReads.push(tok);
      return JSON.stringify(mockClipboardImg || { ok: false, error: 'no_image' });
    }
  };

  const code = fs.readFileSync(path.join(GEN_DIR, 'patches', 'mobile_bridge.js'), 'utf8');
  vm.runInNewContext(code, windowObj);

  assert.equal(typeof windowObj.__agDeliverPastedImage, 'function');
  assert.equal(windowObj.__agMobileBridge.__installed, true);
  assert.equal(typeof windowObj.__agMobileBridge.pasteImageFromClipboard, 'function');
  assert.equal(windowObj.__agMobileBridge.probe().hasComposer, false);
  assert.equal(windowObj.__agMobileBridge.probe().hasAndroid, true);

  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const pastedFiles = [];
  const droppedFiles = [];
  let acceptPaste = true;
  let acceptDrop = true;

  // A textarea standing in for the Lexical composer (findComposer scores
  // it via the placeholder; focus tracking marks it lastEditable).
  const composer = document.createElement('textarea');
  composer.setAttribute('placeholder', 'Ask anything...');
  body.appendChild(composer);
  composer.addEventListener('paste', (ev) => {
    if (!acceptPaste) return;
    const items = Array.from(ev.clipboardData?.items || []);
    const fileItem = items.find((it) => it.kind === 'file');
    if (fileItem) {
      ev.preventDefault();
      pastedFiles.push(fileItem.getAsFile());
    }
  });
  composer.addEventListener('drop', (ev) => {
    if (!acceptDrop) return;
    const files = Array.from(ev.dataTransfer?.files || []);
    if (files.length > 0) {
      ev.preventDefault();
      droppedFiles.push(files[0]);
    }
  });
  // Hidden file input for fallback 2 (accept=image/*, as the real UI has).
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.setAttribute('accept', 'image/*');
  body.appendChild(fileInput);
  let fileInputChanges = 0;
  fileInput.addEventListener('change', () => { fileInputChanges++; });

  // 1. Direct delivery (IME commitContent / OnReceiveContentListener).
  composer.focus();
  const imgRes = windowObj.__agDeliverPastedImage(tinyPngB64, 'image/png', 'screenshot.png');
  assert.equal(imgRes.ok, true);
  assert.equal(imgRes.method, 'paste');
  assert.equal(pastedFiles.length, 1);
  assert.equal(pastedFiles[0].name, 'screenshot.png');
  assert.equal(pastedFiles[0].type, 'image/png');
  assert.equal(droppedFiles.length, 0, 'Must not double-attach via drop when paste was consumed');
  assert.equal(windowObj.__agMobileBridge.probe().imagePastes, 1);
  assert.equal(windowObj.__agMobileBridge.probe().hasComposer, true);

  // 2. Empty WebView paste falls back to Android.readClipboardImage(token).
  mockClipboardImg = { ok: true, base64: tinyPngB64, mime: 'image/jpeg', name: 'clip.jpg' };
  const emptyPaste = new windowObj.Event('paste', { bubbles: true, cancelable: true });
  emptyPaste.clipboardData = { files: [], items: [], getData: () => '' };
  emptyPaste.target = composer;
  document.dispatchEvent(emptyPaste);
  assert.equal(emptyPaste.defaultPrevented, true, 'Empty paste should be intercepted when Android clipboard has image');
  assert.deepEqual(calls.clipboardReads, ['tok-secret-123']);
  assert.equal(pastedFiles.length, 2);
  assert.equal(pastedFiles[1].name, 'clip.jpg');

  // 3. Native WebView paste that already carries an image: no Android read.
  const nativeImgPaste = new windowObj.Event('paste', { bubbles: true, cancelable: true });
  nativeImgPaste.clipboardData = { files: [{ type: 'image/png' }], items: [], getData: () => '' };
  nativeImgPaste.target = composer;
  document.dispatchEvent(nativeImgPaste);
  assert.equal(calls.clipboardReads.length, 1, 'Should not read Android clipboard if WebView already supplied image');
  assert.equal(nativeImgPaste.defaultPrevented, false, 'Native image paste must run untouched');

  // 4. Synthetic paste must never be re-intercepted (no-double-paste guard).
  const synthPaste = new windowObj.Event('paste', { bubbles: true, cancelable: true });
  synthPaste.__agSyntheticPaste = true;
  synthPaste.clipboardData = { files: [], items: [], getData: () => '' };
  synthPaste.target = composer;
  document.dispatchEvent(synthPaste);
  assert.equal(calls.clipboardReads.length, 1, 'Synthetic paste must not re-enter the interceptor');
  assert.equal(synthPaste.defaultPrevented, false);

  // 5a. Text-only paste with no native image: left alone.
  mockClipboardImg = null;
  const textPaste = new windowObj.Event('paste', { bubbles: true, cancelable: true });
  textPaste.clipboardData = { files: [], items: [], getData: (t) => (t === 'text/plain' ? 'hello' : '') };
  textPaste.target = composer;
  document.dispatchEvent(textPaste);
  assert.equal(textPaste.defaultPrevented, false, 'Text paste must run normally when clipboard holds no image');
  assert.equal(calls.clipboardReads.length, 1, 'Text paste must not read the Android clipboard');

  // 5b. Text paste WITH a native image: intercepted, image delivered.
  mockClipboardImg = { ok: true, base64: tinyPngB64, mime: 'image/png', name: 'with-text.png' };
  const textPlusImg = new windowObj.Event('paste', { bubbles: true, cancelable: true });
  textPlusImg.clipboardData = { files: [], items: [], getData: (t) => (t === 'text/plain' ? 'hello' : '') };
  textPlusImg.target = composer;
  document.dispatchEvent(textPlusImg);
  assert.equal(textPlusImg.defaultPrevented, true, 'Image wins over text when native clipboard holds one');
  assert.equal(calls.clipboardReads.length, 2);
  assert.equal(pastedFiles.length, 3);
  assert.equal(pastedFiles[2].name, 'with-text.png');

  // 6a. Composer ignores paste -> drop fallback attaches once.
  acceptPaste = false;
  const dropRes = windowObj.__agDeliverPastedImage(tinyPngB64, 'image/webp', 'fallback.webp');
  assert.equal(dropRes.ok, true);
  assert.equal(dropRes.method, 'drop');
  assert.equal(droppedFiles.length, 1);
  assert.equal(droppedFiles[0].name, 'fallback.webp');

  // 6b. Composer ignores paste AND drop -> <input type="file"> fallback.
  acceptDrop = false;
  const fileRes = windowObj.__agDeliverPastedImage(tinyPngB64, 'image/gif', 'via-input.gif');
  assert.equal(fileRes.ok, true);
  assert.equal(fileRes.method, 'file_input');
  assert.equal(fileInputChanges, 1, 'File input change event must fire');
  assert.equal(fileInput.files[0].name, 'via-input.gif');

  // 7a. Empty clipboard: pasteImageFromClipboard reports no_image.
  acceptPaste = true;
  acceptDrop = true;
  mockClipboardImg = null;
  const emptyRes = windowObj.__agMobileBridge.pasteImageFromClipboard();
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.reason, 'no_image');
  assert.equal(pastedFiles.length, 3, 'Nothing attaches on an empty clipboard');

  // 7b. Non-image clipboard payload (bridge returns ok:false) is not delivered.
  mockClipboardImg = { ok: false, error: 'no_clipboard_image' };
  const nonImgRes = windowObj.__agMobileBridge.pasteImageFromClipboard();
  assert.equal(nonImgRes.ok, false);
  assert.equal(nonImgRes.reason, 'no_clipboard_image');
  assert.equal(pastedFiles.length, 3);

  // 7c. Invalid base64 is rejected, never dispatched.
  const badRes = windowObj.__agDeliverPastedImage('!!!not-base64!!!', 'image/png', 'bad.png');
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'invalid_base64');
  assert.equal(pastedFiles.length, 3);

  // 8. Object payload form {base64, mime, name} works.
  mockClipboardImg = null;
  const objRes = windowObj.__agDeliverPastedImage({ base64: tinyPngB64, mime: 'image/png', name: 'obj.png' });
  assert.equal(objRes.ok, true);
  assert.equal(objRes.method, 'paste');
  assert.equal(pastedFiles.length, 4);
  assert.equal(pastedFiles[3].name, 'obj.png');

  // 9. Second load is a no-op (__installed guard) and state survives.
  const pastesBefore = windowObj.__agMobileBridge.probe().imagePastes;
  vm.runInNewContext(code, windowObj);
  assert.equal(windowObj.__agMobileBridge.probe().imagePastes, pastesBefore);
  assert.equal(typeof windowObj.__agDeliverPastedImage, 'function');

  console.log('test_clipboard_paste.mjs: OK');
}
