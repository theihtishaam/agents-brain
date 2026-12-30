import { demoRescue, rescue } from '../brain/rescue.js';
import { sampleHandoffs } from '../brain/handoff-example.js';
import { checkHandoffs } from '../brain/handoff-check.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { getGlobalBrain, type GlobalBrain } from '../brain/global-brain.js';
import { getBrainBus } from '../brain/brain-bus.js';
import { assembleContextWithEfficiency } from '../brain/context-efficiency.js';
import { ProjectSessions } from '../brain/project-sessions.js';
import { z } from 'zod';
import { assembleContext } from '../brain/context-assembly.js';
import { receiver, recallRules } from '../brain/recall-controls.js';
import { WorkspaceConnections } from '../brain/workspace-connections.js';
import { ProjectPolicyStore, toolParticipates } from '../brain/project-policy.js';
import { MCPPresenceStore } from '../brain/mcp-presence.js';
import { enforceProjectContext } from '../brain/project-policy-delivery.js';
import { projectPolicyRequest } from './project-policy-api.js';
import { parseContextRequest } from '../brain/context-request.js';
import { inspectMemoryHealth } from '../brain/memory-inspection.js';
import { FEATURE_DEFINITIONS, getFeatureSettings, type FeatureSettingsStore } from '../brain/feature-settings.js';
import { memoryAnnotationsFor, memoryState, type MemoryAnnotationsStore, type MemoryAnnotationSnapshot } from '../brain/memory-annotations.js';
import { normalizeMemorySources } from '../brain/memory-sources.js';
import { inspectClientIntegrations } from '../brain/client-integrations.js';
import { activityJournalFor, type ActivityJournal } from '../brain/activity-journal.js';
import { reportAgentActivity } from '../brain/activity-reporting.js';
import { inspectProject, planProjectSkill, applyProjectSkill, type ProjectSkillParams } from '../brain/project-kit.js';
import { requireProjectStore, addProjectKnowledge } from '../brain/project-memory.js';
import { ProjectFeedbackStore } from '../brain/project-feedback.js';
import type { AgentTool, BrainTimelineEvent, ScoredGlobalEntry } from '../types.js';
import { WorkspaceRuntime } from './workspace-status.js';
import { isProjectHubRoute, handleProjectHubRequest } from './project-hub-api.js';
import { ModelUsageStore } from '../brain/model-usage.js';
import { readProjectGrowth } from '../brain/project-growth.js';
import { addDiscoveredCodexWorkspace, directoryCodexIndex, discoverCodexWorkspaces, watchCodexWorkspaces } from './workspace-directory-codex.js';
import { directoryOpenCodeIndex } from './workspace-directory-opencode.js';
import { portfolioSnapshot, workspaceDirectoryRequest } from './workspace-directory-api.js';
import { ProjectSourceIntake } from '../brain/project-source-intake.js';
import { isSourceRoute, sourceRequest } from './project-source-api.js';
import { isExactTranscriptRoute, isProjectSessionRoute, projectSessionRequest } from './project-session-api.js';
import { isManagedSkillsRoute, managedSkillsRequest } from './managed-project-skills-api.js';
import { isNativeCodexFollowRoute, isNativeCodexRoute, nativeCodexRequest } from './native-codex-api.js';
import type { ProjectHubService } from '../brain/project-hub.js';
import type { ProjectFileExplorer } from './project-file-explorer.js';

const INVENTORY_LIMIT = 2500;
type Memory = BrainTimelineEvent | ScoredGlobalEntry;

export interface WorkspaceDependencies {
  connections?: import('./workspace-connections-api.js').WorkspaceConnectionsApi;
  brain?: GlobalBrain;
  settings?: FeatureSettingsStore;
  annotations?: MemoryAnnotationsStore;
  projectDir?: string;
  journal?: ActivityJournal;
  demo?: boolean;
  localProject?: boolean;
  runtime?: WorkspaceRuntime;
  hub?: ProjectHubService;
  files?: ProjectFileExplorer;
  openRegisteredProject?: (input: Record<string, unknown>) => Promise<{ projectId: string; url: string }>;
  prepareStorage?: () => Promise<string | null>;
}

const sharedRuntime = new WorkspaceRuntime('shared');

function sources(entry: Memory): string[] {
  return normalizeMemorySources(entry.metadata, { limit: 8, maxChars: 500 });
}

function date(value: unknown): string | null {
  const time = value instanceof Date ? value.getTime() : typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function summary(entry: Memory, annotations?: MemoryAnnotationSnapshot) {
  const confidence = 'confidence' in entry ? entry.confidence : undefined;
  const matched = confidence?.explanation?.matchedKeywords ?? [];
  const refs = sources(entry);
  return {
    id: entry.id, title: entry.content.split(/\r?\n/, 1)[0].slice(0, 130), snippet: entry.content.slice(0, 1600),
    category: entry.category, agent: entry.agentTool, project: entry.projectId, projectName: entry.projectName,
    source: refs[0] ?? '', sources: refs, updatedAt: date(entry.createdAt), score: confidence?.score,
    reasons: confidence ? [matched.length ? 'Matches: ' + matched.join(', ') : 'Ranked by importance, age, and recorded use.'] : [],
    effectiveState: annotations ? memoryState(annotations, entry.projectId, entry.id) : 'active',
  };
}

function bounded(value: string | null, fallback: number, max: number, min = 1): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new TypeError('Invalid pagination or graph limit.');
  return Number(value);
}

