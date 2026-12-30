import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { changeCheckpoint, history } from '../dist/brain/checkpoint-store.js';
import { checkpointLookup } from '../dist/brain/checkpoint-recall.js';
import { estimateAdaptiveTokens } from '../dist/brain/context-retrieval.js';

const scope = { task: 'order', session: 'handoff' };
function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'asb-privacy-'));
  const created = lstatSync(root);
  t.after(() => {
    const current = lstatSync(root);
    assert.equal(dirname(root), home);
    assert.equal(realpathSync.native(root), root);
    assert.equal(current.dev, created.dev);
    assert.equal(current.ino, created.ino);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  writeFileSync(join(root, 'order.txt'), 'source-only-marker');
  const save = (expected, extra = {}) => changeCheckpoint(root, scope, expected, {
    action: 'save', agent: 'vscode', next: 'Inspect receipt.', notes: ['order first observation'],
    rules: ['Keep local.'], watch: ['order.txt'], share: true, ...extra,
  });
  const read = (limits = {}, visible = () => true) => checkpointLookup({
    root, includeNotes: true, visible, limits: { maxEntries: 8, maxTokens: 160, ...limits },
  }, { ...scope, query: 'order', tokens: 8192 });
  return { root, save, read, db: join(root, '.shadow-brain', 'checkpoints', 'memory-v1.sqlite') };
}

test('a new checkout excludes its checkpoint database and journals from ordinary Git staging', t => {
  const {root,save} = fixture(t);
  const git = (...args) => execFileSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8',
    env:Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^GIT_/i.test(name)))});
  git('init','-q','--template=');
  save(0);
  const local='.shadow-brain/checkpoints/';
  assert.equal(readFileSync(join(root,local,'.gitignore'),'utf8').trim(),'*');
  for(const ext of ['', '-wal', '-shm', '-journal']) git('check-ignore','--quiet',local+'memory-v1.sqlite'+ext);
  writeFileSync(join(root,local,'.gitignore'),'*.log\n');
  assert.throws(()=>save(1),/gitignore/);
  assert.equal(readFileSync(join(root,local,'.gitignore'),'utf8'),'*.log\n');
});

test('real hidden and sensitive files are excluded before the database is created', t => {
  const { root, save, db } = fixture(t);
  for (const name of ['.env', 'client-private-key.txt', 'CREdentialS.json', 'client.pfx', 'order.key']) {
    writeFileSync(join(root, name), 'fixture material');
    assert.throws(() => save(0, { watch: [name] }), /sensitive/);
  }
  assert.equal(existsSync(db), false);
  assert.deepEqual(history(root, scope).entries, []);
  assert.equal(existsSync(db), false);
});

test('private checkpoints stay out of a shared search even when they are the strongest text match', async t => {
  const { save, read, db } = fixture(t);
  save(0, { share: false, next: 'private instruction', notes: ['order private observation'] });
  save(1, { agent: 'codex', notes: ['order excluded author'] });
  save(2, { notes: ['order allowed observation'] });
  assert.equal(readFileSync(db).includes('source-only-marker'), false);
  if (process.getuid) assert.equal(lstatSync(db).mode & 0o077, 0);
  const brief = await read({}, name => name === 'vscode');
  assert.match(brief, /order allowed observation/);
  assert.doesNotMatch(brief, /source-only-marker|order\.txt|private|excluded author|Historical/);
  save(3, { share: false });
  assert.match(await read(), /No active/);
});

test('policy budgets override the requested MCP size and changed active files block older results', async t => {
  const { root, save, read } = fixture(t);
  save(0);
  save(1, { notes: ['order second observation'] });
  assert.match(await read(), /Historical/);
  const one = await read({ maxEntries: 1 });
  assert.match(one, /Keep local/);
  assert.doesNotMatch(one, /observation/);
  const limit = estimateAdaptiveTokens(one);
  const same = await read({ maxTokens: limit });
  assert.equal(same, one);
  const short = await read({ maxTokens: limit - 1 });
  assert.match(short, /Held/);
  assert.ok(estimateAdaptiveTokens(short) <= limit - 1);
  writeFileSync(join(root, 'order.txt'), 'fresh private text');
  const stale = await read();
  assert.match(stale, /Stale/);
  assert.doesNotMatch(stale, /source-only|order\.txt|private text|observation|Inspect receipt/);
});
