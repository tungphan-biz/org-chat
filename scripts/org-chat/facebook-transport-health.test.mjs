import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const requireNode = createRequire(import.meta.url);
const sourceFile = fileURLToPath(new URL('../../src/services/facebook/FacebookService.ts', import.meta.url));
const compiled = ts.transpileModule(readFileSync(sourceFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

const routingFile = fileURLToPath(new URL('../../src/services/facebook/inbound/routeFacebookInbound.ts', import.meta.url));
const routingExports = {};
runInNewContext(ts.transpileModule(readFileSync(routingFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: routingExports }, { filename: routingFile, timeout: 3000 });

const warnings = [];
const broadcasts = [];
const persisted = [];
const fakeDb = {
  queryOne() { return undefined; },
  getFBAccount() { return { facebook_id: '111' }; },
  saveFBMessage(row) { persisted.push(row); return 'new'; },
};
const mockSafety = { reason: () => null, assertAllowed() {}, isCurrent: () => true,
  stopForError: () => false, takeRetry: () => true, resetRetry() {} };
const logger = {
  log() {},
  warn(message) { warnings.push(String(message)); },
  error() {},
  info() {},
  debug() {},
};
const exports = {};
runInNewContext(compiled, {
  exports,
  require(id) {
    if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: mockSafety };
    if (id.includes('EventBroadcaster')) return { __esModule: true, default: { emit(type, data) { broadcasts.push({ type, data }); } } };
    if (id.includes('DatabaseService')) return { __esModule: true, default: { getInstance: () => fakeDb } };
    if (id.includes('routeFacebookInbound')) return routingExports;
    if (id === 'path' || id === 'node:path') return requireNode(id);
    return new Proxy({}, { get(_target, key) {
      if (key === '__esModule') return true;
      return undefined;
    } });
  },
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  process,
  Buffer,
}, { filename: sourceFile, timeout: 3000 });
const { FacebookService } = exports;

function fixture() {
  const service = Object.create(FacebookService.prototype);
  service.accountId = 'facebook-fixture';
  service.e2eeStatus = 'connected';
  service.e2eeEnabled = true;
  service.e2eeBridge = { isAlive: () => true };
  service.listener = { isConnected: () => true,
    getRealtimeStatus: () => ({ socketConnected: true, syncReady: true, lastSyncAtMs: 1234, lastMessageAtMs: null }) };
  service.checkCookieHealth = async () => true;
  service._clearE2EEReconnect = () => {};
  service._scheduleE2EEReconnect = () => {};
  return service;
}

test('Facebook status reports MQTT and E2EE separately without reconnecting', async () => {
  const service = fixture();
  const health = await service.checkHealth();
  assert.equal(health.alive, true);
  assert.equal(health.listenerConnected, true);
  assert.equal(health.e2ee.connected, true);
  assert.equal(health.e2ee.available, true);
  assert.equal(health.e2ee.status, 'connected');
  assert.equal(health.mqtt.socketConnected, true);
  assert.equal(health.mqtt.syncReady, true);
  assert.equal(health.mqtt.lastSyncAtMs, 1234);

  service.e2eeStatus = 'disconnected';
  const degraded = await service.checkHealth();
  assert.equal(degraded.listenerConnected, true);
  assert.equal(degraded.e2ee.connected, false);
  assert.equal(degraded.e2ee.status, 'disconnected');
  assert.equal(degraded.e2ee.available, true);
  service.listener.getRealtimeStatus = () => ({
    socketConnected: true, syncReady: false, lastSyncAtMs: null, lastMessageAtMs: null,
  });
  const noQueue = await service.checkHealth();
  assert.equal(noQueue.alive, false);
  assert.equal(noQueue.listenerConnected, true);
  assert.equal(noQueue.reason, 'message_sync_not_ready');

  service.status = 'cookie_expired';
  const expired = await service.checkHealth();
  assert.equal(expired.alive, false);
  assert.equal(expired.reason, 'cookie_expired');
  assert.equal(expired.e2ee.connected, false);
});

test('health snapshot never validates cookie by fetching Facebook', async () => {
  const service = fixture();
  service.checkCookieHealth = async () => {
    throw Error('unexpected homepage GET during health check');
  };
  const result = await service.checkHealth();
  assert.equal(result.alive, true);
  assert.equal(result.mqtt.syncReady, true);
});

test('cached Facebook session is reused without loading the homepage', async () => {
  const service = Object.create(FacebookService.prototype);
  service.accountId = 'cached-account';
  service.cookie = 'fixture-not-a-real-cookie';
  service.dataFB = null;
  const before = fakeDb.getFBAccount;
  const persistedSession = {
    FacebookID: '111', fb_dtsg: 'cached-token', fb_dtsg_ag: 'cached-token2',
    jazoest: '1', hash: 'hash', sessionID: 'session', clientRevision: 'revision',
  };
  fakeDb.getFBAccount = () => ({
    facebook_id: '111', session_data: JSON.stringify(persistedSession),
  });
  try {
    const session = await service.sessionForConnection();
    assert.equal(session.FacebookID, '111');
    assert.equal(session.cookieFacebook, service.cookie);
    assert.equal(session.fb_dtsg, 'cached-token');
  } finally {
    fakeDb.getFBAccount = before;
  }
});

test('MQTT Online but missing E2EE child schedules recovery without disconnecting MQTT', async () => {
  const service = fixture();
  const recoveries = [];
  service.status = 'connected';
  service.dataFB = { FacebookID: '111' };
  service.e2eeBridge = null;
  service.listener.isActuallyConnected = () => true;
  service._e2eeReconnectTimer = null;
  service.e2eeRetryPromise = null;
  service._e2eeRecoveryBlockedReason = null;
  service._scheduleE2EEReconnect = (reason, delay) => recoveries.push({ reason, delay });
  try {
    assert.equal(await service.ensureConnected(), true);
    assert.equal(recoveries.length, 1);
    assert.match(recoveries[0].reason, /E2EE bridge absent/);
    assert.equal(recoveries[0].delay, 5000);
    assert.ok(service._e2eeRecoveryWatchdogTimer, 'watchdog must stay armed even with no bridge process');

    service._e2eeRecoveryBlockedReason = 'state_unavailable';
    assert.equal(await service.ensureConnected(), true);
    assert.equal(recoveries.length, 1, 'do not replace a blocked Signal identity');
    const health = await service.checkHealth();
    assert.equal(health.e2ee.recoveryBlockedReason, 'state_unavailable');

    service._e2eeRecoveryBlockedReason = null;
    service.e2eeBridge = { isAlive: () => true };
    assert.equal(await service.ensureConnected(), true);
    assert.equal(recoveries.length, 1, 'do not restart an alive bridge while pairing');

    service.e2eeBridge = null;
    service.e2eeEnabled = false;
    assert.equal(await service.ensureConnected(), true);
    assert.equal(recoveries.length, 1, 'manual E2EE disable must be honored');
  } finally {
    service._clearE2EERecoveryWatchdog();
  }
});

test('E2EE recovery watchdog keeps one timer and cleans up on disable', async () => {
  const service = fixture();
  service.status = 'connected';
  service.dataFB = { FacebookID: '111' };
  service.e2eeBridge = null;
  service._scheduleE2EEReconnect = () => {};
  service._startE2EERecoveryWatchdog();
  const first = service._e2eeRecoveryWatchdogTimer;
  service._startE2EERecoveryWatchdog();
  assert.equal(service._e2eeRecoveryWatchdogTimer, first, 'no duplicate watchdog timers');
  service.stopE2EEBridge = async () => {};
  await service.setE2EEEnabled(false);
  assert.equal(service._e2eeRecoveryWatchdogTimer, null);
  assert.equal(service.e2eeEnabled, false);
});

test('transient LightSpeed sync errors never invalidate healthy E2EE', async () => {
  warnings.length = 0;
  const service = fixture();
  await service.handleBridgeEvent({
    type: 'error',
    data: { code: 0, message: 'failed to ensure db 41 is synced' },
  });
  assert.equal(service.getE2EEStatus(), 'connected');
  assert.equal(service.isE2EEConnected(), true);
  assert.ok(warnings.some(line => line.includes('LightSpeed socket sync timed out')));
});

test('real E2EE disconnect still marks E2EE unavailable and schedules recovery', async () => {
  const service = fixture();
  const recovery = [];
  service._scheduleE2EEReconnect = (...args) => recovery.push(args);
  await service.handleBridgeEvent({ type: 'disconnected', data: { isE2EE: true } });
  assert.equal(service.getE2EEStatus(), 'disconnected');
  assert.equal(service.isE2EEConnected(), false);
  assert.equal(recovery.length, 1);
});

test('LightSpeed reconnect does not falsely mark disconnected E2EE as connected', async () => {
  const service = fixture();
  service.e2eeStatus = 'disconnected';
  await service.handleBridgeEvent({ type: 'reconnected', data: {} });
  assert.equal(service.getE2EEStatus(), 'disconnected');
});

test('unknown Facebook sender never blocks message delivery on a pending profile lookup', async () => {
  broadcasts.length = 0;
  persisted.length = 0;
  const service = fixture();
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service._recentlySentMessageIds = new Set();
  let lookupStarted = false;
  service.checkAndFetchUserInfo = () => {
    lookupStarted = true;
    return new Promise(() => {}); // Simulate a stalled E2EE/profile network call.
  };
  const msg = {
    userID: '222', messageID: 'mid.fixture-realtime', replyToID: '222',
    timestamp: String(Date.now()), body: 'Chào bạn', attachments: { id: 0, url: null },
  };
  await Promise.race([
    service.handleIncomingMessage(msg),
    new Promise((_, reject) => setTimeout(() => reject(Error('delivery blocked by profile lookup')), 1000)),
  ]);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].is_self, 0);
  assert.equal(broadcasts.filter(e => e.type === 'fb:onMessage').length, 1);
  assert.equal(lookupStarted, true);
});

