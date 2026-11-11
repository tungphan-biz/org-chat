import { useUpdateStore } from '@/store/app/updateStore';

/**
 * Org-Chat has no approved release feed yet. Do not display upstream Org-Chat
 * download links, fetch release notes from that repository, or start downloads.
 */
export function UpdateNotification() {
  const showPopup = useUpdateStore(state => state.showPopup);
  const dismiss = useUpdateStore(state => state.dismiss);
  if (!showPopup) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
      role="presentation" onClick={dismiss}>
      <div className="w-full max-w-md rounded-2xl border border-input bg-card p-6 text-foreground shadow-2xl"
        role="dialog" aria-modal="true" aria-labelledby="orgchat-update-title"
        onClick={event => event.stopPropagation()}>
        <h3 id="orgchat-update-title" className="text-lg font-semibold">
          Cập nhật Org-Chat đang tạm khóa
        </h3>
        <p className="mt-3 text-sm text-muted-foreground">
          Org-Chat không tải, cài đặt hoặc kiểm tra bản phát hành từ Org-Chat Builder.
          Chức năng cập nhật chỉ được mở lại khi có kênh phát hành riêng được kiểm duyệt.
        </p>
        <button type="button" onClick={dismiss}
          className="mt-5 w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700">
          Đóng
        </button>
      </div>
    </div>
  );
}
