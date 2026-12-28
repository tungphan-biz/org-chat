import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const sourceFile = fileURLToPath(new URL('../../src/services/login/accountProxy.ts', import.meta.url));
const source = readFileSync(sourceFile, 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const out = {};
runInNewContext(js, {
  exports: out,
  require(id) {
    if (id.includes('accountProxy')) {
      return { supportsAccountProxy: ch => ch === 'facebook' || ch === 'zalo' };
    }
    throw Error('unexpected import ' + id);
  },
}, { filename: sourceFile, timeout: 3000 });
const { applyAccountProxy } = out;

function deps({ paused = false, fail = false } = {}) {
  let reconnectCalls = 0;
  let savedProxyId;
  return {
    getAccount() { return { zalo_id: 'fixture', channel: 'facebook', proxy_id: 12 }; },
    getProxy(id) { return { id, name: 'fixture proxy', host: '127.0.0.1', port: 9999, type: 'http' }; },
    saveAccountProxy(_id, id) { savedProxyId = id; },
    async testProxy() { return { ok: true }; },
    async reconnect() {
      reconnectCalls++;
      if (paused) throw Error('Facebook connection paused: manual');
      if (fail) throw Error('network offline');
    },
    calls: () => reconnectCalls,
    saved: () => savedProxyId,
  };
}

test('paused Facebook connection retains proxy but never reports reconnect success', async () => {
  const service = deps({ paused: true });
  const result = await applyAccountProxy(service, 'fixture', null);
  assert.equal(result.success, true);
  assert.equal(result.connected, false);
  assert.match(result.reconnectError, /paused/);
  assert.equal(service.calls(), 1);
  assert.equal(service.saved(), null);
});

test('actual connected response is distinct from failed reconnect', async () => {
  const service = deps();
  const result = await applyAccountProxy(service, 'fixture', null);
  assert.equal(result.connected, true);
  assert.equal(service.calls(), 1);
});

test('reconnect failure does not claim a connected listener', async () => {
  const service = deps({ fail: true });
  const result = await applyAccountProxy(service, 'fixture', null);
  assert.equal(result.connected, false);
  assert.match(result.reconnectError, /offline/);
});

test('relogin popup keeps visible, scrollable recovery form and selected channel', () => {
  const ui = readFileSync(fileURLToPath(new URL('../../src/ui/components/auth/login/AddAccountModal.tsx', import.meta.url)), 'utf8');
  const card = readFileSync(fileURLToPath(new URL('../../src/ui/components/dashboard/AccountCard.tsx', import.meta.url)), 'utf8');
  assert.match(ui, /max-h-\[calc\(100dvh-24px\)\].*overflow-y-auto/);
  assert.match(ui, /proxyLoadError/);
  assert.match(card, /setAddAccountModalOpen\(true, accountChannel, acc\.proxy_id \?\? null\)/);
  assert.match(card, /disabled=\{reconnecting \|\| disconnecting\}/);
});

test('proxy reconnect of a manually stopped Facebook account refuses silent success', () => {
  const ipc = readFileSync(fileURLToPath(new URL('../../electron/ipc/facebook/facebookIpc.ts', import.meta.url)), 'utf8');
  const fn = ipc.slice(ipc.indexOf('export async function reconnectFacebookAccount('), ipc.indexOf('\n}', ipc.indexOf('export async function reconnectFacebookAccount(')) + 2);
  assert.match(fn, /FacebookConnectionSafety\.reason\(internalId\)/);
  assert.match(fn, /if \(stopReason\) \{/);
  assert.match(fn, /throw new Error\(/);
  assert.doesNotMatch(fn, /if \(stopReason\) return/);
});
