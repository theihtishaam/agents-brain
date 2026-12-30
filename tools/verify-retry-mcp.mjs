import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { MCPServer } from '../dist/brain/mcp-server.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { recordAttempt } from '../dist/brain/retry.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';

const name = 'project_retry_check';
const task = 'cart-12_total';

async function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'sb-retry-mcp-'));
  const prior = process.env.SHADOW_BRAIN_DIRECTORY_HOME;
  process.env.SHADOW_BRAIN_DIRECTORY_HOME = join(root, 'registry');
  const servers = [];
  let brain;
  t.after(async () => {
    try {
      for (const server of servers) await server.finishMemorySession();
      await brain?.shutdown();
    } finally {
      if (prior === undefined) delete process.env.SHADOW_BRAIN_DIRECTORY_HOME;
      else process.env.SHADOW_BRAIN_DIRECTORY_HOME = prior;
      assert.equal(realpathSync.native(root), root);
      assert.equal(dirname(root), home);
      assert.ok(basename(root).startsWith('sb-retry-mcp-'));
      rmSync(root, { recursive: true, maxRetries: 3 });
    }
  });
  const store = projectStorage(root);
  brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
  await brain.init();
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  await settings.update({ activityRecording: false });
  const policy = new ProjectPolicyStore(root, store.projectId);
  const connections = new WorkspaceConnections(root, store.projectId);
  const enableRelay = () => policy.update({ kind: 'set-relay', expectedRevision: policy.get().revision,
    relay: { days: 7, includeNotes: false } });
  function client(local = true, profile = 'memory') {
    const server = new MCPServer(null, { toolProfile: profile, authToken: '' }, {
      brain, settings, ...(local ? { localProject: true, projectDir: root, projectId: store.projectId } : {}),
    });
    servers.push(server);
    const rpc = (method, params = {}) => server.handleRequest({ jsonrpc: '2.0', id: 1, method, params });
    const call = (args = { task }) => rpc('tools/call', { name, arguments: args });
    const tool = async () => (await rpc('tools/list')).result.tools.find(entry => entry.name === name);
    const denied = async () => {
      assert.equal(await tool(), undefined);
      assert.ok((await call()).error);
    };
    return { call, tool, denied, initialize: (host = 'OpenCode') => rpc('initialize', { clientInfo: { name: host } }) };
  }
  return { root, settings, policy, connections, client, enableRelay };
}

test('only a named, initialized project-local memory client with relay can read task history', async t => {
  const { client, enableRelay, policy } = await fixture(t);
  const local = client();
  await local.initialize();
  await local.denied();
  await enableRelay();
  const tool = await local.tool();
  assert.equal(tool.name, name);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.destructiveHint, false);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.deepEqual(tool.inputSchema, {
    type: 'object', required: ['task'], additionalProperties: false,
    properties: { task: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9][a-z0-9_-]{0,63}$' } },
  });
  assert.deepEqual((await local.call()).result.structuredContent,
    { task, status: 'unseen', attempts: [], watched: [], checks: [], matches: 0, cycle: false });
  const uninitialized = client();
  await uninitialized.denied();
  await uninitialized.initialize('');
  await uninitialized.denied();
  for (const other of [client(false), client(true, 'full')]) {
    await other.initialize();
    await other.denied();
  }
  await policy.update({ kind: 'set-relay', expectedRevision: policy.get().revision, relay: null });
  await local.denied();
});

test('the task slug is bounded and callers cannot override commands or the project', async t => {
  const { client, enableRelay } = await fixture(t);
  await enableRelay();
  const local = client();
  await local.initialize();
  for (const slug of ['x', '9' + '_'.repeat(63)]) {
    assert.equal((await local.call({ task: slug })).result.structuredContent.task, slug);
  }
  const invalid = [null, false, 12, '', '_bad', '-bad', 'Upper', 'a\n', '../other', 'a'.repeat(65)];
  for (const args of [{}, ...invalid.map(value => ({ task: value })), { task, projectDir: '.' }, { task, directory: '.' },
    { task, argv: ['node'] }, { task, command: 'node' }, { task, script: 'check.mjs' }, { task, agent: 'codex' }]) {
    assert.equal((await local.call(args)).error.code, -32602);
  }
});

