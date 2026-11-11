/**
 * Release not available: a click must never navigate to the upstream repository
 * or masquerade as a downloadable Org-Chat installer.
 */
export function guardUnavailableSupport(event: { preventDefault(): void }): void {
  event.preventDefault();
  if (typeof window !== 'undefined') window.alert('Org-Chat chưa cấu hình kênh hỗ trợ riêng.');
}

export function guardUnreleasedDownload(event: { preventDefault(): void }): void {
  event.preventDefault();
  if (typeof window !== 'undefined') {
    window.alert('Org-Chat đang trong giai đoạn kiểm thử. Chưa có bộ cài độc lập được ký và phê duyệt.');
  }
}
