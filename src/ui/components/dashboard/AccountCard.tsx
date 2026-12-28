import { Copy as LucideCopy, Ellipsis as LucideEllipsis, LogIn as LucideLogIn, MessageSquare as LucideMessageSquare, QrCode as LucideQrCode, RefreshCw as LucideRefreshCw, Trash2 as LucideTrash2, TriangleAlert as LucideTriangleAlert, User as LucideUser } from 'lucide-react';
import React, { useState, useRef, useEffect } from 'react';
import AnchoredPopup from '@/components/ui/AnchoredPopup';
import { needsAccountReconnect, useAccountReconnect } from '@/components/common/accounts/AccountReconnectButton';
import { accountConnectionStatus, canReconnectWithSavedSession } from '../../../shared/accounts/accountConnectionIssue';
import { AccountInfo } from '@/store/accounts/accountStore';
import { useAppStore } from '@/store/app/appStore';
import { useAccountStore } from '@/store/accounts/accountStore';
import ipc, { buildZaloAuth } from '@/lib/ipc'
import { handleAvatarError } from '@/lib/contacts/avatarRetry'
import DataAccessor from '@/lib/data/DataAccessor';;
import { formatPhone } from '@/lib/contacts/phoneUtils';
import PhoneDisplay from '../common/inputs/PhoneDisplay';
import CopyableText from '../common/inputs/CopyableText';
import { showConfirm } from '../common/ConfirmDialog';
import { extractApiError } from '@/lib/app/apiError';
import ChannelBadge from '../common/avatars/ChannelBadge';
import { CHANNEL, isZalo, isFacebook, isTelegram, isTelegramUser } from '@/lib/channels/channelHelper';
import { toLocalMediaUrl } from '@/lib/media/localMedia';
import { PhoneIcon } from '@/components/common/icons';
import { Spinner } from '@/components/common/PageLoading';
import type { Channel } from '@/../configs/channels/channelConfig';
import { channelSupports, resolveAccountChannel, getChannelLabel } from '@/../configs/channels/channelConfig';
import * as channelIpc from '@/lib/channels/channelIpc';

interface AccountCardProps {
  account: AccountInfo;
  onReconnect?: (acc: AccountInfo) => void | Promise<void>;
  employeeChatOnly?: boolean;
}

