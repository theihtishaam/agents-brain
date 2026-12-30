import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { recordAttempt } from '../dist/brain/retry.js';
import { startRetryHttp } from '../dist/brain/retry-http.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const task = 'inventory';
const name = 'project_retry_check';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const message = (method, params = {}) => ({ jsonrpc: '2.0', id: 1, method, params });
const init = (client = 'Codex', protocolVersion = versions[0]) =>
  message('initialize', { clientInfo: { name: client, version: '1' }, capabilities: {}, protocolVersion });
const ready = { jsonrpc: '2.0', method: 'notifications/initialized' };
const list = message('tools/list');
const call = message('tools/call', { name, arguments: { task } });

function fixture(t) {
  const parent = realpathSync.native(tmpdir());
  const dir = mkdtempSync(join(parent, 'retry-http-'));
  const root = join(dir, 'project with spaces');
  mkdirSync(root);
  let endpoint;
  t.after(async () => {
    await endpoint?.close();
    assert.equal(dirname(dir), parent);
    assert.equal(realpathSync.native(dir), dir);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  const store = projectStorage(root);
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  const policy = new ProjectPolicyStore(root, store.projectId);
  const update = patch => policy.update({ ...patch, expectedRevision: policy.get().revision });
  const relay = on => update({ kind: 'set-relay', relay: on ? { days: 7, includeNotes: false } : null });
  const token = randomBytes(32).toString('base64url');
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SHADOW_BRAIN|NODE_|MCP_)/i.test(key))),
    HOME: dir, USERPROFILE: dir, SHADOW_BRAIN_DIRECTORY_HOME: join(dir, 'registry'), SHADOW_BRAIN_MCP_TOKEN: token,
  };
  const connect = async clock => {
    endpoint = await startRetryHttp(root, token, clock);
    return client(endpoint.url, token);
  };
  return { root, dir, store, settings, relay, update, token, env, connect };
}

