import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireEnabledIntegration } from '../../src/services/integrations/integrationExecutionPolicy.ts';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = file => readFileSync(join(root, file), 'utf8');

test('disabled, missing or mismatched integrations never pass the execution policy', () => {
  const valid = { id: 'test-1', enabled: true, credentials: { token: 'FAKE' } };
  assert.equal(requireEnabledIntegration(valid, 'test-1'), valid);
  assert.throws(() => requireEnabledIntegration({ ...valid, enabled: false }, 'test-1'), /đang tắt/);
  assert.throws(() => requireEnabledIntegration(null, 'test-1'), /không tồn tại/);
  assert.throws(() => requireEnabledIntegration(valid, 'test-2'), /không khớp/);
});

test('both registry action paths enforce persisted enabled status', () => {
  const registry = source('src/services/integrations/IntegrationRegistry.ts');
  assert.match(registry, /const cfg = requireEnabledIntegration\(this\.getConfigWithCredentials\(id\), id\)/);
  assert.match(registry, /if \(!cfg\?\.enabled\) continue;/);
  assert.match(registry, /if \(cfg\.enabled\) adapterInstances\.set\(id, adapter\)/);
  assert.doesNotMatch(registry, /if \(!cfg\) throw new Error\(`Integration \$\{id\} không tồn tại`\);\s*const fresh = createAdapter\(cfg\)/);
});

test('integration action endpoints require unrestricted account scope', () => {
  const routes = source('src/services/api/routes/integrations.ts');
  for (const channel of ['integration:execute', 'integration:executeByType']) {
    assert.match(routes, new RegExp('handler: async ctx => \\{\\s*requireUnrestricted\\(ctx\\);\\s*const res = await ctx\\.call\\(\'' + channel + '\''));
  }
  assert.match(routes, /function requireUnrestricted\(ctx: ApiContext\)/);
  assert.match(routes, /ctx\.principal\.accountIds !== null/);
});

test('integration IPC logs omit response objects and upstream error details', () => {
  const ipc = source('electron/ipc/integrations/integrationIpc.ts');
  assert.doesNotMatch(ipc, /\[IntegrationIpc\] execute(?:ByType)?.*JSON\.stringify\(data\)/);
  assert.doesNotMatch(ipc, /Logger\.(?:info|warn|error)\(\x60\[IntegrationIpc\] execute(?:ByType)?.*\$\{(?:nestedError|e\.message)\}/);
  assert.match(ipc, /execute completed \(payload omitted\)/);
  assert.match(ipc, /executeByType completed \(payload omitted\)/);
});
