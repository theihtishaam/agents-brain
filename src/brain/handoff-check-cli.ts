import type { Command } from 'commander';
import { sampleHandoffs, demoQuery, demoRule } from './handoff-example.js';
import { GlobalBrain } from './global-brain.js';
import { checkHandoffs } from './handoff-check.js';
import { projectStorage } from './project-memory.js';
import { ProjectPolicyStore } from './project-policy.js';
import { receiver } from './recall-controls.js';

type Options = { query?: string; tools?: string; tokens?: string; demo?: boolean; json?: boolean; strict?: boolean };
type Report = Awaited<ReturnType<typeof checkHandoffs>>;
async function inspect(directory: string, request: { query: string; tools: string[]; tokenBudget: number }) {
  const store = projectStorage(directory);
  const policies = new ProjectPolicyStore(store.root, store.projectId);
  const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
  try {
    return await checkHandoffs(store.root, brain, { ...request, expectedRevision: policies.get().revision });
  } finally {
    await brain.shutdown();
  }
}

const knownTools = new Set(['codex', 'claude-code', 'opencode', 'cline', 'deepseek-harness', 'kilo-code', 'copilot', 'vscode', 'openclaw']);
const advice = {
  off: 'Enable Session relay in the project to compare shared checkpoints.',
  paused: 'Review project participation settings.',
  disabled: 'Review context and checkpoint settings.',
  'no-match': 'Try a distinctive task or file path from a recent shared checkpoint.',
  ambiguous: 'Narrow the task with a file path or issue number.',
  blocked: 'Review receiver access and handoff settings.',
  repeat: 'Resolve the overlap between completed and pending work.',
  'missing-evidence': 'Add a source to the checkpoint.',
  'missing-next': 'Record a next step in the checkpoint.',
  note: 'Save a checkpoint to replace the progress note.',
  invalid: 'Review the checkpoint and save it again.',
};

// The default view prints field labels and counts. Only --json includes rendered project text.
function describe(report: Report, tools: string[], demo: boolean) {
  const lines = [demo ? 'Handoff Check | Synthetic checkout' : 'Handoff Check'];
  if (report.status !== 'matched') return [...lines, report.status + ' | ' + advice[report.status]].join('\n');
  const ready = report.rows.filter(row => row.status === 'available' && row.protected?.status === 'ready').length;
  lines.push(ready + '/' + report.rows.length + ' delivery paths ready with protection. Current mode is ' +
    (report.protectedMode ? 'protected.' : 'standard.'));
  if (demo) {
    const lost = report.rows.some(row => row.standard?.markdown && !row.standard.markdown.includes(demoRule));
    const kept = report.rows.some(row => row.protected?.status === 'ready' && row.protected.markdown.includes(demoRule));
    if (lost) lines.push('A standard handoff dropped the final rule “' + demoRule + '”' +
      (kept ? ' A protected handoff kept it.' : ''));
  }
  for (const row of report.rows) {
    const name = knownTools.has(row.tool) ? row.tool : 'Receiver ' + (tools.indexOf(row.tool) + 1);
    const label = name + ' / ' + row.channel;
    const { standard, protected: safe } = row;
    if (row.status !== 'available' || !standard || !safe) {
      lines.push(label + ' | ' + row.status + ' | ' + advice.blocked);
      continue;
    }
    lines.push('', label + ' | budget ' + row.budget + ' estimated tokens',
      '  Standard   ' + standard.kept + '/' + standard.total + ' intact, ' + standard.tokens + ' tokens');
    if (standard.missing.length) lines.push('  Omitted    ' + standard.missing.join(', '));
    if (standard.clipped.length) lines.push('  Clipped    ' + standard.clipped.join(', '));
    lines.push('  Protected  ' + safe.kept + '/' + safe.total + ' intact, ' + safe.status +
      (safe.requiredTokens ? ', needs ' + safe.requiredTokens + ' tokens' : ''));
    if (safe.status === 'over-budget') {
      lines.push('  ' + (row.channel === 'brief' && safe.requiredTokens <= (row.ceiling ?? 0)
        ? 'Retry with --tokens ' + safe.requiredTokens + '.'
        : 'Shorten the checkpoint without losing rules, or use a delivery path with a higher limit.'));
    } else if (safe.status !== 'ready') lines.push('  ' + advice[safe.status]);
  }
  lines.push('', 'Estimates cover the full payload. Preview only. No actions or tests ran.');
  return lines.join('\n');
}

export async function runHandoffCheck(directory: string, options: Options): Promise<void> {
  const query = (options.query ?? (options.demo ? demoQuery : '')).trim();
  if (!query) throw new TypeError('Supply a task with --query or try --demo.');
  const tools = (options.tools ?? 'codex,claude-code,opencode').split(',').map(name => name.trim());
  if (tools.length > 8 || new Set(tools).size !== tools.length || tools.some(name => !receiver.safeParse(name).success)) {
    throw new TypeError('Use --tools with one to eight distinct lowercase receiver names separated by commas.');
  }
  const tokens = options.tokens ?? '900';
  const tokenBudget = Number(tokens);
  if (!/^\d+$/u.test(tokens) || tokenBudget < 200 || tokenBudget > 12000) {
    throw new TypeError('Use a whole number from 200 to 12000 for --tokens.');
  }
  const request = { query, tools, tokenBudget };
  const report = options.demo
    ? await sampleHandoffs(request)
    : await inspect(directory, request);
  if (options.strict && (report.status !== 'matched' || !report.rows.length ||
      report.rows.some(row => row.status !== 'available' || row.protected?.status !== 'ready'))) process.exitCode = 1;
  console.log(options.json ? JSON.stringify(report, null, 2) : describe(report, tools, !!options.demo));
}

export function registerHandoffCheck(project: Command) {
  project.command('handoff-check').allowExcessArguments(false).argument('[directory]', 'Trusted project root', process.cwd())
    .option('--query <query>', 'Task, issue or file to match (required unless using --demo)')
    .option('--tools <names>', 'One to eight comma-separated receiver names', 'codex,claude-code,opencode')
    .option('--tokens <number>', 'Requested brief budget, 200 to 12000 estimated tokens', '900')
    .option('--demo', 'Use an isolated temporary sample instead of the selected project')
    .option('--json', 'Include the rendered handoffs and local identifiers in JSON')
    .option('--strict', 'Exit nonzero unless protected delivery is ready on every requested channel')
    .description('Compare which checkpoint details survive in fresh agent briefs and prompt hooks')
    .action(runHandoffCheck);
}
