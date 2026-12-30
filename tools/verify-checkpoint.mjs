import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changeCheckpoint, history, inspectCitation } from '../dist/brain/checkpoint-store.js';
import { recallCheckpoint } from '../dist/brain/checkpoint-recall.js';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const scope = { task: 'checkout', session: 'main' };
const card = { action: 'save', agent: 'Codex', watch: ['cart.txt'], next: 'Verify coupon total.',
  rules: ['Do not publish.'], notes: ['Save price in cents.'], share: false };
const db = '.shadow-brain/checkpoints/memory-v1.sqlite';
function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'asb checkpoint '));
  t.after(() => {
    assert.equal(realpathSync.native(root), root);
    assert.equal(dirname(root), home);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const cart = join(root, 'cart.txt');
  writeFileSync(cart, 'UNPUBLISHED-PROJECT-SOURCE');
  const call = (status, ...args) => {
    const child = spawnSync(process.execPath, [cli, 'project', 'checkpoint', ...args], {
      cwd: root, windowsHide: true, encoding: 'utf8', timeout: 20000,
    });
    assert.equal(child.status, status, String(child.error ?? child.stderr) + child.stdout);
    return status === 1 ? child.stderr : child.stdout.trim();
  };
  const save = (revision, fields = {}, target = scope) => changeCheckpoint(root, target, revision, { ...card, ...fields });
  const recall = (input = {}, target = scope) => recallCheckpoint(root, target, input);
  return { root, cart, save, recall, call };
}

test('independent CLI processes recover notes, check citations and hold stale handoffs', t => {
  const { call, root, cart } = fixture(t);
  const task = ['--task', 'checkout'];
  assert.match(call(3, ...task), /No active/);
  assert.ok(!existsSync(join(root, '.shadow-brain')));
  const first = JSON.parse(call(0, ...task, '--save', '--agent', 'Claude Code', '--watch', 'cart.txt',
    '--next', 'Verify invoice.', '--rule', 'Do not publish.', '--note', 'Apply one coupon.', '--json'));
  assert.equal(first.revision, 1);
  call(0, ...task, '--save', '--agent', 'VS Code', '--expect', '1', '--watch', 'cart.txt',
    '--next', 'Review receipt.', '--rule', 'Keep private.');
  const output = JSON.parse(call(0, ...task, '--query', 'coupon', '--tokens', '96', '--json'));
  assert.equal(output.status, 'ready');
  assert.equal(output.citations.length, 2);
  assert.match(output.brief, /Historical.*Apply one coupon/);
  assert.doesNotMatch(output.brief, /UNPUBLISHED|cart\.txt|Verify invoice/);
  const previous = JSON.parse(call(0, ...task, '--inspect', output.citations[1]));
  assert.equal(previous.agent, 'claude-code');
  assert.deepEqual(previous.files, ['cart.txt']);
  assert.ok(!readFileSync(join(root, db)).includes('UNPUBLISHED-PROJECT-SOURCE'));
  writeFileSync(cart, 'updated');
  assert.match(call(3, ...task, '--brief'), /Stale/);
  assert.match(call(1, ...task, '--restore', '1', '--expect', '1'), /changed/);
  call(0, ...task, '--restore', '1', '--expect', '2');
  assert.match(call(3, ...task), /Stale/);
  assert.equal(readFileSync(cart, 'utf8'), 'updated');
  assert.equal(JSON.parse(call(0, ...task, '--history', '--json')).revision, 3);
});

test('ignore never silently promotes older work, and restoring removes future versions from recall', t => {
  const { root, save, recall, cart } = fixture(t);
  save(0);
  save(1, { next: 'Second', notes: ['Future price.'] });
  const shift = (revision, action, id) => changeCheckpoint(root, scope, revision, { action, id });
  shift(2, 'ignore', 1);
  assert.doesNotMatch(recall({ query: 'price' }).brief, /cents/);
  assert.throws(() => shift(3, 'restore', 1), /Include/);
  shift(3, 'ignore', 2);
  assert.equal(recall().status, 'empty');
  shift(4, 'include', 1);
  shift(5, 'include', 2);
  assert.equal(recall().status, 'empty');
  shift(6, 'restore', 1);
  assert.doesNotMatch(recall({ query: 'price' }).brief, /Future/);
  assert.equal(history(root, scope).entries.length, 2);
  unlinkSync(cart);
  assert.deepEqual(recall().changed, ['cart.txt']);
  assert.doesNotMatch(recall().brief, /Verify coupon/);
});

test('rank indexed matches, preserve citations across 100 restarts and page through immutable versions', t => {
  const { save, recall, root } = fixture(t);
  save(0, { notes: ['A refund voucher needs two approvals.', 'Unused note.'] });
  for (let i = 1; i <= 100; i++) save(i, { notes: ['Unrelated event ' + i] });
  save(101, { notes: ['One voucher, no other terms.'] });
  save(102, { notes: ['Journée terminée.'] });
  const result = recall({ query: 'refund voucher', tokens: 128 });
  assert.match(result.brief, /two approvals.*\n.*no other terms/);
  assert.doesNotMatch(result.brief, /event|Unused/);
  assert.equal(inspectCitation(root, scope, result.citations[1]).id, 1);
  const head = history(root, scope);
  assert.equal(head.entries.length, 20);
  assert.equal(head.before, 84);
  assert.equal(history(root, scope, head.before).entries[0].id, 83);
  assert.match(recall({ query: 'journee' }).brief, /Journée/);
});

test('scope is rooted to the project, task and session even when another project copies the database', t => {
  const { save, root, recall } = fixture(t);
  const second = { ...scope, session: 'release' }, other = { ...scope, task: 'billing' };
  save(0);
  const citation = recall().citations[0];
  save(0, { next: 'Private release.', notes: ['Private price.'] }, second);
  save(0, { next: 'Billing review.' }, other);
  assert.doesNotMatch(recall({ query: 'price' }).brief, /Private|Billing/);
  assert.throws(() => inspectCitation(root, second, citation), /Unknown/);
  const fresh = join(root, 'independent-project');
  mkdirSync(dirname(join(fresh, db)), { recursive: true });
  copyFileSync(join(root, db), join(fresh, db));
  assert.throws(() => history(fresh, scope), /different project/);
});

test('tiny budgets return all constraints or none, including Unicode and exact boundary sizes', t => {
  const { save, recall } = fixture(t);
  save(0, { rules: ['Do not publish.', '保持原样。'], notes: ['Additional '.repeat(24)] });
  const whole = recall({ query: 'unmatched' });
  for (const input of [{ tokens: 16 }, { chars: 40 }, { tokens: whole.estimatedTokens - 1 }, { chars: whole.characters - 1 }]) {
    const held = recall(input);
    assert.equal(held.status, 'held');
    assert.doesNotMatch(held.brief, /publish|Verify/);
    assert.ok(held.estimatedTokens <= (input.tokens ?? 160));
    assert.ok(held.characters <= (input.chars ?? 4096));
  }
  const just = recall({ tokens: whole.estimatedTokens, chars: whole.characters });
  assert.equal(just.brief, whole.brief);
  assert.equal(estimateAdaptiveTokens(just.brief), just.estimatedTokens);
  assert.match(just.brief, /保持原样/);
});

test('unsafe file names, malformed input, conflicting writes and repeated flags fail closed', t => {
  const { save, recall, root, call } = fixture(t);
  for (const path of ['../cart.txt', '.env', 'secret.json', 'C:\\files\\cart.txt', 'node_modules/other', 'missing']) {
    assert.throws(() => save(0, { watch: [path] }));
  }
  assert.throws(() => save(0, { next: 'bad\nline' }));
  save(0);
  assert.throws(() => save(0), /changed/);
  assert.equal(history(root, scope).revision, 1);
  assert.throws(() => recall({ query: '"*' }));
  assert.throws(() => recall({ tokens: 15 }));
  assert.match(call(1, '--task', 'checkout', '--tokens', '128', '--tokens', '32'), /Repeated/);
  assert.match(call(1, '--task', 'checkout', '--restore', '1', '--ignore', '1', '--expect', '1'), /single/);
  assert.match(call(1, '--task', 'checkout', '--save', '--next', 'a'), /Save requires/);
});

test('demo executes the full lifecycle and leaves the current workspace alone', t => {
  const { call, root } = fixture(t);
  const report = JSON.parse(call(0, '--demo', '--json'));
  assert.deepEqual(Object.values(report).map(x => x.status), ['ready', 'stale', 'empty', 'ready']);
  assert.ok(report.ready.estimatedTokens <= 96);
  assert.ok(!existsSync(join(root, '.shadow-brain')));
});
