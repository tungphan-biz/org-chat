import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as connectionIssue from '../../src/shared/accounts/accountConnectionIssue.ts';

const source = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const component = 'src/ui/components/common/accounts/AccountReconnectButton.tsx';
const compiled = ts.transpileModule(source(component), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  },
}).outputText;

function fixture() {
  const accounts = [
    { zalo_id: 'fb', full_name: 'FB', channel: 'facebook', isConnected: false, isOnline: false },
    { zalo_id: 'zl', full_name: 'ZL', channel: 'zalo', cookies: 'test', isConnected: false, isOnline: false },
    { zalo_id: 'tg', full_name: 'TG', channel: 'telegram_user', cookies: 'test', isConnected: false, isOnline: false },
  ];
  const updates = [], calls = [], notifications = [];
  const pending = new Map();
  const request = (channel, args) => {
    calls.push({ channel, ...args });
    return new Promise(resolve => pending.set(args.accountId, resolve));
  };
  const store = {
    accounts,
    updateAccountStatus(id, isOnline, isConnected) {
      updates.push([id, isOnline, isConnected]);
      Object.assign(accounts.find(a => a.zalo_id === id), { isOnline, isConnected, ...(isOnline && isConnected ? { connectionIssue: undefined } : {}) });
    },
    updateAccount(id, patch) { Object.assign(accounts.find(a => a.zalo_id === id), patch); },
    updateListenerActive(id, listenerActive) {
      Object.assign(accounts.find(a => a.zalo_id === id), { listenerActive });
    },
  };
  const workspace = { activeWorkspaceId: 'local', activeWorkspace: () => ({ type: 'local' }) };
  const hook = state => Object.assign(select => select(state), { getState: () => state });
  const exports = {};
  const deps = {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
    'lucide-react': {},
    '../../../../shared/accounts/accountConnectionIssue': connectionIssue,
    '@/lib/ipc': {
      default: { login: { connectAccount: auth => request('zalo', auth) } },
      buildZaloAuth: acc => ({ accountId: acc.zalo_id, cookies: acc.cookies }),
      __esModule: true,
    },
    '@/lib/channels/channelIpc': { connectAccount: request },
    '@/lib/channels/channelHelper': {
      isZalo: c => c === 'zalo', isTelegramUser: c => c === 'telegram_user', isTelegramBot: c => c === 'telegram_bot',
    },
    '@/../configs/channels/channelConfig': { resolveAccountChannel: a => a.channel, getChannelLabel: c => c },
    '@/store/accounts/accountStore': { useAccountStore: hook(store) },
    '@/store/app/appStore': { useAppStore: hook({ showNotification: (...args) => notifications.push(args) }) },
    '@/store/employee/employeeStore': { useEmployeeStore: hook({ mode: 'boss', previewEmployeeId: null }) },
    '@/store/app/workspaceStore': { useWorkspaceStore: hook(workspace) },
  };
  runInNewContext(compiled, { exports, require: id => {
    assert.ok(id in deps, 'unexpected import ' + id);
    return deps[id];
  } }, { timeout: 3000 });
  return { ...exports, accounts, calls, pending, updates, notifications, workspace };
}

test('offline or broken listener offers reconnect, healthy account does not', () => {
  const f = fixture();
  assert.equal(f.needsAccountReconnect(f.accounts[0]), true);
  assert.equal(f.needsAccountReconnect({ isConnected: true, isOnline: true, listenerActive: false }), true);
  assert.equal(f.needsAccountReconnect({ isConnected: true, isOnline: false }), true);
  assert.equal(f.needsAccountReconnect({ isConnected: true, isOnline: true, listenerActive: true }), false);
});

