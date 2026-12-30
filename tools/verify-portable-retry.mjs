import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const task = 'portable-check';
const tool = 'project_retry_check';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

async function fixture(t) {
  const temp = realpathSync.native(tmpdir());
  const dir = mkdtempSync(join(temp, 'asb-portable-'));
  t.after(() => {
    assert.equal(realpathSync.native(dir), dir);
    assert.equal(dirname(dir), temp);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const root = join(dir, 'project with spaces');
  mkdirSync(root);
  const store = projectStorage(root);
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  await settings.update({ activityRecording: false });
  const policy = new ProjectPolicyStore(root, store.projectId);
  const update = command => policy.update({ ...command, expectedRevision: policy.get().revision });
  const relay = enabled => update({ kind: 'set-relay', relay: enabled ? { days: 7, includeNotes: false } : null });
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SHADOW_BRAIN|NODE_|MCP_)/i.test(key))),
    HOME: dir, USERPROFILE: dir, SHADOW_BRAIN_DIRECTORY_HOME: join(dir, 'registry'),
  };
  const run = (args, input = '') => spawnSync(process.execPath, [cli, ...args], {
    cwd: root, env, input, encoding: 'utf8', windowsHide: true, timeout: 20_000, maxBuffer: 4 * 1024 * 1024,
  });

  // Write both observations via the real CLI. MCP lookups must never add to calls.txt.
  writeFileSync(join(root, 'check.mjs'), `import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync('calls.txt', 'x');
process.exitCode = readFileSync('value.txt', 'utf8') === 'private-pass' ? 0 : 1;
`);
  for (const [agent, slug, value, code] of [['Cursor', 'cursor', 'private-pass', 0], ['Gemini CLI', 'gemini-cli', 'private-fail', 1]]) {
    writeFileSync(join(root, 'value.txt'), value);
    const child = run(['project', 'retry', '--task', task, '--agent', agent, '--watch', 'value.txt',
      '--check-file', 'check.mjs', '--run', '--json', '--', process.execPath, 'check.mjs', 'private-argument']);
    assert.equal(child.status, code, child.stderr);
    assert.equal(JSON.parse(child.stdout).attempts.at(-1).agent, slug);
  }

  function request(name, { version = versions[0], db = store.storagePath, flags, extra = [] } = {}) {
    const input = [
      { id: 1, method: 'server/discover', params: { _meta: { protocolVersion: '2026-07-28' } } },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name, version: '1' } } },
      { method: 'notifications/initialized' },
      { id: 4, method: 'tools/list' },
      { id: 5, method: 'tools/call', params: { name: tool, arguments: { task } } },
      { id: 6, method: 'tools/call', params: { name: tool, arguments: { task, command: 'check.mjs' } } },
    ].map(row => JSON.stringify({ jsonrpc: '2.0', ...row })).join('\n') + '\n';
    const result = run(['mcp', '--stdio', root, '--db', db, ...(flags ? ['--settings', flags] : []), ...extra], input);
    assert.equal(result.status, 0, result.stderr);
    const replies = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(replies.map(r => r.id), [1, 2, 3, 4, 5, 6]);
    const [discover, early, init, list, call, override] = replies;
    assert.equal(discover.error.code, -32601);
    assert.equal(early.error.code, -32002);
    assert.equal(init.result.protocolVersion, version);
    assert.ok(override.error);
    assert.doesNotMatch(JSON.stringify(call), /private-argument|private-pass|private-fail|[a-f0-9]{64}/i);
    return { listed: list.result.tools.some(item => item.name === tool), call };
  }
  function read(name, options) {
    const { listed, call } = request(name, options);
    assert.ok(listed, name);
    assert.equal(call.error, undefined, name);
    assert.deepEqual(JSON.parse(call.result.content[0].text), call.result.structuredContent);
    return call.result.structuredContent;
  }
  function denied(name, options) {
    const { listed, call } = request(name, options);
    assert.equal(listed, false, name);
    assert.ok(call.error, name);
  }
  const unchanged = () => assert.equal(readFileSync(join(root, 'calls.txt'), 'utf8'), 'xx');
  return { dir, root, store, run, read, denied, unchanged, settings, update, relay };
}

