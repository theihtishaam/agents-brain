import { z } from 'zod';
import { assembleContext, type ContextAssemblyOptions } from './context-assembly.js';
import { estimateAdaptiveTokens } from './context-retrieval.js';
import { FeatureSettingsStore } from './feature-settings.js';
import { reportedHost } from './host-discovery.js';
import type { GlobalBrain } from './global-brain.js';
import { memoryAnnotationsFor, type MemoryAnnotationsStore } from './memory-annotations.js';
import { ProjectFeedbackStore } from './project-feedback.js';
import { requireProjectStore } from './project-memory.js';
import { ProjectPolicyError, ProjectPolicyStore, toolParticipates } from './project-policy.js';
import { enforceProjectContext } from './project-policy-delivery.js';
import { ProjectSessions } from './project-sessions.js';
import { limitsFor, receiver } from './recall-controls.js';
import { HOOK_TOKEN_LIMIT, renderHook, standardCoverage, type GuardStatus, type RelayRender } from './relay-render.js';
import { relayQueryTerms, type RelayItem } from './session-relay.js';
import { WorkspaceConnections } from './workspace-connections.js';

const request = z.strictObject({
  expectedRevision: z.number().int().nonnegative(),
  query: z.string().trim().min(1).max(320),
  tools: z.array(receiver.transform(name => reportedHost(name) ?? name)).min(1).max(8).refine(values => new Set(values).size === values.length),
  tokenBudget: z.number().int().min(200).max(12000).default(900),
});

interface CheckRow {
  tool: string;
  channel: 'brief' | 'hook';
  status: 'available' | 'blocked' | 'disabled';
  budget?: number;
  ceiling?: number;
  standard?: ReturnType<typeof standardCoverage> & { markdown: string; tokens: number };
  protected?: { status: GuardStatus; requiredTokens: number; kept: number; total: number; markdown: string; tokens: number };
}

export interface CheckReport {
  projectId: string;
  revision: number;
  protectedMode: boolean;
  status: 'matched' | 'blocked' | 'off' | 'paused' | 'disabled' | 'ambiguous' | 'no-match';
  source?: Pick<RelayItem, 'sessionId' | 'revision' | 'title'> & { kind: RelayItem['source']['kind'] };
  rows: CheckRow[];
}

function changed(): never {
  throw new ProjectPolicyError('HANDOFF_CHECK_CONFLICT', 'Sharing or progress changed. Refresh and check again.', 409);
}

// Keep the measurement on the same renderer as project_brief and relay-hook.
// Include all selected memories in token counts, but expose only the relay section in this view.
function compare(item: RelayItem, render: (protect: boolean) => { result: RelayRender; tokens: number }) {
  const standard = render(false);
  const guarded = render(true);
  const before = standard.result, after = guarded.result;
  if (before.mode !== 'standard' || after.mode !== 'protected') throw new Error('Unexpected handoff mode.');
  const coverage = standardCoverage(item, before.width);
  return {
    standard: { ...coverage, markdown: before.markdown, tokens: standard.tokens },
    protected: { status: after.status, requiredTokens: after.requiredTokens, total: coverage.total,
      kept: after.status === 'ready' ? coverage.total : 0, markdown: after.markdown, tokens: guarded.tokens },
  };
}

