import { createHash } from 'node:crypto';
import type { RetryReport } from './retry.js';

type Attempt = RetryReport['attempts'][number];

// A recorded label or path must not insert terminal controls or fake a new row.
const plain = (value: string | number) => String(value).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu,
  ch => '\\u{' + ch.codePointAt(0)!.toString(16) + '}');
const html = (value: string | number) => plain(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const timestamp = (at: string) => at.replace(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.\d+)?Z$/, '$1 $2 UTC');
const different = (paths: string[]) => paths.length === 1 ? '1 file differs' : paths.length + ' files differ';

function describe({ status, cycle }: RetryReport, closestPass?: RetryReport['closestPass']) {
  switch (status) {
    case 'known-failure':
      return {
        tone: 'fail', title: cycle ? 'Back at a known failure' : 'This version failed before',
        next: closestPass?.changed.length
          ? 'Compare the differing files with attempt #' + closestPass.number + ' before trying another edit.'
          : 'Review the earlier failure and change one input before retrying.',
      };
    case 'known-pass':
      return { tone: 'pass', title: 'This version passed before',
        next: 'Run the same check again to confirm the result in the current environment.' };
    case 'inconsistent':
      return { tone: 'warn', title: 'This version both passed and failed',
        next: 'Keep the files fixed. Repeat the same check and compare the inputs and environment across runs.' };
    case 'changed-check':
      return { tone: 'warn', title: 'The check has changed',
        next: 'No attempt used the current command and check files together. Run the current check.' };
    case 'unseen':
      return { tone: 'info', title: 'No matching attempt yet',
        next: 'Run the check and record the result for this version.' };
  }
}

function version(row: Attempt) {
  if (row.changed.length) return different(row.changed);
  return row.sameCheck ? 'Same version' : 'Same files';
}

function comparison(report: RetryReport) {
  const pass = report.closestPass;
  if (!pass || report.status === 'inconsistent') return;
  if (report.attempts.some(row => row.number === pass.number && row.sameCheck && row.exitCode === 0)) return pass;
}

function summary(report: RetryReport) {
  return count(report.matches, 'match', 'matches') + ' across ' + count(report.attempts.length, 'attempt') +
    '.' + (report.cycle ? ' The current version returned after an intervening change.' : '');
}

export function retryText(report: RetryReport): string {
  const pass = comparison(report);
  const { title, next } = describe(report, pass);
  const lines = ['Retry history | ' + plain(report.task), title, summary(report), plain(next)];
  if (pass) {
    lines.push('', 'Closest pass | #' + plain(pass.number) + ' ' + plain(pass.agent) + ' | Same check',
      pass.changed.length ? different(pass.changed) : 'Same version', ...pass.changed.map(path => '  ' + plain(path)));
  }
  if (report.attempts.length) lines.push('', 'Attempts, oldest first');
  for (const row of report.attempts) {
    lines.push(['#' + plain(row.number), plain(row.agent), plain(timestamp(row.at)),
      (row.exitCode === 0 ? 'Pass' : 'Fail') + ' (exit ' + plain(row.exitCode) + ')',
      version(row), row.sameCheck ? 'Same check' : 'Different check'].join(' | '));
  }
  lines.push('', 'Watched files', ...report.watched.map(path => '  ' + plain(path)),
    'Check files', ...(report.checks.length ? report.checks.map(path => '  ' + plain(path)) : ['  Command only']));
  return lines.join('\n');
}

