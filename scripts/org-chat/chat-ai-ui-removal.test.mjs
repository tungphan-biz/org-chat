import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const composer = source('src/ui/components/chat/composer/MessageInput.tsx');
const header = source('src/ui/components/chat/header/ChatHeader.tsx');
const app = source('src/ui/App.tsx');
const store = source('src/ui/store/app/appStore.ts');

test('chat composer no longer renders suggestions or starts AI suggestion requests', () => {
  assert.doesNotMatch(composer, /useAiReplySuggestions|aiSuggestKindOf|AiSuggestionMenu|aiSuggest\.suggestions/);
  assert.doesNotMatch(composer, /showAiMenu|aiMenuRef|ai:insertToChat|ai-suggestion-bar/);
  assert.doesNotMatch(composer, /case 's': \/\/ Toggle AI Quick Panel/);
  assert.doesNotMatch(composer, /Ctrl \+ S', desc: 'Mở trợ lý AI'/);
});

test('chat header retains OrgVN per-conversation Agent control but removes quick AI assistant', () => {
  assert.match(header, /<AgentReplyToggle accountId=\{activeAccountId\} threadId=\{activeThreadId\} \/>/);
  assert.doesNotMatch(header, /toggleAIQuickPanel|showAIQuickPanel|title=\{.*Trợ lý AI/);
  assert.doesNotMatch(app, /<AIQuickPanel|showAIQuickPanel|toggleAIQuickPanel/);
  assert.doesNotMatch(store, /showAIQuickPanel|toggleAIQuickPanel/);
});

test('underlying AI integration and OrgVN send policy remain present', () => {
  assert.match(source('src/ui/components/integration/ai/AIAssistantPage.tsx'), /Trợ lý AI/);
  assert.match(source('src/services/api/routes/chat.ts'), /getAgentAutoReplyEnabled\(acc\.id, threadId\)/);
  assert.match(source('src/services/api/agentReplyPolicy.ts'), /orgchat_agent_auto_reply_v1:/);
});
