import { Ban as LucideBan, CircleCheck as LucideCircleCheck, Copy as LucideCopy, LoaderCircle as LucideLoaderCircle, MessageSquare as LucideMessageSquare, X as LucideX } from 'lucide-react';
/**
 * FBUserProfilePopup - Popup thông tin người dùng Facebook
 * Thiết kế riêng, khác biệt với Zalo UserProfilePopup.
 * Reusable: dùng được trong ChatWindow, ConversationInfo, ...
 */
import React from 'react';
import { useChatStore } from '@/store/chat/chatStore';
import { useAppStore } from '@/store/app/appStore';
import ipc from '@/lib/ipc';
import { toLocalMediaUrl } from '@/lib/media/localMedia';
import PeerInitials from '../avatars/PeerInitials';

export function FBUserProfilePopup({ userId, anchorX, anchorY, contacts, activeAccountId, activeThreadId, onClose }: {
  userId: string; anchorX: number; anchorY: number;
  contacts: any[]; activeAccountId: string; activeThreadId: string | null;
  onClose: () => void;
}) {
  const showNotification = useAppStore((state) => state.showNotification);
  const overlayRef = React.useRef<HTMLDivElement>(null);

  const [userInfo, setUserInfo] = React.useState<any>(() => {
    const contact = contacts.find(c => c.contact_id === userId);
    return contact || null;
  });
  const [confirmBlock, setConfirmBlock] = React.useState(false);
  const [blocking, setBlocking] = React.useState(false);
  const [isBlocked, setIsBlocked] = React.useState(false);
  const avatarRefreshedRef = React.useRef(false);

  React.useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmBlock) setConfirmBlock(false);
        else onClose();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose, confirmBlock]);

  // Fetch user info từ Facebook HTML nếu chưa có (E2EE / hội thoại mới)
  React.useEffect(() => {
    const hasName = userInfo?.display_name || userInfo?.alias;
    const hasAvatar = userInfo?.avatar_url;
    if (hasName && hasAvatar) return;
    if (!activeAccountId || !/^\d+$/.test(userId)) return;
    ipc.fb?.getUserInfoFacebook({ accountId: activeAccountId, userId })
      .then(res => {
        if (res.success && (res.name || res.avatarUrl)) {
          const patch: any = {};
          if (res.name) { patch.display_name = res.name; patch.alias = res.name; }
          if (res.avatarUrl) patch.avatar_url = res.avatarUrl;
          setUserInfo(prev => ({ ...prev, ...patch }));
          if (activeAccountId) {
            useChatStore.getState().updateContact(activeAccountId, { contact_id: userId, ...patch });
          }
        }
      })
      .catch(() => {});
  }, [userId, activeAccountId]);

  const name = userInfo?.alias || userInfo?.display_name || userId;
  const rawAvatar = userInfo?.avatar_url || '';
  const avatar = toLocalMediaUrl(rawAvatar);
  const [avatarFailed, setAvatarFailed] = React.useState(false);
  const isMe = userId === activeAccountId;

  const modalW = 300;
  const left = Math.max(8, Math.min(anchorX + 12, window.innerWidth - modalW - 8));
  const topPos = Math.max(8, Math.min(anchorY - 60, window.innerHeight - 520));

  // Nhắn ngay trong popup Nhắn tin nhanh (không rời màn hình đang xem); trong popup có nút mở hội thoại đầy đủ
  const handleOpenChat = () => {
    useAppStore.getState().openQuickChat({
      zaloId: activeAccountId,
      target: { userId, displayName: name, avatarUrl: avatar || '', threadType: 0 },
    });
    onClose();
  };

  const handleOpenFBProfile = () => {
    ipc.shell?.openExternal(`https://facebook.com/${userId}`);
    onClose();
  };

  const handleToggleBlock = async () => {
    setBlocking(true);
    try {
      if (isBlocked) {
        await ipc.fb?.unblockUser({ accountId: activeAccountId, userId });
        setIsBlocked(false);
        showNotification(`Đã bỏ chặn ${name}`, 'success');
      } else {
        await ipc.fb?.blockUser({ accountId: activeAccountId, userId });
        setIsBlocked(true);
        showNotification(`Đã chặn ${name}`, 'success');
      }
    } catch (e: any) {
      showNotification('Thất bại: ' + (e?.message || e), 'error');
    }
    setBlocking(false);
    setConfirmBlock(false);
  };

  return (
    <div ref={overlayRef} className="fixed inset-0 z-[200]"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <div style={{ position: 'absolute', left, top: topPos, width: modalW }}
        className="bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}>

        {/* Facebook-style header gradient */}
        <div className="relative h-24 bg-gradient-to-r from-[#1877F2] via-[#2565d3] to-[#42b72a] flex-shrink-0">
          <button onClick={onClose}
            className="absolute top-2.5 right-2.5 w-7 h-7 bg-white/20 hover:bg-white/40 rounded-full flex items-center justify-center text-white transition-colors z-10">
            <LucideX width="11" height="11" fill="none" strokeWidth="2.5" aria-hidden="true" />
          </button>
        </div>

        {/* Avatar + Name (overlapping the header) */}
        <div className="relative px-5 pb-3">
          <div className="absolute -top-10 left-5">
            {avatar && !avatarFailed ? (
              <img src={avatar} alt=""
                className="w-20 h-20 rounded-full object-cover border-4 border-white shadow-md"
                onError={() => {
                  setAvatarFailed(true);
                  if (activeAccountId && /^\d+$/.test(userId) && !avatarRefreshedRef.current) {
                    avatarRefreshedRef.current = true;
                    ipc.fb.refreshContactAvatar({ accountId: activeAccountId, userId })
                      .then(res => {
                        if (res.success && res.avatarUrl) {
                          setUserInfo(prev => ({ ...prev, avatar_url: res.avatarUrl }));
                          setAvatarFailed(false);
                          useChatStore.getState().updateContact(activeAccountId, {
                            contact_id: userId,
                            avatar_url: res.avatarUrl,
                          });
                        }
                      })
                      .catch(() => {});
                  }
                }} />
            ) : (
              <PeerInitials id={userId} name={name} fallback="U" className="w-20 h-20 border-4 border-white shadow-md text-2xl" />
            )}
          </div>
          <div className="pl-[5.5rem] pt-1.5 min-w-0">
            <p className="text-gray-900 font-bold text-base leading-tight truncate">{name}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-muted-foreground text-xs">ID: {userId}</span>
              <button onClick={() => { navigator.clipboard.writeText(userId); showNotification('Đã sao chép ID', 'success'); }}
                className="text-muted-foreground hover:text-[#1877F2] transition-colors"
                title="Sao chép ID">
                <LucideCopy width="12" height="12" fill="none" strokeWidth="2" aria-hidden="true" />
              </button>
            </div>
            {/* Friend status badge */}
            {userInfo?.is_friend === 1 && (
              <div className="inline-flex items-center gap-1 mt-1.5 bg-blue-50 text-[#1877F2] text-[11px] font-medium px-2.5 py-0.5 rounded-full">
                <LucideCircleCheck width="10" height="10" aria-hidden="true" />
                Bạn bè
              </div>
            )}
          </div>
        </div>

        <div className="h-px bg-gray-100 mx-5" />

        {/* Quick actions */}
        <div className="px-5 py-4 space-y-2">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Hành động</p>
          <button onClick={handleOpenChat}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white text-sm font-medium transition-colors">
            <LucideMessageSquare width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
            Nhắn tin
          </button>
          <button onClick={handleOpenFBProfile}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-medium transition-colors">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="#1877F2">
              <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
            </svg>
            Mở trang Facebook
          </button>
          {!isMe && (
            <>
              <div className="h-px bg-gray-100" />
              <button onClick={() => setConfirmBlock(true)}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-red-50 text-red-500 text-sm font-medium transition-colors">
                <LucideBan width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
                {isBlocked ? 'Bỏ chặn người dùng' : 'Chặn người dùng'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Confirm block dialog */}
      {confirmBlock && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50"
          onClick={() => setConfirmBlock(null)}>
          <div className="bg-white rounded-2xl p-5 w-72 border shadow-xl"
            onClick={e => e.stopPropagation()}>
            <h3 className="text-gray-900 font-semibold text-base mb-2">
              {isBlocked ? 'Bỏ chặn người dùng?' : 'Chặn người dùng?'}
            </h3>
            <p className="text-muted-foreground text-sm mb-4">
              {isBlocked
                ? `Bạn có chắc muốn bỏ chặn ${name}?`
                : `${name} sẽ không thể nhắn tin hoặc gọi cho bạn.`}
            </p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmBlock(null)} disabled={blocking}
                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm py-2 rounded-xl font-medium transition-colors">Huỷ</button>
              <button onClick={handleToggleBlock} disabled={blocking}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white text-sm py-2 rounded-xl font-medium transition-colors flex items-center justify-center gap-1">
                {blocking ? (
                  <><LucideLoaderCircle className="animate-spin" width="14" height="14" fill="none" strokeWidth="2.5" aria-hidden="true" /> Đang xử lý...</>
                ) : (isBlocked ? 'Bỏ chặn' : 'Chặn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