test('MQTT socket alone is not queue readiness and diagnostics never reveal sync token', () => {
  const mqttFile = fileURLToPath(new URL('../../src/services/facebook/FacebookMQTTListener.ts', import.meta.url));
  const mqttExports = {};
  const js = ts.transpileModule(readFileSync(mqttFile, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  runInNewContext(js, {
    exports: mqttExports,
    require(id) {
      if (id === 'events') return requireNode('events');
      if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: mockSafety };
      return new Proxy({}, { get(_target, key) { return key === '__esModule' ? true : undefined; } });
    },
    console, setTimeout, clearTimeout, setInterval, clearInterval, process, Buffer,
  }, { filename: mqttFile, timeout: 3000 });
  const listener = Object.create(mqttExports.FacebookMQTTListener.prototype);
  listener.client = { connected: true };
  listener.accountId = 'fixture';
  listener.syncReady = false;
  listener.lastSyncAtMs = 0;
  listener.lastMessageAtMs = 0;
  listener.emit = () => {};
  assert.equal(listener.isConnected(), true);
  assert.equal(listener.getRealtimeStatus().syncReady, false);
  listener.handleMQTTMessage({ syncToken: 'private-synchronization-token', firstDeltaSeqId: '99' });
  assert.equal(listener.getRealtimeStatus().syncReady, true);
  assert.ok(listener.getRealtimeStatus().lastSyncAtMs > 0);
  assert.equal(JSON.stringify(listener.getRealtimeStatus()).includes('private-synchronization-token'), false);
  listener.client.connected = false;
  assert.equal(listener.getRealtimeStatus().syncReady, false);
});

test('MQTT processes messages in a queue acknowledgement and isolates malformed deltas', () => {
  const file = fileURLToPath(new URL('../../src/services/facebook/FacebookMQTTListener.ts', import.meta.url));
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const out = {};
  runInNewContext(js, {
    exports: out,
    require(id) {
      if (id === 'events') return requireNode('events');
      if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: mockSafety };
      return new Proxy({}, { get(_target, key) { return key === '__esModule' ? true : undefined; } });
    },
    console, setTimeout, clearTimeout, setInterval, clearInterval, process, Buffer,
  }, { filename: file, timeout: 3000 });
  const listener = new out.FacebookMQTTListener({}, 'fixture', '0');
  const received = [];
  listener.on('message', msg => received.push(msg));
  // The old parser returned immediately after syncToken and never delivered
  // the message in the SAME packet; an invalid sibling also aborted the batch.
  listener.handleMQTTMessage({
    syncToken: 'do-not-log-me', firstDeltaSeqId: '100',
    deltas: [
      null,
      { class: 'NewMessage', messageMetadata: {
        messageId: 'mid.mqtt-incoming', actorFbId: '222',
        timestamp: String(Date.now()), threadKey: { otherUserFbId: '222' },
      }, body: 'Customer message' },
      // Some Messenger responses contain a nested customer-message delta.
      { class: 'NewMessage', deltaNewMessage: {
        messageMetadata: {
          messageId: 'mid.nested-incoming', actorFbId: '333',
          timestamp: String(Date.now()), threadKey: { otherUserFbId: '333' },
        },
        body: 'Second customer message',
      } },
      // Never invent a customer message from an unrecognized control delta.
      { class: 'ControlDelta', deltaNewMessage: { body: 'not a valid message' } },
    ],
  });
  assert.equal(received.length, 2);
  assert.equal(received[0].messageID, 'mid.mqtt-incoming');
  assert.equal(received[0].userID, '222');
  assert.equal(received[1].messageID, 'mid.nested-incoming');
  assert.equal(received[1].userID, '333');
  assert.ok(listener.getRealtimeStatus().lastMessageAtMs > 0);
  assert.equal(warnings.some(line => line.includes('Skipped malformed MQTT delta')), true);
});