function client(url, token) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  const send = (body, session, { method = 'POST', headers = {}, path = '/mcp', chunked } = {}) => new Promise((resolve, reject) => {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = request(url, { method, path, agent: false, timeout: 8000, headers: {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      ...(session && { 'Mcp-Session-Id': session }), ...headers,
    } }, res => {
      let text = '';
      res.setEncoding('utf8').on('data', chunk => { text += chunk; }).on('end', () => {
        try {
          assert.equal(res.headers['cache-control'], 'no-store');
          assert.equal(res.headers['access-control-allow-origin'], undefined);
          assert.ok(!text.includes(token));
          resolve({ status: res.statusCode, session: res.headers['mcp-session-id'], body: text && JSON.parse(text) });
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject).on('timeout', () => req.destroy(new Error('Loopback timeout')));
    if (chunked) req.write(data.slice(0, 1024));
    req.end(chunked ? data.slice(1024) : data);
  });
  const session = async (label, version) => {
    const opened = await send(init(label, version));
    assert.equal(opened.status, 200);
    assert.ok(opened.session);
    assert.deepEqual(opened.body.result.capabilities, { tools: { listChanged: false } });
    assert.equal(opened.body.result.protocolVersion, versions.includes(version) ? version : versions[0]);
    const notify = await send(ready, opened.session);
    assert.equal(notify.status, 202);
    assert.equal(notify.body, '');
    return opened.session;
  };
  return { send, session };
}

test('the packaged CLI listens on loopback and prints only the URL, with no command or report flags', async t => {
  const { root, env, token, relay } = fixture(t);
  const args = [cli, 'project', 'retry', '--serve', '--root', root];
  for (const [extra, secret] of [[[], ''], [[], 'too-short'], [['--run'], token], [['--html', 'bad.html'], token]]) {
    const result = spawnSync(process.execPath, [...args, ...extra], {
      cwd: root, env: { ...env, SHADOW_BRAIN_MCP_TOKEN: secret }, encoding: 'utf8', windowsHide: true, timeout: 8000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.ok(!result.stderr.includes(token));
  }
  await relay(true);
  const child = spawn(process.execPath, args, { cwd: root, env, windowsHide: true });
  const closed = once(child, 'close');
  try {
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    await once(child.stdout, 'data', { signal: AbortSignal.timeout(15000) });
    const { send, session } = client(stdout.trim(), token);
    const sid = await session('Codex');
    assert.equal((await send(call, sid)).body.result.structuredContent.status, 'unseen');
    assert.equal(stdout, stdout.trim() + '\n');
    // Node 22 prints a startup diagnostic when workspace-connections loads
    // node:sqlite. Accept only that child-specific warning, never extra output.
    const sqliteWarning = '(node:' + child.pid + ') ExperimentalWarning: SQLite is an experimental feature and might change at any time\n' +
      '(Use `node --trace-warnings ...` to show where the warning was created)\n';
    if (process.versions.node.startsWith('22.') && stderr) {
      assert.equal(stderr.replaceAll('\r\n', '\n'), sqliteWarning);
    } else assert.equal(stderr, '');
  } finally {
    child.kill();
    await closed;
  }
});

test('checks bearer, host, origin, path, transport, content type and input limits before dispatch', async t => {
  const { connect } = fixture(t);
  const { send } = await connect();
  for (const [options, status] of [
    [{ headers: { Authorization: '' } }, 401],
    [{ headers: { Authorization: 'Bearer ' + randomBytes(32).toString('base64url') } }, 401],
    [{ headers: { Host: 'localhost' } }, 403],
    [{ headers: { Origin: 'https://outside.invalid' } }, 403],
    [{ headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
    [{ method: 'GET' }, 405], [{ method: 'OPTIONS' }, 405], [{ path: '/health' }, 404],
    [{ path: '/mcp?task=other' }, 404], [{ headers: { 'Content-Type': 'text/plain' } }, 415],
    [{ headers: { 'Content-Encoding': 'gzip' } }, 415],
  ]) assert.equal((await send(undefined, undefined, options)).status, status);
  for (const chunked of [true, false]) {
    assert.equal((await send('x'.repeat(65537), undefined, { chunked })).status, 413);
  }
  assert.equal((await send('{')).body.error.code, -32700);
  for (const body of [[], [init()], null, { jsonrpc: '2.0', method: 'initialize', id: {} }]) {
    assert.equal((await send(body)).body.error.code, -32600);
  }
  const discovery = await send(message('server/discover'));
  assert.equal(discovery.status, 404);
  assert.equal(discovery.body.error.code, -32601);
});

test('binds client identity and negotiated version to each initialized session and expires idle readers', async t => {
  const { connect } = fixture(t);
  let now = 0;
  const { send, session } = await connect(() => now);
  assert.equal((await send(list)).status, 400);
  assert.equal((await send(call, 'unknown')).status, 404);
  for (const invalid of [init('anonymous'), init('*'), init('mcp-client'), message('initialize', {})]) {
    assert.equal((await send(invalid)).body.error.code, -32602);
  }
  const first = await send(init('Future Editor', 'unsupported'));
  assert.equal(first.body.result.protocolVersion, versions[0]);
  assert.equal((await send(init('VS Code'), first.session)).status, 400);
  assert.equal((await send(list, first.session)).body.error.code, -32002);
  assert.equal((await send(ready, first.session)).status, 202);
  assert.equal((await send(message('ping'), first.session)).status, 200);
  assert.equal((await send(list, first.session, { headers: { 'MCP-Protocol-Version': versions[1] } })).status, 400);
  for (let i = 1; i < 16; i++) await session('Future Editor ' + i, versions[i % versions.length]);
  assert.equal((await send(init())).status, 429);
  assert.equal((await send(undefined, first.session, { method: 'DELETE' })).status, 204);
  assert.equal((await send(list, first.session)).status, 404);
  const second = await session('Codex');
  now += 15 * 60_000;
  assert.equal((await send(call, second)).status, 404);
  await session('Codex');
});

test('exposes only retry history, validates exact arguments and rechecks policy, settings, authors and project identity', async t => {
  const { root, dir, store, settings, update, relay, connect } = fixture(t);
  writeFileSync(join(root, 'check.mjs'), "import { appendFileSync } from 'node:fs'; appendFileSync('count', 'x'); process.exitCode = 1;");
  writeFileSync(join(root, 'value.txt'), 'private-source');
  const result = recordAttempt(root, { task, agent: 'gemini-cli', watched: ['value.txt'], checks: ['check.mjs'],
    argv: [process.execPath, 'check.mjs', 'private-argument'] });
  assert.equal(result.exitCode, 1);
  const { send, session } = await connect();
  const codex = await session('codex_cli_rs');
  const vscode = await session('VS Code');
  const denied = async sid => {
    assert.deepEqual((await send(list, sid)).body.result.tools, []);
    assert.equal((await send(call, sid)).body.error.code, -32601);
  };
  await denied(codex);
  await relay(true);
  const response = await send(list, codex);
  assert.deepEqual(response.body.result.tools.map(tool => tool.name), [name]);
  assert.equal(response.body.result.tools[0].annotations.readOnlyHint, true);
  const { body } = await send(call, codex);
  assert.equal(body.result.structuredContent.status, 'known-failure');
  assert.deepEqual(JSON.parse(body.result.content[0].text), body.result.structuredContent);
  assert.doesNotMatch(JSON.stringify(body), /private-source|private-argument|[a-f0-9]{64}/);
  for (const method of ['resources/list', 'prompts/list', 'resources/read', 'project_retry_check']) {
    assert.equal((await send(message(method), codex)).body.error.code, -32601);
  }
  for (const other of ['project_skill_apply', 'global_stats', 'session_open', 'project_knowledge', 'project_brief']) {
    assert.equal((await send(message('tools/call', { name: other, arguments: {} }), codex)).body.error.code, -32601);
  }
  for (const args of [{ task, command: 'check.mjs' }, { task, root }, { task, agent: 'Codex' }, { task: '../other' }, null]) {
    assert.equal((await send(message('tools/call', { name, arguments: args }), codex)).body.error.code, -32602);
  }
  await settings.update({ checkpointContext: false });
  await denied(codex);
  await settings.update({ checkpointContext: true });
  const scoped = await session('@acme/Editor.Agent');
  assert.equal((await send(call, scoped)).body.result.structuredContent.status, 'known-failure');
  await update({ kind: 'set-tool-participation', tool: 'mcp-client', enabled: false });
  await denied(scoped);
  new WorkspaceConnections(root, store.projectId).apply({ kind: 'set-allowed', id: 'vscode', enabled: false, expectedRevision: 0 });
  await denied(vscode);
  await update({ kind: 'set-tool-participation', tool: 'gemini cli', enabled: false });
  assert.equal((await send(call, codex)).body.result.structuredContent.status, 'unseen');
  await update({ kind: 'set-tool-participation', tool: 'codex', enabled: false });
  await denied(codex);
  assert.equal(readFileSync(join(root, 'count'), 'utf8'), 'x');
  const other = await session('Future Editor 42');
  assert.deepEqual((await send(list, other)).body.result.tools.map(tool => tool.name), [name]);
  renameSync(root, join(dir, 'original'));
  mkdirSync(root);
  const replacement = new ProjectPolicyStore(root, store.projectId);
  await replacement.update({ kind: 'set-relay', expectedRevision: 0, relay: { days: 7, includeNotes: false } });
  await denied(other);
});
