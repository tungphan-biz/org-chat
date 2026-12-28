import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { handleRpc, requestOrgChat, toolsFor, validateBaseUrl } from './orgvn-mcp.mjs';

const testKey = 'dpk_' + 'A'.repeat(43);
const baseEnv = { ORG_CHAT_API_KEY: testKey, ORG_CHAT_ALLOWED_ACCOUNTS: 'fb:123,1' };

test('default MCP tool list is read-only, requires no API call and never activates a Bot', async () => {
  const result = await handleRpc({ id: 1, method: 'tools/list' }, {});
  const names = result.result.tools.map(t => t.name);
  assert.ok(names.includes('orgchat_list_messages'));
  assert.ok(names.includes('orgchat_list_labels'));
  assert.ok(names.includes('orgchat_list_label_conversations'));
  assert.ok(names.includes('orgchat_poll_events'));
  assert.ok(names.includes('orgchat_list_workflows'));
  assert.ok(!names.includes('orgchat_send_text'));
  assert.ok(!names.includes('orgchat_save_draft'));
  assert.ok(!names.includes('orgchat_add_crm_note'));
  assert.ok(result.result.tools.every(t => t.annotations.readOnlyHint));
  assert.equal((await handleRpc({ id: 2, method: 'initialize' })).result.serverInfo.name, 'org-chat-orgvn-bridge');
});

test('owner-selected tool list and two explicit write gates never create implicit privileges', () => {
  const names = env => toolsFor(env).map(x => x.name);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_list_accounts' }), ['orgchat_list_accounts']);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_send_text', ORG_CHAT_ENABLE_WRITES: '1' }), []);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_send_text', ORG_CHAT_ENABLE_SEND: '1' }), []);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_add_crm_note', ORG_CHAT_ENABLE_WRITES: '1' }), ['orgchat_add_crm_note']);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_save_draft' }), []);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_save_draft', ORG_CHAT_ENABLE_WRITES: '1' }), ['orgchat_save_draft']);
  assert.deepEqual(names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_send_text', ORG_CHAT_ENABLE_WRITES: '1', ORG_CHAT_ENABLE_SEND: '1' }), ['orgchat_send_text']);
  assert.throws(() => names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_send_text,orgchat_send_text' }));
  assert.throws(() => names({ ORG_CHAT_ALLOWED_TOOLS: 'orgchat_anything' }));
});

test('loopback-only base URL validation forbids remote destinations and URL credentials', () => {
  assert.equal(validateBaseUrl('http://127.0.0.1:9910/api/v1'), 'http://127.0.0.1:9910/api/v1');
  for (const url of ['http://localhost:9910/api/v1', 'http://0.0.0.0:9910/api/v1',
    'http://192.168.1.1:9910/api/v1', 'https://127.0.0.1:9910/api/v1',
    'http://user:pass@127.0.0.1:9910/api/v1', 'http://127.0.0.1:9910/admin',
    'http://127.0.0.1:9910/api/v1?token=bad']) assert.throws(() => validateBaseUrl(url));
});

test('no API call when API key is absent, tool disabled, or path invalid', async () => {
  let calls = 0;
  const never = async () => { calls++; throw Error('unexpected'); };
  await assert.rejects(requestOrgChat('orgchat_status', {}, {}, never), /khóa/);
  await assert.rejects(requestOrgChat('orgchat_send_text', { account_id: '1', thread_id: '2', text: 'Hi' }, baseEnv, never), /chưa được/);
  await assert.rejects(requestOrgChat('orgchat_list_messages', { account_id: '../etc', thread_id: 'x' }, baseEnv, never), /account_id/);
  await assert.rejects(requestOrgChat('orgchat_list_conversations', { account_id: 'fb:123', limit: 999 }, baseEnv, never), /limit/);
  await assert.rejects(requestOrgChat('orgchat_list_labels', { account_id: 'not-allowed' }, baseEnv, never), /Tài khoản/);
  await assert.rejects(requestOrgChat('orgchat_list_label_conversations', { account_id: 'fb:123' }, baseEnv, never), /label_id/);
  await assert.rejects(requestOrgChat('orgchat_list_label_conversations', { account_id: 'fb:123', label_id: -1 }, baseEnv, never), /label_id/);
  await assert.rejects(requestOrgChat('orgchat_list_label_conversations', { account_id: 'fb:123', label_id: '1' }, baseEnv, never), /label_id/);
  await assert.rejects(requestOrgChat('orgchat_list_accounts', { extra: 1 }, baseEnv, never), /Tham số/);
  await assert.rejects(requestOrgChat('orgchat_list_messages', { account_id: 'not-allowed', thread_id: 'x' }, baseEnv, never), /Tài khoản/);
  await assert.rejects(requestOrgChat('orgchat_list_accounts', {}, { ORG_CHAT_API_KEY: testKey }, never), /danh sách tài khoản/);
  assert.equal(calls, 0);
});

