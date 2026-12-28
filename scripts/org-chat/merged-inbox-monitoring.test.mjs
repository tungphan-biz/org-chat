import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Script, createContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../../src/ui/lib/chat/conversations/mergedInboxTracking.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const mod = { exports: {} };
new Script(compiled).runInContext(createContext({ module: mod, exports: mod.exports }));
const { readFollowedAccounts, saveFollowedAccounts, trackingStorageKey } = mod.exports;

function store() {
  const values = new Map();
  return {
    values,
    getItem: k => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
  };
}

test('first load selects all visible accounts once and does not auto-follow future accounts', () => {
  const s = store();
  assert.deepEqual([...readFollowedAccounts(['zalo-1', 'facebook-2'], 'ws1', s)], ['zalo-1', 'facebook-2']);
  assert.ok(s.values.has(trackingStorageKey('ws1')));
  assert.deepEqual([...readFollowedAccounts(['zalo-1', 'facebook-2', 'telegram-3'], 'ws1', s)], ['zalo-1', 'facebook-2']);
});

test('selection persists across single-account viewing/reload and respects account visibility', () => {
  const s = store();
  readFollowedAccounts(['zalo-1', 'facebook-2', 'telegram-3'], 'ws1', s);
  assert.deepEqual([...saveFollowedAccounts(['zalo-1', 'facebook-2', 'telegram-3'], ['facebook-2'], 'ws1', s)], ['facebook-2']);
  assert.deepEqual([...readFollowedAccounts(['zalo-1', 'facebook-2', 'telegram-3'], 'ws1', s)], ['facebook-2']);
  assert.deepEqual([...readFollowedAccounts(['zalo-1', 'telegram-3'], 'ws1', s)], [], 'hidden/forbidden IDs never leak');
  assert.deepEqual([...readFollowedAccounts(['zalo-1', 'facebook-2'], 'ws1', s)], ['facebook-2'], 'restored assignment visible again');
});

test('zero selected is valid and never falls back to active account; one selected is valid', () => {
  const s = store();
  saveFollowedAccounts(['a', 'b'], [], 'ws1', s);
  assert.deepEqual([...readFollowedAccounts(['a', 'b'], 'ws1', s)], []);
  saveFollowedAccounts(['a', 'b'], ['b'], 'ws1', s);
  assert.deepEqual([...readFollowedAccounts(['a', 'b'], 'ws1', s)], ['b']);
});

test('monitoring stays inside the selected workspace and cannot persist invisible IDs', () => {
  const s = store();
  saveFollowedAccounts(['a', 'b'], ['a', 'unassigned'], 'ws1', s);
  assert.deepEqual([...readFollowedAccounts(['a', 'b'], 'ws1', s)], ['a']);
  assert.deepEqual([...readFollowedAccounts(['c'], 'ws2', s)], ['c']);
  assert.deepEqual([...readFollowedAccounts(['a', 'b'], 'ws1', s)], ['a']);
});

test('the unified view is the default, and runtime scope remains account-bound', () => {
  const appStore = readFileSync(new URL('../../src/ui/store/app/appStore.ts', import.meta.url), 'utf8');
  const sidebar = readFileSync(new URL('../../src/ui/components/layout/sidebar/Sidebar.tsx', import.meta.url), 'utf8');
  const list = readFileSync(new URL('../../src/ui/components/chat/conversations/ConversationList.tsx', import.meta.url), 'utf8');
  const modal = readFileSync(new URL('../../src/ui/components/dashboard/MergedInboxModal.tsx', import.meta.url), 'utf8');
  assert.match(appStore, /mergedInboxMode: true,/);
  assert.match(sidebar, /readFollowedAccounts\(ids, workspaceId\)/);
  assert.match(list, /const included = new Set\(mergedInboxAccounts\)/);
  assert.match(list, /mergedInboxMode && mergedInboxAccounts\.length === 0/);
  assert.match(modal, /saveFollowedAccounts/);
  assert.doesNotMatch(modal, /selected\.length < 2/);
});
