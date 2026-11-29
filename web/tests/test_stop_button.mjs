// test_stop_button.mjs — node harness for the stop-button fix (upstream #23).
//
// Upstream issue #23: tapping Stop while the executor is already dead
// fails with "Executor is not currently running", the catch only toasts
// "Failed to stop agent", and the UI stays stuck on "Working" because the
// streamed agent state never leaves RUNNING. The patch (web/patch_main.py,
// STOP_HUNKS) distinguishes that error in both stop handlers:
//   - Us (composer stop button): "Agent already stopped" toast + a
//     requestPageUpdate re-sync through the agent-state provider;
//     any other error keeps the "Failed to stop agent" toast, no re-sync.
//   - qa (conversation-list item stop): the same toast distinction
//     (it renders outside the conversation's cascade context, so it has
//     no provider handle to re-sync with).
//
// Unlike the other .mjs harnesses, this one does NOT re-implement the
// logic: it extracts the real patched Us and qa statements from the
// generated bundle (web/generated/main.js — rebuild with web/build.sh
// first) and executes them in a node vm with stubbed dependencies, so
// the assertions run against the code that actually ships. If the bundle
// is unpatched the extraction fails with a clear message.
//
// The stubs model the bundle's collaborators faithfully for this flow:
//   - d (async-work tracker) as identity: in the handler it only wraps
//     promises for tracking (od(await dc(p))), which cannot affect the
//     stop/resync branching tested here.
//   - gp as the real formatter's prefix-strip + capitalise for
//     Error/string inputs (the bundle's gp strips a "[...]" prefix and
//     the gRPC status prefix, then capitalises).
//   - cancelCascadeInvocation / forceStopCascadeTree as stubs that
//     resolve or reject with a ConnectError-shaped Error per case.
//   - stopStateProvider as the agent-state provider handle (its
//     requestPageUpdate is the read-only re-sync RPC).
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
// (patched) dependency-array tails. An unpatched bundle has neither tail,
// so extraction fails loudly instead of testing stale code.
function extract(head, tail, what) {
  const start = src.indexOf(head);
  assert.notEqual(start, -1, `${what}: head not found — is the bundle patched? run web/build.sh`);
  const end = src.indexOf(tail, start);
  assert.notEqual(end, -1, `${what}: patched tail not found — is the bundle patched? run web/build.sh`);
  return src.slice(start, end + tail.length);
}

const US_HEAD = 'var iq=rBb(),Us=(0,A.useCallback)(async()=>{var dc=d,od=d;try{if(N("cancel_message_stream"),';
const US_TAIL = '},[f,K,iq,ea,N,Vj,en,stopStateProvider])';
const usSrc = extract(US_HEAD, US_TAIL, 'Us');
assert.ok(usSrc.includes('Agent already stopped'), 'Us must carry the already-stopped branch');
assert.ok(usSrc.includes('stopStateProvider.requestPageUpdate()'), 'Us must re-sync via the provider');
assert.ok(usSrc.includes('/executor is not currently running/i'), 'Us must match the server error text');

const QA_HEAD = 'qa=(0,A.useCallback)(async ma=>{var ja=d,pa=d;try{ma?.stopPropagation();';
const QA_TAIL = '},\n[a,h,n,c])';
const qaSrc = extract(QA_HEAD, QA_TAIL, 'qa');
assert.ok(qaSrc.includes('Agent already stopped'), 'qa must carry the already-stopped branch');
assert.ok(qaSrc.includes('/executor is not currently running/i'), 'qa must match the server error text');

// ---------------------------------------------------------------- gp model
// Mirrors the bundle's gp() for Error/string inputs: strip a "[...]" id
// prefix and the gRPC status prefix, then capitalise the first letter.
const GRPC_PREFIX = /^(canceled|unknown|invalid_argument|deadline_exceeded|not_found|already_exists|permission_denied|resource_exhausted|failed_precondition|aborted|out_of_range|unimplemented|internal|unavailable|data_loss|unauthenticated):\s*/i;
function gp(e) {
  let m = e instanceof Error ? e.message : String(e);
  m = m.replace(/^\[.*?\]\s*/, '').replace(GRPC_PREFIX, '');
  return m.length === 0 ? m : m.charAt(0).toUpperCase() + m.slice(1);
}

function connectError(message) {
  const e = new Error(message);
  e.name = 'ConnectError';
  return e;
}

const ALREADY = 'Executor is not currently running (error ID: a21b31c3)';

