import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { ORG_CHAT_RUNTIME_POLICY } from '../../src/shared/orgChatRuntimePolicy.ts';

const source = (relative) => readFileSync(resolve(fileURLToPath(new URL('../..', import.meta.url)), relative), 'utf8');

test('Org-Chat does not opt into legacy automated actions', () => {
  assert.equal(ORG_CHAT_RUNTIME_POLICY.workflowExecution, false);
  assert.equal(ORG_CHAT_RUNTIME_POLICY.erpReminders, false);
  assert.equal(ORG_CHAT_RUNTIME_POLICY.erpNotifications, false);
  assert.equal(ORG_CHAT_RUNTIME_POLICY.bulkCampaigns, false);
});

test('runtime guards are independent of the renderer menu', () => {
  assert.match(source('src/services/workflow/WorkflowEngineService.ts'), /if \(!ORG_CHAT_RUNTIME_POLICY\.workflowExecution\)/);
  assert.match(source('src/services/erp/ErpCalendarService.ts'), /if \(!ORG_CHAT_RUNTIME_POLICY\.erpReminders\)/);
  assert.match(source('src/services/erp/ErpNotificationService.ts'), /if \(!ORG_CHAT_RUNTIME_POLICY\.erpNotifications\)/);
  assert.match(source('src/services/crm/CRMQueueService.ts'), /if \(!ORG_CHAT_RUNTIME_POLICY\.bulkCampaigns\)/);
});

test('simplified navigation starts with chat and preserves agent API setup', () => {
  assert.match(source('src/ui/store/app/appStore.ts'), /view: 'chat'/);
  assert.match(source('src/ui/components/layout/sidebar/Sidebar.tsx'), /label="OrgVN \/ Agent"/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /setPluginHubSection\('api'\)/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /setPluginHubSection\('webhooks'\)/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /openExternal\('http:\/\/127\.0\.0\.1:2002\/'\)/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /scopedKeys/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /activeWebhooks/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /không xác nhận Agent đã được ghép khóa/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /Chưa xác nhận webhook đã gửi thành công/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /orgchat_shared/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /không tạo API key hoặc MCP riêng cho từng Agent/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /accounts:read/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /chat:read/);
  assert.match(source('src/ui/components/orgvn/OrgVNConnectionPage.tsx'), /không tự cấp quyền hoặc trả lời khách hàng/);
});

test('MCP send still needs explicit write and send gates', () => {
  const bridge = source('scripts/org-chat/orgvn-mcp.mjs');
  assert.match(bridge, /ORG_CHAT_ENABLE_WRITES === '1'/);
  assert.match(bridge, /ORG_CHAT_ENABLE_SEND === '1'/);
  assert.match(bridge, /ORG_CHAT_ALLOWED_ACCOUNTS/);
});
