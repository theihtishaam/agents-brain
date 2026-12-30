import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { MCPServer } from '../dist/brain/mcp-server.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { relayHook } from '../dist/brain/relay-hook.js';
import { startProjectWorkspace } from '../dist/dashboard/project-workspace.js';

const query = 'checkout retries';
const baseCheckpoint = {
  kind: 'checkpoint', summary: 'Reproduced the timeout', completed: ['Checked the retry counter'],
  nextSteps: ['Replay the sandbox request'], evidence: ['src/payments/retry.ts:48'],
};

// Use separate portal, MCP and hook readers of the same temporary project. In
// particular the MCP connections stay open across changes to the saved policy.
async function fixture(t) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'shadow-handoff-'));
  const { projectId, settingsPath, storagePath } = projectStorage(root);
  const policy = new ProjectPolicyStore(root, projectId);
  const settings = new FeatureSettingsStore({ filePath: settingsPath });
  const brain = GlobalBrain.createIsolated({ dbPath: storagePath });
  const servers = [];
  const prior = process.env.SHADOW_BRAIN_DIRECTORY_HOME;
  process.env.SHADOW_BRAIN_DIRECTORY_HOME = join(root, 'registry');
  let portal;
  t.after(async () => {
    try {
      await portal?.close();
      for (const server of servers) await server.finishMemorySession();
      await brain.shutdown();
    } finally {
      if (prior === undefined) delete process.env.SHADOW_BRAIN_DIRECTORY_HOME;
      else process.env.SHADOW_BRAIN_DIRECTORY_HOME = prior;
      rmSync(root, { recursive: true, force: true });
    }
  });
  await brain.init();
  portal = await startProjectWorkspace(root);
  async function client(name) {
    const server = new MCPServer(null, { toolProfile: 'memory', authToken: '' }, {
      brain, projectDir: root, projectId, localProject: true, settings,
    });
    servers.push(server);
    let id = 0;
    const rpc = (method, params) => server.handleRequest({ jsonrpc: '2.0', id: ++id, method, params });
    await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name, version: 'fixture' } });
    return async (name, args) => {
      const { result, error } = await rpc('tools/call', { name, arguments: args });
      assert.equal(error, undefined, JSON.stringify(error));
      assert.ok(!result.isError, JSON.stringify(result));
      const text = result.content[0].text;
      return name === 'project_brief' ? text : JSON.parse(text);
    };
  }
  const writer = await client('OpenCode');
  const reader = await client('Codex');
  async function open(goal = 'Protect against duplicate payments') {
    const { session } = await writer('session_open', { key: randomUUID(), title: query, goal });
    const record = command => writer('session_record', { sessionId: session.id, command: { key: randomUUID(), ...command } });
    return { session, record, checkpoint: overrides => record({ ...baseCheckpoint, ...overrides }) };
  }
  // An MCP/CLI round trip between requests can outlast the loopback server's
  // idle timeout. Each independent POST gets a fresh connection.
  const post = (route, fields, headers) => fetch(portal.url + '/api/workspace/' + route, {
    method: 'POST', headers: { 'X-Shadow-Brain-Project': projectId, 'Content-Type': 'application/json', Connection: 'close', ...headers },
    body: JSON.stringify({ expectedRevision: policy.get().revision, ...fields }),
  });
  async function update(command) {
    const response = await post('project-policy', command);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body.policy;
  }
  const enable = protect => update({ kind: 'set-relay', relay: { days: 7, includeNotes: true, protect } });
  const request = (patch, headers) => post('handoff-check', { query, tools: ['codex'], ...patch }, headers);
  async function check(patch) {
    const revision = policy.get().revision;
    const response = await request(patch);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(body.projectId, projectId);
    assert.equal(body.revision, revision);
    assert.equal(policy.get().revision, revision);
    return body;
  }
  const brief = tokenBudget => reader('project_brief', { query, tokenBudget });
  const pack = tokenBudget => reader('context_pack', { projectId, query, tokenBudget, maxEntries: 6, profile: 'adaptive' });
  async function hook(host = 'codex') {
    const event = { hook_event_name: 'UserPromptSubmit', prompt: query, cwd: root };
    const result = await relayHook(root, host, Readable.from([Buffer.from(JSON.stringify(event))]));
    return result?.hookSpecificOutput.additionalContext;
  }
  return { brain, projectId, settings, open, enable, update, request, check, brief, pack, hook, portal };
}

function row(report, channel, tool = 'codex') {
  const matches = report.rows.filter(item => item.channel === channel && item.tool === tool);
  assert.equal(matches.length, 1, tool + ' ' + channel);
  return matches[0];
}

