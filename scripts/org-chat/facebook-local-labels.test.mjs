import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const sourceFile = fileURLToPath(new URL('../../src/ui/lib/facebook/fbInitUtils.ts', import.meta.url));
const { outputText } = ts.transpileModule(readFileSync(sourceFile, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
const defaults = ['Khách hàng', 'Gia đình', 'Công việc', 'Bạn bè', 'Trả lời sau', 'Đồng nghiệp']
  .map((name, index) => ({ name, color: '#123456', emoji: '', index }));

function harness({ employee = false, failReads = 0 } = {}) {
  const rows = new Map();
  const storage = new Map();
  const writes = [];
  const events = [];
  let readFailures = failReads;
  const db = {
    async getLocalLabels({ zaloId }) {
      if (readFailures > 0) {
        readFailures--;
        return { success: false, labels: [] };
      }
      return { success: true, labels: [...(rows.get(zaloId) || [])] };
    },
    async upsertLocalLabel({ label }) {
      writes.push({ ...label });
      const old = rows.get(label.pageIds) || [];
      if (!old.some(item => item.name === label.name)) {
        rows.set(label.pageIds, [...old, { ...label }]);
      }
      return { success: true, id: old.length + 1 };
    },
  };
  const mocks = {
    '@/lib/ipc': { __esModule: true, default: {} },
    '@/lib/data/DataAccessor': {
      __esModule: true,
      default: db,
      isReadFailure: value => value?.success === false,
    },
    '@/lib/labels/defaultLabels': { DEFAULT_NON_ZALO_LABELS: defaults },
    '@/store/app/workspaceStore': {
      useWorkspaceStore: { getState: () => ({ activeWorkspaceId: 'workspace-1' }) },
    },
    '@/store/chat/chatStore': { useChatStore: {} },
    '@/store/employee/employeeStore': {
      useEmployeeStore: { getState: () => ({ mode: employee ? 'employee' : 'boss' }) },
    },
  };
  const context = {
    exports: {},
    require: id => {
      if (!(id in mocks)) throw new Error('unexpected dependency ' + id);
      return mocks[id];
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    window: { dispatchEvent: event => events.push(event.detail) },
    CustomEvent: class {
      constructor(type, { detail }) { this.type = type; this.detail = detail; }
    },
    console,
  };
  runInNewContext(outputText, context, { filename: sourceFile, timeout: 3000 });
  return { ensure: context.exports.ensureFBLocalLabels, rows, writes, storage, events };
}

test('Facebook defaults are account-scoped, deduplicated and only initialized once', async () => {
  const h = harness();
  await h.ensure('fb:101');
  assert.deepEqual((h.rows.get('fb:101') || []).map(row => row.name), defaults.map(d => d.name));
  assert.equal(h.writes.length, 6);
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].zaloId, 'fb:101');
  await h.ensure('fb:101');
  assert.equal(h.writes.length, 6);

  await h.ensure('fb:202');
  assert.equal(h.writes.length, 12);
  assert.equal(h.rows.get('fb:202').length, 6);

  // An intentional later removal must not be silently undone.
  h.rows.set('fb:101', []);
  await h.ensure('fb:101');
  assert.equal(h.rows.get('fb:101').length, 0);
});

test('pre-existing custom and default labels are preserved', async () => {
  const h = harness();
  h.rows.set('fb:123', [
    { name: 'Khách hàng', color: '#ABCDEF' },
    { name: 'VIP', color: '#000000' },
  ]);
  await h.ensure('fb:123');
  assert.equal(h.rows.get('fb:123').length, 7);
  assert.equal(h.rows.get('fb:123')[0].color, '#ABCDEF');
  assert.equal(h.rows.get('fb:123')[1].name, 'VIP');
  assert.equal(h.writes.length, 5);
});

test('employee does not write labels and transient read failures are retried', async () => {
  const employee = harness({ employee: true });
  await employee.ensure('fb:42');
  assert.equal(employee.writes.length, 0);
  assert.equal(employee.storage.size, 0);

  const boss = harness({ failReads: 1 });
  await boss.ensure('fb:42');
  assert.equal(boss.writes.length, 0);
  assert.equal(boss.storage.size, 0);
  await boss.ensure('fb:42');
  assert.equal(boss.writes.length, 6);
  assert.equal(boss.storage.size, 1);
});

test('Facebook header reuses the existing account-and-thread-scoped local-label composer', () => {
  const header = readFileSync(fileURLToPath(new URL('../../src/ui/components/chat/header/ChatHeader.tsx', import.meta.url)), 'utf8');
  const composer = readFileSync(fileURLToPath(new URL('../../src/ui/components/chat/composer/MessageInput.tsx', import.meta.url)), 'utf8');
  assert.match(header, /isFacebook\(threadChannel\) && !isMyDocs/);
  assert.match(header, /chat:show-local-labels/);
  assert.match(composer, /detail\.accountId !== activeAccountId \|\| detail\.threadId !== activeThreadId/);
  assert.match(composer, /DataAccessor\.assignLocalLabelToThread/);
  assert.match(composer, /DataAccessor\.removeLocalLabelFromThread/);
});

test('local label SQL matches exact CSV account ids, not similar Facebook ids', () => {
  const dbSource = readFileSync(fileURLToPath(new URL('../../src/services/database/DatabaseService.ts', import.meta.url)), 'utf8');
  const clause = "instr(',' || page_ids || ',', ',' || ? || ',') > 0";
  const queryStart = "`SELECT * FROM local_labels WHERE page_ids = '' OR ";
  const start = dbSource.indexOf(queryStart);
  assert.ok(start >= 0, 'account-scoped local-label query exists');
  const end = dbSource.indexOf('`', start + 1);
  const sql = dbSource.slice(start + 1, end);
  assert.ok(sql.includes(clause), 'list query must match complete account id');
  assert.match(dbSource, /WHERE name = \?\s+AND instr\(/, 'duplicate-name lookup must use exact account match');

  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE local_labels (id INTEGER PRIMARY KEY, name TEXT, page_ids TEXT, sort_order INTEGER)');
    const add = db.prepare('INSERT INTO local_labels (name, page_ids, sort_order) VALUES (?, ?, 0)');
    add.run('Family', 'fb:12');
    add.run('Different account', 'fb:123');
    add.run('Shared label', 'fb:99,fb:12');
    add.run('Global', '');
    assert.deepEqual(db.prepare(sql).all('fb:12').map(row => row.name).sort(),
      ['Family', 'Global', 'Shared label']);
    assert.deepEqual(db.prepare(sql).all('fb:1').map(row => row.name), ['Global']);
    const duplicate = db.prepare('SELECT id FROM local_labels WHERE name = ? AND ' + clause + ' LIMIT 1');
    assert.equal(duplicate.get('Family', 'fb:123'), undefined);
    assert.ok(duplicate.get('Family', 'fb:12'));
  } finally {
    db.close();
  }
});