function query(qs: URLSearchParams, name: string): string | undefined {
  const value = qs.get(name)?.trim();
  if (value && value.length > 1000) throw new TypeError('Filter is too long.');
  return value || undefined;
}

function activity(enabled: boolean, limit = 30) {
  return {
    enabled,
    activity: enabled ? getBrainBus().recent(500).sort((a, b) => b.ts - a.ts).slice(0, limit).map(event => ({
      id: event.id, type: event.type, label: event.detail, agent: event.source,
      project: String(event.meta?.projectName ?? event.meta?.projectId ?? ''), timestamp: date(event.ts),
    })) : [],
  };
}

const recallPreviewInput = z.strictObject({
  query: z.string().trim().min(1).max(2000), tool: receiver, expectedRevision: z.number().int().nonnegative(),
  recall: recallRules.nullable(),
});

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new TypeError('Send application/json.');
  if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host && req.headers.origin !== 'https://' + req.headers.host) {
    throw new TypeError('Cross-origin changes are not accepted.');
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > 64 * 1024) throw new TypeError('Request body exceeds 64 KiB.');
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new TypeError('Send valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Send a JSON object.');
  return value as Record<string, unknown>;
}

function settingsResponse(store: FeatureSettingsStore) {
  return { ...store.get(), definitions: FEATURE_DEFINITIONS };
}

async function portalActivity(dependencies: WorkspaceDependencies, tool: string, projectId?: string) {
  const correlationId = randomUUID();
  const journal = dependencies.journal;
  const record = async (outcome?: 'success' | 'error', durationMs?: number) => {
    try {
      if (!journal || !(dependencies.settings ?? getFeatureSettings()).get().features.activityRecording) return false;
      await journal.append({ kind: outcome ? 'tool-end' : 'tool-start', source: 'reported', transport: 'host',
        projectId, agent: 'portal', sessionId: 'project-portal', tool, correlationId, ...(outcome ? { outcome, durationMs } : {}) });
      return true;
    } catch { return false; }
  };
  if (!await record()) return undefined;
  const started = performance.now();
  return (outcome: 'success' | 'error') => record(outcome, Math.max(0, performance.now() - started));
}

