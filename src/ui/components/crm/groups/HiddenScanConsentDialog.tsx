/** Org-Chat does not offer Org-Chat's remote hidden-member scanner. */
import React from 'react';
import { useAppStore } from '@/store/app/appStore';

type DialogMode = 'ask' | 'info';
interface ConsentProps {
  accountName?: string;
  mode?: DialogMode;
  confirmLabel?: string;
  onAnswer: (agreed: boolean) => void;
}
const WARNING = 'Org-Chat không gửi cookie Zalo cho máy chủ ngoài. Chức năng quét thành viên nhóm ẩn qua máy chủ đã được loại bỏ.';

export function HiddenScanConsentDialog({ onAnswer }: ConsentProps) {
  return (
    <div role="alert" className="rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-semibold">Chức năng đã ngừng hỗ trợ</p>
      <p className="mt-1 text-xs text-muted-foreground">{WARNING}</p>
      <button type="button" onClick={() => onAnswer(false)} className="mt-3 text-sm text-primary">Đóng</button>
    </div>
  );
}
export async function askHiddenScanConsent(_options: { accountName?: string; mode?: DialogMode; confirmLabel?: string } = {}): Promise<boolean> {
  useAppStore.getState().showNotification(WARNING, 'warning');
  return false;
}
export async function ensureHiddenScanConsent(_options: { accountName?: string } = {}): Promise<boolean> {
  useAppStore.getState().showNotification(WARNING, 'warning');
  return false;
}
export function HiddenScanConsentSwitch({ className }: { className?: string }) {
  return (
    <div className={`rounded-xl border border-border bg-card p-4 ${className || ''}`}>
      <p className="text-sm font-semibold">Quét nhóm ẩn qua máy chủ — đã loại bỏ</p>
      <p className="mt-1 text-xs text-muted-foreground">{WARNING}</p>
    </div>
  );
}
