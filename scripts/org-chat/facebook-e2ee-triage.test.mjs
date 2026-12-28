import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const requireNode = createRequire(import.meta.url);
const sourceFile = fileURLToPath(new URL('../../src/services/facebook/FacebookService.ts', import.meta.url));
const js = ts.transpileModule(readFileSync(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
// Load the actual pure routing module for this VM-based FacebookService test.
const routingFile = fileURLToPath(new URL('../../src/services/facebook/inbound/routeFacebookInbound.ts', import.meta.url));
const routingExports = {};
runInNewContext(ts.transpileModule(readFileSync(routingFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: routingExports }, { filename: routingFile, timeout: 3000 });
const broadcasts = [], persisted = [], clearedE2EEAccounts = [];
const db = {
  queryOne() { return undefined; },
  getFBAccount() { return { facebook_id: '111' }; },
  saveFBMessage(row) { persisted.push(row); return 'new'; },
};
const logger = { log() {}, warn() {}, error() {}, info() {}, debug() {} };
const exports = {};
runInNewContext(js, {
  exports,
  require(id) {
    if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: {
      reason: () => null, assertAllowed() {}, stopForError: () => false,
      isCurrent: () => true, resetRetry() {}, takeRetry: () => true,
    } };
    if (id.includes('EventBroadcaster'))
      return { __esModule: true, default: { emit(type, data) { broadcasts.push({ type, data }); } } };
    if (id.includes('DatabaseService'))
      return { __esModule: true, default: { getInstance: () => db } };
    if (id.includes('FacebookE2EEStateStore'))
      return { __esModule: true, FacebookE2EEStateStore: { clearForAccount: async id => { clearedE2EEAccounts.push(id); } } };
    if (id.includes('routeFacebookInbound')) return routingExports;
    if (id === 'path' || id === 'node:path' || id === 'crypto' || id === 'node:crypto') return requireNode(id);
    return new Proxy({}, { get(_target, prop) { return prop === '__esModule' ? true : undefined; } });
  },
  setTimeout, clearTimeout, setInterval, clearInterval,
  console, Buffer, process,
}, { filename: sourceFile, timeout: 3000 });
const { FacebookService } = exports;

test('Signal decrypt diagnostics expose only safe cause categories', () => {
  const bridgeFile = fileURLToPath(new URL('../../src/services/facebook/e2ee/FacebookE2EEBridge.ts', import.meta.url));
  const bridgeSource = readFileSync(bridgeFile, 'utf8');
  assert.equal(bridgeSource.includes('[FBE2EEBridge:stderr]'), false,
    'Never forward raw Go warning text to in-app logs; it may contain private thread metadata');
  const bridgeJs = ts.transpileModule(bridgeSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const bridgeExports = {};
  runInNewContext(bridgeJs, {
    exports: bridgeExports,
    require(id) {
      if (id === 'events' || id === 'child_process' || id === 'path' || id === 'fs' || id === 'crypto') return requireNode(id);
      if (id.includes('Logger')) return { __esModule: true, default: logger };
      return new Proxy({}, { get(_target, prop) { return prop === '__esModule' ? true : undefined; } });
    },
    console, Buffer, process, setTimeout, clearTimeout, setInterval, clearInterval,
  }, { filename: bridgeFile, timeout: 3000 });
  const classify = bridgeExports.classifyE2EEDecryptWarning;
  const sessionSubtype = bridgeExports.classifyE2EESessionFailureSubtype;
  const retryResult = bridgeExports.classifyE2EERetryWarning;
  const fingerprint = bridgeExports.fingerprintE2EEDecryptWarning;
  const crypto = requireNode('crypto');
  const expectedTrace = crypto.createHash('sha256').update('mid.private.abc').digest('hex').slice(0, 12);
  assert.equal(fingerprint('Error decrypting message mid.private.abc from sensitive@msgr: no valid sessions'), expectedTrace);
  assert.equal(fingerprint('Connection dropped for sensitive@msgr'), null);
  assert.deepEqual({ ...retryResult('ORGCHAT_E2EE_RETRY result=socket_write_ok keys=true trace=' + expectedTrace) },
    { result: 'socket_write_ok', keys: 'true', trace: expectedTrace });
  assert.deepEqual({ ...retryResult('ORGCHAT_E2EE_RETRY result=limit_reached trace=' + expectedTrace) },
    { result: 'limit_reached', keys: 'unknown', trace: expectedTrace });
  assert.equal(retryResult('ORGCHAT_E2EE_RETRY result=socket_write_ok keys=true trace=SECRET_ID')?.trace, undefined);
  assert.deepEqual({ ...retryResult('ORGCHAT_E2EE_RETRY result=socket_write_ok keys=true') }, { result: 'socket_write_ok', keys: 'true' });
  assert.deepEqual({ ...retryResult('ORGCHAT_E2EE_RETRY result=socket_write_failed keys=false') }, { result: 'socket_write_failed', keys: 'false' });
  assert.equal(retryResult('Failed to send retry receipt for PRIVATE_ID to SECRET_ADDRESS'), null);
  assert.equal(typeof classify, 'function');
  assert.equal(typeof sessionSubtype, 'function');
  assert.equal(sessionSubtype('Error decrypting message PRIVATE from SECRET: failed to decrypt normal message: no valid sessions'), 'unusable_ratchet');
  assert.equal(sessionSubtype('Error decrypting message PRIVATE from SECRET: no session found for user'), 'absent_session');
  assert.equal(sessionSubtype('Error decrypting message PRIVATE from SECRET: invalid MAC'), null);
  assert.equal(classify('Error decrypting message 123456789 from 444555666@msgr: no session for address'), 'missing_or_invalid_session');
  assert.equal(classify('Error decrypting message mid.private from 444555666@msgr: invalid MAC'), 'authentication_failure');
  assert.equal(classify('Error decrypting message [redacted] from [redacted]: untrusted identity'), 'untrusted_identity');
  assert.equal(classify('Error decrypting message 12345 from 67890@msgr: unknown crypto issue'), 'other_signal_error');
  assert.equal(classify('Connection dropped for 444555666@msgr'), null);
  // The classification output is from a fixed vocabulary: never a raw
  // Facebook user ID, message ID, ciphertext or credential.
  for (const value of ['no session', 'bad MAC', 'untrusted identity', 'not recognized']) {
    const category = classify('Error decrypting message PRIVATE-ID from SECRET-SENDER: ' + value);
    assert.ok(category && /^[a-z_]+$/.test(category));
    assert.equal(category.includes('PRIVATE'), false);
    assert.equal(category.includes('SECRET'), false);
  }
});

test('routine reconnect preserves Signal identity; only explicit sign-out clears E2EE state', async () => {
  clearedE2EEAccounts.length = 0;
  const ordinary = Object.create(FacebookService.prototype);
  ordinary.disconnect = async () => {};
  FacebookService.instances.set('fake-account-ordinary', ordinary);
  await FacebookService.removeInstance('fake-account-ordinary');
  assert.equal(FacebookService.instances.has('fake-account-ordinary'), false);
  assert.deepEqual(clearedE2EEAccounts, []);

  const explicit = Object.create(FacebookService.prototype);
  explicit.disconnect = async () => {};
  FacebookService.instances.set('fake-account-explicit', explicit);
  await FacebookService.removeInstance('fake-account-explicit', { clearE2EEState: true });
  assert.deepEqual(clearedE2EEAccounts, ['fake-account-explicit']);

  const managerFile = fileURLToPath(new URL('../../src/utils/connection/FacebookConnectionManager.ts', import.meta.url));
  const managerSource = readFileSync(managerFile, 'utf8');
  assert.match(managerSource, /await FacebookService\.removeInstance\(accountId\)/);
  const ipcFile = fileURLToPath(new URL('../../electron/ipc/facebook/facebookIpc.ts', import.meta.url));
  const ipcSource = readFileSync(ipcFile, 'utf8');
  assert.match(ipcSource, /removeInstance\(internalId, \{ clearE2EEState: true \}\)/);
});

function fixture() {
  const service = Object.create(FacebookService.prototype);
  service.accountId = 'fixture';
  service.e2eeStatus = 'connected';
  service.e2eeEnabled = true;
  service.e2eeBridge = { isAlive: () => true };
  service.listener = { isConnected: () => true,
    getRealtimeStatus: () => ({ socketConnected: true, syncReady: true,
      lastSyncAtMs: 1234, lastMessageAtMs: null }) };
  service.checkCookieHealth = async () => true;
  service._clearE2EEReconnect = () => {};
  service._scheduleE2EEReconnect = () => {};
  return service;
}

test('incoming E2EE decrypt error is classified and flagged, without inventing a customer message', async () => {
  broadcasts.length = 0;
  const service = fixture();
  service._facebookId = '111';
  const now = Date.now();
  await service.handleBridgeEvent({ type: 'error', data: {
    code: 2, messageId: 'mid.encrypted.test', threadId: '222',
    timestampMs: now, isFromMe: false, isUnavailable: true,
    message: 'E2EE message could not be decrypted or was unavailable',
  } });
  const health = await service.checkHealth();
  assert.equal(health.e2ee.connected, true);
  assert.equal(health.e2ee.recentUndecryptable, 1);
  assert.equal(broadcasts.filter(x => x.type === 'fb:onE2EEDecryptFailure').length, 1);
  assert.equal(broadcasts.filter(x => x.type === 'fb:onMessage').length, 0,
    'unknown encrypted text must not trigger OrgVN CSKH');
  // Duplicate ciphertext failure does not count as another missing message.
  await service.handleBridgeEvent({ type: 'error', data: {
    code: 2, messageId: 'mid.encrypted.test', threadId: '222',
    timestampMs: now, isFromMe: false,
  } });
  assert.equal((await service.checkHealth()).e2ee.recentUndecryptable, 1);
  assert.equal(service.getE2EEStatus(), 'connected',
    'decrypt failure must not reset the encrypted identity');
});

test('old, self-sent and intentionally unavailable E2EE failures never flag customer messages', async () => {
  const service = fixture();
  service._facebookId = '111';
  const now = Date.now();
  for (const [id, timestampMs, isFromMe, unavailableType] of [
    ['old', now - 6*60_000, false, ''],
    ['own', now, true, ''],
    ['view-once', now, false, 'view_once'],
  ]) {
    await service.handleBridgeEvent({ type: 'error', data: {
      code: 2, messageId: id, timestampMs, isFromMe, unavailableType,
    } });
  }
  assert.equal((await service.checkHealth()).e2ee.recentUndecryptable, 0);
});

test('new 1:1 Facebook sender routes into real thread and database before realtime broadcast', async () => {
  broadcasts.length = 0;
  persisted.length = 0;
  const service = fixture();
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service._recentlySentMessageIds = new Set();
  service.checkAndFetchUserInfo = async () => {};
  await service.handleIncomingMessage({
    messageID: 'mid.new.friend', replyToID: '0', userID: '222',
    timestamp: String(Date.now()), type: 'user', body: 'synthetic test message',
    attachments: { id: 0, url: null },
  });
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].thread_id, '222');
  assert.equal(persisted[0].is_self, 0);
  const delivered = broadcasts.filter(x => x.type === 'fb:onMessage');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].data.message.replyToID, '222');
});