async function assertDelivery(f, report, mode, tokenBudget = 900) {
  const brief = await f.brief(tokenBudget);
  const hook = await f.hook();
  const expected = row(report, 'brief')[mode];
  assert.ok(expected.markdown && brief.includes(expected.markdown), brief);
  assert.equal(estimateAdaptiveTokens(brief), expected.tokens);
  assert.equal(hook, row(report, 'hook')[mode].markdown);
  assert.equal(estimateAdaptiveTokens(hook), row(report, 'hook')[mode].tokens);
}

test('standard and protected previews match the MCP brief and prompt hook including duplicate text in different fields', async t => {
  const f = await fixture(t);
  await f.enable(); // The original saved policy has no protect field.
  const { session, checkpoint } = await f.open();
  const detail = await checkpoint({
    constraints: ['Keep existing order IDs', 'لا تنشر 🚫'], decisions: [baseCheckpoint.summary],
    completed: [baseCheckpoint.summary, 'Verified sample invoices'],
    nextSteps: [...baseCheckpoint.nextSteps, 'Inspect the recovery path'],
    evidence: [...baseCheckpoint.evidence, 'tests/retry.spec.ts:31'],
  });
  f.brain.writeSync({ projectId: f.projectId, projectName: 'sample', agentTool: 'opencode',
    category: 'decision', importance: .9, content: 'Checkout retries retain the original order ID.' });
  await f.brain.sync();
  const report = await f.check({ tools: ['codex', 'claude-code', 'cline'] });
  assert.equal(report.status, 'matched');
  assert.equal(report.source.sessionId, session.id);
  assert.equal(report.source.kind, 'checkpoint');
  const byTest = await f.check({ query: 'tests/retry.spec.ts' });
  assert.equal(byTest.source.sessionId, session.id);
  assert.ok((await f.brief()).includes('Reproduced the timeout'));
  assert.equal(report.protectedMode, false);
  assert.equal(report.rows.length, 5);
  const { standard, protected: intact } = row(report, 'brief');
  assert.equal(row(report, 'brief').budget, 900);
  assert.equal(row(report, 'hook').budget, 450);
  assert.deepEqual(standard.missing, ['Goal', 'Decision 1', 'Completed 1', 'Completed 2', 'Evidence 2', 'Next step 2']);
  assert.equal(standard.kept + standard.missing.length + standard.clipped.length, standard.total);
  assert.doesNotMatch(standard.markdown, /Verified sample|recovery path|retry.spec/);
  assert.match(standard.markdown, /Reproduced the timeout/);
  assert.equal(intact.status, 'ready');
  assert.equal(intact.total, standard.total);
  assert.equal(intact.kept, intact.total);
  for (const value of ['لا تنشر 🚫', 'Verified sample invoices', 'Inspect the recovery path', 'tests/retry.spec.ts:31',
    detail.checkpoints[0].sha256]) assert.ok(intact.markdown.includes(value), value);
  assert.equal(intact.markdown.split(baseCheckpoint.summary).length - 1, 3);
  assert.doesNotMatch(intact.markdown, /original order ID/);
  assert.match(await f.brief(), /original order ID/);
  await assertDelivery(f, report, 'standard');
  await f.enable(true);
  assert.equal((await f.check()).protectedMode, true);
  await assertDelivery(f, report, 'protected');
  assert.equal(await f.hook('claude-code'), row(report, 'hook', 'claude-code').protected.markdown);
});

