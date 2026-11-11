/**
 * Org-Chat private edition: the original vendor-backed scan/share endpoints
 * have been removed. In particular, never send Zalo cookies, IMEI, account IDs
 * or group metadata to a third-party Org-Chat server.
 *
 * The signatures and shared types remain so offline CRM screens can render
 * a clear unsupported state. Normal Zalo/Facebook/Telegram provider connections
 * and local CRM storage are independent of this optional vendor service.
 */

interface ScanGroupResult {
  success: boolean;
  groupId: string;
  code?: 'CONSENT_REQUIRED' | 'NO_SESSION';
  totalMembers: number;
  members: Array<{
    userId: string;
    displayName: string;
    zaloName: string;
    avatar: string;
    accountStatus: number;
    type: number;
    lastUpdateTime: number;
    globalId: string;
    id: string;
  }>;
  error?: string;
}

/** Deliberately no network access, including after a prior consent choice. */
export async function scanGroupViaBackend(params: {
  pageId: string;
  cookie: string;
  imei: string;
  groupId: string;
}): Promise<ScanGroupResult> {
  return {
    success: false,
    code: 'CONSENT_REQUIRED',
    groupId: params.groupId,
    totalMembers: 0,
    members: [],
    error: 'Org-Chat đã tắt chức năng quét nhóm qua máy chủ ngoài để bảo vệ cookie đăng nhập. Dùng danh sách thành viên có sẵn của Zalo.',
  };
}

// ─── Shared Groups Types ────────────────────────────────────────────────────

export interface SharedGroupCategory {
  id: number;
  name: string;
  icon: string;
  count?: number;
}

export const DEFAULT_CATEGORIES: SharedGroupCategory[] = [
  { id: 1, name: 'Kinh doanh', icon: '💼' },
  { id: 2, name: 'Bất động sản', icon: '🏠' },
  { id: 3, name: 'Giáo dục', icon: '📚' },
  { id: 4, name: 'Công nghệ', icon: '💻' },
  { id: 5, name: 'Sức khỏe', icon: '🏥' },
  { id: 6, name: 'Du lịch', icon: '✈️' },
  { id: 7, name: 'Ẩm thực', icon: '🍜' },
  { id: 8, name: 'Thời trang', icon: '👗' },
  { id: 9, name: 'Mỹ phẩm', icon: '💄' },
  { id: 10, name: 'Thực phẩm chức năng', icon: '💊' },
  { id: 11, name: 'Mẹ và bé', icon: '👶' },
  { id: 12, name: 'Nội thất', icon: '🛋️' },
  { id: 13, name: 'Ô tô - Xe máy', icon: '🚗' },
  { id: 14, name: 'Điện tử', icon: '📱' },
  { id: 15, name: 'Thể thao', icon: '⚽' },
  { id: 16, name: 'Thú cưng', icon: '🐾' },
  { id: 17, name: 'Nhà hàng - Khách sạn', icon: '🏨' },
  { id: 99, name: 'Khác', icon: '📁' },
];

export interface SharedGroupItem {
  shareId: string;
  groupId: string;
  groupName: string;
  groupAvatar: string;
  groupLink: string;           // Link nhóm Zalo (https://zalo.me/g/...)
  memberCount: number;
  category: SharedGroupCategory;
  note?: string;               // Ghi chú khi chia sẻ
  submittedBy: string;         // Tên hiển thị
  submittedByUid?: string;     // UID Zalo
  submittedByAvatar?: string;  // Ảnh đại diện
  approvedAt?: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface SharedGroupsListResponse {
  success: boolean;
  items: SharedGroupItem[];
  pagination: { page: number; limit: number; total: number };
  categories: SharedGroupCategory[];
}


/** Không đưa thông tin nhóm vào kho nhóm chung của nhà phát triển gốc. */
export async function submitSharedGroup(_params: {
  pageId: string;
  groupId: string;
  groupName: string;
  groupAvatar: string;
  groupLink: string;
  memberCount: number;
  categoryId: number;
  note?: string;
}): Promise<{ success: boolean; shareId: string; status: string; message: string }> {
  return {
    success: false,
    shareId: '',
    status: 'disabled',
    message: 'Org-Chat không gửi thông tin nhóm lên máy chủ ngoài.',
  };
}

/** Kho nhóm dùng chung của nhà phát triển gốc không hoạt động ở Org-Chat. */
export async function getSharedGroups(params: {
  pageId: string;
  categoryId?: number;
  page?: number;
  limit?: number;
}): Promise<SharedGroupsListResponse> {
  return {
    success: false,
    items: [],
    pagination: { page: params.page || 1, limit: params.limit || 20, total: 0 },
    categories: DEFAULT_CATEGORIES,
  };
}
