import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inspectRetry, recordAttempt } from '../dist/brain/retry.js';

const task = 'checkout';
const log = '.shadow-brain/retries/task-checkout.json';
const lock = log + '.lock';
const source = 'src/price.txt';
const tax = 'src/tax.txt';
const bad = 'private-source-marker';
const command = (...args) => [process.execPath, 'check.mjs', ...args];
const check = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
// private-test-marker
appendFileSync('runs.txt', 'x');
console.log('private-output-marker');
console.error('private-stderr-marker');
const [action, name, value] = process.argv.slice(2);
if (action === 'write') writeFileSync(name, value);
if (action === 'pause') setInterval(() => {}, 1000);
const ok = readFileSync('src/price.txt', 'utf8').startsWith('ok') ||
  process.env.ASB_RETRY_FIXTURE_FLAG === 'private-env-marker';
process.exitCode = action === 'error' ? 2 : ok ? 0 : 1;
`;

function fixture(t) {
  const parent = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(parent, 'shadow-retry-'));
  const prior = process.env.ASB_RETRY_FIXTURE_FLAG;
  delete process.env.ASB_RETRY_FIXTURE_FLAG;
  t.after(() => {
    if (prior === undefined) delete process.env.ASB_RETRY_FIXTURE_FLAG;
    else process.env.ASB_RETRY_FIXTURE_FLAG = prior;
    assert.equal(dirname(root), parent);
    assert.equal(realpathSync.native(root), root);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const write = (name, value) => writeFileSync(join(root, name), value);
  const read = name => readFileSync(join(root, name), 'utf8');
  const exists = name => existsSync(join(root, name));
  mkdirSync(join(root, 'src'));
  write(source, bad);
  write(tax, 'one');
  write('check.mjs', check);
  const run = overrides => recordAttempt(root, {
    task, agent: 'codex', watched: [tax, source], checks: ['check.mjs'],
    argv: command('private-argv-marker'), ...overrides,
  });
  const inspect = allow => inspectRetry(root, task, allow);
  return { root, write, read, exists, run, inspect };
}

test('identical failures are held across agents and normalized paths until forced', t => {
  const { exists, read, run, inspect } = fixture(t);
  assert.equal(inspect().status, 'unseen');
  assert.equal(exists('.shadow-brain'), false);
  const first = run();
  assert.equal(first.ran, true);
  assert.equal(first.exitCode, 1);
  assert.equal(first.report.status, 'known-failure');
  const saved = read(log);
  const held = run({ agent: 'peer', watched: ['src\\price.txt', tax] });
  assert.deepEqual(held, { ran: false, exitCode: 1, report: first.report });
  assert.equal(read('runs.txt'), 'x');
  assert.equal(read(log), saved);
  const repeated = run({ force: true });
  assert.equal(repeated.report.status, 'known-failure');
  assert.equal(repeated.report.matches, 2);
  assert.equal(repeated.report.cycle, false);
  assert.equal(read('runs.txt'), 'xx');
  assert.equal(run().ran, false);
});

test('returning to a failure shows a cycle and the newest closest passing source', t => {
  const { write, run, inspect } = fixture(t);
  run();
  write(source, 'ok-a');
  assert.equal(run().report.status, 'known-pass');
  write(source, 'ok-b');
  run({ agent: 'peer' });
  write(tax, 'two');
  run();
  write(tax, 'one');
  write(source, bad);
  const report = inspect();
  assert.equal(report.cycle, true);
  assert.equal(report.matches, 1);
  assert.deepEqual(report.attempts.map(row => row.changed), [[], [source], [source], [source, tax]]);
  assert.deepEqual(report.closestPass, { number: 3, agent: 'peer', changed: [source] });
  assert.deepEqual(run(), { ran: false, exitCode: 1, report });
  write(source, 'ok-b');
  assert.equal(run().report.matches, 2);
});

test('external state can expose a conflicting result which is never held or suggested', t => {
  const { read, write, inspect, run } = fixture(t);
  run();
  process.env.ASB_RETRY_FIXTURE_FLAG = 'private-env-marker';
  assert.equal(run().ran, false);
  const forced = run({ force: true });
  assert.equal(forced.exitCode, 0);
  assert.equal(forced.report.status, 'inconsistent');
  delete process.env.ASB_RETRY_FIXTURE_FLAG;
  const retry = run();
  assert.equal(retry.ran, true);
  assert.equal(retry.report.status, 'inconsistent');
  assert.deepEqual(retry.report.attempts.map(row => row.exitCode), [1, 0, 1]);
  write(source, 'another price');
  assert.equal(inspect().status, 'unseen');
  assert.equal(inspect().closestPass, undefined);
  const stored = read(log);
  const publicData = stored + JSON.stringify(retry);
  assert.doesNotMatch(publicData, /private-\w+-marker|ASB_RETRY_FIXTURE_FLAG/);
  assert.equal(publicData.includes(JSON.stringify(process.execPath)), false);
  for (const row of JSON.parse(stored).history) {
    for (const hash of [row.command, row.tests, ...row.source]) assert.match(hash, /^[0-9a-f]{64}$/);
  }
});

test('editing the check or changing only argv isolates prior attempts', t => {
  const { write, inspect, run } = fixture(t);
  run();
  write('check.mjs', check + '// different check\n');
  assert.equal(inspect().status, 'changed-check');
  assert.deepEqual(run().report.attempts.map(row => row.sameCheck), [false, true]);
  const variant = { argv: command('different-argument') };
  const changed = run(variant);
  assert.equal(changed.ran, true);
  assert.deepEqual(changed.report.attempts.map(row => row.sameCheck), [false, false, true]);
  assert.equal(run(variant).ran, false);
  write('check.mjs', check);
  assert.equal(inspect().status, 'changed-check');
  assert.equal(run().ran, false);
});

test('unsafe, overlapping, missing and switched paths fail before execution', t => {
  const { root, run, exists, read } = fixture(t);
  for (const path of ['../escape', 'src\\..\\check.mjs', join(root, source), '.env', 'secret.pem']) {
    assert.throws(() => run({ watched: [path] }), /ordinary project|project-relative/);
  }
  assert.throws(() => run({ task: '../other' }), /label/);
  assert.throws(() => run({ watched: ['CHECK.mjs'] }), /distinct/);
  assert.throws(() => run({ checks: [] }), /1 to 16/);
  assert.throws(() => run({ watched: ['missing.txt'] }), /missing/);
  assert.throws(() => run({ checks: ['missing.mjs'] }), /missing/);
  for (const file of ['runs.txt', log, lock]) assert.equal(exists(file), false);
  run();
  assert.throws(() => run({ watched: [source] }), /Different watched files/);
  assert.equal(read('runs.txt'), 'x');
});

test('source, check, history and lock changes during a check discard the result', t => {
  const { run, write, read, exists } = fixture(t);
  run();
  const saved = read(log);
  const race = (name, value) => {
    assert.throws(() => run({ argv: command('write', name, value) }), /discarded/);
    assert.equal(read(name), value);
  };
  race(source, 'ok-changed');
  write(source, bad);
  race('check.mjs', check + '// changed\n');
  write('check.mjs', check);
  assert.equal(read(log), saved);
  const peer = JSON.parse(saved);
  peer.history[0].agent = 'peer';
  race(log, JSON.stringify(peer));
  assert.equal(exists(lock), false);
  race(lock, 'other-owner');
  assert.throws(() => run(), /busy/);
  assert.equal(read(lock), 'other-owner');
  assert.equal(read(log), JSON.stringify(peer));
});

test('launch errors, timeouts and unsupported exit codes leave no failure to hold', t => {
  const { root, run, inspect, exists } = fixture(t);
  for (const options of [
    { argv: [join(root, 'missing-executable')] },
    { argv: command('pause'), timeoutMs: 100 },
    { argv: command('error') },
  ]) {
    assert.throws(() => run(options), /No attempt saved/);
    assert.equal(exists(log), false);
    assert.equal(exists(lock), false);
    assert.equal(inspect().status, 'unseen');
  }
  assert.equal(run().ran, true);
});

test('filtering precedes command selection, numbering, cycle detection and file reads', t => {
  const { root, run, write, inspect } = fixture(t);
  const empty = inspect();
  const first = run();
  write(source, 'ok');
  run({ agent: 'peer' });
  write(source, bad);
  run({ agent: 'hidden', argv: command('other-check') });
  assert.deepEqual(inspect(agent => agent === 'codex'), first.report);
  const peer = inspect(agent => agent === 'peer');
  assert.equal(peer.status, 'unseen');
  assert.deepEqual(peer.closestPass, { number: 1, agent: 'peer', changed: [source] });
  const visible = inspect(agent => agent !== 'hidden');
  assert.equal(visible.cycle, true);
  assert.equal(visible.closestPass.number, 2);
  unlinkSync(join(root, source));
  assert.deepEqual(inspect(() => false), empty);
  assert.throws(() => inspect(), /missing/);
});
