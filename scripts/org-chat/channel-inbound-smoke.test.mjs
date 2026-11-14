// Offline channel-regression tests: synthetic messages only, no user accounts,
// network calls, cookies, API tokens or real production databases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function loadFunction(relativeFile, functionName) {
  const file = fileURLToPath(new URL('../../' + relativeFile, import.meta.url));
  const sourceText = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declaration = source.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === functionName,
  );
  assert.ok(declaration, `Required channel function missing: ${functionName}`);
  const code = declaration.getText(source) + `\nexports.${functionName} = ${functionName};`;
  const compiled = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, tgDebugLog() {}, tgLog() {} }, { filename: file, timeout: 3000 });
  assert.equal(typeof exports[functionName], 'function');
  return exports[functionName];
}

test('Zalo reconnect guard refuses stale listener retries and resets retry budget', () => {
  // The pure reconnect guard is imported directly to exercise its real behavior.
  const file = fileURLToPath(new URL('../../src/utils/zalo/zaloListenerRetry.ts', import.meta.url));
  const exports = {};
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiled, { exports }, { filename: file, timeout: 3000 });
  const install = exports.installZaloListenerRetryGuard;
  assert.equal(typeof install, 'function');

  let accountOwnsListener = true;
  let starts = 0;
  let blocked = 0;
  const listener = {
    retryCount: { 5008: { count: 4 }, 5007: { count: 2 } },
    canRetry(code) { return code === 5008; },
    start() { starts++; return starts; },
  };
  const guard = install(listener, {
    allowRetry: () => accountOwnsListener,
    onBlocked: () => blocked++,
  });
  assert.equal(listener.start(), 1);
  assert.equal(listener.canRetry(5008), true);
  assert.equal(listener.canRetry(1234), false);
  accountOwnsListener = false; // replaced, signed out or account deleted
  assert.equal(listener.canRetry(5008), false);
  assert.equal(listener.start(), undefined);
  assert.equal(starts, 1, 'retired listener must never reopen');
  assert.equal(blocked, 1);
  guard.resetRetryBudget();
  assert.equal(listener.retryCount[5008].count, 0);
  assert.equal(listener.retryCount[5007].count, 0);
});

test('Telegram incoming message persists once with canonical channel/owner identity', () => {
  const persist = loadFunction('src/services/telegram/TelegramUserListener.ts', 'persistTelegramMessage');
  const operations = [];
  const db = {
    queryOne(_sql, _args) { return null; },
    run(sql, args) { operations.push({ sql, args }); },
  };
  const message = {
    msgId: 'fake-mid-1', accountId: 'fake-account', chatId: 'fake-chat', threadType: 0,
    senderId: 'fake-sender', content: 'synthetic only', msgType: 'text', timestamp: 123456,
    isSelf: false, attachments: [],
  };
  const result = persist(db, message);
  assert.equal(result.status, 'inserted');
  assert.equal(result.chatId, 'fake-chat');
  assert.equal(operations.length, 1);
  assert.match(operations[0].sql, /INSERT INTO messages/);
  assert.match(operations[0].sql, /'telegram_user'/);
  assert.ok(operations[0].args.includes('fake-account'));
  assert.ok(operations[0].args.includes('fake-chat'));

  assert.equal(persist(db, { ...message, msgId: '' }).status, 'ignored');
  assert.equal(persist(db, { ...message, chatId: '' }).status, 'ignored');
  assert.equal(operations.length, 1, 'missing identifiers must not touch DB');
});

test('Telegram replays are deduplicated and DB failures never report inserted', () => {
  const persist = loadFunction('src/services/telegram/TelegramUserListener.ts', 'persistTelegramMessage');
  const message = {
    msgId: 'fake-mid-2', accountId: 'fake-account', chatId: 'fake-chat', threadType: 0,
    senderId: 'fake-sender', content: 'synthetic only', msgType: 'text', timestamp: 123456,
    isSelf: false, attachments: [],
  };
  const existing = {
    msg_id: message.msgId, attachments: '[]', content: message.content, msg_type: message.msgType,
  };
  const writes = [];
  const db = {
    queryOne() { return existing; },
    run(sql, args) { writes.push({ sql, args }); },
  };
  const replay = persist(db, message);
  assert.equal(replay.status, 'duplicate');
  assert.ok(writes.length === 1 && /UPDATE messages/.test(writes[0].sql));
  const failed = persist({
    queryOne() { return null; },
    run() { throw new Error('disk unavailable'); },
  }, message);
  assert.equal(failed.status, 'failed');
});
