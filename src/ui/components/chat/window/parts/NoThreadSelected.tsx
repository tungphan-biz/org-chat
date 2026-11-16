import { MessageSquare as LucideMessageSquare } from 'lucide-react';
/**
 * Chưa chọn hội thoại nào.
 */


export function NoThreadSelected() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
      <LucideMessageSquare width="64" height="64" fill="none" strokeWidth="1" className="mb-4 opacity-30" aria-hidden="true" />
      <p className="text-sm">Chọn một hội thoại để bắt đầu</p>
    </div>
  );
}
