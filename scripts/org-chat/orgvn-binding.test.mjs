import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { makeBotBinding, makeSharedBinding } from './orgvn-binding.mjs';
import { requestOrgChat } from './orgvn-mcp.mjs';

const mockKey = 'dpk_' + 'B'.repeat(43);
const env = { ORG_CHAT_API_KEY: mockKey, ORG_CHAT_ALLOWED_ACCOUNTS: 'zalo:100,telegram:200' };

test('owner picks the Bot, accounts and tools; generated OpenMausBot config is disabled and secret-free', () => {
  const config = makeBotBinding({
    botId: 'my_care_agent', accountIds: ['zalo:100'], toolNames: ['orgchat_status', 'orgchat_list_messages'],
    port: 9910, executable: '/usr/local/bin/node',
  });
  const [name, entry] = Object.entries(config.mcpServers)[0];
  assert.match(name, /^orgchat_[a-z0-9_-]{1,14}_[a-f0-9]{8}$/);
  assert.ok(name.length <= 32);
  assert.equal(entry.bot, 'my_care_agent');
  assert.equal(entry.enabled, false);
  assert.equal(entry.type, 'stdio');
  assert.deepEqual(entry.env, {
    ORG_CHAT_API_BASE_URL: 'http://127.0.0.1:9910/api/v1',
    ORG_CHAT_ALLOWED_ACCOUNTS: 'zalo:100',
    ORG_CHAT_ALLOWED_TOOLS: 'orgchat_status,orgchat_list_messages',
  });
  assert.ok(entry.args[0].endsWith('/scripts/org-chat/orgvn-mcp.mjs'));
  assert.ok(!JSON.stringify(config).includes('ORG_CHAT_API_KEY'));
  assert.ok(!JSON.stringify(config).includes(mockKey));
});

test('shared OrgVN connector has no Bot ID, one account allowlist, and assignment-only access', () => {
  const config = makeSharedBinding({
    accountIds: ['zalo:100'], toolNames: ['orgchat_status', 'orgchat_list_labels', 'orgchat_list_messages'],
    executable: '/usr/local/bin/node',
  });
  assert.deepEqual(Object.keys(config.mcpServers), ['orgchat_shared']);
  const entry = config.mcpServers.orgchat_shared;
  assert.equal(entry.assignedOnly, true);
  assert.equal(entry.enabled, false);
  assert.equal(entry.bot, undefined);
  assert.equal(entry.env.ORG_CHAT_ALLOWED_ACCOUNTS, 'zalo:100');
  assert.equal(entry.env.ORG_CHAT_ALLOWED_TOOLS, 'orgchat_status,orgchat_list_labels,orgchat_list_messages');
  assert.equal(entry.env.ORG_CHAT_ENABLE_WRITES, undefined);
  assert.equal(entry.env.ORG_CHAT_ENABLE_SEND, undefined);
  assert.ok(!JSON.stringify(config).includes('ORG_CHAT_API_KEY'));
  assert.ok(!JSON.stringify(config).includes(mockKey));
});

test('shared connector refuses unknown tools, no accounts, and implicit send permission', () => {
  assert.throws(() => makeSharedBinding({ accountIds: [], toolNames: ['orgchat_status'] }), /tài khoản/);
  assert.throws(() => makeSharedBinding({ accountIds: ['zalo:100'], toolNames: ['orgchat_send_text'] }), /allow-writes/);
  assert.throws(() => makeSharedBinding({
    accountIds: ['zalo:100'], toolNames: ['orgchat_send_text'], allowWrites: true,
  }), /allow-send/);
  assert.throws(() => makeSharedBinding({ accountIds: ['zalo:100'], toolNames: ['bad-tool'] }), /Công cụ/);
});

test('no Bot or account or tool is ever assigned by default', () => {
  for (const values of [
    { botId: '', accountIds: ['zalo:100'], toolNames: ['orgchat_status'] },
    { botId: 'everyone!', accountIds: ['zalo:100'], toolNames: ['orgchat_status'] },
    { botId: 'agent1', accountIds: [], toolNames: ['orgchat_status'] },
    { botId: 'agent1', accountIds: ['../other'], toolNames: ['orgchat_status'] },
    { botId: 'agent1', accountIds: ['zalo:100'], toolNames: [] },
    { botId: 'agent1', accountIds: ['zalo:100'], toolNames: ['orgchat_send_text'] },
    { botId: 'agent1', accountIds: ['zalo:100'], toolNames: ['orgchat_add_crm_note'] },
    { botId: 'agent1', accountIds: ['zalo:100'], toolNames: ['orgchat_save_draft'] },
    { botId: 'agent1', accountIds: ['zalo:100'], toolNames: ['bad-tool'] },
  ]) assert.throws(() => makeBotBinding(values));
});