test('CLI accepts new display names, preserves slugs and holds a repeat without launching a second check', async t => {
  const { root, run, unchanged } = await fixture(t);
  const attempt = (agent, label = 'custom-client') => run(['project', 'retry', '--task', label, '--agent', agent,
    '--watch', 'value.txt', '--check-file', 'check.mjs', '--run', '--json', '--', process.execPath, 'check.mjs']);
  for (const bad of ['*', 'MCP Client', 'anonymous.', 'unknown', '../editor', 'editor\n', 'a'.repeat(65)]) {
    const rejected = attempt(bad);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /named agent/);
  }
  assert.match(attempt('Future Editor 42', 'Not a slug').stderr, /lowercase/);
  unchanged();
  const failed = attempt('Future Editor 42');
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /Recorded the check result/);
  assert.equal(JSON.parse(failed.stdout).attempts[0].agent, 'future-editor-42');
  const held = attempt('Another Editor');
  assert.equal(held.status, 3, held.stderr);
  assert.match(held.stderr, /Held a repeated failure/);
  assert.deepEqual(JSON.parse(held.stdout), JSON.parse(failed.stdout));
  assert.equal(readFileSync(join(root, 'calls.txt'), 'utf8'), 'xxx');
  writeFileSync(join(root, 'value.txt'), 'private-pass');
  const scoped = attempt('@acme/Editor.Agent');
  assert.equal(scoped.status, 0, scoped.stderr);
  assert.equal(JSON.parse(scoped.stdout).attempts.at(-1).agent, 'acme-editor-agent');
  const slug = attempt('existing_agent_17');
  assert.equal(slug.status, 0, slug.stderr);
  assert.equal(JSON.parse(slug.stdout).attempts.at(-1).agent, 'existing_agent_17');
});

test('named stdio clients on four negotiated protocol versions share CLI observations in the same project', async t => {
  const { read, relay, unchanged } = await fixture(t);
  await relay(true);
  // Simulated handshake names, not installations or end-to-end tests of vendor clients.
  const names = ['Cursor', 'Gemini CLI', 'Windsurf', 'Claude Code', 'Codex', 'OpenCode', 'VS Code', 'Roo Code',
    'Kilo', 'Cline', 'DeepSeek', 'OpenClaw', 'Future Editor 42', '@acme/Editor.Agent'];
  for (const [index, name] of names.entries()) {
    const report = read(name, { version: versions[index % versions.length] });
    assert.equal(report.status, 'known-failure', name);
    assert.deepEqual(report.attempts.map(row => row.agent), ['cursor', 'gemini-cli'], name);
    assert.equal(report.closestPass.agent, 'cursor', name);
  }
  unchanged();
});

test('anonymous, unpinned and disabled clients cannot read retries or override the project settings', async t => {
  const { dir, store, run, denied, settings, relay, unchanged } = await fixture(t);
  denied('Cursor');
  await relay(true);
  for (const name of ['mcp-client', 'anonymous', '*']) denied(name);
  denied('anonymous', { extra: ['--client-id', 'codex'] });
  denied('anonymous.');
  denied('Future Editor', { db: join(dir, 'unbound.json') });
  const other = join(dir, 'other');
  mkdirSync(other);
  const crossed = run(['mcp', other, '--stdio', '--db', store.storagePath]);
  assert.notEqual(crossed.status, 0);
  assert.match(crossed.stderr, /selected project/);
  const alternate = new FeatureSettingsStore({ filePath: join(dir, 'alternate.json') });
  await alternate.update({ activityRecording: false });
  await settings.update({ checkpointContext: false });
  denied('@acme/Editor.Agent', { flags: alternate.filePath });
  unchanged();
});

test('normalized aliases preserve per-client limits and participation for readers and authors', async t => {
  const { store, read, denied, update, relay, unchanged } = await fixture(t);
  await relay(true);
  await update({ kind: 'set-recall', recall: {
    ageDays: 0, importance: 0, sources: false, conflicts: false, diversify: false,
    agents: [{ tool: 'acme-editor-agent', tokens: 1000, entries: 1, handoffs: true }],
  } });
  const limited = read('@acme/Editor.Agent');
  assert.equal(limited.attempts.length, 1);
  assert.equal(limited.omittedAttempts, 1);
  await update({ kind: 'set-tool-participation', tool: 'gemini cli', enabled: false });
  denied('@google/gemini-cli');
  denied('Gemini CLI', { extra: ['--client-id', 'codex'] });
  assert.deepEqual(read('Roo Code').attempts.map(row => row.agent), ['cursor']);
  new WorkspaceConnections(store.root, store.projectId).apply({ kind: 'set-allowed', id: 'vscode', enabled: false, expectedRevision: 0 });
  denied('VS Code');
  denied('Future Editor', { extra: ['--client-id', 'vscode'] });
  unchanged();
});
