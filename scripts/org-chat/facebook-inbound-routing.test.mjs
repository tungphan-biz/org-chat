import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const path = fileURLToPath(new URL('../../src/services/facebook/inbound/routeFacebookInbound.ts', import.meta.url));
const exports = {};
const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
runInNewContext(outputText, { exports }, { filename: path, timeout: 3000 });
const { routeFacebookInbound: route } = exports;

const base = { messageID: 'synthetic-mid', replyToID: '333', userID: '222', type: 'user' };
const account = '111';

test('existing 1:1 thread keeps exact id and sender classification', () => {
  const result = route(base, account);
  assert.equal(result.accepted, true);
  assert.equal(result.threadId, '333');
  assert.equal(result.isSelf, false);
  assert.equal(result.recoveredDirectThread, false);
});

test('new one-to-one contact can route from verified numeric sender without thread key', () => {
  const result = route({ ...base, replyToID: '0' }, account);
  assert.equal(result.accepted, true);
  assert.equal(result.threadId, '222');
  assert.equal(result.recoveredDirectThread, true);
});

test('do not invent a thread from own echo or unknown account', () => {
  assert.equal(route({ ...base, replyToID: '0', userID: account }, account).accepted, false);
  assert.equal(route({ ...base, replyToID: '0' }, '').accepted, false);
});

test('do not guess group messages from an actor ID', () => {
  assert.deepEqual(
    { ...route({ ...base, replyToID: '0', type: 'group' }, account) },
    { accepted: false, reason: 'missing_thread_id' }
  );
});

test('E2EE JID normalizes to canonical numeric thread id', () => {
  const result = route({ ...base, replyToID: '333@msgr', userID: '222@msgr' }, account);
  assert.equal(result.accepted, true);
  assert.equal(result.threadId, '333');
  assert.equal(result.senderId, '222');
});

test('events without a message id never enter the plaintext inbox', () => {
  const result = route({ ...base, messageID: '' }, account);
  assert.deepEqual({ ...result }, { accepted: false, reason: 'missing_message_id' });
});
