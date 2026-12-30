import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { MCPServer } from '../dist/brain/mcp-server.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { ProjectSessions } from '../dist/brain/project-sessions.js';
import { pendingRescue, rescueHook } from '../dist/brain/rescue-hook.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';

const compact = { hook_event_name: 'SessionStart', source: 'compact' };
const quota = { hook_event_name: 'StopFailure', error: 'rate_limit', error_details: 'Unshared failure details',
  last_assistant_message: 'Unshared response', transcript_path: 'unshared-path.jsonl' };
const resume = { hook_event_name: 'UserPromptSubmit', prompt: '#shadow-resume' };
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

async function fixture(t) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'shadow-hook-'));
  const { projectId, settingsPath, storagePath } = projectStorage(root);
  const policy = new ProjectPolicyStore(root, projectId);
  const settings = new FeatureSettingsStore({ filePath: settingsPath });
  const brain = GlobalBrain.createIsolated({ dbPath: storagePath });
  const servers = [];
  t.after(async () => {
    for (const server of servers) await server.finishMemorySession();
    await brain.shutdown();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  await brain.init();
  const update = (fields, session) => policy.update({ expectedRevision: policy.get().revision, ...fields }, session);
  const enable = () => update({ kind: 'set-relay', relay: { days: 7, includeNotes: true } });
  const feature = (key, enabled) => settings.update({ [key]: enabled }, settings.get().revision);
  const hide = session => update({ kind: 'set-chat-sharing', sessionId: session.id, shareContext: false }, session);
  const pending = (tools = ['codex'], remainingTokens = 450) => pendingRescue(root, brain, policy.get().revision,
    { tools, remainingTokens, reserveTokens: 0 });
  const hook = (target, id, event) => rescueHook(root, target, Readable.from([
    Buffer.from(JSON.stringify({ session_id: id, cwd: root, ...event })),
  ]));
  const receive = (id = 'destination-chat', patch) => hook('codex', id, { ...resume, ...patch });

  // A real MCP client reports its native identifier without enrolling in transcript capture.
  async function open(target = 'claude-code', hostSessionId = randomUUID(), fields = {}) {
    const server = new MCPServer(null, { toolProfile: 'memory', authToken: '' },
      { brain, projectDir: root, projectId, localProject: true, settings });
    servers.push(server);
    let id = 0;
    const rpc = (method, params) => server.handleRequest({ jsonrpc: '2.0', id: ++id, method, params });
    await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: target === 'codex' ? 'Codex' : 'Claude Code', version: 'fixture' } });
    async function call(name, args) {
      const { result, error } = await rpc('tools/call', { name, arguments: args });
      assert.equal(error, undefined, JSON.stringify(error));
      assert.ok(!result.isError, JSON.stringify(result));
      return JSON.parse(result.content[0].text);
    }
    const { session } = await call('session_open', { key: randomUUID(), hostSessionId,
      title: 'Invoice verification', goal: 'Avoid duplicate payments', ...fields });
    assert.equal(session.actor.tool, target);
    assert.equal(session.hostSessionId, hostSessionId);
    const record = command => call('session_record', { sessionId: session.id, command: { key: randomUUID(), ...command } });
    const save = patch => record({ kind: 'checkpoint', summary: 'Test fixture prepared', constraints: ['No real account'],
      completed: ['Applied migration'], evidence: ['src/invoice.ts:45'], nextSteps: ['Replay delayed invoice'], ...patch });
    const signal = join(root, '.shadow-brain', 'rescue-' + session.id + '.json');
    return { session, record, save, signal, send: event => hook(target, hostSessionId, event) };
  }
  return { root, projectId, policy, enable, update, feature, hide, pending, hook, receive, open,
    connections: new WorkspaceConnections(root, projectId), sessions: new ProjectSessions(root, brain) };
}

