#!/usr/bin/env node
/**
 * Safe Org-Chat visual rebrand. Only whole-word brand copy in UI and landing page.
 * Never change legacy storage keys, API names, SDK globals, URL schemes,
 * database filenames, the upstream changelog archive or copyright notices.
 *
 * Usage:
 *   node scripts/org-chat/rebrand-visible-ui.mjs --apply
 *   node scripts/org-chat/rebrand-visible-ui.mjs --check
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const uiRoots = [
  join(root, 'src/ui'), join(root, 'landing/src'),
  join(root, 'src/services/api/openapi'), join(root, 'src/services/api/routes'),
];
const apply = process.argv.includes('--apply');
const check = process.argv.includes('--check');
if (apply === check) throw new Error('Choose exactly one: --apply or --check');

const exceptions = new Set([
  'src/ui/components/settings/changelog/ChangelogSettings.tsx', // historical upstream notes
  'src/ui/components/settings/introduction/PolicyPanel.tsx', // original author in privacy disclosures
]);
// Preserve compatibility with on-wire X-Deplao-* header names until API migration.
const legacyHeader = /X-Deplao-[A-Za-z0-9-]+/g;
const visibleBrand = /(?<![A-Za-z0-9_])Deplao(?![A-Za-z0-9_])/g;
let touched = 0;
let occurrences = 0;
const changed = [];

function scan(directory) {
  for (const d of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, d.name);
    if (d.isDirectory()) { scan(full); continue; }
    if (!d.isFile() || !/\.tsx?$/.test(d.name)) continue;
    const rel = relative(root, full).replaceAll('\\', '/');
    if (exceptions.has(rel)) continue;

    const oldText = readFileSync(full, 'utf8');
    const headers = [];
    const protectedText = oldText.replace(legacyHeader, (header) => {
      const index = headers.push(header) - 1;
      return `@@LEGACY_HEADER_${index}@@`;
    });
    const found = [...protectedText.matchAll(visibleBrand)];
    if (!found.length) continue;
    const revised = protectedText.replaceAll(visibleBrand, 'Org-Chat')
      .replace(/@@LEGACY_HEADER_(\d+)@@/g, (_match, index) => headers[Number(index)]);
    if (revised === oldText) continue;
    occurrences += found.length;
    touched++;
    changed.push({ file: rel, count: found.length });
    if (apply) writeFileSync(full, revised, 'utf8');
  }
}
for (const directory of uiRoots) scan(directory);
console.log(JSON.stringify({ mode: apply ? 'apply' : 'check', files: touched, labels: occurrences, changed }, null, 2));
if (check && touched) process.exitCode = 1;