// ---------------------------------------------------------------- Us harness
// Note: objects created inside the vm (e.g. the {cascadeId} argument
// built by the extracted handler) carry the vm realm's Object.prototype,
// so assert.deepEqual against host-realm literals fails on prototypes.
// RPC arguments are therefore asserted field by field below.
function runUs({ cancel, starting = false, resync = 'ok' }) {
  const calls = { cancel: [], resync: [], startingCancel: [], toasts: [], logs: [] };
  const ea = async (arg) => {
    calls.cancel.push(arg);
    if (cancel instanceof Error) throw cancel;
    return cancel;
  };
  const stopStateProvider =
    resync === 'missing'
      ? {} // uKa-style fallback provider: no requestPageUpdate at all
      : {
          requestPageUpdate: async (...a) => {
            calls.resync.push(a);
            if (resync instanceof Error) throw resync;
            return {};
          },
        };
  const sandbox = {
    A: { useCallback: (fn) => fn },
    rBb: () => (arg) => calls.startingCancel.push(arg),
    d: (x) => x,
    N: () => {},
    f: 'conv-1',
    K: starting,
    ea,
    Vj: (event, err) => calls.logs.push([event, err]),
    en: (toast) => calls.toasts.push(toast),
    gp,
    stopStateProvider,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(usSrc + ';', sandbox, { filename: 'stop-us.js' });
  return { calls, done: sandbox.Us() };
}

function runQa({ stop, succeed = false }) {
  const calls = { stop: [], toasts: [], logs: [] };
  const h = async (arg) => {
    calls.stop.push(arg);
    if (!succeed) throw stop;
    return {};
  };
  const sandbox = {
    A: { useCallback: (fn) => fn },
    d: (x) => x,
    h,
    a: 'conv-9',
    c: (event, err) => calls.logs.push([event, err]),
    n: (toast) => calls.toasts.push(toast),
    gp,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(qaSrc + ';', sandbox, { filename: 'stop-qa.js' });
  return { calls, done: sandbox.qa({ stopPropagation() {} }) };
}

// ---------------------------------------------------------------- Us cases
// 1. Cancel succeeds: no toast, no re-sync, no failure log.
{
  const { calls, done } = runUs({ cancel: { ok: true } });
  await done;
  assert.equal(calls.cancel.length, 1);
  assert.equal(calls.cancel[0].cascadeId, 'conv-1');
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
  assert.deepEqual(calls.logs, []);
}
// 2. Executor already dead: "Agent already stopped" toast + one re-sync,
//    no failure toast, failure logged once.
{
  const { calls, done } = runUs({ cancel: connectError(ALREADY) });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.ok(calls.toasts[0].message.includes('Executor is not currently running'));
  assert.equal(calls.toasts[0].tag, 'stop-conversation-error');
  assert.equal(calls.resync.length, 1, 're-sync must happen exactly once per stop attempt');
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 3. Same error behind a gRPC status prefix: gp strips it, still matches.
{
  const { calls, done } = runUs({ cancel: connectError(`unknown: ${ALREADY}`) });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.equal(calls.resync.length, 1);
}
// 4. A different error: old failure toast, no re-sync.
{
  const { calls, done } = runUs({ cancel: connectError('deadline_exceeded: request timed out') });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Failed to stop agent');
  assert.ok(calls.toasts[0].message.includes('timed out'));
  assert.deepEqual(calls.resync, []);
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 5. Already dead AND the re-sync fails: the friendly toast still wins;
//    the re-sync failure is logged, never re-toasted as a stop failure.
{
  const { calls, done } = runUs({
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
// 6. Still-starting conversation: local cancel only, no RPC, no toast.
{
  const { calls, done } = runUs({ cancel: { ok: true }, starting: true });
  await done;
  assert.equal(calls.startingCancel.length, 1);
  assert.equal(calls.startingCancel[0].conversationId, 'conv-1');
  assert.deepEqual(calls.cancel, []);
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.resync, []);
}
// 7. Already dead but the provider has no requestPageUpdate (fallback
//    provider): friendly toast still shows, re-sync failure is logged,
//    and nothing throws.
{
  const { calls, done } = runUs({ cancel: connectError(ALREADY), resync: 'missing' });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.deepEqual(calls.logs.map(([e]) => e), [
    'conversation_stop_failed',
    'conversation_stop_resync_failed',
  ]);
}

// ---------------------------------------------------------------- qa cases
// 8. List-item stop, executor already dead: "Agent already stopped".
{
  const { calls, done } = runQa({ stop: connectError(ALREADY) });
  await done;
  assert.equal(calls.stop.length, 1);
  assert.equal(calls.stop[0].conversationId, 'conv-9');
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Agent already stopped');
  assert.equal(calls.toasts[0].tag, 'stop-conversation-error');
  assert.deepEqual(calls.logs.map(([e]) => e), ['conversation_stop_failed']);
}
// 9. List-item stop, other error: old failure toast, title only.
{
  const { calls, done } = runQa({ stop: connectError('internal: boom') });
  await done;
  assert.equal(calls.toasts.length, 1);
  assert.equal(calls.toasts[0].title, 'Failed to stop conversation');
  assert.equal(calls.toasts[0].message, undefined);
}
// 10. List-item stop succeeds: silence.
{
  const { calls, done } = runQa({ stop: null, succeed: true });
  await done;
  assert.equal(calls.stop.length, 1);
  assert.equal(calls.stop[0].conversationId, 'conv-9');
  assert.deepEqual(calls.toasts, []);
  assert.deepEqual(calls.logs, []);
}

console.log('test_stop_button.mjs: OK');
