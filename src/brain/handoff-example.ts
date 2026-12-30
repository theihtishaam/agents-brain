import { randomUUID } from 'node:crypto';
import { lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { GlobalBrain } from './global-brain.js';
import { checkHandoffs } from './handoff-check.js';
import { addProjectKnowledge, projectStorage } from './project-memory.js';
import { ProjectPolicyStore } from './project-policy.js';
import { ProjectSessions } from './project-sessions.js';

export const demoQuery = 'Checkout retries';
export const demoRule = 'Do not publish.';

// Only called for a newly created temporary project. All paths in the checkpoint are inert labels.
async function seedDemo(root: string, brain: GlobalBrain, policies: ProjectPolicyStore) {
  const relay = await policies.update({ kind: 'set-relay', expectedRevision: 0, relay: { days: 7, includeNotes: false } });
  const policy = await policies.update({ kind: 'set-recall', expectedRevision: relay.revision, recall: {
    ageDays: 0, importance: 0, sources: true, conflicts: true, diversify: true, tests: true,
    agents: [{ tool: 'codex', tokens: 200, entries: 4, handoffs: true }],
  } });
  await addProjectKnowledge(root, brain, { title: 'Checkout retries after a timeout',
    content: 'Reuse the same request ID when the payment service times out.', source: 'src/payments/retry.ts' });
  const sessions = new ProjectSessions(root, brain, undefined, policy);
  const actor = { id: randomUUID(), kind: 'agent', tool: 'cline' } as const;
  const { session } = sessions.open({ key: randomUUID(), title: demoQuery,
    goal: 'Keep timeout retries from charging a customer twice.' }, actor);
  sessions.record(session.id, {
    key: randomUUID(), kind: 'checkpoint', summary: 'The sandbox reproduces a delayed response.',
    approach: 'Replay the timeout against the local payment stub.',
    constraints: [
      'Use only synthetic customer records and the local payment stub. Keep the original request identifier on every retry. ' +
      'Use the disposable checkout database and its existing fixtures. Preserve the failure logs so reviewers can compare the two attempts without running another migration.',
      demoRule,
    ],
    decisions: ['Reuse the request ID.', 'Keep the retry limit at two.'],
    completed: ['Applied the sandbox migration.', 'Added a timeout fixture.'],
    evidence: ['src/payments/retry.ts:48', 'tests/payments/retry.spec.ts:18'],
    nextSteps: ['Run the timeout regression test.', 'Confirm only one charge was recorded.'],
  }, actor);
}

async function inTemporaryProject<T>(run: (root: string) => Promise<T>): Promise<T> {
  const parent = realpathSync.native(tmpdir());
  const root = mkdtempSync(join(parent, 'shadow-handoff-'));
  const original = lstatSync(root, { bigint: true });
  try {
    return await run(root);
  } finally {
    const current = lstatSync(root, { bigint: true });
    if (!current.isDirectory() || current.dev !== original.dev || current.ino !== original.ino ||
        dirname(realpathSync.native(root)) !== parent) throw new Error('Temporary project identity changed. Cleanup stopped.');
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
}

/** Exercise the real local store with fixed examples. Never seed the caller's workspace. */
export function withDemoProject<T>(run: (root: string, brain: GlobalBrain, revision: number) => Promise<T> | T) {
  return inTemporaryProject(async root => {
    const store = projectStorage(root);
    const policies = new ProjectPolicyStore(root, store.projectId);
    const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
    try {
      await seedDemo(store.root, brain, policies);
      return await run(store.root, brain, policies.get().revision);
    } finally {
      await brain.shutdown();
    }
  });
}

export function sampleHandoffs(input = { query: demoQuery, tools: ['codex', 'claude-code', 'opencode'], tokenBudget: 900 }) {
  return withDemoProject((root, brain, expectedRevision) => checkHandoffs(root, brain, { ...input, expectedRevision }));
}
