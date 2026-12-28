import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Script, createContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const policySource = readFileSync(new URL('../../src/services/api/agentReplyPolicy.ts', import.meta.url), 'utf8');

function loadPolicy(db) {
  const compiled = ts.transpileModule(policySource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const context = createContext({
    module, exports: module.exports,
    require: (id) => {
      assert.equal(id, '../database/DatabaseService');
      return { __esModule: true, default: { getInstance: () => db } };
    },
  });
  new Script(compiled).runInContext(context);
  return module.exports;
}

test('Agent reply policy defaults enabled and isolates account + thread across channels', () => {
  const saved = new Map();
  const db = { getSetting: key => saved.get(key) ?? null, setSetting: (key, value) => { saved.set(key, value); } };
  const { getAgentAutoReplyEnabled: get, setAgentAutoReplyEnabled: set, agentReplyPolicyKey: key } = loadPolicy(db);
  assert.equal(get('zalo-a', 'client-1'), true);
  assert.equal(set('zalo-a', 'client-1', false), false);
  assert.equal(get('zalo-a', 'client-1'), false);
  assert.equal(get('zalo-a', 'client-2'), true);
  assert.equal(get('zalo-b', 'client-1'), true);
  assert.equal(get('facebook-a', 'client-1'), true);
  assert.equal(get('telegram-a', 'client-1'), true);
  assert.notEqual(key('a:b', 'c'), key('a', 'b:c'));
  assert.equal(set('zalo-a', 'client-1', true), true);
  assert.equal(get('zalo-a', 'client-1'), true);
  const { getAgentReplyPolicy: policy } = loadPolicy(db);
  const since = policy('zalo-a', 'client-1').enabledSinceMs;
  assert.ok(since > 0, 're-enabling records a new activation watermark');
  assert.equal(set('zalo-a', 'client-1', true), true);
  assert.equal(policy('zalo-a', 'client-1').enabledSinceMs, since, 'unchanged ON does not move the watermark');
  saved.set(key('legacy', 'thread'), '0');
  assert.equal(policy('legacy', 'thread').enabled, false);
  saved.set(key('legacy', 'thread'), '1');
  assert.equal(policy('legacy', 'thread').enabled, true);
});

test('Invalid policies and writes that did not persist never report success', () => {
  const db = { getSetting: () => null, setSetting: () => {} };
  const { getAgentAutoReplyEnabled: get, setAgentAutoReplyEnabled: set } = loadPolicy(db);
  assert.throws(() => get('', 'thread'), /ID/);
  assert.throws(() => set('a', '', false), /ID/);
  assert.throws(() => set('a', 'b', 'false'), /boolean/);
  assert.throws(() => set('a', 'b', false), /Không lưu được/);
});

test('MCP/API send gate checks before every outgoing content send; manual UI IPC remains separate', () => {
  const route = readFileSync(new URL('../../src/services/api/routes/chat.ts', import.meta.url), 'utf8');
  const handler = route.slice(route.indexOf("operationId: 'sendMessage'"), route.indexOf("operationId: 'forwardMessage'"));
  assert.match(handler, /getAgentAutoReplyEnabled\(acc\.id, threadId\)/);
  assert.match(handler, /AGENT_REPLY_DISABLED/);
  for (const fn of ['sendFile', 'sendSticker', 'sendLink', 'sendText']) {
    assert.match(handler, new RegExp('ensureAgentCanSend\\(\\);\\s*const res = await actions\\.' + fn));
  }
  const header = readFileSync(new URL('../../src/ui/components/chat/header/ChatHeader.tsx', import.meta.url), 'utf8');
  assert.match(header, /AgentReplyToggle accountId=\{activeAccountId\} threadId=\{activeThreadId\}/);
});
