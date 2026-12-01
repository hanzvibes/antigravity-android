// test_stop_button.mjs — node harness for the stop-button fix (upstream #23).
//
// Upstream issue #23: tapping Stop while the executor is already dead
// fails with "Executor is not currently running", the catch only toasts
// "Failed to stop agent", and the UI stays stuck on "Working" because the
// streamed agent state never leaves RUNNING. The patch (web/patch_main.py,
// STOP_HUNKS, re-derived for the 2.35.2 bundle in PR #24 Slice 2)
// distinguishes that error in both stop handlers:
//   - Jad (composer stop button): "Agent already stopped" toast + a
//     requestPageUpdate re-sync through the agent-state provider
//     (captured at render time from the xK step-handler context);
//     any other error keeps the "Failed to stop agent" toast, no re-sync.
//   - ea (conversation-list item stop): the same toast distinction
//     (it renders outside the conversation's cascade context, so it has
//     no provider handle to re-sync with).
//
// Unlike the other .mjs harnesses, this one does NOT re-implement the
// logic: it extracts the real patched Jad and ea statements from the
// generated bundle (web/generated/main.js — rebuild with web/build.sh
// first) and executes them in a node vm with stubbed dependencies, so
// the assertions run against the code that actually ships. If the bundle
// is unpatched the extraction fails with a clear message.
//
// Caveat (mirrors the patch's honest limitation): on the main path an
// "already canceling" rejection is swallowed inside Iad before it can
// reach the Jad catch, so the toast+resync branch fires for the
// forceStop branch and for dead-executor text. The harness models
// Iad's swallow in its `l` stub (case 8): a cancel that rejects
// "already canceling" through `l` resolves silently, exactly as the
// real Iad does. The forceStop branch (`k`) has no such swallow, so
// case 2 exercises the toast+resync there.
//
// The stubs model the bundle's collaborators faithfully for this flow:
//   - e (async-work tracker) as identity: in the handler it only wraps
//     promises for tracking (r(await q(...))), which cannot affect the
//     stop/resync branching tested here.
//   - Jo as the real formatter (:2096): Error/string message, the
//     "Rpc failed due to xhr error" special case, "[...]" prefix strip,
//     the wva gRPC status prefix strip, then capitalise.
//   - Iad's result (l) / forceStopCascadeTree (k) as stubs that resolve
//     or reject with a ConnectError-shaped Error per case.
//   - stopStateProvider as the agent-state provider handle (its
//     requestPageUpdate is the read-only re-sync RPC), delivered via
//     the xK context value E.useContext returns.
//
// Run: node web/tests/test_stop_button.mjs [path/to/generated/main.js]
// (also driven by web/tests/test_stop_button.py)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const BUNDLE = process.argv[2] || new URL('../generated/main.js', import.meta.url);
const src = readFileSync(BUNDLE, 'utf8');

// ---------------------------------------------------------------- extraction
// The patched statements, located by their unique heads and their exact
// (patched) dependency-array tails. An unpatched bundle has neither
// patched tail, so extraction fails loudly instead of testing stale code.
function extract(head, tail, what) {
  const start = src.indexOf(head);
  assert.notEqual(start, -1, `${what}: head not found — is the bundle patched? run web/build.sh`);
  const end = src.indexOf(tail, start);
  assert.notEqual(end, -1, `${what}: patched tail not found — is the bundle patched? run web/build.sh`);
  return src.slice(start, end + tail.length);
}

const JAD_HEAD = 'function Jad(a,b){var c=b?.stopTree??!1';
const JAD_TAIL = '},[a,c,d,f,g,h,k,l,m,n,p,stopStateProvider])};';
const jadSrc = extract(JAD_HEAD, JAD_TAIL, 'Jad');
assert.ok(jadSrc.includes('Agent already stopped'), 'Jad must carry the already-stopped branch');
assert.ok(jadSrc.includes('stopStateProvider.requestPageUpdate()'), 'Jad must re-sync via the provider');
assert.ok(
  jadSrc.includes('/already canceling|executor is not currently running/i'),
  'Jad must match the server error text',
);

const EA_HEAD = 'ea=(0,E.useCallback)(async Z=>{var ba=e,oa=e;try{Z?.stopPropagation();H1(z).cancel(a,"stopped");';
const EA_TAIL = '},[a,z,h,n,c])';
const eaSrc = extract(EA_HEAD, EA_TAIL, 'ea');
assert.ok(eaSrc.includes('Agent already stopped'), 'ea must carry the already-stopped branch');
assert.ok(
  eaSrc.includes('/already canceling|executor is not currently running/i'),
  'ea must match the server error text',
);

