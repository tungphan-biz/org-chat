import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

// Entirely local fixture: never sends HTTP requests or uses real login data.
const path = fileURLToPath(new URL('../../src/services/facebook/FacebookConnectionSafety.ts', import.meta.url));
const js = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const stored = new Map();
const fakeDb = {
  queryOne(_sql, [id]) { const reason = stored.get(id); return reason ? { reason } : undefined; },
  run(sql, params) {
    if (sql.startsWith('INSERT')) stored.set(params[0], params[1]);
    if (sql.startsWith('DELETE')) stored.delete(params[0]);
  },
};
const out = {};
runInNewContext(js, {
  exports: out,
  require(id) {
    if (id.includes('DatabaseService')) return { __esModule: true, default: { getInstance: () => fakeDb } };
    if (id.includes('Logger')) return { __esModule: true, default: { warn() {} } };
    throw Error('Unexpected import ' + id);
  },
  Date, Map, Error, String,
}, { filename: path, timeout: 3000 });
const { FacebookConnectionSafety: safety } = out;

test('manual disconnect persists and blocks an Agent reconnect until local dashboard resume', () => {
  const account = 'acct-manual';
  const generation = safety.generation(account);
  safety.stop(account, 'manual');
  assert.equal(stored.get(account), 'manual');
  assert.equal(safety.isCurrent(account, generation), false);
  assert.throws(() => safety.assertAllowed(account), /paused/);
  safety.resumeFromDashboard(account);
  assert.equal(stored.has(account), false);
  assert.doesNotThrow(() => safety.assertAllowed(account));
});

test('429 and checkpoint remain locked even if dashboard attempts reconnect', () => {
  const account = 'acct-risk';
  assert.equal(safety.stopForError(account, Error('HTTP 429 Too Many Requests')), true);
  assert.equal(safety.reason(account), 'rate_limited');
  assert.throws(() => safety.resumeFromDashboard(account), /blocked/);
  safety.clearAfterReauthentication(account);
  assert.equal(safety.reason(account), null);

  assert.equal(safety.stopForError(account, Error('Meta checkpoint required')), true);
  assert.equal(safety.reason(account), 'checkpoint');
  assert.throws(() => safety.resumeFromDashboard(account), /blocked/);
  safety.clearAfterReauthentication(account);
});

test('network outages do not pretend cookies expired or activate a risk lock', () => {
  const account = 'acct-network';
  assert.equal(safety.stopForError(account, Error('ECONNRESET temporary network failure')), false);
  assert.equal(safety.reason(account), null);
});

test('retries are bounded and a queue acknowledgement resets the MQTT budget', () => {
  const account = 'acct-retry';
  for (let i = 0; i < 8; i++) assert.equal(safety.takeRetry(account, 'mqtt'), true);
  assert.equal(safety.takeRetry(account, 'mqtt'), false);
  assert.equal(safety.reason(account), 'retry_exhausted');
  assert.throws(() => safety.assertAllowed(account), /paused/);
  safety.resumeFromDashboard(account);
  assert.equal(safety.takeRetry(account, 'mqtt'), true);
  safety.resetRetry(account, 'mqtt');
  assert.equal(safety.takeRetry(account, 'mqtt'), true);
});

test('failed delayed connection cannot become current after stop and resume', () => {
  const account = 'acct-stale';
  const oldGeneration = safety.generation(account);
  safety.stop(account, 'manual');
  safety.resumeFromDashboard(account);
  assert.equal(safety.isCurrent(account, oldGeneration), false);
  assert.equal(safety.isCurrent(account, safety.generation(account)), true);
});