const css = `
:root{color-scheme:dark;--bg:#101923;--surface:#162330;--line:#334659;--ink:#edf5fb;--muted:#adc0d0;
  --info:#89dde5;--fail:#ffadbb;--pass:#89e7bd;--warn:#ffd295;font:16px/1.55 "Segoe UI",system-ui,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);overflow-wrap:anywhere}
main{max-width:1080px;margin:auto;padding:0 clamp(16px,4vw,48px) 40px}
header,.line,.meta,.badges{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
header,.line{justify-content:space-between}
header{padding:20px 0;border-bottom:1px solid var(--line);font-size:.86rem}
header b{display:flex;align-items:center;gap:10px}
header b::before{content:"";width:19px;height:16px;background:repeating-linear-gradient(90deg,var(--info) 0 4px,transparent 4px 7px);transform:skew(-16deg)}
h1,h2,h3,p,ul,ol{margin:0;padding:0}
h1{font-size:clamp(1.85rem,4.6vw,3rem);line-height:1.12;letter-spacing:-.033em;margin:9px 0 14px;text-wrap:balance}
h2{font-size:1.16rem;line-height:1.3}
h3,.label{font-size:.76rem;text-transform:uppercase;letter-spacing:.105em;font-weight:700}
.hero p.label{text-transform:none;letter-spacing:normal;font:600 .95rem/1.45 ui-monospace,Consolas,monospace}
small,header span,.muted,time{color:var(--muted);font-size:.86rem}
.info,.label{color:var(--info)}.pass{color:var(--pass)}.fail{color:var(--fail)}.warn{color:var(--warn)}
.hero,.scope{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:26px}
.hero{padding:34px 0;align-items:center}
.solo{grid-template-columns:1fr}
.next{max-width:64ch;margin-top:14px}
aside{background:var(--surface);border:1px solid var(--line);border-top:3px solid var(--pass);border-radius:10px;padding:20px}
aside h2{margin:8px 0 6px}
ul,ol{list-style:none}
.files{margin-top:8px}
.files li{font: .86rem/1.5 ui-monospace,Consolas,monospace;padding:3px 0;white-space:pre-wrap}
.line{padding:0 0 12px;border-bottom:1px solid var(--line)}
ol>li{position:relative;padding:16px 0 16px 30px;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);align-items:center;gap:12px}
ol>li::before{content:"";position:absolute;top:0;bottom:0;left:7px;border-left:2px solid var(--line)}
ol>li::after{content:"";position:absolute;left:2px;top:23px;width:8px;height:8px;border-radius:50%;background:currentColor;border:2px solid var(--bg)}
ol>li:first-child::before{top:29px}ol>li:last-child::before{bottom:calc(100% - 29px)}
.meta b{color:var(--ink)}.meta strong{font-size:.9rem}
time{display:block;font-variant-numeric:tabular-nums;margin-top:2px}
.badges{justify-content:flex-end;font-size:.81rem;color:var(--muted)}
.badges span{padding:3px 9px;border:1px solid var(--line);border-radius:5px}
.badges .info,.badges .pass{border-color:currentColor}
details{font-size:.86rem;margin-top:6px;color:var(--ink)}
summary{color:var(--info);cursor:pointer;width:fit-content}
summary:focus-visible{outline:2px solid currentColor;outline-offset:4px}
.empty{padding:20px 0}
.scope{border-top:1px solid var(--line);padding:22px 0 10px}
footer{font-size:.84rem;color:var(--muted);margin-top:12px}
@media(max-width:690px){
.hero,.scope,ol>li{grid-template-columns:minmax(0,1fr)}
.hero{gap:18px;padding:24px 0}.scope{gap:14px}.badges{justify-content:flex-start}
}
@media print{
:root{color-scheme:light;--bg:white;--surface:white;--ink:#142734;--muted:#3c5362;--line:#b5c2ce;--info:#075167;--pass:#076644;--fail:#a32140;--warn:#845100}
main{padding:0}ol>li,aside,.scope{break-inside:avoid}
}`;

const styleHash = createHash('sha256').update(css).digest('base64');

function fileList(files: string[]) {
  return '<ul class="files">' + files.map(path => '<li>' + html(path) + '</li>').join('') + '</ul>';
}

function attempt(row: Attempt, closest?: number) {
  const passed = row.exitCode === 0;
  return `<li class="${passed ? 'pass' : 'fail'}">
    <div>
      <div class="meta"><b>#${html(row.number)} · ${html(row.agent)}</b>
        <strong>${passed ? 'Pass' : 'Fail'}</strong><small>Exit ${html(row.exitCode)}</small>
      </div>
      ${row.at ? `<time datetime="${html(row.at)}">${html(timestamp(row.at))}</time>` : ''}
      ${row.changed.length ? `<details><summary>View differing files</summary>${fileList(row.changed)}</details>` : ''}
    </div>
    <div class="badges">
      ${row.number === closest ? '<span class="pass">Closest pass</span>' : ''}
      <span${!row.changed.length && row.sameCheck ? ' class="info"' : ''}>${version(row)}</span>
      ${row.sameCheck ? '<span>Same check</span>' : '<span class="warn">Different check</span>'}
    </div>
  </li>`;
}

