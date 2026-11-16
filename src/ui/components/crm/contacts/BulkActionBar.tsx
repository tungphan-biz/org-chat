import { Activity as LucideActivity, ChevronDown as LucideChevronDown, LogOut as LucideLogOut, Plus as LucidePlus, Tag as LucideTag } from 'lucide-react';
import React, { useState, useRef, useEffect } from 'react';
import { getCapability, type Channel } from '../../../../configs/channels/channelConfig';
import { CHANNEL } from '@/lib/channels/channelHelper';

interface BulkActionBarProps {
  channel: string;
  selectedCount: number;
  hasGroupSelected?: boolean;
  onClearSelection: () => void;
  onAddToCampaign: () => void;
  onBulkTagLocal: () => void;
  onBulkTagZalo: () => void;
  onBulkLeaveGroup?: () => void;
}

export default function BulkActionBar({
  channel,
  selectedCount,
  hasGroupSelected,
  onClearSelection,
  onAddToCampaign,
  onBulkTagLocal,
  onBulkTagZalo,
  onBulkLeaveGroup,
}: BulkActionBarProps) {
  const [showMore, setShowMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const channelCap = getCapability((channel || CHANNEL.ZALO) as Channel);

  useEffect(() => {
    if (!showMore) return;
    const handler = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setShowMore(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showMore]);

  if (selectedCount === 0) return null;

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-card border border-input rounded-2xl px-5 py-2.5 shadow-2xl">
      {/* Count */}
      <span className="text-sm font-semibold text-blue-400 whitespace-nowrap">{selectedCount} đã chọn</span>
      <div className="w-px h-5 bg-accent flex-shrink-0" />

      {/* Thêm vào chiến dịch */}
      {channelCap.supportsCampaigns && (
        <button onClick={onAddToCampaign}
          className="flex items-center gap-1.5 text-xs text-foreground/80 hover:text-foreground px-2 py-1.5 rounded-lg hover:bg-muted transition-colors whitespace-nowrap">
          <LucideActivity width="13" height="13" fill="none" strokeWidth="2" aria-hidden="true" />
          Thêm vào chiến dịch
        </button>
      )}

      {/* Nhãn Local */}
      <button onClick={onBulkTagLocal}
        className="flex items-center gap-1.5 text-xs text-foreground/80 hover:text-foreground px-2 py-1.5 rounded-lg hover:bg-muted transition-colors whitespace-nowrap">
        <LucideTag width="13" height="13" fill="none" strokeWidth="2" aria-hidden="true" />
        Nhãn Local
      </button>

      {/* ⋯ More actions dropdown */}
      <div ref={moreRef} className="relative flex-shrink-0">
        <button
          onClick={() => setShowMore(v => !v)}
          title="Thêm hành động"
          className={`flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
            showMore
              ? 'bg-accent border-border-strong text-foreground'
              : 'bg-muted border-input text-foreground/80 hover:bg-accent hover:text-foreground'
          }`}>
          <LucidePlus width="14" height="14" fill="none" strokeWidth="2.5" aria-hidden="true" />
          <span>Khác</span>
          <LucideChevronDown width="10" height="10" fill="none" strokeWidth="2.5" className={`transition-transform ${showMore ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>

        {showMore && (
          <div className="absolute bottom-full mb-2 right-0 bg-card border border-input rounded-xl shadow-2xl py-1 w-48 z-50">
            {/* Nhãn Zalo */}
            {channelCap.supportsLabel && (
              <button
                onClick={() => { setShowMore(false); onBulkTagZalo(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs text-foreground/80 hover:bg-muted hover:text-foreground transition-colors text-left">
                <LucideTag width="13" height="13" fill="none" strokeWidth="2" aria-hidden="true" />
                Nhãn Zalo
              </button>
            )}

            {/* Rời nhóm - chỉ hiện khi có nhóm được chọn */}
            {hasGroupSelected && onBulkLeaveGroup && channelCap.supportsLeaveGroup && (
              <>
                <div className="my-1 h-px bg-muted mx-3" />
                <button
                  onClick={() => { setShowMore(false); onBulkLeaveGroup(); }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors text-left">
                  <LucideLogOut width="13" height="13" fill="none" strokeWidth="2" aria-hidden="true" />
                  Rời nhóm đã chọn
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="w-px h-5 bg-accent flex-shrink-0" />
      <button onClick={onClearSelection} className="text-muted-foreground hover:text-foreground text-xs px-1 transition-colors" title="Bỏ chọn">✕</button>
    </div>
  );
}
