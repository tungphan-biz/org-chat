import { Bot, BotOff, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import DataAccessor from '@/lib/data/DataAccessor';
import { useAppStore } from '@/store/app/appStore';

/**
 * Separate from AI reply suggestions. This is a server-side policy for
 * OrgVN/MCP auto sends, scoped to one account + conversation.
 */
export default function AgentReplyToggle({ accountId, threadId }: { accountId: string | null; threadId: string | null }) {
  const showNotification = useAppStore(s => s.showNotification);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const currentKey = accountId && threadId ? JSON.stringify([accountId, threadId]) : '';
  const currentKeyRef = useRef(currentKey);
  currentKeyRef.current = currentKey;

  const load = useCallback(async () => {
    if (!accountId || !threadId) {
      setEnabled(null);
      return;
    }
    const key = JSON.stringify([accountId, threadId]);
    setEnabled(null);
    try {
      const result = await DataAccessor.getAgentReplyPolicy({ zaloId: accountId, threadId });
      if (currentKeyRef.current !== key) return;
      if (result.success && typeof result.enabled === 'boolean') setEnabled(result.enabled);
      else setEnabled(null);
    } catch {
      if (currentKeyRef.current === key) setEnabled(null);
    }
  }, [accountId, threadId]);

  useEffect(() => { void load(); }, [load]);

  const toggle = async () => {
    if (!accountId || !threadId || saving) return;
    if (enabled === null) { await load(); return; }
    const key = JSON.stringify([accountId, threadId]);
    setSaving(true);
    try {
      const result = await DataAccessor.setAgentReplyPolicy({ zaloId: accountId, threadId, enabled: !enabled });
      if (currentKeyRef.current !== key) return;
      if (!result.success || result.enabled !== !enabled) {
        showNotification(result.error || 'Không thay đổi được chế độ Agent', 'error');
        return;
      }
      setEnabled(result.enabled);
      showNotification(result.enabled ? 'Đã bật Agent tự động trả lời hội thoại này' : 'Đã tắt Agent tự động trả lời hội thoại này', 'success');
    } catch (error: any) {
      if (currentKeyRef.current === key) showNotification(error?.message || 'Không kết nối được để thay đổi chế độ Agent', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!accountId || !threadId) return null;
  const title = enabled === null ? 'Không đọc được trạng thái Agent — bấm để thử lại'
    : enabled ? 'Agent đang tự động trả lời — bấm để tắt riêng hội thoại này'
    : 'Agent đã tắt — bấm để bật tự động trả lời hội thoại này';
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={enabled === null ? undefined : enabled}
      disabled={saving}
      onClick={() => { void toggle(); }}
      className={`flex h-8 items-center gap-1 rounded-lg px-2 transition-colors disabled:opacity-60 ${enabled === null
        ? 'bg-muted text-muted-foreground hover:text-foreground'
        : enabled ? 'bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25'
          : 'bg-amber-500/15 text-amber-600 hover:bg-amber-500/25'}`}
    >
      {enabled === null ? <RefreshCw className="h-4 w-4" /> : enabled ? <Bot className="h-4 w-4" /> : <BotOff className="h-4 w-4" />}
      <span className="hidden text-xs font-semibold sm:inline">{enabled === null ? 'Agent ?' : enabled ? 'Agent bật' : 'Agent tắt'}</span>
    </button>
  );
}
