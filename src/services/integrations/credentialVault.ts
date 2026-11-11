/**
 * Org-Chat credential storage: fail closed if Electron's OS-backed safeStorage
 * cannot encrypt/decrypt. Never persist integration secrets as JSON plaintext.
 *
 * Previously stored unencrypted JSON is deliberately left untouched and rejected
 * until a separate, backed-up migration is performed.
 */
export interface CredentialStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
  getSelectedStorageBackend?(): string;
}

const PREFIX = 'safe:v1:';
const unavailable = () => new Error('Không thể truy cập kho mã hóa hệ điều hành. Org-Chat từ chối lưu hoặc đọc credential.');

function requireSecureBackend(storage: CredentialStorage): void {
  try {
    if (storage.isEncryptionAvailable() && storage.getSelectedStorageBackend?.() !== 'basic_text') return;
  } catch { /* deny if keychain is unavailable */ }
  throw unavailable();
}

export function protectCredentials(storage: CredentialStorage, creds: Record<string, string>): string {
  requireSecureBackend(storage);
  try {
    return PREFIX + storage.encryptString(JSON.stringify(creds)).toString('base64');
  } catch {
    throw unavailable();
  }
}

export function restoreCredentials(storage: CredentialStorage, raw: string | null | undefined): Record<string, string> {
  const value = String(raw || '').trim();
  // Existing integrations with no secrets use an empty object; no secret is exposed.
  if (!value || value === '{}') return {};
  if (value.startsWith('{') || value.startsWith('[')) {
    throw new Error('Credential cũ chưa mã hóa. Cần sao lưu và chuyển đổi an toàn trước khi bật tích hợp.');
  }
  requireSecureBackend(storage);
  const encoded = value.startsWith(PREFIX) ? value.slice(PREFIX.length) : value;
  // Support legacy *encrypted* safeStorage base64 without our new version prefix.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error('Định dạng credential mã hóa không hợp lệ.');
  }
  try {
    const result: unknown = JSON.parse(storage.decryptString(Buffer.from(encoded, 'base64')));
    if (!result || Array.isArray(result) || typeof result !== 'object'
      || Object.values(result).some(v => typeof v !== 'string')) {
      throw new Error('Invalid credential map');
    }
    return result as Record<string, string>;
  } catch {
    throw new Error('Không thể giải mã credential. Không sử dụng dữ liệu chưa xác minh.');
  }
}
