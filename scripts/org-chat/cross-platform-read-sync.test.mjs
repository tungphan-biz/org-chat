import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVerifiedInboxUnread, reconcileFacebookUnreadCount, isOwnFacebookE2EEReadReceipt } from '../../src/services/facebook/facebookUnreadPolicy.ts';
import { noticeCoveredByRead } from '../../src/ui/lib/notifications/readNotice.ts';
import { parseTelegramReadUpdate, applyTelegramReadUpdate } from '../../src/services/telegram/read/telegramReadHistory.ts';

test('Facebook: only explicit, valid inbox counts can reconcile local unread', () => {
  assert.deepEqual(parseVerifiedInboxUnread(undefined), { verified: false, unread: 0 });
  assert.deepEqual(parseVerifiedInboxUnread(null), { verified: false, unread: 0 });
  assert.deepEqual(parseVerifiedInboxUnread('oops'), { verified: false, unread: 0 });
  assert.deepEqual(parseVerifiedInboxUnread(-1), { verified: false, unread: 0 });
  assert.deepEqual(parseVerifiedInboxUnread(0), { verified: true, unread: 0 });
  assert.deepEqual(parseVerifiedInboxUnread(3), { verified: true, unread: 3 });
});

test('Facebook E2EE: normal read receipt from another own device must clear local unread', () => {
  assert.equal(isOwnFacebookE2EEReadReceipt('read-self', false), true);
  assert.equal(isOwnFacebookE2EEReadReceipt('read-self', true), true);
  assert.equal(isOwnFacebookE2EEReadReceipt('read', true), true);
  assert.equal(isOwnFacebookE2EEReadReceipt('read', false), false);
  assert.equal(isOwnFacebookE2EEReadReceipt('played', true), false);
  assert.equal(isOwnFacebookE2EEReadReceipt('delivered', true), false);
  assert.equal(isOwnFacebookE2EEReadReceipt('', true), false);
});

test('Facebook: a read or stale inbox snapshot never hides post-read messages or raises unread', () => {
  assert.equal(reconcileFacebookUnreadCount(5, 5, 0, 0), 0);
  assert.equal(reconcileFacebookUnreadCount(5, 5, 2, 0), 2);
  assert.equal(reconcileFacebookUnreadCount(5, 5, 1, 3), 3);
  assert.equal(reconcileFacebookUnreadCount(0, 0, 0, 9), 0);
});

test('Read notices: only old messages in the same verified read scope can be dismissed', () => {
  assert.equal(noticeCoveredByRead({ timestamp: 100 }, { readWatermarkMs: 100 }), true);
  assert.equal(noticeCoveredByRead({ timestamp: 101 }, { readWatermarkMs: 100 }), false);
  assert.equal(noticeCoveredByRead({ msgId: '900' }, { readMaxId: 900 }), true);
  assert.equal(noticeCoveredByRead({ msgId: '901' }, { readMaxId: 900 }), false);
  assert.equal(noticeCoveredByRead({ msgId: 'fb_non_numeric' }, { readMaxId: 900 }), false);
  assert.equal(noticeCoveredByRead({ timestamp: 100 }, {}), false);
});

function telegramDb({ unread = 3, lastRead = 0, newer = 0 } = {}) {
  const writes = [];
  const state = { unread };
  return {
    writes, state,
    queryOne(sql) {
      if (sql.includes('MAX(CAST(msg_id')) return { max_id: lastRead };
      if (sql.includes('COUNT(*) AS n')) return { n: newer };
      if (sql.includes('SELECT unread_count')) return { unread_count: state.unread, has_mention: 1 };
      throw Error('Unexpected SQL: ' + sql);
    },
    run(sql, params) {
      writes.push({ sql, params });
      if (sql.includes('UPDATE contacts')) state.unread = params[0];
    },
  };
}

test('Telegram: a verified inbox read clears the correct chat, not peer outbox', () => {
  const update = parseTelegramReadUpdate({
    className: 'UpdateReadHistoryInbox', peer: { userId: 42 }, maxId: 110, stillUnreadCount: 0,
  }, p => String(p.userId));
  assert.equal(update?.chatId, '42');
  assert.equal(update?.direction, 'inbox');
  const db = telegramDb({ unread: 3 });
  const result = applyTelegramReadUpdate(db, 'acct', update);
  assert.equal(result.unread, 0);
  assert.equal(db.state.unread, 0);
  assert.ok(db.writes.some(w => w.sql.includes("UPDATE contacts")));

  const outbox = parseTelegramReadUpdate({
    className: 'UpdateReadHistoryOutbox', peer: { userId: 42 }, maxId: 110,
  }, p => String(p.userId));
  const other = telegramDb({ unread: 3 });
  assert.equal(applyTelegramReadUpdate(other, 'acct', outbox).unread, undefined);
  assert.equal(other.state.unread, 3);
});

test('Telegram: new message after read maxId remains unread', () => {
  const db = telegramDb({ unread: 4, newer: 1 });
  const result = applyTelegramReadUpdate(db, 'acct', {
    direction: 'inbox', chatId: '-10042', maxId: 110, stillUnreadCount: 0,
  });
  assert.equal(result.unread, 1);
  assert.equal(db.state.unread, 1);
});

test('Telegram: stale update and scoped forum read cannot clear newer chat unread', () => {
  const db = telegramDb({ unread: 4, lastRead: 120 });
  const stale = applyTelegramReadUpdate(db, 'acct', {
    direction: 'inbox', chatId: '42', maxId: 110, stillUnreadCount: 0,
  });
  assert.equal(stale.unread, undefined);
  assert.equal(db.state.unread, 4);
  const forum = parseTelegramReadUpdate({
    className: 'UpdateReadHistoryInbox', peer: { userId: 42 }, topMsgId: 9,
    maxId: 200, stillUnreadCount: 0,
  }, p => String(p.userId));
  assert.equal(forum.topicId, 9);
  assert.equal(applyTelegramReadUpdate(db, 'acct', forum).unread, undefined);
  assert.equal(db.state.unread, 4);
});
