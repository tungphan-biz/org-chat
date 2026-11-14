import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const sourceFile = fileURLToPath(new URL('../../src/services/facebook/e2ee/FacebookE2EEStateStore.ts', import.meta.url));
const js = ts.transpileModule(readFileSync(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
let stored = null, deletes = 0, keyError = null, writes = [], writeError = false;
const storedByKey = new Map();
const exports = {};
runInNewContext(js, {
  exports,
  require(id) {
    if (id.includes('SecureSettingsService')) return {
      secureGetStrict: (key) => { if (keyError) throw keyError; return storedByKey.has(key) ? storedByKey.get(key) : stored; },
      secureDelete(key) { deletes++; storedByKey.delete(key); },
      secureSetRequired(key, data) { if (writeError) throw Error('Keychain temporarily locked'); writes.push({ key, data }); storedByKey.set(key, data); },
    };
    if (id.includes('Logger')) return { __esModule: true,
      default: { log() {}, warn() {}, error() {} } };
    if (id.includes('FacebookMetrics')) return { metricInc() {} };
    throw Error('Unexpected dependency ' + id);
  },
  setTimeout, clearTimeout, console,
}, { filename: sourceFile, timeout: 3000 });
const { FacebookE2EEStateStore, getE2EEStateCounts } = exports;

test('encrypted Signal state diagnostics expose counts only, never key material', () => {
  const state = JSON.stringify({
    sessions: { 'PRIVATE-SIGNAL-ADDRESS:1': 'PRIVATE-SESSION-BYTES' },
    pre_keys: { 42: 'PRIVATE-PREKEY' }, identities: { 'PRIVATE-ID': 'PRIVATE-IDENTITY' },
    sender_keys: { 'GROUP:PRIVATE': 'PRIVATE-SENDER-KEY' },
  });
  const summary = getE2EEStateCounts(state);
  assert.equal(summary.sessions, 1);
  assert.equal(summary.preKeys, 1);
  assert.equal(summary.identities, 1);
  assert.equal(summary.senderKeys, 1);
  assert.equal(JSON.stringify(summary).includes('PRIVATE'), false);
});

test('transient Keychain write failure keeps the newest Signal snapshot until a successful retry', async () => {
  writes = [];
  writeError = true;
  const store = new FacebookE2EEStateStore('fixture');
  store.save('session-before-error');
  assert.equal(await store.flushPending(), false);
  assert.equal(writes.length, 0);
  // A newer in-memory ratchet supersedes an older failed write.
  store.save('session-after-error');
  writeError = false;
  assert.equal(await store.flushPending(), true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data, 'session-after-error');
  assert.equal(await store.flushPending(), true);
  assert.equal(writes.length, 1);
});

test('invalid encrypted E2EE state must fail closed without deleting keys', async () => {
  storedByKey.clear();
  stored = '{broken JSON';
  deletes = 0;
  await assert.rejects(new FacebookE2EEStateStore('fixture').load(), /preserved/);
  assert.equal(deletes, 0);
});

test('oversized encrypted E2EE state is never wiped to create a new identity', async () => {
  storedByKey.clear();
  stored = 'x'.repeat(6 * 1024 * 1024);
  deletes = 0;
  await assert.rejects(new FacebookE2EEStateStore('fixture').load(), /exceeds allowed size/);
  assert.equal(deletes, 0);
});

test('unavailable macOS Keychain must not be interpreted as absent E2EE identity', async () => {
  storedByKey.clear();
  stored = null;
  deletes = 0;
  keyError = new Error('Keychain locked');
  await assert.rejects(new FacebookE2EEStateStore('fixture').load(), /Keychain locked/);
  assert.equal(deletes, 0);
  keyError = null;
});

test('valid E2EE state survives load unchanged', async () => {
  storedByKey.clear();
  stored = JSON.stringify({ identity: 'fixture-key', sessions: { 'chat:1': 'fixture' } });
  deletes = 0;
  assert.equal(await new FacebookE2EEStateStore('fixture').load(), stored);
  assert.equal(deletes, 0);
});

test('final E2EE device snapshot flushes the latest state before bridge shutdown', async () => {
  storedByKey.clear();
  writes = [];
  const store = new FacebookE2EEStateStore('fixture');
  store.save('older-state');
  store.save('latest-state');
  await store.flushPending();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data, 'latest-state');
  const servicePath = fileURLToPath(new URL('../../src/services/facebook/FacebookService.ts', import.meta.url));
  const source = readFileSync(servicePath, 'utf8');
  const stopMethod = source.slice(source.indexOf('private async stopE2EEBridge()'), source.indexOf('private _startE2EEHeartbeat('));
  const snapshot = stopMethod.indexOf("call('snapshotDeviceState'");
  const flush = stopMethod.indexOf('e2eeStateStore.flushPending()');
  const close = stopMethod.indexOf('e2eeBridge.close()');
  assert.ok(snapshot >= 0 && flush > snapshot && close > flush, 'read latest ratchet, encrypt it, then close bridge');
});


test('same Facebook UID keeps Signal device state across internal UUID changes', async () => {
  stored = null;
  storedByKey.clear();
  writes = [];
  const previous = JSON.stringify({
    sessions: { 'PRIVATE-DEVICE:4': 'PRIVATE-RATCHET' },
    identities: { 'PRIVATE-DEVICE:4': 'PRIVATE-IDENTITY' },
  });
  const current = JSON.stringify({
    sessions: { 'PRIVATE-DEVICE:4': 'NEW-PRIVATE-RATCHET' },
    identities: { 'PRIVATE-DEVICE:4': 'PRIVATE-IDENTITY' },
  });
  const legacy = 'facebook:e2ee-device-state:old-internal-uuid';
  const stable = 'facebook:e2ee-device-state:fb:12345678';
  storedByKey.set(legacy, previous);

  const formerAccount = new FacebookE2EEStateStore('old-internal-uuid', '12345678');
  assert.equal(await formerAccount.load(), previous);
  assert.equal(storedByKey.get(stable), previous, 'validated state was copied to stable encrypted namespace');
  assert.equal(storedByKey.get(legacy), previous, 'legacy recovery copy is retained');

  const recreatedAccount = new FacebookE2EEStateStore('new-internal-uuid', '12345678');
  assert.equal(await recreatedAccount.load(), previous, 'new UUID must not bootstrap a different Signal device');
  recreatedAccount.save(current);
  assert.equal(await recreatedAccount.flushPending(), true);
  assert.equal(storedByKey.get(stable), current);
  assert.equal(storedByKey.get(legacy), previous, 'migration must not delete historical state');
  assert.equal(storedByKey.has('facebook:e2ee-device-state:new-internal-uuid'), false);
});

test('corrupted canonical Signal device state fails closed rather than falling back to stale UUID', async () => {
  stored = null;
  storedByKey.clear();
  const stable = 'facebook:e2ee-device-state:fb:87654321';
  storedByKey.set(stable, '{malformed state');
  storedByKey.set('facebook:e2ee-device-state:legacy-uuid', JSON.stringify({ sessions: { one: 'old' } }));
  await assert.rejects(new FacebookE2EEStateStore('legacy-uuid', '87654321').load(), /preserved/);
  assert.equal(storedByKey.get(stable), '{malformed state');
});

test('stable Signal state migration cannot silently continue if Keychain write fails', async () => {
  stored = null;
  storedByKey.clear();
  const previous = JSON.stringify({ sessions: { one: 'ratchet' } });
  storedByKey.set('facebook:e2ee-device-state:old-uuid', previous);
  writeError = true;
  try {
    await assert.rejects(new FacebookE2EEStateStore('old-uuid', '778899').load(), /Keychain temporarily locked/);
    assert.equal(storedByKey.get('facebook:e2ee-device-state:old-uuid'), previous);
    assert.equal(storedByKey.has('facebook:e2ee-device-state:fb:778899'), false);
  } finally { writeError = false; }
});

test('explicit account removal clears only that account canonical and UUID Signal state', async () => {
  stored = null;
  storedByKey.clear();
  const ownLegacy = 'facebook:e2ee-device-state:uuid-1';
  const ownCanonical = 'facebook:e2ee-device-state:fb:99999';
  const otherCanonical = 'facebook:e2ee-device-state:fb:88888';
  for (const key of [ownLegacy, ownCanonical, otherCanonical]) storedByKey.set(key, 'encrypted-state');
  await FacebookE2EEStateStore.clearForAccount('uuid-1', '99999');
  assert.equal(storedByKey.has(ownLegacy), false);
  assert.equal(storedByKey.has(ownCanonical), false);
  assert.equal(storedByKey.get(otherCanonical), 'encrypted-state');
});

test('strict secure-settings reader distinguishes missing key from undecryptable existing key', () => {
  const filename = fileURLToPath(new URL('../../src/services/secure/SecureSettingsService.ts', import.meta.url));
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  let raw = null;
  let keychainAvailable = true;
  const exportsSecure = {};
  runInNewContext(compiled, {
    exports: exportsSecure,
    require(id) {
      if (id === 'electron') return { safeStorage: {
        decryptString(buf) {
          if (!keychainAvailable) throw Error('locked');
          return buf.toString('utf8');
        },
      } };
      if (id.includes('DatabaseService')) return { __esModule: true,
        default: { getInstance: () => ({ getSetting: () => raw }) } };
      if (id.includes('Logger')) return { __esModule: true,
        default: { warn() {} } };
      if (id.includes('accountSessionVault')) return {
        requireOsEncryption() { if (!keychainAvailable) throw Error('locked'); },
      };
      throw Error('Unexpected dependency ' + id);
    },
    Buffer, console,
  }, { filename, timeout: 3000 });
  const { secureGetStrict } = exportsSecure;
  assert.equal(secureGetStrict('fixture'), null);
  raw = 'enc:' + Buffer.from('saved-identity').toString('base64');
  assert.equal(secureGetStrict('fixture'), 'saved-identity');
  keychainAvailable = false;
  assert.throws(() => secureGetStrict('fixture'), /preserved/);
  keychainAvailable = true;
  raw = 'legacy-key';
  assert.throws(() => secureGetStrict('fixture'), /preserved/);
});
