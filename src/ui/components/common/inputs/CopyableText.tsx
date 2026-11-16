import { Copy as LucideCopy } from 'lucide-react';
import React, { useState } from 'react';

interface CopyableTextProps {
  /** Giá trị sẽ được copy (UID, mã, link…). */
  value: string | undefined | null;
  /** Nội dung hiển thị, mặc định = value. */
  children?: React.ReactNode;
  className?: string;
  /** Tooltip khi rê chuột. */
  title?: string;
}

/**
 * Chuỗi có nút copy hiện khi hover, click vào bất kỳ đâu để copy (cùng kiểu với PhoneDisplay).
 */
export default function CopyableText({ value, children, className = '', title = 'Click để copy' }: CopyableTextProps) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <span
      className={`inline-flex items-center gap-1 group relative cursor-pointer ${className}`}
      title={title}
      onClick={handleCopy}
    >
      <span className="group-hover:text-primary transition-colors">{children ?? value}</span>
      {/* Clipboard icon – hiện khi hover */}
      <LucideCopy className="opacity-0 group-hover:opacity-60 transition-opacity flex-shrink-0" width="11" height="11" fill="none" strokeWidth="2" aria-hidden="true" />
      {copied && (
        <span className="absolute -top-7 left-1/2 -translate-x-1/2 bg-popover border border-border text-success text-[11px] px-2 py-0.5 rounded shadow whitespace-nowrap z-50 pointer-events-none">
          ✓ Đã copy
        </span>
      )}
    </span>
  );
}
