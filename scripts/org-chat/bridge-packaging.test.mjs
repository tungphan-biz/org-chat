// Regression guard for Electron Builder native bridge packaging.
// Creates disposable synthetic binaries and exercises electron-builder's
// actual FileMatcher/copyFiles logic: no customer sessions, no live builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getFileMatchers, copyFiles } = require('app-builder-lib/out/fileMatcher');
const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const build = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).build;
const source = 'src/bridge-e2ee/build/';
const binaries = {
  mac: ['fbchat-bridge-e2ee', 'fbchat-login-bridge'],
  linux: ['fbchat-bridge-e2ee', 'fbchat-login-bridge'],
  win: ['fbchat-bridge-e2ee.exe', 'fbchat-login-bridge.exe'],
};

test('only platform-specific exact-name bridge executables are selected', () => {
  assert.ok(Array.isArray(build.extraResources));
  assert.equal(
    build.extraResources.filter(entry => entry?.from === source).length,
    0,
    'common extraResources must not copy the whole bridge build directory',
  );
  for (const [platform, expected] of Object.entries(binaries)) {
    const entries = build[platform]?.extraResources?.filter(entry => entry?.from === source) || [];
    assert.equal(entries.length, 1, `${platform} must define one bridge FileSet`);
    assert.equal(entries[0].to, '.');
    assert.deepEqual(entries[0].filter, expected, `${platform} must whitelist only its two executables`);
  }
});

test('electron-builder really excludes legacy and cross-platform Go binary backups', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'org-chat-pack-guard-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const from = join(temp, source);
  mkdirSync(from, { recursive: true });
  const candidates = [
    ...new Set([...Object.values(binaries).flat(),
      'fbchat-bridge-e2ee.before-signal-retry-20261113',
      'fbchat-bridge-e2ee.signal-wire-mac-v023-20261114',
      'fbchat-bridge-e2ee.next',
      'fbchat-login-bridge.backup',
      'private-session.json',
    ]),
  ];
  for (const name of candidates) writeFileSync(join(from, name), 'synthetic test bytes');

  for (const [platform, expected] of Object.entries(binaries)) {
    const output = join(temp, 'out', platform);
    const resources = join(output, 'resources');
    mkdirSync(resources, { recursive: true });
    const common = {
      // Include any accidental common bridge entry, but avoid other optional
      // app resources not present in this throwaway test project.
      extraResources: (build.extraResources || []).filter(entry => entry?.from === source),
    };
    const options = {
      defaultSrc: temp,
      globalOutDir: output,
      customBuildOptions: build[platform],
      macroExpander: str => str,
    };
    const matchers = getFileMatchers(common, 'extraResources', resources, options);
    assert.ok(matchers, `missing extraResources for ${platform}`);
    await copyFiles(matchers, undefined, false);
    const copied = readdirSync(resources).sort();
    assert.deepEqual(copied, [...expected].sort(), `${platform} packed extra binaries`);
  }
});
