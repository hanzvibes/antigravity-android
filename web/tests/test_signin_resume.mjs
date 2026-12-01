// test_signin_resume.mjs - runtime test for the #20 sign-in-screen remainder.
//
// The upstream issue #20 reporter was signed in and using the app when it
// suddenly showed "Welcome to Antigravity App / Continue with Google",
// while the OAuth token file was byte-identical before and after and
// removing the app from Recents restored everything without re-signing
// in. The session was alive; the web UI wrongly decided it was signed
// out. The wrong trigger is in the minified auth validator `zJ`
// (LsAuthService, `var Cib=class`, XState machine `Ofa`): a
// `getAuthStatus` reply of `hasValidAuth:false` with no `failureDetails`
// misses upstream's narrow `generalError` carve-out (:5510) and falls
// through `Aib -> AJ -> xJ` to SIGN_OUT at once -- even for a live
// signed-in session, with zero retries -- while the same function's
// catch branch already treats thrown network errors as transient and
// never disturbs a live session over them. (The core returns that
// ambiguous shape when its own auth checks cannot reach Google: the
// reporter's core.log shows peopleInfo/profile-picture fetches failing
// on DNS in the minute the welcome screen appeared.)
//
// This test runs the REAL `zJ`/`Aib`/`AJ`/`xJ`/`yJ`/`yib`/`xib`/`zib`/
// `qib`/`vJ`/`jib` functions, extracted verbatim from a main.js bundle,
// in a vm sandbox with a stubbed auth service, and proves the patched
// decision logic:
//
//   1. signed-in + ambiguous auth result: NO sign-out, session kept
//   2. signed-in + ambiguous, then valid on retry: NO sign-out, the
//      retry backoff is honoured (2s, 4s), session kept
//   3. boot ("uninitialized") + ambiguous past all retries: sign-out
//      still happens (a genuinely unsigned-in boot reaches welcome)
//   4. signed-in + structured failureDetails (projectRequired): the
//      project picker is shown, NO sign-out (known failures unchanged)
//   5. signed-in + valid auth: nothing happens (no spurious events)
//   6. signed-in + hasToken:false: sign-out still happens (that branch
//      is deliberately unchanged -- the core affirmatively reporting no
//      token is a real sign-out signal)
//   7. signed-in + getAuthStatus throwing a network error: NO sign-out
//      (catch branch unchanged)
//   8. session id changing mid-retry: no further validation, NO sign-out
//   9. boot + valid auth: AUTH_SUCCESS still signs in (happy path intact)
//  10. signed-in + generalError + network uiMessage: no sign-out
//      (upstream carve-out, :5510 -- recorded, not retried)
//  11. signed-in + generalError + non-network uiMessage: SET_ERROR,
//      NO sign-out (AJ, :5516)
//  12. signed-in + missing authResult: NO sign-out, session kept
//      (the ambiguous arm also covers a missing authResult)
//
// The same scenarios FAIL on the unpatched bundle (scenario 1 signs out
// immediately), so test_signin_resume.py runs this file against both the
// rebuilt generated/main.js (must pass) and pristine web/main.js (must
// fail) as a negative control.
//
// Run: node web/tests/test_signin_resume.mjs [path/to/main.js]
// (also driven by web/tests/test_signin_resume.py)

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = process.argv[2] || path.join(root, 'generated', 'main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) {
  if (!cond) throw new Error('assert: ' + msg);
}

// --- extract the real auth functions from the bundle ---------------------
// They sit adjacent in main.js: wib, xib, yib, xJ, yJ, zJ, zib, Aib, AJ, Bib
// (:5505-:5517), with the small helpers uJ/jib/vJ (:5495) and qib (:5501)
// nearby. Every marker below was verified count-1 on the 2.35.2 bundle;
// bare names are NOT unique (e.g. `function qib(a){` occurs 2x), so the
// markers use the full distinctive signatures.
const src = fs.readFileSync(bundlePath, 'utf8');
function slice(fromMarker, toMarker, label) {
  const a = src.indexOf(fromMarker);
  assert(a !== -1, label + ': start marker missing in ' + bundlePath);
  assert(src.indexOf(fromMarker, a + 1) === -1, label + ': start marker not unique');
  const b = src.indexOf(toMarker, a + fromMarker.length);
  assert(b !== -1, label + ': end marker missing in ' + bundlePath);
  return src.slice(a, b);
}
const extracted = [
  slice('var uJ={active:!1,authUrl:"",mode:"none"}', 'function jib(a){', 'uJ'),
  slice('function jib(a){', 'function kib(a,b){', 'jib'),
  slice('function vJ(a){', 'function lib(a){', 'vJ'),
  slice(
    'function qib(a){return a instanceof vh?rh[a.code]:"non_connect_error"}',
    'function rib(a){',
    'qib',
  ),
  // One contiguous span: wib (the xib substring list), xib, yib, xJ, yJ,
  // zJ, zib, Aib, AJ, Bib.
  slice('const wib=', 'function xib(a){', 'wib'),
  slice('function xib(a){', 'var Cib=class{', 'auth-span'),
].join('\n');

