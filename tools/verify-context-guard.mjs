import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { MCPServer } from '../dist/brain/mcp-server.js';
import { addProjectKnowledge, projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const query = 'checkout replay';
const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
  protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'Codex', version: 'fixture' },
} };
const brief = (args, id) => ({ jsonrpc: '2.0', id, method: 'tools/call',
  params: { name: 'project_brief', arguments: { query, ...args } } });
const headroom = (remainingTokens, reserveTokens) => ({ remainingTokens, reserveTokens });

async function fixture(t) {
  const parent = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(parent, 'shadow-context-guard-'));
  const store = projectStorage(root);
  const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
  const policy = new ProjectPolicyStore(root, store.projectId);
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  t.after(async () => {
    await brain.shutdown();
    assert.equal(realpathSync.native(root), root);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  await addProjectKnowledge(root, brain, {
    title: 'Checkout replay marker', source: 'docs/fixture.md',
    content: 'Use the fixture charge. '.repeat(48) + 'End of the example.',
  });
  function stdio(...calls) {
    const input = [initialize, { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' }, ...calls.map((args, index) => brief(args, index + 3))];
    const child = spawnSync(process.execPath, [cli, 'mcp', root, '--stdio', '--db', store.storagePath], {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 4 * 1024 * 1024,
      input: input.map(request => JSON.stringify(request)).join('\n') + '\n',
      env: { ...process.env, SHADOW_BRAIN_DIRECTORY_HOME: join(root, 'registry') },
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    const replies = child.stdout.trim().split(/\r?\n/u).map(line => JSON.parse(line));
    assert.deepEqual(replies.map(r => r.id), input.filter(r => r.id).map(r => r.id));
    const schema = replies[1].result.tools.find(tool => tool.name === 'project_brief').inputSchema;
    assert.equal(schema.properties.remainingTokens.minimum, 1);
    assert.equal(schema.properties.reserveTokens.minimum, 0);
    assert.deepEqual(schema.required, ['query']);
    return replies.slice(2);
  }
  return { brain, store, settings, policy, stdio };
}

function text(reply) {
  assert.equal(reply.error, undefined, JSON.stringify(reply.error));
  assert.ok(!reply.result.isError);
  assert.equal(reply.result.structuredContent, undefined);
  return reply.result.content[0].text;
}

test('stdio preserves the ordinary response and bounds the exact rendered brief at the inclusive threshold', async t => {
  const { stdio } = await fixture(t);
  const [normal, roomy, minimum, requested, unicode] = stdio(
    {}, headroom(2_000_000, 0), headroom(700, 500), { ...headroom(12000, 0), tokenBudget: 200 },
    { ...headroom(400, 200), query: 'checkout replay \u{1f4e6}' },
  ).map(text);
  assert.ok(estimateAdaptiveTokens(normal) > 200);
  assert.equal(roomy, normal);
  assert.equal(minimum, requested);
  for (const output of [minimum, unicode]) {
    assert.match(output, /Checkout replay marker/);
    assert.ok(estimateAdaptiveTokens(output) <= 200);
  }
});

test('stdio withholds all project details below 200 tokens and records no delivered IDs', async t => {
  const { stdio, store } = await fixture(t);
  const replies = stdio(headroom(1200, 1001), headroom(200, 200), headroom(1, 2_000_000),
    { ...headroom(1200, 0), tokenBudget: 0 }, { ...headroom(1200, 0), tokenBudget: 199 });
  for (const reply of replies) {
    assert.match(text(reply), /withheld.*fresh session/i);
    assert.doesNotMatch(JSON.stringify(reply), /checkout|fixture|session_resume|shadow-context-guard/i);
  }
  const events = JSON.parse(readFileSync(store.journalPath, 'utf8')).events
    .filter(event => event.kind === 'tool-end' && event.tool === 'project_brief');
  assert.equal(events.length, replies.length);
  assert.ok(events.every(event => !event.contextMemoryIds?.length));
});

test('stdio rejects incomplete, invalid and out-of-range input before any budget shortcut', async t => {
  const { stdio } = await fixture(t);
  const bad = [{ remainingTokens: 250 }, { reserveTokens: 0 }, headroom(0, 0), headroom(5, -1), headroom(2_000_001, 2),
    headroom(3, 2_000_001), headroom(1.1, 1), headroom(1, 0.2), headroom('400', 100), headroom(5, null),
    { ...headroom(1, 1), query: '' }, { ...headroom(1, 0), query: 'q'.repeat(4097) },
    { ...headroom(1, 1), tokenBudget: 12001 }, { ...headroom(1, 1), tokenBudget: null }, { ...headroom(1, 1), extra: 1 }];
  for (const reply of stdio(...bad)) assert.equal(reply.error?.code, -32602, JSON.stringify(reply));
});

test('stdio still enforces receiver limits, disabled context and revoked access', async t => {
  const { stdio, policy, settings } = await fixture(t);
  await policy.update({ kind: 'set-recall', expectedRevision: 0, recall: {
    ageDays: 0, importance: 0, sources: false, conflicts: false, diversify: false,
    agents: [{ tool: 'codex', tokens: 213, entries: 2, handoffs: true }],
  } });
  const [capped] = stdio(headroom(6000, 2000)).map(text);
  assert.match(capped, /Checkout replay marker/);
  assert.ok(estimateAdaptiveTokens(capped) <= 213);
  await settings.update({ contextAssembly: false }, settings.get().revision);
  assert.equal(text(stdio(headroom(1000, 20))[0]), 'Context assembly is disabled.');
  await policy.update({ kind: 'set-tool-participation', tool: 'codex', enabled: false, expectedRevision: policy.get().revision });
  for (const reply of stdio(headroom(1, 0), headroom(500, 20))) assert.equal(reply.error?.code, -32003);
});

test('loopback HTTP project_brief uses the same guard and validation as stdio', async t => {
  const { brain, store, settings, stdio } = await fixture(t);
  const authToken = randomUUID();
  const server = new MCPServer(null, { toolProfile: 'memory', host: '127.0.0.1', port: 0, authToken },
    { brain, settings, projectDir: store.root, projectId: store.projectId, localProject: true });
  const args = [headroom(101, 100), headroom(901, 701), { reserveTokens: 1 }];
  const expected = stdio(...args);
  await server.start();
  try {
    const url = 'http://127.0.0.1:' + server.server.address().port + '/mcp';
    const send = async request => {
      const response = await fetch(url, { method: 'POST', body: JSON.stringify(request),
        headers: { Authorization: 'Bearer ' + authToken, 'Content-Type': 'application/json' } });
      assert.equal(response.status, 200);
      return response.json();
    };
    await send(initialize);
    for (const [index, input] of args.entries()) assert.deepEqual(await send(brief(input, index + 3)), expected[index]);
  } finally {
    await server.stop();
    await server.finishMemorySession();
  }
});