test('only compaction in the exact project, host and reported chat returns a complete checkpoint', async t => {
  const f = await fixture(t);
  const a = await f.open('codex');
  assert.equal(a.session.exactTranscript, undefined);
  await a.record({ kind: 'message', role: 'user', text: 'Unshared prompt' });
  const detail = await a.save();
  assert.equal(await a.send(compact), undefined);
  await f.enable();
  const before = f.sessions.read(a.session.id);
  const output = await a.send(compact);
  assert.equal(output.hookSpecificOutput.hookEventName, 'SessionStart');
  const text = output.hookSpecificOutput.additionalContext;
  assert.ok(estimateAdaptiveTokens(text) <= 450);
  for (const value of ['Applied migration', 'No real account', 'Replay delayed invoice', detail.checkpoints[0].sha256]) {
    assert.ok(text.includes(value), value);
  }
  assert.doesNotMatch(text, /Unshared prompt/);
  for (const patch of [{ source: 'startup' }, { source: 'resume' }, { session_id: randomUUID() },
    { session_id: '' }, { agent_id: 'child' }, { subagent_id: 'worker' }, { cwd: tmpdir() }, { cwd: '.' }]) {
    assert.equal(await a.send({ ...compact, ...patch }), undefined, JSON.stringify(patch));
  }
  assert.equal(await f.hook('claude-code', a.session.hostSessionId, compact), undefined);
  const second = await fixture(t);
  await second.enable();
  assert.equal(await second.hook('codex', a.session.hostSessionId, compact), undefined);
  assert.equal(await a.send({ ...compact, cwd: second.root }), undefined);
  assert.deepEqual(f.sessions.read(a.session.id), before);
  assert.equal(existsSync(a.signal), false);
  const b = await f.open('codex', a.session.hostSessionId, { title: 'Conflicting binding' });
  await b.save();
  assert.equal(await a.send(compact), undefined);
  await b.record({ kind: 'status', status: 'completed' });
  assert.deepEqual(await a.send(compact), output);
  await f.hide(a.session);
  assert.equal(await a.send(compact), undefined);
});

test('Claude rate limit stores interruption metadata only, and exact Codex opt-in gets live evidence', async t => {
  const f = await fixture(t);
  await f.enable();
  const source = await f.open();
  const saved = await source.save();
  for (const event of [{ ...quota, error: 'api_error' }, { ...quota, cwd: tmpdir() }, { ...quota, agent_id: 'worker' }]) {
    assert.equal(await source.send(event), undefined);
    assert.equal(existsSync(source.signal), false);
  }
  assert.equal(await source.send(quota), undefined);
  const marker = JSON.parse(readFileSync(source.signal, 'utf8'));
  assert.deepEqual(marker, { projectId: f.projectId, sessionId: source.session.id, revision: saved.session.revision,
    policyRevision: f.policy.get().revision, time: marker.time, from: 'claude-code', reason: 'quota' });
  assert.ok(Number.isSafeInteger(marker.time) && marker.time <= Date.now());
  assert.equal(await source.send(resume), undefined);
  for (const prompt of ['continue', 'please #shadow-resume', '#shadow-resume with context']) {
    assert.equal(await f.receive(undefined, { prompt }), undefined);
  }
  const pending = f.pending(['claude-code', 'codex']);
  assert.equal(pending.rows[0].status, 'interrupted');
  assert.equal(pending.selected.tool, 'codex');
  const output = await f.receive();
  assert.deepEqual(output, { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: pending.selected.markdown } });
  assert.match(pending.selected.markdown, /Replay delayed invoice/);
  assert.doesNotMatch(pending.selected.markdown, /unshared/i);
  const child = spawnSync(process.execPath, [cli, 'project', 'rescue-hook', f.root, '--target', 'codex'], {
    input: JSON.stringify({ ...resume, session_id: 'destination-chat', cwd: f.root }), encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), output);
  assert.equal(f.sessions.list().sessions.length, 1);
});

