import { Check as LucideCheck, ChevronLeft as LucideChevronLeft, ChevronRight as LucideChevronRight, Copy as LucideCopy, LoaderCircle as LucideLoaderCircle, Search as LucideSearch, Share2 as LucideShare2, X as LucideX } from 'lucide-react';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  getSharedGroups,
  DEFAULT_CATEGORIES,
  type SharedGroupItem,
  type SharedGroupCategory,
} from '@/lib/crm/backendService';

// ─── Icons ──────────────────────────────────────────────────────────────────

const SpinIcon = (
  <LucideLoaderCircle className="animate-spin" width="14" height="14" fill="none" strokeWidth="2.5" aria-hidden="true" />
);

const CopyIcon = (
  <LucideCopy width="11" height="11" fill="none" strokeWidth="2.5" aria-hidden="true" />
);

const CheckSmallIcon = (
  <LucideCheck width="11" height="11" fill="none" strokeWidth="3" aria-hidden="true" />
);

const SearchIcon = (
  <LucideSearch width="13" height="13" fill="none" strokeWidth="2" aria-hidden="true" />
);

const ShareIcon = (
  <LucideShare2 width="13" height="13" fill="none" strokeWidth="2.5" aria-hidden="true" />
);

const PrevIcon = (
  <LucideChevronLeft width="14" height="14" fill="none" strokeWidth="2.5" aria-hidden="true" />
);

const NextIcon = (
  <LucideChevronRight width="14" height="14" fill="none" strokeWidth="2.5" aria-hidden="true" />
);

// ─── Types ──────────────────────────────────────────────────────────────────

interface SharedGroupsCategoryPopupProps {
  pageId: string;
  onClose: () => void;
  onShareGroup: () => void;
  onBulkImport?: () => void;
}

const PAGE_SIZE = 50;

