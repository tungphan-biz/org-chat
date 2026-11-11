import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

/**
 * Real MCP JSON-RPC stdio process -> real localhost HTTP socket -> synthetic Org-Chat API.
 * Does NOT start the user profile, modify OrgVN config, or use an actual account/key.
 */
test('OrgVN-style MCP handshake, scoped read and write denial over a live local socket', async t => {
  const syntheticKey = 'dpk_' + 'Z'.repeat(43);
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, correctKey: req.headers.authorization === 'Bearer ' + syntheticKey });
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== 'Bearer ' + syntheticKey) {
      res.writeHead(401); res.end(JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED' } })); return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405); res.end(JSON.stringify({ success: false, error: { code: 'METHOD_NOT_ALLOWED' } })); return;
    }
    let data;
    if (req.url === '/api/v1/me') data = { kind: 'apikey', name: 'synthetic-only', scopes: ['accounts:read', 'chat:read'], account_ids: ['test-100'] };
    else if (req.url === '/api/v1/accounts') data = [{ id: 'test-100' }, { id: 'not-approved' }];
    else if (req.url === '/api/v1/accounts/test-100/conversations/thread-1/messages?limit=2') data = [{ id: 'fake-msg-1', text: 'Tin nhan gia lap' }];
    else { res.writeHead(404); res.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND' } })); return; }
    res.end(JSON.stringify({ success: true, data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  const child = spawn(process.execPath, [fileURLToPath(new URL('./orgvn-mcp.mjs', import.meta.url))], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: {
      PATH: process.env.PATH || '',
      ORG_CHAT_API_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/api/v1',
      ORG_CHAT_API_KEY: syntheticKey,
      ORG_CHAT_ALLOWED_ACCOUNTS: 'test-100',
      ORG_CHAT_ALLOWED_TOOLS: 'orgchat_status,orgchat_list_accounts,orgchat_list_messages',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '', buffered = '', nextId = 0;
  const pending = new Map();
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', part => { stderr = (stderr + part).slice(-1000); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', part => {
    buffered += part;
    let index;
    while ((index = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, index);
      buffered = buffered.slice(index + 1);
      let response;
      try { response = JSON.parse(line); } catch { continue; }
      const resolve = pending.get(response.id);
      if (resolve) { pending.delete(response.id); resolve(response); }
    }
  });
  t.after(() => {
    child.stdin.end();
    child.kill();
  });
  function rpc(method, params = {}) {
    const id = ++nextId;
    const response = new Promise((resolve, reject) => {
      pending.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', err => {
        if (err) { pending.delete(id); reject(err); }
      });
    });
    return Promise.race([
      response,
      new Promise((_resolve, reject) => {
        const timeout = setTimeout(() => { pending.delete(id); reject(Error('MCP response timeout: ' + method)); }, 4000);
        timeout.unref();
        response.then(() => clearTimeout(timeout), () => clearTimeout(timeout));
      }),
    ]);
  }

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'OpenMausBot', version: 'smoke' } });
  assert.equal(init.result.serverInfo.name, 'org-chat-orgvn-bridge');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  const listed = await rpc('tools/list');
  assert.deepEqual(listed.result.tools.map(x => x.name), ['orgchat_status', 'orgchat_list_accounts', 'orgchat_list_messages']);
  const call = async (name, args) => {
    const answer = await rpc('tools/call', { name, arguments: args });
    assert.equal(answer.result?.content?.[0]?.type, 'text');
    return answer.result;
  };
  const status = await call('orgchat_status', {});
  assert.equal(status.isError, false);
  assert.equal(JSON.parse(status.content[0].text).data.name, 'synthetic-only');

  const accounts = await call('orgchat_list_accounts', {});
  assert.equal(accounts.isError, false);
  assert.deepEqual(JSON.parse(accounts.content[0].text).data.map(a => a.id), ['test-100']);

  const messages = await call('orgchat_list_messages', { account_id: 'test-100', thread_id: 'thread-1', limit: 2 });
  assert.equal(messages.isError, false);
  assert.deepEqual(JSON.parse(messages.content[0].text).data.map(m => m.id), ['fake-msg-1']);

  const before = requests.length;
  const deniedAccount = await call('orgchat_list_messages', { account_id: 'not-approved', thread_id: 'thread-1' });
  assert.equal(deniedAccount.isError, true);
  const deniedSend = await call('orgchat_send_text', { account_id: 'test-100', thread_id: 'thread-1', text: 'not sent', idempotency_key: 'smoke-1234567890123' });
  assert.equal(deniedSend.isError, true);
  assert.equal(requests.length, before, 'denied operations must not reach even the synthetic API');
  assert.ok(requests.every(r => r.correctKey && r.method === 'GET'));
  assert.deepEqual(requests.map(r => r.url), [
    '/api/v1/me',
    '/api/v1/accounts',
    '/api/v1/accounts/test-100/conversations/thread-1/messages?limit=2',
  ]);
  assert.equal(stderr, '');
});
