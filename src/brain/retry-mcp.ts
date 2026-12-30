import { estimateAdaptiveTokens } from './context-retrieval.js';
import { FeatureSettingsStore } from './feature-settings.js';
import type { projectStorage } from './project-memory.js';
import { ProjectPolicyStore } from './project-policy.js';
import { inspectRetry } from './retry.js';
import { retryClientLabels, retryPermissions } from './retry-client.js';
import { WorkspaceConnections } from './workspace-connections.js';

const RETRY_TASK = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
export const retryTool = { name: 'project_retry_check', description: 'Compare watched files with previous attempts for a named task in this project. Returns shared outcomes, changed paths and the closest known pass. Never runs a check or records an attempt.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['task'], properties: {
    task: { type: 'string', minLength: 1, maxLength: 64, pattern: RETRY_TASK.source },
  } } };

// Both transports reevaluate project controls before discovery and before each lookup.
export function retryAccess(local: ReturnType<typeof projectStorage>, labels: string[], settings: FeatureSettingsStore) {
  const policy = new ProjectPolicyStore(local.root, local.projectId).get();
  if (!policy.relay) return;
  // A custom stdio settings file can tighten the project's controls only.
  const stores = [settings];
  if (settings.filePath !== local.settingsPath) stores.push(new FeatureSettingsStore({ filePath: local.settingsPath }));
  for (const store of stores) {
    const { features } = store.get();
    if (!features.contextAssembly || !features.checkpointContext) return;
  }
  const blocked = new Set<string>(new WorkspaceConnections(local.root, local.projectId).excludedHosts());
  const permissions = retryPermissions(policy, blocked);
  const limits = permissions(labels);
  if (limits) {
    const now = Date.now();
    const cutoff = now - policy.relay.days * 86400000;
    const visible = (name: string, at: string) => {
      const time = Date.parse(at);
      return time >= cutoff && time <= now && !!permissions(retryClientLabels(name));
    };
    return { root: local.root, visible, limits, includeNotes: policy.relay.includeNotes };
  }
}

export function retryLookup(access: ReturnType<typeof retryAccess>, params: Record<string, unknown>) {
  if (!access) throw new TypeError('Retry checks require an initialized local project host with relay and handoffs enabled.');
  if (Object.keys(params).length !== 1 || !Object.hasOwn(params, 'task') ||
      typeof params.task !== 'string' || !RETRY_TASK.test(params.task)) {
    throw new TypeError('Supply only a lowercase task slug of 1 to 64 characters.');
  }
  try {
    const { task, status, watched, checks, attempts, matches, cycle, closestPass } =
      inspectRetry(access.root, params.task, access.visible);
    const { maxEntries, maxTokens } = access.limits;
    const summary = { task, status, watched, checks, matches, cycle,
      attempts: attempts.slice(Math.max(0, attempts.length - maxEntries)).map(({ number, agent, at, exitCode, sameCheck, changed }) =>
        ({ number, agent, at, exitCode, sameCheck, changed })),
      ...(closestPass ? { closestPass: { number: closestPass.number, agent: closestPass.agent, changed: closestPass.changed } } : {}) };
    while (summary.attempts.length && estimateAdaptiveTokens(JSON.stringify(summary, null, 2)) > Math.max(0, maxTokens - 40)) {
      summary.attempts.shift();
    }
    if (summary.attempts.length < attempts.length) Object.assign(summary, { omittedAttempts: attempts.length - summary.attempts.length });
    if (estimateAdaptiveTokens(JSON.stringify(summary, null, 2)) > maxTokens) return { status: 'held' };
    return summary;
  } catch {
    throw new Error('The project retry summary could not be read.');
  }
}
