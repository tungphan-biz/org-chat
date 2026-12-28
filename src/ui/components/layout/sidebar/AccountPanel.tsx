import { Plus as LucidePlus, Search as LucideSearch, X as LucideX, Inbox as LucideInbox, SlidersHorizontal as LucideSlidersHorizontal } from 'lucide-react';
import React, { useState } from 'react';
import { useAccountStore } from '@/store/accounts/accountStore';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/app/appStore';
import { useChatStore } from '@/store/chat/chatStore';
import { useEmployeeStore } from '@/store/employee/employeeStore';
import { useVisibleAccounts } from '@/hooks/accounts/useVisibleAccounts';
import { useWorkspaceStore } from '@/store/app/workspaceStore';
import { readFollowedAccounts } from '@/lib/chat/conversations/mergedInboxTracking';
import MergedInboxModal from '@/components/dashboard/MergedInboxModal';
import AccountReconnectButton from '@/components/common/accounts/AccountReconnectButton';
import { accountConnectionStatus } from '../../../../shared/accounts/accountConnectionIssue';
import ChannelBadge from '../../common/avatars/ChannelBadge';
import { formatPhone } from '@/lib/contacts/phoneUtils';
import { FolderIcon } from '@/components/common/icons';
import { CHANNEL } from '@/lib/channels/channelHelper';

interface AccountPanelProps {
  onAddAccount: () => void;
}