test('receiver controls and workspace exclusions take effect on a live connection', async t => {
  const { client, enableRelay, settings, policy, connections } = await fixture(t);
  await enableRelay();
  const local = client();
  await local.initialize('Codex');
  assert.ok(await local.tool());
  for (const flag of ['contextAssembly', 'checkpointContext']) {
    await settings.update({ [flag]: false });
    await local.denied();
    await settings.update({ [flag]: true });
  }
  await policy.update({ kind: 'set-recall', expectedRevision: policy.get().revision, recall: {
    ageDays: 0, importance: 0, sources: false, conflicts: false, diversify: false,
    agents: [{ tool: 'codex', tokens: 1000, entries: 3, handoffs: false }],
  } });
  await local.denied();
  await policy.update({ kind: 'set-recall', expectedRevision: policy.get().revision, recall: null });
  await policy.update({ kind: 'set-project-participation', expectedRevision: policy.get().revision, enabled: false });
  await local.denied();
  await policy.update({ kind: 'set-project-participation', expectedRevision: policy.get().revision, enabled: true });
  assert.ok(await local.tool());
  connections.apply({ kind: 'set-allowed', id: 'codex', enabled: false, expectedRevision: 0 });
  await local.denied();
});

test('the closest visible pass is reported without rerunning checks or disclosing blocked attempts', async t => {
  const { root, client, enableRelay, policy, connections } = await fixture(t);
  await enableRelay();
  const local = client();
  await local.initialize();
  writeFileSync(join(root, 'check.mjs'), `import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync('calls.txt', 'x');
process.exitCode = readFileSync('code.txt', 'utf8') === 'private-source-good' ? 0 : 1;
`);
  const record = (agent, value) => {
    writeFileSync(join(root, 'code.txt'), value);
    recordAttempt(root, { task, agent, watched: ['code.txt'], checks: ['check.mjs'],
      argv: [process.execPath, 'check.mjs', 'private-argument'] });
  };
  record('claude-code', 'private-source-good');
  record('codex', 'private-source-bad');
  const first = (await local.call()).result;
  const report = first.structuredContent;
  assert.equal(report.status, 'known-failure');
  assert.deepEqual(report.watched, ['code.txt']);
  assert.deepEqual(report.checks, ['check.mjs']);
  assert.deepEqual(report.closestPass, { number: 1, agent: 'claude-code', changed: ['code.txt'] });
  assert.equal(report.attempts.length, 2);
  assert.deepEqual(JSON.parse(first.content[0].text), report);
  assert.doesNotMatch(JSON.stringify(first), /private-source|private-argument|[a-f0-9]{64}|argv|digest/i);
  assert.deepEqual((await local.call()).result, first);
  connections.apply({ kind: 'set-allowed', id: 'claude-code', enabled: false, expectedRevision: 0 });
  const filtered = (await local.call()).result;
  assert.deepEqual(filtered.structuredContent.attempts.map(row => [row.number, row.agent, row.exitCode]), [[1, 'codex', 1]]);
  assert.equal(filtered.structuredContent.closestPass, undefined);
  assert.doesNotMatch(JSON.stringify(filtered), /claude-code/);
  await policy.update({ kind: 'set-tool-participation', expectedRevision: policy.get().revision, tool: 'codex', enabled: false });
  const hidden = (await local.call()).result;
  assert.deepEqual(hidden.structuredContent,
    { task, status: 'unseen', attempts: [], watched: [], checks: [], matches: 0, cycle: false });
  assert.doesNotMatch(JSON.stringify(hidden), /codex|claude-code|code\.txt|check\.mjs/);
  assert.equal(readFileSync(join(root, 'calls.txt'), 'utf8'), 'xx');
});

test('relay hides old and future observations and bounds the visible timeline', async t => {
  const { root, client, enableRelay, policy } = await fixture(t);
  await enableRelay();
  const local = client();
  await local.initialize();
  writeFileSync(join(root, 'src.txt'), 'ok');
  writeFileSync(join(root, 'check.mjs'), 'process.exitCode=0;');
  for (const agent of ['codex', 'claude-code']) {
    recordAttempt(root, { task, agent, watched: ['src.txt'], checks: ['check.mjs'], argv: [process.execPath, 'check.mjs'] });
  }
  await policy.update({ kind: 'set-recall', expectedRevision: policy.get().revision, recall: {
    ageDays: 0, importance: 0, sources: false, conflicts: false, diversify: false, tests: false,
    agents: [{ tool: 'opencode', tokens: 1000, entries: 1, handoffs: true }],
  } });
  const bounded = (await local.call()).result.structuredContent;
  assert.equal(bounded.attempts.length, 1);
  assert.equal(bounded.omittedAttempts, 1);
  const file = join(root, '.shadow-brain', 'retries', 'task-' + task + '.json');
  const log = JSON.parse(readFileSync(file, 'utf8'));
  log.history[0].at = new Date(Date.now() - 8 * 86400000).toISOString();
  log.history[1].at = new Date(Date.now() + 86400000).toISOString();
  writeFileSync(file, JSON.stringify(log));
  const held = (await local.call()).result.structuredContent;
  assert.deepEqual(held, { task, status: 'unseen', attempts: [], watched: [], checks: [], matches: 0, cycle: false });
});
