/**
 * Org-Chat has not configured its independent support and release endpoints.
 * Never send users to the upstream author's help/release pages by default.
 */
export const ORG_CHAT_SUPPORT_MESSAGE =
  'Org-Chat chưa cấu hình kênh hỗ trợ hoặc cập nhật riêng. Không mở liên kết của Org-Chat Builder.';

export function showOrgChatSupportNotice(): void {
  window.alert(ORG_CHAT_SUPPORT_MESSAGE);
}
