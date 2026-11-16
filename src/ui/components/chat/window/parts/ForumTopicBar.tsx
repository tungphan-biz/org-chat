import { ChevronLeft as LucideChevronLeft } from 'lucide-react';
/**
 * Nhóm Telegram dạng forum / bình luận bài kênh: tên chủ đề đang mở + nút quay lại danh sách chủ đề.
 */
import { useChatStore } from '@/store/chat/chatStore';
import type { OpenThread } from '../hooks/useOpenThread';

type ForumTopicBarProps = Pick<OpenThread, 'activeForumTopicId' | 'activeTopicTitle'>;

export function ForumTopicBar({ activeForumTopicId, activeTopicTitle }: ForumTopicBarProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 bg-card/80 border-b border-border/50 text-xs">
      <button
        onClick={() => {
          // Return to topic list: clear activeTopicId → ConversationList shows ForumTopicsPanel
          useChatStore.setState({
            activeTopicId: null,
            activeForumTopicId: null,
            activeTopicTitle: null,
          });
        }}
        className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
        title="Quay lại danh sách chủ đề"
      >
        <LucideChevronLeft width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
        <span>{activeForumTopicId ? 'Chủ đề' : 'Bài đăng'}</span>
      </button>
      <span className="text-subtle-foreground">/</span>
      <span className="text-foreground font-medium truncate">{activeTopicTitle}</span>
    </div>
  );
}
