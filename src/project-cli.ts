import { registerRescue } from './brain/rescue-cli.js';
import { registerCheckpoint } from './brain/checkpoint-cli.js';
import { registerRetry } from './brain/retry-cli.js';
import { Command } from 'commander';
import { inspectProject, planProjectSkill, applyProjectSkill } from './brain/project-kit.js';
import { GlobalBrain } from './brain/global-brain.js';
import { projectStorage, addProjectKnowledge } from './brain/project-memory.js';
import { buildClientConfig } from './brain/client-config.js';
import { ProjectFeedbackStore, type ProjectFeedbackCommand } from './brain/project-feedback.js';
import { registerHandoffCheck } from './brain/handoff-check-cli.js';

export function registerProjectCommands(program: Command): void {
  const project = program.command('project').description('Workspace-local knowledge, observed project context, and tailored skills');
  registerHandoffCheck(project);
  registerRescue(project);
  registerRetry(project);
  registerCheckpoint(project);
  project.command('relay-hook').argument('[directory]', 'Trusted project root', process.cwd())
    .requiredOption('--target <client>', 'codex or claude-code')
    .description('Read a UserPromptSubmit event from stdin and return matching shared progress without storing the prompt')
    .action(async (directory, options) => {
      const { runRelayHook } = await import('./brain/relay-hook.js');
      await runRelayHook(directory, options.target);
    });
  project.command('register').argument('<directory>', 'Existing project directory')
    .option('--name <name>', 'Display name in the local workspace directory')
    .description('List this project in the local dashboard without importing its memory or changing its files')
    .action(async (directory, options) => {
      const { WorkspaceDirectory, verifiedWorkspaceRoot } = await import('./brain/workspace-directory.js');
      const index = new WorkspaceDirectory();
      const root = verifiedWorkspaceRoot(directory);
      const result = await index.register(root, 'operator', { projectName: options.name, reenable: true, expectedRevision: index.list().revision });
      const entry = result.projects.find(item => item.projectId === GlobalBrain.projectIdFor(root));
      console.log(JSON.stringify({ projectId: entry?.projectId, projectName: entry?.projectName, registered: !!entry }, null, 2));
    });
  project.command('inspect').argument('[directory]', 'Existing project directory', process.cwd())
    .description('Inspect bounded manifest and tree evidence without executing scripts or reading private configuration')
    .action(directory => console.log(JSON.stringify(inspectProject(directory), null, 2)));
  project.command('workspace').argument('[directory]', 'Existing project directory', process.cwd())
    .option('--port <number>', 'Loopback port; 0 selects an available port', '0')
    .description('Open the persistent local project portal without providers or a global memory store')
    .action(async (directory, opts) => {
      const { runProjectWorkspace } = await import('./dashboard/project-workspace.js');
      await runProjectWorkspace(directory, Number(opts.port));
    });
  project.command('knowledge').argument('[directory]', 'Existing project directory', process.cwd())
    .requiredOption('--title <text>', 'Short title for this user-supplied knowledge')
    .requiredOption('--content <text>', 'Explicit knowledge, at most 8000 characters')
    .option('--category <name>', 'Category; defaults to knowledge')
    .option('--source <reference>', 'Optional source label; never fetched')
    .description('Commit explicit knowledge to this project only')
    .action(async (directory, opts) => {
      const store = projectStorage(directory);
      const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
      try { console.log(JSON.stringify(await addProjectKnowledge(store.root, brain, {
        title: opts.title, content: opts.content, ...(opts.category ? { category: opts.category } : {}), ...(opts.source ? { source: opts.source } : {}),
      }), null, 2)); } finally { await brain.shutdown(); }
    });
  project.command('skill').argument('[directory]', 'Existing project directory', process.cwd())
    .requiredOption('--requirement <text>', 'The project-specific task and acceptance requirements')
    .option('--target <client>', 'codex, claude-code, opencode, deepseek-harness, or portable', 'portable')
    .option('--name <slug>', 'Optional stable skill name')
    .option('--knowledge <text>', 'Explicit task-specific guidance to include')
    .option('--apply', 'Apply a previously previewed plan with its exact hash')
    .option('--expected-plan-hash <hash>', 'Hash from the preview; required with --apply')
    .description('Preview a tailored project skill; write only with --apply and the current preview hash')
    .action(async (directory, opts) => {
      const params = { requirement: opts.requirement, target: opts.target, ...(opts.name ? { name: opts.name } : {}), ...(opts.knowledge ? { knowledge: opts.knowledge } : {}) };
      console.log(JSON.stringify(opts.apply ? await applyProjectSkill(directory, params, opts.expectedPlanHash) : planProjectSkill(directory, params), null, 2));
    });
  project.command('config').argument('[directory]', 'Existing project directory', process.cwd())
    .option('--target <client>', 'Native MCP recipe target', 'portable')
    .description('Print an MCP recipe pinned to this project and its local knowledge store')
    .action((directory, opts) => {
      const store = projectStorage(directory);
      console.log(JSON.stringify(buildClientConfig(opts.target, store.root, { dbPath: store.storagePath, projectId: store.projectId }), null, 2));
    });
  const feedback = project.command('feedback').description('Review and control task-relevant learning from reported memory outcomes');
  const useFeedback = async (directory: string, command?: ProjectFeedbackCommand, revision?: string) => {
    const store = projectStorage(directory);
    const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
    try {
      const feedbackStore = new ProjectFeedbackStore(store.root, brain);
      if (!command) return console.log(JSON.stringify(feedbackStore.get(), null, 2));
      await brain.init(); brain.refresh();
      if (brain.getStorageHealth().lastError) throw new Error('Project memory could not be read.');
      console.log(JSON.stringify(await feedbackStore.update(command, revision === undefined ? feedbackStore.get().revision : Number(revision), 'user'), null, 2));
    } finally { await brain.shutdown(); }
  };
  feedback.command('list').argument('[directory]', 'Project directory', process.cwd()).action(directory => useFeedback(directory));
  feedback.command('record').argument('[directory]', 'Project directory', process.cwd())
    .requiredOption('--memory <id>', 'Saved memory ID').requiredOption('--task <text>', 'The task where the memory was used')
    .requiredOption('--rating <value>', 'useful, not-useful, or incorrect').requiredOption('--reason <text>', 'Observed outcome; no invented successful checks')
    .option('--evidence <reference>', 'Optional recorded evidence reference; not fetched').option('--revision <number>', 'Reject if the feedback revision has changed')
    .action((directory, opts) => useFeedback(directory, { kind: 'upsert', memoryId: opts.memory, task: opts.task,
      rating: opts.rating, reason: opts.reason, ...(opts.evidence ? { evidence: [opts.evidence] } : {}) }, opts.revision));
  feedback.command('remove').argument('<id>', 'Feedback record ID').option('--project <directory>', 'Project directory', process.cwd())
    .option('--revision <number>', 'Reject if the feedback revision has changed').action((id, opts) => useFeedback(opts.project, { kind: 'remove', id }, opts.revision));
  feedback.command('set').argument('<state>', 'on or off').option('--project <directory>', 'Project directory', process.cwd())
    .option('--revision <number>', 'Reject if the feedback revision has changed').action((state, opts) => {
      if (!['on', 'off'].includes(state)) throw new TypeError('Choose on or off.');
      return useFeedback(opts.project, { kind: 'toggle', enabled: state === 'on' }, opts.revision);
    });
}