test('reads route through scoped API key and localhost GET only, without secret in response', async t => {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, data: [{ id: 'synthetic' }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const env = { ...baseEnv, ORG_CHAT_API_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/api/v1' };
  await requestOrgChat('orgchat_status', {}, env);
  await requestOrgChat('orgchat_list_accounts', {}, env);
  await requestOrgChat('orgchat_list_labels', { account_id: 'fb:123' }, env);
  await requestOrgChat('orgchat_list_label_conversations', { account_id: 'fb:123', label_id: 1 }, env);
  await requestOrgChat('orgchat_list_conversations', { account_id: 'fb:123', limit: 3, offset: 4, unread_only: true }, env);
  await requestOrgChat('orgchat_list_messages', { account_id: 'fb:123', thread_id: 'thread:001', limit: 5 }, env);
  await requestOrgChat('orgchat_get_crm_contact', { account_id: 'fb:123', contact_id: 'u:456' }, env);
  await requestOrgChat('orgchat_poll_events', { since: 51, limit: 2 }, env);
  assert.deepEqual(requests.map(r => [r.method, r.url]), [
    ['GET', '/api/v1/me'],
    ['GET', '/api/v1/accounts'],
    ['GET', '/api/v1/accounts/fb%3A123/labels'],
    ['GET', '/api/v1/accounts/fb%3A123/labels/1/conversations'],
    ['GET', '/api/v1/accounts/fb%3A123/conversations?limit=3&offset=4&unread_only=true'],
    ['GET', '/api/v1/accounts/fb%3A123/conversations/thread%3A001/messages?limit=5'],
    ['GET', '/api/v1/accounts/fb%3A123/crm/contacts/u%3A456'],
    ['GET', '/api/v1/events?since=51&limit=2'],
  ]);
  assert.ok(requests.every(r => r.auth === 'Bearer ' + testKey));
});

test('connector filters accounts and event payloads to the owner-approved list', async () => {
  const fake = async url => {
    if (url.includes('/events')) return new Response(JSON.stringify({ success: true, data: [
      { account_id: 'fb:123', type: 'message.received' },
      { account_id: 'secret-other', type: 'message.received' },
      { type: 'global.event' },
    ], pagination: { next_since: 22 } }));
    return new Response(JSON.stringify({ success: true, data: [
      { id: 'fb:123' }, { id: 'secret-other' }, { id: '1' },
    ] }));
  };
  const accounts = await requestOrgChat('orgchat_list_accounts', {}, baseEnv, fake);
  assert.deepEqual(accounts.data.map(x => x.id), ['fb:123', '1']);
  const events = await requestOrgChat('orgchat_poll_events', { since: 10 }, baseEnv, fake);
  assert.deepEqual(events.data.map(x => x.account_id), ['fb:123']);
  assert.equal(events.pagination.next_since, 22);
});

test('write actions are disabled until exact owner opt-in and carry idempotency on send', async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    requests.push({ method: req.method, url: req.url, idem: req.headers['idempotency-key'], body: JSON.parse(body) });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, data: { sent: [{ msg_id: 'mock' }] } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const env = { ...baseEnv, ORG_CHAT_API_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/api/v1',
    ORG_CHAT_ALLOWED_TOOLS: 'orgchat_add_crm_note,orgchat_send_text',
    ORG_CHAT_ENABLE_WRITES: '1', ORG_CHAT_ENABLE_SEND: '1' };
  const idem = 'mock-job-111111111';
  await requestOrgChat('orgchat_add_crm_note', { account_id: '1', contact_id: '2', content: 'Nội bộ' }, env);
  await requestOrgChat('orgchat_send_text', { account_id: '1', thread_id: '3', text: 'Xin chào', idempotency_key: idem }, env);
  assert.deepEqual(requests.map(r => [r.method, r.url, r.idem, r.body]), [
    ['POST', '/api/v1/accounts/1/crm/contacts/2/notes', undefined, { content: 'Nội bộ' }],
    ['POST', '/api/v1/accounts/1/conversations/3/messages', idem, { text: 'Xin chào' }],
  ]);
  await assert.rejects(requestOrgChat('orgchat_send_text', { account_id: '1', thread_id: '3', text: 'x' }, env), /idempotency/);
  assert.equal(requests.length, 2);
});

test('send via OrgVN warns against blind resend when HTTP is aborted or outcome unknown', async () => {
  const env = { ...baseEnv,
    ORG_CHAT_ALLOWED_TOOLS: 'orgchat_send_text',
    ORG_CHAT_ENABLE_WRITES: '1',
    ORG_CHAT_ENABLE_SEND: '1',
  };
  const args = {
    account_id: '1', thread_id: '3', text: 'Xin chào',
    idempotency_key: 'mock-job-111111111',
  };
  await assert.rejects(
    requestOrgChat('orgchat_send_text', args, env, async () => { throw Error('connection reset'); }),
    /KHÔNG gửi lại bằng khóa mới/,
  );
  for (const status of [504, 409]) {
    await assert.rejects(
      requestOrgChat('orgchat_send_text', args, env, async () => new Response(
        JSON.stringify({ success: false, error: { code: 'OUTCOME_UNKNOWN' } }),
        { status, headers: { 'X-Outcome-Unknown': 'true' } },
      )),
      /KHÔNG gửi lại bằng khóa mới/,
    );
  }
  await assert.rejects(
    requestOrgChat('orgchat_send_text', args, env, async () => new Response('x'.repeat(513000))),
    /KHÔNG gửi lại bằng khóa mới/,
  );
});

test('owner may enable draft-only review for one scoped account without any send permission', async () => {
  const requests = [];
  const env = { ...baseEnv, ORG_CHAT_ALLOWED_TOOLS: 'orgchat_save_draft', ORG_CHAT_ENABLE_WRITES: '1' };
  const response = async (url, options) => {
    requests.push({ url, method: options.method, body: options.body, hasAuth: !!options.headers.Authorization });
    return new Response(JSON.stringify({ success: true, data: { saved: true } }), { status: 200 });
  };
  const result = await requestOrgChat('orgchat_save_draft', {
    account_id: 'fb:123', thread_id: 'conversation.001', content: 'Câu trả lời cần duyệt',
  }, env, response);
  assert.equal(result.data.saved, true);
  assert.deepEqual(requests.map(x => [x.method, new URL(x.url).pathname, x.body]), [[
    'PUT', '/api/v1/accounts/fb%3A123/conversations/conversation.001/draft',
    JSON.stringify({ content: 'Câu trả lời cần duyệt' }),
  ]]);
  await assert.rejects(requestOrgChat('orgchat_send_text', { account_id: 'fb:123', thread_id: 'conversation.001', text: 'Xin chào' }, env, response), /chưa được/);
  await assert.rejects(requestOrgChat('orgchat_save_draft', { account_id: 'other', thread_id: 'conversation.001', content: 'No' }, env, response), /Tài khoản/);
  assert.equal(requests.length, 1);
});

test('HTTP denial and oversized API responses fail closed', async () => {
  const forbidden = () => Promise.resolve(new Response('{"error":"unauthorized"}', { status: 403 }));
  await assert.rejects(requestOrgChat('orgchat_status', {}, baseEnv, forbidden), /HTTP 403/);
  const huge = () => Promise.resolve(new Response('x'.repeat(513000)));
  await assert.rejects(requestOrgChat('orgchat_status', {}, baseEnv, huge), /giới hạn/);
  const wrongShape = () => Promise.resolve(new Response('not JSON'));
  await assert.rejects(requestOrgChat('orgchat_status', {}, baseEnv, wrongShape), /JSON/);
});

test('MCP stdio advertises tools without any credential or live Org-Chat connection', async () => {
  const child = spawn(process.execPath, [new URL('./orgvn-mcp.mjs', import.meta.url).pathname], {
    stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH },
  });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', c => { out += c; });
  child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 23, method: 'tools/list' }) + '\n');
  await once(child, 'close');
  const reply = JSON.parse(out.trim());
  assert.equal(reply.id, 23);
  assert.equal(reply.result.tools.length, 10);
  assert.equal(reply.result.tools.find(t => t.name === 'orgchat_send_text'), undefined);
});
