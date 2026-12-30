import { lstatSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Command } from 'commander';
import { changeCheckpoint, history, inspectCitation, inspectPins, type Change } from './checkpoint-store.js';
import { recallCheckpoint } from './checkpoint-recall.js';

type Flags = {
  root?: string; task?: string; session?: string; history?: boolean; before?: string; inspect?: string;
  restore?: string; ignore?: string; include?: string; expect?: string; json?: boolean; brief?: boolean;
  demo?: boolean; save?: boolean; agent?: string; watch?: string[]; next?: string; rule?: string[];
  note?: string[]; share?: boolean; query?: string; tokens?: string; chars?: string;
  pins?: boolean; pin?: string[]; replacePin?: string[]; dropPin?: string[];
};
const integer = (v: string) => /^(0|[1-9]\d*)$/u.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : NaN;

function demo() {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'asb-checkpoints-'));
  const created = lstatSync(root, { bigint: true });
  const task = { task: 'checkout', session: 'release' };
  const card = { action: 'save', agent: 'codex', watch: ['cart.txt'], share: false, rules: ['Do not publish.'],
    notes: ['One coupon per invoice.', 'A refund needs its own receipt.'], next: 'Inspect the total.' } as const;
  try {
    const save = (revision: number, agent: string, next: string, notes: string[]) =>
      changeCheckpoint(root, task, revision, { ...card, agent, next, notes, rules: [...card.rules], watch: [...card.watch],
        pins: revision === 0 ? ['currency=cents'] : [] });
    const request = { query: 'coupon', tokens: 96 };
    const read = () => recallCheckpoint(root, task, request);
    writeFileSync(join(root, 'cart.txt'), '33');
    save(0, card.agent, card.next, [...card.notes]);
    save(1, 'VS Code', 'Check the receipt.', ['Mobile view pending.']);
    const ready = read();
    writeFileSync(join(root, 'cart.txt'), '36');
    const stale = read();
    writeFileSync(join(root, 'cart.txt'), '33');
    changeCheckpoint(root, task, 2, { action: 'ignore', id: 2 });
    const ignored = read();
    changeCheckpoint(root, task, 3, { action: 'restore', id: 1 });
    const restored = read();
    if (ready.status !== 'ready' || !ready.brief.includes('currency=cents') || !ready.brief.includes('One coupon per invoice.') ||
        ready.citations.length !== 2 || stale.status !== 'stale' || ignored.status !== 'empty' ||
        restored.status !== 'ready' || !restored.brief.includes(card.next)) throw new Error('The checkpoint exercise did not reproduce.');
    return { ready, stale, ignored, restored };
  } finally {
    const current = lstatSync(root, { bigint: true });
    if (dirname(root) !== home || !current.isDirectory() || current.dev !== created.dev ||
        current.ino !== created.ino || realpathSync.native(root) !== root) throw new Error('The temporary project changed. Cleanup stopped.');
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
}

