/**
 * Local display preference only. Never changes account connections, message
 * subscriptions, employee ACLs or OrgVN Agent permissions.
 *
 * Scope by workspace so accounts from one workspace cannot appear when
 * another workspace is opened. Absent preference = follow all accounts
 * currently visible on the FIRST successful load.
 */
export const FOLLOWED_ACCOUNTS_KEY_PREFIX = 'orgchat:inbox-followed-accounts:';

export interface TrackingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function trackingStorageKey(workspaceId: string): string {
  return FOLLOWED_ACCOUNTS_KEY_PREFIX + (workspaceId || 'default');
}

function browserStorage(): TrackingStorage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; }
  catch { return null; }
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter(id => typeof id === 'string' && id.length > 0))];
}

/** Always intersect saved IDs with currently visible/assigned accounts. */
export function readFollowedAccounts(
  visibleAccountIds: readonly string[],
  workspaceId: string,
  storage: TrackingStorage | null = browserStorage(),
): string[] {
  const visible = uniqueIds(visibleAccountIds);
  if (!storage) return visible;
  try {
    const key = trackingStorageKey(workspaceId);
    const raw = storage.getItem(key);
    if (raw === null) {
      // Wait for accounts to load; do not persist an empty initial snapshot.
      if (visible.length) storage.setItem(key, JSON.stringify(visible));
      return visible;
    }
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved) || !saved.every(id => typeof id === 'string')) return visible;
    const allowed = new Set(saved);
    return visible.filter(id => allowed.has(id));
  } catch {
    // Storage blocked/corrupted: show the available accounts, never disable the inbox.
    return visible;
  }
}

/** Explicit selection is allowed to be empty, and never contains invisible IDs. */
export function saveFollowedAccounts(
  visibleAccountIds: readonly string[],
  selectedIds: readonly string[],
  workspaceId: string,
  storage: TrackingStorage | null = browserStorage(),
): string[] {
  const visible = uniqueIds(visibleAccountIds);
  const selected = new Set(uniqueIds(selectedIds));
  const next = visible.filter(id => selected.has(id));
  try { storage?.setItem(trackingStorageKey(workspaceId), JSON.stringify(next)); } catch { /* in-memory until next launch */ }
  return next;
}