/** Bỏ dấu tiếng Việt để search */
function removeDiacritics(str: string): string {
  return str.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

// ─── Component ──────────────────────────────────────────────────────────────

export default function SharedGroupsCategoryPopup({ pageId, onClose, onShareGroup, onBulkImport }: SharedGroupsCategoryPopupProps) {
  const [allGroups, setAllGroups] = useState<SharedGroupItem[]>([]);
  const [categories, setCategories] = useState<SharedGroupCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);

  // ── Copy link handler ─────────────────────────────────────────────────────
  const handleCopyLink = useCallback(async (group: SharedGroupItem) => {
    const link = group.groupLink || `https://zalo.me/g/${group.groupId}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = link;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedId(group.shareId);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  // ── Load groups (server-side pagination + category filter) ──────────────────
  const loadGroups = useCallback(async (categoryId?: number | null, page?: number) => {
    setLoading(true);
    try {
      const res = await getSharedGroups({
        pageId,
        categoryId: categoryId ?? undefined,
        page: page ?? 1,
        limit: PAGE_SIZE,
      });
      if (res.success) {
        setAllGroups(res.items);
        setCategories(res.categories);
        setTotalCount(res.pagination?.total ?? res.items.length);
      }
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [pageId]);

  // Initial load
  useEffect(() => { loadGroups(); }, [loadGroups]);

  // ── Search (client-side on current page) ───────────────────────────────────
  const filteredGroups = useMemo(() => {
    let items = allGroups;
    if (searchText.trim()) {
      const q = removeDiacritics(searchText.toLowerCase());
      items = items.filter(g =>
        removeDiacritics(g.groupName.toLowerCase()).includes(q) ||
        g.groupId.includes(q) ||
        removeDiacritics(g.submittedBy.toLowerCase()).includes(q) ||
        (g.submittedByUid && g.submittedByUid.includes(q))
      );
    }
    return items;
  }, [allGroups, searchText]);

  // ── Pagination ────────────────────────────────────────────────────────────
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const pagedGroups = filteredGroups; // API already returns one page

  // Reset page when category changes → refetch from server
  const handleCategoryChange = (catId: number | null) => {
    setSelectedCategoryId(catId);
    setCurrentPage(1);
    loadGroups(catId, 1);
  };

  // Page change → refetch from server
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    loadGroups(selectedCategoryId, page);
  };

  const selectedCategory = categories.find(c => c.id === selectedCategoryId);
  const totalGroups = totalCount || categories.reduce((sum, c) => sum + (c.count ?? 0), 0);

  return createPortal(
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[9000] p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Nhóm chung" className="bg-card border border-input rounded-2xl w-[720px] max-w-full h-[540px] max-h-[calc(100dvh-24px)] shadow-2xl flex overflow-hidden"
        onClick={e => e.stopPropagation()}>

        {/* ── Left: Category List ─────────────────────────────────────── */}
        <div className="w-[min(13rem,34%)] min-w-0 flex-shrink-0 border-r border-border flex flex-col">
          {/* Header */}
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Nhóm chung</h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">{totalGroups} nhóm</p>
            </div>
            <button onClick={onClose} className="text-subtle-foreground hover:text-foreground/80 transition-colors p-1">
              <LucideX width="14" height="14" fill="none" strokeWidth="2" aria-hidden="true" />
            </button>
          </div>

          {/* Category list */}
          <div className="flex-1 overflow-y-auto py-1">
            {/* "Tất cả" */}
            <button onClick={() => handleCategoryChange(null)}
              className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-left transition-colors
                ${selectedCategoryId === null
                  ? 'bg-green-500/10 border-r-2 border-green-500 text-foreground'
                  : 'text-foreground hover:bg-muted hover:text-foreground'}`}>
              <span className="text-lg flex-shrink-0">📋</span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium">Tất cả</p>
              </div>
              <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full
                ${selectedCategoryId === null ? 'bg-green-500/10 text-green-400' : 'bg-muted text-foreground'}`}>
                {totalGroups}
              </span>
            </button>

            {/* Divider */}
            <div className="mx-4 my-1 border-t border-border/50" />

            {loading && !selectedCategoryId && (
              <div className="flex items-center justify-center py-6 text-muted-foreground text-xs gap-2">
                {SpinIcon}
              </div>
            )}
            {categories.map(cat => {
              const isActive = selectedCategoryId === cat.id;
              return (
                <button key={cat.id} onClick={() => handleCategoryChange(cat.id)}
                  className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-left transition-colors
                    ${isActive
                      ? 'bg-green-500/10 border-r-2 border-green-500 text-foreground'
                      : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}>
                  <span className="text-lg flex-shrink-0">{cat.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{cat.name}</p>
                  </div>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full
                    ${isActive ? 'bg-green-500/20 text-green-400' : 'bg-muted text-foreground/80'}`}>
                    {cat.count ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Share group button */}
          <div className="px-3 py-3 border-t border-border flex gap-2">
            {/*{onBulkImport && (*/}
            {/*  <button onClick={onBulkImport}*/}
            {/*    className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5">*/}
            {/*    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">*/}
            {/*      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>*/}
            {/*      <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>*/}
            {/*    </svg>*/}
            {/*    Nhập hàng loạt*/}
            {/*  </button>*/}
            {/*)}*/}
            <button onClick={onShareGroup}
              className="flex-1 py-2 bg-green-600 hover:bg-green-700 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5">
              {ShareIcon} Chia sẻ nhóm
            </button>
          </div>
        </div>

        {/* ── Right: Group List ───────────────────────────────────────── */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header + Search */}
          <div className="px-4 py-3 border-b border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                {selectedCategory ? `${selectedCategory.icon} ${selectedCategory.name}` : '📋 Tất cả nhóm'}
              </h3>
              <span className="text-[11px] text-muted-foreground">{filteredGroups.length} kết quả</span>
            </div>
            <div className="relative">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle-foreground">{SearchIcon}</div>
              <input type="text" value={searchText} onChange={e => setSearchText(e.target.value)}
                placeholder="Tìm theo tên nhóm, ID, người chia sẻ..."
                className="w-full bg-muted border border-input rounded-lg pl-9 pr-3 py-1.5 text-xs text-foreground placeholder-subtle-foreground focus:outline-none focus:border-green-500" />
            </div>
          </div>

          {/* Group list */}
          <div className="flex-1 overflow-y-auto">
            {loading && (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm gap-2">
                {SpinIcon} Đang tải...
              </div>
            )}

            {!loading && pagedGroups.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center">
                <div className="text-3xl mb-2">{searchText ? '🔍' : '📭'}</div>
                <p className="text-sm text-muted-foreground">
                  {searchText ? 'Không tìm thấy nhóm' : 'Chưa có nhóm nào'}
                </p>
                {!searchText && (
                  <button onClick={onShareGroup}
                    className="mt-3 px-4 py-1.5 bg-green-600 hover:bg-green-700 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5">
                    {ShareIcon} Chia sẻ nhóm đầu tiên
                  </button>
                )}
              </div>
            )}

            {!loading && pagedGroups.length > 0 && (
              <div className="p-2 space-y-1">
                {pagedGroups.map(group => (
                  <div key={group.shareId}
                    className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-muted/50 transition-colors">

                    {/* Avatar */}
                    {group.groupAvatar ? (
                      <img src={group.groupAvatar} alt={group.groupName}
                        className="w-9 h-9 rounded-lg object-cover flex-shrink-0" />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-purple-500 to-blue-600 flex items-center justify-center text-white font-bold text-xs flex-shrink-0">
                        {(group.groupName || '?').charAt(0).toUpperCase()}
                      </div>
                    )}

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] text-foreground font-medium truncate">{group.groupName}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {group.memberCount.toLocaleString('vi-VN')} thành viên
                      </p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {group.submittedByAvatar ? (
                          <img src={group.submittedByAvatar} alt={group.submittedBy}
                            className="w-3.5 h-3.5 rounded-full object-cover flex-shrink-0" />
                        ) : (
                          <div className="w-3.5 h-3.5 rounded-full bg-accent flex items-center justify-center text-[7px] text-foreground/80 flex-shrink-0">
                            {(group.submittedBy || '?').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="text-[10px] text-subtle-foreground truncate">{group.submittedBy}</span>
                        {group.submittedByUid && (
                          <span className="text-[10px] text-subtle-foreground">· {group.submittedByUid}</span>
                        )}
                      </div>
                    </div>

                    {/* Actions — use group */}
                    <div className="flex-shrink-0">
                      <button onClick={() => handleCopyLink(group)}
                        className={`px-2.5 py-1.5 text-[10px] font-medium rounded-md transition-colors flex items-center justify-center gap-1 whitespace-nowrap
                          ${copiedId === group.shareId
                            ? 'bg-green-600 text-white'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'}`}>
                        {copiedId === group.shareId ? <>{CheckSmallIcon} Đã copy</> : <>{CopyIcon} Copy link</>}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-border flex items-center justify-between">
              <span className="text-[11px] text-subtle-foreground">
                Trang {currentPage}/{totalPages} · {totalCount} nhóm
              </span>
              <div className="flex items-center gap-1">
                <button onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
                  disabled={currentPage <= 1}
                  className="w-7 h-7 rounded-md bg-muted hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-foreground/80 transition-colors">
                  {PrevIcon}
                </button>
                {/* Page numbers */}
                {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                  let page: number;
                  if (totalPages <= 5) {
                    page = i + 1;
                  } else if (currentPage <= 3) {
                    page = i + 1;
                  } else if (currentPage >= totalPages - 2) {
                    page = totalPages - 4 + i;
                  } else {
                    page = currentPage - 2 + i;
                  }
                  return (
                    <button key={page} onClick={() => handlePageChange(page)}
                      className={`w-7 h-7 rounded-md text-[11px] font-medium transition-colors
                        ${currentPage === page
                          ? 'bg-green-600 text-white'
                          : 'bg-muted text-muted-foreground hover:bg-accent'}`}>
                      {page}
                    </button>
                  );
                })}
                <button onClick={() => handlePageChange(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage >= totalPages}
                  className="w-7 h-7 rounded-md bg-muted hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-foreground/80 transition-colors">
                  {NextIcon}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
