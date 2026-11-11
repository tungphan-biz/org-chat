import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { WebhookRateLimiter } from '../../src/services/workflow/webhookRateLimit.ts';

test('webhook limiter rejects abusive requests per socket address and resets by time window', () => {
  const lim = new WebhookRateLimiter(2, 20, 1_000, 5);
  assert.equal(lim.allow('127.0.0.1', 10_000), true);
  assert.equal(lim.allow('127.0.0.1', 10_010), true);
  assert.equal(lim.allow('127.0.0.1', 10_020), false);
  assert.equal(lim.allow('192.0.2.1', 10_030), true);
  assert.equal(lim.allow('127.0.0.1', 11_010), true);
});

test('global webhook cap prevents bypass by distributing requests among many clients', () => {
  const lim = new WebhookRateLimiter(5, 3, 1_000, 2);
  assert.equal(lim.allow('client-a', 1_000), true);
  assert.equal(lim.allow('client-b', 1_000), true);
  assert.equal(lim.allow('client-c', 1_000), true);
  assert.equal(lim.allow('client-d', 1_000), false);
  assert.equal(lim.allow('client-d', 2_000), true);
});

test('gateway uses peer address, limits requests and does not enable wildcard CORS', () => {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const source = readFileSync(join(root, 'src/services/workflow/WebhookGatewayService.ts'), 'utf8');
  assert.match(source, /!this\.rateLimiter\.allow\(remoteIp\)/);
  assert.match(source, /this\.json\(res, 429,/);
  assert.match(source, /receivedBytes > MAX_WORKFLOW_WEBHOOK_BYTES/);
  assert.doesNotMatch(source, /Access-Control-Allow-Origin', '\*'/);
});
