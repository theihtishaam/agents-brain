import { adaptiveQueryKeywords } from './context-retrieval.js';
import type { SessionCheckpoint, SessionMessage, SessionRecord } from './project-session-contract.js';
import type { ProjectPolicy } from './project-policy.js';

export type RelayConfig = NonNullable<ProjectPolicy['relay']>;
export interface RelayItem {
  sessionId: string;
  revision: number;
  title: string;
  sourceTool: string;
  savedAt: string;
  summary: string;
  nextStep: string | null;
  decision?: string;
  evidence?: string;
  constraint?: string;
  prior?: { sessionId: string; checkpointId: string; sourceTool: string };
  source: { kind: 'checkpoint'; checkpointId: string; sha256: string } | { kind: 'note'; messageId: string };
}

// Full fields are for local rendering only. Neither the relay feed nor a serialized
// context pack should accidentally acquire the unabridged source as metadata.
export interface RelayFields {
  title: string;
  goal: string;
  summary: string;
  approach?: string;
  constraints: string[];
  decisions: string[];
  completed: string[];
  evidence: string[];
  nextSteps: string[];
}
const fields = new WeakMap<RelayItem, RelayFields>();
export const relayFields = (item: RelayItem) => fields.get(item);

const generic = new Set(('please resume continue latest current previous session task work project agent handoff checkpoint next step where left off my our ' +
  'fix implement update check change file files code review help finish start working again last more this that here now progress').split(' '));