// --- sandbox: identity `e` is the real bundle helper ---------------------
// The bundle opens with `function e(a){return a}`; zJ/Aib/AJ capture it
// as `var c=e,d=e`, so the identity stub below runs the real logic
// exactly. `vh` is the ConnectError class (yib/qib check instanceof +
// code); `rh` maps codes to names for qib; `Qg`/`Pg` are the error/analytics
// enums zJ/AJ/yJ touch; `sib` is the analytics fire-event helper.
const delays = [];
const sandbox = {
  console: { log: () => {}, warn: () => {}, error: (...a) => console.error(...a) },
  setTimeout: (fn, ms) => {
    delays.push(ms);
    return setTimeout(fn, 0); // fast-forward backoff; delays are asserted
  },
  clearTimeout,
  Promise,
  Error,
  // yib checks `instanceof vh && (code===14||2||4)` for ConnectRPC errors.
  vh: class vh extends Error {
    constructor(msg, code = 2) {
      super(msg);
      this.code = code;
    }
  },
  rh: { 2: 'Unknown', 4: 'DeadlineExceeded', 14: 'Unavailable' },
  Qg: { AUTH_STATUS_VALIDATION_FAILED: 'auth_status_validation_failed' },
  Pg: { AUTH_BOUNCED: 'AUTH_BOUNCED' },
  sib: () => {},
  e: (a) => a,
};
sandbox.window = sandbox;
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(extracted, sandbox, { filename: 'auth-extract.js' });

// --- stubbed auth service -------------------------------------------------
// Mirrors the LsAuthService shape zJ touches: _lsClient, _authState
// (plain {state, context} object -- no provider indirection any more),
// _authActor, broadcastChannel (null), isLoggingOut, sessionTracker
// (oib shape: `id` getter over currentId, setSnapshot, loginRpcId),
// startupAuth (uib shape: attempts, hasToken, lastErrorCode, fallback),
// recordError. The _authActor.send stub updates _authState synchronously,
// mirroring the real XState subscription in the Cib constructor.
function makeService({ state, hasToken, authStatus }) {
  const sent = [];
  const recordedErrors = [];
  let tokenCalls = 0;
  let statusCalls = 0;
  const svc = {
    isLoggingOut: false,
    broadcastChannel: null,
    startupAuth: {
      attempts: 0,
      hasToken: 'unknown',
      lastErrorCode: 'none',
      fallback: undefined,
      finish() {},
    },
    sessionTracker: {
      currentId: 1,
      loginRpcId: null,
      onSuperseded: undefined,
      get id() {
        return this.currentId;
      },
      setSnapshot() {},
    },
    _authState: {
      state,
      // Matches VALID below, so a signed-in + valid re-validation sends
      // no spurious AUTH_SUCCESS (scenario 2/5).
      context: {
        grantedScopes: [],
        isGcpTos: false,
        project: 'p',
        location: 'us',
        authMode: undefined,
      },
    },
    _lsClient: {
      hasAuthToken: async () => {
        tokenCalls++;
        const v = typeof hasToken === 'function' ? hasToken() : hasToken;
        if (v instanceof Error) throw v;
        return { hasToken: v };
      },
      getAuthStatus: async () => {
        statusCalls++;
        const v =
          typeof authStatus === 'function' ? authStatus(statusCalls) : authStatus;
        if (v instanceof Error) throw v;
        return { authResult: v };
      },
      listLicenses: async () => ({ licenses: [] }),
    },
    _authActor: {
      send: (ev) => {
        sent.push(ev);
        if (ev.type === 'SIGN_OUT') svc._authState.state = 'signedOut';
        if (ev.type === 'AUTH_SUCCESS') svc._authState.state = 'signedIn';
      },
    },
    recordError: (name, err) => {
      recordedErrors.push({ name, message: err instanceof Error ? err.message : String(err) });
    },
  };
  return {
    svc,
    sent,
    recordedErrors,
    get state() {
      return svc._authState.state;
    },
    get tokenCalls() {
      return tokenCalls;
    },
    get statusCalls() {
      return statusCalls;
    },
  };
}

