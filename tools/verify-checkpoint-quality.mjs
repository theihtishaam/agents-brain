import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { recallCheckpoint } from '../dist/brain/checkpoint-recall.js';
import { changeCheckpoint, history, inspectCitation } from '../dist/brain/checkpoint-store.js';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';

const scope = { task: 'order', session: 'day' };
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function project(t) {
  const parent = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(parent, 'checkpoint quality '));
  const initial = lstatSync(root, { bigint: true });
  t.after(() => {
    const final = lstatSync(root, { bigint: true });
    assert.equal(dirname(root), parent);
    assert.equal(realpathSync.native(root), root);
    assert.ok(final.isDirectory() && final.dev === initial.dev && final.ino === initial.ino);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const file = join(root, 'prices.txt');
  writeFileSync(file, '33');
  function save(revision, notes, extras = {}, stream = scope) {
    return changeCheckpoint(root, stream, revision, {
      action: 'save', agent: 'codex', next: 'Check totals.', rules: ['Stay offline.'],
      notes, watch: ['prices.txt'], share: false, ...extras,
    });
  }
  return { root, file, save };
}

function checkBounded(result, tokens, chars) {
  assert.equal(result.estimatedTokens, estimateAdaptiveTokens(result.brief));
  assert.equal(result.characters, result.brief.length);
  assert.ok(result.characters <= chars && result.estimatedTokens <= tokens);
  const cited = [...result.brief.matchAll(/\[([0-9a-f]{16})\]/gu)].map(m => m[1]);
  assert.deepEqual([...new Set(cited)], result.citations);
}

test('six focused searches recover the exact older source beyond the first history page', t => {
  const { root, save } = project(t);
  const probes = [
    ['receipt rounding', 'Receipt rounding uses cents.'],
    ['mobile locale', 'Mobile locale defaults to Arabic.'],
    ['cafe deposit', 'Café deposit is refundable.'],
    ['shipping threshold', 'Shipping threshold is 250.'],
    ['خصم الطلب', 'خصم الطلب ثلاثة.'],
    ['order INV_290', 'Order INV-290 is prepaid.'],
  ];
  let rev = 0;
  for (const [, answer] of probes) save(rev++, [answer]);
  // Newer but only partial matches must not crowd out a more relevant result.
  for (let i = 0; i < 24; i++) {
    save(rev++, ['Receipt mobile cafe shipping خصم order. Trial ' + i]);
  }
  save(rev++, ['Recheck the label.'], { agent: 'VS Code' });
  const h = history(root, scope);
  assert.equal(h.revision, rev);
  assert.equal(h.entries.length, 20);
  const older = history(root, scope, h.before).entries;
  let peak = 0;
  for (const [i, [query, answer]] of probes.entries()) {
    const result = recallCheckpoint(root, scope, { query, tokens: 72, chars: 220 });
    checkBounded(result, 72, 220);
    assert.equal(result.status, 'ready');
    const source = older.find(c => c.id === i + 1).citation;
    assert.equal(result.brief.split('\n')[3], 'Historical [' + source + '] ' + answer);
    assert.equal(result.citations[0], h.entries[0].citation);
    assert.deepEqual(inspectCitation(root, scope, source).notes, [answer]);
    peak = Math.max(peak, result.estimatedTokens);
  }
  t.diagnostic('6/6 first historical hits across 31 checkpoints. Peak ' + peak + ' estimated tokens.');
});

test('a tiny handoff keeps the complete active contract or withholds the entire contract', t => {
  const { root, save } = project(t);
  const rules = ['Use cents.', 'Stay offline.', 'لا تنشر.'];
  save(0, ['Receipt: quantity is one.', 'Receipt: retain the lot number.'], { rules });
  const citation = history(root, scope).entries[0].citation;
  const required = ['Saved context [' + citation + ']', 'Next Check totals.', ...rules.map(r => 'Rule ' + r)].join('\n');
  const min = estimateAdaptiveTokens(required);
  let held = 0, ready = 0;
  for (const tokens of [16, 24, min - 1, min, min + 1, 48, 64, 96]) {
    for (const chars of [40, required.length - 1, required.length, 120, 180, 4096]) {
      const result = recallCheckpoint(root, scope, { query: 'receipt', tokens, chars });
      checkBounded(result, tokens, chars);
      if (tokens < min || chars < required.length) {
        assert.equal(result.status, 'held');
        assert.doesNotMatch(result.brief, /Check totals|Use cents|Stay offline|Receipt/u);
        assert.deepEqual(result.citations, []);
        held++;
      } else {
        assert.equal(result.status, 'ready');
        assert.ok(result.brief.startsWith(required));
        for (const line of result.brief.split('\n').slice(2 + rules.length)) {
          assert.ok(['Note Receipt: quantity is one.', 'Note Receipt: retain the lot number.'].includes(line));
        }
        ready++;
      }
    }
  }
  assert.equal(held + ready, 48);
  assert.ok(held > 0 && ready > 0);
  t.diagnostic('48/48 budget pairs. ' + ready + ' complete contracts and ' + held + ' withheld handoffs.');
});

test('a correction takes precedence, ignoring removes it, and restoring excludes later records', t => {
  const { root, save } = project(t);
  save(0, ['Shipping threshold is 250.'], { next: 'Apply old threshold.', rules: ['Threshold 250.'] });
  save(1, ['Shipping threshold is 400.'], { next: 'Apply new threshold.', rules: ['Threshold 400.'] });
  const [latest, first] = history(root, scope).entries;
  const read = () => recallCheckpoint(root, scope, { query: 'shipping threshold', tokens: 160 });
  const current = read();
  assert.equal(current.status, 'ready');
  assert.deepEqual(current.citations, [latest.citation, first.citation]);
  assert.match(current.brief, /Next Apply new threshold\.\nRule Threshold 400\.\nNote Shipping threshold is 400\./u);
  assert.ok(current.brief.includes('Historical [' + first.citation + '] Shipping threshold is 250.'));
  assert.doesNotMatch(current.brief, /Apply old|Rule Threshold 250/u);
  changeCheckpoint(root, scope, 2, { action: 'ignore', id: 2 });
  assert.equal(read().status, 'empty');
  changeCheckpoint(root, scope, 3, { action: 'include', id: 2 });
  assert.equal(read().status, 'empty');
  changeCheckpoint(root, scope, 4, { action: 'restore', id: 1 });
  assert.deepEqual(read().citations, [first.citation]);
  assert.doesNotMatch(read().brief, /[Tt]hreshold (?:is )?400|Apply new/u);
  changeCheckpoint(root, scope, 5, { action: 'restore', id: 2 });
  assert.deepEqual(read(), current);
});

test('duplicate notes consume one slot, earlier evidence can be inspected and ignored independently', t => {
  const { root, save } = project(t);
  const priorFile = join(root, 'old-policy.txt');
  writeFileSync(priorFile, 'v1');
  const duplicate = 'Retail orders use USD.';
  save(0, [duplicate, 'Retail invoices require a billing address.'], { watch: ['old-policy.txt'] });
  save(1, [duplicate, duplicate]);
  const [current, prior] = history(root, scope).entries;
  const read = () => recallCheckpoint(root, scope, { query: 'retail' });
  const result = read();
  assert.deepEqual(result.citations, [current.citation, prior.citation]);
  assert.equal(result.brief.split(duplicate).length, 2);
  assert.ok(result.brief.includes('Historical [' + prior.citation + '] Retail invoices require a billing address.'));
  writeFileSync(priorFile, 'v2');
  assert.deepEqual(inspectCitation(root, scope, current.citation).changed, []);
  assert.deepEqual(inspectCitation(root, scope, prior.citation).changed, ['old-policy.txt']);
  changeCheckpoint(root, scope, 2, { action: 'ignore', id: 1 });
  assert.deepEqual(read().citations, [current.citation]);
  assert.doesNotMatch(read().brief, /billing address/u);
});

test('unknown queries, task and session boundaries, and reader controls prevent misleading retrieval', t => {
  const { root, save } = project(t);
  const otherSession = { ...scope, session: 'night' }, otherTask = { ...scope, task: 'returns' };
  save(0, ['Freight value NIGHT.'], {}, otherSession);
  save(0, ['Freight value RETURNS.'], {}, otherTask);
  save(0, ['Freight value LOCAL.']);
  save(1, ['Freight value EDITOR.'], { share: true, agent: 'VS Code' });
  save(2, ['Freight value PUBLIC.'], { share: true });
  const query = { query: 'freight', tokens: 160 };
  const local = recallCheckpoint(root, scope, query);
  assert.match(local.brief, /LOCAL/u);
  assert.doesNotMatch(local.brief, /NIGHT|RETURNS/u);
  const authorized = recallCheckpoint(root, scope, query, agent => agent === 'codex');
  assert.match(authorized.brief, /PUBLIC/u);
  assert.doesNotMatch(authorized.brief, /EDITOR|LOCAL|NIGHT|RETURNS/u);
  assert.equal(recallCheckpoint(root, scope, query, () => false).status, 'empty');
  const miss = recallCheckpoint(root, scope, { query: 'unobserved' });
  assert.equal(miss.status, 'ready');
  assert.doesNotMatch(miss.brief, /Freight|Note |Historical /u);
  assert.equal(recallCheckpoint(root, { ...scope, session: 'missing' }, query).status, 'empty');
  assert.throws(() => inspectCitation(root, otherSession, local.citations[0]), /Unknown citation/);
});

test('a fresh CLI process recalls the same cited context, holds changed or missing evidence, and recovers', t => {
  const { root, save, file } = project(t);
  save(0, ['Discount is 3.']);
  save(1, ['Total is 33.'], { agent: 'Claude Code' });
  const query = { query: 'discount', tokens: 64 };
  const expected = recallCheckpoint(root, scope, query);
  const restored = JSON.parse(execFileSync(process.execPath, [cli, 'project', 'checkpoint', '--root', root,
    '--task', scope.task, '--session', scope.session, '--query', query.query, '--tokens', '64', '--json'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }));
  assert.deepEqual(restored, expected);
  assert.equal(expected.citations.length, 2);
  for (const mutate of [() => writeFileSync(file, '36'), () => unlinkSync(file)]) {
    mutate();
    const result = recallCheckpoint(root, scope, query);
    assert.equal(result.status, 'stale');
    assert.deepEqual(result.changed, ['prices.txt']);
    assert.deepEqual(result.citations, []);
    assert.doesNotMatch(result.brief, /Discount|Total|Check totals/u);
  }
  writeFileSync(file, '33');
  assert.deepEqual(recallCheckpoint(root, scope, query), expected);
});
