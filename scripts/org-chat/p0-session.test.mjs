import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sealAccountSession, unsealAccountSession, requireOsEncryption, SESSION_PREFIX,
} from '../../src/services/secure/accountSessionVault.ts';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = rel => readFileSync(join(root, rel), 'utf8');
const storage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'keychain',
  encryptString: plain => Buffer.from('cipher:' + Buffer.from(plain).toString('base64')),
  decryptString: bytes => {
    const v = bytes.toString();
    if (!v.startsWith('cipher:')) throw new Error('invalid ciphertext');
    return Buffer.from(v.slice('cipher:'.length), 'base64').toString();
  },
};

test('OS-backed account sessions encrypt and decrypt across Zalo and Telegram formats', () => {
  const sessions = ['[{"name":"test-cookie"}]', '123456:TEST-BOT-TOKEN', Buffer.from('{"dc_id":2,"auth_key":"test"}').toString('base64')];
  for (const session of sessions) {
    const protectedValue = sealAccountSession(storage, session);
    assert.ok(protectedValue.startsWith(SESSION_PREFIX));
    assert.equal(protectedValue.includes(session), false);
    assert.equal(unsealAccountSession(storage, protectedValue), session);
    assert.equal(sealAccountSession(storage, protectedValue), protectedValue);
  }
});

test('legacy OS-encrypted sessions are preserved with an Org-Chat prefix', () => {
  const oldCiphertext = storage.encryptString('old-safeStorage-session').toString('base64');
  assert.equal(unsealAccountSession(storage, oldCiphertext), 'old-safeStorage-session');
  assert.equal(sealAccountSession(storage, oldCiphertext), SESSION_PREFIX + oldCiphertext);
});

test('plaintext legacy and corrupted ciphertext are never returned as a session', () => {
  for (const plain of ['[{"cookie":"raw"}]', '123456:PLAINTEXT', '%%%bad', '']) {
    if (!plain) assert.equal(unsealAccountSession(storage, plain), '');
    else assert.throws(() => unsealAccountSession(storage, plain));
  }
  assert.throws(() => unsealAccountSession(storage, SESSION_PREFIX + Buffer.from('invalid').toString('base64')));
});

test('OS encryption failure and Linux basic_text backend fail closed without storing sessions', () => {
  const noStorage = { ...storage, isEncryptionAvailable: () => false };
  const weakStorage = { ...storage, getSelectedStorageBackend: () => 'basic_text' };
  const failedEncrypt = { ...storage, encryptString: () => { throw new Error('failed'); } };
  const mismatch = { ...storage, decryptString: () => 'wrong' };
  for (const candidate of [noStorage, weakStorage, failedEncrypt, mismatch]) {
    assert.throws(() => sealAccountSession(candidate, 'private-session'));
  }
  assert.throws(() => unsealAccountSession(noStorage, sealAccountSession(storage, 'private-session')));
  assert.throws(() => requireOsEncryption(weakStorage));
});

test('all credential services disallow plaintext fallback and raw account session bypass', () => {
  const settings = source('src/services/secure/SecureSettingsService.ts');
  const db = source('src/services/database/DatabaseService.ts');
  const main = source('electron/main.ts');
  const fb = source('src/services/facebook/FacebookService.ts');
  const ai = source('src/services/ai/AIAssistantService.ts');
  const secretBox = source('src/services/api/auth/secretBox.ts');
  assert.match(settings, /secureSetRequired\(key, value\)/);
  assert.match(settings, /Legacy plaintext setting blocked/);
  assert.match(db, /return sealAccountSession\(safeStorage, value\)/);
  assert.match(db, /return unsealAccountSession\(safeStorage, encrypted\)/);
  assert.match(main, /return DatabaseService\.getInstance\(\)\.decryptCookies\(encrypted\)/);
  assert.doesNotMatch(fb, /if \(acc\?\.cookie_encrypted\) instanceCookie = acc\.cookie_encrypted/);
  assert.match(db, /if \(\(acc as any\)\.channel === 'facebook'\) return \{ \.\.\.acc, cookies: '' \}/);
  assert.doesNotMatch(db, /UPDATE accounts SET cookies = '' WHERE zalo_id/);
  assert.doesNotMatch(ai, /return key;\s*\}/);
  assert.doesNotMatch(secretBox, /return 'plain:' \+ secret/);
  assert.doesNotMatch(secretBox, /return stored\.slice\(6\)/);
});
