import { isAbsolute, relative } from 'node:path';
import { realpathSync } from 'node:fs';
import { GlobalBrain } from './global-brain.js';
import { FeatureSettingsStore } from './feature-settings.js';
import { projectStorage } from './project-memory.js';
import { ProjectPolicyStore, toolParticipates } from './project-policy.js';
import { ProjectSessions } from './project-sessions.js';
import { WorkspaceConnections } from './workspace-connections.js';
import { limitsFor } from './recall-controls.js';
import { relayQueryTerms } from './session-relay.js';
import { formatRelay } from './context-assembly.js';

// Prompt text stays in this process. Never consult transcript_path or infer a different workspace.
export async function relayHook(directory: string, host: string, input: AsyncIterable<Uint8Array>) {
  try {
    if (host !== 'codex' && host !== 'claude-code') return;
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of input) {
      bytes += chunk.length;
      if (bytes > 128 * 1024) return;
      chunks.push(Buffer.from(chunk));
    }
    const event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (event?.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string' ||
        typeof event.cwd !== 'string' || !isAbsolute(event.cwd)) return;
    const store = projectStorage(directory);
    if (relative(store.root, realpathSync.native(event.cwd)) !== '') return;
    const policy = new ProjectPolicyStore(store.root, store.projectId).get();
    const limits = limitsFor(policy.recall, policy.context, host);
    if (!limits.handoffs || !policy.relay || !toolParticipates(policy, host) || !new WorkspaceConnections(store.root, store.projectId).allows(host)) return;
    const features = new FeatureSettingsStore({ filePath: store.settingsPath }).get().features;
    if (!features.contextAssembly || !features.checkpointContext) return;
    const keywords = relayQueryTerms(event.prompt);
    if (!keywords.length) return;
    const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
    try {
      const result = new ProjectSessions(store.root, brain, undefined, policy).relay(keywords);
      if (result.ambiguous || !result.items.length) return;
      const limit = Math.min(450, limits.maxTokens);
      const additionalContext = formatRelay(result.items[0], limit * 4, limit);
      if (additionalContext) return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } };
    } finally { await brain.shutdown(); }
  } catch {
    // A missing, invalid or temporarily locked store must not block a prompt or reveal its contents.
    return;
  }
}

export async function runRelayHook(directory: string, host: string) {
  const result = await relayHook(directory, host, process.stdin);
  process.stdout.write(JSON.stringify(result ?? {}) + '\n');
}
