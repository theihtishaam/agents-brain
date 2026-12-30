import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changeCheckpoint } from '../dist/brain/checkpoint-store.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const name = 'project_checkpoint_recall';
const scope = { task: 'cart', session: 'sprint' };
async function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const temp = mkdtempSync(join(home, 'asb-mcp-checkpoint-'));
  t.after(() => {
    assert.equal(dirname(temp), home);
    assert.equal(realpathSync.native(temp), temp);
    rmSync(temp, { recursive: true, maxRetries: 3 });
  });
  const root = join(temp, 'sample repository');
  mkdirSync(root);
  const file = join(root, 'source.txt');
  writeFileSync(file, 'source-marker');
  const store = projectStorage(root);
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  await settings.update({ activityRecording: false });
  const policy = new ProjectPolicyStore(root, store.projectId);
  const relay = includeNotes => policy.update({ kind: 'set-relay', expectedRevision: policy.get().revision,
    relay: { days: 7, includeNotes } });
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SHADOW_BRAIN|NODE_|MCP_)/i.test(k))),
    HOME: temp, USERPROFILE: temp, SHADOW_BRAIN_DIRECTORY_HOME: join(temp, 'registry'),
  };
  const run = (args, input = '') => {
    const p = spawnSync(process.execPath, args, { cwd: root, env, input, encoding: 'utf8', timeout: 20000, windowsHide: true });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  };
  const recipe = target => JSON.parse(run([cli, 'project', 'config', '.', '--target', target]));
  const config = recipe('vscode');
  const native = JSON.parse(config.content).mcpServers.shadow_brain;
  function request(client, args = native.args, extra = {}) {
    const messages = [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: client, version: '1' } } },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: { name, arguments: { ...scope, tokens: 96, query: 'refund', ...extra } } },
      { id: 4, method: 'tools/call', params: { name, arguments: { ...scope, restore: 1 } } },
    ].map(row => JSON.stringify({ jsonrpc: '2.0', ...row })).join('\n') + '\n';
    const [, list, reply, illegal] = run(args, messages).split('\n').map(line => JSON.parse(line));
    assert.ok(illegal.error);
    assert.doesNotMatch(JSON.stringify(reply), /private-marker|source-marker|source\.txt|[0-9a-f]{64}/iu);
    return { tool: list.result.tools.find(x => x.name === name), reply };
  }
  const save = (revision, share, agent = 'Codex') => changeCheckpoint(root, scope, revision,
    { action: 'save', watch: ['source.txt'], agent, next: share ? 'Check total.' : 'private-marker',
      notes: [share ? 'One refund per invoice.' : 'refund private-marker'], rules: ['No public release.'], share });
  return { config, native, recipe, relay, request, save, file, settings, store };
}

test('native and legacy VS Code descriptors launch the real project-pinned stdio server', async t => {
  const { config, native, recipe, relay, request, save } = await fixture(t);
  assert.equal(config.filename, '.mcp.json');
  assert.equal(native.type, 'stdio');
  assert.ok(native.tools.includes(name));
  const legacy = recipe('vscode-legacy');
  assert.equal(legacy.filename, '.vscode/mcp.json');
  assert.deepEqual(JSON.parse(legacy.content).servers.shadow_brain.args, native.args);
  await relay(true);
  save(0, false);
  save(1, true);
  for (const [client, launch] of [['VS Code', native], ['GitHub Copilot', JSON.parse(legacy.content).servers.shadow_brain],
    ['Future Editor', JSON.parse(recipe('portable').content).mcpServers.shadow_brain]]) {
    const { tool, reply } = request(client, launch.args);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.match(reply.result.content[0].text, /No public release.*\nNote One refund/s);
    assert.doesNotMatch(reply.result.content[0].text, /Historical/);
  }
});

test('notes require explicit policy and per-checkpoint opt-in, no fallback to another session', async t => {
  const { save, relay, request, file, settings } = await fixture(t);
  save(0, true);
  const denied = client => {
    const { tool, reply } = request(client);
    assert.equal(tool, undefined);
    assert.ok(reply.error);
  };
  denied('VS Code');
  await relay(false);
  denied('VS Code');
  await relay(true);
  denied('anonymous');
  const read = opts => request('VS Code', undefined, opts).reply.result.content[0].text;
  assert.match(read({ session: 'other' }), /No active/);
  assert.match(read({ tokens: 16 }), /Held/);
  writeFileSync(file, 'changed');
  assert.match(read(), /Stale/);
  save(1, false);
  assert.match(read(), /No active/);
  await settings.update({ checkpointContext: false });
  denied('VS Code');
});

test('blocked checkpoint authors and configured hosts have no access', async t => {
  const { save, relay, request, store } = await fixture(t);
  save(0, true);
  await relay(true);
  const connections = new WorkspaceConnections(store.root, store.projectId);
  connections.apply({ kind: 'set-allowed', id: 'codex', enabled: false, expectedRevision: 0 });
  assert.match(request('VS Code').reply.result.content[0].text, /No active/);
  connections.apply({ kind: 'set-allowed', id: 'vscode', enabled: false, expectedRevision: 1 });
  assert.ok(request('Future Editor').reply.error);
});
