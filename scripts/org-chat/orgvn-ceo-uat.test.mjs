import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('retired synthetic CEO UAT cannot start through the production app', () => {
  for (const path of ['electron/bootstrap.ts', 'electron/main.ts', 'src/ui/App.tsx', 'electron/ipc/zalo/loginIpc.ts']) {
    const text = read(path);
    assert.doesNotMatch(text, /ORG_CHAT_UAT_CEO|ORG_CHAT_UAT_RENEW_ONCE|orgchat_uat_ceo|isCeoUatPreview|refuseCeoUatLogin|UatDraftReview/);
  }
  assert.doesNotMatch(read('electron/ceoUat.ts'), /getInstance|run\(|create\(|start\(/);
});
