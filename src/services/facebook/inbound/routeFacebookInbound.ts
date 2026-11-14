import type { FBMQTTMessage } from '../FacebookTypes';

/**
 * Single inbound identity boundary shared by legacy MQTT and decrypted
 * Messenger E2EE. This does not decrypt ciphertext or manufacture messages.
 *
 * A direct message may arrive with an empty/zero thread key before Facebook
 * publishes the person's thread metadata. It can be routed by the verified
 * sender ID ONLY when the sender differs from our own account identity.
 * Group messages and our own echoes must never guess a missing thread ID.
 */
export type FacebookInboundRoute =
  | { accepted: true; threadId: string; senderId: string; isSelf: boolean; recoveredDirectThread: boolean }
  | { accepted: false; reason: 'missing_message_id' | 'missing_thread_id' | 'missing_sender_identity' };

const normalizeIdentifier = (value: unknown): string =>
  String(value ?? '').trim().replace(/@.*$/, '');

export function routeFacebookInbound(
  message: Pick<FBMQTTMessage, 'messageID' | 'replyToID' | 'userID' | 'type'>,
  ownFacebookId: string,
): FacebookInboundRoute {
  if (!String(message.messageID ?? '').trim()) {
    return { accepted: false, reason: 'missing_message_id' };
  }
  const senderId = normalizeIdentifier(message.userID);
  const ownId = normalizeIdentifier(ownFacebookId);
  const isSelf = !!(senderId && ownId && senderId === ownId);
  const originalThreadId = normalizeIdentifier(message.replyToID);
  if (originalThreadId && originalThreadId !== '0') {
    return { accepted: true, threadId: originalThreadId, senderId, isSelf, recoveredDirectThread: false };
  }
  // Only a proven other participant in a one-to-one chat may stand in for a
  // missing Facebook thread key. No group IDs or self echoes are inferred.
  if (message.type === 'user' && /^\d+$/.test(senderId) && /^\d+$/.test(ownId) && !isSelf) {
    return { accepted: true, threadId: senderId, senderId, isSelf: false, recoveredDirectThread: true };
  }
  return {
    accepted: false,
    reason: senderId ? 'missing_thread_id' : 'missing_sender_identity',
  };
}
