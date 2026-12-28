import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const src = fileURLToPath(new URL('../../src/ui/lib/notifications/NotificationService.ts', import.meta.url));
const cutoffFile = fileURLToPath(new URL('../../src/ui/lib/notifications/readNotice.ts', import.meta.url));
function transpile(file) {
  return ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

function setup() {
  const cutoff = { exports: {} };
  runInNewContext(transpile(cutoffFile), cutoff);
  const instances = [];
  class FakeNotification {
    static permission = 'granted';
    constructor(title, props) {
      this.title = title;
      this.props = props;
      instances.push(this);
    }
    close() { this.onclose?.(); }
  }
  let now = 1_000;
  class FakeDate extends Date { static now() { return now; } }
  const context = { exports: {} };
  runInNewContext(transpile(src) + '\nexports.__testQueue = notifQueue;', {
    ...context,
    Notification: FakeNotification,
    window: { Notification: FakeNotification },
    Date: FakeDate,
    setTimeout() { return 1; },
    clearTimeout() {},
    require() { return cutoff.exports; },
    console,
  });
  return {
    api: context.exports, instances, setNow(v) { now = v; },
    info(accountId, threadId, messageTimestampMs, messageId) {
      return { zaloId: accountId, threadId, threadType: 0, messageTimestampMs, messageId };
    },
  };
}

for (const platform of ['facebook', 'telegram']) {
  test(`${platform}: a read of the older message cannot remove a newer queued notice`, () => {
    const f = setup();
    const account = `${platform}-account`;
    // Keep the OS notification slot occupied so the rapid pair stays queued.
    f.api.showDesktopNotification('busy', 'busy', undefined, f.info('other-account', 'other', 10, 'busy'));
    f.setNow(1_100);
    f.api.showDesktopNotification('older', 'old', undefined, f.info(account, 'thread', 100, 'old'));
    f.setNow(1_200);
    f.api.showDesktopNotification('newer', 'new', undefined, f.info(account, 'thread', 200, 'new'));
    assert.equal(f.api.__testQueue.length, 1);
    assert.equal(f.api.__testQueue[0].title, 'newer');
    assert.equal(f.api.__testQueue[0].threadInfo.messageId, 'new');
    assert.equal(f.api.__testQueue[0].threadInfo.messageTimestampMs, 200);

    f.api.dismissReadNotifications(account, 'thread', { readWatermarkMs: 150 });
    assert.equal(f.api.__testQueue.length, 1, 'newer message survives old read');
    f.api.dismissReadNotifications('another-account', 'thread', { readWatermarkMs: 300 });
    assert.equal(f.api.__testQueue.length, 1, 'read is scoped to one account');
    f.api.dismissReadNotifications(account, 'thread', { readWatermarkMs: 200 });
    assert.equal(f.api.__testQueue.length, 0, 'newer read can dismiss it');
  });

  test(`${platform}: out-of-order old event does not replace a newer queued message`, () => {
    const f = setup();
    f.api.showDesktopNotification('busy', 'busy', undefined, f.info('other', 'other', 10, 'busy'));
    f.setNow(1_100);
    f.api.showDesktopNotification('newer', 'new', undefined, f.info(platform, 'thread', 200, 'new'));
    f.setNow(1_200);
    f.api.showDesktopNotification('older', 'old', undefined, f.info(platform, 'thread', 100, 'old'));
    assert.equal(f.api.__testQueue[0].title, 'newer');
    assert.equal(f.api.__testQueue[0].threadInfo.messageTimestampMs, 200);
  });
}

test('other notifications without message markers stay unchanged', () => {
  const f = setup();
  f.api.showDesktopNotification('busy', 'busy', undefined, f.info('other', 'other', 10, 'busy'));
  f.setNow(1_100);
  f.api.showDesktopNotification('ERP reminder', 'Reminder content', undefined, { zaloId: 'zalo', threadId: 'thread', threadType: 0 });
  f.api.dismissReadNotifications('zalo', 'thread', { readWatermarkMs: 1000 });
  assert.equal(f.api.__testQueue[0].title, 'ERP reminder');
});
