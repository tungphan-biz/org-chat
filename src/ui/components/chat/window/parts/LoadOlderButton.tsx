import { ChevronUp as LucideChevronUp, Info as LucideInfo } from 'lucide-react';
/**
 * Nút "Tải tin nhắn cũ hơn" trên tin đầu: đang tải lâu, lỗi (Thử lại), hoặc đã biết chắc còn tin cũ.
 */
import { Spinner } from '@/components/common/PageLoading';
import type { MessageListState } from '../hooks/useMessageListState';
import type { OlderMessages } from '../hooks/useOlderMessages';

type LoadOlderButtonProps = Pick<MessageListState, 'loadingMore' | 'loadError'> & Pick<OlderMessages, 'handleLoadMore'>;

export function LoadOlderButton({ handleLoadMore, loadError, loadingMore }: LoadOlderButtonProps) {
  return (
    <div className="flex justify-center py-3 mb-2">
      <button
        onClick={handleLoadMore}
        disabled={loadingMore}
        className={`text-xs px-4 py-2 rounded-full shadow-md transition-all disabled:opacity-50 flex items-center gap-2 ${
          loadError
            ? 'bg-red-800 text-red-200 hover:bg-red-700'
            : 'bg-muted text-foreground hover:bg-accent hover:scale-105'
        }`}
      >
        {loadingMore ? (
          <>
            <Spinner size={3} />
            <span>Đang tải...</span>
          </>
        ) : loadError ? (
          <>
            <LucideInfo width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
            <span>Lỗi - Thử lại</span>
          </>
        ) : (
          <>
            <LucideChevronUp width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
            <span>Tải tin nhắn cũ hơn</span>
          </>
        )}
      </button>
    </div>
  );
}