const AMBIGUOUS = { hasValidAuth: false }; // no failureDetails: the #20 shape
const VALID = { hasValidAuth: true, projectId: 'p', location: 'us', grantedScopes: [] };

function signOuts(sent) {
  return sent.filter((e) => e.type === 'SIGN_OUT');
}

// 1. Signed-in + ambiguous auth result (b=0): session is kept.
{
  delays.length = 0;
  const t = makeService({ state: 'signedIn', hasToken: true, authStatus: AMBIGUOUS });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '1: ambiguous result must NOT sign out a live session');
  assert(t.state === 'signedIn', '1: state must stay signedIn');
  assert(t.statusCalls === 1, '1: b=0 means no retry, got ' + t.statusCalls + ' calls');
  assert(
    t.recordedErrors.some(
      (e) =>
        e.name === 'auth_status_validation_failed' &&
        e.message.includes('without failureDetails'),
    ),
    '1: ambiguous result must be recorded as auth_status_validation_failed, got ' +
      JSON.stringify(t.recordedErrors),
  );
}

// 2. Signed-in + ambiguous, then valid on retry (b=3): recovered, no sign-out.
{
  delays.length = 0;
  const t = makeService({
    state: 'signedIn',
    hasToken: true,
    authStatus: (n) => (n < 3 ? AMBIGUOUS : VALID),
  });
  await vm.runInContext('zJ', sandbox)(t.svc, 3);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '2: retry recovery must NOT sign out');
  assert(t.state === 'signedIn', '2: state must stay signedIn');
  assert(t.statusCalls === 3, '2: expected 3 getAuthStatus calls, got ' + t.statusCalls);
  assert(
    JSON.stringify(delays) === JSON.stringify([2000, 4000]),
    '2: backoff must be 2s then 4s, got ' + JSON.stringify(delays),
  );
  assert(
    !t.sent.some((e) => e.type === 'AUTH_SUCCESS'),
    '2: no AUTH_SUCCESS while already signedIn',
  );
}

// 3. Boot ("uninitialized") + always ambiguous (b=4): sign-out preserved.
{
  delays.length = 0;
  const t = makeService({ state: 'uninitialized', hasToken: true, authStatus: AMBIGUOUS });
  await vm.runInContext('zJ', sandbox)(t.svc, 4);
  await sleep(10);
  assert(signOuts(t.sent).length === 1, '3: boot must still sign out after retries are spent');
  assert(t.state === 'signedOut', '3: boot state must become signedOut');
  assert(t.statusCalls === 5, '3: expected 5 getAuthStatus calls, got ' + t.statusCalls);
  assert(
    JSON.stringify(delays) === JSON.stringify([1000, 2000, 4000, 8000]),
    '3: backoff must be 1s/2s/4s/8s, got ' + JSON.stringify(delays),
  );
  assert(t.svc.startupAuth.attempts === 5, '3: startupAuth.attempts must be 5, got ' + t.svc.startupAuth.attempts);
}

// 4. Signed-in + structured failureDetails: project picker, no sign-out.
{
  const t = makeService({
    state: 'signedIn',
    hasToken: true,
    authStatus: { hasValidAuth: false, failureDetails: { case: 'projectRequired' } },
  });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '4: projectRequired must NOT sign out');
  assert(
    t.sent.some((e) => e.type === 'SHOW_PROJECT_PICKER'),
    '4: projectRequired must show the project picker',
  );
}

// 5. Signed-in + valid auth: nothing happens.
{
  const t = makeService({ state: 'signedIn', hasToken: true, authStatus: VALID });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(t.sent.length === 0, '5: valid auth while signedIn must send nothing');
  assert(t.state === 'signedIn', '5: state must stay signedIn');
}

