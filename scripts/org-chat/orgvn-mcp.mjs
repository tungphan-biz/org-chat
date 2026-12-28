#!/usr/bin/env node
/**
 * Org-Chat ↔ OrgVN/OpenMausBot MCP bridge.
 * One MCP server configuration + one scoped API key per operator-selected Bot.
 * No Bot identities or permissions are guessed from model-supplied arguments.
 * No network traffic unless the owner enables the Org-Chat API and provisions a key.
 */
import { pathToFileURL } from 'node:url';

const id = { type: 'string', pattern: '^[A-Za-z0-9_.:@-]{1,160}$', maxLength: 160 };
const count = (max = 20) => ({ type: 'integer', minimum: 1, maximum: max });
const readAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const writeAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

function definition(name, description, properties = {}, required = [], write = false) {
  return { name, description, annotations: write ? writeAnnotations : readAnnotations,
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}

// All API routes below are explicitly enumerated; no caller-controlled URL, method or scope.
export const TOOLS = Object.freeze([
  definition('orgchat_status', 'Xem danh tính và phạm vi API key do chủ Org-Chat cấp'),
  definition('orgchat_list_accounts', 'Liệt kê tài khoản được cấp quyền đọc'),
  definition('orgchat_list_labels', 'Đọc danh sách nhãn của một tài khoản được cấp quyền',
    { account_id: id }, ['account_id']),
  definition('orgchat_list_label_conversations', 'Liệt kê hội thoại thuộc một nhãn được cấp quyền, ví dụ nhãn Khách hàng',
    { account_id: id, label_id: { type: 'integer', minimum: 1, maximum: 2147483647 } }, ['account_id', 'label_id']),
  definition('orgchat_list_conversations', 'Liệt kê hội thoại của một tài khoản được phép',
    { account_id: id, limit: count(), offset: { type: 'integer', minimum: 0, maximum: 100000 }, unread_only: { type: 'boolean' } }, ['account_id']),
  definition('orgchat_list_messages', 'Đọc tối đa 50 tin nhắn của hội thoại được phép',
    { account_id: id, thread_id: id, limit: count(50) }, ['account_id', 'thread_id']),
  definition('orgchat_get_crm_contact', 'Đọc hồ sơ CRM của khách hàng được cấp quyền',
    { account_id: id, contact_id: id }, ['account_id', 'contact_id']),
  definition('orgchat_list_crm_contacts', 'Tìm khách hàng trong CRM được cấp quyền',
    { account_id: id, limit: count(), search: { type: 'string', maxLength: 200 } }, ['account_id']),
  definition('orgchat_list_workflows', 'Xem danh sách Workflow theo quyền của key'),
  definition('orgchat_poll_events', 'Đọc sự kiện Org-Chat theo cursor (không tự khởi chạy Agent)',
    { since: { type: 'integer', minimum: 0, maximum: 2147483647 }, limit: count(50) }),
  definition('orgchat_save_draft', 'Lưu bản nháp trong hội thoại để nhân viên kiểm tra trước khi gửi (không gửi tin)',
    { account_id: id, thread_id: id, content: { type: 'string', minLength: 1, maxLength: 10000 } },
    ['account_id', 'thread_id', 'content'], true),
  definition('orgchat_add_crm_note', 'Ghi chú CRM (chỉ khi chủ sở hữu bật quyền ghi trong MCP và API key)',
    { account_id: id, contact_id: id, content: { type: 'string', minLength: 1, maxLength: 3000 } },
    ['account_id', 'contact_id', 'content'], true),
  definition('orgchat_send_text', 'Gửi tin văn bản đến hội thoại; cần chủ sở hữu bật gửi và idempotency key',
    { account_id: id, thread_id: id, text: { type: 'string', minLength: 1, maxLength: 2000 },
      idempotency_key: { type: 'string', pattern: '^[A-Za-z0-9_-]{16,100}$' } },
    ['account_id', 'thread_id', 'text', 'idempotency_key'], true),
]);
const byName = new Map(TOOLS.map(t => [t.name, t]));
const writes = new Set(['orgchat_save_draft', 'orgchat_add_crm_note', 'orgchat_send_text']);

function requiredId(value, field) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:@-]{1,160}$/.test(value) || value === '.' || value === '..') {
    throw new Error(field + ' không hợp lệ');
  }
  return encodeURIComponent(value);
}
function boundedInt(value, fallback, min, max, field) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(field + ' không hợp lệ');
  return value;
}
function objectArgs(value) {
  if (value === undefined) return {};
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Tham số công cụ không hợp lệ');
  return value;
}
function query(obj) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) u.set(k, String(v));
  return u.size ? '?' + u : '';
}
function approvedAccounts(env) {
  const list = String(env.ORG_CHAT_ALLOWED_ACCOUNTS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!list.length || list.some(s => !/^[A-Za-z0-9_.:@-]{1,160}$/.test(s) || s === '.' || s === '..')) {
    throw new Error('Chưa cấu hình danh sách tài khoản cho Agent này');
  }
  return new Set(list);
}

