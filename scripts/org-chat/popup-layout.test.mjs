import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const base = new URL('../../src/ui/components/', import.meta.url);
function loadPureTs(relativePath) {
  const source = readFileSync(fileURLToPath(new URL(relativePath, base)), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports }, { timeout: 1500 });
  return exports;
}
const { calculatePopupPosition: place } = loadPureTs('ui/popupPosition.ts');

test('menu beside right window edge is clamped inside viewport', () => {
  const result = place({ left: 290, right: 315, top: 50, bottom: 80 }, 300, 150, 320, 600, 'start');
  assert.equal(result.left, 12);
  assert.equal(result.top, 86);
  assert.ok(result.left + 300 <= 320 - 8);
});

test('menu near bottom flips upwards rather than leaving the window', () => {
  const result = place({ left: 150, right: 185, top: 515, bottom: 545 }, 208, 260, 600, 600, 'end');
  assert.equal(result.top, 249);
  assert.equal(result.left, 8);
  assert.ok(result.top + 260 <= 592);
});

test('very long menu scrolls in a bounded viewport instead of clipping controls', () => {
  const result = place({ left: 50, right: 70, top: 80, bottom: 105 }, 208, 1200, 420, 380, 'start');
  assert.equal(result.maxHeight, 364);
  assert.ok(result.top >= 8);
  assert.ok(result.top + 364 <= 372);
});

test('geometry remains usable in a narrow Electron window', () => {
  const result = place({ left: 150, right: 180, top: 20, bottom: 45 }, 320, 140, 200, 200, 'end');
  assert.equal(result.left, 8);
  assert.ok(result.top >= 8);
  assert.ok(result.top + 140 <= 192);
});

test('modal and TopBar overlays use portals, and confirmations intercept keys only on the topmost dialog', () => {
  const source = filename => readFileSync(fileURLToPath(new URL(filename, base)), 'utf8');
  for (const f of [
    'layout/topbar/FeatureLauncherPanel.tsx',
    'layout/topbar/FacebookSyncButton.tsx',
    'layout/topbar/MobileSyncButton.tsx',
    'auth/login/AddAccountModal.tsx',
    'dashboard/MergedInboxModal.tsx',
    'chat/messages/ForwardMessageModal.tsx',
  ]) {
    assert.match(source(f), /createPortal\(/, f);
    assert.match(source(f), /document\.body/, f);
  }
  const confirm = source('common/ConfirmDialog.tsx');
  assert.match(confirm, /confirmStack\[confirmStack\.length - 1\]/);
  assert.match(confirm, /window\.addEventListener\('keydown', handler, true\)/);
  assert.match(confirm, /e\.key === 'Tab'/);
  assert.match(confirm, /e\.key === 'Enter'/);
  assert.match(confirm, /querySelector<HTMLButtonElement>/);
  assert.match(confirm, /previousFocus\?\.focus/);
  const notifications = source('erp/notifications/NotificationCenter.tsx');
  assert.doesNotMatch(notifications, /className="w-80 max-h-\[520px\]/);
  assert.match(notifications, /className="w-full min-w-0/);
});
