import { z } from 'zod';
import type { GlobalBrain } from './global-brain.js';
import type { MemoryAnnotationSnapshot } from './memory-annotations.js';
import type { AdaptiveCandidate } from './context-retrieval.js';

export const receiver = z.string().regex(/^[a-z0-9][a-z0-9_. -]{0,63}$/u).refine(x => x.trim() === x);
const agentRule = z.strictObject({
  tool: receiver,
  tokens: z.number().int().min(200).max(12000),
  entries: z.number().int().min(1).max(30),
  handoffs: z.boolean(),
});
export const recallRules = z.strictObject({
  ageDays: z.number().int().min(0).max(3650),
  importance: z.number().int().min(0).max(100),
  sources: z.boolean(),
  conflicts: z.boolean(),
  diversify: z.boolean(),
  tests: z.boolean().optional(),
  agents: z.array(agentRule).max(64).refine(rows => new Set(rows.map(a => a.tool)).size === rows.length),
});
export type RecallRules = z.infer<typeof recallRules>;
export function limitsFor(rules: RecallRules | undefined, context: { maxTokens: number; maxEntries: number }, tool?: string) {
  const agent = rules?.agents.find(row => row.tool === tool?.trim().toLowerCase());
  return {
    maxTokens: Math.min(context.maxTokens, agent?.tokens ?? context.maxTokens),
    maxEntries: Math.min(context.maxEntries, agent?.entries ?? context.maxEntries),
    handoffs: agent?.handoffs ?? true,
  };
}

// Start with records the requesting project is allowed to use. Never return the
// text, identifiers or sources of private rows in the diagnostics.
export function screenMemories(brain: GlobalBrain, projectId: string, hidden: ReadonlySet<string>,
  annotations: MemoryAnnotationSnapshot | undefined, rules: RecallRules, now = Date.now()) {
  const blocked = new Set(hidden);
  const counts = { inspected: 0, eligible: 0, conflicts: 0, age: 0, source: 0, importance: 0 };
  const inactive = new Set<string>();
  const conflicts = new Set<string>();
  const pairs: [string, string][] = [];
  for (const [id, review] of Object.entries(annotations?.reviews ?? {})) {
    if (review.projectId === projectId && review.state !== 'active') inactive.add(id);
  }
  const links = annotations?.links.filter(row => row.projectId === projectId) ?? [];
  for (const link of links) if (link.type === 'supersedes') inactive.add(link.toId);
  if (rules.conflicts) for (const link of links) {
    if (link.type !== 'contradicts') continue;
    const bothActive = [link.fromId, link.toId].every(id => !inactive.has(id) && !hidden.has(id) &&
      brain.getEntry(id)?.projectId === projectId);
    if (bothActive) {
      conflicts.add(link.fromId);
      conflicts.add(link.toId);
      if (pairs.length < 5) pairs.push([link.fromId, link.toId]);
    }
  }
  for (const row of brain.contextEntries({ projectId, excludeIds: hidden })) {
    if (row.projectId !== projectId || hidden.has(row.id) || inactive.has(row.id)) continue;
    counts.inspected++;
    // Only the first failed test is counted so the totals are additive.
    if (conflicts.has(row.id)) counts.conflicts++;
    else if (rules.ageDays && (!Number.isFinite(row.createdAt) || row.createdAt <= 0 || row.createdAt > now ||
      now - row.createdAt > rules.ageDays * 86_400_000)) counts.age++;
    else if (rules.sources && !row.sources.some(source => source.trim())) counts.source++;
    else if (rules.importance && (!Number.isFinite(row.importance) || row.importance < rules.importance / 100)) counts.importance++;
    else { counts.eligible++; continue; }
    blocked.add(row.id);
  }
  return { blocked, counts, pairs };
}

// Keep the strongest direct result. Among roughly equal matches, prefer a
// different source and different language. No unrelated matches are introduced.
export function diversifyMatches(ranked: AdaptiveCandidate[], limit: number) {
  const pool = ranked.slice(0, limit);
  const first = pool.shift();
  if (!first) return [];
  const selected = [first];
  const tokens = (c: AdaptiveCandidate) => new Set(c.memory.content.slice(0, 1200).normalize('NFKC')
    .toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []);
  const words = new Map(ranked.slice(0, limit).map(c => [c, tokens(c)]));
  const files = new Map(ranked.slice(0, limit).map(c => [c, new Set(c.sources.map(ref =>
    ref.source.replace(/\\/g, '/').replace(/:\d+(?::\d+)?$/, '')))]));
  const penalties = new Map<AdaptiveCandidate, number>();
  while (pool.length) {
    const prior = selected[selected.length - 1];
    const prev = words.get(prior)!;
    let best = 0, high = -Infinity;
    for (const [i, candidate] of pool.entries()) {
      const bag = words.get(candidate)!;
      let overlap = 0;
      for (const word of bag) if (prev.has(word)) overlap++;
      const similarity = overlap / Math.max(1, bag.size + prev.size - overlap);
      const sameFile = [...files.get(candidate)!].some(file => files.get(prior)!.has(file));
      const penalty = Math.max(penalties.get(candidate) ?? 0, similarity * 0.34 + (sameFile ? 0.12 : 0));
      penalties.set(candidate, penalty);
      const value = candidate.score - Math.abs(candidate.score) * penalty;
      if (value > high) { high = value; best = i; }
    }
    const candidate = pool.splice(best, 1)[0];
    const penalty = penalties.get(candidate)!;
    if (penalty) candidate.signals = [...candidate.signals, { label: 'Diversity penalty (%)', value: -Math.round(penalty * 100) }];
    selected.push(candidate);
  }
  return selected;
}
