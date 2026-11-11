import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPrivacy } from './privacy-audit.mjs';
import { scanGroupViaBackend, submitSharedGroup, getSharedGroups } from '../../src/ui/lib/crm/backendService.ts';
import { API_SETTING_DEFAULTS } from '../../src/services/api/settings.ts';

test('Org-Chat removes original telemetry, updater and vendor credential transfer', () => {
  const audit = inspectPrivacy();
  assert.equal(audit.ok, true, JSON.stringify(audit.checks, null, 2));
});

test('Zalo cookie/IMEI and group metadata are never sent to third-party backend', async () => {
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error('Unexpected network call'); };
  try {
    const scan = await scanGroupViaBackend({
      pageId: 'private-account-123456', cookie: 'secret-cookie',
      imei: 'secret-imei', groupId: 'private-group-234567',
    });
    assert.equal(scan.success, false);
    assert.equal(scan.members.length, 0);
    assert.equal(JSON.stringify(scan).includes('secret-cookie'), false);
    const share = await submitSharedGroup({
      pageId: 'private-account-123456', groupId: 'private-group-234567',
      groupName: 'Confidential', groupAvatar: '', groupLink: '',
      memberCount: 15, categoryId: 1,
    });
    assert.equal(share.success, false);
    const listing = await getSharedGroups({ pageId: 'private-account-123456' });
    assert.equal(listing.success, false);
    assert.deepEqual(listing.items, []);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('API is disabled, local-only and rate-limited by default', () => {
  assert.equal(API_SETTING_DEFAULTS.api_enabled, '0');
  assert.equal(API_SETTING_DEFAULTS.api_server_autostart, '0');
  assert.equal(API_SETTING_DEFAULTS.api_bind_localhost_only, '1');
  assert.equal(API_SETTING_DEFAULTS.api_docs_public, '0');
  assert.equal(API_SETTING_DEFAULTS.api_trust_proxy_headers, '0');
  assert.ok(Number(API_SETTING_DEFAULTS.api_default_rate_limit) > 0);
});
