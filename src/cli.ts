#!/usr/bin/env node
import { parseArgs } from 'node:util';

// Keep stdio and prompt hooks independent of provider SDKs, the orchestrator and user profile loading.
// Only fast-path the documented local invocation shapes. Commander owns help and all other flags.
function localArgs(args: string[], names: string[], stdio = false) {
  const options: Record<string, { type: 'string' | 'boolean' }> =
    Object.fromEntries(names.map(name => [name, { type: 'string' as const }]));
  if (stdio) options.stdio = { type: 'boolean' };
  try {
    const { values, positionals } = parseArgs({ args, options, allowPositionals: true, strict: true });
    if (positionals.length > 1 || (stdio && values.stdio !== true)) return;
    const option = (key: string) => typeof values[key] === 'string' ? values[key] as string : undefined;
    return { directory: positionals[0] ?? process.cwd(), option };
  } catch { return; }
}

async function main([command, ...args]: string[]) {
  if ((command === '-V' || command === '--version') && !args.length) { console.log('7.31.0-rc.1'); return; }
  if (command === 'mcp' && args.includes('--stdio')) {
    const input = localArgs(args, ['client-id', 'project-id', 'db', 'settings'], true);
    if (input) {
      const { runMemoryMCPStdio } = await import('./brain/mcp-stdio.js');
      const { directory, option } = input;
      return runMemoryMCPStdio({ projectDir: directory, clientId: option('client-id'), projectId: option('project-id'),
        dbPath: option('db'), settingsPath: option('settings') });
    }
  }
  if (command === 'project' && ['handoff-check', 'rescue', 'rescue-hook', 'retry', 'checkpoint'].includes(args[0])) {
    const { Command } = await import('commander');
    const { registerHandoffCheck } = await import('./brain/handoff-check-cli.js');
    const project = new Command('shadow-brain project');
    const { registerRescue } = await import('./brain/rescue-cli.js');
    const { registerRetry } = await import('./brain/retry-cli.js');
    registerHandoffCheck(project);
    registerRescue(project);
    const { registerCheckpoint } = await import('./brain/checkpoint-cli.js');
    registerCheckpoint(project);
    registerRetry(project);
    await project.parseAsync(args, { from: 'user' });
    return;
  }
  if (command === 'project' && args[0] === 'relay-hook') {
    const input = localArgs(args.slice(1), ['target']);
    const host = input?.option('target');
    if (input && host) {
      const { runRelayHook } = await import('./brain/relay-hook.js');
      return runRelayHook(input.directory, host);
    }
  }
  if (command === 'project' && args[0] === 'config') {
    const input = localArgs(args.slice(1), ['target']);
    if (input) {
      const { projectStorage } = await import('./brain/project-memory.js');
      const { buildClientConfig } = await import('./brain/client-config.js');
      const store = projectStorage(input.directory);
      const recipe = buildClientConfig(input.option('target') ?? 'portable', store.root, { dbPath: store.storagePath, projectId: store.projectId });
      console.log(JSON.stringify(recipe, null, 2));
      return;
    }
  }
  if (command === 'project' && args[0] === 'workspace') {
    const input = localArgs(args.slice(1), ['port']);
    if (input) {
      const { runProjectWorkspace } = await import('./dashboard/project-workspace.js');
      return runProjectWorkspace(input.directory, Number(input.option('port') ?? 0));
    }
  }
  await import('./commands.js');
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Command failed.');
  process.exitCode = 1;
});
