import React, { useCallback, useEffect, useState } from 'react';
import ipc, { type ApiStatusResult } from '@/lib/ipc';
import { useAccountStore } from '@/store/accounts/accountStore';
import { useAppStore } from '@/store/app/appStore';
import { useEmployeeStore } from '@/store/employee/employeeStore';

/** Status-only surface; never creates credentials, enables API, or sends messages. */
export default function OrgVNConnectionPage() {
  const accounts = useAccountStore(state => state.accounts.length);
  const isEmployee = useEmployeeStore(state => state.mode === 'employee');
  const [status, setStatus] = useState<ApiStatusResult | null>(null);
  const [connection, setConnection] = useState<{ scopedKeys: number | null; activeWebhooks: number | null }>({
    scopedKeys: null, activeWebhooks: null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (isEmployee || !ipc.api) return;
    setBusy(true);
    setError('');
    try {
      const [result, keys, hooks] = await Promise.all([
        ipc.api.status(), ipc.api.listKeys(), ipc.api.listWebhooks(),
      ]);
      if (!result?.success) throw new Error(result?.error || 'Không lấy được trạng thái API');
      setStatus(result);
      setConnection({
        scopedKeys: keys.success ? (keys.keys || []).filter(key =>
          !key.revoked_at && (key.expires_at === null || key.expires_at > Date.now()) &&
          !!key.account_ids?.length && key.scopes.includes('accounts:read') && key.scopes.includes('chat:read')
        ).length : null,
        activeWebhooks: hooks.success ? (hooks.webhooks || []).filter(hook =>
          hook.active && !!hook.account_ids?.length &&
          (hook.events.includes('message.received') || hook.events.includes('*'))
        ).length : null,
      });
    } catch (e: any) {
      setStatus(null);
      setConnection({ scopedKeys: null, activeWebhooks: null });
      setError(e?.message || 'Không lấy được trạng thái');
    } finally {
      setBusy(false);
    }
  }, [isEmployee]);

  useEffect(() => { void refresh(); }, [refresh]);

  const apiReady = !!status?.server?.running && !!status?.platform?.enabled
    && status?.settings?.api_bind_localhost_only === '1';

  const openApi = () => {
    const app = useAppStore.getState();
    app.setPluginHubSection('api');
    app.openPluginHub();
  };

  const openWebhooks = () => {
    const app = useAppStore.getState();
    app.setPluginHubSection('webhooks');
    app.openPluginHub();
  };

  const openOrgVN = () => {
    ipc.shell?.openExternal('http://127.0.0.1:2002/');
  };

  return (
    <div className="h-full overflow-auto bg-background p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Kết nối OrgVN / Agent</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Org-Chat quản lý tài khoản và tin nhắn. OrgVN quản lý Agent, phân công và phê duyệt.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <section className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Tài khoản Org-Chat</p>
            <p className="text-2xl font-semibold text-foreground mt-2">{accounts}</p>
            <p className="text-xs text-muted-foreground mt-2">Số tài khoản đã nạp, không phải số tài khoản Agent được cấp quyền.</p>
          </section>
          <section className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">API nội bộ</p>
            <p className="text-base font-semibold text-foreground mt-2">
              {isEmployee ? 'Chỉ quản trị viên' : busy ? 'Đang kiểm tra…' : error ? 'Không kiểm tra được' : apiReady ? 'Đã bật localhost' : 'Chưa sẵn sàng'}
            </p>
            <p className="text-xs text-muted-foreground mt-2">
              {apiReady ? 'API đang bật; chưa xác nhận Agent đã truy cập.' : 'Không tự bật API hay mở cổng ra Internet.'}
            </p>
          </section>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <section className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Khóa chỉ đọc, giới hạn tài khoản</p>
            <p className="text-2xl font-semibold text-foreground mt-2">{isEmployee ? '—' : connection.scopedKeys ?? '—'}</p>
            <p className="text-xs text-muted-foreground mt-2">Chỉ đếm khóa còn hiệu lực; không xác nhận Agent đã được ghép khóa.</p>
          </section>
          <section className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">Webhook theo tài khoản đang bật</p>
            <p className="text-2xl font-semibold text-foreground mt-2">{isEmployee ? '—' : connection.activeWebhooks ?? '—'}</p>
            <p className="text-xs text-muted-foreground mt-2">Chưa xác nhận webhook đã gửi thành công đến CEO OrgVN.</p>
          </section>
        </div>
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-foreground">Kết nối dùng chung OrgVN ↔ Org-Chat</h2>
          <p className="text-sm text-muted-foreground">Chủ tài khoản thiết lập kết nối Org-Chat một lần trong trình quản lý MCP có sẵn của OrgVN. CEO và các Agent dùng chung kết nối theo quyền được cấp trong OrgVN; không tạo API key hoặc MCP riêng cho từng Agent.</p>
          <ol className="list-decimal list-inside space-y-2 text-sm text-foreground/80">
            <li>Tạo API key giới hạn đúng tài khoản, chỉ chọn <code>accounts:read</code> và <code>chat:read</code>. Nhập trực tiếp khóa vào MCP dùng chung <code>orgchat_shared</code> trong OrgVN; không gửi khóa qua chat.</li>
            <li>Đăng ký webhook đến địa chỉ nhận sự kiện do OrgVN cung cấp, giới hạn đúng tài khoản và các sự kiện <code>message.received</code>, <code>conversation.label.assigned</code>, <code>account.listener_dead</code>, <code>account.disconnected</code>. Chỉ lưu địa chỉ có bí mật trong giao diện quản trị.</li>
            <li>Trong OrgVN, mở <strong>Quyền truy cập</strong> của từng Agent và bật <code>orgchat_shared</code> cho Agent được phép. CEO có thể phân công các Agent đã được cấp quyền; gửi tin vẫn cần quyền riêng.</li>
          </ol>
          <p className="text-xs text-muted-foreground">API đang chạy không đồng nghĩa kết nối MCP chung hoặc webhook đã xác thực thành công. Các nút bên dưới chỉ mở trang cấu hình, không tự cấp quyền.</p>
          {!isEmployee && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={openApi} className="rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted">API key</button>
              <button type="button" onClick={openWebhooks} className="rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted">Webhook</button>
              <button type="button" onClick={openOrgVN} className="rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted">Mở OrgVN</button>
            </div>
          )}
        </section>
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-foreground">Nguyên tắc phân quyền</h2>
          <p className="text-sm text-muted-foreground">Kết nối MCP dùng chung không mang Bot ID. OrgVN quyết định Agent nào được dùng kết nối trong phần Quyền truy cập; khóa API được giữ một lần trong kết nối và chỉ cấp quyền cho những tài khoản được chọn. Quyền đọc, lưu nháp và gửi tin tách biệt.</p>
          <p className="text-sm text-muted-foreground">Xem tiến độ xử lý, duyệt nội dung và biên nhận gửi trong OrgVN. Màn hình này không tự cấp quyền hoặc trả lời khách hàng.</p>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          {!isEmployee && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void refresh()}
                className="rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-50">Kiểm tra lại</button>
              <button type="button" onClick={openApi}
                className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-700">Cấu hình API nội bộ</button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
