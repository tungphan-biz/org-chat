/**
 * SecureSettingsService.ts
 * Wrapper quanh electron.safeStorage để mã hóa data nhạy cảm trong SQLite.
 * Data được mã hóa bởi OS (Windows Credential Manager / macOS Keychain).
 * Chỉ app này trên đúng máy này mới giải mã được.
 */
import { safeStorage } from 'electron';
import DatabaseService from '../database/DatabaseService';
import Logger from '../../utils/Logger';
import { requireOsEncryption } from './accountSessionVault';

const ENC_PREFIX = 'enc:';

/**
 * Lưu value được mã hóa bởi safeStorage vào SQLite settings.
 */
export function secureSet(key: string, value: string): void {
    // There is no permitted plaintext fallback for Facebook cookies or other secrets.
    secureSetRequired(key, value);
}

/**
 * Đọc và giải mã value từ SQLite settings.
 * Trả về null nếu không tồn tại hoặc không giải mã được.
 */
export function secureGet(key: string): string | null {
    const raw = DatabaseService.getInstance().getSetting(key);
    if (!raw) return null;

    if (raw.startsWith(ENC_PREFIX)) {
        try {
            requireOsEncryption(safeStorage);
            const buf = Buffer.from(raw.slice(ENC_PREFIX.length), 'base64');
            return safeStorage.decryptString(buf);
        } catch {
            Logger.warn('[SecureSettings] Secure setting unavailable; no plaintext fallback');
            return null;
        }
    }

    // Leave legacy plaintext untouched until a separately backed-up migration.
    Logger.warn('[SecureSettings] Legacy plaintext setting blocked; migrate before use');
    return null;
}

/**
 * Strict read for persisted E2EE identity. Missing key is the only case where
 * a new device may be bootstrapped; any existing but unreadable key must fail
 * closed so Signal identity and encrypted history are never overwritten.
 */
export function secureGetStrict(key: string): string | null {
    const raw = DatabaseService.getInstance().getSetting(key);
    if (!raw) return null;
    if (!raw.startsWith(ENC_PREFIX)) {
        throw new Error('[SecureSettings] Existing secure setting has unsupported format; preserved');
    }
    try {
        requireOsEncryption(safeStorage);
        return safeStorage.decryptString(Buffer.from(raw.slice(ENC_PREFIX.length), 'base64'));
    } catch {
        throw new Error('[SecureSettings] Existing encrypted setting cannot be decrypted; preserved');
    }
}

/**
 * Xóa secure setting.
 */
export function secureDelete(key: string): void {
    DatabaseService.getInstance().setSetting(key, '');
}

/**
 * Lưu value với encryption bắt buộc. KHÔNG fallback plaintext.
 * Dùng cho E2EE device state — nếu safeStorage unavailable → throw error.
 * Caller phải xử lý và degrade service (không lưu state).
 */
export function secureSetRequired(key: string, value: string): void {
    if (!value && value !== '') {
        DatabaseService.getInstance().setSetting(key, '');
        return;
    }
    requireOsEncryption(safeStorage);
    try {
        const encrypted = safeStorage.encryptString(value).toString('base64');
        if (safeStorage.decryptString(Buffer.from(encrypted, 'base64')) !== value) {
            throw new Error('Keychain roundtrip mismatch');
        }
        DatabaseService.getInstance().setSetting(key, `${ENC_PREFIX}${encrypted}`);
    } catch {
        throw new Error('[SecureSettings] Encryption failed; no secret was written');
    }
}


