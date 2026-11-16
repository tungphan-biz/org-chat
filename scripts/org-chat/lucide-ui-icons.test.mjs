import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '../..');
const file = join(root, 'src/ui/components/common/icons.tsx');
const source = readFileSync(file, 'utf8');
const require = createRequire(import.meta.url);

function loadLegacyIconFacade() {
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: file,
  }).outputText;
  // Compile into a normal module so require('lucide-react') resolves
  // from Org-Chat, without writing executable temporary artifacts.
  const Module = require('node:module');
  const compiled = new Module(file);
  compiled.filename = file;
  compiled.paths = Module._nodeModulePaths(dirname(file));
  compiled._compile(js, file);
  return compiled.exports;
}

test('141 legacy UI icon exports render actual Lucide icons', () => {
  assert.match(source, /from 'lucide-react'/);
  assert.equal(require('../..' + '/package.json').dependencies['lucide-react'], '^1.73.0');
  const exports = loadLegacyIconFacade();
  const components = Object.entries(exports).filter(([name]) => name.endsWith('Icon'));
  assert.equal(components.length, 141);
  for (const [name, component] of components) {
    assert.equal(typeof component, 'function', name);
    const html = renderToStaticMarkup(React.createElement(component, { 'data-icon': name }));
    assert.match(html, /<svg\b/, name);
    assert.match(html, /width="20"/, name);
    assert.match(html, /height="20"/, name);
    assert.match(html, /aria-hidden="true"/, name);
  }
});

test('legacy size remains Tailwind-like units: 4 means 16px, not 4px', () => {
  const { ChatIcon, SendIcon, CloseIcon } = loadLegacyIconFacade();
  for (const component of [ChatIcon, SendIcon, CloseIcon]) {
    const html = renderToStaticMarkup(React.createElement(component, { size: 4, className: 'w-4 h-4 text-muted-foreground' }));
    assert.match(html, /width="16"/);
    assert.match(html, /height="16"/);
    assert.ok(html.includes('w-4 h-4 text-muted-foreground'), 'Lucide must preserve caller CSS classes');
    assert.match(html, /stroke="currentColor"/);
  }
});

test('platform identity marks remain independent from Lucide action icons', () => {
  const badge = readFileSync(join(root, 'src/ui/components/common/avatars/ChannelBadge.tsx'), 'utf8');
  for (const symbol of ['ZaloIcon','FacebookIcon','TelegramIcon']) {
    assert.match(badge, new RegExp('export function ' + symbol));
  }
});

test('no unreviewed inline SVG inside clickable controls', () => {
  const allowedFiles = new Map([
    ['src/ui/components/common/profile/FBUserProfilePopup.tsx', 1],
    ['src/ui/components/dashboard/Dashboard.tsx', 2],
    ['src/ui/components/layout/sidebar/Sidebar.tsx', 0],
    ['src/ui/components/layout/topbar/TopBar.tsx', 5],
  ]);
  const exceptions = [];
  function visitDirectory(dir) {
    for (const e of readdirSync(dir,{withFileTypes:true})) {
      const path = join(dir,e.name);
      if (e.isDirectory()) visitDirectory(path);
      else if (/\.tsx$/.test(path) && !/\.(?:test|spec)\.tsx$/.test(path) && !path.endsWith('/common/icons.tsx')) {
        const rel = path.slice(root.length + 1);
        const sf = ts.createSourceFile(path, readFileSync(path,'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
        function visit(node) {
          if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'svg') {
            let parent = node.parent;
            while (parent) {
              if (ts.isJsxElement(parent)) {
                const el = parent.openingElement;
                const attrs = el.attributes.properties;
                if (el.tagName.getText(sf) === 'button' ||
                    attrs.some(a => a.name?.text === 'onClick' || a.name?.text === 'onPointerDown')) {
                  exceptions.push(rel);
                  break;
                }
              }
              parent = parent.parent;
            }
          }
          ts.forEachChild(node, visit);
        }
        visit(sf);
      }
    }
  }
  visitDirectory(join(root, 'src/ui'));
  assert.ok(exceptions.length <= 8, 'Unexpected inline button SVGs: ' + JSON.stringify(exceptions));
  for (const rel of exceptions) {
    assert.ok(allowedFiles.has(rel), 'Unexpected native/brand SVG inside action: ' + rel);
  }
});