// 6. Signed-in + hasToken:false: sign-out unchanged (deliberate scope).
{
  const t = makeService({ state: 'signedIn', hasToken: false, authStatus: VALID });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 1, '6: hasToken:false must still sign out');
  assert(t.state === 'signedOut', '6: state must become signedOut');
}

// 7. Signed-in + getAuthStatus throwing a network error: no sign-out.
{
  const t = makeService({
    state: 'signedIn',
    hasToken: true,
    authStatus: new Error('Failed to fetch'),
  });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '7: thrown network error must NOT sign out');
  assert(t.state === 'signedIn', '7: state must stay signedIn');
  assert(
    t.recordedErrors.some((e) => e.name === 'auth_status_validation_failed'),
    '7: thrown error must be recorded as auth_status_validation_failed',
  );
}

// 8. Session id changing mid-retry: validation stops, no sign-out.
{
  delays.length = 0;
  const t = makeService({ state: 'signedIn', hasToken: true, authStatus: AMBIGUOUS });
  const origStatus = t.svc._lsClient.getAuthStatus;
  t.svc._lsClient.getAuthStatus = async (...a) => {
    const r = await origStatus(...a);
    t.svc.sessionTracker.currentId++; // a concurrent login/logout invalidates this run
    return r;
  };
  await vm.runInContext('zJ', sandbox)(t.svc, 3);
  await sleep(10);
  assert(t.statusCalls === 1, '8: stale session must not re-validate, got ' + t.statusCalls);
  assert(signOuts(t.sent).length === 0, '8: stale session must NOT sign out');
}

// 9. Boot + valid auth: AUTH_SUCCESS still signs in (happy path intact).
{
  const t = makeService({ state: 'uninitialized', hasToken: true, authStatus: VALID });
  await vm.runInContext('zJ', sandbox)(t.svc, 4);
  await sleep(10);
  assert(
    t.sent.some((e) => e.type === 'AUTH_SUCCESS'),
    '9: boot with valid auth must send AUTH_SUCCESS',
  );
  assert(t.state === 'signedIn', '9: boot state must become signedIn');
  assert(signOuts(t.sent).length === 0, '9: boot with valid auth must NOT sign out');
}

// 10. Signed-in + generalError + network uiMessage: upstream carve-out,
//     no sign-out, recorded (not retried).
{
  const t = makeService({
    state: 'signedIn',
    hasToken: true,
    authStatus: {
      hasValidAuth: false,
      failureDetails: { case: 'generalError' },
      uiMessage: 'i/o timeout',
    },
  });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '10: generalError + network message must NOT sign out');
  assert(t.state === 'signedIn', '10: state must stay signedIn');
  assert(t.statusCalls === 1, '10: carve-out must not retry, got ' + t.statusCalls + ' calls');
  assert(
    t.recordedErrors.some(
      (e) => e.name === 'auth_status_validation_failed' && e.message === 'i/o timeout',
    ),
    '10: carve-out must record the uiMessage, got ' + JSON.stringify(t.recordedErrors),
  );
}

// 11. Signed-in + generalError + non-network uiMessage: SET_ERROR, no sign-out.
{
  const t = makeService({
    state: 'signedIn',
    hasToken: true,
    authStatus: {
      hasValidAuth: false,
      failureDetails: { case: 'generalError' },
      uiMessage: 'Something went wrong',
    },
  });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '11: generalError + plain message must NOT sign out');
  assert(
    t.sent.some((e) => e.type === 'SET_ERROR' && e.message === 'Something went wrong'),
    '11: generalError + plain message must send SET_ERROR, got ' + JSON.stringify(t.sent),
  );
}

// 12. Signed-in + missing authResult: NO sign-out, session kept.
{
  const t = makeService({ state: 'signedIn', hasToken: true, authStatus: undefined });
  await vm.runInContext('zJ', sandbox)(t.svc, 0);
  await sleep(10);
  assert(signOuts(t.sent).length === 0, '12: missing authResult must NOT sign out');
  assert(t.state === 'signedIn', '12: state must stay signedIn');
  assert(t.statusCalls === 1, '12: b=0 means no retry, got ' + t.statusCalls + ' calls');
  assert(
    t.recordedErrors.some((e) => e.message.includes('without failureDetails')),
    '12: missing authResult must be recorded as ambiguous, got ' +
      JSON.stringify(t.recordedErrors),
  );
}

console.log('test_signin_resume.mjs: OK (' + bundlePath + ')');