test('a clipped restriction survives at the precise protected threshold, one token less withholds the action', async t => {
  const f = await fixture(t);
  await f.enable(true);
  const { checkpoint } = await f.open();
  await checkpoint({
    constraints: ['Keep sandbox logs local. '.repeat(12), 'Do not publish'],
    approach: '記録'.repeat(140) + ' 🧪',
  });
  const report = await f.check();
  const { standard, protected: intact } = row(report, 'brief');
  assert.deepEqual(standard.clipped, ['Constraint 1']);
  assert.ok(standard.missing.includes('Constraint 2'));
  assert.doesNotMatch(standard.markdown, /Do not publish/);
  assert.match(intact.markdown, /Do not publish/);
  assert.ok(intact.requiredTokens > 450 && intact.requiredTokens <= 900);
  assert.equal(row(report, 'hook').protected.status, 'over-budget');
  const structured = await f.pack(900);
  assert.match(structured.relay.constraint, /Do not publish/);
  assert.equal(structured.relay.checkpoint.constraints[1], 'Do not publish');
  assert.equal(await f.hook(), row(report, 'hook').protected.markdown);
  const at = intact.requiredTokens;
  const exact = row(await f.check({ tokenBudget: at }), 'brief').protected;
  assert.equal(exact.status, 'ready');
  const delivered = await f.brief(at);
  assert.ok(delivered.includes(intact.markdown));
  assert.equal(estimateAdaptiveTokens(delivered), at);
  const short = row(await f.check({ tokenBudget: at - 1 }), 'brief').protected;
  assert.equal(short.status, 'over-budget');
  assert.equal(short.requiredTokens, at);
  assert.ok(short.markdown && (await f.brief(at - 1)).includes(short.markdown));
  const pack = await f.pack(at - 1);
  assert.equal(pack.relay, undefined);
  assert.equal(pack.continuation, undefined);
  assert.doesNotMatch(JSON.stringify(pack), /Replay the sandbox request|session_resume/);
  await f.update({ kind: 'set-recall', recall: {
    sources: false, conflicts: false, diversify: false, ageDays: 0, importance: 0,
    agents: [{ tool: 'codex', tokens: 250, entries: 1, handoffs: true }],
  } });
  const capped = await f.check({ tokenBudget: 12000, tools: ['codex', 'cline'] });
  assert.equal(row(capped, 'brief', 'cline').protected.status, 'ready');
  for (const channel of ['brief', 'hook']) {
    assert.equal(row(capped, channel).budget, 250);
    assert.equal(row(capped, channel).protected.status, 'over-budget');
  }
  await assertDelivery(f, capped, 'protected', 12000);
});

test('completed work proposed again, missing evidence, missing next steps and later notes hold automatic delivery', async t => {
  const f = await fixture(t);
  await f.enable(true);
  const { checkpoint, record } = await f.open();
  const held = async reason => {
    const result = await f.check();
    for (const channel of ['brief', 'hook']) {
      const item = row(result, channel).protected;
      assert.equal(item.status, reason);
      assert.doesNotMatch(item.markdown, /Replay the sandbox|Checked the retry|session_resume|session_recover/);
    }
    await assertDelivery(f, result, 'protected');
    const pack = await f.pack(900);
    assert.equal(pack.continuation, undefined);
    assert.equal(pack.relay, undefined);
    assert.doesNotMatch(JSON.stringify(pack), /Replay the sandbox|Checked the retry|Raw prompt/);
    return result;
  };
  await checkpoint({ nextSteps: [...baseCheckpoint.nextSteps, 'CHECKED   the retry counter.'] });
  await held('repeat');
  await checkpoint({ evidence: [] });
  await held('missing-evidence');
  await checkpoint({ nextSteps: [] });
  await held('missing-next');
  await checkpoint({ constraints: ['Keep the \u202Eidentifier'] });
  await held('invalid');
  await checkpoint(); // A later checkpoint inherits constraints when no replacement is supplied.
  await held('invalid');
  await checkpoint({ constraints: ['Keep the identifier'] });
  assert.equal(row(await f.check(), 'brief').protected.status, 'ready');
  await record({ kind: 'message', role: 'note', text: 'Revised requirements arrived' });
  await record({ kind: 'message', role: 'user', text: 'Raw prompt must remain private' });
  const updated = await held('note');
  assert.equal(updated.source.kind, 'note');
  assert.doesNotMatch(JSON.stringify(updated), /Raw prompt|Replay the sandbox/);
});

