import React, { useSyncExternalStore } from 'react';
import { LogIn, RefreshCw } from 'lucide-react';
import { accountConnectionStatus, canReconnectWithSavedSession, connectionIssueFromError, requiresAccountLogin, isAccountRestricted } from '../../../../shared/accounts/accountConnectionIssue';
import ipc, { buildZaloAuth } from '@/lib/ipc';
import * as channelIpc from '@/lib/channels/channelIpc';
import { isZalo, isTelegramUser, isTelegramBot } from '@/lib/channels/channelHelper';
import { getChannelLabel, resolveAccountChannel } from '@/../configs/channels/channelConfig';
import { useAccountStore, type AccountInfo } from '@/store/accounts/accountStore';
import { useAppStore } from '@/store/app/appStore';
import { useEmployeeStore } from '@/store/employee/employeeStore';
import { useWorkspaceStore } from '@/store/app/workspaceStore';

// One manual reconnect per account/workspace, even when the user navigates
// between the dashboard, sidebar and settings while the request is pending.
const inFlight = new Set<string>();
const subscribers = new Set<() => void>();
function subscribe(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}
function notify() {
  subscribers.forEach(callback => callback());
}

export function needsAccountReconnect(account: AccountInfo) {
  return accountConnectionStatus(account).tone !== 'online';
}

export function useAccountReconnect(
  account: AccountInfo,
  onZaloReconnect?: (account: AccountInfo) => void | Promise<void>,
) {
  const workspaceId = useWorkspaceStore(s => s.activeWorkspaceId);
  const accountId = account.zalo_id;
  const key = JSON.stringify([workspaceId, accountId]);
  const reconnecting = useSyncExternalStore(subscribe, () => inFlight.has(key));

  const reconnect = async () => {
    if (inFlight.has(key) || useWorkspaceStore.getState().activeWorkspaceId !== workspaceId) return;
    inFlight.add(key);
    notify();
    const showNotification = useAppStore.getState().showNotification;
    const isCurrentWorkspace = () => useWorkspaceStore.getState().activeWorkspaceId === workspaceId;
    const updateListener = (active: boolean) => {
      if (isCurrentWorkspace()) useAccountStore.getState().updateListenerActive(accountId, active);
    };
    const reportFailure = (error: unknown) => {
      const current = useAccountStore.getState().accounts.find(a => a.zalo_id === accountId);
      const inferred = connectionIssueFromError(error);
      const issue = inferred === 'transport_disconnected' && current?.connectionIssue && !canReconnectWithSavedSession(current.connectionIssue) ? current.connectionIssue : inferred;
      useAccountStore.getState().updateAccount(accountId, { connectionIssue: issue });
      const status = accountConnectionStatus({ connectionIssue: issue });
      showNotification(`${status.label}. ${status.hint}`, 'error');
    };
    try {
      const acc = useAccountStore.getState().accounts.find(a => a.zalo_id === accountId);
      if (!acc || !needsAccountReconnect(acc) || !canReconnectWithSavedSession(acc.connectionIssue)) return;
      const channel = resolveAccountChannel(acc);
      if (isZalo(channel) && onZaloReconnect) {
        await onZaloReconnect(acc);
        return;
      }
      showNotification(`Đang kết nối ${acc.full_name || accountId}...`, 'info');
      const auth = isZalo(channel) ? buildZaloAuth(acc)
        : isTelegramUser(channel) ? { stringSession: acc.cookies }
        : isTelegramBot(channel) ? { botToken: acc.cookies, botName: acc.full_name }
        : undefined;
      // Facebook's existing adapter invokes the local owner resume action.
      // It never clears checkpoint, rate limit or authentication restrictions.
      const result = isZalo(channel)
        ? await ipc.login?.connectAccount(auth)
        : await channelIpc.connectAccount(channel, { accountId, auth });
      if (!isCurrentWorkspace()) return;
      if (!result?.success) {
        updateListener(false);
        reportFailure(result?.error);
        return;
      }
      useAccountStore.getState().updateAccountStatus(accountId, true, true);
      updateListener(true);
      showNotification(`Kết nối ${getChannelLabel(channel)} thành công!`, 'success');
    } catch (error: unknown) {
      if (isCurrentWorkspace()) {
        updateListener(false);
        reportFailure(error);
      }
    } finally {
      inFlight.delete(key);
      notify();
    }
  };

  return { reconnecting, reconnect };
}

export default function AccountReconnectButton({ account, compact = false }: {
  account: AccountInfo;
  compact?: boolean;
}) {
  const { reconnecting, reconnect } = useAccountReconnect(account);
  const employeeMode = useEmployeeStore(s => s.mode);
  const previewEmployeeId = useEmployeeStore(s => s.previewEmployeeId);
  const isLocal = useWorkspaceStore(s => s.activeWorkspace()?.type !== 'remote');
  // The new quick actions are for the local owner, not employee/preview views.
  if (!isLocal || employeeMode === 'employee' || previewEmployeeId ||
      (!reconnecting && !needsAccountReconnect(account))) return null;

  const loginRequired = requiresAccountLogin(account.connectionIssue);
  if (isAccountRestricted(account.connectionIssue) && !reconnecting) return null;
  const actionLabel = loginRequired ? 'Đăng nhập lại' : 'Kết nối lại';
  return (
    <button
      type="button"
      title={loginRequired ? accountConnectionStatus(account).hint : 'Kết nối lại bằng phiên đã lưu'}
      aria-label={`${actionLabel} ${account.full_name || account.zalo_id}`}
      onClick={() => {
        if (loginRequired) useAppStore.getState().setAddAccountModalOpen(true, resolveAccountChannel(account), account.proxy_id ?? null);
        else void reconnect();
      }}
      disabled={reconnecting}
      className={`flex flex-shrink-0 items-center justify-center gap-1 rounded-md text-xs font-medium text-orange-500 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-60 ${compact ? 'h-8 w-8' : 'px-2 py-1.5'}`}
    >
      {loginRequired ? <LogIn className="h-3.5 w-3.5" aria-hidden="true" /> : <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} aria-hidden="true" />}
      {!compact && (reconnecting ? 'Đang kết nối...' : actionLabel)}
    </button>
  );
}
