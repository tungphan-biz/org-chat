import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = file => readFileSync(join(root, file), 'utf8');

test('development QA profile is isolated, labeled, and does not auto-connect accounts', () => {
  const bootstrap = source('electron/bootstrap.ts');
  const main = source('electron/main.ts');
  assert.match(bootstrap, /ORG_CHAT_QA_MODE === '1' && !app\.isPackaged/);
  assert.match(bootstrap, /orgChatQaMode \? 'Org-Chat-QA' : 'Org-Chat'/);
  assert.match(main, /const isQaPreview = isDev && process\.env\.ORG_CHAT_QA_MODE === '1'/);
  assert.match(main, /connectorStartupStarted \|\| isQaPreview/);
  assert.match(main, /if \(!isQaPreview\) \{/);
  assert.match(main, /Org-Chat — QA/);
});

test('legacy credential migration never auto-runs on database open', () => {
  const db = source('src/services/database/DatabaseService.ts');
  assert.doesNotMatch(db, /this\.encryptStoredCredentials\(\)/);
  assert.match(db, /No automatic credential migration/);
  assert.match(db, /No automatic migration of a remote workspace/);
});

test('visible UI has independent Org-Chat name and no upstream support navigation', () => {
  assert.match(source('index.html'), /<title>Org-Chat<\/title>/);
  const paths = [
    'src/ui/components/layout/topbar/TopBar.tsx',
    'src/ui/components/dashboard/Dashboard.tsx',
    'src/ui/components/settings/introduction/OverviewPanel.tsx',
    'src/ui/components/settings/introduction/PolicyPanel.tsx',
    'src/ui/components/settings/introduction/BugReportPanel.tsx',
    'src/ui/components/settings/introduction/DonateCoffeePanel.tsx',
    'src/ui/components/settings/introduction/AIAssistantPanel.tsx',
  ];
  for (const path of paths) {
    const file = source(path);
    assert.doesNotMatch(file, /https:\/\/github\.com\/babyvibe\/deplao-builder/i, path);
    assert.doesNotMatch(file, /https:\/\/(t\.me\/babyvibe9|fb\.com\/tientt99)/i, path);
  }
});

test('QA and normal app profiles use their own media caches', () => {
  const media = source('src/services/cache/MediaCacheService.ts');
  assert.match(media, /path\.join\(app\.getPath\('userData'\), '\.media-cache'\)/);
  assert.doesNotMatch(media, /path\.join\(app\.getPath\('cache'\), 'media-cache'\)/);
  assert.match(media, /Refusing a symlinked media cache directory/);
});


test('native menus and diagnostic files belong to Org-Chat, never the upstream profile', () => {
  const main = source('electron/main.ts');
  const profiler = source('src/utils/startup/startupProfiler.ts');
  const memory = source('src/utils/startup/memoryMonitor.ts');
  const autoLaunch = source('src/utils/startup/autoLaunch.ts');
  assert.match(main, /label: 'Mở Org-Chat'/);
  assert.match(main, /title = 'Org-Chat đang chạy ngầm'/);
  assert.match(main, /Org-Chat - \$\{count\} tin chưa đọc/);
  assert.match(profiler, /path\.join\(app\.getPath\('userData'\), 'diagnostics'\)/);
  assert.doesNotMatch(profiler, /path\.join\(appDataDir\(\), 'Deplao'/);
  assert.match(memory, /RAM Org-Chat/);
  assert.match(autoLaunch, /Name=Org-Chat/);
  assert.match(autoLaunch, /org-chat\.desktop/);
});

test('the changelog presents Org-Chat fork history without claiming upstream notes as fork releases', () => {
  const c = source('src/ui/components/settings/changelog/ChangelogSettings.tsx');
  assert.match(c, /const LEGACY_UPSTREAM_CHANGELOG/);
  assert.match(c, /version: '26\.11\.0-orgchat\.1'/);
  assert.match(c, /const CHANGELOG: VersionEntry\[\] = \[/);
});


test('landing preview never links downloads to upstream releases', () => {
  const constants = source('landing/src/constants.ts');
  const guards = source('landing/src/downloadGuard.ts');
  assert.match(constants, /RELEASE_AVAILABLE = false/);
  assert.doesNotMatch(constants, /https:\/\/github\.com\/babyvibe/);
  assert.match(constants, /DOWNLOAD_URL = '#release-unavailable'/);
  assert.match(guards, /event\.preventDefault\(\)/);
  for (const file of [
    'landing/src/components/DownloadCTA.tsx',
    'landing/src/components/DownloadDropdown.tsx',
    'landing/src/components/Navbar.tsx',
    'landing/src/components/Hero.tsx',
  ]) {
    assert.match(source(file), /guardUnreleasedDownload/, file);
  }
});

test('package metadata no longer advertises the upstream release repository', () => {
  const pkg = JSON.parse(source('package.json'));
  assert.equal(pkg.name, 'org-chat');
  assert.equal(pkg.build.appId, 'com.orgvn.orgchat');
  assert.notEqual(pkg.homepage, 'https://github.com/babyvibe/deplao-builder');
});
