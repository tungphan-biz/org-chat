import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const root = new URL('../../src/services/api/routes/', import.meta.url);
const schema = new Proxy(function schema() { return schema; }, {
  get: () => schema,
  apply: () => schema,
});
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const accountAllowed = (principal, accountId) =>
  principal.accountIds === null || principal.accountIds.includes(String(accountId));
const notFound = message => { throw new ApiError(404, 'NOT_FOUND', message); };
const shared = {
  '../schema': { s: schema },
  '../types': { ApiError, route: definition => definition },
  '../auth/ApiAuth': { accountAllowed },
  './common': {
    accountParams: schema, threadParams: schema, labelIdParams: schema, notFound,
    threadTypeSchema: schema, scrub: value => value,
  },
  '../IpcInvoker': { unwrapIpcResult: value => value },
  '../channels/ChannelActions': {
    CHANNELS: { ZALO: 'zalo' }, requireOnline() {},
    unsupported() { return null; }, zaloAuth() { return {}; },
  },
  './chat': { threadTypeOf: async () => 'user' },
};
function load(name, dependencies = {}) {
  const path = fileURLToPath(new URL(name, root));
  const compiled = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports, require: id => {
      if (id in dependencies) return dependencies[id];
      if (id in shared) return shared[id];
      throw Error('Unexpected import: ' + id);
    },
    console,
  }, { filename: path, timeout: 3000 });
  return exports;
}

const labelsModule = load('labels.ts');
const labelsExtra = load('labelsExtra.ts', { './labels': labelsModule });
const workflowsModule = load('workflows.ts');
const labelHandlers = [...labelsModule.labelRoutes(), ...labelsExtra.labelExtraRoutes()];
const workflowHandlers = workflowsModule.workflowRoutes();
function handler(routes, id) {
  const result = routes.find(route => route.operationId === id);
  assert.ok(result, 'missing operation ' + id);
  return result;
}
function row(id, pageIds) {
  return { id, name: 'Test label', page_ids: pageIds, color: '#fff', text_color: '#000', emoji: 'x' };
}
const rows = [row(10, 'acctA'), row(20, 'acctB'), row(30, 'acctA,acctB'), row(40, '')];

function labelFixture(accountIds = ['acctA']) {
  const calls = [];
  const ctx = {
    principal: { kind: 'apikey', id: 'qa', accountIds },
    params: { labelId: 20 },
    body: {},
    account: async id => {
      if (!accountAllowed(ctx.principal, id)) throw new ApiError(403, 'FORBIDDEN_ACCOUNT', id);
      return { id };
    },
    call: async (channel, payload) => {
      calls.push({ channel, payload });
      return channel === 'db:getLocalLabels' ? { labels: rows } : { id: payload?.label?.id ?? 99 };
    },
  };
  const mutations = () => calls.filter(call => call.channel !== 'db:getLocalLabels');
  async function run(id, params, body) {
    ctx.params = params || { labelId: 20 };
    ctx.body = body || {};
    return handler(labelHandlers, id).handler(ctx);
  }
  return { ctx, calls, mutations, run };
}
function denied(error) { return error?.code === 'FORBIDDEN_ACCOUNT' && error?.status === 403; }

test('scoped key can neither edit nor delete labels of another account, global or mixed labels', async () => {
  const f = labelFixture();
  for (const id of [20, 30, 40]) {
    await assert.rejects(f.run('updateLabel', { labelId: id }, { name: 'no' }), denied);
    await assert.rejects(f.run('deleteLabel', { labelId: id }), denied);
  }
  assert.equal(f.mutations().length, 0);
  assert.equal((await f.run('updateLabel', { labelId: 10 }, { name: 'allowed' })).id, 10);
  assert.equal((await f.run('deleteLabel', { labelId: 10 })).deleted, true);
  assert.deepEqual(f.mutations().map(m => m.channel),
    ['db:upsertLocalLabel', 'db:deleteLocalLabel']);
});

test('scoped label creation/reassignment cannot create a global label or target foreign accounts', async () => {
  const f = labelFixture();
  await assert.rejects(f.run('createLabel', {}, { name: 'global' }), denied);
  await assert.rejects(f.run('createLabel', {}, { name: 'global', account_ids: [] }), denied);
  await assert.rejects(f.run('createLabel', {}, { name: 'foreign', account_ids: ['acctB'] }), denied);
  await assert.rejects(f.run('updateLabel', { labelId: 10 }, { account_ids: [] }), denied);
  await assert.rejects(f.run('updateLabel', { labelId: 10 }, { account_ids: ['acctA', 'acctB'] }), denied);
  assert.equal(f.mutations().length, 0);
  assert.equal((await f.run('createLabel', {}, { name: 'own', account_ids: ['acctA'] })).id, 99);
});

test('scoped key cannot toggle/reorder global or foreign labels; validate full order before mutation', async () => {
  const f = labelFixture();
  for (const id of [20, 30, 40]) {
    await assert.rejects(f.run('setLabelActive', { labelId: id }, { active: false }), denied);
  }
  await assert.rejects(f.run('reorderLabels', {}, { label_ids: [10, 20] }), denied);
  await assert.rejects(f.run('reorderLabels', {}, { label_ids: [10, 40] }), denied);
  assert.equal(f.mutations().length, 0);
  assert.equal((await f.run('reorderLabels', {}, { label_ids: [10] })).ordered, 1);
  assert.equal((await f.run('setLabelActive', { labelId: 10 }, { active: false })).active, false);
});

