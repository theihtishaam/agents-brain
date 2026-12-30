import type { Command } from 'commander';
import { GlobalBrain } from './global-brain.js';
import { projectStorage } from './project-memory.js';
import { ProjectPolicyStore } from './project-policy.js';
import { demoRescue, rescue, rescueDefaults, type RescueReport } from './rescue.js';
import { pendingRescue, rescueHook } from './rescue-hook.js';

type Options = { query?: string; from: string; tools: string; remaining: string; reserve: string; reason: string;
  demo?: boolean; print?: boolean; json?: boolean; pending?: boolean };

function summary(report: RescueReport) {
  const { selected, rows } = report;
  const lines = ['Shadow Brain | ' + report.reason + ' | ' + report.status,
    report.remainingTokens + ' left | ' + report.reserveTokens + ' reserved | ' + report.availableTokens + ' available (est. tokens)'];
  for (const row of rows) lines.push(row.tool + ' | ' + row.status +
    (row.requiredTokens ? ' | needs ' + row.requiredTokens + ' of ' + row.budget : ''));
  if (selected) {
    lines.push('Resume in ' + selected.tool + ' with all ' + selected.items + ' items. ' + selected.headroom + ' tokens left after reserve.',
      'Same checkpoint, full vs compact formatting: ' + selected.baselineTokens + ' vs ' + selected.tokens + ' estimated tokens.',
      'Use --print to inspect the private handoff. No agents launched.');
  } else {
    lines.push(report.status === 'held' ? 'Check receiver limits and resolve any checkpoint warnings before continuing.'
      : 'Check sharing and the task name. A single recent shared checkpoint must match.');
  }
  return lines.join('\n');
}

async function run(directory: string, options: Options) {
  if (options.json && options.print) throw new TypeError('Choose --json or --print.');
  if ([options.demo, options.pending, options.query !== undefined].filter(Boolean).length !== 1)
    throw new TypeError('Choose one of --demo, --pending or --query <task>.');
  if (![options.remaining, options.reserve].every(text => /^\d{1,7}$/u.test(text))) throw new TypeError('Use whole token counts.');
  const budget = { remainingTokens: Number(options.remaining), reserveTokens: Number(options.reserve),
    tools: options.tools.split(',').map(t => t.trim()) };
  const args = { ...budget, from: options.from, reason: options.reason };
  let report: RescueReport | undefined;
  if (options.demo) report = await demoRescue(args);
  else {
    const { root, projectId, storagePath } = projectStorage(directory);
    const brain = GlobalBrain.createIsolated({ dbPath: storagePath });
    try {
      const expectedRevision = new ProjectPolicyStore(root, projectId).get().revision;
      report = options.pending ? pendingRescue(root, brain, expectedRevision, budget)
        : rescue(root, brain, { ...args, expectedRevision, query: options.query });
    } finally { await brain.shutdown(); }
  }
  if (!report) throw new Error('No unique current interruption. Choose the task with --query instead.');
  if (!report.selected) process.exitCode = 1;
  if (options.print) {
    if (report.selected) process.stdout.write(report.selected.markdown);
    else console.error('Handoff held. Run without --print to see why.');
  } else console.log(options.json ? JSON.stringify(report, null, 2) : summary(report));
}

export function registerRescue(project: Command) {
  project.command('rescue').allowExcessArguments(false).argument('[directory]', 'Trusted project directory', process.cwd())
    .description('Find the first permitted agent with space for the entire checkpoint and a reply')
    .option('--query <task>', 'Shared task, issue or path')
    .option('--pending', 'Look for one current interruption recorded by a configured hook')
    .option('--from <host>', 'Interrupted agent', rescueDefaults.from)
    .option('--reason <kind>', 'quota, context or interrupted', rescueDefaults.reason)
    .option('--tools <hosts>', 'Destination preference order, comma-separated', rescueDefaults.tools.join(','))
    .option('--remaining <number>', 'Estimated tokens left at destination', '900')
    .option('--reserve <number>', 'Keep this much space for a reply', '512')
    .option('--demo', 'Use an isolated sample project')
    .option('--print', 'Print only the private checkpoint text if it fits')
    .option('--json', 'Include private identifiers and checkpoint text')
    .action(run);
  project.command('rescue-hook').allowExcessArguments(false).argument('[directory]', 'Trusted project root', process.cwd())
    .description('Restore a bound checkpoint after compaction or mark an interruption')
    .requiredOption('--target <host>', 'codex or claude-code')
    .action(async (directory, options) => {
      const value = await rescueHook(directory, options.target, process.stdin);
      process.stdout.write(JSON.stringify(value ?? {}) + '\n');
    });
}