test('preview requires current, same-origin project settings and obeys receiver, source, chat and feature switches', async t => {
  const f = await fixture(t);
  const { session, checkpoint } = await f.open();
  await checkpoint();
  assert.equal((await f.check()).status, 'off');
  await f.enable(true);
  assert.equal((await f.request({ expectedRevision: 0 })).status, 409);
  assert.equal((await f.request({}, { 'X-Shadow-Brain-Project': 'wrong' })).status, 409);
  assert.equal((await f.request({}, { origin: 'https://example.org' })).status, 403);
  for (const bad of [{ tools: [] }, { query: ' ' }, { tokenBudget: 199 }, { tokenBudget: 12001 }]) {
    assert.equal((await f.request(bad)).status, 400);
  }
  const agents = [{ tool: 'codex', tokens: 200, entries: 1, handoffs: false }];
  await f.update({ kind: 'set-recall', recall: {
    sources: false, conflicts: false, diversify: false, ageDays: 0, importance: 0, agents,
  } });
  const mixed = await f.check({ tools: ['codex', 'cline'] });
  assert.equal(row(mixed, 'brief', 'cline').status, 'available');
  for (const channel of ['brief', 'hook']) {
    const disabled = row(mixed, channel);
    assert.equal(disabled.status, 'disabled');
    assert.equal(disabled.standard, undefined);
    assert.equal(disabled.protected, undefined);
  }
  assert.equal(await f.hook(), undefined);
  assert.doesNotMatch(await f.brief(), /Reproduced the timeout/);
  await f.update({ kind: 'set-recall', recall: null });
  const toggle = (tool, enabled) => f.update({ kind: 'set-tool-participation', tool, enabled });
  await toggle('codex', false);
  const usingAlias = await f.check({ tools: ['openai codex'] });
  assert.equal(usingAlias.status, 'blocked');
  assert.equal((await f.request({tools: ['claude', 'claude-code']})).status, 400);
  const blocked = await f.check();
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.source, undefined);
  assert.doesNotMatch(JSON.stringify(blocked), /Reproduced the timeout/);
  await toggle('codex', true);
  const withheld = async status => {
    const result = await f.check();
    assert.equal(result.status, status);
    assert.equal(result.source, undefined);
    assert.doesNotMatch(JSON.stringify(result), /Reproduced the timeout/);
    assert.equal(await f.hook(), undefined);
  };
  await toggle('opencode', false);
  await withheld('no-match');
  assert.doesNotMatch(await f.brief(), /Reproduced the timeout/);
  await toggle('opencode', true);
  for (const flag of ['checkpointContext', 'contextAssembly']) {
    await f.settings.update({ [flag]: false }, f.settings.get().revision);
    await withheld('disabled');
    await f.settings.update({ [flag]: true }, f.settings.get().revision);
  }
  await f.update({ kind: 'set-project-participation', enabled: false });
  await withheld('paused');
  await f.update({ kind: 'set-project-participation', enabled: true });
  assert.match(await f.brief(), /Reproduced the timeout/);
  await f.update({ kind: 'set-chat-sharing', sessionId: session.id, shareContext: false });
  await withheld('no-match');
  assert.doesNotMatch(await f.brief(), /Reproduced the timeout/);
});

test('sensitive fields beyond the clipping point and ambiguous matches do not disclose a checkpoint', async t => {
  const f = await fixture(t);
  await f.enable(true);
  const { checkpoint } = await f.open();
  await checkpoint({ completed: ['x'.repeat(480) + ' API_KEY=fixture-only'] });
  const hidden = await f.check();
  assert.equal(hidden.status, 'no-match');
  assert.doesNotMatch(JSON.stringify(hidden), /fixture-only|Reproduced the timeout/);
  assert.equal(await f.hook(), undefined);
  assert.doesNotMatch(await f.brief(), /fixture-only|Reproduced the timeout/);
  await checkpoint();
  const other = await f.open('Update the sandbox');
  await other.checkpoint({ summary: 'Another goal' });
  const ambiguous = await f.check();
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.source, undefined);
  assert.doesNotMatch(JSON.stringify(ambiguous), /Reproduced the timeout|Another goal/);
  assert.equal(await f.hook(), undefined);
  assert.doesNotMatch(await f.brief(), /Reproduced the timeout|Another goal/);
});

test('the empty dashboard runs an isolated sample and leaves project settings and sessions untouched', async t => {
  const f = await fixture(t);
  const base = f.portal.url + '/api/workspace/';
  const headers = { 'X-Shadow-Brain-Project': f.projectId, 'Content-Type': 'application/json' };
  const sample = body => fetch(base + 'handoff-example', { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await sample({ directory: 'other' })).status, 400);
  const response = await sample({});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.notEqual(data.projectId, f.projectId);
  assert.equal(data.rows.length, 5);
  assert.equal(data.rows.filter(x => x.protected.status === 'ready').length, 3);
  const path = row(data, 'brief', 'opencode');
  assert.equal(path.standard.kept, 5);
  assert.equal(path.protected.kept, 14);
  assert.doesNotMatch(path.standard.markdown, /Do not publish/);
  assert.match(path.protected.markdown, /Do not publish/);
  assert.equal((await f.check()).status, 'off');
  const local = await (await fetch(base + 'sessions', { headers })).json();
  assert.equal(local.sessions.length, 0);
});

test('CLI demo checks every requested path in strict mode and keeps normal output free of private fields', () => {
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, 'project', 'handoff-check', '--demo', '--strict', ...args],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const help = run('--help');
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /handoff-check/);
  assert.match(help.stdout, /--strict/);
  const held = run();
  assert.equal(held.status, 1, held.stderr);
  assert.match(held.stdout, /3\/5 delivery paths/);
  assert.doesNotMatch(held.stdout, /sha256|checkout retries|retry.ts|sessionId/i);
  const ready = run('--tools', 'opencode', '--json');
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(JSON.parse(ready.stdout).rows[0].protected.status, 'ready');
});
