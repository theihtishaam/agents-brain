import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ensureProjectDirectory, projectLocalPath, projectRoot, readProjectFile, skipProjectTreeName } from './project-kit-paths.js';

export interface RetryReport {
  task: string;
  status: 'unseen' | 'known-failure' | 'known-pass' | 'inconsistent' | 'changed-check';
  watched: string[];
  checks: string[];
  attempts: { number: number; agent: string; at: string; exitCode: number; sameCheck: boolean; changed: string[] }[];
  matches: number;
  cycle: boolean;
  closestPass?: { number: number; agent: string; changed: string[] };
}
export interface RetryInput {
  task: string; agent: string; watched: string[]; checks: string[]; argv: string[];
  force?: boolean; timeoutMs?: number;
}

const directory = '.shadow-brain/retries';
const limit = 64;
const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const pathList = z.array(z.string().max(240)).min(1).max(16);
const entry = z.strictObject({
  agent: slug, at: z.iso.datetime(), exitCode: z.number().int().min(0).max(1),
  command: hash, tests: hash, source: z.array(hash).min(1).max(16),
});
const schema = z.strictObject({
  format: z.literal('asb-retry/v1'), task: slug, project: hash, watched: pathList, checks: pathList,
  history: z.array(entry).max(limit),
});
type Log = z.infer<typeof schema>;
type State = Pick<Log['history'][number], 'tests' | 'source'>;
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const key = (task: string) => directory + '/task-' + task + '.json';
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function requireSlug(value: string) {
  if (!slug.safeParse(value).success) throw new TypeError('Use a short lowercase task or agent label with letters, digits, hyphens and underscores.');
  return value;
}
function names(list: string[]) {
  if (!pathList.safeParse(list).success) throw new TypeError('Specify 1 to 16 source files and 1 to 16 check files.');
  const paths = list.map(name => name.replaceAll('\\', '/'));
  if (paths.some(path => path.split('/').some(p => !p || skipProjectTreeName(p) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)|(^|[_.-])(secrets?|credentials?|private[-_]?key)([_.-]|$)|\.(pfx|pem|key|p12|kdbx)$/iu.test(p) ||
    /[\p{Cc}\p{Cf}]/u.test(p)))) throw new TypeError('Use ordinary project source and test files outside hidden and sensitive paths.');
  return paths.sort();
}
function validatePaths(watched: string[], checks: string[]) {
  const all = [...watched, ...checks];
  if (new Set(all.map(p => p.toLowerCase())).size !== all.length) throw new Error('Source and check file lists must be distinct.');
}
function load(root: string, task: string) {
  const bytes = readProjectFile(root, key(requireSlug(task)), 1024 * 1024);
  if (!bytes) return;
  try {
    const log = schema.parse(JSON.parse(bytes.toString('utf8')));
    if (log.task !== task || log.project !== digest(root) || !equal(log.watched, names(log.watched)) ||
        !equal(log.checks, names(log.checks)) || log.history.some(row => row.source.length !== log.watched.length)) throw Error();
    validatePaths(log.watched, log.checks);
    return log;
  } catch { throw new Error('Invalid retry history or different project. Use a new task label.'); }
}
function snapshot(root: string, log: Log): State {
  let left = 16 * 1024 * 1024;
  const fingerprint = (path: string) => {
    const bytes = readProjectFile(root, path, Math.min(left, 4 * 1024 * 1024));
    if (!bytes) throw new Error('A declared file is missing. Check the watched files before retrying.');
    left -= bytes.length;
    return digest(bytes);
  };
  return { tests: digest(JSON.stringify(log.checks.map(fingerprint))), source: log.watched.map(fingerprint) };
}

// Compare observations only under the same command AND test contents. A
// repeated state with conflicting outcomes is never suppressed or suggested.
function summarize(log: Log, current: State, command: string): RetryReport {
  const { task, watched, checks, history } = log;
  const attempts = history.map((item, i) => ({
    number: i + 1, agent: item.agent, at: item.at, exitCode: item.exitCode,
    sameCheck: item.command === command && item.tests === current.tests,
    changed: watched.filter((_, n) => current.source[n] !== item.source[n]),
  }));
  const applicable = attempts.filter(row => row.sameCheck);
  const exact = applicable.filter(row => row.changed.length === 0);
  const verdicts = new Set(exact.map(row => row.exitCode));
  const status = verdicts.size > 1 ? 'inconsistent' : verdicts.has(0) ? 'known-pass' : verdicts.has(1) ? 'known-failure' :
    history.length && !applicable.length ? 'changed-check' : 'unseen';
  const cycle = exact.length > 0 && applicable.some(a => a.number > exact[0].number && a.changed.length > 0);
  const result: RetryReport = { task, watched, checks, attempts, matches: exact.length, status, cycle };
  const best = applicable.filter(a => a.exitCode === 0 && a.changed.length > 0 &&
    !applicable.some(b => b.exitCode !== 0 && equal(history[a.number - 1].source, history[b.number - 1].source)))
    .sort((a, b) => a.changed.length - b.changed.length || b.number - a.number)[0];
  if (best && (status === 'known-failure' || status === 'unseen')) {
    result.closestPass = { number: best.number, agent: best.agent, changed: best.changed };
  }
  return result;
}

