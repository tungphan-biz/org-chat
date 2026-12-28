/**
 * FacebookConnectionManager.ts
 * Tương tự ConnectionManager.ts cho Zalo
 * Single Source of Truth cho tất cả Facebook connections
 */

import { FacebookService } from '../../services/facebook/FacebookService';
import { FacebookConnectionSafety } from '../../services/facebook/FacebookConnectionSafety';
import Logger from '../Logger';

class FacebookConnectionManager {
  private static connections = new Map<string, FacebookService>();
  private static pending = new Map<string, Promise<FacebookService>>();

  /**
   * Lấy hoặc tạo FacebookService instance
   * Nếu đã có instance với accountId này → trả về instance cũ
   */
  public static async getOrCreate(accountId: string, cookie: string, proxyId?: number | null): Promise<FacebookService> {
    FacebookConnectionSafety.assertAllowed(accountId);
    const generation = FacebookConnectionSafety.generation(accountId);
    const pending = this.pending.get(accountId);
    if (pending) return pending;

    const task = (async (): Promise<FacebookService> => {
      const existing = this.connections.get(accountId);
      if (existing) {
        if (proxyId !== undefined) existing.setProxy(proxyId);
        // A missing socket may be restored, but a user pause always wins.
        const ready = await existing.ensureConnected();
        if (!FacebookConnectionSafety.isCurrent(accountId, generation)) {
          throw new Error('Facebook connection was paused while reconnecting');
        }
        if (!ready) Logger.warn(`[FacebookConnectionManager] transport not ready for ${accountId}`);
        return existing;
      }

      const service = await FacebookService.getInstance(accountId, cookie, proxyId);
      if (!FacebookConnectionSafety.isCurrent(accountId, generation)) {
        await service.disconnect().catch(() => {});
        await FacebookService.removeInstance(accountId).catch(() => {});
        throw new Error('Facebook connection was paused while starting');
      }
      this.connections.set(accountId, service);
      return service;
    })().finally(() => {
      if (this.pending.get(accountId) === task) this.pending.delete(accountId);
    });
    this.pending.set(accountId, task);
    return task;
  }

  /**
   * Lấy existing instance (không tạo mới)
   */
  public static get(accountId: string): FacebookService | null {
    return this.connections.get(accountId) || null;
  }

  /**
   * Ngắt kết nối 1 account
   */
  public static async disconnect(accountId: string): Promise<void> {
    const service = this.connections.get(accountId);
    // Remove visibility before awaiting cleanup; no stale caller can reuse it.
    this.connections.delete(accountId);
    if (service) await service.disconnect();
    await FacebookService.removeInstance(accountId);
    // In-flight creation is checked against the safety generation before publish.
    Logger.log(`[FacebookConnectionManager] Disconnected: ${accountId}`);
  }

  /**
   * Ngắt tất cả connections
   */
  public static async disconnectAll(): Promise<void> {
    const ids = Array.from(this.connections.keys());
    await Promise.allSettled(ids.map(id => this.disconnect(id)));
    Logger.log(`[FacebookConnectionManager] All disconnected`);
  }

  /**
   * Lấy tất cả connected account IDs
   */
  public static getConnectedIds(): string[] {
    return Array.from(this.connections.entries())
      .filter(([, svc]) => svc.isConnected())
      .map(([id]) => id);
  }

  /**
   * Health check tất cả connections
   */
  public static async healthCheckAll(): Promise<Array<{
    accountId: string;
    alive: boolean;
    listenerConnected: boolean;
    reason?: string;
  }>> {
    const results = await Promise.allSettled(
      Array.from(this.connections.entries()).map(async ([id, svc]) => {
        const health = await svc.checkHealth();
        return { accountId: id, ...health };
      })
    );

    return results.map((r, i) => {
      const id = Array.from(this.connections.keys())[i];
      if (r.status === 'fulfilled') return r.value;
      return { accountId: id, alive: false, listenerConnected: false, reason: 'check_failed' };
    });
  }
}

export default FacebookConnectionManager;

