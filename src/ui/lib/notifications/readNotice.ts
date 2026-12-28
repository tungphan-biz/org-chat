/** Only dismiss a notice when its exact message is covered by a verified read marker.
 * No marker or unknown message position => keep it (a newer message may have arrived).
 */
export interface ReadNoticeCutoff {
  readWatermarkMs?: number;
  readMaxId?: number;
}

export function noticeCoveredByRead(
  message: { msgId?: string; timestamp?: number },
  cutoff: ReadNoticeCutoff,
): boolean {
  const maxId = Number(cutoff.readMaxId);
  if (Number.isSafeInteger(maxId) && maxId > 0 && message.msgId && /^\d+$/.test(message.msgId)) {
    return Number(message.msgId) <= maxId;
  }
  const watermark = Number(cutoff.readWatermarkMs);
  const timestamp = Number(message.timestamp);
  return Number.isFinite(watermark) && watermark > 0
    && Number.isFinite(timestamp) && timestamp > 0 && timestamp <= watermark;
}
