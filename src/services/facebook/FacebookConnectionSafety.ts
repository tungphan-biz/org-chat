/**
 * Per-account Facebook connection circuit breaker.
 *
 * A user disconnect or a Meta security/rate-limit response must win over
 * startup timers, mailbox refresh, Agent/API calls and in-flight connections.
 * Only an explicit local UI reconnect may clear a manual/retry pause.
 *
 * Never persist cookies, session tokens, customer data or raw Meta responses.
 */
import DatabaseService from '../database/DatabaseService';
import Logger from '../../utils/Logger';

export type FacebookStopReason = 'manual' | 'retry_exhausted' | 'rate_limited' | 'checkpoint' | 'auth_rejected';
type RetryLane = 'mqtt' | 'startup';

const RETRY_CAP: Record<RetryLane, number> = { mqtt: 8, startup: 4 };

export class FacebookConnectionSafety {
  private static cached = new Map<string, FacebookStopReason | null>();
  private static generations = new Map<string, number>();
  private static attempts = new Map<string, number>();

  static reason(accountId: string): FacebookStopReason | null {
    if (this.cached.has(accountId)) return this.cached.get(accountId) || null;
    const row = DatabaseService.getInstance().queryOne<{ reason?: FacebookStopReason }>(
      'SELECT reason FROM fb_connection_safety WHERE account_id = ?', [accountId],
    );
    const reason = row?.reason || null;
    this.cached.set(accountId, reason);
    return reason;
  }

  static assertAllowed(accountId: string): void {
    const reason = this.reason(accountId);
    if (reason) throw new Error(`Facebook connection paused: ${reason}`);
  }

  static generation(accountId: string): number {
    return this.generations.get(accountId) || 0;
  }

  static isCurrent(accountId: string, generation: number): boolean {
    return this.generation(accountId) === generation && !this.reason(accountId);
  }

  static stop(accountId: string, reason: FacebookStopReason): void {
    DatabaseService.getInstance().run(
      `INSERT INTO fb_connection_safety (account_id, reason, updated_at)
       VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET
       reason = excluded.reason, updated_at = excluded.updated_at`,
      [accountId, reason, Date.now()],
    );
    this.cached.set(accountId, reason);
    this.generations.set(accountId, this.generation(accountId) + 1);
    Logger.warn(`[FacebookSafety] Connection paused: ${reason} (account=${accountId.slice(0, 8)})`);
  }

  /** Only the local dashboard user may resume a manual/retry pause. */
  static resumeFromDashboard(accountId: string): void {
    const reason = this.reason(accountId);
    if (reason && reason !== 'manual' && reason !== 'retry_exhausted') {
      throw new Error(`Facebook connection blocked (${reason}); resolve the Facebook restriction and reauthenticate explicitly.`);
    }
    this.clear(accountId);
  }

  /** A validated, explicitly supplied replacement credential is a new user authorization. */
  static clearAfterReauthentication(accountId: string): void {
    this.clear(accountId);
  }

  private static clear(accountId: string): void {
    DatabaseService.getInstance().run('DELETE FROM fb_connection_safety WHERE account_id = ?', [accountId]);
    this.cached.set(accountId, null);
    this.generations.set(accountId, this.generation(accountId) + 1);
    this.attempts.delete(`${accountId}:mqtt`);
    this.attempts.delete(`${accountId}:startup`);
  }

  /** Security responses are not connectivity glitches. Do not retry them. */
  static stopForError(accountId: string, error: unknown): boolean {
    const message = String((error as Error)?.message || error || '');
    let reason: FacebookStopReason | null = null;
    if (/\b(?:429|too many requests|rate.?limit(?:ed)?)\b/i.test(message)) reason = 'rate_limited';
    else if (/checkpoint|security check|confirm your identity|account (?:is )?(?:locked|suspended|restricted|disabled)|temporarily blocked|1357001|1357004|1390008/i.test(message)) reason = 'checkpoint';
    else if (/login_required|session expired|invalid cookies?|authentication required|not logged in/i.test(message) ||
      (/\b(?:401|unauthori[sz]ed)\b/i.test(message) && /\b(?:HTTP|status|auth|cookie|session)\b/i.test(message))) {
      reason = 'auth_rejected';
    }
    if (!reason) return false;
    this.stop(accountId, reason);
    return true;
  }

  /** Count failed reconnections, not the initial login. Reset only after a real sync acknowledgement. */
  static takeRetry(accountId: string, lane: RetryLane): boolean {
    if (this.reason(accountId)) return false;
    const key = `${accountId}:${lane}`;
    const next = (this.attempts.get(key) || 0) + 1;
    if (next > RETRY_CAP[lane]) {
      this.stop(accountId, 'retry_exhausted');
      return false;
    }
    this.attempts.set(key, next);
    return true;
  }

  static resetRetry(accountId: string, lane: RetryLane): void {
    this.attempts.delete(`${accountId}:${lane}`);
  }
}
