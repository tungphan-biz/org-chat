import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { protectCredentials, restoreCredentials } from '../../src/services/integrations/credentialVault.ts';
import { verifyCassoWebhook, verifySePayWebhook } from '../../src/services/integrations/paymentWebhook.ts';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = path => readFileSync(join(root, path), 'utf8');

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from('sealed:' + Buffer.from(value).toString('base64')),
  decryptString: value => {
    const text = value.toString();
    if (!text.startsWith('sealed:')) throw new Error('invalid ciphertext');
    return Buffer.from(text.slice(7), 'base64').toString();
  },
};

test('integration credentials only persist through OS encryption; legacy encrypted blobs still open', () => {
  const creds = { apiKey: 'test-secret-do-not-persist-as-text' };
  const sealed = protectCredentials(storage, creds);
  assert.match(sealed, /^safe:v1:/);
  assert.equal(sealed.includes(creds.apiKey), false);
  assert.deepEqual(restoreCredentials(storage, sealed), creds);
  assert.deepEqual(restoreCredentials(storage, sealed.slice('safe:v1:'.length)), creds);
  assert.deepEqual(restoreCredentials(storage, '{}'), {});
});

test('credentials fail closed when encryption fails or legacy plaintext is encountered', () => {
  const noEncryption = { ...storage, isEncryptionAvailable: () => false };
  const brokenEncryption = { ...storage, encryptString: () => { throw Error('unavailable'); } };
  assert.throws(() => protectCredentials(noEncryption, { apiKey: 'secret' }), /từ chối/);
  assert.throws(() => protectCredentials(brokenEncryption, { apiKey: 'secret' }), /từ chối/);
  assert.throws(() => restoreCredentials(noEncryption, protectCredentials(storage, { apiKey: 'secret' })), /từ chối/);
  assert.throws(() => restoreCredentials(storage, '{"apiKey":"legacy-secret"}'), /chưa mã hóa/);
  assert.throws(() => restoreCredentials(storage, 'not-base64'), /không hợp lệ/);
});

const request = { headers: {}, rawBody: Buffer.from('{}'), body: {}, now: Date.now() };
test('unconfigured or unsigned payment webhooks are never authenticated', () => {
  assert.deepEqual(verifyCassoWebhook(request, '').ok, false);
  assert.equal(verifyCassoWebhook(request, '').reason, 'no_secret');
  assert.equal(verifySePayWebhook(request, '').reason, 'no_secret');
  assert.equal(verifyCassoWebhook(request, 'key').ok, false);
  assert.equal(verifySePayWebhook(request, 'key').ok, false);
  assert.equal(verifyCassoWebhook({ ...request, headers: { 'secure-token': 'key' } }, 'key').ok, true);
  assert.equal(verifySePayWebhook({ ...request, headers: { authorization: 'Apikey key' } }, 'key').ok, true);
});

test('sensitive logging and unverified-payment regression guards remain in source', () => {
  const main = source('electron/main.ts');
  const zalo = source('src/utils/zalo/ZaloLoginHelper.ts');
  const app = source('src/ui/App.tsx');
  const integration = source('src/services/integrations/IntegrationRegistry.ts');
  const engine = source('src/services/workflow/WorkflowEngineService.ts');
  assert.doesNotMatch(main, /decryptedCookies\.(?:slice|substring)\(/);
  assert.doesNotMatch(zalo, /prefix="\$\{prefix\}"/);
  assert.doesNotMatch(app, /(?:ws|activeWs)\.token\.slice\(/);
  assert.match(integration, /auth\.method === 'none'/);
  assert.match(engine, /triggerNode\.type === 'trigger\.payment'[\s\S]{0,120}data\?\.verified !== true/);
});


test('upstream update and release paths stay disabled', () => {
  const updateUi = source('src/ui/components/common/notifications/UpdateNotification.tsx');
  assert.doesNotMatch(updateUi, /babyvibe|deplao-builder|api\.github\.com/);
  for (const workflow of ['build-all.yml', 'build-macos.yml', 'build-windows.yml', 'build-ubuntu.yml']) {
    const text = source('.github/workflows/' + workflow);
    assert.doesNotMatch(text, /repository: babyvibe\/deplao-builder/);
    assert.doesNotMatch(text, /sudo pkill -9 XProtect/);
    assert.match(text, /if: \$\{\{ false \}\}/);
  }
});

test('workflow gateway has a bounded body and no webhook tokens are logged', () => {
  const gateway = source('src/services/workflow/WebhookGatewayService.ts');
  const engine = source('src/services/workflow/WorkflowEngineService.ts');
  const relay = source('src/services/http/HttpRelayService.ts');
  assert.match(gateway, /MAX_WORKFLOW_WEBHOOK_BYTES = 256 \* 1024/);
  assert.match(gateway, /receivedBytes > MAX_WORKFLOW_WEBHOOK_BYTES/);
  assert.doesNotMatch(engine, /Webhook token not found: ' \+ token/);
  assert.doesNotMatch(relay, /startTunnel\(\{ auto: true \}\)/);
});