/** Project operator preview for fresh connections. No transcripts, stored prompts or agent actions. */
export async function checkHandoffs(directory: string, brain: GlobalBrain, raw: unknown,
  settings?: FeatureSettingsStore, annotations?: MemoryAnnotationsStore): Promise<CheckReport> {
  const parsed = request.safeParse(raw);
  if (!parsed.success) throw new TypeError('Supply a short task, one to eight distinct agents, a project revision and a valid token limit.');
  const { expectedRevision, query, tools, tokenBudget } = parsed.data;
  const { root, projectId, settingsPath } = requireProjectStore(directory, brain);
  const policies = new ProjectPolicyStore(root, projectId);
  const policy = policies.get();
  if (policy.revision !== expectedRevision) changed();
  const flags = settings ?? new FeatureSettingsStore({ filePath: settingsPath });
  const { revision: featureRevision, features } = flags.get();
  const report: CheckReport = { projectId, revision: policy.revision, protectedMode: !!policy.relay?.protect, status: 'matched', rows: [] };
  if (!policy.relay) return { ...report, status: 'off' };
  if (policy.participationEnabled === false) return { ...report, status: 'paused' };
  if (!features.contextAssembly || !features.checkpointContext) return { ...report, status: 'disabled' };

  const connections = new WorkspaceConnections(root, projectId);
  const exclusions = () => JSON.stringify([...connections.excludedHosts()].sort());
  const initiallyExcluded = exclusions();
  for (const tool of tools) {
    const limits = limitsFor(policy.recall, policy.context, tool);
    const status = !toolParticipates(policy, tool) || !connections.allows(tool) ? 'blocked' : !limits.handoffs ? 'disabled' : 'available';
    report.rows.push({ tool, channel: 'brief', status });
    if (tool === 'codex' || tool === 'claude-code') report.rows.push({ tool, channel: 'hook', status });
  }
  if (!report.rows.some(row => row.status === 'available')) return { ...report, status: 'blocked' };

  await brain.init();
  brain.refresh();
  if (brain.getStorageHealth().lastError) throw new Error('Project memory could not be read.');
  const terms = relayQueryTerms(query);
  const select = () => new ProjectSessions(root, brain, undefined, policy).relay(terms);
  const snapshot = select();
  if (snapshot.ambiguous) return { ...report, status: 'ambiguous', rows: [] };
  const item = snapshot.items[0];
  if (!item) return { ...report, status: 'no-match', rows: [] };
  report.source = { sessionId: item.sessionId, revision: item.revision, title: item.title, kind: item.source.kind };
  const shared: ContextAssemblyOptions = { projectId, query, profile: 'adaptive', tokenBudget, maxEntries: 6, features,
    annotations: (annotations ?? memoryAnnotationsFor(brain)).get(), feedback: new ProjectFeedbackStore(root, brain).get() };
  const previews = new Map<string, ReturnType<typeof compare>>();
  for (const row of report.rows) {
    if (row.status !== 'available') continue;
    const limits = limitsFor(policy.recall, policy.context, row.tool);
    row.ceiling = row.channel === 'hook' ? Math.min(limits.maxTokens, HOOK_TOKEN_LIMIT) : limits.maxTokens;
    row.budget = row.channel === 'hook' ? row.ceiling : Math.min(tokenBudget, row.ceiling);
    // The receiver can currently vary only these limits and handoff eligibility.
    const key = [row.channel, row.budget, Math.min(6, limits.maxEntries)].join('/');
    let preview = previews.get(key);
    if (!preview) {
      if (row.channel === 'hook') {
        preview = compare(item, protect => {
          const result = renderHook(item, limits.maxTokens, protect);
          return { result, tokens: estimateAdaptiveTokens(result.markdown) };
        });
      } else {
        const options = enforceProjectContext(root, brain, policy, shared, undefined, row.tool);
        if (!options.findRelay) changed();
        preview = compare(item, protectRelay => {
          let result: RelayRender | undefined;
          const pack = assembleContext(brain, { ...options, findRelay: () => snapshot, protectRelay,
            onRelayRendered: rendered => { result = rendered; } });
          if (!result) changed();
          const payload = pack.markdown || pack.warnings[0] || 'No matching project memory fits this briefing.';
          return { result, tokens: estimateAdaptiveTokens(payload) };
        });
      }
      previews.set(key, preview);
    }
    Object.assign(row, preview);
  }
  // An access change or competing checkpoint during rendering invalidates this comparison.
  const latest = select();
  if (latest.ambiguous || JSON.stringify(latest.items[0]) !== JSON.stringify(item) ||
      policies.get().revision !== policy.revision || flags.get().revision !== featureRevision ||
      exclusions() !== initiallyExcluded) changed();
  return report;
}