test('unrestricted API retains global and multi-account label management', async () => {
  const f = labelFixture(null);
  assert.equal((await f.run('createLabel', {}, { name: 'global' })).id, 99);
  assert.equal((await f.run('updateLabel', { labelId: 30 }, { name: 'edited' })).id, 30);
  assert.equal((await f.run('deleteLabel', { labelId: 40 })).deleted, true);
  assert.equal((await f.run('setLabelActive', { labelId: 40 }, { active: true })).active, true);
  assert.equal((await f.run('reorderLabels', {}, { label_ids: [10, 20, 40] })).ordered, 3);
});

const mixed = {
  id: 'mixed', name: 'Shared', description: 'test-synthetic-description-secret', pageIds: ['acctA', 'acctB'],
  nodes: [{ type: 'action', data: { privateConfig: 'test-synthetic-secret' } }],
  edges: [{ source: 'start', target: 'action' }], enabled: true,
};
const own = { ...mixed, id: 'own', name: 'Owned', pageIds: ['acctA'] };
const globalFlow = { ...mixed, id: 'global', name: 'Global', pageIds: [] };
const other = { ...mixed, id: 'other', name: 'Other', pageIds: ['acctB'] };
function workflowFixture(accountIds = ['acctA']) {
  const calls = [];
  const ctx = {
    principal: { kind: 'apikey', id: 'qa', accountIds },
    params: { workflowId: 'mixed' },
    query: {},
    body: {},
    account: async id => {
      if (!accountAllowed(ctx.principal, id)) throw new ApiError(403, 'FORBIDDEN_ACCOUNT', id);
      return { id };
    },
    call: async (channel, payload) => {
      calls.push(channel);
      if (channel === 'workflow:list') return { workflows: [mixed, own, globalFlow, other] };
      if (channel === 'workflow:get') return { workflow: { mixed, own, global: globalFlow, other }[payload.id] };
      if (channel === 'workflow:getWebhookUrl') return { webhookUrl: 'https://example.invalid/hook', token: 'test-only-token' };
      if (channel === 'workflow:getLogs') return { logs: [{ privateLog: 'test-only' }] };
      if (channel === 'workflow:cloneAll') return { count: 2 };
      return { id: 'copied', log: { result: 'test-only' } };
    },
  };
  const run = async (id, workflowId = 'mixed', body = {}) => {
    ctx.params = { workflowId };
    ctx.body = body;
    return handler(workflowHandlers, id).handler(ctx);
  };
  return { ctx, calls, run };
}

test('scoped workflow listing gives only metadata for mixed/global but full own details', async () => {
  const f = workflowFixture();
  const result = await f.run('listWorkflows');
  assert.equal(result.length, 3);
  assert.ok(!result.find(w => w.id === 'other'));
  const sharedResult = result.find(w => w.id === 'mixed');
  assert.deepEqual([...sharedResult.account_ids], ['acctA']);
  assert.equal(sharedResult.nodes.length, 0);
  assert.equal(sharedResult.edges.length, 0);
  assert.equal(sharedResult.description, '', 'mixed-account description can contain private data');
  assert.equal(result.find(w => w.id === 'global').nodes.length, 0);
  assert.equal(result.find(w => w.id === 'own').nodes.length, 1);
  f.ctx.query = { account_id: 'acctB' };
  await assert.rejects(f.run('listWorkflows'), denied);
});

test('scoped key cannot read shared/global workflow details, logs, webhook or clone', async () => {
  const f = workflowFixture();
  const ops = ['getWorkflow', 'listWorkflowRuns', 'getWorkflowWebhookUrl',
    'simulateWorkflow', 'cloneWorkflow'];
  for (const id of ops) {
    for (const workflowId of ['mixed', 'global']) {
      await assert.rejects(f.run(id, workflowId, { target_account_id: 'acctA' }), denied);
    }
  }
  assert.ok(!f.calls.some(call => ['workflow:getLogs', 'workflow:getWebhookUrl',
    'workflow:clone', 'workflow:simulate'].includes(call)));
  const tokenRoute = handler(workflowHandlers, 'getWorkflowWebhookUrl');
  assert.equal(tokenRoute.scope, 'workflow:write');
});

test('scoped bulk workflow clone cannot copy shared A+B workflows into allowed destination', async () => {
  const f = workflowFixture(['acctA', 'acctC']);
  f.ctx.params = { accountId: 'acctA' };
  f.ctx.body = { to_account_id: 'acctC' };
  await assert.rejects(
    handler(workflowHandlers, 'cloneAccountWorkflows').handler(f.ctx),
    denied,
  );
  assert.ok(!f.calls.includes('workflow:cloneAll'));
  const admin = workflowFixture(null);
  admin.ctx.params = { accountId: 'acctA' };
  admin.ctx.body = { to_account_id: 'acctC' };
  assert.equal((await handler(workflowHandlers, 'cloneAccountWorkflows').handler(admin.ctx)).cloned, 2);
});

test('fully owned workflow and unrestricted key preserve existing detail access', async () => {
  const limited = workflowFixture();
  assert.equal((await limited.run('getWorkflow', 'own')).nodes.length, 1);
  assert.equal((await limited.run('listWorkflowRuns', 'own')).length, 1);
  const unrestricted = workflowFixture(null);
  assert.equal((await unrestricted.run('getWorkflow', 'mixed')).nodes.length, 1);
  assert.equal((await unrestricted.run('getWorkflow', 'global')).nodes.length, 1);
  assert.equal((await unrestricted.run('getWorkflowWebhookUrl', 'global')).token, 'test-only-token');
  assert.equal((await unrestricted.run('listWorkflows')).length, 4);
});
