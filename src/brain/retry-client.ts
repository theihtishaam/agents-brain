import { reportedHost } from './host-discovery.js';
import { toolParticipates, type ProjectPolicy } from './project-policy.js';
import { limitsFor, receiver } from './recall-controls.js';

// These are additional policy spellings, never a list of authorized clients.
// A project can use a new host without changing discovery or installing a recipe.
const aliases = [
  ['cursor', 'cursor-ide', 'cursor-agent', 'cursor-cli'],
  ['gemini-cli', 'gemini', 'google-gemini-cli'],
  ['windsurf', 'windsurf-ide', 'windsurf-editor'],
  ['roo-code', 'roo', 'roocode', 'roo-cline', 'rooveterinaryinc-roo-cline'],
  ['kilo-code', 'kilo', 'kilocode'],
  ['vscode', 'vs-code', 'visual-studio-code', 'copilot'],
  ['openclaw', 'open-claw'], ['opencode', 'open-code'], ['deepseek-harness', 'deep-seek'],
];

export function retryClientLabels(name: string): string[] {
  if (typeof name !== 'string' || !/^[\x20-\x7e]{1,96}$/u.test(name)) return [];
  const raw = name.trim().toLowerCase();
  // Allow scoped package names as well as display names. Reject unbounded,
  // anonymous and wildcard labels instead of assigning a default receiver.
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._ -]*$/u.test(raw)) return [];
  const slug = raw.replace(/^@/, '').replace(/[._ /-]+/gu, '-').replace(/-$/, '');
  if (!receiver.safeParse(slug).success || /^(?:anonymous|unknown|mcp-client|mcp|client)$/u.test(slug)) return [];
  const labels = new Set([slug]);
  if (receiver.safeParse(raw).success) labels.add(raw);
  for (const value of [raw, slug]) {
    const host = reportedHost(value);
    if (host) labels.add(host);
  }
  for (const group of aliases) if (group.includes(slug)) labels.add(group[0]);
  return [...labels];
}

// Keep already valid author IDs unchanged in existing logs. Human-readable
// names become the same bounded slug used when matching a reader's policy.
export function retryAgentSlug(name: string): string {
  const [slug] = retryClientLabels(name);
  if (!slug) throw new TypeError('Use a named agent such as "Gemini CLI" or a short agent slug.');
  return /^[a-z0-9][a-z0-9_-]{0,63}$/u.test(name) ? name : slug;
}

// A scoped client can have its own policy slug while the session recorder
// also attributes it to the generic host. Apply both sets of restrictions.
export function retryReaderLabels(name: string, configured?: string): string[] {
  const labels = retryClientLabels(name);
  if (!labels.length) return [];
  if (configured) labels.push(...retryClientLabels(configured));
  const raw = name.trim().toLowerCase();
  const session = configured ?? reportedHost(raw) ?? (receiver.safeParse(raw).success ? raw : 'mcp-client');
  return [...new Set([...labels, session.toLowerCase()])];
}

// Apply restrictions in both directions. A rule on "Gemini CLI" also
// covers "gemini-cli" and vice versa, including an observation's author.
export function retryPermissions(policy: ProjectPolicy, blocked: ReadonlySet<string>) {
  const controlled = new Set([...policy.tools, ...(policy.recall?.agents ?? [])].map(row => row.tool));
  const rules = [...controlled].map(tool => ({ tool, labels: retryClientLabels(tool) }));
  return (labels: string[]) => {
    if (!labels.length) return;
    const names = new Set(labels);
    for (const rule of rules) if (rule.labels.some(label => labels.includes(label))) names.add(rule.tool);
    let { maxEntries, maxTokens } = policy.context;
    for (const name of names) {
      const limit = limitsFor(policy.recall, policy.context, name);
      if (!toolParticipates(policy, name) || blocked.has(name) || !limit.handoffs) return;
      maxEntries = Math.min(maxEntries, limit.maxEntries);
      maxTokens = Math.min(maxTokens, limit.maxTokens);
    }
    return { maxEntries, maxTokens };
  };
}