export default function AccountCard({ account: acc, onReconnect, employeeChatOnly = false }: AccountCardProps) {
  const { setActiveAccount, updateAccountStatus, updateListenerActive } = useAccountStore();
  const { setView, showNotification, setAddAccountModalOpen } = useAppStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [updatingInfo, setUpdatingInfo] = useState(false);
  const { reconnecting, reconnect } = useAccountReconnect(acc, onReconnect);
  const [disconnecting, setDisconnecting] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [facebookRealtime, setFacebookRealtime] = useState<{
    socketConnected: boolean; syncReady: boolean; e2eeConnected: boolean;
    recentUndecryptable: number;
    recoveryBlockedReason?: 'missing_binary' | 'invalid_cookies' | 'state_unavailable';
  } | null>(null);
  const avatarRetryDone = useRef(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const accountChannel = resolveAccountChannel(acc);
  const isFacebookAcc = isFacebook(accountChannel);
  const isZaloAcc = isZalo(accountChannel);

  // The ordinary Online badge only reflects transport connectivity. Check
  // whether the Facebook sync queue has acknowledged this socket, without
  // changing account credentials or triggering a reconnect.
  useEffect(() => {
    if (!isFacebookAcc || employeeChatOnly || !acc.isConnected) {
      setFacebookRealtime(null);
      return;
    }
    let active = true;
    const inspect = async () => {
      try {
        const health = await ipc.fb?.checkHealth({ accountId: acc.zalo_id });
        if (active) {
          setFacebookRealtime(health?.success && health.mqtt ? {
            socketConnected: health.mqtt.socketConnected,
            syncReady: health.mqtt.syncReady,
            e2eeConnected: health.e2ee?.connected === true,
            recentUndecryptable: health.e2ee?.recentUndecryptable ?? 0,
            recoveryBlockedReason: health.e2ee?.recoveryBlockedReason,
          } : null);
        }
      } catch {
        if (active) setFacebookRealtime(null);
      }
    };
    void inspect();
    const timer = setInterval(() => { void inspect(); }, 90_000);
    return () => { active = false; clearInterval(timer); };
  }, [acc.zalo_id, acc.isConnected, employeeChatOnly, isFacebookAcc]);

  // An intentionally disconnected account has no listener by design.
  // Only show "listener failed" when the account still claims to be connected.
  const listenerDead = acc.isConnected && acc.listenerActive === false;
  const needsReconnect = needsAccountReconnect(acc);
  const connectionStatus = accountConnectionStatus(acc);
  const canReconnect = canReconnectWithSavedSession(acc.connectionIssue);

  const handleReconnect = async () => {
    if (reconnecting || disconnecting) return;
    await reconnect();
  };

  const handleDisconnect = async () => {
    if (disconnecting || reconnecting) return;
    setDisconnecting(true);
    try {
      const res = !isZaloAcc
        ? await channelIpc.disconnectAccount(accountChannel, { accountId: acc.zalo_id })
        : await ipc.login?.disconnectAccount(acc.zalo_id);
      if (!res?.success) {
        showNotification(res?.error || 'Không thể ngắt kết nối', 'error');
        return;
      }
      updateAccountStatus(acc.zalo_id, false, false);
      updateListenerActive(acc.zalo_id, false);
      useAccountStore.getState().updateAccount(acc.zalo_id, { connectionIssue: 'manual' });
      showNotification('Đã ngắt kết nối', 'info');
    } catch (err: any) {
      showNotification(err?.message || 'Không thể ngắt kết nối', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setMenuOpen(false);
    const ok = await showConfirm({
      title: 'Xóa tài khoản này?',
      // Mọi kênh (cả Facebook) giữ dữ liệu; xoá cả dữ liệu chỉ ở Cài đặt → Tài khoản
      message: `Tài khoản "${acc.full_name || acc.zalo_id}" sẽ bị xóa khỏi ứng dụng. Tin nhắn, hội thoại và dữ liệu CRM vẫn được giữ — đăng nhập lại đúng tài khoản này để dùng tiếp. Muốn xóa cả dữ liệu, dùng Cài đặt → Tài khoản → "Xoá tất cả dữ liệu".`,
      confirmText: 'Xóa',
      variant: 'danger',
    });
    if (!ok) return;
    if (isFacebookAcc) {
      const res = await ipc.fb?.removeAccount({ accountId: acc.zalo_id });
      if (res?.success) {
        useAccountStore.getState().removeAccount(acc.zalo_id);
        showNotification('Đã xóa tài khoản Facebook', 'success');
      } else {
        showNotification(res?.error || 'Xóa tài khoản thất bại', 'error');
      }
      return;
    }
    const res = await ipc.login?.removeAccount(acc.zalo_id);
    if (res?.success) {
      useAccountStore.getState().removeAccount(acc.zalo_id);
      showNotification('Đã xóa tài khoản', 'success');
    } else {
      showNotification(extractApiError(res, 'Xóa tài khoản thất bại'), 'error');
    }
  };

  const handleUpdateInfo = async () => {
    setMenuOpen(false);
    setUpdatingInfo(true);
    try {
      const channel = accountChannel;

      if (isTelegram(channel)) {
        // Telegram: reset avatar cache và fetch lại avatar
        try {
          const { resetAvatarCache } = await import('../../../utils/telegram/avatarFetchCache');
          resetAvatarCache(acc.zalo_id, acc.zalo_id);
        } catch {}

        if (isTelegramUser(channel)) {
          // Telegram User: fetch avatar qua IPC
          try {
            const res = await ipc.telegramUser?.fetchSelfAvatar?.(acc.zalo_id);
            if (res?.success && res.avatarUrl) {
              useAccountStore.getState().updateAccount(acc.zalo_id, { avatar_url: res.avatarUrl });
              showNotification('Đã cập nhật avatar Telegram!', 'success');
            } else {
              showNotification(res?.error || 'Không thể tải avatar. Đảm bảo Telegram đang kết nối.', 'info');
            }
          } catch {
            showNotification('Đảm bảo Telegram đang kết nối để cập nhật avatar.', 'info');
          }
        } else {
          // Telegram Bot: bot không có avatar riêng
          showNotification('Bot không có avatar. Thông tin được cập nhật tự động khi có tin nhắn mới.', 'info');
        }
      } else {
        // Zalo: existing logic
        const auth = buildZaloAuth(acc);
        const res = await ipc.zalo?.getContext({ auth });
        if (res?.success && res.response) {
          const ctx = res.response;
          const loginInfo = ctx.loginInfo || {};
          const uid: string = ctx.uid || acc.zalo_id;

          const displayName: string = acc.full_name || acc.zalo_id;
          const avatarUrl: string = acc.avatar_url || '';

          const rawPhone: string =
            loginInfo.phone_number ||
            loginInfo.phoneNumber ||
            loginInfo.phone ||
            loginInfo.msisdn ||
            '';
          const phone: string = formatPhone(rawPhone) || acc.phone || '';

          if (phone && phone !== acc.phone) {
            await DataAccessor.updateContactProfile({ zaloId: uid, contactId: uid, displayName, avatarUrl, phone });
            await DataAccessor.updateAccountPhone({ zaloId: uid, phone });
            useAccountStore.getState().updateAccount(uid, { phone });
            showNotification('Đã cập nhật số điện thoại: ' + phone, 'success');
          } else {
            showNotification('Thông tin đã cập nhật (SĐT không đổi)', 'info');
          }
        } else {
          showNotification('Không thể tải thông tin: ' + (res?.error || 'Lỗi không xác định'), 'error');
        }
      }
    } catch (err: any) {
      showNotification('Lỗi cập nhật: ' + err.message, 'error');
    } finally {
      setUpdatingInfo(false);
    }
  };

  const handleUpdateFBInfo = async () => {
    setMenuOpen(false);
    setUpdatingInfo(true);
    try {
      const res = await ipc.fb?.refreshProfile({ accountId: acc.zalo_id });
      if (res?.success) {
        const updates: Partial<AccountInfo> = {};
        if (res.name) updates.full_name = res.name;
        if (res.avatarUrl) updates.avatar_url = res.avatarUrl;
        if (res.facebookId) updates.facebook_id = res.facebookId;
        if (Object.keys(updates).length > 0) {
          useAccountStore.getState().updateAccount(acc.zalo_id, updates);
        }
        showNotification(`Đã cập nhật: ${res.name || acc.full_name}`, 'success');
      } else {
        showNotification(res?.error || 'Cập nhật thông tin FB thất bại', 'error');
      }
    } catch (err: any) {
      showNotification('Lỗi cập nhật: ' + err.message, 'error');
    } finally {
      setUpdatingInfo(false);
    }
  };

  // Trạng thái badge
  const statusBadge = (() => {
    if (connectionStatus.tone !== 'online') {
      const danger = connectionStatus.tone === 'danger';
      const warning = connectionStatus.tone === 'warning';
      return { label: connectionStatus.label, cls: danger ? 'bg-red-900/40 text-red-400 border border-red-700/50' : warning ? 'bg-yellow-900/40 text-yellow-400 border border-yellow-700/50' : 'bg-muted/50 text-muted-foreground border border-input/50', dot: danger ? 'bg-red-400' : warning ? 'bg-yellow-400' : 'bg-muted-foreground' };
    }
    if (isFacebookAcc && acc.isConnected && facebookRealtime && !facebookRealtime.syncReady) {
      const label = !facebookRealtime.socketConnected ? '⚠ MQTT mất kết nối'
        : facebookRealtime.e2eeConnected ? '⚠ MQTT chưa đồng bộ'
        : '⚠ Chưa sẵn sàng nhận tin';
      return { label, cls: 'bg-yellow-900/40 text-yellow-400 border border-yellow-700/50',
        dot: 'bg-yellow-400 animate-pulse' };
    }
    // MQTT can be healthy while the E2EE child has exited. A green Online
    // badge must not imply that encrypted Messenger inboxes are being received.
    if (isFacebookAcc && acc.isConnected && facebookRealtime && !facebookRealtime.e2eeConnected) {
      const reason = facebookRealtime.recoveryBlockedReason;
      const label = reason === 'missing_binary' ? '⚠ Không tìm thấy E2EE bridge'
        : reason === 'invalid_cookies' ? '⚠ E2EE cần đăng nhập lại'
        : reason === 'state_unavailable' ? '⚠ E2EE không đọc được Keychain'
        : '⚠ Messenger E2EE mất kết nối';
      return { label, cls: 'bg-yellow-900/40 text-yellow-400 border border-yellow-700/50',
        dot: 'bg-yellow-400 animate-pulse' };
    }
    if (isFacebookAcc && acc.isConnected && facebookRealtime &&
        facebookRealtime.recentUndecryptable > 0) {
      return { label: `⚠ E2EE thiếu ${facebookRealtime.recentUndecryptable} tin`,
        cls: 'bg-yellow-900/40 text-yellow-400 border border-yellow-700/50',
        dot: 'bg-yellow-400 animate-pulse' };
    }
    if (acc.isOnline) {
      return { label: 'Online', cls: 'bg-green-900/40 text-green-400 border border-green-700/50', dot: 'bg-green-400' };
    }
    if (acc.isConnected) {
      return { label: 'Đang kết nối', cls: 'bg-yellow-900/40 text-yellow-400 border border-yellow-700/50', dot: 'bg-yellow-400 animate-pulse' };
    }
    return { label: 'Offline', cls: 'bg-muted/50 text-muted-foreground border border-input/50', dot: 'bg-accent' };
  })();

  return (
    <>
    <div className={`bg-card rounded-xl p-4 border transition-colors ${listenerDead ? 'border-red-700/60' : 'border-border hover:border-input'}`}>
      {/* Header */}
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-shrink-0">
          {acc.avatar_url && !avatarFailed ? (
            <img src={toLocalMediaUrl(acc.avatar_url)} alt="" className="w-12 h-12 rounded-full object-cover"
              onError={() => {
                setAvatarFailed(true);
                // Retry: gọi API refresh avatar
                if (!avatarRetryDone.current) {
                  avatarRetryDone.current = true;
                  handleAvatarError({ ownerId: acc.zalo_id, contactId: acc.zalo_id, channel: acc.channel || CHANNEL.ZALO })
                    .then(newUrl => {
                      if (newUrl) {
                        useAccountStore.getState().updateAccount(acc.zalo_id, { avatar_url: newUrl });
                        setAvatarFailed(false);
                      }
                    }).catch(() => {});
                }
              }} />
          ) : (
            <div className={`w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-lg ${isFacebookAcc ? 'bg-blue-800' : 'bg-blue-600'}`}>
              {isFacebookAcc ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
              ) : (acc.full_name || acc.zalo_id).charAt(0).toUpperCase()}
            </div>
          )}
          {/* Status dot */}
          <span title={connectionStatus.hint} className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-border ${statusBadge.dot}`} />
          {/* Channel badge */}
          <div className="absolute -top-0.5 -left-0.5 z-10">
            <ChannelBadge channel={accountChannel} size="md" />
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground truncate flex items-center gap-1.5">
            {acc.full_name || `${getChannelLabel(accountChannel)} Account`}
            {listenerDead && <LucideTriangleAlert width="14" height="14" fill="none" strokeWidth="2" className="text-red-400 flex-shrink-0" aria-hidden="true" />}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            <CopyableText value={isFacebookAcc ? `${acc.facebook_id || acc.zalo_id}` : acc.zalo_id} title="Click để copy UID" />
          </p>
          {acc.phone ? (
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              <PhoneIcon className="w-3 h-3 inline" /> <PhoneDisplay phone={acc.phone} className="text-xs text-muted-foreground" />
            </p>
          ) : acc.username ? (
            <p className="text-xs text-muted-foreground truncate mt-0.5">@{acc.username}</p>
          ) : null}
        </div>

        {/* 3-dot menu */}
        {!employeeChatOnly && (
        <div className="relative flex-shrink-0">
          <button
            ref={menuButtonRef}
            onClick={() => setMenuOpen(v => !v)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            title="Tùy chọn"
          >
            <LucideEllipsis width="14" height="14" aria-hidden="true" />
          </button>

          <AnchoredPopup anchorRef={menuButtonRef} open={menuOpen}
            onClose={() => setMenuOpen(false)} ariaLabel="Tùy chọn tài khoản"
            width={208} align="end" className="py-1">
              {isFacebookAcc ? (
                <button
                  onClick={handleUpdateFBInfo}
                  disabled={updatingInfo}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                >
                  {updatingInfo ? (
                    <Spinner size={4} />
                  ) : (
                    <LucideUser width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
                  )}
                  {updatingInfo ? 'Đang cập nhật...' : 'Cập nhật thông tin'}
                </button>
              ) : (
              <button
                onClick={handleUpdateInfo}
                disabled={updatingInfo}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors disabled:opacity-50"
              >
                {updatingInfo ? (
                  <Spinner size={4} />
                ) : (
                  <LucideUser width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
                )}
                {updatingInfo ? 'Đang cập nhật...' : 'Cập nhật thông tin'}
              </button>
              )}

              <div className="border-t border-border my-1" />

              <button
                onClick={() => { setMenuOpen(false); setActiveAccount(acc.zalo_id); setView('chat'); }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
              >
                <LucideMessageSquare width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
                Mở Chat
              </button>

              <button
                onClick={() => {
                  setMenuOpen(false);
                  const uid = isFacebookAcc ? (acc.facebook_id || acc.zalo_id) : acc.zalo_id;
                  navigator.clipboard.writeText(uid).then(() => {
                    showNotification('Đã sao chép UID: ' + uid, 'success');
                  }).catch(() => {
                    showNotification('Không thể sao chép UID', 'error');
                  });
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
              >
                <LucideCopy width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
                Copy UID
              </button>

              <div className="border-t border-border my-1" />

              <button
                onClick={handleDeleteAccount}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-400 hover:bg-red-900/30 hover:text-red-300 transition-colors"
              >
                <LucideTrash2 width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
                Xóa tài khoản
              </button>
          </AnchoredPopup>
        </div>
        )}
      </div>

      <div className="mb-3" title={connectionStatus.tone === 'online' ? statusBadge.label : connectionStatus.hint}>
        <span className={`inline-flex max-w-full rounded-md px-2 py-1 text-[11px] font-medium ${statusBadge.cls}`}>{reconnecting ? 'Đang kết nối...' : statusBadge.label}</span>
        {needsReconnect && !reconnecting && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{connectionStatus.hint}</p>}
      </div>
      {/* Actions */}
      <div className="flex flex-col gap-2">
        {/* Row 1: Chat + Connect/Disconnect - ẩn Chat khi listener chết */}
        <div className="flex gap-2">
          {!listenerDead && (
            <button
              onClick={() => { setActiveAccount(acc.zalo_id); setView('chat'); }}
              className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-xs py-1.5 rounded-lg transition-colors font-medium"
            >
              Chat
            </button>
          )}

          {/* Chỉ hiện nút connect/disconnect khi listener KHÔNG chết */}
          {!employeeChatOnly && !listenerDead && (!needsReconnect && !reconnecting ? (
            <button
              title="Ngắt kết nối sẽ dừng nghe tin nhắn và đánh dấu tài khoản offline."
              onClick={handleDisconnect}
              disabled={disconnecting || reconnecting}
              className="flex-1 bg-muted hover:bg-accent text-foreground/80 text-xs py-1.5 rounded-lg transition-colors font-medium disabled:opacity-60"
            >
              {disconnecting ? 'Đang ngắt...' : 'Ngắt kết nối'}
            </button>
          ) : canReconnect ? (
            <button
              title="Kết nối lại để tiếp tục nhận tin nhắn."
              onClick={handleReconnect}
              disabled={reconnecting || disconnecting}
              className="flex-1 bg-orange-700 text-white-important hover:bg-accent text-foreground/80 text-xs py-1.5 rounded-lg transition-colors font-medium disabled:opacity-60"
            >
              {reconnecting ? 'Đang kết nối...' : 'Kết nối lại'}
            </button>
          ) : null)}
        </div>

        {/* Recovery options: a stopped account may also require fresh credentials. */}
        {!employeeChatOnly && (needsReconnect || reconnecting) && (
          <div className="flex gap-2">
            {listenerDead && canReconnect && <button
              onClick={handleReconnect}
              disabled={reconnecting || disconnecting}
              className="flex-1 bg-orange-700 hover:bg-orange-600 text-white-important text-xs py-1.5 rounded-lg transition-colors font-medium flex items-center justify-center gap-1 disabled:opacity-60"
            >
              <LucideRefreshCw width="12" height="12" fill="none" strokeWidth="2.5" aria-hidden="true" className={reconnecting ? 'animate-spin' : ''} />
              {reconnecting ? 'Đang kết nối...' : 'Kết nối lại'}
            </button>}
            <button
              onClick={() => {
                // Always select the account's real channel in the re-login
                // dialog. This also fixes Zalo QR relogin opening on "Add account".
                setAddAccountModalOpen(true, accountChannel, acc.proxy_id ?? null);
              }}
              title={connectionStatus.hint}
              disabled={reconnecting || disconnecting}
              className="flex-1 bg-blue-800 hover:bg-blue-700 text-white text-xs py-1.5 rounded-lg transition-colors font-medium flex items-center justify-center gap-1 disabled:opacity-60"
            >
              {isZaloAcc
                ? <LucideQrCode width="12" height="12" strokeWidth="2.5" aria-hidden="true" />
                : <LucideLogIn width="12" height="12" strokeWidth="2.5" aria-hidden="true" />}
              {isZaloAcc ? 'Quét QR mới' : 'Đăng nhập lại'}
            </button>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