const sensitive = /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|api[_ -]?key|access[_ -]?token|secret|authorization|token)["']?\s*[:=]\s*\S|bearer\s+\S+|(?:sk-|gh[pousr]_|github_pat_|npm_)[\w-]{12,}|:\/\/[^/\s]+:[^/\s]+@/iu;
const plain = (value: string, limit: number) => {
  const line = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return line.length <= limit ? line : Array.from(line).slice(0, limit - 1).join('') + '…';
};

// Project an existing record at read time. Never copy a chat into long-lived memory.
export function relayItem(row: SessionRecord, cp: SessionCheckpoint | undefined, message: SessionMessage | undefined,
  config: RelayConfig, now: number, inherited?: SessionCheckpoint): RelayItem | undefined {
  if (row.reportedStatus === 'completed' || row.native || row.sourceId || row.exactTranscript) return;
  const note = config.includeNotes && message?.role === 'note' && !message.source && !message.native &&
    (!cp || cp.recovery?.relayNoteId === message.id || (message.revision !== undefined ? message.revision > cp.revision : message.createdAt > cp.createdAt)) ? message : undefined;
  if (!note && cp?.recovery) return;
  const saved = note ?? cp;
  if (!saved) return;
  const age = now - Date.parse(saved.createdAt);
  if (!Number.isFinite(age) || age < 0 || age > config.days * 86400000) return;
  const summary = 'text' in saved ? saved.text : saved.summary;
  const prior = cp ?? inherited;
  const priorAge = prior ? now - Date.parse(prior.createdAt) : NaN;
  const base = priorAge >= 0 && priorAge <= config.days * 86400000 ? prior : undefined;
  // Scan full fields before clipping. An inherited checkpoint can carry unrelated private material.
  if ([row.title, row.goal, summary, saved.actor.tool, ...(base ?
    [base.summary, base.approach ?? '', ...base.nextSteps, ...base.decisions, ...base.completed,
      ...base.evidence, ...(base.constraints ?? [])] : [])].some(text => sensitive.test(text))) return;
  const common = { sessionId: row.id, revision: row.revision, title: plain(row.title, 120),
    sourceTool: plain(saved.actor.tool, 64), savedAt: saved.createdAt, summary: plain(summary, 340),
    ...(base?.decisions.length ? { decision: plain(base.decisions[base.decisions.length - 1], 160) } : {}),
    ...(base?.constraints?.length ? { constraint: plain(base.constraints.join(' / '), 240) } : {}),
    ...(base?.evidence.length ? { evidence: plain(base.evidence[0], 150) } : {}) };
  const item: RelayItem = 'text' in saved ? { ...common, nextStep: null,
    ...(base ? { prior: { sessionId: base.sessionId, checkpointId: base.id, sourceTool: plain(base.actor.tool, 64) } } : {}),
    source: { kind: 'note', messageId: saved.id } }
    : { ...common, nextStep: saved.nextSteps[0] ? plain(saved.nextSteps[0], 180) : null,
      source: { kind: 'checkpoint', checkpointId: saved.id, sha256: saved.sha256 } };
  fields.set(item, {
    title: row.title, goal: row.goal, summary, approach: base?.approach,
    constraints: base?.constraints ?? [], decisions: base?.decisions ?? [],
    completed: base?.completed ?? [], evidence: base?.evidence ?? [], nextSteps: 'text' in saved ? [] : saved.nextSteps,
  });
  return item;
}

export interface RelayCandidate { item: RelayItem; goal: string }
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\\/g, '/').replace(/^\.\//u, '').replace(/:\d+(?::\d+)?$/u, '');
// Preserve GitHub-style issue numbers, including short ones that ordinary keyword
// extraction drops. An unrelated file line or test count is not an issue match.
const hashIssues = (text: string) => text.match(/#[1-9]\d{0,11}(?![\p{L}\p{N}_])/gu) ?? [];
const isIssue = (term: string) => /^(?:#|[a-z][a-z0-9]{0,14}-)[1-9]\d{0,11}$/u.test(term);
export function relayQueryTerms(query: string) {
  const keywords = adaptiveQueryKeywords(query);
  const issues = new Set(hashIssues(query.slice(0, 4096)));
  if (!issues.size) return keywords;
  return [...issues, ...keywords.filter(term => !issues.has('#' + term))].slice(0, 16);
}

function termsOf(value: string) {
  const line = normalize(value);
  const all = new Set(line.match(/[\p{L}\p{N}]+/gu) ?? []);
  for (const issue of hashIssues(line)) all.add(issue);
  for (const word of adaptiveQueryKeywords(line)) all.add(normalize(word));
  for (const token of line.match(/[\p{L}\p{N}_.:/-]+/gu) ?? []) {
    const key = normalize(token.replace(/[.,:]+$/u, ''));
    all.add(key);
    if (key.includes('/')) all.add(key.slice(key.lastIndexOf('/') + 1));
  }
  return all;
}

/** Prefer exact code references and goal matches. Time only breaks ties within the same task. */
export function rankRelay(candidates: RelayCandidate[], keywords?: string[], retainSessions = false) {
  const terms = [...new Set((keywords ?? []).map(normalize).filter(word => word && !generic.has(word)))];
  const issues = terms.filter(isIssue);
  const ranked = candidates.flatMap(({ item, goal }) => {
    if (keywords && !terms.length) return [];
    if (!keywords) return [{ item, score: 0, goal: normalize(goal), hits: [] as string[] }];
    const title = termsOf(item.title + ' ' + goal);
    const details = termsOf([item.summary, item.decision, item.evidence, item.constraint, item.nextStep].join(' '));
    // Match an explicit reference even when it was not the first citation.
    // Do not let additional free text displace the existing task ranking.
    if (terms.some(term => term.includes('/'))) {
      for (const citation of fields.get(item)?.evidence ?? []) {
        const path = normalize(citation);
        if (path.includes('/') && terms.includes(path)) details.add(path);
      }
    }
    const hits = terms.filter(term => title.has(term) || details.has(term));
    if (issues.length && !hits.some(isIssue)) return [];
    const exact = hits.filter(term => isIssue(term) || /[./:_-]/u.test(term));
    if (terms.some(term => term.includes('/')) && !exact.some(term => term.includes('/'))) return [];
    if (exact.length === 0 && hits.length < Math.min(terms.length, Math.max(2, Math.ceil(terms.length / 2)))) return [];
    const score = hits.length * 2 + hits.filter(term => title.has(term)).length + exact.length * 5;
    return [{ item, score, goal: normalize(goal), hits }];
  }).sort((a, b) => b.score - a.score || b.item.savedAt.localeCompare(a.item.savedAt) || a.item.sessionId.localeCompare(b.item.sessionId));
  const seen = new Set<string>();
  const distinct = retainSessions ? ranked : ranked.filter(({ item, goal }) => {
    const key = JSON.stringify([goal, item.title, item.summary, item.nextStep, item.decision, item.constraint, item.evidence]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const ambiguous = !!keywords && distinct.length > 1 && distinct[0].score === distinct[1].score &&
    distinct.some(entry => entry.score === distinct[0].score && (retainSessions || entry.goal !== distinct[0].goal));
  return { ambiguous, items: distinct.map(({ item, hits }) => {
    const result = { ...item, matches: hits };
    const source = fields.get(item);
    if (source) fields.set(result, source);
    return result;
  }) };
}