test('failed Facebook persistence never broadcasts a message to chat or OrgVN', async () => {
  const originalSave = db.saveFBMessage;
  broadcasts.length = 0;
  const service = fixture();
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service._recentlySentMessageIds = new Set();
  db.saveFBMessage = () => { throw new Error('simulated database write failure'); };
  try {
    await service.handleIncomingMessage({
      messageID: 'mid.failed.write', replyToID: '222', userID: '222',
      timestamp: String(Date.now()), type: 'user', body: 'synthetic test message',
      attachments: { id: 0, url: null },
    });
    assert.equal(broadcasts.filter(x => x.type === 'fb:onMessage').length, 0);
  } finally {
    db.saveFBMessage = originalSave;
  }
});

test('failed E2EE plaintext persistence preserves the missing-customer-message health warning', async () => {
  broadcasts.length = 0;
  const originalSave = db.saveFBMessage;
  const service = fixture();
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service._recentlySentMessageIds = new Set();
  service.checkAndFetchUserInfo = async () => {};
  const sentAt = Date.now();
  await service.handleBridgeEvent({ type: 'error', data: {
    code: 2, messageId: 'mid.not.saved', threadId: '222',
    timestampMs: sentAt, isFromMe: false,
  } });
  db.saveFBMessage = () => { throw new Error('synthetic DB failure'); };
  try {
    await service.handleE2EEMessage({
      id: 'mid.not.saved', senderId: '222', threadId: '222',
      timestampMs: sentAt, text: 'synthetic plaintext',
    });
    assert.equal((await service.checkHealth()).e2ee.recentUndecryptable, 1);
    assert.equal(broadcasts.filter(x => x.type === 'fb:onMessage').length, 0);
  } finally {
    db.saveFBMessage = originalSave;
  }
});

test('decrypt retry completion removes health warning after receiving genuine plaintext', async () => {
  broadcasts.length = 0;
  persisted.length = 0;
  const service = fixture();
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service._recentlySentMessageIds = new Set();
  service.checkAndFetchUserInfo = async () => {};
  await service.handleBridgeEvent({type:'error',data:{
    code:2, messageId:'mid.recovered', threadId:'222',
    timestampMs:Date.now(), isFromMe:false, isUnavailable:false,
  }});
  assert.equal((await service.checkHealth()).e2ee.recentUndecryptable,1);
  await service.handleE2EEMessage({
    id:'mid.recovered', senderId:'222', threadId:'222',
    timestampMs:Date.now(), text:'Tin đã khôi phục',
  });
  assert.equal((await service.checkHealth()).e2ee.recentUndecryptable,0);
  assert.equal(broadcasts.filter(x=>x.type==='fb:onMessage').length,1);
});