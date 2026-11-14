/**
 * FacebookE2EEStateStore.ts
 * Secure persistence for E2EE device state via Electron safeStorage.
 *
 * Phase 3: Replaces e2eeMemoryOnly=true with encrypted secure storage,
 * so E2EE session/identity survives app restarts without bootstrap loop.
 */

import { secureDelete, secureGetStrict, secureSetRequired } from '../../secure/SecureSettingsService';
import Logger from '../../../utils/Logger';
import { metricInc } from '../FacebookMetrics';

/** Safe, count-only diagnostics of serialized Signal storage.
 * Never expose names, Signal addresses, session bytes, cookies or keys. */
export function getE2EEStateCounts(serialized: string): {
  sessions: number; preKeys: number; senderKeys: number; identities: number;
} {
  const data = JSON.parse(serialized);
  const count = (v: unknown): number => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.keys(v).length : 0;
  return {
    sessions: count(data?.sessions),
    preKeys: count(data?.pre_keys),
    senderKeys: count(data?.sender_keys),
    identities: count(data?.identities),
  };
}

/** Key namespace for E2EE device state in secure storage */
function e2eeStateKey(accountId: string, facebookId?: string): string {
  // The internal Org-Chat UUID may change during account recreation/restore.
  // Scope the encrypted device identity to the stable Facebook user ID.
  if (facebookId && /^\d+$/.test(facebookId)) {
    return `facebook:e2ee-device-state:fb:${facebookId}`;
  }
  return `facebook:e2ee-device-state:${accountId}`;
}

/** Max state size — 5 MiB (generous for device state with identities/sessions/prekeys) */
const MAX_STATE_SIZE = 5 * 1024 * 1024;

export class FacebookE2EEStateStore {
  private accountId: string;
  private stateKey: string;
  private legacyStateKey: string;
  /** Debounce timer for writes — coalesce rapid updates */
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Latest pending state to write */
  private pendingState: string | null = null;
  /** Serial counter — only the latest snapshot wins */
  private writeSerial = 0;

  constructor(accountId: string, facebookId?: string) {
    this.accountId = accountId;
    this.stateKey = e2eeStateKey(accountId, facebookId);
    this.legacyStateKey = e2eeStateKey(accountId);
  }

  /**
   * Load serialized E2EE device state from secure storage.
   * Returns undefined if no state exists or state is invalid.
   */
  async load(): Promise<string | undefined> {
    try {
      // Always prefer the canonical Facebook ID. Only the current account's
      // own legacy UUID can be migrated; never guess another account's state.
      let raw = secureGetStrict(this.stateKey);
      let migrateLegacy = false;
      if (!raw && this.legacyStateKey !== this.stateKey) {
        raw = secureGetStrict(this.legacyStateKey);
        migrateLegacy = !!raw;
      }
      if (!raw) return undefined;

      // Validate size
      if (raw.length > MAX_STATE_SIZE) {
        // Never replace an existing encrypted identity with a new device
        // just because secure state cannot be read. Preserve it for recovery.
        throw new Error(`E2EE state exceeds allowed size (${raw.length} > ${MAX_STATE_SIZE})`);
      }

      // Validate it's valid JSON (basic check)
      try {
        JSON.parse(raw);
      } catch {
        throw new Error('Encrypted E2EE state is malformed; original state preserved');
      }

      // Copy only after full validation and OS encryption succeeds. Do NOT
      // delete the old UUID key: recovery/rollback must remain possible.
      if (migrateLegacy) {
        secureSetRequired(this.stateKey, raw);
        Logger.log(`[E2EEStateStore:${this.accountId}] Migrated existing encrypted device state to stable Facebook identity`);
      }
      const summary = getE2EEStateCounts(raw);
      Logger.log(`[E2EEStateStore:${this.accountId}] Loaded state (${raw.length} bytes; sessions=${summary.sessions}, preKeys=${summary.preKeys}, identities=${summary.identities}, senderKeys=${summary.senderKeys})`);
      return raw;
    } catch (err: any) {
      Logger.error(`[E2EEStateStore:${this.accountId}] Load failed; preserving existing E2EE device state: ${err.message}`);
      throw err;
    }
  }

  /**
   * Save serialized E2EE device state to secure storage.
   * Debounced — coalesces rapid updates (300ms window), only latest wins.
   */
  save(serializedState: string): void {
    if (!serializedState || serializedState.length > MAX_STATE_SIZE) {
      Logger.warn(`[E2EEStateStore:${this.accountId}] Save rejected: invalid size`);
      return;
    }

    this.pendingState = serializedState;
    const serial = ++this.writeSerial;

    // Debounce: clear previous timer, schedule new write
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
    }

    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      // Only write if this is still the latest snapshot
      if (serial !== this.writeSerial) return;
      this.flushWrite();
    }, 400);
  }

  /**
   * Force flush pending state immediately (called on disconnect/logout).
   */
  async flushPending(): Promise<boolean> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
    }
    return this.flushWrite();
  }

  /**
   * Clear E2EE device state from secure storage.
   * Called on logout/account removal.
   */
  async clear(): Promise<void> {
    try {
      if (this.writeTimer) {
        clearTimeout(this.writeTimer);
        this.writeTimer = null;
      }
      this.pendingState = null;
      secureDelete(this.stateKey);
      if (this.legacyStateKey !== this.stateKey) secureDelete(this.legacyStateKey);
      Logger.log(`[E2EEStateStore:${this.accountId}] Cleared state`);
    } catch (err: any) {
      Logger.warn(`[E2EEStateStore:${this.accountId}] Clear failed: ${err.message}`);
    }
  }

  static async clearForAccount(accountId: string, facebookId?: string): Promise<void> {
    const stableKey = e2eeStateKey(accountId, facebookId);
    secureDelete(stableKey);
    const legacyKey = e2eeStateKey(accountId);
    if (stableKey !== legacyKey) secureDelete(legacyKey);
  }

  private flushWrite(): boolean {
    if (this.pendingState === null) return true;
    const state = this.pendingState;
    try {
      secureSetRequired(this.stateKey, state);
      // Clear ONLY after safeStorage and the backing database confirmed success.
      // Otherwise losing the latest Signal ratchet on a temporary Keychain
      // failure prevents inbound decryption after the next app restart.
      if (this.pendingState === state) this.pendingState = null;
      Logger.log(`[E2EEStateStore:${this.accountId}] Saved state (${state.length} bytes)`);
      return true;
    } catch (err: any) {
      metricInc('fb_e2ee_state_save_failure', this.accountId);
      Logger.warn(`[E2EEStateStore:${this.accountId}] Write failed; retained pending E2EE state for retry: ${err?.name || 'Error'}`);
      // Keep the snapshot in memory and retry at a limited cadence. Do not
      // replace it with a new identity, persist plaintext or lose newer saves.
      if (this.pendingState !== null && !this.writeTimer) {
        this.writeTimer = setTimeout(() => {
          this.writeTimer = null;
          this.flushWrite();
        }, 5_000);
      }
      return false;
    }
  }
}

export default FacebookE2EEStateStore;