test('owner may explicitly prepare write/send tools, but the server remains disabled and has no key', () => {
  assert.throws(() => makeBotBinding({ botId: 'agentA', accountIds: ['zalo:100'],
    toolNames: ['orgchat_send_text'], allowWrites: true }), /allow-send/);
  assert.throws(() => makeBotBinding({ botId: 'agentA', accountIds: ['zalo:100'],
    toolNames: ['orgchat_send_text'], allowSend: true }), /allow-writes/);
  const spec = makeBotBinding({ botId: 'agentA', accountIds: ['zalo:100'],
    toolNames: ['orgchat_send_text', 'orgchat_add_crm_note'], allowWrites: true, allowSend: true });
  const server = Object.values(spec.mcpServers)[0];
  assert.equal(server.enabled, false);
  assert.equal(server.bot, 'agentA');
  assert.equal(server.env.ORG_CHAT_ENABLE_WRITES, '1');
  assert.equal(server.env.ORG_CHAT_ENABLE_SEND, '1');
  assert.ok(!Object.hasOwn(server.env, 'ORG_CHAT_API_KEY'));
  const draftOnly = makeBotBinding({ botId: 'agentA', accountIds: ['zalo:100'],
    toolNames: ['orgchat_list_messages', 'orgchat_save_draft'], allowWrites: true });
  const draftServer = Object.values(draftOnly.mcpServers)[0];
  assert.equal(draftServer.enabled, false);
  assert.equal(draftServer.env.ORG_CHAT_ENABLE_WRITES, '1');
  assert.equal(draftServer.env.ORG_CHAT_ENABLE_SEND, undefined);
  assert.ok(!Object.hasOwn(draftServer.env, 'ORG_CHAT_API_KEY'));
});

test('MCP configs never collide for Bot IDs that share a prefix', () => {
  const config = id => Object.keys(makeBotBinding({
    botId: id, accountIds: ['zalo:100'], toolNames: ['orgchat_status'],
  }).mcpServers)[0];
  assert.notEqual(config('support-agent-0123456789'), config('support-agent-0123456788'));
});

test('CLI generates only inert config and rejects missing Bot argument without writing disk files', () => {
  const filename = new URL('./orgvn-binding.mjs', import.meta.url).pathname;
  const run = args => spawnSync(process.execPath, [filename, ...args], { encoding: 'utf8' });
  const noBot = run(['--accounts', 'zalo:100', '--tools', 'orgchat_status']);
  assert.equal(noBot.status, 2);
  assert.equal(noBot.stdout, '');
  const shared = run(['--shared', '--accounts', 'zalo:100', '--tools', 'orgchat_status,orgchat_list_messages']);
  assert.equal(shared.status, 0);
  const sharedSpec = JSON.parse(shared.stdout);
  assert.deepEqual(Object.keys(sharedSpec.mcpServers), ['orgchat_shared']);
  assert.equal(sharedSpec.mcpServers.orgchat_shared.assignedOnly, true);
  assert.equal(sharedSpec.mcpServers.orgchat_shared.bot, undefined);
  assert.equal(sharedSpec.mcpServers.orgchat_shared.enabled, false);
  assert.ok(!shared.stdout.includes('ORG_CHAT_API_KEY'));
  assert.equal(run(['--bot', 'agent1', '--shared', '--accounts', 'zalo:100', '--tools', 'orgchat_status']).status, 2);
  const ok = run(['--bot', 'agent1', '--accounts', 'zalo:100', '--tools', 'orgchat_status,orgchat_list_messages']);
  assert.equal(ok.status, 0);
  const spec = JSON.parse(ok.stdout);
  assert.equal(Object.values(spec.mcpServers)[0].bot, 'agent1');
  assert.equal(Object.values(spec.mcpServers)[0].enabled, false);
  assert.ok(!ok.stdout.includes('ORG_CHAT_API_KEY'));
  const send = run(['--bot', 'agent1', '--accounts', 'zalo:100', '--tools', 'orgchat_send_text', '--allow-writes', '--allow-send']);
  assert.equal(send.status, 0);
  assert.equal(Object.values(JSON.parse(send.stdout).mcpServers)[0].env.ORG_CHAT_ENABLE_SEND, '1');
  const denied = run(['--bot', 'agent1', '--accounts', 'zalo:100', '--tools', 'orgchat_send_text']);
  assert.equal(denied.status, 2);
  assert.equal(denied.stdout, '');
});

test('Workflow metadata is restricted to explicitly allowed account IDs and strips raw node secrets', async () => {
  const fetchMock = async () => new Response(JSON.stringify({ success: true, data: [
    { id: 'wf-ok', name: 'Allowed', account_ids: ['zalo:100'], nodes: [{ api_key: 'SECRET!'}], edges: [], enabled: true },
    { id: 'wf-global', name: 'Global', account_ids: [], nodes: [{ token: 'SECRET!'}] },
    { id: 'wf-mixed', name: 'Mixed', account_ids: ['zalo:100', 'other'], nodes: [{ cookie: 'SECRET!'}] },
    { id: 'wf-other', name: 'Outside', account_ids: ['other'], nodes: [{ cookie: 'SECRET!'}] },
  ] }));
  const result = await requestOrgChat('orgchat_list_workflows', {}, env, fetchMock);
  assert.deepEqual(result.data.map(x => x.id), ['wf-ok']);
  assert.equal(result.data[0].name, 'Allowed');
  assert.equal(result.data[0].nodes, undefined);
  assert.equal(result.data[0].edges, undefined);
  assert.doesNotMatch(JSON.stringify(result), /SECRET!/);
});

test('Workflow cannot be fetched when no account list is configured', async () => {
  let requests = 0;
  await assert.rejects(requestOrgChat('orgchat_list_workflows', {}, {
    ORG_CHAT_API_KEY: mockKey,
  }, async () => { requests++; throw Error('unexpected'); }), /danh sách tài khoản/);
  assert.equal(requests, 0);
});
