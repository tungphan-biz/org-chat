import { Info as LucideInfo, Users as LucideUsers, X as LucideX } from 'lucide-react';
import React, { useState } from 'react';
import { useAccountStore } from '@/store/accounts/accountStore';
import { useAppStore } from '@/store/app/appStore';
import { FolderIcon } from '@/components/common/icons';


interface Props {
  onClose: () => void;
}

export default function MergedInboxModal({ onClose }: Props) {
  const { accounts } = useAccountStore();
  const { enterMergedInbox, mergedInboxMode, mergedInboxAccounts } = useAppStore();

  // Pre-select currently merged accounts if already in merged mode
  const [selected, setSelected] = useState<string[]>(
    mergedInboxMode ? mergedInboxAccounts : accounts.map(a => a.zalo_id)
  );

  const toggle = (zaloId: string) => {
    setSelected(prev =>
      prev.includes(zaloId) ? prev.filter(id => id !== zaloId) : [...prev, zaloId]
    );
  };

  const handleEnter = () => {
    if (selected.length < 2) return;
    enterMergedInbox(selected);
    onClose();
  };

  const allSelected = accounts.length > 0 && selected.length === accounts.length;
  const toggleAll = () => {
    setSelected(allSelected ? [] : accounts.map(a => a.zalo_id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-2xl w-[420px] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-600/40 flex items-center justify-center">
              <LucideUsers width="20" height="20" fill="none" stroke="#60a5fa" strokeWidth="2" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Chế độ Gộp tài khoản</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Xem tất cả hội thoại từ nhiều tài khoản trong 1 nơi</p>
            </div>
            <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground/80 transition-colors">
              <LucideX width="18" height="18" fill="none" strokeWidth="2.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Account list */}
        <div className="px-6 py-4">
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

          {selected.length < 2 && (
            <p className="text-xs text-yellow-500 mt-2 flex items-center gap-1">
              <LucideInfo width="12" height="12" fill="none" strokeWidth="2" aria-hidden="true" />
              Chọn ít nhất 2 tài khoản để gộp
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-5 flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 text-sm rounded-xl bg-muted text-foreground/80 hover:bg-accent transition-colors font-medium"
          >
            Huỷ
          </button>
          <button
            onClick={handleEnter}
            disabled={selected.length < 2}
            className="flex-1 px-4 py-2.5 text-sm rounded-xl bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium flex items-center justify-center gap-2"
          >
            <LucideUsers width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
            Vào chế độ gộp ({selected.length})
          </button>
        </div>
      </div>
    </div>
  );
}

