import { lstatSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import { inspectRetry, recordAttempt, type RetryReport } from './retry.js';
import { retryAgentSlug } from './retry-client.js';
import { startRetryHttp } from './retry-http.js';
import { retryHtml, retryShareHtml, retryText } from './retry-report.js';

export function demoRetry(): RetryReport {
  const home = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(home, 'asb-retry-'));
  const created = lstatSync(root, { bigint: true });
  try {
    const write = (path: string, source: string) => writeFileSync(join(root, path), source + '\n');
    write('checkout.test.mjs', "import { retryId } from './retry.mjs';\nimport { attempts } from './settings.mjs';\n" +
      "const ids = Array.from({ length: attempts }, (_, attempt) => retryId('order-7', attempt));\n" +
      "process.exitCode = new Set(ids).size === 1 && ids[0] === 'order-7' ? 0 : 1;");
    const run = (agent: string, sameId: boolean, attempts: number) => {
      write('settings.mjs', 'export const attempts = ' + attempts + ';');
      write('retry.mjs', sameId ? 'export const retryId = order => order;' :
        "export const retryId = (order, n) => order + '-' + n;");
      return recordAttempt(root, { task: 'checkout-retries', agent, watched: ['retry.mjs','settings.mjs'],
        checks: ['checkout.test.mjs'], argv: [process.execPath, 'checkout.test.mjs'] });
    };
    const broken = run('codex', false, 2);
    const broad = run('claude-code', true, 3);
    const narrow = run('opencode', true, 2);
    const again = run('codex', false, 2);
    if (!broken.ran || broken.exitCode !== 1 || broad.exitCode || narrow.exitCode || again.ran ||
        !again.report.cycle || again.report.closestPass?.number !== 3) throw new Error('The local retry example did not reproduce.');
    return again.report;
  } finally {
    const current = lstatSync(root, { bigint: true });
    if (dirname(root) !== home || !current.isDirectory() || current.dev !== created.dev ||
        current.ino !== created.ino || realpathSync.native(root) !== root) throw new Error('The temporary project changed. Cleanup stopped.');
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
}

type Flags = {
  root?: string; task?: string; agent?: string; watch?: string[]; checkFile?: string[];
  timeout?: string; run?: boolean; force?: boolean; json?: boolean; demo?: boolean; html?: string; share?: string; serve?: boolean;
};

async function run(argv: string[], options: Flags, cmd: Command) {
  const root = options.root ?? process.cwd();
  if (options.serve) {
    if (!root.trim() || argv.length || Object.keys(options).some(key => !['root', 'serve'].includes(key))) {
      throw new TypeError('Use --serve alone or with --root <directory>.');
    }
    const listener = await startRetryHttp(root, process.env.SHADOW_BRAIN_MCP_TOKEN);
    const stop = () => { void listener.close(); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log(listener.url);
    return;
  }
  const { demo, task, watch, checkFile, agent } = options;
  const launch = options.run === true;
  if (options.html !== undefined && options.share !== undefined) throw new TypeError('Choose --html for private review or --share for a report with names removed.');
  if (options.share && options.json) throw new TypeError('Private JSON and redacted HTML need separate commands.');
  const out = options.html ?? options.share;
  if (out !== undefined && (!out.trim() || lstatSync(out, { throwIfNoEntry: false }))) throw new Error('Choose a new HTML file.');
  if (!launch && (argv.length || watch || checkFile || agent || options.force || options.timeout !== undefined)) {
    throw new TypeError('Only --run accepts a command, watched inputs, agent, force or timeout.');
  }
  if (demo && (launch || task || options.root)) throw new TypeError('Use --demo alone or with output flags.');
  if (!demo && !task) throw new TypeError('Supply --task with a stable short label or try --demo.');
  let report: RetryReport;
  if (demo) {
    report = demoRetry();
  } else if (launch) {
    if (!argv.length || !watch || !checkFile || !agent || !cmd.parent?.args.includes('--')) {
      throw new TypeError('Supply --agent, --watch, --check-file, and a trusted executable after --.');
    }
    const author = retryAgentSlug(agent);
    console.error('Retry check uses the current working files. The trusted command can access your project and account.');
    const result = recordAttempt(root, { task: task!, agent: author, watched: watch, checks: checkFile,
      argv, force: options.force, timeoutMs: Number(options.timeout ?? 30000) });
    report = result.report;
    console.error(result.ran ? 'Recorded the check result.' : 'Held a repeated failure. Use --force for a deliberate rerun.');
    process.exitCode = result.ran ? result.exitCode : 3;
  } else {
    report = inspectRetry(root, task!);
  }
  if (options.html) {
    writeFileSync(options.html, retryHtml(report), { flag: 'wx', mode: 0o600 });
    console.error('Private report with file paths  ' + pathToFileURL(options.html).href);
  }
  if (options.share) {
    writeFileSync(options.share, retryShareHtml(report), { flag: 'wx', mode: 0o600 });
    console.error('Names and dates removed. Inspect before sharing. ' + pathToFileURL(options.share).href);
    return;
  }
  console.log(options.json ? JSON.stringify(report, null, 2) : retryText(report));
}

export function registerRetry(project: Command) {
  const collect = (name: string, list: string[] = []) => [...list, name];
  project.command('retry').argument('[command...]', 'Executable and arguments after --')
    .description('Recognize repeated failed edits across agents and compare the closest passing version')
    .option('--root <path>', 'Project directory (default current directory)')
    .option('--serve', 'Serve only local retry lookups on loopback HTTP using SHADOW_BRAIN_MCP_TOKEN')
    .option('--task <name>', 'Stable task slug, for example checkout-retries')
    .option('--run', 'Run a trusted check and record its outcome')
    .option('--watch <file>', 'Source file to fingerprint, repeat for each input', collect)
    .option('--check-file <file>', 'Test or configuration file to hold fixed, repeatable', collect)
    .option('--agent <name>', 'Agent slug or display name, for example "Gemini CLI"')
    .option('--force', 'Retry an exact previous failure despite the warning')
    .option('--timeout <ms>', 'Direct command timeout in milliseconds (default 30000)')
    .option('--json', 'Print structured status without source or command arguments')
    .option('--html <file>', 'Save a new offline history report')
    .option('--share <file>', 'Save a report without names, paths or dates. Never posts it.')
    .option('--demo', 'Reproduce a repeated checkout failure in a temporary project')
    .addHelpText('after', '\n  asb project retry --demo\n  asb project retry --task checkout --agent codex --watch retry.mjs --check-file checkout.test.mjs --run -- node checkout.test.mjs\n  asb project retry --task checkout --json\n\nExit 3 holds a repeated failure. A previous pass is never reused as a fresh test.')
    .action(run);
}
