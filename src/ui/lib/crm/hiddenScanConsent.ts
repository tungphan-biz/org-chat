/** Org-Chat: vendor-hosted hidden-group scan consent is permanently disabled.
 * No localStorage flags, no browser consent bypass and no cookie transfer.
 */
import { useSyncExternalStore } from 'react';
export interface HiddenScanConsent { granted: boolean; at: number | null }
const OFF: HiddenScanConsent = Object.freeze({ granted: false, at: null });
export function getHiddenScanConsent(): HiddenScanConsent { return OFF; }
export function hasHiddenScanConsent(): boolean { return false; }
export function setHiddenScanConsent(_granted: boolean, _now: number = Date.now()): void { /* disabled */ }
export function subscribeHiddenScanConsent(_listener: () => void): () => void { return () => {}; }
export function useHiddenScanConsent(): HiddenScanConsent {
  return useSyncExternalStore(subscribeHiddenScanConsent, getHiddenScanConsent, getHiddenScanConsent);
}
export function resetHiddenScanConsentCache(): void { /* no cache */ }
