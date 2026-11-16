import { ChevronDown as LucideChevronDown, ChevronUp as LucideChevronUp, FileText as LucideFileText } from 'lucide-react';
import React from 'react';
import { Spinner } from '@/components/common/PageLoading';
import { useChatStore } from '@/store/chat/chatStore';
import { useAppStore } from '@/store/app/appStore';
import { PollDetailView as SharedPollDetailView } from './PollView';

const EMPTY_POLL_LIST: any[] = [];
import ipc, { buildZaloAuth } from '@/lib/ipc';

/** PollBubble - hiển thị tin nhắn group.poll */
export default function PollBubble({ msg, isSent, activeAccountId, threadId }: { msg: any; isSent: boolean; activeAccountId: string; threadId: string }) {
  const [pollDetail, setPollDetail] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  // Selector trả giá trị ổn định: `|| []` trong selector tạo mảng mới mỗi lần → zustand 5 render lặp;
  // useAppStore() không selector làm mỗi bình chọn render lại với mọi thay đổi của store.
  const contacts = useChatStore(s => s.contacts[activeAccountId]) ?? EMPTY_POLL_LIST;
  const showNotification = useAppStore(s => s.showNotification);
  const rawGroupMembers: any[] = useAppStore(s => s.groupInfoCache?.[activeAccountId]?.[threadId]?.members) ?? EMPTY_POLL_LIST;
  // Merge contacts + group members → đủ thông tin voter (tên + avatar)
  const allContacts = React.useMemo(() => {
    const map = new Map<string, any>();
    contacts.forEach((c: any) => map.set(String(c.contact_id), c));
    rawGroupMembers.forEach((m: any) => {
      const id = String(m.userId || m.uid || '');
      if (!id) return;
      const existing = map.get(id) || {};
      map.set(id, {
        ...existing,
        contact_id: id,
        display_name: existing.display_name || m.displayName || m.name || '',
        avatar_url: existing.avatar_url || m.avatar || m.avatarUrl || '',
      });
    });
    return Array.from(map.values());
  }, [contacts, rawGroupMembers]);

  let pollId = '';
  let question = '';
  let voterName = '';
  try {
    const parsed = JSON.parse(msg.content || '{}');
    const params = typeof parsed.params === 'string' ? JSON.parse(parsed.params) : (parsed.params || {});
    pollId = String(params.pollId || '');
    question = params.question || parsed.title || '';
    voterName = params.dName || '';
  } catch {}

  const getAuth = async () => {
    const accRes = await ipc.login?.getAccounts();
    const acc = accRes?.accounts?.find((a: any) => a.zalo_id === activeAccountId) || accRes?.accounts?.[0];
    if (!acc) throw new Error('No account');
    return buildZaloAuth(acc, activeAccountId);
  };

  const loadDetail = async () => {
    if (!pollId || loading) return;
    setLoading(true);
    try {
      const auth = await getAuth();
      const res = await ipc.zalo?.getPollDetail({ auth, pollId });
      if (res?.success && res.response) setPollDetail(res.response);
    } catch {} finally { setLoading(false); }
  };

  React.useEffect(() => {
    if (expanded && !pollDetail && pollId) loadDetail();
  }, [expanded]);

  // ChatWindow đã bọc tin bình chọn trong bong bóng (nền trắng / xanh nhạt + giờ) → không vẽ thêm
  // khung nền đặc bên trong; chỉ các ô bên trong dùng bg-foreground/5 (hợp cả bong bóng gửi lẫn nhận).
  return (
    <div className="rounded-2xl overflow-hidden min-w-[260px] max-w-sm">
      {/* Header */}
      <div className="flex items-center gap-2.5 px-3 pt-3 pb-2">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 bg-foreground/5">
          <LucideFileText width="17" height="17" fill="none" strokeWidth="2" className="text-purple-400" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest mb-0.5 text-purple-400">BÌNH CHỌN</p>
          <p className="text-sm font-semibold leading-tight text-foreground">{question || 'Cuộc bình chọn'}</p>
        </div>
      </div>

      {/* Voter info */}
      {voterName && (
        <div className="px-3 pb-2 text-xs text-muted-foreground">
          {voterName} đã bình chọn
        </div>
      )}

      {/* Expand/collapse toggle */}
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full px-3 py-2 text-xs font-semibold flex items-center justify-between border-t transition-colors border-foreground/10 text-foreground/80 hover:bg-foreground/5"
      >
        <span>{expanded ? 'Thu gọn' : 'Xem bình chọn'}</span>
        {loading
          ? <Spinner size={3} />
          : (expanded
              ? <LucideChevronUp width="12" height="12" strokeWidth="2.5" aria-hidden="true" />
              : <LucideChevronDown width="12" height="12" strokeWidth="2.5" aria-hidden="true" />)
        }
      </button>

      {/* Poll detail - dùng shared component */}
      {expanded && pollDetail && (
        <SharedPollDetailView
          detail={pollDetail}
          activeAccountId={activeAccountId}
          pollId={pollId}
          getAuth={getAuth}
          onRefresh={loadDetail}
          // 'blue' giả định nền xanh đặc (đã bỏ); 'dark' là bảng màu theo token, hợp cả hai bong bóng
          theme="dark"
          contacts={allContacts}
          showLockButton={true}
          showAddOption={true}
          onNotify={(m, t) => showNotification(m, t)}
        />
      )}
      {expanded && !loading && !pollDetail && (
        <p className="px-3 py-2 text-xs text-muted-foreground">Không thể tải chi tiết</p>
      )}
    </div>
  );
}