export function retryHtml(report: RetryReport): string {
  return renderHtml(report, false);
}

// Build a separate allowlisted view before rendering. Every attempt uses its
// position in this visible history, even if the caller supplied sparse IDs.
export function retryShareHtml(report: RetryReport): string {
  const agents = new Map<string, string>();
  function agent(name: string) {
    if (!agents.has(name)) {
      let letters = '';
      for (let n = agents.size + 1; n; n = Math.floor((n - 1) / 26)) {
        letters = String.fromCharCode(65 + (n - 1) % 26) + letters;
      }
      agents.set(name, 'Agent ' + letters);
    }
    return agents.get(name)!;
  }
  const sources = new Map<string, string>();
  function source(path: string) {
    if (!sources.has(path)) sources.set(path, 'Source ' + (sources.size + 1));
    return sources.get(path)!;
  }
  const watched = report.watched.map(source);
  const checks = report.checks.map((_, i) => 'Test ' + (i + 1));
  if (!Number.isSafeInteger(report.matches) || report.attempts.some(row => !Number.isSafeInteger(row.exitCode))) {
    throw new Error('Invalid retry counts or exit codes.');
  }
  const attempts = report.attempts.map((row, i) => ({
    number: i + 1, agent: agent(row.agent), at: '', exitCode: row.exitCode,
    sameCheck: row.sameCheck, changed: row.changed.map(source),
  }));
  const pass = attempts[report.attempts.findIndex(row => row.number === report.closestPass?.number)];
  return renderHtml({
    task: 'Task', status: report.status, watched, checks, attempts, matches: report.matches, cycle: report.cycle,
    closestPass: pass && { number: pass.number, agent: pass.agent, changed: pass.changed },
  }, true);
}

function renderHtml(report: RetryReport, shared: boolean): string {
  const pass = comparison(report);
  const { tone, title, next } = describe(report, pass);
  const reference = pass ? `<aside>
    <h3 class="pass">Closest pass</h3>
    <h2>#${html(pass.number)} · ${html(pass.agent)}</h2>
    <p class="muted">Same check · ${pass.changed.length ? different(pass.changed) : 'Same version'}</p>
    ${fileList(pass.changed)}
    <p class="muted">Fewest differing watched files among passes with the same command and check files.</p>
  </aside>` : '';
  const timeline = report.attempts.length
    ? '<ol>' + report.attempts.map(row => attempt(row, pass?.number)).join('') + '</ol>'
    : '<p class="muted empty">Recorded attempts will appear here.</p>';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${styleHash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Retry history · ${html(report.task)}</title>
<style>${css}</style>
</head>
<body><main>
<header><b>Agent Shadow Brain</b><span>Retry history${shared ? ' · <strong class="info">Names and dates removed</strong>' : ''}</span></header>
<section class="hero${pass ? '' : ' solo'}">
  <div>
    <p class="label">${html(report.task)}</p>
    <h1 class="${tone}">${title}</h1>
    <p class="muted">${html(summary(report))}</p>
    <p class="next"><b>Next step</b> &nbsp; ${html(next)}</p>
  </div>
  ${reference}
</section>
<section>
  <div class="line"><h2>Attempt history</h2><small>Oldest first · Compared with the current version</small></div>
  ${timeline}
</section>
<section class="scope">
  <div><h3 class="label">Watched files</h3>${fileList(report.watched)}</div>
  <div><h3 class="label">Check files</h3>${report.checks.length ? fileList(report.checks) : '<p class="muted">Command only</p>'}</div>
</section>
<footer>A matching version has identical watched files, check files and command. Other inputs can still change the result.</footer>
</main></body>
</html>`;
}