/** Read-only. A caller filtering hosts must never learn counts or paths of hidden attempts. */
export function inspectRetry(directory: string, task: string, agentAllowed?: (name: string, at: string) => boolean): RetryReport {
  const root = projectRoot(directory);
  const log = load(root, task);
  if (log && agentAllowed) log.history = log.history.filter(row => agentAllowed(row.agent, row.at));
  if (!log?.history.length) return { task, status: 'unseen', attempts: [], watched: [], checks: [], matches: 0, cycle: false };
  return summarize(log, snapshot(root, log), log.history[log.history.length - 1].command);
}

function save(root: string, log: Log) {
  const name = key(log.task);
  const temp = name + '.' + randomUUID() + '.tmp';
  const staged = projectLocalPath(root, temp);
  writeFileSync(staged, JSON.stringify(schema.parse(log)), { flag: 'wx', mode: 0o600 });
  const identity = lstatSync(staged, { bigint: true });
  try {
    const current = lstatSync(projectLocalPath(root, temp), { bigint: true });
    if (current.ino !== identity.ino || current.dev !== identity.dev) throw Error('Retry staging file changed.');
    renameSync(staged, projectLocalPath(root, name));
  } finally {
    const current = lstatSync(projectLocalPath(root, temp), { bigint: true, throwIfNoEntry: false });
    if (current && current.ino === identity.ino && current.dev === identity.dev) unlinkSync(staged);
  }
}

/** CLI only. No command, source text, environment value or process output goes in the log. */
export function recordAttempt(directoryName: string, input: RetryInput) {
  const root = projectRoot(directoryName);
  const task = requireSlug(input.task), agent = requireSlug(input.agent);
  const watched = names(input.watched), checks = names(input.checks);
  validatePaths(watched, checks);
  const { argv, timeoutMs = 30000 } = input;
  if (!Array.isArray(argv) || !argv[0]?.trim() || argv.some(a => typeof a !== 'string' || a.includes('\0')) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 600000) throw new TypeError('Use a trusted executable and a timeout of 100 to 600000 ms.');
  const command = digest(JSON.stringify([process.platform, process.arch, process.version, argv]));
  ensureProjectDirectory(root, directory);
  const lockName = key(task) + '.lock';
  const lock = projectLocalPath(root, lockName);
  const token = randomUUID();
  try { writeFileSync(lock, token, { flag: 'wx', mode: 0o600 }); }
  catch { throw new Error('Retry task is busy or unavailable. Check for an interrupted run before removing a stale task lock.'); }
  try {
    const prior = load(root, task);
    const log: Log = prior ?? { format: 'asb-retry/v1', task, project: digest(root), watched, checks, history: [] };
    if (!equal(log.watched, watched) || !equal(log.checks, checks)) throw new Error('Different watched files. Use the same paths or start another task.');
    const state = snapshot(root, log);
    const before = summarize(log, state, command);
    if (before.status === 'known-failure' && input.force !== true) return { report: before, ran: false, exitCode: 1 };
    const child = spawnSync(argv[0], argv.slice(1), { cwd: root, shell: false, windowsHide: true,
      timeout: timeoutMs, killSignal: 'SIGKILL', stdio: 'ignore' });
    if (child.error || child.signal || (child.status !== 0 && child.status !== 1)) {
      throw new Error('No attempt saved. Check the executable, timeout and exit convention (0 passes, 1 fails).');
    }
    if (!equal(state, snapshot(root, log)) || !equal(prior, load(root, task)) ||
        readProjectFile(root, lockName, 64)?.toString() !== token) {
      throw new Error('The declared files or retry history changed during this run. Result discarded.');
    }
    log.history.push({ agent, at: new Date().toISOString(), exitCode: child.status, command, ...state });
    if (log.history.length > limit) log.history.shift();
    save(root, log);
    return { report: summarize(log, state, command), ran: true, exitCode: child.status };
  } finally {
    if (readProjectFile(root, lockName, 64)?.toString() === token) unlinkSync(projectLocalPath(root, lockName));
  }
}
