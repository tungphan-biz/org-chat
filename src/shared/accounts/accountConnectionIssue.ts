/** Safe, UI-facing reason codes only: never store or display credentials or raw provider responses. */
export type AccountConnectionIssue =
  | 'auth_rejected' | 'credentials_missing' | 'checkpoint' | 'rate_limited'
  | 'manual' | 'retry_exhausted' | 'transport_disconnected'
  | 'message_sync_not_ready' | 'bot_poll_conflict';

export function normalizeConnectionIssue(reason: unknown): AccountConnectionIssue | undefined {
  if (typeof reason !== 'string') return undefined;
  switch (reason.trim().toLowerCase()) {
    case 'auth_rejected': case 'cookie_expired': case 'session_invalid':
    case 'token_invalid': case 'bot_not_found': case 'invalid_cookies':
      return 'auth_rejected';
    case 'credentials_missing': return 'credentials_missing';
    case 'checkpoint': return 'checkpoint';
    case 'rate_limited': return 'rate_limited';
    case 'manual': return 'manual';
    case 'retry_exhausted': case 'max_retries': return 'retry_exhausted';
    case 'message_sync_not_ready': return 'message_sync_not_ready';
    case 'bot_poll_conflict': return 'bot_poll_conflict';
    case 'transport_disconnected': case 'connect_failed': case 'connect_error':
    case 'not_initialized': case 'disconnected': case 'closed': case 'error':
      return 'transport_disconnected';
    default: return undefined;
  }
}

/** Explicit authentication evidence only. Network errors never imply an expired cookie. */
export function connectionIssueFromError(error: unknown): AccountConnectionIssue {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
  const known = normalizeConnectionIssue(message);
  if (known) return known;
  const safety = /Facebook connection (?:blocked \(([^)]+)\)|paused:\s*(\w+))/i.exec(message);
  const safetyReason = normalizeConnectionIssue(safety?.[1] || safety?.[2]);
  if (safetyReason) return safetyReason;
  if (/\bcheckpoint\b|confirm your identity|account (?:is )?(?:locked|restricted|suspended|disabled)|temporarily blocked/i.test(message)) return 'checkpoint';
  if (/\bHTTP\s+429\b|\brate[ _-]?limit(?:ed)?\b|too many requests/i.test(message)) return 'rate_limited';
  if (/\bAUTH_KEY_(?:UNREGISTERED|DUPLICATED|INVALID)\b|\bSESSION_(?:REVOKED|EXPIRED)\b|\blogin_required\b|\bsession (?:expired|invalid|revoked)\b|\bcookies? (?:expired|invalid)\b|\binvalid cookies?\b|\btoken (?:expired|invalid|revoked)\b|\bnot logged in\b/i.test(message)) return 'auth_rejected';
  if (/\bno cookie found\b|\bmissing (?:cookie|token|session)\b|\bno (?:saved )?session\b/i.test(message)) return 'credentials_missing';
  return 'transport_disconnected';
}

export function requiresAccountLogin(issue: AccountConnectionIssue | undefined): boolean {
  return issue === 'auth_rejected' || issue === 'credentials_missing';
}
export function isAccountRestricted(issue: AccountConnectionIssue | undefined): boolean {
  return issue === 'checkpoint' || issue === 'rate_limited';
}
export function canReconnectWithSavedSession(issue: AccountConnectionIssue | undefined): boolean {
  return !requiresAccountLogin(issue) && !isAccountRestricted(issue);
}

export function accountConnectionStatus(account: {
  isOnline?: boolean; isConnected?: boolean; listenerActive?: boolean;
  connectionIssue?: AccountConnectionIssue;
}): { label: string; hint: string; tone: 'online' | 'warning' | 'danger' | 'offline' } {
  const issue = account.connectionIssue;
  switch (issue) {
    case 'auth_rejected': return { label: 'Phiên đăng nhập hết hiệu lực', hint: 'Phiên đã bị từ chối hoặc hết hạn. Đăng nhập lại tài khoản.', tone: 'warning' };
    case 'credentials_missing': return { label: 'Thiếu phiên đăng nhập', hint: 'Không có phiên đã lưu để kết nối. Đăng nhập lại tài khoản.', tone: 'warning' };
    case 'checkpoint': return { label: 'Tài khoản bị hạn chế', hint: 'Giải quyết yêu cầu bảo mật trên nền tảng trước khi xác thực lại.', tone: 'danger' };
    case 'rate_limited': return { label: 'Bị giới hạn kết nối', hint: 'Nền tảng giới hạn yêu cầu. Không thử liên tục; xử lý giới hạn trước khi xác thực lại.', tone: 'danger' };
    case 'manual': return { label: 'Đã ngắt kết nối', hint: 'Tài khoản đang tạm dừng. Bấm Kết nối lại để tiếp tục.', tone: 'offline' };
    case 'retry_exhausted': return { label: 'Hết lượt tự kết nối', hint: 'Đã hết số lần thử tự động. Có thể bấm Kết nối lại bằng phiên đã lưu.', tone: 'warning' };
    case 'bot_poll_conflict': return { label: 'Bot đang chạy nơi khác', hint: 'Dừng ứng dụng khác đang nhận tin của bot, rồi kết nối lại.', tone: 'warning' };
    case 'message_sync_not_ready': return { label: 'Chưa sẵn sàng nhận tin', hint: 'Kết nối nhận tin chưa hoàn tất; chưa có bằng chứng phiên hết hạn.', tone: 'warning' };
  }
  if (account.isOnline && account.isConnected && account.listenerActive !== false) {
    return { label: 'Online', hint: 'Đang kết nối.', tone: 'online' };
  }
  if (account.isConnected && account.listenerActive !== false && !issue) {
    return { label: 'Đang kết nối', hint: 'Đang khôi phục kết nối.', tone: 'warning' };
  }
  return { label: 'Mất kết nối', hint: 'Chưa xác định phiên hết hạn. Thử kết nối lại bằng phiên đã lưu.', tone: 'offline' };
}
