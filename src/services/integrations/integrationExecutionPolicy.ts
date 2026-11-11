/**
 * Fail-closed execution policy for optional Org-Chat integrations.
 * The database config is authoritative, not an existing adapter instance.
 */
export function requireEnabledIntegration<T extends { id: string; enabled: boolean }>(
  config: T | null | undefined,
  id: string,
): T {
  if (!config) throw new Error('Integration không tồn tại');
  if (!config.enabled) throw new Error('Integration đang tắt; không cho phép thực thi');
  if (config.id !== id) throw new Error('Integration ID không khớp');
  return config;
}
