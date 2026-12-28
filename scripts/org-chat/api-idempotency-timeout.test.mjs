import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

class ApiError extends Error {
  constructor(status, code, message, details, headers) {
    super(message);
    Object.assign(this, { status, code, details, headers });
  }
}

const source = fileURLToPath(new URL('../../src/services/api/ApiRouter.ts', import.meta.url));
const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const out = { exports: {} };
const fakeRequire = id => {
  if (id === 'crypto') return { createHash, randomUUID };
  if (id === './types') return {
    ApiError, RESPONSE_HANDLED: Symbol('RESPONSE_HANDLED'), principalLogId: p => p.id,
  };
  if (id === './http/http') return {
    CORS_HEADERS: {},
    parseQuery: search => Object.fromEntries(new URLSearchParams(search)),
    readJsonBody: async req => req.__body,
    sendJson(res, status, payload, headers = {}) {
      res.statusCode = status;
      res.payload = payload;
      Object.assign(res.headers, headers);
      res.headersSent = true;
    },
  };
  if (id === './http/ip') return {
    clientIp: () => ({ ip: '127.0.0.1' }),
    ipAllowed: () => true,
    isLocalRequest: () => true,
  };
  if (id === './auth/ApiAuth') return {
    extractToken: () => 'qa',
    requireScope(principal, scope) {
      if (scope && !principal.scopes.has(scope)) throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No scope');
    },
    requireAccount(principal, accountId) {
      if (principal.accountIds && !principal.accountIds.includes(accountId)) {
        throw new ApiError(403, 'FORBIDDEN_ACCOUNT', 'No account');
      }
    },
  };
  if (id === './settings') return {
    getApiSettingBool: () => true,
    getApiSettingNumber: () => 100,
  };
  return {};
};
runInNewContext(compiled, { exports: out.exports, require: fakeRequire, URLSearchParams, Date, console }, {
  filename: source, timeout: 3000,
});
const { ApiRouter } = out.exports;
const url = (accountId, threadId) => `/api/v1/accounts/${accountId}/conversations/${threadId}/messages`;

function fixture(handler) {
  const principal = {
    kind: 'apikey', id: 'test-principal', name: 'Test',
    scopes: new Set(['chat:send']), accountIds: ['acctA', 'acctB'],
    rateLimitPerMin: 0, allowedIps: null, erp: { employeeId: 'test', role: 'guest' },
  };
  const logs = [];
  const router = new ApiRouter({
    authenticate: () => principal,
    isWorkspaceAvailable: () => true,
    invoker: {},
    accounts: {},
    rateLimiter: { take: () => ({ allowed: true }) },
    guard: { isBlocked: () => false },
    log: { record: entry => logs.push(entry) },
    docsHtml: () => '',
    openApi: () => ({}),
  });
  router.register([{
    method: 'POST', path: '/accounts/:accountId/conversations/:threadId/messages',
    operationId: 'testSend', scope: 'chat:send', handler,
  }]);
  async function request({ account = 'acctA', thread = 'threadA', body = { text: 'hello' }, key, query = '' } = {}) {
    const req = {
      method: 'POST',
      url: url(account, thread) + (query ? '?' + query : ''),
      headers: { authorization: 'Bearer qa', ...(key ? { 'idempotency-key': key } : {}) },
      __body: body,
    };
    const res = { headers: {}, headersSent: false, setHeader(k, v) { this.headers[k] = v; } };
    await router.handle(req, res);
    return { status: res.statusCode, payload: res.payload, headers: res.headers };
  }
  return { request, principal, logs };
}