function routeFor(name, input, env) {
  const a = objectArgs(input);
  // Reject unexpected fields instead of silently accepting model-supplied parameters.
  const props = byName.get(name).inputSchema.properties;
  for (const key of Object.keys(a)) if (!Object.hasOwn(props, key)) throw new Error('Tham số không được hỗ trợ: ' + key);
  const account = () => {
    const encoded = requiredId(a.account_id, 'account_id');
    // A second, operator-controlled boundary even if an API key was created with all accounts.
    if (!approvedAccounts(env).has(a.account_id)) throw new Error('Tài khoản chưa được chủ sở hữu cho phép ở MCP');
    return encoded;
  };
  const thread = () => requiredId(a.thread_id, 'thread_id');
  const contact = () => requiredId(a.contact_id, 'contact_id');
  const limit = (max = 20) => boundedInt(a.limit, 10, 1, max, 'limit');
  switch (name) {
    case 'orgchat_status': return { method: 'GET', path: '/me' };
    case 'orgchat_list_accounts': return { method: 'GET', path: '/accounts' };
    case 'orgchat_list_labels':
      return { method: 'GET', path: '/accounts/' + account() + '/labels' };
    case 'orgchat_list_label_conversations': {
      if (a.label_id === undefined) throw new Error('Thiếu label_id');
      const labelId = boundedInt(a.label_id, 0, 1, 2147483647, 'label_id');
      return { method: 'GET', path: '/accounts/' + account() + '/labels/' + labelId + '/conversations' };
    }
    case 'orgchat_list_conversations':
      if (a.unread_only !== undefined && typeof a.unread_only !== 'boolean') throw new Error('unread_only không hợp lệ');
      return { method: 'GET', path: '/accounts/' + account() + '/conversations' +
        query({ limit: limit(), offset: boundedInt(a.offset, 0, 0, 100000, 'offset'), unread_only: a.unread_only }) };
    case 'orgchat_list_messages':
      return { method: 'GET', path: '/accounts/' + account() + '/conversations/' + thread() + '/messages' +
        query({ limit: limit(50) }) };
    case 'orgchat_get_crm_contact':
      return { method: 'GET', path: '/accounts/' + account() + '/crm/contacts/' + contact() };
    case 'orgchat_list_crm_contacts':
      if (a.search !== undefined && (typeof a.search !== 'string' || a.search.length > 200)) throw new Error('search không hợp lệ');
      return { method: 'GET', path: '/accounts/' + account() + '/crm/contacts' + query({ limit: limit(), search: a.search }) };
    case 'orgchat_list_workflows': return { method: 'GET', path: '/workflows' };
    case 'orgchat_poll_events':
      return { method: 'GET', path: '/events' + query({
        since: boundedInt(a.since, 0, 0, 2147483647, 'since'), limit: limit(50) }) };
    case 'orgchat_save_draft':
      if (typeof a.content !== 'string' || a.content.length < 1 || a.content.length > 10000) throw new Error('content không hợp lệ');
      return { method: 'PUT', path: '/accounts/' + account() + '/conversations/' + thread() + '/draft',
        body: { content: a.content } };
    case 'orgchat_add_crm_note':
      if (typeof a.content !== 'string' || a.content.length < 1 || a.content.length > 3000) throw new Error('content không hợp lệ');
      return { method: 'POST', path: '/accounts/' + account() + '/crm/contacts/' + contact() + '/notes',
        body: { content: a.content } };
    case 'orgchat_send_text':
      if (typeof a.text !== 'string' || a.text.length < 1 || a.text.length > 2000) throw new Error('text không hợp lệ');
      if (typeof a.idempotency_key !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(a.idempotency_key)) {
        throw new Error('idempotency_key không hợp lệ');
      }
      return { method: 'POST', path: '/accounts/' + account() + '/conversations/' + thread() + '/messages',
        body: { text: a.text }, idempotencyKey: a.idempotency_key };
    default: throw new Error('Công cụ không tồn tại');
  }
}

