import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const path = fileURLToPath(new URL('../../src/services/facebook/FacebookThreadManager.ts', import.meta.url));
const source = readFileSync(path, 'utf8');
// Load the real pure unread-count policy; an empty module mock was turning
// valid PENDING GraphQL results into a false test failure.
const policyPath = fileURLToPath(new URL('../../src/services/facebook/facebookUnreadPolicy.ts', import.meta.url));
const policyCompiled = ts.transpileModule(readFileSync(policyPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const policyExports = {};
runInNewContext(policyCompiled, { exports: policyExports }, { filename: policyPath, timeout: 3000 });
let lastForm = null;
const fakeNode = {
  thread_key: { other_user_id: '24680' },
  updated_time_precise: '1794580000000',
  all_participants: { edges: [
    { node: { messaging_actor: { id: '111', name: 'Self' } } },
    { node: { messaging_actor: { id: '24680', name: 'New request' } } },
  ] },
  last_message: { nodes: [{ snippet: 'Messenger supplied preview' }] },
  unread_count: 1,
};
const fakeResponse = {
  o0: { data: { viewer: { message_threads: { nodes: [fakeNode] } } } },
};
const mockRequire = (id) => {
  if (id === 'axios') return { __esModule: true, default: {
    post: async (_url, form) => {
      lastForm = form;
      return { data: JSON.stringify(fakeResponse) };
    },
  }};
  if (id.includes('FacebookUtils')) return {
    buildFormData: () => ({}),
    buildPostConfig: (_url, form) => ({ url: 'https://example.invalid', data: form, headers: {}, timeout: 5000 }),
    parseFBResponse: () => ({}),
    rateLimitDelay: async () => {},
  };
  if (id.includes('facebookTemplate')) return { templateFromStoryAttachment: () => null };
  if (id.includes('FacebookGraphQLResult')) return { assertFacebookMutationSuccess: () => {}, parseFacebookResponse: () => ({}) };
  if (id.includes('facebookUnreadPolicy')) return policyExports;
  if (id.includes('Logger')) return { __esModule: true, default: { log() {}, warn() {}, error() {} } };
  return {};
};
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports, require: mockRequire, URLSearchParams, Buffer, console }, { filename: path, timeout: 3000 });
const { getThreadListPage, parseThreadNodes, facebookActivityMs } = exports;

test('request folder uses a bounded PENDING GraphQL list and keeps real message preview', async () => {
  const dataFB = { FacebookID: '111', cookieFacebook: 'fixture-not-a-cookie' };
  const page = await getThreadListPage(dataFB, 'local', null, 50, null, ['PENDING']);
  const form = JSON.parse(lastForm.queries).o0.query_params;
  assert.deepEqual([...form.tags], ['PENDING']);
  assert.equal(form.limit, 50);
  assert.equal(form.before, null);
  assert.equal(page.error, undefined);
  assert.equal(page.threads.length, 1);
  assert.equal(page.threads[0].id, '24680');
  assert.equal(page.threads[0].name, 'New request');
  assert.equal(page.threads[0].last_message_preview, 'Messenger supplied preview');
  assert.equal(page.threads[0].last_message_at, 1794580000000);
  assert.equal(page.threads[0].lastActivityMs, 1794580000000);
});

test('normal INBOX query remains distinct from PENDING requests', async () => {
  await getThreadListPage({ FacebookID: '111', cookieFacebook: '' }, 'local', null, 50, null, ['INBOX']);
  const form = JSON.parse(lastForm.queries).o0.query_params;
  assert.deepEqual([...form.tags], ['INBOX']);
});

test('timestamps retain milliseconds so a new request is visible at the top of the chat list', () => {
  assert.equal(facebookActivityMs('1794580000000'), 1794580000000);
  assert.equal(facebookActivityMs(1794580000), 1794580000000);
  assert.equal(facebookActivityMs('invalid'), 0);
  const parsed = parseThreadNodes(JSON.stringify(fakeResponse), 'local', '111');
  assert.equal(parsed[0].last_message_at, 1794580000000);
});

test('history sync discovers pending previews but does not automatically open request history', () => {
  const history = readFileSync(fileURLToPath(new URL('../../src/services/facebook/history/FacebookHistorySyncService.ts', import.meta.url)), 'utf8');
  assert.match(history, /await service\.getLatestPendingThreads\(\)/);
  assert.match(history, /if \(thread\.isPending\) \{\s*status\.threadsDone \+= 1;\s*continue;/);
  assert.match(history, /db\.saveFBThreads\(service\.getAccountId\(\), pending, \{ preserveUnread: true \}\)/);
});

test('mailbox polling is bounded and bypasses heavy E2EE history sync', () => {
  const hook = readFileSync(fileURLToPath(new URL('../../src/ui/hooks/chat/useChatEvents.ts', import.meta.url)), 'utf8');
  assert.match(hook, /mailboxOnly: true/);
  assert.match(hook, /5 \* 60_000/);
  assert.match(hook, /isEmployeeMode\(\)/);
  const ipcSource = readFileSync(fileURLToPath(new URL('../../electron/ipc/facebook/facebookIpc.ts', import.meta.url)), 'utf8');
  assert.match(ipcSource, /params\.mailboxOnly \? \{ messages: 0 \}/);
  assert.match(ipcSource, /pendingThreads = newest\.filter\(thread => !inboxIds\.has\(String\(thread\.id\)\)\)/);
});

test('thread metadata updates never roll a newer message timestamp backwards', () => {
  const db = readFileSync(fileURLToPath(new URL('../../src/services/database/DatabaseService.ts', import.meta.url)), 'utf8');
  assert.match(db, /last_message_at = MAX\(COALESCE\(fb_threads\.last_message_at, 0\), COALESCE\(excluded\.last_message_at, 0\)\)/);
});

test('reconciliation saves latest pending first and preserves existing INBOX membership', () => {
  const ipcSource = readFileSync(fileURLToPath(new URL('../../electron/ipc/facebook/facebookIpc.ts', import.meta.url)), 'utf8');
  assert.match(ipcSource, /const newest = await service\.getLatestPendingThreads\(\)/);
  assert.match(ipcSource, /db\.saveFBThreads\(internalId, pendingThreads, \{ preserveUnread: true \}\)/);
  assert.match(ipcSource, /db\.saveFBThreads\(internalId, inboxThreads, \{ preserveUnread: true \}\)/);
  assert.match(ipcSource, /mailbox_folder: 'INBOX'/);
  assert.match(ipcSource, /params\.mailboxOnly \? \{ messages: 0 \}/);
});
