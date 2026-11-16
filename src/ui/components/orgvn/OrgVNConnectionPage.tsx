import React, { useCallback, useEffect, useState } from 'react';
import ipc, { type ApiStatusResult } from '@/lib/ipc';
import { useAccountStore } from '@/store/accounts/accountStore';
import { useAppStore } from '@/store/app/appStore';
import { useEmployeeStore } from '@/store/employee/employeeStore';
import { showConfirm } from '@/components/common/ConfirmDialog';

/** Owner-controlled local pairing. Only Org-Chat issues and revokes API credentials. */
export default function OrgVNConnectionPage() {
  const accounts = useAccountStore(state => state.accounts.length);
  const accountList = useAccountStore(state => state.accounts);
  const [excludedAccountIds, setExcludedAccountIds] = useState<string[]>([]);
  const [unrestrictedAccounts, setUnrestrictedAccounts] = useState(false);
  const [keyName, setKeyName] = useState('OrgVN - Kết nối dùng chung');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['accounts:read', 'chat:read', 'events:subscribe']);
  const [erpRole, setErpRole] = useState<'guest' | 'member' | 'manager' | 'admin' | 'owner'>('guest');
  const [issuedCode, setIssuedCode] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [pairError, setPairError] = useState('');
  const [copied, setCopied] = useState(false);
  const selectedAccountIds = Array.from(new Set(accountList.map(a => String(a.zalo_id)).filter(id => id && !excludedAccountIds.includes(id))));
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
          !!key.account_ids?.length && key.scopes.length > 0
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

  const scopes = status?.scopes || [];
  const presets = status?.presets || {};
  const scopeGroups = Array.from(new Set(scopes.map(scope => scope.group)));
  const toggleScope = (id: string) => {
    setSelectedScopes(previous => id === 'admin'
      ? (previous.includes('admin') ? [] : ['admin'])
      : (previous.includes(id) ? previous.filter(value => value !== id) : [...previous.filter(value => value !== 'admin'), id]));
  };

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

  const issueConnectionCode = async () => {
    if (!ipc.api || isEmployee || issuing) return;
    setPairError('');
    setCopied(false);
    if (!unrestrictedAccounts && !selectedAccountIds.length) { setPairError('Chọn ít nhất một tài khoản hoặc bật không giới hạn.'); return; }
    if (!keyName.trim()) { setPairError('Đặt tên cho kết nối.'); return; }
    if (!selectedScopes.length || selectedScopes.some(id => !scopes.some(scope => scope.id === id))) { setPairError('Chọn ít nhất một quyền API hợp lệ.'); return; }
    if (selectedScopes.includes('admin') || unrestrictedAccounts) {
      const confirmed = await showConfirm({
        title: 'Xác nhận quyền rộng cho kết nối OrgVN?',
        message: 'Key sẽ có quyền quản trị cao hoặc truy cập cả tài khoản hiện tại và tương lai. Mọi Agent dùng kết nối này đều chịu phạm vi quyền đã cấp tại Org-Chat.',
        confirmText: 'Tạo mã kết nối',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setIssuing(true);
    try {
      const current = await ipc.api.status();
      if (!current.success || current.employeeMachine) throw new Error('Máy này không cho phép tạo khóa API.');
      if (current.settings?.api_bind_localhost_only !== '1') {
        throw new Error('Hãy bật chế độ API chỉ localhost trước khi tạo mã OrgVN.');
      }
      let port = current.server?.port;
      if (!current.server?.running) {
        const started = await ipc.api.startServer(9900);
        if (!started.success) throw new Error(started.error || 'Không bật được API localhost.');
        port = started.port;
      }
      if (!port || port < 1024 || port > 65535) throw new Error('Cổng API Org-Chat không hợp lệ.');
      if (current.settings?.api_enabled !== '1') {
        const enabled = await ipc.api.setSetting('api_enabled', '1');
        if (!enabled.success) throw new Error(enabled.error || 'Không bật được API.');
      }
      const autostart = await ipc.api.setSetting('api_server_autostart', '1');
      if (!autostart.success) throw new Error(autostart.error || 'Không lưu được thiết lập khởi động API.');
      const result = await ipc.api.createKey({
        name: keyName.trim(),
        scopes: selectedScopes,
        accountIds: unrestrictedAccounts ? null : selectedAccountIds, allowedIps: ['127.0.0.1'],
        rateLimitPerMin: 60, erpRole,
        note: 'OrgVN dùng chung trên cùng máy; quyền và tài khoản do Org-Chat cấp.',
      });
      if (!result.success || !result.key) throw new Error(result.error || 'Không tạo được khóa kết nối.');
      setIssuedCode(`orgchat:${port}:${result.key}`);
      await refresh();
    } catch (e: any) {
      setPairError(e?.message || 'Không tạo được mã kết nối');
    } finally {
      setIssuing(false);
    }
  };

  const copyCode = async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setCopied(true);
    } catch {
      setPairError('Không sao chép tự động được. Hãy chọn mã trong ô rồi sao chép thủ công.');
    }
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
            <p className="text-xs text-muted-foreground">Khóa có giới hạn tài khoản</p>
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
          <h2 className="font-semibold text-foreground">Kết nối nhanh OrgVN — một máy tính</h2>
          <p className="text-sm text-muted-foreground">Chọn tài khoản, tạo mã rồi dán vào <strong>OrgVN → Connect Apps → Org-Chat</strong>. Không cần nhập lệnh Node, cấu hình MCP hay webhook thủ công.</p>
          {!isEmployee && <>
            <label className="block space-y-1 text-sm font-medium text-foreground">
              Tên kết nối
              <input type="text" maxLength={100} value={keyName} onChange={event => setKeyName(event.target.value)} className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm" />
            </label>
            <p className="text-sm font-medium text-foreground">Tài khoản được phép truy cập</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {accountList.map(account => {
                const id = String(account.zalo_id);
                return <label key={id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <input type="checkbox" disabled={unrestrictedAccounts} checked={unrestrictedAccounts || !excludedAccountIds.includes(id)} onChange={event => setExcludedAccountIds(previous => event.target.checked ? previous.filter(x => x !== id) : [...previous, id])} />
                  <span className="truncate">{account.full_name || 'Tài khoản'} <span className="text-xs text-muted-foreground">({account.channel || 'zalo'})</span></span>
                </label>;
              })}
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-foreground">
              <input type="checkbox" checked={unrestrictedAccounts} onChange={event => setUnrestrictedAccounts(event.target.checked)} className="mt-1" />
              <span><strong>Tất cả tài khoản hiện tại và tương lai (không giới hạn)</strong><span className="block text-xs text-muted-foreground">Chỉ bật khi cần quản trị các chức năng dùng chung như tích hợp hệ thống. Key này có thể truy cập mọi tài khoản; vẫn chỉ dùng trên localhost.</span></span>
            </label>
            <section className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Quyền API do Org-Chat cấp</h3>
                <span className="text-xs text-muted-foreground">{selectedScopes.includes('admin') ? 'Toàn quyền API' : `${selectedScopes.length}/${scopes.length} quyền`}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {Object.entries(presets).map(([id, p]) => (
                  <button type="button" key={id} className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs hover:bg-muted" onClick={() => setSelectedScopes([...p.scopes])}>{p.label}</button>
                ))}
                <button type="button" className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs hover:bg-muted" onClick={() => setSelectedScopes([])}>Bỏ chọn</button>
              </div>
              <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                {scopeGroups.map(group => (
                  <fieldset key={group} className="rounded-lg border border-border bg-card p-2">
                    <legend className="px-1 text-xs font-semibold">{group}</legend>
                    {scopes.filter(scope => scope.group === group).map(scope => (
                      <label key={scope.id} className="flex cursor-pointer items-start gap-2 py-1 text-xs text-foreground">
                        <input type="checkbox" className="mt-0.5" checked={selectedScopes.includes('admin') || selectedScopes.includes(scope.id)} onChange={() => toggleScope(scope.id)} />
                        <span>{scope.label}<span className="block font-mono text-[10px] text-muted-foreground">{scope.id}</span></span>
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              {(selectedScopes.includes('admin') || selectedScopes.includes('erp:write')) && (
                <label className="block space-y-1 text-xs text-foreground">
                  Vai trò ERP của khóa
                  <select value={erpRole} onChange={event => setErpRole(event.target.value as typeof erpRole)} className="w-full rounded-lg border border-border bg-card px-2 py-2 text-sm">
                    <option value="guest">Khách</option><option value="member">Thành viên</option><option value="manager">Quản lý</option><option value="admin">Quản trị</option><option value="owner">Chủ sở hữu</option>
                  </select>
                </label>
              )}
              {selectedScopes.includes('admin') && <p className="text-xs text-amber-600">Quyền admin cho phép mọi thao tác API trong phạm vi tài khoản đã chọn. Chỉ cấp khi bạn tin tưởng hệ thống kết nối.</p>}
              <p className="text-xs text-muted-foreground">Key chỉ dùng trên 127.0.0.1. OrgVN không chọn lại hoặc nâng quyền đã được cấp.</p>
            </section>
            {!issuedCode ? <button type="button" disabled={issuing || (!unrestrictedAccounts && !selectedAccountIds.length) || !selectedScopes.length || !scopes.length} onClick={() => void issueConnectionCode()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {issuing ? 'Đang tạo mã…' : 'Tạo mã kết nối OrgVN'}
            </button> : <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Mã chỉ hiển thị một lần. Giữ bí mật và dán trực tiếp trong OrgVN. Thay đổi lựa chọn ở trên không sửa quyền của mã đã phát hành; muốn thay quyền cần tạo mã mới và thu hồi mã cũ.</p>
              <input aria-label="Mã kết nối OrgVN" type="text" value={issuedCode} readOnly onFocus={event => event.target.select()} className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-xs font-mono" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyCode()} className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white">{copied ? 'Đã sao chép' : 'Sao chép mã'}</button>
                <button type="button" onClick={() => { setIssuedCode(''); setCopied(false); }} className="rounded-lg border border-border px-3 py-2 text-sm">Ẩn mã</button>
                <button type="button" onClick={openOrgVN} className="rounded-lg border border-border px-3 py-2 text-sm">Mở OrgVN</button>
              </div>
            </div>}
            {pairError && <p role="alert" className="text-xs text-destructive">{pairError}</p>}
            <p className="text-xs text-muted-foreground">Quyền và phạm vi tài khoản được quyết định tại Org-Chat. Muốn thay đổi, thu hồi key cũ rồi phát hành mã mới trong mục API key.</p>
          </>}
        </section>
        <details className="rounded-xl border border-border bg-card p-5">
          <summary className="cursor-pointer font-semibold text-foreground">Cấu hình MCP nâng cao (tùy chọn)</summary>
          <div className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">Chủ tài khoản thiết lập kết nối Org-Chat một lần trong trình quản lý MCP có sẵn của OrgVN. CEO và các Agent dùng chung kết nối theo quyền được cấp trong OrgVN; không tạo API key hoặc MCP riêng cho từng Agent.</p>
          <ol className="list-decimal list-inside space-y-2 text-sm text-foreground/80">
            <li>Quyền và phạm vi tài khoản luôn do Org-Chat cấp. Kết nối nhanh ở trên tự đăng ký MCP dùng chung <code>orgchat_shared</code>; không cần nhập lệnh hoặc cấu hình MCP.</li>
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
          </div>
        </details>
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-foreground">Nguyên tắc phân quyền</h2>
          <p className="text-sm text-muted-foreground">Org-Chat quyết định toàn bộ scope API và tài khoản được dùng. CEO OrgVN tự phân công Agent theo cơ chế sẵn có. Không cần chọn Agent khi tạo mã ở Org-Chat.</p>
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
