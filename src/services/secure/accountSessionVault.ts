/**
 * Org-Chat account session protection.
 *
 * New Zalo/Facebook/Telegram sessions must be stored with OS-backed safeStorage.
 * Unversioned safeStorage ciphertext from the original app stays readable.
 * Old plaintext sessions are only encrypted on the database's existing
 * migration pass; if a session cannot be decrypted, callers must not treat
 * its database bytes as an authenticated session.
 */
export interface OsSecretStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
  getSelectedStorageBackend?(): string;
}

export const SESSION_PREFIX = 'orgchat:s1:';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function requireOsEncryption(storage: OsSecretStorage): void {
  try {
    if (storage.isEncryptionAvailable() && storage.getSelectedStorageBackend?.() !== 'basic_text') return;
  } catch {
    // Treat keychain errors as encryption unavailable.
  }
  throw new Error('Kho mã hóa hệ điều hành không khả dụng; Org-Chat từ chối sử dụng credential.');
}

export function unsealAccountSession(storage: OsSecretStorage, stored: string | null | undefined): string {
  const value = String(stored ?? '');
  if (!value) return '';
  requireOsEncryption(storage);
  const encoded = value.startsWith(SESSION_PREFIX) ? value.slice(SESSION_PREFIX.length) : value;
  if (!encoded || !BASE64.test(encoded)) {
    throw new Error('Phiên đăng nhập chưa mã hóa hoặc không đúng định dạng; cần chuyển đổi an toàn.');
  }
  try {
    return storage.decryptString(Buffer.from(encoded, 'base64'));
  } catch {
    throw new Error('Không thể giải mã phiên đăng nhập; không sử dụng phiên dạng plaintext.');
  }
}

export function sealAccountSession(storage: OsSecretStorage, session: string | null | undefined): string {
  const value = String(session ?? '');
  if (!value) return '';
  requireOsEncryption(storage);

  if (value.startsWith(SESSION_PREFIX)) {
    // Do not double-encrypt a valid Org-Chat ciphertext.
    unsealAccountSession(storage, value);
    return value;
  }
  if (BASE64.test(value)) {
    try {
      // Legacy encrypted safeStorage value, without the Org-Chat prefix.
      unsealAccountSession(storage, value);
      return SESSION_PREFIX + value;
    } catch {
      // Legacy plain base64 GramJS sessions are encrypted below.
    }
  }
  try {
    const cipher = storage.encryptString(value).toString('base64');
    // Ensure a failed or incompatible keychain never corrupts the only copy.
    if (storage.decryptString(Buffer.from(cipher, 'base64')) !== value) {
      throw new Error('Keychain roundtrip mismatch');
    }
    return SESSION_PREFIX + cipher;
  } catch {
    throw new Error('Không thể mã hóa phiên đăng nhập; dữ liệu cũ được giữ nguyên.');
  }
}
