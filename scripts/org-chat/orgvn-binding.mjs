#!/usr/bin/env node
/**
 * Print an inert OrgVN MCP server configuration (no secret).
 * --shared creates one reusable connection with explicit Agent assignment; --bot preserves legacy single-Bot setup.
 * An operator must explicitly choose account IDs and tool permissions.
 * This script never reads or writes an OrgVN configuration or activates a Bot.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TOOLS } from './orgvn-mcp.mjs';

const BOT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const ACCOUNT_ID = /^[A-Za-z0-9_.:@-]{1,160}$/;
const KNOWN_TOOLS = new Set(TOOLS.map(t => t.name));
const WRITE_TOOLS = new Set(['orgchat_save_draft', 'orgchat_add_crm_note', 'orgchat_send_text']);

function csv(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Thiếu ' + label);
  const values = value.split(',').map(v => v.trim());
  if (values.some(v => !v) || new Set(values).size !== values.length) {
    throw new Error(label + ' chứa mục trống hoặc trùng');
  }
  return values;
}

function connectionEntry({ accountIds, toolNames, port = 9910,
  allowWrites = false, allowSend = false, executable = process.execPath }) {
  if (!Array.isArray(accountIds) || !accountIds.length ||
    new Set(accountIds).size !== accountIds.length ||
    accountIds.some(id => typeof id !== 'string' || !ACCOUNT_ID.test(id) || id === '.' || id === '..')) {
    throw new Error('Phải chọn rõ danh sách tài khoản Org-Chat');
  }
  if (!Array.isArray(toolNames) || !toolNames.length ||
    new Set(toolNames).size !== toolNames.length ||
    toolNames.some(name => !KNOWN_TOOLS.has(name))) {
    throw new Error('Công cụ không hợp lệ hoặc chưa được chủ sở hữu chọn');
  }
  if (toolNames.some(name => WRITE_TOOLS.has(name)) && allowWrites !== true) {
    throw new Error('Công cụ ghi cần cờ --allow-writes');
  }
  if (toolNames.includes('orgchat_send_text') && allowSend !== true) {
    throw new Error('Gửi tin cần cờ --allow-send');
  }
  if (allowSend && !allowWrites) throw new Error('Gửi tin cần cả --allow-writes và --allow-send');
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Cổng API không hợp lệ');
  return {
    type: 'stdio',
    command: executable,
    args: [fileURLToPath(new URL('./orgvn-mcp.mjs', import.meta.url))],
    env: {
      ORG_CHAT_API_BASE_URL: 'http://127.0.0.1:' + port + '/api/v1',
      ORG_CHAT_ALLOWED_ACCOUNTS: accountIds.join(','),
      ORG_CHAT_ALLOWED_TOOLS: toolNames.join(','),
      ...(allowWrites ? { ORG_CHAT_ENABLE_WRITES: '1' } : {}),
      ...(allowSend ? { ORG_CHAT_ENABLE_SEND: '1' } : {}),
    },
    enabled: false,
  };
}

export function makeBotBinding({ botId, ...options }) {
  if (typeof botId !== 'string' || !BOT_ID.test(botId)) throw new Error('Bot ID OrgVN không hợp lệ');
  const slug = botId.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 14);
  const suffix = createHash('sha256').update(botId).digest('hex').slice(0, 8);
  const name = 'orgchat_' + slug + '_' + suffix;
  return { mcpServers: { [name]: { ...connectionEntry(options), bot: botId } } };
}

export function makeSharedBinding(options) {
  return { mcpServers: { orgchat_shared: {
    ...connectionEntry(options),
    assignedOnly: true,
  } } };
}

function parseArgs(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (flags[key] !== undefined) throw new Error('Không được khai báo trùng tùy chọn');
    if (key === '--allow-writes' || key === '--allow-send' || key === '--shared') {
      flags[key] = '1';
      continue;
    }
    if (!['--bot', '--accounts', '--tools', '--port'].includes(key) ||
      i + 1 >= args.length || args[i + 1].startsWith('--')) {
      throw new Error('Cú pháp: (--shared | --bot BOT_ID) --accounts ID1,ID2 --tools TOOL1,TOOL2 [--port 9910] [--allow-writes] [--allow-send]');
    }
    flags[key] = args[++i];
  }
  if (Boolean(flags['--bot']) === Boolean(flags['--shared']) || !flags['--accounts'] || !flags['--tools']) {
    throw new Error('Chọn --shared hoặc --bot, cùng danh sách tài khoản và công cụ');
  }
  const port = flags['--port'] === undefined ? 9910 : Number(flags['--port']);
  const options = {
    accountIds: csv(flags['--accounts'], 'accounts'),
    toolNames: csv(flags['--tools'], 'tools'),
    port, allowWrites: flags['--allow-writes'] === '1', allowSend: flags['--allow-send'] === '1',
  };
  return flags['--shared'] ? makeSharedBinding(options) : makeBotBinding({ botId: flags['--bot'], ...options });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(JSON.stringify(parseArgs(process.argv.slice(2)), null, 2) + '\n');
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = 2;
  }
}
