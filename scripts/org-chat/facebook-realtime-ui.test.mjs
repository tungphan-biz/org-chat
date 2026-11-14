import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const path = fileURLToPath(new URL('../../src/ui/lib/chat/facebook/mergeRealtimeContacts.ts', import.meta.url));
const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const exports = {};
runInNewContext(outputText, { exports }, { filename: path, timeout: 3000 });
const { mergeRealtimeFacebookContacts: merge } = exports;
const now = 1794568200000;

test('a stale DB page cannot roll back an incoming live Facebook preview', () => {
  const fromDb = [{ contact_id: 'A', last_message_time: now - 5000, last_message: 'old', unread_count: 1, display_name: 'Server' }];
  const live = [{ contact_id: 'A', last_message_time: now - 1000, last_message: 'new', unread_count: 2, is_replied: 0, display_name: 'Live' }];
  const [contact] = merge(fromDb, live, now);
  assert.equal(contact.last_message, 'new');
  assert.equal(contact.unread_count, 2);
  assert.equal(contact.last_message_time, now - 1000);
  assert.equal(contact.display_name, 'Server');
});

test('new live contact survives an in-flight DB page that predates it', () => {
  const fromDb = [{ contact_id: 'A', last_message_time: now - 50_000 }];
  const live = [{ contact_id: 'B', last_message_time: now - 1000, last_message: 'genuine decrypted message' }];
  assert.deepEqual(merge(fromDb, live, now).map(c => c.contact_id), ['B', 'A']);
});

test('an older cached contact does not override newer database fields', () => {
  const db = [{ contact_id: 'A', last_message_time: now, last_message: 'DB new', unread_count: 0 }];
  const live = [{ contact_id: 'A', last_message_time: now - 5000, last_message: 'stale', unread_count: 5 }];
  const [contact] = merge(db, live, now);
  assert.equal(contact.last_message, 'DB new');
  assert.equal(contact.unread_count, 0);
});

test('old, absent contacts are not resurrected and explicit empty list clears', () => {
  const old = [{ contact_id: 'OLD', last_message_time: now - 3600_000 }];
  assert.deepEqual(merge([{ contact_id: 'CURRENT', last_message_time: now }], old, now).map(c => c.contact_id), ['CURRENT']);
  assert.deepEqual(merge([], old, now), []);
});

test('Facebook subscriptions remain stable while switching chat threads', () => {
  const hook = readFileSync(fileURLToPath(new URL('../../src/ui/hooks/chat/useChatEvents.ts', import.meta.url)), 'utf8');
  assert.match(hook, /export function useChatEvents\(\): void \{\s*useEffect\(\(\) => \{/);
  assert.match(hook, /\}, \[\]\);\s*\}/);
  assert.doesNotMatch(hook, /\}, \[activeThreadId\]\)/);
});
