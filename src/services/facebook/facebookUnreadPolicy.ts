/** Pure guards for Facebook unread reconciliation. E2EE history has no verified read count. */

/** Whatsmeow uses read-self only when privacy disables read receipts.
 * With normal read receipts enabled, the current account's other device
 * may instead emit a regular "read" receipt with IsFromMe=true.
 * Never treat the peer's read receipt as a read of our inbox.
 */
export function isOwnFacebookE2EEReadReceipt(type: string, isFromMe: boolean): boolean {
  return type === 'read-self' || (type === 'read' && isFromMe === true);
}
export function parseVerifiedInboxUnread(value: unknown): { verified: boolean; unread: number } {
  if (value === null || value === undefined || value === '') return { verified: false, unread: 0 };
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return { verified: false, unread: 0 };
  return { verified: true, unread: Math.floor(numeric) };
}

/** Reductions only: a delayed snapshot/receipt cannot resurrect read notices.
 * New local inbound messages after the read marker are never discarded.
 */
export function reconcileFacebookUnreadCount(
  threadUnread: number,
  contactUnread: number,
  laterIncomingUnread: number,
  authoritativeUnread = 0,
): number {
  const valid = (n: number) => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const current = Math.max(valid(threadUnread), valid(contactUnread));
  return Math.min(current, Math.max(valid(laterIncomingUnread), valid(authoritativeUnread)));
}
