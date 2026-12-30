import * as http from 'node:http';
import { GlobalBrain } from '../brain/global-brain.js';
import { projectStorage } from '../brain/project-memory.js';
import { FeatureSettingsStore } from '../brain/feature-settings.js';
import { memoryAnnotationsFor } from '../brain/memory-annotations.js';
import { ActivityJournal } from '../brain/activity-journal.js';
import { handleWorkspaceRequest } from './workspace-api.js';
import { WORKSPACE_HTML } from './workspace-html.js';
import { LIVE_WORKSPACE_HTML } from './live-workspace-html.js';
import { BRAIN_HUB_HTML } from './brain-hub-html.js';
import { WorkspaceRuntime } from './workspace-status.js';
import { ProjectHubService } from '../brain/project-hub.js';
import { ProjectLiveStream } from './project-live-stream.js';
import { WorkspaceConnectionsApi } from './workspace-connections-api.js';
import { ProjectFileExplorer } from './project-file-explorer.js';
import { closeNativeCodex } from './native-codex-api.js';
import { ProjectPortalPool } from './project-portal-pool.js';
import { WorkspaceDirectory } from '../brain/workspace-directory.js';

/** Persistent, provider-free project portal. Closing never deletes project files. */
export async function startProjectWorkspace(directory: string, options: { port?: number } = {}) {
  const family: ProjectPortalPool = new ProjectPortalPool(root => startScopedWorkspace(root, {}, family));
  const owner = await startScopedWorkspace(directory, options, family);
  family.bindOwner(owner.projectId, owner.url);
  return { ...owner, close: async () => { await family.close(); await owner.close(); } };
}

async function startScopedWorkspace(directory: string, options: { port?: number }, family: ProjectPortalPool) {
  const port = options.port ?? 0;
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new TypeError('Project port must be an integer from 0 to 65535.');
  const store = projectStorage(directory);
  const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  const journal = new ActivityJournal({ filePath: store.journalPath });
  const annotations = memoryAnnotationsFor(brain);
  const requests = new Set<Promise<void>>();
  const runtime = new WorkspaceRuntime('project', { id: store.projectId, name: store.projectName, root: store.root });
  const live = new ProjectLiveStream(store.root, runtime.serverInstanceId, settings);
  const files = new ProjectFileExplorer(store.root);
  const connections = new WorkspaceConnectionsApi(store.root, store.projectId, () => settings.get().features.activityRecording);
  let hub: ProjectHubService | undefined;
  const prepareStorage = async (): Promise<string | null> => {
    try {
      await brain.init();
      brain.refresh();
      if (brain.getStorageHealth().lastError) return 'Project memory could not be read. Repair the project store, then retry.';
      hub ??= new ProjectHubService(store.root, brain);
      hub.checkStorage();
      return null;
    } catch { return 'Project storage could not be opened. Check its files and permissions, then retry.'; }
  };
  let listener: http.Server | undefined;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    connections.close();
    live.close();
    closeNativeCodex(store.root);
    if (listener?.listening) {
      listener.closeAllConnections();
      await new Promise<void>((resolve, reject) => listener!.close(error => error ? reject(error) : resolve()));
    }
    await Promise.allSettled([...requests]);
    hub?.close();
    await brain.shutdown();
  })();
  try {
    await prepareStorage();
    listener = http.createServer((req, res) => {
      const actualPort = (listener!.address() as { port: number }).port;
      if (!['127.0.0.1:' + actualPort, 'localhost:' + actualPort].includes(req.headers.host ?? '')) {
        res.writeHead(403); res.end('Unsupported host.'); return;
      }
      family.touch(store.projectId);
      if (req.url?.startsWith('/api/workspace/')) {
        let url: URL;
        try { url = new URL(req.url, 'http://localhost'); }
        catch { res.writeHead(400); res.end('Invalid request URL.'); return; }
        if (ProjectLiveStream.route(url.pathname)) { live.handle(req, res, url); return; }
        const task = handleWorkspaceRequest(req, res, { brain, settings, annotations, journal, projectDir: store.root, localProject: true,
          runtime, files, connections, openRegisteredProject: input => family.open(input), get hub() { return hub; }, prepareStorage });
        requests.add(task); void task.finally(() => requests.delete(task)); return;
      }
      if (req.method !== 'GET') { res.writeHead(405); res.end('Method not allowed.'); return; }
      let pathname: string;
      try { pathname = new URL(req.url ?? '/', 'http://localhost').pathname; }
      catch { res.writeHead(400); res.end('Invalid request URL.'); return; }
      if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      const html = pathname === '/' || pathname === '/hub' ? BRAIN_HUB_HTML : pathname === '/workspace' || pathname === '/memory-workspace' ? WORKSPACE_HTML : pathname === '/live' ? LIVE_WORKSPACE_HTML : null;
      if (!html) { res.writeHead(404); res.end('This project portal serves /hub, /workspace and /live.'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(html.replace('<html ', '<html data-project-local="true" '));
    });
    await new Promise<void>((resolve, reject) => {
      listener!.once('error', reject);
      listener!.listen(port, '127.0.0.1', () => { listener!.off('error', reject); resolve(); });
    });
    await new WorkspaceDirectory().register(store.root, 'portal').catch(() => { /* Directory bookkeeping never blocks a project portal. */ });
    connections.start();
    return { ...store, url: 'http://127.0.0.1:' + (listener.address() as { port: number }).port, close };
  } catch (error) { await close(); throw error; }
}

export async function runProjectWorkspace(directory: string, port: number) {
  const workspace = await startProjectWorkspace(directory, { port });
  console.log('Agent Shadow Brain 7.31.0-rc.1 · PROJECT WORKSPACE');
  console.log('Project: ' + workspace.root);
  console.log('Memory: ' + workspace.storagePath);
  console.log('Brain Hub: ' + workspace.url + '/hub');
  console.log('Memory workspace: ' + workspace.url + '/workspace');
  console.log('Live view: ' + workspace.url + '/live');
  console.log('Restart from this project: shadow-brain project workspace . --port ' + new URL(workspace.url).port);
  console.log('Knowledge and skills stay in this project. Press Ctrl+C to stop; saved files are retained.');
  const stop = () => { void workspace.close().then(() => process.exit(0), () => { console.error('Project shutdown failed; saved files were retained.'); process.exit(1); }); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}
