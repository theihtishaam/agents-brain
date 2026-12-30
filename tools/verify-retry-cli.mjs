import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
function fixture(t) {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'retry-cli-'));
  t.after(() => {
    assert.equal(dirname(root), home);
    assert.equal(realpathSync.native(root), root);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const run = (...args) => {
    const task = spawnSync(process.execPath, [cli, 'project', 'retry', ...args], {
      encoding: 'utf8', windowsHide: true, cwd: root, timeout: 30000,
    });
    assert.ifError(task.error);
    return task;
  };
  return { root, run };
}

test('CLI holds a repeated failure, distinguishes test changes, supports deliberate reruns and keeps reports local', t => {
  const { root, run } = fixture(t);
  const testFile = join(root, 'stock.test.mjs');
  const check = "import { appendFileSync } from 'node:fs'; appendFileSync('counter','x'); process.exitCode=1;";
  writeFileSync(testFile, check);
  writeFileSync(join(root, 'units.js'), 'secret code marker');
  const base = ['--task','warehouse','--json'];
  const flags = [...base, '--agent','runner-a','--watch','units.js','--check-file','stock.test.mjs','--run'];
  const cmd = ['--', process.execPath, 'stock.test.mjs'];
  assert.equal(run(...flags, ...cmd.slice(1)).status, 1);
  assert.equal(existsSync(join(root,'counter')), false);
  const failed = run(...flags, ...cmd);
  assert.equal(failed.status, 1, failed.stderr);
  assert.equal(JSON.parse(failed.stdout).status, 'known-failure');
  assert.equal(run(...flags, ...cmd).status, 3);
  assert.equal(readFileSync(join(root,'counter'), 'utf8'), 'x');
  assert.equal(run(...flags, '--force', ...cmd).status, 1);
  assert.equal(readFileSync(join(root,'counter'), 'utf8'), 'xx');
  writeFileSync(testFile, check.replace('exitCode=1','exitCode=0'));
  assert.equal(JSON.parse(run(...base).stdout).status, 'changed-check');
  assert.equal(run(...flags, ...cmd).status, 0);
  const shared = run('--task','warehouse','--share','safe.html');
  assert.equal(shared.status, 0, shared.stderr);
  assert.equal(shared.stdout, '');
  assert.doesNotMatch(readFileSync(join(root, 'safe.html'),'utf8'), /warehouse|runner-a|units\.js|stock\.test|secret code marker/);
  assert.equal(run(...flags, '--html', 'safe.html', ...cmd).status, 1);
  assert.equal(readFileSync(join(root,'counter'), 'utf8'), 'xxx');
});

test('the packaged demo exercises the guard in isolation and exposes a one-file comparison', t => {
  const { root, run } = fixture(t);
  const demo = run('--demo', '--json', '--html', 'report.html');
  assert.equal(demo.status, 0, demo.stderr);
  const result = JSON.parse(demo.stdout);
  assert.equal(result.cycle, true);
  assert.equal(result.attempts.length, 3);
  assert.deepEqual(result.closestPass.changed, ['retry.mjs']);
  assert.equal(existsSync(join(root, '.shadow-brain')), false);
  assert.match(readFileSync(join(root, 'report.html'), 'utf8'), /Back at a known failure/);
});