/** Dispatch bounded project and memory workspace requests. */
export async function handleWorkspaceRequest(req: IncomingMessage, res: ServerResponse, dependencies: WorkspaceDependencies = {}): Promise<void> {
  const send = (data: unknown, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(data));
  };
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = url.pathname.slice('/api/workspace/'.length);
    const method = req.method ?? 'GET';
    const expectedProject = req.headers['x-shadow-brain-project'];
    if (route === 'directory/codex' || route === 'directory/codex/discover' || route === 'directory/opencode') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'POST') return send({ error: 'Select a registered workspace to check its local chat index.' }, 405);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'Use the local project portal.' }, 403);
      if (dependencies.runtime?.mode !== 'project' || !expectedProject || expectedProject !== dependencies.runtime.project?.id) {
        return send({ error: 'Reload the project portal before checking another workspace.' }, 409);
      }
      const controller = new AbortController();
      const disconnected = () => { if (!res.writableEnded) controller.abort(); };
      res.once('close', disconnected);
      try {
        const input = await body(req);
        const scope = dependencies.runtime.serverInstanceId;
        let result: unknown;
        if (route === 'directory/codex') result = await directoryCodexIndex(input, undefined, undefined, controller.signal, scope);
        else if (route === 'directory/opencode') result = await directoryOpenCodeIndex(input, scope, undefined, undefined, controller.signal);
        else {
          if (!dependencies.projectDir) throw new TypeError('Open a local project workspace to discover Codex roots.');
          if (input.kind === 'add') {
            const index = await addDiscoveredCodexWorkspace(input, dependencies.projectDir, scope);
            result = portfolioSnapshot(index, dependencies.runtime.project.id, undefined, true);
          } else if (typeof input.kind === 'string' && input.kind.startsWith('watch-')) {
            result = await watchCodexWorkspaces(input, dependencies.projectDir, scope, undefined, undefined, controller.signal);
          } else result = await discoverCodexWorkspaces(input, dependencies.projectDir, scope, undefined, undefined, controller.signal);
        }
        if (!controller.signal.aborted) return send(result);
        return;
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        return;
      } finally { res.off('close', disconnected); }
    }
    if (route === 'directory/open') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'POST') return send({ error: 'Choose a project in Workspaces.' }, 405);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'Use the local project portal.' }, 403);
      if (!dependencies.openRegisteredProject || dependencies.runtime?.mode !== 'project' || !expectedProject ||
          expectedProject !== dependencies.runtime.project?.id) return send({ error: 'Reload the project portal before switching workspaces.' }, 409);
      return send(await dependencies.openRegisteredProject(await body(req)));
    }
    if (route === 'directory') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (dependencies.runtime?.mode !== 'project' || !dependencies.runtime.project) {
        return send({ error: 'Open a project-local workspace to inspect the directory.' }, 409);
      }
      return send(await workspaceDirectoryRequest(req, url, dependencies.runtime.project.id, () => body(req)));
    }
    if (url.pathname === '/api/workspace/connections') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (!['GET', 'POST'].includes(method)) return send({ error: 'Use GET or POST for host connections.' }, 405);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'Host settings require a same-origin request.' }, 403);
      if (!dependencies.connections || dependencies.runtime?.mode !== 'project') return send({ error: 'Open a project-local workspace to manage hosts.' }, 409);
      if ((method === 'POST' || expectedProject !== undefined) && expectedProject !== dependencies.runtime.project?.id) {
        return send({ error: 'Reload the portal for this project before managing connections.', code: 'WORKSPACE_PROJECT_CHANGED' }, 409);
      }
      return send(method === 'GET' ? dependencies.connections.read() : await dependencies.connections.change(await body(req)));
    }
    if (route === 'files/review') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'POST') return send({ error: 'Select a document in Files to review it.' }, 405);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) || ['cross-site','same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'Open the project portal to review documents.' }, 403);
      if (!dependencies.files || !dependencies.brain || !dependencies.projectDir || dependencies.runtime?.mode !== 'project' ||
          !expectedProject || expectedProject !== dependencies.runtime.project?.id) return send({ error: 'Reload the current project before reviewing a document.' }, 409);
      const document = dependencies.files.readDocument(await body(req));
      const intake = new ProjectSourceIntake(dependencies.projectDir, dependencies.brain);
      try { return send({ source: intake.previewImport(document.name, document.bytes, document.path) }); }
      finally { intake.close(); }
    }
    if (url.pathname === '/api/workspace/files') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'GET') return send({ error: 'Use GET to browse project files.' }, 405);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
        return send({ error: 'Project files are available to same-origin requests.' }, 403);
      }
      if (!dependencies.files || dependencies.runtime?.mode !== 'project') {
        return send({ error: 'Open a project-local workspace to browse its files.' }, 409);
      }
      if (expectedProject !== undefined && expectedProject !== dependencies.runtime.project?.id) {
        return send({ error: 'This port now serves a different project. Reload the portal before browsing its files.', code: 'WORKSPACE_PROJECT_CHANGED' }, 409);
      }
      return send(dependencies.files.list(url.searchParams));
    }
    if (route === 'growth') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'GET') return send({ error: 'Use GET to inspect project growth.' }, 405);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
        return send({ error: 'Project growth is available to same-origin requests.' }, 403);
      }
      if (!dependencies.localProject || !dependencies.projectDir || !dependencies.brain) {
        return send({ error: 'Open a project-local workspace to inspect its growth.' }, 409);
      }
      const requestedProject = query(url.searchParams, 'project');
      try {
        const local = requireProjectStore(dependencies.projectDir, dependencies.brain);
        if ((expectedProject !== undefined && expectedProject !== local.projectId) ||
            (requestedProject !== undefined && requestedProject !== local.projectId)) {
          return send({ error: 'Reload the portal for this project to inspect its growth.', code: 'WORKSPACE_PROJECT_CHANGED' }, 409);
        }
        return send(readProjectGrowth(local.root, local.projectId, dependencies.brain));
      }
      catch { return send({ error: 'Saved project memory could not be read.', code: 'WORKSPACE_STORAGE_UNAVAILABLE' }, 503); }
    }
    if (method === 'POST' && expectedProject !== undefined && expectedProject !== dependencies.runtime?.project?.id) {
      return send({ error: 'This port now serves a different project. Reload the portal before making changes.', code: 'WORKSPACE_PROJECT_CHANGED' }, 409);
    }
    const storageError = await dependencies.prepareStorage?.();
    if (route === 'status' && method === 'GET') return send((dependencies.runtime ?? sharedRuntime).status(dependencies.brain, !!dependencies.hub && !storageError, storageError));
    if (storageError) return send({ error: storageError, code: 'WORKSPACE_STORAGE_UNAVAILABLE' }, 503);
    if (isProjectHubRoute(url.pathname)) {
      const section = url.pathname.split('/')[4];
      const tool = 'hub-' + (['documents', 'rooms', 'lessons'].includes(section) ? section : 'overview');
      const end = method === 'POST' ? await portalActivity(dependencies, tool, dependencies.runtime?.project?.id) : undefined;
      let outcome: 'success' | 'error' = 'error';
      try {
        await handleProjectHubRequest(req, res, dependencies.hub, url);
        if (res.writableEnded && res.statusCode < 400) outcome = 'success';
      } finally { await end?.(outcome); }
      return;
    }
    const local = dependencies.localProject && dependencies.projectDir && dependencies.brain
      ? requireProjectStore(dependencies.projectDir, dependencies.brain) : undefined;
    if (route === 'presence') {
      if (method !== 'GET') return send({ error: 'Use GET to inspect project MCP presence.' }, 405);
      if (!local) return send({ error: 'Open a project-local workspace to inspect MCP connections.' }, 409);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'MCP presence is available to same-origin requests.' }, 403);
      const enabled = (dependencies.settings ?? getFeatureSettings()).get().features.activityRecording;
      return send(new MCPPresenceStore(local.root, local.projectId).read(enabled));
    }
    if (isManagedSkillsRoute(route)) {
      if (!local) return send({ error: 'Open a project-local workspace to manage Project Kit skills.', code: 'MANAGED_SKILL_PROJECT_REQUIRED' }, 409);
      return send(await managedSkillsRequest(req, route, local.root, () => body(req)));
    }
    if (route === 'project-policy') {
      if (!local) return send({ error: 'Open a project-local workspace to use project controls.' }, 409);
      return send(await projectPolicyRequest(req, local.root, local.projectId, dependencies.brain!, () => body(req)));
    }
    if (route === 'handoff-rescue' || route === 'handoff-check' || route === 'handoff-example') {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'POST') return send({ error: 'Use POST to check handoffs.' }, 405);
      if (!local || expectedProject !== local.projectId) return send({ error: 'Reload the current project.' }, 409);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
        return send({ error: 'Use the local project dashboard.' }, 403);
      }
      const input = await body(req);
      if (route === 'handoff-rescue') {
        if (Object.keys(input).length === 1 && 'demo' in input && input.demo === true) return send(await demoRescue());
        return send(rescue(local.root, dependencies.brain!, input, dependencies.settings));
      }
      if (route === 'handoff-example') {
        if (Object.keys(input).length) return send({ error: 'The sample uses fixed synthetic data.' }, 400);
        return send(await sampleHandoffs());
      }
      return send(await checkHandoffs(local.root, dependencies.brain!, input, dependencies.settings, dependencies.annotations));
    }
    if (route === 'sessions/relay') {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'GET') return send({ error: 'Use GET for the session relay.' }, 405);
      if (!local || expectedProject !== local.projectId) return send({ error: 'Open the current project workspace.' }, 409);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) return send({ error: 'Use the local project workspace.' }, 403);
      const policy = new ProjectPolicyStore(local.root, local.projectId).get();
      const flags = (dependencies.settings ?? getFeatureSettings()).get().features;
      const reason = !policy.relay ? 'off' : policy.participationEnabled === false ? 'paused' :
        !flags.contextAssembly || !flags.checkpointContext ? 'disabled' : null;
      const { items } = reason ? { items: [] } : new ProjectSessions(local.root, dependencies.brain!, undefined, policy).relay();
      return send({ projectId: local.projectId, revision: policy.revision, reason, items });
    }
    if (isProjectSessionRoute(route)) {
      if (!local) return send({ error: 'Open a project-local workspace to use shared sessions.', code: 'SESSION_LOCAL_PROJECT_REQUIRED' }, 409);
      if (isExactTranscriptRoute(route)) {
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        if (method !== 'GET') return send({ error: 'Use GET to read a page of shared conversation history.' }, 405);
        if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
            ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
          return send({ error: 'Read shared conversation history from the same local project portal.' }, 403);
        }
        if (expectedProject !== local.projectId) return send({ error: 'Reload the current project before reading shared conversation history.', code: 'WORKSPACE_PROJECT_CHANGED' }, 409);
      }
      if (isNativeCodexFollowRoute(route)) {
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        const controller = new AbortController();
        const disconnect = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', disconnect);
        try {
          const result = await nativeCodexRequest(req, route, url, local.root, dependencies.brain!, () => body(req), controller.signal);
          if (!controller.signal.aborted) send(result);
        } catch (error) { if (!controller.signal.aborted) throw error; }
        finally { res.off('close', disconnect); }
        return;
      }
      if (isNativeCodexRoute(route)) return send(await nativeCodexRequest(req, route, url, local.root, dependencies.brain!, () => body(req)));
      return send(await projectSessionRequest(req, route, url, local.root, dependencies.brain!, () => body(req)));
    }
    if (isSourceRoute(route) || route === 'usage' || route === 'usage-report') {
      if (!local) return send({ error: 'Open a project-local workspace to use project sources and usage receipts.' }, 409);
      if (isSourceRoute(route)) {
        const end = method === 'POST' ? await portalActivity(dependencies, route === 'sources' ? 'source-preview' : 'source-review', local.projectId) : undefined;
        let result: unknown;
        try { result = await sourceRequest(req, url, local.root, dependencies.brain!); }
        catch (error) { await end?.('error'); throw error; }
        await end?.('success');
        return send(result);
      }
      const settings = dependencies.settings ?? getFeatureSettings();
      const usage = new ModelUsageStore(local.root, local.projectId);
      if (route === 'usage' && method === 'GET') return send({ ...usage.read(), recording: settings.get().features.activityRecording });
      if (route === 'usage-report' && method === 'POST') {
        if (!settings.get().features.activityRecording) return send({error:'Activity recording is disabled for this project.'},409);
        if (req.headers['sec-fetch-site'] === 'cross-site') return send({error:'Cross-origin changes are not accepted.'},403);
        return send({ receipt: usage.report(await body(req)) });
      }
      return send({error:'Method not allowed.'},405);
    }
    const projectRoutes = ['project-profile', 'project-knowledge', 'project-skill-preview', 'project-skill-apply', 'project-feedback'];
    const writes = ['memory-review', 'memory-link', 'memory-unlink'];
    if (!['GET', 'POST'].includes(method) || (method === 'POST' && !['context', 'context-compare', 'recall-preview', 'features', 'activity-report', ...writes, ...projectRoutes.slice(1)].includes(route))) return send({ error: 'Method not allowed.' }, 405);
    const settings = dependencies.settings ?? getFeatureSettings();
    const localActivity = () => {
      const enabled = settings.get().features.liveActivity;
      if (!local) return activity(enabled);
      const journal = dependencies.journal ?? activityJournalFor(dependencies.brain!);
      return { enabled, activity: enabled ? journal.read({ projectId: local.projectId, limit: 200 }).events.slice(-30).reverse().map(event => ({
        id: event.id, type: event.kind, label: [event.tool, event.phase, event.outcome].filter(Boolean).join(' · ') || event.kind,
        agent: event.agent ?? '', project: local.projectName, timestamp: event.timestamp,
      })) : [] };
    };
    if (projectRoutes.includes(route)) {
      if (!local) return send({ error: 'Open shadow-brain project workspace for project-local knowledge and skills.' }, 409);
      if (route === 'project-profile') return send(inspectProject(local.root));
      if (route === 'project-feedback') {
        const feedback = new ProjectFeedbackStore(local.root, dependencies.brain!);
        if (method === 'GET') return send(feedback.get());
        const input = await body(req);
        const { expectedRevision, kind, ...params } = input;
        await dependencies.brain!.init(); dependencies.brain!.refresh();
        if (dependencies.brain!.getStorageHealth().lastError) throw new Error('Project memory could not be read; feedback was not changed.');
        const command = { kind: kind === 'record' ? 'upsert' : kind === 'enable' ? 'toggle' : kind, ...params };
        return send(await feedback.update(command as Parameters<ProjectFeedbackStore['update']>[0], expectedRevision as number, 'user'));
      }
      if (method !== 'POST') return send({ error: 'Use POST for project knowledge and skill requests.' }, 405);
      const input = await body(req);
      if (route === 'project-skill-preview') return send(planProjectSkill(local.root, input as unknown as ProjectSkillParams));
      const started = Date.now();
      const correlationId = randomUUID();
      const recordOperation = async (outcome?: 'success' | 'error') => {
        if (!settings.get().features.activityRecording) return;
        try { await (dependencies.journal ?? activityJournalFor(dependencies.brain!)).append({ projectId: local.projectId,
          kind: outcome ? 'tool-end' : 'tool-start', source: 'reported', transport: 'host', agent: 'user', sessionId: 'project-portal',
          tool: route, correlationId, ...(outcome ? { outcome, durationMs: Math.max(0, Date.now() - started) } : {}) }); }
        catch { /* The committed result remains valid when optional activity recording is unavailable. */ }
      };
      await recordOperation();
      let result: unknown;
      try {
        if (route === 'project-knowledge') result = await addProjectKnowledge(local.root, dependencies.brain!, input);
        else {
          const { expectedPlanHash, ...params } = input;
          result = await applyProjectSkill(local.root, params as unknown as ProjectSkillParams, expectedPlanHash as string);
        }
      } catch (error) { await recordOperation('error'); throw error; }
      await recordOperation('success');
      return send(result);
    }
    if (route === 'features') {
      if (method === 'POST') {
        const input = await body(req);
        if (Object.keys(input).some(key => !['patch', 'expectedRevision'].includes(key))) throw new TypeError('Unknown settings request field.');
        if (input.expectedRevision !== undefined && (!Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 0)) throw new TypeError('Invalid settings revision.');
        await settings.update(input.patch, input.expectedRevision as number | undefined);
      }
      return send(settingsResponse(settings));
    }
    if (route === 'activity') return send(localActivity());
    if (route === 'telemetry') {
      const flags = settings.get().features;
      const common = { checkedAt: new Date().toISOString(), liveEnabled: flags.liveActivity, recordingEnabled: flags.activityRecording, demo: dependencies.demo === true };
      if (!flags.liveActivity) return send({ ...common, events: [], journalId: null, revision: 0, oldestSequence: null, latestSequence: 0,
        nextAfterSequence: 0, cursor: 0, hasMore: false, gap: false, reset: false, retainedCount: 0, droppedCount: 0 });
      const qs = url.searchParams;
      const cursor = qs.get('cursor');
      const journal = dependencies.journal ?? activityJournalFor(dependencies.brain ?? getGlobalBrain());
      const page = journal.read({ afterSequence: cursor === null ? undefined : bounded(cursor, 0, Number.MAX_SAFE_INTEGER, 0),
        journalId: query(qs, 'journalId'), projectId: local?.projectId ?? query(qs, 'project'), limit: bounded(qs.get('limit'), 200, 200) });
      return send({ ...common, ...page, cursor: page.nextAfterSequence });
    }
    if (route === 'activity-report') {
      if (method !== 'POST') return send({ error: 'Use POST to report activity.' }, 405);
      const input = await body(req);
      if (local && input.projectId !== undefined && input.projectId !== local.projectId) throw new TypeError('This portal is pinned to its local project.');
      if (local) input.projectId = local.projectId;
      return send(await reportAgentActivity(dependencies.brain ?? getGlobalBrain(), settings, input, dependencies.journal));
    }
    if (!['overview', 'memories', 'graph', 'context', 'context-compare', 'recall-preview', 'memory', 'memory-health', 'integrations', ...writes].includes(route)) return send({ error: 'Not found.' }, 404);
    if (['context', 'context-compare'].includes(route) && method !== 'POST') return send({ error: 'Use POST for context assembly.' }, 405);
    if (writes.includes(route) && method !== 'POST') return send({ error: 'Use POST for memory changes.' }, 405);

    const mutationInput = writes.includes(route) ? await body(req) : undefined;
    if (mutationInput) {
      if (local && mutationInput.projectId !== local.projectId) throw new TypeError('This portal is pinned to its local project.');
      if (!Number.isSafeInteger(mutationInput.expectedRevision) || Number(mutationInput.expectedRevision) < 0) throw new TypeError('A current expectedRevision is required.');
      const allowed = route === 'memory-review' ? ['projectId', 'memoryId', 'state', 'note', 'expectedRevision'] :
        route === 'memory-link' ? ['projectId', 'fromId', 'toId', 'type', 'note', 'expectedRevision'] : ['projectId', 'memoryId', 'linkId', 'expectedRevision'];
      if (Object.keys(mutationInput).some(key => !allowed.includes(key))) throw new TypeError('Unknown memory change field.');
    }

    const brain = dependencies.brain ?? getGlobalBrain();
    if (route === 'integrations') return send(inspectClientIntegrations({ projectDir: dependencies.projectDir, brain, localProjectId: local?.projectId }));
    const annotationStore = dependencies.annotations ?? memoryAnnotationsFor(brain);
    const refresh = async () => {
      await brain.init();
      brain.refresh();
      if (brain.getStorageHealth().lastError) throw new Error('The memory store could not be read. Check storage health.');
    };
    if (route === 'recall-preview') {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (method !== 'POST') return send({ error: 'Use POST to preview a brief.' }, 405);
      if (!local || expectedProject !== local.projectId) return send({ error: 'Reload the current project.' }, 409);
      if ((req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))) {
        return send({ error: 'Preview from the local project dashboard.' }, 403);
      }
      const parsed = recallPreviewInput.safeParse(await body(req));
      if (!parsed.success) return send({ error: 'Check the task, agent and proposed memory rules.' }, 400);
      const { query, tool, expectedRevision, recall } = parsed.data;
      const flags = settings.get().features;
      if (!flags.contextAssembly) return send({ error: 'Enable context assembly to preview memory.' }, 403);
      await refresh();
      const store = new ProjectPolicyStore(local.root, local.projectId);
      const saved = store.get();
      if (expectedRevision !== saved.revision) return send({ error: 'Project settings changed. Reload before previewing.' }, 409);
      if (!toolParticipates(saved, tool) || !new WorkspaceConnections(local.root, local.projectId).allows(tool)) {
        return send({ error: 'This agent is paused or disconnected by project policy.' }, 403);
      }
      const shared = { projectId: local.projectId, query, profile: 'adaptive' as const, tokenBudget: 900,
        maxEntries: 6, features: flags, annotations: annotationStore.get(), feedback: new ProjectFeedbackStore(local.root, brain).get() };
      const conflicts: { excerpt: string; source?: string }[][] = [];
      const preview = (policy: typeof saved, review = false) => {
        const options = enforceProjectContext(local.root, brain, policy, shared, undefined, tool, review ? pairs => {
          for (const pair of pairs) {
            const rows = pair.map(id => brain.getEntry(id));
            if (rows.every(row => row?.projectId === local.projectId)) {
              conflicts.push(rows.map(row => ({ excerpt: row!.content.slice(0, 320),
                source: normalizeMemorySources(row!.metadata, {limit: 1, maxChars: 180})[0] })));
            }
          }
        } : undefined);
        const pack = assembleContext(brain, options);
        return { tokens: pack.budget.estimatedTokens, budget: pack.budget.tokenBudget,
          handoff: !!(pack.relay || pack.continuation), filters: pack.policy?.screening,
          entries: pack.entries.map(row => ({ id: row.id, category: row.category, excerpt: row.excerpt.slice(0, 220),
            source: row.sources[0], agent: row.agentTool, testReference: row.testReference })), markdown: pack.markdown, warnings: pack.warnings };
      };
      const current = preview(saved);
      const proposed = preview({ ...saved, recall: recall ?? undefined }, true);
      if (store.get().revision !== saved.revision) return send({ error: 'Project settings changed during preview.' }, 409);
      return send({ projectId: local.projectId, revision: saved.revision, tool, current, proposed, conflicts });
    }
    if (route === 'context' || route === 'context-compare') {
      const input = await body(req);
      const options = parseContextRequest(input);
      if (local && (options.projectId !== local.projectId || options.includeCrossProject === true)) throw new TypeError('This portal is pinned to its local project.');
      const flags = settings.get().features;
      if (flags.contextAssembly) await refresh();
      const requested = { ...options, features: flags, annotations: flags.contextAssembly ? annotationStore.get() : undefined,
        feedback: flags.contextAssembly && local ? new ProjectFeedbackStore(local.root, brain).get() : undefined };
      const common = local ? enforceProjectContext(local.root, brain, new ProjectPolicyStore(local.root, local.projectId).get(), requested) : requested;
      if (route === 'context') return send(assembleContextWithEfficiency(brain, common));
      const legacy = assembleContextWithEfficiency(brain, { ...common, profile: 'legacy' });
      const adaptive = assembleContextWithEfficiency(brain, { ...common, profile: 'adaptive' });
      const oldIds = new Set(legacy.entries.map(entry => entry.id));
      const newIds = new Set(adaptive.entries.map(entry => entry.id));
      return send({ legacy, adaptive, delta: { addedIds: [...newIds].filter(id => !oldIds.has(id)),
        removedIds: [...oldIds].filter(id => !newIds.has(id)), sharedIds: [...newIds].filter(id => oldIds.has(id)) },
        warnings: ['Both profiles use the same memory view. Their token estimators differ; selection changes are not proof of higher accuracy.'] });
    }

    await refresh();
    const annotations = annotationStore.get();
    const qs = url.searchParams;
    const requestedProject = local?.projectId ?? query(qs, 'project');
    if (local && query(qs, 'project') && query(qs, 'project') !== local.projectId) throw new TypeError('This portal is pinned to its local project.');
    if (route === 'memory-health') return send(inspectMemoryHealth(brain, annotations,
      { projectId: requestedProject, limit: bounded(qs.get('limit'), 30, 100) }));
    if (route === 'memory') {
      const id = query(qs, 'id');
      if (!id || !requestedProject) throw new TypeError('Memory ID and project are required.');
      const memory = brain.getEntry(id);
      if (!memory || memory.projectId !== requestedProject) return send({ error: 'Memory not found in the selected project.' }, 404);
      const endpoint = (memoryId: string) => {
        const value = brain.getEntry(memoryId);
        return value?.projectId === requestedProject ? value : undefined;
      };
      const links = annotations.links.filter(link => link.projectId === requestedProject && [link.fromId, link.toId].includes(id))
        .map(link => ({ ...link, fromTitle: endpoint(link.fromId)?.content.slice(0, 130) ?? 'Unavailable memory',
          toTitle: endpoint(link.toId)?.content.slice(0, 130) ?? 'Unavailable memory',
          orphaned: !endpoint(link.fromId) || !endpoint(link.toId) }));
      const history = annotations.history.filter(event => event.projectId === requestedProject &&
        ((event.command.kind === 'review' && event.command.memoryId === id) ||
          (event.command.kind === 'link' && [event.command.fromId, event.command.toId].includes(id)) ||
          (event.relation && [event.relation.fromId, event.relation.toId].includes(id))));
      const review = annotations.reviews[id]?.projectId === requestedProject ? annotations.reviews[id] : null;
      return send({ memory: { ...summary(memory, annotations), content: memory.content, importance: memory.importance, createdAt: date(memory.createdAt) },
        review, effectiveState: memoryState(annotations, requestedProject, id), links, revision: annotations.revision, history,
        warnings: links.some(link => link.orphaned) ? ['A linked memory is no longer available. Recorded supersession remains until explicitly removed.'] : [] });
    }
    if (writes.includes(route)) {
      const input = mutationInput!;
      let command: unknown;
      if (route === 'memory-review') command = { kind: 'review', projectId: input.projectId, memoryId: input.memoryId, state: input.state, ...(input.note !== undefined ? { note: input.note } : {}) };
      else if (route === 'memory-link') command = { kind: 'link', projectId: input.projectId, fromId: input.fromId, toId: input.toId, type: input.type, ...(input.note !== undefined ? { note: input.note } : {}) };
      else {
        const memory = typeof input.memoryId === 'string' ? brain.getEntry(input.memoryId) : undefined;
        const link = annotations.links.find(item => item.id === input.linkId && item.projectId === input.projectId && [item.fromId, item.toId].includes(String(input.memoryId)));
        if (!memory || memory.projectId !== input.projectId || !link) return send({ error: 'Relationship not found in the selected memory and project.' }, 404);
        command = { kind: 'unlink', linkId: input.linkId };
      }
      const committed = await annotationStore.update(command, input.expectedRevision as number);
      return send({ revision: committed.revision, updatedAt: committed.updatedAt });
    }
    const recentInventory = brain.timeline({ limit: INVENTORY_LIMIT, ...(local ? { projectId: local.projectId } : {}) });
    const inventory = requestedProject ? brain.timeline({ projectId: requestedProject, limit: INVENTORY_LIMIT }) : recentInventory;
    const projectMap = new Map<string, { id: string; name: string; memories: number; updatedAt: string | null }>();
    if (local) projectMap.set(local.projectId, { id: local.projectId, name: local.projectName, memories: 0, updatedAt: null });
    for (const entry of recentInventory) {
      const project = projectMap.get(entry.projectId) ?? { id: entry.projectId, name: entry.projectName || entry.projectId, memories: 0, updatedAt: date(entry.createdAt) };
      project.memories++;
      projectMap.set(entry.projectId, project);
    }
    if (requestedProject && inventory.length) projectMap.set(requestedProject, {
      id: requestedProject, name: inventory[0].projectName || requestedProject, memories: inventory.length, updatedAt: date(inventory[0].createdAt),
    });
    const projects = [...projectMap.values()].sort((a, b) => a.name.localeCompare(b.name));
    const facets = { projects, categories: [...new Set(inventory.map(entry => entry.category))].sort(), agents: [...new Set(inventory.map(entry => entry.agentTool))].sort() };
    const inventoryTruncated = requestedProject ? brain.timeline({ projectId: requestedProject, limit: INVENTORY_LIMIT + 1 }).length > INVENTORY_LIMIT : brain.getStats().totalEntries > inventory.length;
    if (route === 'overview') {
      const scoped = inventory.filter(entry => !requestedProject || entry.projectId === requestedProject);
      const quality = { total: scoped.length, sourceBacked: 0, active: 0, contested: 0, archived: 0, superseded: 0, reviewed: 0 };
      for (const entry of scoped) {
        quality[memoryState(annotations, entry.projectId, entry.id)]++;
        if (sources(entry).length) quality.sourceBacked++;
        if (annotations.reviews[entry.id]?.projectId === entry.projectId) quality.reviewed++;
      }
      return send({ version: '7.29.0-rc.2', demo: dependencies.demo === true,
        projectKit: local ? { available: true, projectId: local.projectId, projectName: local.projectName, root: local.root, storagePath: local.storagePath } : { available: false },
        totals: { projects: projects.length, memories: local ? inventory.length : brain.getStats().totalEntries, agents: facets.agents.length },
        projects, ...localActivity(), storageHealth: brain.getStorageHealth(),
        features: settings.get().features, recentMemories: scoped.slice(0, 5).map(entry => summary(entry, annotations)), truncated: inventoryTruncated,
        quality, scope: { projectId: requestedProject ?? null, basis: 'recent-inventory' },
        inventoryLimit: INVENTORY_LIMIT });
    }
    const projectId = requestedProject;
    const category = query(qs, 'category');
    const agentTool = query(qs, 'agent') as AgentTool | undefined;
    const search = query(qs, 'q');
    let entries: Memory[] = search ? brain.recallScored({ projectId, category, agentTool, keywords: search.split(/\s+/), limit: INVENTORY_LIMIT })
      : inventory.filter(entry => (!projectId || entry.projectId === projectId) && (!category || entry.category === category) && (!agentTool || entry.agentTool === agentTool));
    const stateFilter = query(qs, 'state');
    if (stateFilter && stateFilter !== 'all') {
      if (!['active', 'archived', 'contested', 'superseded'].includes(stateFilter)) throw new TypeError('Unknown memory state.');
      entries = entries.filter(entry => memoryState(annotations, entry.projectId, entry.id) === stateFilter);
    }
    if (route === 'memories') {
      const limit = bounded(qs.get('limit'), 30, 100);
      const offset = bounded(qs.get('offset'), 0, INVENTORY_LIMIT, 0);
      return send({ items: entries.slice(offset, offset + limit).map(entry => summary(entry, annotations)), total: entries.length, facets, truncated: inventoryTruncated, inventoryLimit: INVENTORY_LIMIT });
    }
  const limit = bounded(qs.get('limit'), 100, 500);
    const nodes: Array<Record<string, unknown>> = [];
    const edges: Array<{ id?: string; source: string; target: string; kind: string; note?: string }> = [];
    const selectedId = query(qs, 'memory');
    const selected = selectedId ? brain.getEntry(selectedId) : undefined;
    const shown = entries.slice(0, limit);
    if (selected && (!projectId || selected.projectId === projectId) && !shown.some(entry => entry.id === selected.id)) {
      if (shown.length >= limit) shown.pop();
      shown.unshift(selected);
    }
    const usedProjects = new Set<string>();
    const usedAgents = new Set<string>();
    for (const entry of shown) {
      const projectNode = 'project:' + entry.projectId;
      const agentNode = 'agent:' + entry.agentTool;
      const memoryNode = 'memory:' + entry.id;
      if (!usedProjects.has(projectNode)) {
        usedProjects.add(projectNode);
        nodes.push({ id: projectNode, kind: 'project', label: entry.projectName || entry.projectId, project: entry.projectId });
      }
      if (!usedAgents.has(agentNode)) {
        usedAgents.add(agentNode);
        nodes.push({ id: agentNode, kind: 'agent', label: entry.agentTool });
      }
      const detail = summary(entry, annotations);
      nodes.push({ id: memoryNode, kind: 'memory', label: detail.title, project: entry.projectId, category: entry.category,
        memoryId: entry.id, effectiveState: detail.effectiveState, snippet: detail.snippet, source: detail.source, sources: detail.sources, agent: entry.agentTool, updatedAt: detail.updatedAt });
      edges.push({ source: projectNode, target: memoryNode, kind: 'belongs-to' }, { source: agentNode, target: memoryNode, kind: 'recorded-by' });
    }
    const shownById = new Map(shown.map(entry => [entry.id, entry.projectId]));
    for (const link of annotations.links) {
      if (shownById.get(link.fromId) !== link.projectId || shownById.get(link.toId) !== link.projectId) continue;
      edges.push({ id: link.id, source: 'memory:' + link.fromId, target: 'memory:' + link.toId, kind: link.type, note: link.note });
    }
    return send({ nodes, edges, truncated: entries.length > limit || inventoryTruncated, shownMemories: shown.length, totalMemories: entries.length, facets });
  } catch (error) {
    const code = (error as { code?: string }).code;
    send({ error: error instanceof Error ? error.message : String(error), ...(code ? { code } : {}) },
      Number.isInteger((error as {status?:number}).status) ? (error as {status:number}).status :
      code === 'FEATURE_SETTINGS_CONFLICT' || code === 'ANNOTATIONS_CONFLICT' || code?.includes('CONFLICT') || code?.includes('STALE') ? 409 : code === 'ANNOTATIONS_NOT_FOUND' ? 404 :
        code === 'FEATURE_SETTINGS_INVALID_PATCH' || code === 'ANNOTATIONS_INVALID_COMMAND' || code === 'ACTIVITY_JOURNAL_INVALID_EVENT' ||
          code === 'ACTIVITY_JOURNAL_INVALID_CURSOR' || error instanceof TypeError || error instanceof RangeError ? 400 : 500);
  }
}
