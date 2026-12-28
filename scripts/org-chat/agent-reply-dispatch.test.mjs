import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('Org-Chat exposes a read-only account-scoped policy to OrgVN', () => {
  const route = read('src/services/api/routes/chat.ts');
  assert.match(route, /path: '\/accounts\/:accountId\/conversations\/:threadId\/agent-reply', scope: 'chat:read'/);
  assert.match(route, /getAgentReplyPolicy\(acc\.id, ctx\.params\.threadId\)/);
});

test('incoming events carry Org-Chat policy and queued webhooks refresh it before delivery', () => {
  const normalized = read('src/services/api/events/normalize.ts');
  const outbound = read('src/services/api/events/WebhookOutboundService.ts');
  assert.match(normalized, /agent_auto_reply_enabled: agentAutoReplyEnabled/);
  assert.match(normalized, /getAgentAutoReplyEnabled\(accountId, message\.thread_id \|\| threadId\)/);
  assert.match(outbound, /if \(d\.event_type === 'message.received'\)/);
  assert.match(outbound, /getAgentReplyPolicy\(accountId, threadId\)/);
  assert.match(outbound, /event\.data\?\.agent_auto_reply_enabled === true/);
  assert.match(outbound, /createdAt >= policy\.enabledSinceMs/);
  assert.match(outbound, /agent_auto_reply_enabled: enabled/);
  assert.match(outbound, /this\.post\(d\.url, decryptSecret\(d\.secret\), d\.id, d\.event_type, payload,/);
});

test('final outgoing Agent send guard stays enabled', () => {
  const route = read('src/services/api/routes/chat.ts');
  assert.match(route, /AGENT_REPLY_DISABLED/);
  assert.match(route, /ensureAgentCanSend\(\)/);
});
