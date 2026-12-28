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

let failStage = 'hello';
const created = [];
const warnings = [];
const fakeLogger = {
  log() {}, info() {}, debug() {}, warn(s) { warnings.push(String(s)); },
  error(s) { warnings.push(String(s)); },
};
const fakeExports = {};
runInNewContext(compiled, {
  exports: fakeExports,
  require(id) {
    if (id.includes('FacebookUtils')) return {
      resolveE2EEBinaryPath() {
        if (failStage === 'binary') throw Error('bridge binary unavailable');
        return '/test/bridge';
      },
      parseE2EECookies() {
        if (failStage === 'cookies') throw Error('invalid cookie fixture');
        return { fixture: 'valid' };
      },
    };
    if (id.includes('e2ee/FacebookE2EEBridge')) return {
      FacebookE2EEBridge: {
        create() {
          const bridge = {
            spawn() {},
            async close() {},
            async hello() {
              if (failStage === 'hello') throw Error('transient hello fixture');
              return { protocolVersion: 1, bridgeVersion: 'fixture' };
            },
          };
          created.push(bridge);
          return bridge;
        },
      },
    };
    if (id.includes('e2ee/FacebookE2EEStateStore')) return {
      FacebookE2EEStateStore: class {
        async load() {
          if (failStage === 'state') throw Error('Keychain temporarily unavailable');
          return null;
        }
      },
    };
    if (id.includes('Logger')) return { __esModule: true, default: fakeLogger };
    if (id.includes('FacebookConnectionSafety')) return { FacebookConnectionSafety: {
      reason: () => null, assertAllowed() {}, stopForError: () => false,
      isCurrent: () => true, resetRetry() {}, takeRetry: () => true,
    } };
    if (id.includes('FacebookMetrics')) return { metricInc() {} };
    if (id.includes('EventBroadcaster')) return {
      __esModule: true, default: { emit() {} },
    };
    if (id === 'path' || id === 'node:path' || id === 'crypto' || id === 'node:crypto') {
      return requireNode(id);
    }
    return new Proxy({}, { get(_target, prop) { return prop === '__esModule' ? true : undefined; } });
  },
  console, setTimeout, clearTimeout, setInterval, clearInterval, Buffer, process,
}, { filename: sourceFile, timeout: 3000 });

const { FacebookService } = fakeExports;
function fixture() {
  const service = Object.create(FacebookService.prototype);
  service.accountId = 'fixture';
  service._facebookId = '111';
  service.dataFB = { FacebookID: '111' };
  service.status = 'connected';
  service.e2eeStatus = 'disconnected';
  service.e2eeEnabled = true;
  service.e2eeBridgeGen = 0;
  service._e2eeReconnectAttempts = 0;
  const retries = [];
  service._scheduleE2EEReconnect = (reason) => retries.push(reason);
  return { service, retries };
}

test('Facebook: transient bridge hello failure schedules an automatic retry', async () => {
  failStage = 'hello';
  const { service, retries } = fixture();
  await service.startE2EEBridge('111');
  assert.equal(service.e2eeBridge, null);
  assert.equal(service.e2eeStatus, 'error');
  assert.equal(service._e2eeRecoveryBlockedReason, null);
  assert.deepEqual(retries, ['bridge hello failed']);
});

test('Facebook: invalid E2EE cookies fail closed without a reconnect storm', async () => {
  failStage = 'cookies';
  const { service, retries } = fixture();
  await service.startE2EEBridge('111');
  assert.equal(service.e2eeBridge, null);
  assert.equal(service.e2eeStatus, 'error');
  assert.equal(service._e2eeRecoveryBlockedReason, 'invalid_cookies');
  assert.equal(retries.length, 0);
});

test('Facebook: unavailable Signal state never creates a replacement identity', async () => {
  failStage = 'state';
  const { service, retries } = fixture();
  await service.startE2EEBridge('111');
  assert.equal(service.e2eeBridge, null);
  assert.equal(service.e2eeStatus, 'error');
  assert.equal(service._e2eeRecoveryBlockedReason, 'state_unavailable');
  assert.equal(retries.length, 0);
});

test('Facebook: missing executable reports unavailable E2EE rather than Online', async () => {
  failStage = 'binary';
  const { service, retries } = fixture();
  await service.startE2EEBridge('111');
  assert.equal(service.e2eeEnabled, false);
  assert.equal(service.e2eeStatus, 'error');
  assert.equal(service._e2eeRecoveryBlockedReason, 'missing_binary');
  assert.equal(retries.length, 0);
});
