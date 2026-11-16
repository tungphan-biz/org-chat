import { Puzzle as LucidePuzzle } from 'lucide-react';
/**
 * PluginChatPanel — panel plugin bên phải màn chat; gửi context.changed khi đổi hội thoại.
 * Context: tài khoản, hội thoại, kênh, thông tin khách (tên, ảnh, số điện thoại nếu có).
 */
import React, { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/app/appStore';
import { useAccountStore } from '@/store/accounts/accountStore';
import { useChatStore } from '@/store/chat/chatStore';
import { usePluginStore } from '@/store/plugins/pluginStore';
import { CloseIcon } from '@/components/common/icons';
import PluginFrame from '../runtime/PluginFrame';

export default function PluginChatPanel() {
  const panel = useAppStore(s => s.activePluginPanel);
  const setPanel = useAppStore(s => s.setActivePluginPanel);
  const panels = usePluginStore(s => s.contributions.chatPanels);
  const activeAccountId = useAccountStore(s => s.activeAccountId);
  const channel = useAccountStore(s => s.accounts.find(a => a.zalo_id === s.activeAccountId)?.channel || 'zalo');
  const { threadId, threadType } = useChatStore(useShallow(s => ({ threadId: s.activeThreadId, threadType: s.activeThreadType })));
  const contact = useChatStore(s => (s.activeThreadId && activeAccountId ? (s.contacts[activeAccountId] || []).find(c => c.contact_id === s.activeThreadId) : undefined));

  const current = panels.find(p => panel && p.pluginId === panel.pluginId && p.id === panel.panelId);

  const context = useMemo(() => (threadId && activeAccountId ? {
    accountId: activeAccountId,
    channel,
    threadId,
    threadType: threadType === 1 || contact?.contact_type === 'group' ? 'group' : 'user',
    contact: contact ? {
      id: contact.contact_id,
      name: (contact as any).alias || contact.display_name || '',
      avatar: (contact as any).avatar_url || (contact as any).avatar || '',
      phone: (contact as any).phone || '',
    } : null,
  } : null), [activeAccountId, channel, threadId, threadType, contact]);

  if (!panel || !current) return null;

  return (
    <div className="h-full flex flex-col border-l border-border bg-card shadow-2xl" style={{ width: current.width || 320 }}>
      <div className="h-11 flex-shrink-0 flex items-center gap-1 px-2 border-b border-border overflow-x-auto">
        {panels.map(p => {
          const on = p.pluginId === current.pluginId && p.id === current.id;
          return (
            <button
              key={`${p.pluginId}::${p.id}`}
              type="button"
              title={p.pluginName}
              onClick={() => setPanel({ pluginId: p.pluginId, panelId: p.id })}
              className={`px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition-colors ${on ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
            >
              {p.title}
            </button>
          );
        })}
        <button type="button" title="Đóng" onClick={() => setPanel(null)} className="ml-auto w-7 h-7 flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <CloseIcon className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0">
        <PluginFrame key={`${current.pluginId}::${current.id}`} contribution={current} kind="panel" context={context} />
      </div>
    </div>
  );
}

/** Nút trên header chat: bật/tắt panel plugin (ẩn khi không có panel nào). */
export function PluginPanelToggle() {
  const panels = usePluginStore(s => s.contributions.chatPanels);
  const panel = useAppStore(s => s.activePluginPanel);
  const setPanel = useAppStore(s => s.setActivePluginPanel);
  if (!panels.length) return null;
  const open = !!panel;
  return (
    <button
      type="button"
      title={open ? 'Ẩn panel ứng dụng' : 'Panel ứng dụng'}
      onClick={() => setPanel(open ? null : { pluginId: panels[0].pluginId, panelId: panels[0].id })}
      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${open ? 'bg-primary text-white' : 'hover:bg-muted text-muted-foreground hover:text-foreground'}`}
    >
      <LucidePuzzle width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
    </button>
  );
}
