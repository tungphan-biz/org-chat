/**
 * Operator-controlled auto-reply policy for OrgVN/MCP Agents.
 * Default is ON for backward compatibility. Policy is persisted in the
 * owner workspace DB, not in renderer localStorage.
 */
import DatabaseService from '../database/DatabaseService';

const PREFIX = 'orgchat_agent_auto_reply_v1:';

export function agentReplyPolicyKey(accountId: string, threadId: string): string {
  const account = String(accountId ?? '').trim();
  const thread = String(threadId ?? '').trim();
  if (!account || !thread || account.length > 200 || thread.length > 200) {
    throw new Error('Thiếu hoặc sai ID tài khoản/hội thoại');
  }
  return PREFIX + encodeURIComponent(account) + ':' + encodeURIComponent(thread);
}

export interface AgentReplyPolicy {
  enabled: boolean;
  /** Last activation. Older queued events and in-flight tasks must not replay. */
  enabledSinceMs: number;
}

export function getAgentReplyPolicy(accountId: string, threadId: string): AgentReplyPolicy {
  const key = agentReplyPolicyKey(accountId, threadId);
  const raw = DatabaseService.getInstance().getSetting(key);
  // Backward compatible with existing 0/1 records; absent means enabled.
  if (raw === '0') return { enabled: false, enabledSinceMs: 0 };
  if (!raw || raw === '1') return { enabled: true, enabledSinceMs: 0 };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('Dữ liệu chế độ Agent không hợp lệ'); }
  if (!value || typeof value !== 'object') throw new Error('Dữ liệu chế độ Agent không hợp lệ');
  const record = value as { enabled?: unknown; enabledSinceMs?: unknown };
  if (typeof record.enabled !== 'boolean' ||
      typeof record.enabledSinceMs !== 'number' || !Number.isSafeInteger(record.enabledSinceMs) ||
      record.enabledSinceMs < 0) throw new Error('Dữ liệu chế độ Agent không hợp lệ');
  return { enabled: record.enabled, enabledSinceMs: record.enabled ? record.enabledSinceMs : 0 };
}

export function getAgentAutoReplyEnabled(accountId: string, threadId: string): boolean {
  return getAgentReplyPolicy(accountId, threadId).enabled;
}

export function setAgentAutoReplyEnabled(accountId: string, threadId: string, enabled: boolean): boolean {
  if (typeof enabled !== 'boolean') throw new Error('Giá trị bật/tắt Agent phải là boolean');
  const key = agentReplyPolicyKey(accountId, threadId);
  const db = DatabaseService.getInstance();
  const old = getAgentReplyPolicy(accountId, threadId);
  // Re-tapping an already selected mode does not reset the activation watermark.
  if (old.enabled === enabled && db.getSetting(key)) return enabled;
  const value = JSON.stringify({ enabled, enabledSinceMs: enabled ? Date.now() : 0 });
  db.setSetting(key, value);
  if (db.getSetting(key) !== value) throw new Error('Không lưu được chế độ Agent vào cơ sở dữ liệu');
  return enabled;
}