test('expired, future, foreign, ambiguous, malformed, and superseded markers cannot supply text', async t => {
  const f = await fixture(t);
  await f.enable();
  const a = await f.open('codex');
  await a.save();
  await a.send(quota);
  assert.equal(existsSync(a.signal), false);
  await a.send({ hook_event_name: 'Interrupt' });
  const pin = JSON.parse(readFileSync(a.signal, 'utf8'));
  assert.equal(pin.reason, 'interrupted');
  assert.ok(await f.receive());
  for (const fields of [{ time: Date.now() - 86400001 }, { time: Date.now() + 60000 }, { from: 'claude-code' },
    { sessionId: randomUUID() }, { revision: 0 }, { policyRevision: 0 }, { projectId: 'other' }, { prompt: 'untrusted' }]) {
    writeFileSync(a.signal, JSON.stringify({ ...pin, ...fields }));
    assert.equal(await f.receive(), undefined, JSON.stringify(fields));
  }
  writeFileSync(a.signal, '{');
  assert.equal(await f.receive(), undefined);
  writeFileSync(a.signal, JSON.stringify(pin));
  const b = await f.open('claude-code', randomUUID(), { goal: 'Isolate the delay' });
  await b.save({ nextSteps: ['Collect logs'] });
  await b.send(quota);
  assert.equal(f.pending(), undefined);
  assert.equal(await f.receive(), undefined);
  await a.save({ summary: 'Source changed' });
  assert.match((await f.receive()).hookSpecificOutput.additionalContext, /Collect logs/);
  await b.record({ kind: 'status', status: 'completed' });
  assert.equal(await f.receive(), undefined);
  await a.send({ hook_event_name: 'Interrupt' });
  assert.match((await f.receive()).hookSpecificOutput.additionalContext, /Source changed/);
  await f.update({ kind: 'set-context-limits', context: { maxTokens: 1000, maxEntries: 4 } });
  assert.equal(await f.receive(), undefined);
});

test('holds, exact transcripts, private source and revoked features or hosts suppress automatic delivery', async t => {
  const f = await fixture(t);
  await f.enable();
  const a = await f.open();
  for (const patch of [{ nextSteps: [] }, { completed: ['Replay delayed invoice'] }, { evidence: [] },
    { decisions: ['API_KEY=fixture-only'] }]) {
    await a.save(patch);
    assert.equal(await a.send(compact), undefined);
    await a.send(quota);
    assert.equal(existsSync(a.signal), false);
  }
  await a.save({ approach: '\u8a18\u9332'.repeat(240) });
  assert.equal(await a.send(compact), undefined);
  await a.send(quota);
  assert.equal(await f.receive(), undefined);
  assert.ok(f.pending(['codex'], 1200).selected);
  const current = await a.save({ approach: 'Replay offline' });
  await a.send(quota);
  assert.equal(JSON.parse(readFileSync(a.signal, 'utf8')).revision, current.session.revision);
  assert.equal(f.pending()?.status, 'ready');
  assert.ok(await f.receive());
  for (const flag of ['contextAssembly', 'checkpointContext']) {
    await f.feature(flag, false);
    assert.equal(await a.send(compact), undefined);
    assert.equal(await f.receive(), undefined);
    await f.feature(flag, true);
  }
  let revision = 0;
  for (const id of ['codex', 'claude-code']) {
    revision = f.connections.apply({ kind: 'set-allowed', expectedRevision: revision, id, enabled: false }).revision;
    assert.equal(await f.receive(), undefined);
    revision = f.connections.apply({ kind: 'set-allowed', expectedRevision: revision, id, enabled: true }).revision;
  }
  await f.hide(a.session);
  assert.equal(await a.send(compact), undefined);
  assert.equal(await f.receive(), undefined);
  await f.feature('exactConversationCapture', true);
  const enrolled = await f.open('claude-code', randomUUID(), { exactTranscript: true });
  await enrolled.save();
  assert.equal(await enrolled.send(compact), undefined);
  await enrolled.send(quota);
  assert.equal(existsSync(enrolled.signal), false);
});

test('a receiving chat marked private before the interruption cannot receive the pending checkpoint', async t => {
  const f = await fixture(t);
  await f.enable();
  const destination = await f.open('codex');
  await f.hide(destination.session);
  const source = await f.open();
  await source.save();
  await source.send(quota);
  assert.ok(await f.receive('another-chat'));
  assert.equal(await destination.send(resume), undefined);
});