export function validateBaseUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port
    || url.username || url.password || url.hash || url.search
    || url.pathname.replace(/\/+$/, '') !== '/api/v1') {
    throw new Error('ORG_CHAT_API_BASE_URL phải là http://127.0.0.1:PORT/api/v1');
  }
  return url.href.replace(/\/+$/, '');
}

export function toolsFor(env = process.env) {
  const raw = env.ORG_CHAT_ALLOWED_TOOLS;
  const names = raw === undefined ? TOOLS.filter(t => !writes.has(t.name)).map(t => t.name)
    : raw.split(',').map(s => s.trim()).filter(Boolean);
  if (new Set(names).size !== names.length || names.some(name => !byName.has(name))) {
    throw new Error('ORG_CHAT_ALLOWED_TOOLS không hợp lệ');
  }
  return TOOLS.filter(t => names.includes(t.name) &&
    (!writes.has(t.name) || env.ORG_CHAT_ENABLE_WRITES === '1') &&
    (t.name !== 'orgchat_send_text' || env.ORG_CHAT_ENABLE_SEND === '1'));
}

async function limitedText(response, maxBytes) {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) throw new Error('Phản hồi Org-Chat vượt giới hạn');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error('Phản hồi Org-Chat vượt giới hạn');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function requestOrgChat(name, args = {}, env = process.env, fetcher = fetch) {
  if (!byName.has(name) || !toolsFor(env).some(t => t.name === name)) throw new Error('Công cụ chưa được chủ sở hữu cấp');
  const key = env.ORG_CHAT_API_KEY;
  if (typeof key !== 'string' || !/^dpk_[A-Za-z0-9]{43}$/.test(key)) {
    throw new Error('Chưa cấu hình khóa Org-Chat riêng cho kết nối MCP');
  }
  const base = validateBaseUrl(env.ORG_CHAT_API_BASE_URL || 'http://127.0.0.1:9910/api/v1');
  if (name === 'orgchat_list_accounts' || name === 'orgchat_poll_events' || name === 'orgchat_list_workflows') approvedAccounts(env);
  const target = routeFor(name, args, env);
  let response;
  try {
    response = await fetcher(base + target.path, {
      method: target.method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json',
        ...(target.body ? { 'Content-Type': 'application/json' } : {}),
        ...(target.idempotencyKey ? { 'Idempotency-Key': target.idempotencyKey } : {}) },
      ...(target.body ? { body: JSON.stringify(target.body) } : {}),
    });
  } catch {
    if (name === 'orgchat_send_text') {
      // An aborted HTTP request does not cancel a send already running on the server.
      throw new Error('Không xác định được tin đã gửi hay chưa. KHÔNG gửi lại bằng khóa mới; kiểm tra hội thoại Org-Chat trước.');
    }
    throw new Error('Không kết nối được Org-Chat API localhost; hãy kiểm tra API/cổng đã bật');
  }
  let body;
  try {
    body = await limitedText(response, 512000);
  } catch (err) {
    if (name === 'orgchat_send_text') {
      throw new Error('Không đọc được phản hồi gửi tin; kết quả chưa xác định. KHÔNG gửi lại bằng khóa mới; kiểm tra hội thoại Org-Chat trước.');
    }
    throw err;
  }
  if (!response.ok) {
    if (name === 'orgchat_send_text' &&
        (response.status === 504 || response.headers.get('X-Outcome-Unknown') === 'true')) {
      throw new Error('Kết quả gửi tin chưa xác định (HTTP ' + response.status +
        '). KHÔNG gửi lại bằng khóa mới; kiểm tra hội thoại Org-Chat trước.');
    }
    throw new Error('Org-Chat API từ chối (HTTP ' + response.status + ')');
  }
  let parsed;
  try { parsed = JSON.parse(body); } catch { throw new Error('Org-Chat API không trả JSON hợp lệ'); }
  if (parsed?.success === false) throw new Error('Org-Chat API trả lỗi nghiệp vụ');
  // Never disclose another account's summary/events, even if a key was accidentally created without account_ids.
  if (name === 'orgchat_list_accounts' || name === 'orgchat_poll_events') {
    if (!Array.isArray(parsed?.data)) throw new Error('Org-Chat API trả cấu trúc không hợp lệ');
    const allowed = approvedAccounts(env);
    return { ...parsed, data: parsed.data.filter(row => row && allowed.has(String(
      name === 'orgchat_list_accounts' ? row.id : row.account_id))) };
  }
  if (name === 'orgchat_list_workflows') {
    if (!Array.isArray(parsed?.data)) throw new Error('Org-Chat API trả cấu trúc Workflow không hợp lệ');
    const allowed = approvedAccounts(env);
    // Public API returns raw node/edge configurations. These may contain
    // credentials, arbitrary URLs, or prompts; never forward them to an Agent.
    // Global and mixed-account workflows are not Agent-scoped and stay hidden.
    return { ...parsed, data: parsed.data.filter(wf =>
      wf && Array.isArray(wf.account_ids) && wf.account_ids.length > 0 &&
      wf.account_ids.every(id => allowed.has(String(id)))
    ).map(wf => ({ id: wf.id, name: wf.name, description: wf.description,
      enabled: wf.enabled, channel: wf.channel, account_ids: wf.account_ids,
      created_at: wf.created_at, updated_at: wf.updated_at })) };
  }
  return parsed;
}

