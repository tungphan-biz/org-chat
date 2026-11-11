import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { resolveOrgChatDbPath, assertOrgChatAbsoluteDbPath } from '../../src/utils/app/orgChatDataPaths.ts';

test('allows only relative database paths under Org-Chat private userData', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'org-chat-path-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(resolveOrgChatDbPath(root, 'deplao-tool.db'), join(root, 'deplao-tool.db'));
  assert.equal(resolveOrgChatDbPath(root, 'workspace-test/deplao-tool.db'), join(root, 'workspace-test', 'deplao-tool.db'));
  for (const name of [
    '', '../Deplao/deplao-tool.db', 'workspace/../../Deplao/deplao-tool.db',
    '/private/tmp/outside.db', 'C:\\AppData\\Deplao\\deplao-tool.db',
    'workspace\\deplao-tool.db', 'workspace//deplao-tool.db',
    'workspace/./deplao-tool.db', 'other.sqlite', 'file.txt', 'workspace/../deplao-tool.db',
  ]) assert.throws(() => resolveOrgChatDbPath(root, name), undefined, name);
});

test('rejects symlinks inside local storage, including a symlink to another app', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'org-chat-isolation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const other = join(root, 'other-app');
  const data = join(root, 'org-chat-profile');
  mkdirSync(other);
  mkdirSync(data);
  symlinkSync(other, join(data, 'workspace-copy'), 'dir');
  assert.throws(() => resolveOrgChatDbPath(data, 'workspace-copy/deplao-tool.db'), /symlink/);
  assert.equal(resolveOrgChatDbPath(data, 'workspace-independent/deplao-tool.db'), join(data, 'workspace-independent', 'deplao-tool.db'));
});

test('absolute DB entrypoints cannot escape the private profile', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'org-chat-absolute-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(assertOrgChatAbsoluteDbPath(root, join(root, 'workspace-1', 'deplao-tool.db')), join(root, 'workspace-1', 'deplao-tool.db'));
  for (const path of [
    join(root, '..', 'Deplao', 'deplao-tool.db'),
    join(root, '..', 'outside.db'), ':memory:',
  ]) assert.throws(() => assertOrgChatAbsoluteDbPath(root, path));
});