test('same send key and same request executes once; different thread/body produces 409', async () => {
  let sends = 0;
  const f = fixture(async () => ({ sends: ++sends }));
  const first = await f.request({ key: 'key-once', body: { text: 'one', meta: { x: 1, y: 2 } } });
  assert.equal(first.status, 200);
  const replay = await f.request({ key: 'key-once', body: { meta: { y: 2, x: 1 }, text: 'one' } });
  assert.equal(replay.status, 200);
  assert.equal(replay.headers['Idempotent-Replayed'], 'true');
  assert.equal(sends, 1);

  const differentThread = await f.request({ key: 'key-once', thread: 'threadB', body: { text: 'one', meta: { x: 1, y: 2 } } });
  assert.equal(differentThread.status, 409);
  assert.equal(differentThread.payload.error.code, 'IDEMPOTENCY_CONFLICT');
  const differentText = await f.request({ key: 'key-once', body: { text: 'two' } });
  assert.equal(differentText.status, 409);
  assert.equal(differentText.payload.error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(sends, 1);
});

test('a duplicate while the first request is in flight does not execute twice', async () => {
  let sends = 0;
  let resolve;
  const f = fixture(async () => {
    sends++;
    await new Promise(r => { resolve = r; });
    return { sent: true };
  });
  const first = f.request({ key: 'same-key' });
  const second = f.request({ key: 'same-key' });
  // Router first awaits JSON body parsing, then scope checks, before calling handler.
  await new Promise(r => setImmediate(r));
  assert.equal(sends, 1);
  resolve();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.equal(sends, 1);
});

test('different payload under the same in-flight key is rejected before either send can duplicate', async () => {
  let sends = 0;
  let resolve;
  const f = fixture(async () => {
    sends++;
    await new Promise(r => { resolve = r; });
    return { sent: true };
  });
  const first = f.request({ key: 'same-inflight', body: { text: 'first' } });
  await new Promise(r => setImmediate(r));
  const mismatch = await f.request({ key: 'same-inflight', body: { text: 'second' } });
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.payload.error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(sends, 1);
  resolve();
  assert.equal((await first).status, 200);
  assert.equal(sends, 1);
});

test('a timed-out send remains uncertain and does not execute twice on retry', async () => {
  let sends = 0;
  let lateEffects = 0;
  const f = fixture(async () => {
    sends++;
    const work = new Promise(resolve => setTimeout(() => { lateEffects++; resolve(true); }, 55));
    await Promise.race([
      work,
      new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError(504, 'TIMEOUT', 'Handler timeout')), 9)),
    ]);
    return { sent: true };
  });
  const first = await f.request({ key: 'timeout-send' });
  assert.equal(first.status, 504);
  assert.equal(first.headers['X-Outcome-Unknown'], 'true');
  const retry = await f.request({ key: 'timeout-send' });
  assert.equal(retry.status, 409);
  assert.equal(retry.payload.error.code, 'OUTCOME_UNKNOWN');
  assert.equal(retry.headers['X-Outcome-Unknown'], 'true');
  assert.equal(sends, 1);
  await new Promise(r => setTimeout(r, 85));
  assert.equal(lateEffects, 1, 'a timeout does not cancel the underlying send');
  const again = await f.request({ key: 'timeout-send' });
  assert.equal(again.status, 409);
  assert.equal(sends, 1);
});

test('cached result still requires current chat:send permission and account access', async () => {
  let sends = 0;
  const f = fixture(async () => ({ sends: ++sends }));
  assert.equal((await f.request({ key: 'auth' })).status, 200);
  f.principal.scopes.clear();
  assert.equal((await f.request({ key: 'auth' })).status, 403);
  f.principal.scopes.add('chat:send');
  f.principal.accountIds = ['acctB'];
  assert.equal((await f.request({ key: 'auth' })).status, 403);
  assert.equal(sends, 1);
});

test('without a key old API clients retain their existing behavior', async () => {
  let sends = 0;
  const f = fixture(async () => ({ sends: ++sends }));
  assert.equal((await f.request()).status, 200);
  assert.equal((await f.request()).status, 200);
  assert.equal(sends, 2);
});

test('ordinary transient errors can retry with the same key', async () => {
  let attempts = 0;
  const f = fixture(async () => {
    attempts++;
    if (attempts === 1) throw new ApiError(502, 'UPSTREAM_ERROR', 'Temporarily unavailable');
    return { success: true };
  });
  assert.equal((await f.request({ key: 'retry-transient' })).status, 502);
  assert.equal((await f.request({ key: 'retry-transient' })).status, 200);
  assert.equal(attempts, 2);
});
