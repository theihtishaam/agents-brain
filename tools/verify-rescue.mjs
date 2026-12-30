import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { ProjectSessions } from '../dist/brain/project-sessions.js';
import { startProjectWorkspace } from '../dist/dashboard/project-workspace.js';

const query = 'Invoice reconciliation';
const request = { query, from: 'codex', tools: ['codex', 'claude-code', 'opencode'], reason: 'quota',
  remainingTokens: 1600, reserveTokens: 500 };
const checkpoint = {
  kind: 'checkpoint', summary: 'Ledger sample reconciled', approach: 'Compare local snapshots',
  constraints: ['Sandbox accounts only', 'Preserve the original invoices'],
  decisions: ['Compare amounts in cents'], evidence: ['src/invoice.ts:53', 'tests/invoice.test.ts:14'],
  completed: ['Counted the ledger rows'], nextSteps: ['Replay delayed invoice', 'Validate the secondary journal'],
};
const privateText = /Ledger sample|Counted the ledger|Replay delayed|secondary journal|src\/invoice|session_resume|session_recover|Raw prompt|fixture-only/i;
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, 'project', 'rescue', ...args],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 });

async function fixture(t) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'shadow-rescue-'));
  const { projectId, settingsPath, storagePath } = projectStorage(root);
  const policy = new ProjectPolicyStore(root, projectId);
  const settings = new FeatureSettingsStore({ filePath: settingsPath });
  const brain = GlobalBrain.createIsolated({ dbPath: storagePath });
  const prior = process.env.SHADOW_BRAIN_DIRECTORY_HOME;
  process.env.SHADOW_BRAIN_DIRECTORY_HOME = join(root, 'registry');
  let portal;
  t.after(async () => {
    try {
      await portal?.close();
      await brain.shutdown();
    } finally {
      if (prior === undefined) delete process.env.SHADOW_BRAIN_DIRECTORY_HOME;
      else process.env.SHADOW_BRAIN_DIRECTORY_HOME = prior;
      rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await brain.init();
  portal = await startProjectWorkspace(root);
  const sessions = new ProjectSessions(root, brain);
  const open = (goal = 'Reconcile the sandbox ledger') => {
    const actor = { id: randomUUID(), kind: 'agent', tool: 'codex' };
    const { session } = sessions.open({ key: randomUUID(), title: query, goal }, actor);
    const record = command => sessions.record(session.id, { key: randomUUID(), ...command }, actor);
    return { session, record, save: fields => record({ ...checkpoint, ...fields }) };
  };
  const update = (fields, session) => policy.update({ expectedRevision: policy.get().revision, ...fields }, session);
  const enable = () => update({ kind: 'set-relay', relay: { days: 7, includeNotes: true } });
  const post = (input, headers) => fetch(portal.url + '/api/workspace/handoff-rescue', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shadow-Brain-Project': projectId, ...headers },
    body: JSON.stringify(input),
  });
  const params = fields => ({ expectedRevision: policy.get().revision, ...request, ...fields });
  async function rescue(fields) {
    const input = params(fields);
    const response = await post(input);
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(result.projectId, projectId);
    assert.equal(result.revision, input.expectedRevision);
    assert.equal(policy.get().revision, input.expectedRevision);
    assert.equal(result.availableTokens, Math.max(0, input.remainingTokens - input.reserveTokens));
    assert.doesNotMatch(JSON.stringify(result.rows), privateText);
    if (result.status !== 'ready') {
      assert.equal(result.selected, undefined);
      assert.doesNotMatch(JSON.stringify(result), privateText);
    }
    return result;
  }
  return { root, settings, policy, sessions, open, update, enable, params, post, rescue };
}

test('quota skips the current agent, other interruptions keep it, and eligible receivers preserve preference order', async t => {
  const f = await fixture(t);
  await f.enable();
  const { session, record, save } = f.open();
  record({ kind: 'message', role: 'user', text: 'Raw prompt is not a checkpoint' });
  const saved = save();
  const before = f.sessions.read(session.id);
  const result = await f.rescue();
  assert.equal(result.status, 'ready');
  assert.equal(result.source.sessionId, session.id);
  assert.equal(result.source.revision, saved.session.revision);
  assert.deepEqual(result.rows.map(r => r.tool), request.tools);
  assert.deepEqual(result.rows.map(r => r.status), ['interrupted', 'ready', 'ready']);
  const { selected } = result;
  assert.equal(selected.tool, 'claude-code');
  assert.equal(selected.tokens, estimateAdaptiveTokens(selected.markdown));
  assert.equal(selected.headroom, result.availableTokens - selected.tokens);
  assert.ok(selected.baselineTokens > 0);
  assert.equal(selected.items, 12);
  for (const value of [checkpoint.summary, checkpoint.approach, ...checkpoint.constraints, ...checkpoint.completed,
    ...checkpoint.decisions, ...checkpoint.evidence, ...checkpoint.nextSteps]) {
    assert.ok(selected.markdown.includes(value), value);
  }
  assert.doesNotMatch(selected.markdown, /Raw prompt/);
  for (const reason of ['context', 'interrupted']) {
    assert.equal((await f.rescue({ reason })).selected.tool, 'codex');
  }
  const reordered = await f.rescue({ tools: ['opencode', 'claude-code', 'codex'] });
  assert.equal(reordered.selected.tool, 'opencode');
  assert.equal(f.sessions.list().sessions.length, 1);
  assert.deepEqual(f.sessions.read(session.id), before);
});

test('reserve, project limit and receiver limits are hard caps including one token below the exact Unicode payload', async t => {
  const f = await fixture(t);
  await f.enable();
  f.open().save({ constraints: ['\u8acb\u4fdd\u7559'.repeat(80), 'Keep all invoices \u{1f9fe}'] });
  const { selected } = await f.rescue();
  const minimum = selected.tokens;
  assert.ok(minimum > 200 && minimum < 1000);
  const exact = await f.rescue({ remainingTokens: minimum + request.reserveTokens });
  assert.equal(exact.selected.markdown, selected.markdown);
  assert.equal(exact.selected.headroom, 0);
  for (const remainingTokens of [minimum + request.reserveTokens - 1, request.reserveTokens, 1]) {
    const held = await f.rescue({ remainingTokens });
    assert.equal(held.status, 'held');
    assert.equal(held.rows[1].budget, held.availableTokens);
    assert.equal(held.rows[1].status, 'over-budget');
    assert.equal(held.rows[1].requiredTokens, minimum);
  }
  await f.update({ kind: 'set-context-limits', context: { maxTokens: 1000, maxEntries: 6 } });
  await f.update({ kind: 'set-tool-participation', tool: 'cline', enabled: false });
  await f.update({ kind: 'set-recall', recall: {
    sources: false, conflicts: false, diversify: false, ageDays: 0, importance: 0, agents: [
      { tool: 'claude-code', tokens: 200, entries: 1, handoffs: true },
      { tool: 'kilo-code', tokens: 800, entries: 1, handoffs: false },
    ],
  } });
  const capped = await f.rescue({ tools: ['cline', 'claude-code', 'kilo-code', 'opencode'], remainingTokens: 2000000 });
  assert.deepEqual(capped.rows.map(r => r.status), ['blocked', 'over-budget', 'disabled', 'ready']);
  assert.equal(capped.rows[1].budget, 200);
  assert.equal(capped.rows[3].budget, 1000);
  assert.equal(capped.selected.tool, 'opencode');
  assert.equal((await f.rescue({ tools: ['cline'] })).status, 'blocked');
});

test('a standard relay still enforces every checkpoint hold and rechecks ambiguity, participation and privacy', async t => {
  const f = await fixture(t);
  const { session, save, record } = f.open();
  save();
  assert.equal((await f.rescue()).status, 'off');
  await f.enable();
  assert.equal((await f.rescue()).status, 'ready');
  const held = async reason => {
    const result = await f.rescue();
    assert.equal(result.status, 'held');
    assert.equal(result.rows[1].status, reason);
  };
  for (const [patch, reason] of [
    [{ nextSteps: [...checkpoint.nextSteps, 'COUNTED  the ledger rows!'] }, 'repeat'],
    [{ evidence: [] }, 'missing-evidence'],
    [{ nextSteps: [] }, 'missing-next'],
    [{ approach: 'Keep the \u202Eidentifier' }, 'invalid'],
  ]) {
    save(patch);
    await held(reason);
  }
  save();
  record({ kind: 'message', role: 'note', text: 'Revised requirements arrived' });
  await held('note');
  save({ completed: ['x'.repeat(490) + ' API_KEY=fixture-only'] });
  assert.equal((await f.rescue()).status, 'no-match');
  save();
  const other = f.open('Check alternate invoice dates');
  other.save();
  assert.equal((await f.rescue()).status, 'ambiguous');
  other.record({ kind: 'status', status: 'completed' });
  await f.update({ kind: 'set-project-participation', enabled: false });
  assert.equal((await f.rescue()).status, 'paused');
  await f.update({ kind: 'set-project-participation', enabled: true });
  await f.settings.update({ checkpointContext: false }, f.settings.get().revision);
  assert.equal((await f.rescue()).status, 'disabled');
  await f.settings.update({ checkpointContext: true }, f.settings.get().revision);
  assert.equal((await f.rescue()).status, 'ready');
  await f.update({ kind: 'set-chat-sharing', sessionId: session.id, shareContext: false }, session);
  const revoked = await f.rescue();
  assert.equal(revoked.status, 'no-match');
  assert.equal(revoked.source, undefined);
});

test('rescue requires project identity, same origin, current settings and bounded integers, with a separate synthetic demo', async t => {
  const f = await fixture(t);
  await f.enable();
  f.open().save();
  const before = f.sessions.list();
  assert.equal((await f.post(f.params(), { origin: 'https://example.org' })).status, 403);
  assert.equal((await f.post(f.params(), { 'X-Shadow-Brain-Project': 'other' })).status, 409);
  assert.equal((await f.post(f.params({ expectedRevision: 0 }))).status, 409);
  for (const invalid of [{ tools: [] }, { tools: ['codex', 'codex'] }, { query: ' ' }, { reason: 'other' },
    { remainingTokens: 0 }, { remainingTokens: 2000001 }, { remainingTokens: 1.25 },
    { reserveTokens: -1 }, { reserveTokens: 2000001 }, { reserveTokens: '500' }, { demo: true }]) {
    assert.equal((await f.post(f.params(invalid))).status, 400, JSON.stringify(invalid));
  }
  const sample = await f.post({ demo: true });
  assert.equal(sample.status, 200);
  const data = await sample.json();
  assert.equal(data.from, 'codex');
  assert.equal(data.reason, 'quota');
  assert.equal(data.remainingTokens, 900);
  assert.equal(data.reserveTokens, 512);
  assert.equal(data.availableTokens, 388);
  assert.doesNotMatch(JSON.stringify(data), /Invoice reconciliation|Ledger sample|Replay delayed/);
  assert.deepEqual(f.sessions.list(), before);
  assert.equal(f.policy.get().revision, 1);
});

test('CLI selects the same local text as HTTP, redacts default output, and returns failure when the reserve consumes the window', async t => {
  const f = await fixture(t);
  await f.enable();
  f.open().save();
  const args = [f.root, '--query', query, '--tools', request.tools.join(','), '--from', request.from, '--reason', request.reason,
    '--remaining', String(request.remainingTokens), '--reserve', String(request.reserveTokens)];
  const summary = run(...args);
  assert.equal(summary.status, 0, summary.stderr);
  assert.doesNotMatch(summary.stdout, privateText);
  assert.doesNotMatch(summary.stdout, /Invoice reconciliation|sha256|sessionId/i);
  const raw = run(...args, '--print');
  assert.equal(raw.status, 0, raw.stderr);
  assert.equal(raw.stdout.trimEnd(), (await f.rescue()).selected.markdown.trimEnd());
  const demo = run('--demo', '--json');
  assert.equal(demo.status, 0, demo.stderr);
  assert.equal(JSON.parse(demo.stdout).status, 'ready');
  const held = run('--demo', '--remaining', '100', '--reserve', '100', '--json');
  assert.equal(held.status, 1, held.stderr);
  const result = JSON.parse(held.stdout);
  assert.equal(result.status, 'held');
  assert.equal(result.selected, undefined);
  assert.doesNotMatch(held.stdout, /session_resume|sha256|retry.ts/i);
});
