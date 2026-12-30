import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { retryHtml, retryShareHtml, retryText } from '../dist/brain/retry-report.js';

function report() {
  return {
    task: 'Apply the coupon',
    status: 'known-failure', matches: 2, cycle: true,
    watched: ['cart.ts', 'discount.ts'], checks: ['invoice.test.ts'],
    attempts: [
      { number: 1, agent: 'A', at: '2026-01-01T09:00:00Z', exitCode: 1, sameCheck: true, changed: [] },
      { number: 2, agent: 'B', at: '2026-01-01T10:00:00Z', exitCode: 0, sameCheck: true, changed: ['discount.ts'] },
      { number: 3, agent: 'C', at: '2026-01-01T11:00:00Z', exitCode: 7, sameCheck: true, changed: [] },
    ],
    closestPass: { number: 2, agent: 'B', changed: ['discount.ts'] },
  };
}

describe('Retry history', () => {
  it('identifies a recurring failure and highlights the closest passing version', () => {
    const data = report();
    const page = retryHtml(data);
    const text = retryText(data);
    for (const rendered of [text, page]) {
      assert.ok(rendered.includes('Back at a known failure'));
      assert.ok(rendered.includes('2 matches across 3 attempts'));
      assert.ok(rendered.includes('Compare the differing files with attempt #2'));
      assert.ok(rendered.includes('1 file differs'));
      assert.equal(rendered.match(/Same version/g).length, 2);
      assert.ok(rendered.indexOf('09:00:00 UTC') < rendered.indexOf('10:00:00 UTC'));
      assert.ok(rendered.indexOf('10:00:00 UTC') < rendered.indexOf('11:00:00 UTC'));
    }
    assert.ok(page.match(/<aside>[\s\S]*?<\/aside>/)?.[0].includes('discount.ts'));
    assert.ok(page.includes('#2 · B'));
    assert.ok(text.includes('Closest pass | #2 B | Same check'));
    assert.ok(text.includes('Fail (exit 7)'));
    assert.ok(retryText({ ...data, cycle: false }).includes('This version failed before'));
  });

  it('warns about mixed outcomes and never recommends a passing attempt for that state', () => {
    const data = report();
    data.status = 'inconsistent';
    data.attempts[2].exitCode = 0;
    for (const rendered of [retryText(data), retryHtml(data), retryShareHtml(data)]) {
      assert.ok(rendered.includes('This version both passed and failed'));
      assert.ok(rendered.includes('Keep the files fixed'));
      assert.ok(!rendered.includes('Closest pass'));
      assert.ok(!rendered.includes('Compare the differing files'));
    }
  });

  it('distinguishes changed checks even if the watched files match', () => {
    const data = report();
    data.status = 'changed-check';
    data.matches = 0;
    data.cycle = false;
    data.attempts.forEach(row => { row.sameCheck = false; });
    for (const rendered of [retryText(data), retryHtml(data), retryShareHtml(data)]) {
      assert.ok(rendered.includes('The check has changed'));
      assert.ok(rendered.includes('Same files'));
      assert.ok(rendered.includes('Different check'));
      assert.ok(!rendered.includes('Same version'));
      assert.ok(!rendered.includes('Closest pass'));
    }
  });

  it('covers new tasks and known passes without promising the next result', () => {
    const data = { task: 'New', watched: ['cart.ts'], checks: [], status: 'unseen', attempts: [], matches: 0, cycle: false };
    assert.ok(retryHtml(data).includes('No matching attempt yet'));
    assert.ok(retryText(data).includes('Command only'));
    data.attempts.push({ ...report().attempts[0], exitCode: 0 });
    data.status = 'known-pass';
    data.matches = 1;
    assert.ok(retryHtml(data).includes('This version passed before'));
    assert.ok(retryText(data).includes('Run the same check again'));
  });

  it('escapes every data location, hash-pins the stylesheet and excludes extra private fields', () => {
    const input = '</title><script>alert(1)</script><img src=x>"&\'\n\x1b[2J\u202e';
    const data = { ...report(), task: input, watched: [input], checks: [input], command: 'private command' };
    Object.assign(data.attempts[1], { agent: input, at: input, changed: [input], output: 'private output' });
    data.closestPass = { number: 2, agent: input, changed: [input] };
    const page = retryHtml(data);
    const text = retryText(data);
    assert.doesNotMatch(page, /<script|<img|unsafe-inline|unsafe-eval/i);
    assert.ok(page.includes('&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x&gt;&quot;&amp;&#39;'));
    assert.ok(page.includes("default-src 'none'"));
    const styles = page.match(/<style>([\s\S]+?)<\/style>/)[1];
    const hash = createHash('sha256').update(styles).digest('base64');
    assert.ok(page.includes("style-src 'sha256-" + hash + "'"));
    for (const rendered of [text, page]) {
      assert.doesNotMatch(rendered, /private command|private output|\x1b|\u202e/);
      assert.ok(rendered.includes('\\u{a}\\u{1b}[2J\\u{202e}'));
    }
  });

  it('shares the timeline and closest pass with stable aliases and no identifying text or dates', () => {
    const data = report();
    data.task = 'Confidential campaign for Cedar Heights';
    data.watched = ['clients/cedar/basket.ts', 'C:\\Users\\Carla\\Desktop\\promo.py'];
    data.checks = ['private-suite/handoff.test.ts'];
    data.command = 'private command';
    data.metadata = { token: 'private metadata' };
    for (const [i, row] of data.attempts.entries()) {
      row.number += 7000;
      row.agent = i === 1 ? 'Carla MacKay' : 'DevKitPrivate';
      row.output = 'private output';
    }
    data.attempts[1].changed = [data.watched[1]];
    data.closestPass = { number: 7002, agent: 'Carla MacKay', changed: [data.watched[1]], notes: 'private notes' };
    const before = structuredClone(data);
    const page = retryShareHtml(data);
    assert.deepEqual(data, before);
    assert.match(page, /Names and dates removed/);
    assert.match(page, />Task</);
    assert.match(page, /2 matches across 3 attempts/);
    assert.match(page, /Back at a known failure/);
    assert.match(page, /Compare the differing files with attempt #2/);
    assert.match(page, /<aside>[\s\S]*?#2 · Agent B[\s\S]*?Source 2[\s\S]*?<\/aside>/);
    assert.match(page, /#1 · Agent A[\s\S]*?#2 · Agent B[\s\S]*?#3 · Agent A/);
    assert.match(page, /<li>Source 1<\/li><li>Source 2<\/li>/);
    assert.match(page, /<li>Test 1<\/li>/);
    assert.equal(page.match(/Same version/g).length, 2);
    assert.doesNotMatch(page, /Cedar|campaign|clients|basket\.ts|Carla|MacKay|DevKitPrivate|promo\.py|handoff\.test|private/i);
    assert.doesNotMatch(page, /<time\b|datetime=|2026-01-01|UTC|700[123]/);
    // Different projects with identical outcomes and relationships are indistinguishable.
    const other = report();
    other.attempts[2].agent = other.attempts[0].agent;
    assert.equal(retryShareHtml(other), page);
  });

  it('omits hidden details even when the history is empty and rejects text in numeric fields', () => {
    const empty = { ...report(), attempts: [], status: 'unseen', matches: 0, cycle: false };
    const page = retryShareHtml(empty);
    assert.match(page, /No matching attempt yet/);
    assert.doesNotMatch(page, /Closest pass|invoice\.test|cart\.ts|discount\.ts|coupon/);
    assert.throws(() => retryShareHtml({ ...report(), matches: 'secret' }), /Invalid retry/);
    const malformed = report();
    malformed.attempts[1].exitCode = 'secret';
    assert.throws(() => retryShareHtml(malformed), /Invalid retry/);
  });
});