test('manual reconnect shares an in-flight lock across views and refuses stale clicks after success', async () => {
  const f = fixture();
  const first = f.useAccountReconnect(f.accounts[0]);
  const running = first.reconnect();
  const second = f.useAccountReconnect(f.accounts[0]);
  assert.equal(second.reconnecting, true);
  await second.reconnect();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].channel, 'facebook');
  assert.equal(f.calls[0].accountId, 'fb');
  assert.equal(f.calls[0].auth, undefined);
  f.pending.get('fb')({ success: true });
  await running;
  assert.equal(f.accounts[0].listenerActive, true);
  assert.equal(f.accounts[0].isOnline, true);
  await first.reconnect();
  assert.equal(f.calls.length, 1);
});

test('a failed reconnect remains offline and can be retried without blocking another account', async () => {
  const f = fixture();
  const fb = f.useAccountReconnect(f.accounts[0]);
  const zl = f.useAccountReconnect(f.accounts[1]);
  const first = fb.reconnect();
  const other = zl.reconnect();
  assert.equal(f.calls.length, 2);
  f.pending.get('fb')({ success: false, error: 'ETIMEDOUT' });
  f.pending.get('zl')({ success: true });
  await Promise.all([first, other]);
  assert.equal(f.accounts[0].isOnline, false);
  assert.equal(f.accounts[0].listenerActive, false);
  assert.equal(f.accounts[1].isOnline, true);
  assert.equal(f.accounts[0].connectionIssue, 'transport_disconnected');
  assert.equal(f.notifications.some(([msg, type]) => msg.startsWith('Mất kết nối') && type === 'error'), true);
  const retry = fb.reconnect();
  assert.equal(f.calls.length, 3);
  f.pending.get('fb')({ success: false, error: 'offline' });
  await retry;
});

test('known expired sessions and provider restrictions prevent stale-session retries', async () => {
  for (const error of ['checkpoint', 'cookie_expired', 'HTTP 429', 'No cookie found for account']) {
    const f = fixture();
    const fb = f.useAccountReconnect(f.accounts[0]);
    const first = fb.reconnect();
    f.pending.get('fb')({ success: false, error });
    await first;
    assert.equal(connectionIssue.canReconnectWithSavedSession(f.accounts[0].connectionIssue), false);
    await fb.reconnect();
    assert.equal(f.calls.length, 1);
  }
});

test('status requires explicit evidence of session expiry; network failures remain reconnectable', () => {
  const { connectionIssueFromError, accountConnectionStatus, canReconnectWithSavedSession } = connectionIssue;
  for (const error of ['ECONNRESET', 'ETIMEDOUT', 'DNS lookup failed', 'MQTT disconnected', '401']) {
    assert.equal(connectionIssueFromError(error), 'transport_disconnected');
    assert.equal(canReconnectWithSavedSession(connectionIssueFromError(error)), true);
  }
  assert.equal(connectionIssueFromError('Facebook connection blocked (auth_rejected)'), 'auth_rejected');
  assert.equal(connectionIssueFromError('Facebook connection paused: retry_exhausted'), 'retry_exhausted');
  assert.equal(connectionIssueFromError('HTTP 429'), 'rate_limited');
  assert.equal(accountConnectionStatus({ connectionIssue: 'auth_rejected' }).label, 'Phiên đăng nhập hết hiệu lực');
  assert.equal(accountConnectionStatus({ connectionIssue: 'checkpoint' }).tone, 'danger');
  assert.equal(accountConnectionStatus({ connectionIssue: 'manual' }).label, 'Đã ngắt kết nối');
  assert.equal(accountConnectionStatus({ isOnline: true, isConnected: true, listenerActive: true }).tone, 'online');
});

test('all three account surfaces reuse the manual reconnect action', () => {
  assert.match(source('src/ui/components/layout/sidebar/AccountPanel.tsx'), /<AccountReconnectButton account=\{account\} compact/);
  assert.match(source('src/ui/components/settings/accounts/AccountSettings.tsx'), /<AccountReconnectButton account=\{acc\}/);
  assert.match(source('src/ui/components/dashboard/AccountCard.tsx'), /useAccountReconnect\(acc, onReconnect\)/);
});