// ---------------------------------------------------------------- Jo model
// Mirrors the bundle's Jo() (:2096) for Error/string inputs: message
// extraction, the xhr special case, "[...]" prefix strip, the wva gRPC
// status prefix strip, then capitalise the first letter.
const GRPC_PREFIX = /^(canceled|unknown|invalid_argument|deadline_exceeded|not_found|already_exists|permission_denied|resource_exhausted|failed_precondition|aborted|out_of_range|unimplemented|internal|unavailable|data_loss|unauthenticated):\s*/i;
function Jo(a) {
  let m = a instanceof Error ? a.message : typeof a === 'string' ? a : String(a);
  if (m.includes('Rpc failed due to xhr error')) return 'Network error. Check your connection and try again.';
  m = m.replace(/^\[.*?\]\s*/, '').replace(GRPC_PREFIX, '');
  return m.length === 0 ? m : m.charAt(0).toUpperCase() + m.slice(1);
}

function connectError(message) {
  const e = new Error(message);
  e.name = 'ConnectError';
  return e;
}

const ALREADY = 'Executor is not currently running (error ID: a21b31c3)';

// ---------------------------------------------------------------- Jad harness
// Note: objects created inside the vm (e.g. the {isRunning} options
// built by the extracted handler) carry the vm realm's Object.prototype,
// so assert.deepEqual against host-realm literals fails on prototypes.
// RPC arguments are therefore asserted field by field below.
function runJad({
  cancel,
  forceStop,
  stopTree = false,
  isRunning = true,
  starting = false,
  gateBlocked = false,
  gateResult = true,
  resync = 'ok',
}) {
  const calls = {
    cancel: [],
    forceStop: [],
    streamCancel: [],
    localCancel: [],
    resync: [],
    toasts: [],
    logs: [],
    logEvents: [],
  };
  const state = { starting, gateBlocked };
  const store = { getState: () => state };
  // k: forceStopCascadeTree, called directly by Jad (no Iad swallow).
  const k = async (arg) => {
    calls.forceStop.push(arg);
    if (forceStop instanceof Error) throw forceStop;
    return forceStop;
  };
  // l: the Iad() cancel worker. The real Iad swallows an "already
  // canceling" parent rejection (Promise.allSettled + the :17858
  // check) before it can reach Jad's catch; model that here so the
  // harness tests Jad against Iad's real contract.
  const l = async (d, opts) => {
    calls.cancel.push([d, opts]);
    if (cancel instanceof Error) {
      if (/already canceling/i.test(cancel.message)) return undefined;
      throw cancel;
    }
    return cancel;
  };
  const stopStateProvider =
    resync === 'missing'
      ? {} // provider without requestPageUpdate at all
      : {
          requestPageUpdate: async (...a) => {
            calls.resync.push(a);
            if (resync instanceof Error) throw resync;
            return {};
          },
        };
  const sandbox = {
    E: {
      useCallback: (fn) => fn,
      // Jad's only useContext call is the xK provider capture.
      useContext: () => ({ cascadeContext: { state: { agentStateProvider: stopStateProvider } } }),
    },
    xK: {}, // the CortexStepHandler context object (identity only here)
    tl: () => (arg) => calls.localCancel.push(arg),
    sl: () => store,
    $Z: () => async () => gateResult,
    zp: (u) => !!u.gateBlocked,
    yp: (u) => !!u.starting,
    bxa: ({ conversationId }) => ({ conversationId }),
    H1: () => ({ cancel: (id, reason) => calls.streamCancel.push([id, reason]) }),
    vA: () => ({ forceStopCascadeTree: k }),
    Iad: () => l,
    rL: () => ({ logEvent: (event) => calls.logEvents.push(event) }),
    wE: () => (event, err) => calls.logs.push([event, err]),
    Mn: () => (toast) => calls.toasts.push(toast),
    Qg: { CONVERSATION_STOP_FAILED: 'conversation_stop_failed' },
    Jo,
    e: (x) => x,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(jadSrc + ';', sandbox, { filename: 'stop-jad.js' });
  const stop = sandbox.Jad('conv-1', { stopTree, isRunning });
  return { calls, done: stop() };
}

function runEa({ stop, succeed = false }) {
  const calls = { stop: [], streamCancel: [], toasts: [], logs: [] };
  const h = async (arg) => {
    calls.stop.push(arg);
    if (!succeed) throw stop;
    return {};
  };
  const sandbox = {
    E: { useCallback: (fn) => fn },
    e: (x) => x,
    H1: () => ({ cancel: (id, reason) => calls.streamCancel.push([id, reason]) }),
    z: {},
    a: 'conv-9',
    h,
    c: (event, err) => calls.logs.push([event, err]),
    n: (toast) => calls.toasts.push(toast),
    Qg: { CONVERSATION_STOP_FAILED: 'conversation_stop_failed' },
    Jo,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(eaSrc + ';', sandbox, { filename: 'stop-ea.js' });
  return { calls, done: sandbox.ea({ stopPropagation() {} }) };
}

// ---------------------------------------------------------------- Jad cases
// 1. Cancel succeeds: no toast, no re-sync, no failure log.
{
  const { calls, done } = runJad({ cancel: { ok: true } });
  await done;
  assert.equal(calls.cancel.length, 1);
  assert.equal(calls.cancel[0][0], 'conv-1');
  assert.equal(calls.cancel[0][1].isRunning, true);
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
  assert.deepEqual(calls.logs, []);
  assert.deepEqual(calls.logEvents, ['cancel_message_stream']);
}
// 2. forceStop branch rejects "already canceling": "Agent already
//    stopped" toast + one re-sync, no failure toast, failure logged once.
{
  const { calls, done } = runJad({
    cancel: { ok: true },
    forceStop: connectError('already canceling'),
    stopTree: true,
  });
  await done;
  assert.equal(calls.forceStop.length, 1);
  assert.equal(calls.forceStop[0].conversationId, 'conv-1');
  assert.deepEqual(calls.cancel, []);
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.ok(calls.toasts[0].message.includes('Already canceling'));
  assert.equal(calls.toasts[0].tag, 'stop-conversation-error');
  assert.equal(calls.resync.length, 1, 're-sync must happen exactly once per stop attempt');
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 3. Executor already dead: "Agent already stopped" toast + one re-sync,
//    no failure toast, failure logged once.
{
  const { calls, done } = runJad({ cancel: connectError(ALREADY) });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.ok(calls.toasts[0].message.includes('Executor is not currently running'));
  assert.equal(calls.toasts[0].tag, 'stop-conversation-error');
  assert.equal(calls.resync.length, 1, 're-sync must happen exactly once per stop attempt');
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 4. Same error behind a gRPC status prefix: Jo strips it, still matches.
{
  const { calls, done } = runJad({ cancel: connectError(`unknown: ${ALREADY}`) });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.equal(calls.resync.length, 1);
}
// 5. A different error: old failure toast, no re-sync.
{
  const { calls, done } = runJad({ cancel: connectError('deadline_exceeded: request timed out') });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Failed to stop agent');
  assert.ok(calls.toasts[0].message.includes('timed out'));
  assert.deepEqual(calls.resync, []);
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 6. Already dead AND the re-sync fails: the friendly toast still wins;
//    the re-sync failure is logged, never re-toasted as a stop failure.
{
  const { calls, done } = runJad({
    cancel: connectError(ALREADY),
    resync: connectError('unavailable: core unreachable'),
  });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.equal(calls.resync.length, 1);
  assert.deepEqual(calls.logs.map(([e]) => e), [
    'conversation_stop_failed',
    'conversation_stop_resync_failed',
  ]);
}
// 7. Still-starting conversation: local cancel only, no RPC, no toast.
{
  const { calls, done } = runJad({ cancel: { ok: true }, starting: true });
  await done;
  assert.equal(calls.localCancel.length, 1);
  assert.equal(calls.localCancel[0].conversationId, 'conv-1');
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
}
// 8. Main-path "already canceling" is swallowed inside Iad (the
//    harness's `l` models that): silence — no toast, no re-sync, no log.
//    This is the patch's documented caveat, not a bug in the harness.
{
  const { calls, done } = runJad({ cancel: connectError('already canceling') });
  await done;
  assert.equal(calls.cancel.length, 1);
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
  assert.deepEqual(calls.logs, []);
}
// 9. Already dead but the provider has no requestPageUpdate: friendly
//    toast still shows, re-sync failure is logged, nothing throws.
{
  const { calls, done } = runJad({ cancel: connectError(ALREADY), resync: 'missing' });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.deepEqual(calls.logs.map(([e]) => e), [
    'conversation_stop_failed',
    'conversation_stop_resync_failed',
  ]);
}
// 10. Gate blocked (zp true) and the h(a) check fails: no cancel, no
//     toast, no re-sync — the pre-cancel gate still works.
{
  const { calls, done } = runJad({ cancel: { ok: true }, gateBlocked: true, gateResult: false });
  await done;
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.forceStop, []);
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
}

// ---------------------------------------------------------------- ea cases
// 11. List-item stop, executor already dead: "Agent already stopped".
{
  const { calls, done } = runEa({ stop: connectError(ALREADY) });
  await done;
  assert.equal(calls.stop.length, 1);
  assert.equal(calls.stop[0].conversationId, 'conv-9');
  assert.deepEqual(calls.streamCancel, [['conv-9', 'stopped']]);
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.equal(calls.toasts[0].tag, 'stop-conversation-error');
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 12. List-item stop, other error: old failure toast, title only.
{
  const { calls, done } = runEa({ stop: connectError('internal: boom') });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Failed to stop conversation');
  assert.equal(calls.toasts[0].message, undefined);
}
// 13. List-item stop succeeds: silence.
{
  const { calls, done } = runEa({ stop: null, succeed: true });
  await done;
  assert.equal(calls.stop.length, 1);
  assert.equal(calls.stop[0].conversationId, 'conv-9');
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.logs, []);
}

console.log('test_stop_button.mjs: OK');