test('five queue-not-found responses re-arm MQTT before scheduling reconnect', () => {
  const file = fileURLToPath(new URL('../../src/services/facebook/FacebookMQTTListener.ts', import.meta.url));
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = {};
  runInNewContext(js, {
    exports: mod,
    require(id) {
      if (id === 'events') return requireNode('events');
      if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: mockSafety };
      return new Proxy({}, { get(_target, key) { return key === '__esModule' ? true : undefined; } });
    },
    console, setTimeout, clearTimeout, setInterval, clearInterval, process, Buffer,
  }, { filename: file, timeout: 3000 });
  const listener = new mod.FacebookMQTTListener({}, 'fixture', '123');
  listener.client = { connected: true, off() {}, removeAllListeners() {}, end() {} };
  listener.queueErrorCount = 4;
  listener.shouldReconnect = true;
  const scheduled = [];
  listener.scheduleReconnect = function (fullReset) {
    scheduled.push({ fullReset, enabled: this.shouldReconnect });
  };
  listener.handleMQTTMessage({ errorCode: 'ERROR_QUEUE_NOT_FOUND' });
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].fullReset, true);
  assert.equal(scheduled[0].enabled, true, 'a server error must not turn off inbound forever');
});

test('repeated MQTT queue overflow backs off instead of disabling inbound permanently', () => {
  const file = fileURLToPath(new URL('../../src/services/facebook/FacebookMQTTListener.ts', import.meta.url));
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = {};
  const delays = [];
  runInNewContext(js, {
    exports: mod,
    require(id) {
      if (id === 'events') return requireNode('events');
      if (id.includes('Logger')) return { __esModule: true, default: logger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: mockSafety };
      return new Proxy({}, { get(_target, key) { return key === '__esModule' ? true : undefined; } });
    },
    console, setTimeout: (_fn, ms) => { delays.push(ms); return 1; },
    clearTimeout() {}, setInterval, clearInterval, process, Buffer,
  }, { filename: file, timeout: 3000 });
  const listener = new mod.FacebookMQTTListener({}, 'fixture', '123');
  listener.client = { connected: true, removeAllListeners() {}, end() {} };
  listener.overflowRetryCount = 3;
  listener.shouldReconnect = true;
  listener.handleMQTTMessage({ errorCode: 'ERROR_QUEUE_OVERFLOW' });
  assert.equal(listener.shouldReconnect, true);
  assert.equal(listener._reconnectPending, true);
  assert.equal(delays.at(-1), 300000, 'slow recovery must be rate limited to 5min');
});
