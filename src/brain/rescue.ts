import { z } from 'zod';
import { FeatureSettingsStore } from './feature-settings.js';
import type { GlobalBrain } from './global-brain.js';
import { demoQuery, withDemoProject } from './handoff-example.js';
import { isDiscoverableHost, reportedHost } from './host-discovery.js';
import { requireProjectStore } from './project-memory.js';
import { ProjectPolicyError, ProjectPolicyStore, toolParticipates } from './project-policy.js';
import { ProjectSessions } from './project-sessions.js';
import { limitsFor, receiver } from './recall-controls.js';
import { rescueBlock, type GuardStatus } from './relay-render.js';
import { relayQueryTerms, type RelayItem } from './session-relay.js';
import { WorkspaceConnections } from './workspace-connections.js';

const host = receiver.transform(value => reportedHost(value) ?? value).refine(isDiscoverableHost);
const schema = z.strictObject({
  query: z.string().trim().min(1).max(320),
  expectedRevision: z.number().int().nonnegative(),
  tools: z.array(host).min(1).max(8).refine(names => new Set(names).size === names.length),
  from: host,
  reason: z.enum(['quota', 'context', 'interrupted']),
  remainingTokens: z.number().int().min(1).max(2_000_000),
  reserveTokens: z.number().int().min(0).max(2_000_000),
});

type Choice = { tool: string; status: GuardStatus | 'interrupted' | 'blocked' | 'disabled'; budget?: number; requiredTokens?: number };
export interface RescueReport {
  projectId: string;
  revision: number;
  status: 'ready' | 'held' | 'off' | 'paused' | 'disabled' | 'blocked' | 'ambiguous' | 'no-match';
  from: string;
  reason: string;
  remainingTokens: number;
  reserveTokens: number;
  availableTokens: number;
  source?: Pick<RelayItem, 'title' | 'sessionId' | 'revision'>;
  rows: Choice[];
  selected?: { tool: string; markdown: string; tokens: number; baselineTokens: number; items: number; headroom: number };
}

// Explicit host events can point only at their own authorised session. The HTTP
// API cannot supply a binding, change policy or bypass matching with a raw ID.
export function rescue(directory: string, brain: GlobalBrain, raw: unknown, settings?: FeatureSettingsStore,
  binding?: { sessionId: string; revision: number }) {
  const data = schema.safeParse(raw);
  if (!data.success) throw new TypeError('Check the task, agents, interruption type and context limits.');
  const { query, tools, expectedRevision, from, reason, remainingTokens, reserveTokens } = data.data;
  const { root, projectId, settingsPath } = requireProjectStore(directory, brain);
  const policies = new ProjectPolicyStore(root, projectId);
  const policy = policies.get();
  const changed = (): never => { throw new ProjectPolicyError('RESCUE_CONFLICT', 'Sharing or progress changed. Check the task again.', 409); };
  if (policy.revision !== expectedRevision) changed();
  const availableTokens = Math.max(0, remainingTokens - reserveTokens);
  const report: RescueReport = { projectId, revision: expectedRevision, status: 'held', from, reason, remainingTokens, reserveTokens, availableTokens, rows: [] };
  const stop = (status: RescueReport['status']): RescueReport => ({ ...report, status });
  if (!policy.relay) return stop('off');
  if (policy.participationEnabled === false) return stop('paused');
  const flags = settings ?? new FeatureSettingsStore({ filePath: settingsPath });
  const { features, revision } = flags.get();
  if (!features.contextAssembly || !features.checkpointContext) return stop('disabled');
  const connections = new WorkspaceConnections(root, projectId);
  const exclusions = () => JSON.stringify([...connections.excludedHosts()].sort());
  const before = exclusions();
  const eligible = new Map<string, number>();
  for (const tool of tools) {
    const limits = limitsFor(policy.recall, policy.context, tool);
    if (reason === 'quota' && tool === from) report.rows.push({ tool, status: 'interrupted' });
    else if (!toolParticipates(policy, tool) || !connections.allows(tool)) report.rows.push({ tool, status: 'blocked' });
    else if (!limits.handoffs) report.rows.push({ tool, status: 'disabled' });
    else {
      const budget = Math.min(availableTokens, limits.maxTokens);
      eligible.set(tool, budget);
      report.rows.push({ tool, status: 'invalid', budget });
    }
  }
  if (!eligible.size) return stop(report.rows.some(row => row.status === 'interrupted') ? 'held' : 'blocked');
  const sessions = new ProjectSessions(root, brain, undefined, policy);
  const terms = binding ? undefined : relayQueryTerms(query);
  const lookup = () => {
    // Never collapse two distinct sessions whose short summaries happen to match.
    const snapshot = sessions.relay(terms, undefined, true);
    const item = binding ? snapshot.items.find(x => x.sessionId === binding.sessionId && x.revision === binding.revision)
      : snapshot.items[0];
    return { ambiguous: snapshot.ambiguous, item };
  };
  const { ambiguous, item } = lookup();
  if (ambiguous) return stop('ambiguous');
  if (!item) return stop('no-match');
  const block = rescueBlock(item);
  for (const row of report.rows) {
    const budget = eligible.get(row.tool);
    if (budget === undefined) continue;
    if (block.status !== 'ready') { row.status = block.status; continue; }
    row.requiredTokens = block.tokens;
    if (block.tokens > budget) { row.status = 'over-budget'; continue; }
    row.status = 'ready';
    if (!report.selected) {
      const { markdown, tokens, items, baselineTokens } = block;
      report.selected = { tool: row.tool, markdown, tokens, items, baselineTokens, headroom: availableTokens - tokens };
      report.source = { sessionId: item.sessionId, title: item.title, revision: item.revision };
      report.status = 'ready';
    }
  }
  const latest = lookup();
  if (latest.ambiguous || JSON.stringify(latest.item) !== JSON.stringify(item) ||
      policies.get().revision !== expectedRevision || flags.get().revision !== revision || exclusions() !== before) changed();
  return report;
}

export const rescueDefaults = { from: 'codex', reason: 'quota', remainingTokens: 900, reserveTokens: 512,
  tools: ['codex', 'claude-code', 'opencode'] };
export function demoRescue(options: Partial<typeof rescueDefaults & { query: string }> = {}) {
  return withDemoProject((root, brain, expectedRevision) => rescue(root, brain,
    { query: demoQuery, ...rescueDefaults, ...options, expectedRevision }));
}
