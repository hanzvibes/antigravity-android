#!/usr/bin/env node
/**
 * web/tests/test_voice_mode.mjs
 * Voice Mode (refresh #42 Slice 5 / PR #27, ported from upstream PR #37 §1c).
 *
 * Drives web/generated/patches/mobile_bridge.js (clipboard + voice bundle:
 * config.js + composer.js + voice.js + clipboard_image.js + public-api.js)
 * in a node:vm sandbox with a stub DOM, and proves:
 *   1. Voice globals + __agMobileBridge voice methods exist; probe() reports
 *      the voice fields.
 *   2. No voice service auto-start on load (no-voice-by-default).
 *   3. Opening a /voice/ws WebSocket starts the native VoiceForegroundService;
 *      closing the last one stops it; a non-voice socket does not start it.
 *   4. Mic tracks from getUserMedia are observed; muting via
 *      __agVoiceServiceStateChanged disables live tracks, and tracks opened
 *      while muted start disabled.
 *   5. Dictation delivery: final text inserts into the composer and bumps
 *      voiceDeliveries; interim text sets dictating/voiceInterim without
 *      inserting; empty final text reports empty_transcript.
 *   6. No-composer fallback (the PR #27 adaptation): final text with no
 *      composer returns {ok:false, reason:'no_composer'} instead of
 *      throwing on the unported share.js deliverSharedPayload().
 *   7. A service stop from the notification shade (state active:false)
 *      closes open /voice/ws sockets.
 *   8. start/stopVoiceDictation go through Android with the native token;
 *      without the Android methods they report bridge_unavailable.
 *   9. __agVoiceDictationStateChanged updates dictating state and never
 *      throws when the unported controls.js toast is absent.
 *  10. Second load is a no-op (__installed guard); the WebSocket wrapper
 *      is not double-wrapped.
 *
 * Deliberately NOT covered here: the Quick Controls dictation button and
 * drawer (controls.js is NOT ported — dictation has no UI trigger in this
 * slice, only the bridge entry points); the native Java service itself
 * (covered by test_voice_mode.py via javap + manifest/gateway asserts).
 *
 * Mock DOM adapted from test_clipboard_paste.mjs, with WebSocket,
 * mediaDevices.getUserMedia, CustomEvent and window.dispatchEvent added.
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

  class MockCustomEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.detail = init.detail;
    }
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

  // Mock WebSocket: constructable, listener-based, with an _open()/_fail()
  // test driver. readyState follows the real constants.
  class MockWebSocket {
    constructor(url, protocols) {
      this.url = String(url);
      this.protocols = protocols;
      this.readyState = MockWebSocket.CONNECTING;
      this.binaryType = 'blob';
      this._listeners = new Map();
      this.closed = null;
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
    _fire(type) {
      const arr = this._listeners.get(type) || [];
      for (const fn of [...arr]) fn({ type, target: this });
    }
    _open() {
      this.readyState = MockWebSocket.OPEN;
      this._fire('open');
    }
    _fail() {
      this.readyState = MockWebSocket.CLOSED;
      this._fire('error');
    }
    close(code, reason) {
      this.closed = { code, reason };
      this.readyState = MockWebSocket.CLOSED;
      this._fire('close');
    }
    send() {}
  }
  MockWebSocket.CONNECTING = 0;
  MockWebSocket.OPEN = 1;
  MockWebSocket.CLOSING = 2;
  MockWebSocket.CLOSED = 3;

  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };

  const micTracks = [];
  function makeMicTrack() {
    const track = {
      enabled: true,
      readyState: 'live',
      addEventListener() {}
    };
    micTracks.push(track);
    return track;
  }

  const windowListeners = new Map();
  const windowEvents = [];
  const windowObj = {
    document,
    localStorage,
    innerHeight: 800,
    innerWidth: 400,
    location: { search: '', href: 'https://127.0.0.1:45157/' },
    URL,
    URLSearchParams,
    Event: MockEvent,
    CustomEvent: MockCustomEvent,
    InputEvent: MockInputEvent,
    ClipboardEvent: MockEvent,
    DragEvent: MockEvent,
    File: globalThis.File,
    atob: globalThis.atob,
    Uint8Array: globalThis.Uint8Array,
    HTMLTextAreaElement: MockElement,
    HTMLInputElement: MockElement,
    WebSocket: MockWebSocket,
    navigator: {
      maxTouchPoints: 5,
      mediaDevices: {
        getUserMedia: (constraints) => {
          if (!constraints || !constraints.audio) {
            return Promise.reject(new Error('audio not requested'));
          }
          const track = makeMicTrack();
          return Promise.resolve({ getAudioTracks: () => [track] });
        }
      }
    },
    console,
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      windowEvents.push(ev);
      const arr = windowListeners.get(ev.type) || [];
      for (const fn of [...arr]) fn(ev);
      return true;
    }
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;

  return { windowObj, document, body, MockElement, MockEvent, MockWebSocket, micTracks, windowEvents };
}

// ---------------------------------------------------------------------------
// Voice Mode
// ---------------------------------------------------------------------------
const code = fs.readFileSync(path.join(GEN_DIR, 'patches', 'mobile_bridge.js'), 'utf8');

{
  const { windowObj, document, body, micTracks, windowEvents } = createMockDom();
  const calls = {
    startVoiceService: [], stopVoiceService: [], setVoiceMuted: [],
    startVoiceDictation: [], stopVoiceDictation: []
  };
  let serviceActive = false;
  let serviceMuted = false;
  let dictating = false;

  windowObj.__AG_NATIVE_BRIDGE_TOKEN__ = 'tok-secret-123';
  windowObj.Android = {
    isDesktopMode: () => false,
    setDesktopMode: () => true,
    startVoiceService: (tok) => { calls.startVoiceService.push(tok); serviceActive = true; return true; },
    stopVoiceService: (tok) => { calls.stopVoiceService.push(tok); serviceActive = false; serviceMuted = false; return true; },
    setVoiceMuted: (tok, muted) => { calls.setVoiceMuted.push([tok, muted]); serviceMuted = muted; return true; },
    isVoiceServiceActive: () => serviceActive,
    isVoiceMuted: () => serviceMuted,
    startVoiceDictation: (tok) => { calls.startVoiceDictation.push(tok); dictating = true; return true; },
    stopVoiceDictation: (tok) => { calls.stopVoiceDictation.push(tok); dictating = false; return true; },
    isVoiceDictating: () => dictating
  };

  vm.runInNewContext(code, windowObj);

  // 1. Voice globals + bridge methods + probe fields exist.
  assert.equal(typeof windowObj.__agDeliverVoiceText, 'function');
  assert.equal(typeof windowObj.__agVoiceDictationStateChanged, 'function');
  assert.equal(typeof windowObj.__agVoiceServiceStateChanged, 'function');
  for (const m of ['startVoiceService', 'stopVoiceService', 'setVoiceMuted',
    'startVoiceDictation', 'stopVoiceDictation', 'isVoiceServiceActive',
    'deliverVoiceText', 'onVoiceDictationStateChanged', 'onVoiceServiceStateChanged']) {
    assert.equal(typeof windowObj.__agMobileBridge[m], 'function', m);
  }
  const probe0 = windowObj.__agMobileBridge.probe();
  assert.equal(probe0.voiceDeliveries, 0);
  assert.equal(probe0.dictating, false);
  assert.equal(probe0.voiceServiceActive, false);
  assert.equal(probe0.voiceServiceMuted, false);
  assert.equal(probe0.activeVoiceSockets, 0);

  // 2. No voice service auto-start on load.
  assert.deepEqual(calls.startVoiceService, [], 'Voice must not auto-start on bundle load');

  // 3a. Non-voice socket does not start the service.
  const other = new windowObj.WebSocket('wss://127.0.0.1:45158/other');
  other._open();
  assert.deepEqual(calls.startVoiceService, []);
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 0);

  // 3b. /voice/ws open starts the native service (once for the first socket).
  const ws1 = new windowObj.WebSocket('wss://127.0.0.1:45158/voice/ws?conversation_id=abc');
  const ws2 = new windowObj.WebSocket('ws://127.0.0.1:45158/voice/ws');
  ws1._open();
  assert.deepEqual(calls.startVoiceService, ['tok-secret-123']);
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 1);
  assert.equal(windowObj.__agMobileBridge.probe().voiceServiceActive, true);
  ws2._open();
  assert.equal(calls.startVoiceService.length, 1, 'Second voice socket must not re-start the service');
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 2);

  // 3c. Closing one socket keeps the service; closing the last stops it.
  ws1.close(1000, 'done');
  assert.deepEqual(calls.stopVoiceService, []);
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 1);
  ws2.close(1000, 'done');
  assert.deepEqual(calls.stopVoiceService, ['tok-secret-123']);
  assert.equal(windowObj.__agMobileBridge.probe().voiceServiceActive, false);
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 0);

  // 3d. A failed voice socket also ends the session.
  const ws3 = new windowObj.WebSocket('wss://127.0.0.1:45158/voice/ws');
  ws3._open();
  assert.equal(calls.startVoiceService.length, 2);
  ws3._fail();
  assert.equal(calls.stopVoiceService.length, 2);

  // 4. Mic tracks: observed via getUserMedia, muted when the service mutes.
  const stream = await windowObj.navigator.mediaDevices.getUserMedia({ audio: true });
  const track = stream.getAudioTracks()[0];
  assert.equal(micTracks.length, 1);
  assert.equal(track.enabled, true, 'Track starts enabled while unmuted');
  windowObj.__agVoiceServiceStateChanged({ active: true, muted: true });
  assert.equal(track.enabled, false, 'Mute must disable live mic tracks');
  assert.equal(windowObj.__agMobileBridge.probe().voiceServiceMuted, true);
  assert.equal(windowEvents[windowEvents.length - 1].type, 'ag-voice-service-state');
  const stream2 = await windowObj.navigator.mediaDevices.getUserMedia({ audio: true });
  assert.equal(stream2.getAudioTracks()[0].enabled, false, 'Tracks opened while muted start disabled');
  windowObj.__agVoiceServiceStateChanged({ active: true, muted: false });
  assert.equal(track.enabled, true, 'Unmute must re-enable live mic tracks');

  // 5. Dictation delivery into the composer.
  const composer = document.createElement('textarea');
  composer.setAttribute('placeholder', 'Ask anything...');
  body.appendChild(composer);
  composer.focus();
  const interim = windowObj.__agDeliverVoiceText('halo du', false);
  assert.equal(interim.ok, true);
  assert.equal(interim.interim, true);
  assert.equal(composer.value, '', 'Interim text must not be inserted');
  assert.equal(windowObj.__agMobileBridge.probe().dictating, true);
  const fin = windowObj.__agDeliverVoiceText('halo dunia', true);
  assert.equal(fin.ok, true);
  assert.equal(fin.inserted, true);
  assert.equal(composer.value, 'halo dunia');
  assert.equal(windowObj.__agMobileBridge.probe().voiceDeliveries, 1);
  assert.equal(windowObj.__agMobileBridge.probe().dictating, false);
  const empty = windowObj.__agDeliverVoiceText('   ', true);
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty_transcript');
  assert.equal(composer.value, 'halo dunia', 'Empty transcript must not touch the composer');

  // 7. Service stop from the notification shade closes open voice sockets.
  const ws4 = new windowObj.WebSocket('wss://127.0.0.1:45158/voice/ws');
  ws4._open();
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 1);
  windowObj.__agVoiceServiceStateChanged({ active: false, muted: false });
  assert.deepEqual(ws4.closed, { code: 1000, reason: 'stopped_from_notification' });
  assert.equal(windowObj.__agMobileBridge.probe().activeVoiceSockets, 0);

  // 8. Dictation bridge calls carry the native token.
  const dStart = windowObj.__agMobileBridge.startVoiceDictation();
  assert.equal(dStart.ok, true);
  assert.deepEqual(calls.startVoiceDictation, ['tok-secret-123']);
  const dStop = windowObj.__agMobileBridge.stopVoiceDictation();
  assert.equal(dStop.ok, true);
  assert.deepEqual(calls.stopVoiceDictation, ['tok-secret-123']);
  const mute = windowObj.__agMobileBridge.setVoiceMuted(true);
  assert.equal(mute.ok, true);
  assert.equal(mute.muted, true);
  assert.deepEqual(calls.setVoiceMuted, [['tok-secret-123', true]]);

  // 9. Dictation state callback updates state and never throws without a toast.
  windowObj.__agVoiceDictationStateChanged({ listening: true, error: null });
  assert.equal(windowObj.__agMobileBridge.probe().dictating, true);
  windowObj.__agVoiceDictationStateChanged({ listening: false, error: 'no_match' });
  assert.equal(windowObj.__agMobileBridge.probe().dictating, false);
  windowObj.__agVoiceDictationStateChanged('not json');
  assert.equal(windowObj.__agMobileBridge.probe().dictating, false);

  // 10. Second load is a no-op; the WebSocket wrapper is not double-wrapped.
  const startsBefore = calls.startVoiceService.length;
  vm.runInNewContext(code, windowObj);
  assert.equal(calls.startVoiceService.length, startsBefore);
  assert.equal(windowObj.WebSocket.__agVoiceWrapped, true);
  assert.equal(windowObj.__agMobileBridge.probe().voiceDeliveries, 1, 'State survives a second load');

  console.log('test_voice_mode.mjs: OK');
}

// 6. No-composer fallback: a fresh context with no composer element.
{
  const { windowObj } = createMockDom();
  windowObj.__AG_NATIVE_BRIDGE_TOKEN__ = 'tok-secret-123';
  windowObj.Android = {
    isDesktopMode: () => false,
    setDesktopMode: () => true
  };
  vm.runInNewContext(code, windowObj);
  let res;
  assert.doesNotThrow(() => {
    res = windowObj.__agDeliverVoiceText('hello', true);
  }, 'Final delivery with no composer must not throw (no share.js in this slice)');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no_composer');
}

// 8b. Without the Android voice methods, the bridge reports bridge_unavailable.
{
  const { windowObj } = createMockDom();
  windowObj.Android = {
    isDesktopMode: () => false,
    setDesktopMode: () => true
  };
  vm.runInNewContext(code, windowObj);
  assert.equal(windowObj.__agMobileBridge.startVoiceService().ok, false);
  assert.equal(windowObj.__agMobileBridge.startVoiceService().reason, 'bridge_unavailable');
  assert.equal(windowObj.__agMobileBridge.startVoiceDictation().ok, false);
  assert.equal(windowObj.__agMobileBridge.startVoiceDictation().reason, 'bridge_unavailable');
  assert.equal(windowObj.__agMobileBridge.probe().voiceServiceActive, false);
}

console.log('test_voice_mode.mjs: ALL OK');