function run(v: Flags, cmd: Command) {
  const keys = Object.keys(v);
  const exclusive = (allowed: string[]) => {
    if (keys.some(k => !allowed.includes(k))) throw new Error('Choose a single checkpoint operation and its matching options.');
  };
  const common = ['root', 'task', 'session', 'json'];
  // A repeated action target or revision is ambiguous. Lists are explicitly repeatable.
  for (const name of keys.filter(k => !['rule', 'note', 'watch', 'pin', 'replacePin', 'dropPin'].includes(k))) {
    if (cmd.parent?.args.filter(arg => arg.split('=')[0] === '--' + name).length! > 1)
      throw new Error('Repeated checkpoint option --' + name);
  }
  if (v.demo) {
    exclusive(['demo', 'json']);
    const report = demo();
    console.log(v.json ? JSON.stringify(report, null, 2) :
      ['Synthetic checkout · 96 estimated tokens available', report.ready.brief, '',
        'After the edit · ' + report.stale.brief, 'After ignore · ' + report.ignored.brief,
        'After restoring the first handoff', report.restored.brief].join('\n'));
    return;
  }
  if (!v.task || (v.root !== undefined && !v.root.trim())) throw new Error('Choose a task with --task or try --demo.');
  const scope = { task: v.task, session: v.session ?? 'main' };
  const root = v.root ?? process.cwd();
  const action = (['restore', 'ignore', 'include'] as const).find(name => v[name] !== undefined);
  if (v.save || action) {
    let change: Change;
    if (v.save) {
      exclusive([...common, 'save', 'agent', 'next', 'rule', 'note', 'watch', 'share', 'expect', 'pin', 'replacePin', 'dropPin']);
      if (!v.agent || !v.next || !v.watch?.length) throw new Error('Save requires a named --agent, --next action and at least one --watch file.');
      if ((v.replacePin || v.dropPin) && v.expect === undefined) throw new Error('Use the --expect revision from --pins to change a pin.');
      change = { action: 'save', agent: v.agent, next: v.next, watch: v.watch, notes: v.note ?? [],
        rules: v.rule ?? [], share: v.share === true, pins: v.pin, replacePins: v.replacePin, dropPins: v.dropPin };
    } else {
      exclusive([...common, action!, 'expect']);
      const id = integer(v[action!]!);
      if (!(id > 0) || v.expect === undefined) throw new Error('Specify a checkpoint number and the --expect revision from --history.');
      change = { action: action!, id };
    }
    const state = changeCheckpoint(root, scope, integer(v.expect ?? '0'), change);
    console.log(v.json ? JSON.stringify(state) :
      'Revision ' + state.revision + ' · Selected checkpoint ' + (state.selected || 'none') + ' · Project files untouched.');
    return;
  }
  if (v.pins) {
    exclusive([...common, 'pins']);
    const report = inspectPins(root, scope);
    console.log(v.json ? JSON.stringify(report, null, 2) :
      ['Revision ' + report.revision + ' | Selected checkpoint ' + (report.selected || 'none'),
        ...(report.pins.length ? report.pins.map(p => [
          p.key + '=' + (p.value ?? '(withheld)'), p.status, '#' + p.id, '[' + p.citation + ']', p.agent, p.at,
          p.shared ? 'shareable' : 'private', ...(p.changed.length ? ['changed ' + p.changed.join(', ')] : []),
        ].join('   ')) : ['No pinned decisions.'])].join('\n'));
    return;
  }
  if (v.history) {
    exclusive([...common, 'history', 'before']);
    const h = history(root, scope, v.before === undefined ? undefined : integer(v.before));
    console.log(v.json ? JSON.stringify(h, null, 2) :
      ['Revision ' + h.revision + ' · Selected checkpoint ' + (h.selected || 'none'),
        ...h.entries.map(e => [e.id, e.agent, e.at, '[' + e.citation + ']', e.ignored ? 'ignored' : e.shared ? 'shareable' : 'private'].join('   ')),
        ...('before' in h ? ['Earlier checkpoints · use --before ' + h.before] : [])].join('\n'));
    return;
  }
  if (v.inspect !== undefined) {
    exclusive([...common, 'inspect']);
    console.log(JSON.stringify(inspectCitation(root, scope, v.inspect), null, 2));
    return;
  }
  exclusive([...common, 'query', 'tokens', 'chars', 'brief']);
  if (v.json && v.brief) throw new Error('Choose --brief or --json.');
  const result = recallCheckpoint(root, scope, { query: v.query, tokens: v.tokens === undefined ? undefined : integer(v.tokens),
    chars: v.chars === undefined ? undefined : integer(v.chars) });
  console.log(v.json ? JSON.stringify(result, null, 2) : result.brief);
  if (result.status !== 'ready') process.exitCode = 3;
}

export function registerCheckpoint(project: Command) {
  const collect = (value: string, list: string[] = []) => [...list, value];
  project.command('checkpoint')
    .description('Save or recall a versioned task handoff with cited notes and file drift checks')
    .option('--root <path>', 'Existing project root')
    .option('--task <id>', 'Lowercase task slug')
    .option('--session <id>', 'Independent session slug, default main')
    .option('--save', 'Save a new checkpoint and select it')
    .option('--expect <revision>', 'Required for updates, defaults to 0 on first save')
    .option('--agent <name>', 'Agent label, such as VS Code')
    .option('--watch <file>', 'Project-relative file to fingerprint, repeatable', collect)
    .option('--next <text>', 'Next action, one line')
    .option('--rule <text>', 'Active constraint, repeat for each constraint on each save', collect)
    .option('--pin <key=value>', 'Add a decision inherited by future checkpoints in this task and session, repeatable', collect)
    .option('--replace-pin <key=value>', 'Correct a decision or refresh its watched evidence with --save --expect', collect)
    .option('--drop-pin <key>', 'Retire a decision with --save --expect, repeatable', collect)
    .option('--pins', 'Inspect current decisions, source checkpoints, sharing and file drift locally')
    .option('--note <text>', 'Searchable historical observation, repeatable', collect)
    .option('--share', 'Make this checkpoint eligible for permitted local MCP readers with note sharing enabled')
    .option('--history', 'Show the current revision and up to 20 checkpoint citations')
    .option('--before <id>', 'Page through earlier history')
    .option('--inspect <citation>', 'Inspect one saved checkpoint and its current drift')
    .option('--restore <id>', 'Select a prior context without changing project files')
    .option('--ignore <id>', 'Exclude this version from recall')
    .option('--include <id>', 'Re-enable this version without selecting it')
    .option('--query <text>', 'Search saved notes in this task and session')
    .option('--tokens <n>', 'Estimated response token budget, default 160')
    .option('--chars <n>', 'Response character ceiling, default 4096')
    .option('--brief', 'Print the bounded handoff only (default)')
    .option('--json', 'Add machine-readable details outside the brief budget')
    .option('--demo', 'Exercise a synthetic project without using a model')
    .action(run);
}
