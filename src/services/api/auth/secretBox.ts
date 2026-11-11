/**
 * OS-backed secret storage for webhook, plugin and tunnel credentials.
 * Never write "plain:" (legacy) or unencrypted values to SQLite.
 */
import { requireOsEncryption } from '../../secure/accountSessionVault';

function getStorage(): typeof import('electron').safeStorage {
    const { safeStorage } = require('electron') as typeof import('electron');
    requireOsEncryption(safeStorage);
    return safeStorage;
}

export function encryptSecret(secret: string): string {
    if (!secret) return '';
    const storage = getStorage();
    try {
        const ciphertext = storage.encryptString(secret).toString('base64');
        if (storage.decryptString(Buffer.from(ciphertext, 'base64')) !== secret) {
            throw new Error('Keychain roundtrip mismatch');
        }
        return 'enc:' + ciphertext;
    } catch {
        throw new Error('Không thể mã hóa secret bằng kho hệ điều hành; không lưu plaintext.');
    }
}

/** Returns an empty value for legacy plaintext, unavailable or corrupt ciphertext. */
export function decryptSecret(stored: string): string {
    if (!stored || !stored.startsWith('enc:')) return '';
    try {
        return getStorage().decryptString(Buffer.from(stored.slice(4), 'base64'));
    } catch {
        return '';
    }
}

/** Legacy "plain:" values are intentionally not considered protected. */
export function isEncryptedValue(v: unknown): boolean {
    return typeof v === 'string' && v.startsWith('enc:');
}