export async function handleRpc(message, env = process.env, fetcher = fetch) {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') return null;
  if (message.id === undefined || message.id === null) return null;
  const ok = result => ({ jsonrpc: '2.0', id: message.id, result });
  const fault = (code, text) => ({ jsonrpc: '2.0', id: message.id, error: { code, message: text } });
  if (message.method === 'initialize') {
    return ok({ protocolVersion: '2025-03-26', capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'org-chat-orgvn-bridge', version: '0.1.0' } });
  }
  if (message.method === 'ping') return ok({});
  if (message.method === 'tools/list') {
    try { return ok({ tools: toolsFor(env) }); }
    catch { return fault(-32602, 'Cấu hình quyền công cụ Org-Chat không hợp lệ'); }
  }
  if (message.method === 'tools/call') {
    const name = message.params?.name;
    if (typeof name !== 'string' || !byName.has(name)) return fault(-32602, 'Công cụ không tồn tại');
    try {
      const data = await requestOrgChat(name, message.params?.arguments, env, fetcher);
      return ok({ content: [{ type: 'text', text: JSON.stringify(data) }], isError: false });
    } catch (error) {
      return ok({ content: [{ type: 'text', text: String(error.message || error).slice(0,250) }], isError: true });
    }
  }
  return fault(-32601, 'Phương thức MCP không được hỗ trợ');
}

async function main() {
  process.stdin.setEncoding('utf8');
  let buffer = '';
  let chain = Promise.resolve();
  for await (const chunk of process.stdin) {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 256000) { buffer = ''; continue; }
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const raw = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      chain = chain.then(async () => {
        try {
          const reply = await handleRpc(JSON.parse(raw));
          if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
        } catch { /* no secret or input sent to logs/stdout */ }
      });
    }
  }
  await chain;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
