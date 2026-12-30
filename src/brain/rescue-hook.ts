import { randomUUID } from 'node:crypto';
import { realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { z } from 'zod';
import { GlobalBrain } from './global-brain.js';
import { reportedHost } from './host-discovery.js';
import { projectLocalPath, readProjectFile } from './project-kit-paths.js';
import { projectStorage } from './project-memory.js';
import { disabledChatKeys, nativeChatKey, ProjectPolicyStore, toolParticipates } from './project-policy.js';
import { ProjectSessions } from './project-sessions.js';
import { HOOK_TOKEN_LIMIT } from './relay-render.js';
import { rescue, type RescueReport } from './rescue.js';
import { WorkspaceConnections } from './workspace-connections.js';

const signal = z.strictObject({
  projectId: z.string(), sessionId: z.uuid(), revision: z.number().int().nonnegative(),
  policyRevision: z.number().int().nonnegative(), time: z.number().int(),
  from: z.enum(['codex', 'claude-code']), reason: z.enum(['quota', 'interrupted']),
});
type Signal = z.infer<typeof signal>;
const filename = (id: string) => '.shadow-brain/rescue-' + z.uuid().parse(id) + '.json';
const expiry = 24 * 60 * 60 * 1000;

// Only interruption metadata is persisted. The destination must retrieve live,
// authorised checkpoint content again, even when a signal is still on disk.
function remember(root: string, record: Signal) {
  const path = filename(record.sessionId);
  const temp = projectLocalPath(root, path + '.' + randomUUID() + '.tmp');
  writeFileSync(temp, JSON.stringify(record), { mode: 0o600, flag: 'wx' });
  try { renameSync(temp, projectLocalPath(root, path)); }
  catch (error) { unlinkSync(temp); throw error; }
}

export function pendingRescue(root: string, brain: GlobalBrain, expectedRevision: number,
  options: { tools: string[]; remainingTokens: number; reserveTokens: number }) {
  const { projectId } = projectStorage(root);
  const policy = new ProjectPolicyStore(root, projectId).get();
  if (!policy.relay || policy.revision !== expectedRevision || policy.participationEnabled === false) return;
  const sessions = new ProjectSessions(root, brain, undefined, policy);
  const eligible = new Set(sessions.relay(undefined, undefined, true).items.map(i => i.sessionId));
  const keys = disabledChatKeys(policy);
  const signals: Signal[] = [];
  for (const row of sessions.list().sessions) {
    if (!eligible.has(row.id) || !row.hostSessionId || row.native || row.exactTranscript || row.sourceId) continue;
    const bytes = readProjectFile(root, filename(row.id), 1024);
    if (!bytes) continue;
    const pin = signal.parse(JSON.parse(bytes.toString('utf8')));
    const age = Date.now() - pin.time;
    if (age >= 0 && age <= expiry && pin.revision === row.revision && pin.policyRevision === expectedRevision &&
        pin.sessionId === row.id && pin.projectId === projectId && pin.from === reportedHost(row.actor.tool) &&
        !keys.has(nativeChatKey(pin.from, row.hostSessionId))) signals.push(pin);
  }
  if (signals.length !== 1) return;
  const pin = signals[0];
  return rescue(root, brain, { ...options, expectedRevision, query: 'pending', from: pin.from, reason: pin.reason }, undefined, pin);
}

export async function rescueHook(directory: string, target: string, input: AsyncIterable<Uint8Array>) {
  try {
    if (target !== 'codex' && target !== 'claude-code') return;
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of input) {
      if ((total += chunk.length) > 128 * 1024) return;
      chunks.push(Buffer.from(chunk));
    }
    const event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const id = event?.session_id;
    if (typeof id !== 'string' || !id.trim() || id.length > 128 || event.agent_id || event.subagent_id ||
        typeof event.cwd !== 'string' || !isAbsolute(event.cwd)) return;
    const kind = event.hook_event_name;
    const compact = kind === 'SessionStart' && event.source === 'compact';
    const quota = kind === 'StopFailure' && target === 'claude-code' && event.error === 'rate_limit';
    const resume = kind === 'UserPromptSubmit' && event.prompt?.trim() === '#shadow-resume';
    if (!compact && !quota && !resume && kind !== 'Interrupt') return;
    const { root, projectId, storagePath } = projectStorage(directory);
    if (relative(root, realpathSync.native(event.cwd))) return;
    const policy = new ProjectPolicyStore(root, projectId).get();
    if (!policy.relay || !toolParticipates(policy, target) || !new WorkspaceConnections(root, projectId).allows(target)
        || disabledChatKeys(policy).has(nativeChatKey(target, id))) return;
    const brain = GlobalBrain.createIsolated({ dbPath: storagePath });
    try {
      // A host ID can also belong to an ordinary session hidden by its local UUID.
      // Compare metadata only; never read messages from a hidden conversation.
      const visible = new ProjectSessions(root, brain, undefined, policy).list().sessions;
      const shares = new Set(visible.map(row => row.id));
      const hiddenHost = new ProjectSessions(root, brain).list().sessions.some(row =>
        row.hostSessionId === id && reportedHost(row.actor.tool) === target && !shares.has(row.id));
      if (hiddenHost) return;
      const budget = { tools: [target], remainingTokens: HOOK_TOKEN_LIMIT, reserveTokens: 0 };
      let report: RescueReport | undefined;
      if (resume) report = pendingRescue(root, brain, policy.revision, budget);
      else {
        const bound = visible.filter(row => row.hostSessionId === id && reportedHost(row.actor.tool) === target &&
          !row.native && !row.exactTranscript && !row.sourceId && row.reportedStatus !== 'completed');
        if (bound.length !== 1) return;
        const binding = { sessionId: bound[0].id, revision: bound[0].revision };
        report = rescue(root, brain, { ...budget, remainingTokens: compact ? HOOK_TOKEN_LIMIT : 12000,
          expectedRevision: policy.revision, query: 'bound', from: target, reason: 'context' }, undefined, binding);
        if (!compact) {
          // Signal a protected checkpoint even if this host has a smaller budget than a successor.
          if (report.selected || report.rows[0]?.status === 'over-budget') remember(root, { ...binding, projectId,
            policyRevision: policy.revision, time: Date.now(), from: target, reason: quota ? 'quota' : 'interrupted' });
          return;
        }
      }
      if (report?.selected) return { hookSpecificOutput: { hookEventName: kind, additionalContext: report.selected.markdown } };
    } finally { await brain.shutdown(); }
  } catch { return; } // Never block the host or echo its prompt, failure or transcript path.
}