export default function AccountPanel({ onAddAccount }: AccountPanelProps) {
  const { activeAccountId, setActiveAccount, reorderAccounts } = useAccountStore(useShallow(s => ({
    activeAccountId: s.activeAccountId, setActiveAccount: s.setActiveAccount,
    reorderAccounts: s.reorderAccounts,
  })));
  const visibleAccounts = useVisibleAccounts();
  const previewEmployeeId = useEmployeeStore(s => s.previewEmployeeId);
  const empMode = useEmployeeStore(s => s.mode);
  const isSimulating = empMode !== 'employee' && !!previewEmployeeId;
  const accounts = visibleAccounts;
  const { view, setView, toggleSidebarExpanded, mergedInboxMode, mergedInboxFilterAccount, enterMergedInbox, exitMergedInbox } = useAppStore(useShallow(s => ({
    view: s.view, setView: s.setView, toggleSidebarExpanded: s.toggleSidebarExpanded,
    mergedInboxMode: s.mergedInboxMode, mergedInboxFilterAccount: s.mergedInboxFilterAccount,
    enterMergedInbox: s.enterMergedInbox, exitMergedInbox: s.exitMergedInbox,
  })));
  const { contacts, activeThreadId, activeThreadType, saveAccountThread, setActiveThread } = useChatStore(useShallow(s => ({
    contacts: s.contacts, activeThreadId: s.activeThreadId, activeThreadType: s.activeThreadType,
    saveAccountThread: s.saveAccountThread, setActiveThread: s.setActiveThread,
  })));

  const [accountSearch, setAccountSearch] = useState('');
  const [trackingOpen, setTrackingOpen] = useState(false);
  const workspaceId = useWorkspaceStore(s => s.activeWorkspaceId);
  const showAllConversations = () => {
    localStorage.setItem('orgchat:inbox-view', 'all');
    useAppStore.getState().setMergedInboxFilter(null);
    enterMergedInbox(readFollowedAccounts(accounts.map(account => account.zalo_id), workspaceId));
    setView('chat');
  };
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const dragIndexRef = React.useRef<number | null>(null);

  const filteredAccounts = accountSearch
    ? accounts.filter(a =>
        (a.full_name || '').toLowerCase().includes(accountSearch.toLowerCase()) ||
        (a.phone || '').includes(accountSearch)
      )
    : accounts;

  const handleDragStart = (e: React.DragEvent, index: number) => {
    dragIndexRef.current = index;
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIndex(index);
  };
  const handleDrop = (e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    const from = dragIndexRef.current;
    if (from !== null && from !== toIndex) reorderAccounts(from, toIndex);
    dragIndexRef.current = null;
    setDragOverIndex(null);
  };
  const handleDragEnd = () => {
    dragIndexRef.current = null;
    setDragOverIndex(null);
  };

  return (
    <div className="cupertino-account-pane w-64 bg-sidebar border-r border-border flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-11 border-b border-border/60 flex-shrink-0">
        <span className="text-xs font-semibold text-foreground/80 tracking-tight">
          Tài khoản <span className="font-bold">({accounts.length})</span>
        </span>
      </div>

      {/* Unified inbox: one-click access without selecting each connected account. */}
      <div className="px-2 pt-2 flex-shrink-0 flex items-center gap-1">
        <button
          type="button"
          onClick={showAllConversations}
          aria-pressed={mergedInboxMode && mergedInboxFilterAccount === null}
          className={`flex-1 flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold transition-colors ${mergedInboxMode && mergedInboxFilterAccount === null ? 'bg-blue-600/20 ring-1 ring-blue-500/40 text-blue-300' : 'text-foreground hover:bg-muted/50'}`}
        >
          <LucideInbox className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          <span>Tổng hợp tin nhắn</span>
        </button>
        <button type="button" onClick={() => setTrackingOpen(true)}
          title="Chọn tài khoản theo dõi trong Tổng hợp" aria-label="Tài khoản theo dõi"
          className="p-2.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
          <LucideSlidersHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pt-2.5 pb-2 flex-shrink-0">
        <div className="relative">
          <LucideSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" fill="none" strokeWidth="2" aria-hidden="true" />
          <input
            value={accountSearch}
            onChange={(e) => setAccountSearch(e.target.value)}
            placeholder="Tìm tài khoản..."
            className="w-full h-8 pl-8 pr-7 rounded-lg bg-card border border-border/60 text-xs text-foreground placeholder-subtle-foreground focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/30 transition-colors"
          />
          {accountSearch && (
            <button
              onClick={() => setAccountSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground/80"
            >
              <LucideX width="12" height="12" fill="none" strokeWidth="2" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Account list */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {filteredAccounts.map((account, index) => {
          const status = accountConnectionStatus(account);
          const statusDot = status.tone === 'online' ? 'bg-green-500' : status.tone === 'danger' ? 'bg-red-500' : status.tone === 'warning' ? 'bg-yellow-500' : 'bg-muted-foreground';
          const isDragOver = dragOverIndex === index;
          const isActive = !mergedInboxMode && activeAccountId === account.zalo_id;

          return (
            <div
              key={account.zalo_id}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDrop={(e) => handleDrop(e, index)}
              onDragEnd={handleDragEnd}
              className={`relative flex items-center transition-all rounded-lg ${isDragOver ? 'opacity-70 scale-[1.02]' : ''}`}
              style={{ cursor: 'grab' }}
            >
              <button
                onClick={() => {
                  localStorage.setItem('orgchat:inbox-view', 'single');
                  if (activeAccountId && activeThreadId) {
                    saveAccountThread(activeAccountId, activeThreadId, activeThreadType);
                  }
                  if (mergedInboxMode) exitMergedInbox();
                  // Reset thread trước để ChatWindow clear view cũ
                  setActiveThread(null);
                  setActiveAccount(account.zalo_id);
                  setView('chat');
                }}
                className={`flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-colors text-left ${
                  isActive
                    ? 'bg-blue-600/20 ring-1 ring-blue-500/40'
                    : 'hover:bg-muted/50 active:bg-muted/80'
                }`}
              >
                {/* Avatar */}
                <div className="relative flex-shrink-0">
                  <div className="w-10 h-10 rounded-full overflow-hidden ring-1 ring-foreground/10">
                    {account.avatar_url ? (
                      <img src={account.avatar_url} alt={account.full_name}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          const img = e.target as HTMLImageElement;
                          img.src = '';
                          const ownerId = account.zalo_id;
                          import('@/lib/contacts/avatarRetry').then(({ handleAvatarError }) =>
                            handleAvatarError({ ownerId, contactId: ownerId, channel: account.channel || CHANNEL.ZALO })
                          ).then(newUrl => {
                            if (newUrl) {
                              useAccountStore.getState().updateAccount(ownerId, { avatar_url: newUrl });
                              img.src = newUrl;
                            }
                          }).catch(() => {});
                        }} />
                    ) : (
                      <div className="w-full h-full bg-blue-600 flex items-center justify-center text-white font-bold text-xs">
                        {(account.full_name || account.zalo_id).charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  {/* Status indicator */}
                  <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-border ${statusDot}`} title={`${status.label} — ${status.hint}`} />
                  {/* Channel badge */}
                  <div className="absolute -top-1 -left-1 z-10 pointer-events-none scale-[0.7]">
                    <ChannelBadge channel={(account.channel as any) || CHANNEL.ZALO} size="md" />
                  </div>
                </div>

                {/* Name + phone */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-xs font-medium truncate ${isActive ? 'text-blue-300' : 'text-foreground'}`}>
                      {account.full_name || account.zalo_id}
                    </span>
                    {account.is_business ? (
                      <span className="text-[9px] leading-none" title="Zalo Business"><FolderIcon className="w-4 h-4" /></span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {account.phone ? (
                      <span className="text-[10px] text-muted-foreground truncate">{formatPhone(account.phone)}</span>
                    ) : account.username ? (
                      <span className="text-[10px] text-muted-foreground truncate">@{account.username}</span>
                    ) : null}
                  </div>
                  {status.tone !== 'online' && (
                    <p title={status.hint} className={`mt-0.5 text-[10px] leading-tight font-medium ${status.tone === 'danger' ? 'text-red-400' : status.tone === 'warning' ? 'text-yellow-500' : 'text-muted-foreground'}`}>{status.label}</p>
                  )}

                </div>
              </button>
              <AccountReconnectButton account={account} compact />
            </div>
          );
        })}

        {/* Add account */}
        {empMode !== 'employee' && !isSimulating && (
          <button
            onClick={onAddAccount}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-muted-foreground hover:text-foreground/80 hover:bg-muted/50 transition-colors text-left"
          >
            <div className="w-8 h-8 rounded-full border-2 border-dashed border-input flex items-center justify-center flex-shrink-0">
              <LucidePlus width="12" height="12" aria-hidden="true" />
            </div>
            <span className="text-xs font-medium">Thêm tài khoản</span>
          </button>
        )}
      </div>
      {trackingOpen && <MergedInboxModal onClose={() => setTrackingOpen(false)} />}
    </div>
  );
}
