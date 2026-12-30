import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changeCheckpoint, history, inspectCitation, inspectPins } from '../dist/brain/checkpoint-store.js';
import { checkpointLookup, recallCheckpoint } from '../dist/brain/checkpoint-recall.js';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const scope = { task: 'checkout', session: 'main' };
function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'asb decision pins '));
  const created = lstatSync(root, { bigint: true });
  t.after(() => {
    const current = lstatSync(root, { bigint: true });
    assert.ok(current.isDirectory() && current.dev === created.dev && current.ino === created.ino);
    assert.equal(dirname(root), home);
    assert.equal(realpathSync.native(root), root);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  writeFileSync(join(root, 'policy.txt'), 'source-only-marker');
  writeFileSync(join(root, 'cart.txt'), 'checkout');
  const save = (revision, fields = {}, target = scope) => changeCheckpoint(root, target, revision, {
    action: 'save', agent: 'VS Code', watch: ['cart.txt'], next: 'Test checkout.',
    notes: [], rules: ['Stay offline.'], share: false, ...fields,
  });
  const select = (revision, action, id) => changeCheckpoint(root, scope, revision, { action, id });
  const recall = (options = {}, target = scope) => recallCheckpoint(root, target, options);
  const mcp = (limits = {}, visible = () => true) => checkpointLookup({
    root, includeNotes: true, visible, limits: { maxTokens: 256, maxEntries: 8, ...limits },
  }, { ...scope, tokens: 8192 });
  const call = (status, ...args) => {
    const p = spawnSync(process.execPath, [cli, 'project', 'checkpoint', '--task', scope.task, ...args],
      { cwd: root, windowsHide: true, timeout: 20000, encoding: 'utf8' });
    assert.equal(p.status, status, p.stdout + p.stderr);
    return status === 1 ? p.stderr : p.stdout.trim();
  };
  return { root, save, select, recall, mcp, call, db: join(root, '.shadow-brain', 'checkpoints', 'memory-v1.sqlite') };
}

test('separate CLI runs inherit decisions, then correct and retire them together under the revision guard', t => {
  const { call, db } = fixture(t);
  const args = ['--save', '--watch', 'cart.txt', '--next', 'Check totals.'];
  assert.deepEqual(JSON.parse(call(0, '--pins', '--json')).pins, []);
  assert.equal(existsSync(db), false);
  call(0, ...args, '--agent', 'Codex', '--pin', 'currency=cents', '--pin', 'round=per line');
  call(0, ...args, '--agent', 'VS Code', '--expect', '1');
  const seen = JSON.parse(call(0, '--pins', '--json'));
  assert.equal(seen.revision, 2);
  assert.equal(seen.pins.length, 2);
  assert.equal(seen.pins[0].agent, 'codex');
  assert.equal(seen.pins[0].status, 'current');
  assert.ok(call(0, '--brief').includes('Pin [' + seen.pins[0].citation + '] currency=cents'));
  const update = [...args, '--agent', 'Claude Code', '--replace-pin', 'currency=fils', '--drop-pin', 'round'];
  assert.match(call(1, ...update), /--expect/);
  assert.match(call(1, ...update, '--expect', '1'), /history changed/);
  call(0, ...update, '--expect', '2');
  const pins = call(0, '--pins');
  assert.match(pins, /currency=fils.*current.*claude-code.*private/u);
  assert.doesNotMatch(pins, /cents|per line/);
  assert.match(call(1, '--pin', 'currency=cents'), /single/);
  assert.equal(JSON.parse(call(3, '--chars', '40', '--json')).reason, 'budget');
});

test('replacing a pin survives restore, ignoring its source holds, dropping never revives an older value', t => {
  const { root, save, select, recall } = fixture(t);
  save(0, { pins: ['region=obsolete-value'], notes: ['Receipt check.'] });
  save(1, { replacePins: ['region=correct-value'] });
  save(2);
  const result = recall({ query: 'obsolete value receipt' });
  assert.match(result.brief, /region=correct-value.*\nHistorical .*Receipt check/u);
  assert.doesNotMatch(result.brief, /obsolete/);
  const source = inspectCitation(root, scope, result.citations[2]);
  assert.doesNotMatch(JSON.stringify(source), /obsolete/);
  select(3, 'restore', 1);
  assert.match(recall().brief, /region=correct-value/);
  select(4, 'ignore', 2);
  assert.equal(recall().reason, 'ignored-pin-source');
  assert.deepEqual(recall().citations, []);
  assert.doesNotMatch(JSON.stringify(inspectPins(root, scope)), /correct-value|obsolete/);
  select(5, 'include', 2);
  assert.match(recall().brief, /region=correct-value/);
  save(6, { dropPins: ['region'] });
  select(7, 'restore', 1);
  assert.doesNotMatch(recall({ query: 'region obsolete value' }).brief, /region|correct-value|obsolete/);
});

test('an inherited pin checks its original evidence until explicitly revalidated, including after deletion', t => {
  const { root, save, recall } = fixture(t);
  save(0, { watch: ['policy.txt'], pins: ['threshold=500', 'unit=cents'] });
  save(1);
  const path = join(root, 'policy.txt');
  writeFileSync(path, 'updated');
  assert.equal(recall().reason, 'files-changed');
  assert.deepEqual(recall().changed, ['policy.txt']);
  assert.doesNotMatch(recall().brief, /500|cents|Test checkout/);
  const diagnostic = inspectPins(root, scope);
  assert.equal(diagnostic.pins[0].status, 'stale');
  assert.deepEqual(diagnostic.pins[0].changed, ['policy.txt']);
  save(2, { watch: ['policy.txt'], replacePins: ['threshold=600'] });
  assert.equal(recall().status, 'stale');
  save(3, { watch: ['policy.txt'], replacePins: ['unit=cents'] });
  assert.equal(recall().status, 'ready');
  save(4);
  unlinkSync(path);
  assert.equal(recall().status, 'stale');
});

test('private or disallowed sources never become public through a later shared save or restore', async t => {
  const { root, save, select, mcp, recall } = fixture(t);
  save(0, { agent: 'Codex', pins: ['region=private-marker'], watch: ['policy.txt'] });
  save(1, { share: true });
  assert.match(recall().brief, /private-marker/);
  assert.equal(await mcp(), 'No active checkpoint.');
  save(2, { share: true, agent: 'Codex', replacePins: ['region=shared-marker'], watch: ['policy.txt'] });
  select(3, 'restore', 2);
  assert.equal(await mcp({}, agent => agent !== 'codex'), 'No active checkpoint.');
  const source = inspectPins(root, scope).pins[0];
  assert.equal(await mcp({}, (agent, at) => agent !== source.agent || at !== source.at), 'No active checkpoint.');
  assert.match(await mcp(), /region=shared-marker/);
  writeFileSync(join(root, 'policy.txt'), 'edited');
  assert.equal(await mcp(), 'Stale. Recheck watched files.');
  assert.equal(await mcp({}, agent => agent !== 'codex'), 'No active checkpoint.');
  select(4, 'ignore', 3);
  assert.equal(await mcp(), 'No active checkpoint.');
});

test('tight budgets require all pins, distinct citations, rules and next action together before any note', async t => {
  const { save, recall, mcp } = fixture(t);
  save(0, { share: true, pins: ['unit=درهم', 'equation=a=b'] });
  save(1, { share: true, pins: ['tax=5%'], notes: ['Optional detail.'] });
  const contract = recall({ query: 'unmatched' });
  assert.equal(contract.citations.length, 2);
  assert.match(contract.brief, /unit=درهم.*\n.*equation=a=b.*\n.*tax=5%/u);
  const { estimatedTokens: tokens, characters: chars } = contract;
  for (const input of [{ tokens: tokens - 1 }, { chars: chars - 1 }, { tokens: 16, chars: 40 }]) {
    const held = recall(input);
    assert.equal(held.status, 'held');
    assert.deepEqual(held.required, { tokens, chars, entries: 2 });
    assert.deepEqual(held.citations, []);
    assert.equal(held.estimatedTokens, estimateAdaptiveTokens(held.brief));
    assert.doesNotMatch(held.brief, /Test checkout|offline|unit|tax|Optional/);
  }
  assert.deepEqual(recall({ tokens, chars }), contract);
  assert.match(await mcp({ maxEntries: 1 }), /Held/);
  assert.equal(await mcp({ maxEntries: 2 }), contract.brief);
  assert.match(await mcp({ maxTokens: tokens - 1 }), /Held/);
  assert.match(await mcp({ maxEntries: 3 }), /Optional/);
});

test('invalid or competing pin edits never partially commit a handoff', t => {
  const { root, save, recall } = fixture(t);
  save(0, { pins: ['unit=cents'] });
  for (const edits of [
    { pins: ['unit=other'] }, { pins: ['bad key=x'] }, { pins: ['key='] }, { pins: ['key=two\nlines'] },
    { pins: ['key=' + 'a'.repeat(161)] }, { pins: ['key=a', 'key=b'] }, { pins: ['key=\u202Ehidden'] },
    { dropPins: ['unknown'] }, { replacePins: ['unknown=thing'] }, { replacePins: ['unit=dollars'], dropPins: ['unit'] },
    { pins: ['candidate=x'], replacePins: ['missing=1'] }, { pins: Array.from({ length: 8 }, (_, i) => 'k' + i + '=x') },
  ]) assert.throws(() => save(1, { next: 'Invalid.', ...edits }), /pin|key=value/i);
  assert.equal(history(root, scope).revision, 1);
  assert.match(recall().brief, /unit=cents/);
  save(1, { replacePins: ['unit=fils'] });
  assert.throws(() => save(1, { dropPins: ['unit'] }), /history changed/);
  assert.match(recall().brief, /unit=fils/);
});

test('legacy streams upgrade lazily, never copy pins across tasks or sessions and fail closed on damaged data', t => {
  const { save, root, db, recall } = fixture(t);
  save(0);
  function withDb(check) {
    const connection = new DatabaseSync(db);
    try { check(connection); } finally { connection.close(); }
  }
  assert.equal(recall().status, 'ready');
  withDb(c => assert.equal(c.prepare("SELECT 1 FROM sqlite_master WHERE name='checkpoint_pins'").get(), undefined));
  save(1, { pins: ['unit=private-marker'] });
  for (const target of [{ ...scope, task: 'billing' }, { ...scope, session: 'another' }]) {
    save(0, { pins: ['unit=other'] }, target);
    assert.equal(inspectPins(root, target).pins[0].value, 'other');
    assert.doesNotMatch(recall({ query: 'private marker' }, target).brief, /private-marker/);
  }
  assert.match(recall().brief, /unit=private-marker/);
  withDb(c => {
    assert.equal(c.prepare("SELECT count(*) AS hits FROM terms WHERE terms MATCH 'marker'").get().hits, 0);
    c.prepare("UPDATE checkpoint_pins SET body='{}' WHERE stream=?").run('checkout/main');
  });
  assert.throws(() => recall(), /Invalid checkpoint pin ledger/);
  assert.throws(() => save(2), /Invalid checkpoint pin ledger/);
  assert.equal(history(root, scope).revision, 2);
});
