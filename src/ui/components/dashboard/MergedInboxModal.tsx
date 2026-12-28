import { Users as LucideUsers, X as LucideX } from 'lucide-react';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '@/store/app/appStore';
import { useWorkspaceStore } from '@/store/app/workspaceStore';
import { useVisibleAccounts } from '@/hooks/accounts/useVisibleAccounts';
import { readFollowedAccounts, saveFollowedAccounts } from '@/lib/chat/conversations/mergedInboxTracking';


interface Props {
  onClose: () => void;
}

export default function MergedInboxModal({ onClose }: Props) {
  const accounts = useVisibleAccounts();
  const workspaceId = useWorkspaceStore(s => s.activeWorkspaceId);
  const enterMergedInbox = useAppStore(s => s.enterMergedInbox);
  const setMergedInboxFilter = useAppStore(s => s.setMergedInboxFilter);
  const [selected, setSelected] = useState<string[]>(() =>
    readFollowedAccounts(accounts.map(a => a.zalo_id), workspaceId)
  );

  const toggle = (zaloId: string) => {
    setSelected(prev =>
      prev.includes(zaloId) ? prev.filter(id => id !== zaloId) : [...prev, zaloId]
    );
  };

  const handleEnter = () => {
    // Monitoring is a display preference only; an empty selection is valid.
    const tracked = saveFollowedAccounts(accounts.map(a => a.zalo_id), selected, workspaceId);
    setMergedInboxFilter(null);
    enterMergedInbox(tracked);
    onClose();
  };

  const allSelected = accounts.length > 0 && accounts.every(a => selected.includes(a.zalo_id));
  const toggleAll = () => {
    setSelected(allSelected ? [] : accounts.map(a => a.zalo_id));
  };

  return createPortal(
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label="Tài khoản theo dõi"
        className="bg-card border border-border rounded-2xl w-[420px] max-w-full max-h-[calc(100dvh-24px)] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-600/40 flex items-center justify-center">
              <LucideUsers width="20" height="20" fill="none" stroke="#60a5fa" strokeWidth="2" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Tài khoản theo dõi</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Chỉ chọn tài khoản hiển thị trong Hộp thư tổng hợp</p>
            </div>
            <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground/80 transition-colors">
              <LucideX width="18" height="18" fill="none" strokeWidth="2.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Account list */}
        <div className="px-6 py-4 min-h-0 overflow-y-auto">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs text-muted-foreground font-medium">Chọn tài khoản ({selected.length}/{accounts.length})</span>
            <button onClick={toggleAll} className="text-xs text-blue-400 hover:text-blue-300 transition-colors">
              {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
            </button>
          </div>

          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {accounts.map(acc => {
              const isSelected = selected.includes(acc.zalo_id);
              return (
                <label
                  key={acc.zalo_id}
                  className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-colors ${
                    isSelected ? 'bg-blue-600/15 border border-blue-600/40' : 'bg-muted border border-transparent hover:bg-muted'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggle(acc.zalo_id)}
                    className="w-4 h-4 rounded accent-blue-500 flex-shrink-0"
                  />
                  <div className="relative flex-shrink-0">
                    {acc.avatar_url
                      ? <img src={acc.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                      : <div className="w-9 h-9 rounded-full bg-blue-600 flex items-center justify-center text-white font-bold text-sm">
                          {(acc.full_name || acc.zalo_id).charAt(0).toUpperCase()}
                        </div>
                    }
                    {/* Online indicator */}
                    {acc.isConnected && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-green-500 rounded-full border-2 border-border" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{acc.full_name || acc.zalo_id}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {acc.phone || acc.zalo_id}
                      {acc.is_business ? ' • 💼 Business' : ''}
                    </p>
                  </div>
                  {/* Connected status */}
                  <span className={`text-[11px] px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                    acc.isConnected ? 'bg-green-900/50 text-green-400' : 'bg-muted text-muted-foreground'
                  }`}>
                    {acc.isConnected ? 'Online' : 'Offline'}
                  </span>
                </label>
              );
            })}
          </div>

          <p className="text-xs text-muted-foreground mt-3 leading-relaxed">
            {selected.length === 0
              ? 'Chưa chọn tài khoản. Hộp thư tổng hợp sẽ trống cho đến khi bạn chọn theo dõi.'
              : `Đang chọn theo dõi ${selected.length} tài khoản.`}
            {' '}Bỏ chọn chỉ ẩn hội thoại khỏi Tổng hợp; tài khoản vẫn nhận tin và Agent không bị thay đổi.
          </p>
        </div>

        {/* Footer */}
        <div className="px-6 pb-5 pt-2 flex gap-2 flex-shrink-0">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 text-sm rounded-xl bg-muted text-foreground/80 hover:bg-accent transition-colors font-medium"
          >
            Huỷ
          </button>
          <button
            onClick={handleEnter}
            className="flex-1 px-4 py-2.5 text-sm rounded-xl bg-blue-600 text-white hover:bg-blue-500 transition-colors font-medium flex items-center justify-center gap-2"
          >
            <LucideUsers width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
            Lưu theo dõi ({selected.length})
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

