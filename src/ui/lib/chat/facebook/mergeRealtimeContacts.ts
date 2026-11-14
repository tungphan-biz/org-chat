/**
 * Protect a just-received Facebook message from an older conversation-list
 * fetch completing later. Snapshot reads are not synchronized with IPC events:
 * DB result may have been assembled BEFORE fb:onMessage updated the store.
 *
 * Never create messages here. Only preserve newer in-memory preview/unread
 * metadata, and recently-added genuine contacts while the list catches up.
 */
export function mergeRealtimeFacebookContacts<T extends {
  contact_id: string;
  last_message_time?: number;
  last_message?: string;
  unread_count?: number;
  is_replied?: number;
}>(snapshot: T[], current: T[], nowMs = Date.now()): T[] {
  if (snapshot.length === 0) return snapshot; // deliberate clear, not a stale page
  const liveById = new Map(current.map(contact => [contact.contact_id, contact]));
  const present = new Set<string>();
  const merged = snapshot.map(contact => {
    present.add(contact.contact_id);
    const live = liveById.get(contact.contact_id);
    if (!live || Number(live.last_message_time || 0) <= Number(contact.last_message_time || 0)) {
      return contact;
    }
    // Only the message-derived fields win. Server hydration still supplies
    // names, avatars and all other authoritative metadata.
    return {
      ...contact,
      last_message_time: live.last_message_time,
      last_message: live.last_message,
      unread_count: live.unread_count,
      is_replied: live.is_replied,
    };
  });
  const recentThreshold = nowMs - 5 * 60_000;
  for (const live of current) {
    if (present.has(live.contact_id)) continue;
    const timestamp = Number(live.last_message_time || 0);
    if (timestamp >= recentThreshold && timestamp <= nowMs + 60_000) {
      merged.push(live);
      present.add(live.contact_id);
    }
  }
  merged.sort((a, b) => Number(b.last_message_time || 0) - Number(a.last_message_time || 0));
  return merged;
}
