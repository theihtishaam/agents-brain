import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { projectRoot, projectLocalPath, ensureProjectDirectory, readProjectFile, skipProjectTreeName } from './project-kit-paths.js';
import { retryAgentSlug } from './retry-client.js';

const folder = '.shadow-brain/checkpoints';
const database = folder + '/memory-v1.sqlite';
const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u);
const line = z.string().trim().min(1).max(320).refine(s => !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(s));
const labels = z.array(line).max(8);
const file = z.strictObject({ path: z.string().min(1).max(240), hash: z.string().regex(/^[0-9a-f]{64}$/u) });
const checkpoint = z.strictObject({
  agent: slug, at: z.iso.datetime(), next: line, rules: labels, notes: labels,
  files: z.array(file).min(1).max(16), shared: z.boolean(),
});
export type Checkpoint = z.infer<typeof checkpoint>;
export type Scope = { task: string; session: string };
export type Saved = Checkpoint & { id: number; citation: string; ignored: boolean };
type PinEdits = { pins?: string[]; replacePins?: string[]; dropPins?: string[] };
export type Change = ({ action: 'save'; agent: string; next: string; rules: string[]; notes: string[]; watch: string[]; share: boolean } & PinEdits) |
  { action: 'restore' | 'ignore' | 'include'; id: number };
export type Reader = (agent: string, timestamp: string) => boolean;
type Row = Record<string, unknown>;

function scopeKey({ task, session }: Scope) {
  if (!slug.safeParse(task).success || !slug.safeParse(session).success)
    throw new Error('Choose lowercase task and session labels of 1 to 64 letters, digits, hyphens or underscores.');
  return task + '/' + session;
}

function checkedPaths(paths: string[]) {
  const safe = paths.map(p => p.replaceAll('\\', '/'));
  if (safe.length < 1 || safe.length > 16 || new Set(safe.map(p => p.toLowerCase())).size !== safe.length ||
      safe.some(p => p.length > 240 || p.split('/').some(part => !part || skipProjectTreeName(part) ||
        /[\p{Cc}\p{Cf}]|^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)|(^|[_.-])(secrets?|credentials?|private[-_]?key)([_.-]|$)|\.(pfx|pem|key|p12|kdbx)$/iu.test(part))))
    throw new Error('Choose 1 to 16 distinct ordinary project files, excluding hidden and sensitive paths.');
  return safe;
}

function fingerprints(root: string, paths: string[]) {
  let left = 16 * 1024 * 1024;
  return checkedPaths(paths).map(path => {
    const bytes = readProjectFile(root, path, Math.min(left, 4 * 1024 * 1024));
    if (!bytes) return { path, hash: '' };
    left -= bytes.length;
    return { path, hash: sha(bytes) };
  });
}

export function drift(root: string, row: Checkpoint): string[] {
  return fingerprints(root, row.files.map(x => x.path))
    .filter(({ hash }, i) => hash !== row.files[i].hash).map(({ path }) => path);
}

function decode(row: Row): Saved {
  const v = checkpoint.safeParse(JSON.parse(String(row.body)));
  if (!v.success || !Number.isSafeInteger(row.id) || Number(row.id) < 1 ||
      !/^[a-f0-9]{16}$/u.test(String(row.citation)) || ![0, 1].includes(Number(row.ignored)))
    throw new Error('Invalid checkpoint record.');
  checkedPaths(v.data.files.map(x => x.path));
  return { ...v.data, id: Number(row.id), citation: String(row.citation), ignored: !!row.ignored };
}

const ddl = [
  'CREATE TABLE identity (root TEXT NOT NULL)',
  'CREATE TABLE streams (key TEXT PRIMARY KEY, revision INTEGER NOT NULL, latest INTEGER NOT NULL, selected INTEGER NOT NULL)',
  'CREATE TABLE cards (stream TEXT NOT NULL, id INTEGER NOT NULL, citation TEXT UNIQUE NOT NULL, body TEXT NOT NULL,' +
    ' ignored INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(stream, id))',
  'CREATE VIRTUAL TABLE terms USING fts5(scope, notes, tokenize="unicode61 remove_diacritics 2")',
];

// Only a writer may initialize a store. Serialize edits before checking the caller's revision.
function open<T>(directory: string, write: boolean, run: (db: DatabaseSync, root: string) => T): T | undefined {
  const root = projectRoot(directory);
  if (write) {
    ensureProjectDirectory(root, folder);
    const keepLocal = projectLocalPath(root, folder + '/.gitignore');
    try { writeFileSync(keepLocal, '*\n', { flag: 'wx', mode: 0o600 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    const policy = readProjectFile(root, folder + '/.gitignore', 1024);
    if (policy?.toString('utf8').trim() !== '*') {
      throw new Error('Protect the local checkpoints directory with a .gitignore containing only * before saving.');
    }
  }
  const fileName = projectLocalPath(root, database);
  if (!lstatSync(fileName, { throwIfNoEntry: false })) {
    if (!write) return;
    try { writeFileSync(fileName, '', { mode: 0o600, flag: 'wx' }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const path = projectLocalPath(root, database + suffix);
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Expected a regular local checkpoint database.');
    if (info && process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077))) {
      throw new Error('Use an owner-only checkpoint database and journal files.');
    }
  }
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite') | undefined;
  if (!sqlite) throw new Error('Checkpoints need Node.js with built-in SQLite and FTS5.');
  const db = new sqlite.DatabaseSync(fileName, { readOnly: !write, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; PRAGMA temp_store=MEMORY;');
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    if (write && !db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()) {
      for (const sql of ddl) db.exec(sql);
      db.prepare('INSERT INTO identity VALUES (?)').run(sha(root));
    }
    if (db.prepare('SELECT root FROM identity').get()?.root !== sha(root)) throw new Error('The checkpoint database belongs to a different project.');
    const value = run(db, root);
    db.exec('COMMIT');
    return value;
  } finally {
    db.close(); // SQLite rolls back an interrupted transaction.
  }
}

function stream(db: DatabaseSync, key: string) {
  const s = db.prepare('SELECT * FROM streams WHERE key=?').get(key);
  return { revision: Number(s?.revision ?? 0), latest: Number(s?.latest ?? 0), selected: Number(s?.selected ?? 0) };
}
function get(db: DatabaseSync, key: string, id: number) {
  const row = db.prepare('SELECT * FROM cards WHERE stream=? AND id=?').get(key, id);
  return row ? decode(row) : undefined;
}

// A pin belongs to the stream, not to the selected version. Its value never enters
// a historical card or the text index. Its evidence and permissions stay with its source.
const pinValue = z.string().max(160).regex(/^[^\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]+$/u).trim().min(1);
const ledger = z.array(z.strictObject({
  key: slug, value: pinValue, id: z.number().int().positive(), citation: z.string().regex(/^[a-f0-9]{16}$/u),
})).max(8);
type Pin = z.infer<typeof ledger>[number];

function readPins(db: DatabaseSync, stream: string): Pin[] {
  // Legacy databases remain readable without taking a write lock or migrating on recall.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='checkpoint_pins'").get()) return [];
  const row = db.prepare('SELECT body FROM checkpoint_pins WHERE stream=?').get(stream);
  if (!row) return [];
  try {
    const pins = ledger.parse(JSON.parse(String(row.body)));
    if (new Set(pins.map(p => p.key)).size === pins.length) return pins;
  } catch { /* Never echo stored values if the ledger is malformed. */ }
  throw new Error('Invalid checkpoint pin ledger.');
}

function updatePins(db: DatabaseSync, stream: string, id: number, citation: string, edits: PinEdits) {
  const current = new Map(readPins(db, stream).map(pin => [pin.key, pin]));
  const touched = new Set<string>();
  for (const kind of ['pins', 'replacePins', 'dropPins'] as const) {
    const entries = edits[kind] ?? [];
    if (!Array.isArray(entries) || entries.length > 8) throw new Error('Use at most eight pins per task and session.');
    for (const entry of entries) {
      const split = typeof entry === 'string' ? entry.indexOf('=') : -1;
      const key = kind === 'dropPins' ? entry : split > 0 ? entry.slice(0, split) : '';
      if (!slug.safeParse(key).success) throw new Error('Use a lowercase pin key of 1 to 64 letters, digits, hyphens or underscores.');
      if (touched.has(key)) throw new Error('Change each pin key only once per save.');
      touched.add(key);
      if (kind === 'pins' && current.has(key)) throw new Error('Pin exists. Use --replace-pin to revise it or omit it to inherit.');
      if (kind !== 'pins' && !current.has(key)) throw new Error('Unknown pin in this task and session. Inspect --pins.');
      if (kind === 'dropPins') {
        current.delete(key);
      } else {
        const value = pinValue.safeParse(entry.slice(split + 1));
        if (!value.success) throw new Error('Use key=value with a single line of 1 to 160 characters.');
        current.set(key, { key, value: value.data, id, citation });
      }
    }
  }
  if (!touched.size) return;
  if (current.size > 8) throw new Error('Use at most eight pins per task and session.');
  db.exec('CREATE TABLE IF NOT EXISTS checkpoint_pins (stream TEXT PRIMARY KEY, body TEXT NOT NULL)');
  db.prepare('INSERT INTO checkpoint_pins(stream, body) VALUES (?, ?) ON CONFLICT(stream) DO UPDATE SET body=excluded.body')
    .run(stream, JSON.stringify([...current.values()]));
}

function pinSources(db: DatabaseSync, key: string, selected?: Saved) {
  const sources = new Map<number, Saved>();
  if (selected) sources.set(selected.id, selected);
  const pins = readPins(db, key).map(pin => {
    const source = sources.get(pin.id) ?? get(db, key, pin.id);
    if (!source || source.citation !== pin.citation) throw new Error('Invalid checkpoint pin source.');
    sources.set(source.id, source);
    return { ...pin, source };
  });
  return { pins, sources };
}

export function inspectPins(root: string, scope: Scope) {
  const key = scopeKey(scope);
  return open(root, false, (db, base) => {
    const { pins, sources } = pinSources(db, key);
    const changes = new Map([...sources].map(([id, card]) => [id, drift(base, card)]));
    return { ...scope, ...stream(db, key), pins: pins.map(({ key, value, id, citation, source }) => {
      const changed = changes.get(id)!;
      const status = source.ignored ? 'ignored' : changed.length ? 'stale' : 'current';
      return { key, ...(!source.ignored && { value }), id, citation, agent: source.agent, at: source.at,
        shared: source.shared, status, files: source.files.map(f => f.path), changed };
    }) };
  }) ?? { ...scope, revision: 0, latest: 0, selected: 0, pins: [] };
}

export function changeCheckpoint(root: string, scope: Scope, expected: number, change: Change) {
  const key = scopeKey(scope);
  if (!Number.isSafeInteger(expected) || expected < 0) throw new Error('Supply the current nonnegative revision via --expect.');
  const draft = change.action === 'save' ? {
    agent: retryAgentSlug(change.agent), at: new Date().toISOString(), next: change.next, rules: change.rules, notes: change.notes,
    shared: change.share, files: fingerprints(projectRoot(root), change.watch),
  } : undefined;
  if (draft && !checkpoint.safeParse(draft).success)
    throw new Error('Check the watched files. Use one next action and up to eight notes and rules, each 1 to 320 characters on one line.');
  return open(root, true, (db, base) => {
    const state = stream(db, key);
    if (state.revision !== expected) throw new Error('Checkpoint history changed. Inspect --history and retry with --expect ' + state.revision + '.');
    if (change.action === 'save') {
      const body = checkpoint.parse(draft);
      if (drift(base, body).length) throw new Error('Watched files changed. Save a fresh checkpoint.');
      state.selected = ++state.latest;
      const citation = randomUUID().replaceAll('-', '').slice(0, 16);
      updatePins(db, key, state.latest, citation, change);
      const inserted = db.prepare('INSERT INTO cards(stream, id, citation, body) VALUES (?, ?, ?, ?)')
        .run(key, state.latest, citation, JSON.stringify(body));
      db.prepare('INSERT INTO terms(rowid, scope, notes) VALUES (?, ?, ?)').run(inserted.lastInsertRowid, sha(key), body.notes.join('\n'));
    } else {
      const row = get(db, key, change.id);
      if (!row) throw new Error('Unknown checkpoint in this task and session.');
      if (change.action === 'restore') {
        if (row.ignored) throw new Error('Include this checkpoint before restoring it.');
        state.selected = row.id;
      } else {
        const ignore = change.action === 'ignore';
        if (row.ignored === ignore) throw new Error('This inclusion state is already set.');
        db.prepare('UPDATE cards SET ignored=? WHERE stream=? AND id=?').run(Number(ignore), key, row.id);
        if (ignore && state.selected === row.id) state.selected = 0;
      }
    }
    state.revision++;
    db.prepare('INSERT INTO streams VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET ' +
      'revision=excluded.revision, latest=excluded.latest, selected=excluded.selected')
      .run(key, state.revision, state.latest, state.selected);
    return { ...scope, ...state };
  })!;
}

export function history(root: string, scope: Scope, before = Number.MAX_SAFE_INTEGER) {
  const key = scopeKey(scope);
  if (!Number.isSafeInteger(before) || before < 1) throw new Error('Use a positive checkpoint number for --before.');
  return open(root, false, db => {
    const rows = db.prepare('SELECT * FROM cards WHERE stream=? AND id<? ORDER BY id DESC LIMIT 21').all(key, before);
    const entries = rows.slice(0, 20).map(row => {
      const { id, citation, at, agent, ignored, shared } = decode(row);
      return { id, citation, at, agent, ignored, shared };
    });
    return { ...scope, ...stream(db, key), entries, ...(rows.length > 20 && { before: entries[19].id }) };
  }) ?? { ...scope, revision: 0, latest: 0, selected: 0, entries: [] };
}

export function inspectCitation(root: string, scope: Scope, citation: string) {
  const key = scopeKey(scope);
  if (!/^[0-9a-f]{16}$/u.test(citation)) throw new Error('Use a checkpoint citation from the brief or history.');
  const result = open(root, false, (db, base) => {
    const row = db.prepare('SELECT * FROM cards WHERE stream=? AND citation=?').get(key, citation);
    if (!row) return;
    const card = decode(row);
    return { ...scope, ...card, files: card.files.map(f => f.path), changed: drift(base, card) };
  });
  if (!result) throw new Error('Unknown citation in this task and session.');
  return result;
}

export function words(query: string) {
  return [...new Set(query.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
}

export function findCards(directory: string, scope: Scope, query: string, reader?: Reader) {
  const key = scopeKey(scope);
  const terms = words(query);
  if (query && (!line.safeParse(query).success || !terms.length || terms.length > 12))
    throw new Error('Use a query with 1 to 12 search terms and at most 320 characters.');
  const allowed = (row: Saved) => !row.ignored && (!reader || (row.shared && reader(row.agent, row.at)));
  return open(directory, false, (db, root) => {
    const state = stream(db, key);
    const active = get(db, key, state.selected);
    if (!active || !allowed(active)) return;
    const { pins, sources } = pinSources(db, key, active);
    // Check every source before reading files or exposing any part of the contract.
    // An invisible source must be indistinguishable from no active handoff to MCP.
    const blocked = [...sources.values()].some(card => !allowed(card));
    if (blocked && reader) return;
    const changed = blocked ? [] : [...new Set([...sources.values()].flatMap(card => drift(root, card)))];
    // Never let an old note substitute for a stale or private active checkpoint.
    const prior: Saved[] = [];
    if (!blocked && !changed.length && terms.length) {
      const search = 'scope:"' + sha(key) + '" AND notes:(' + terms.map(t => '"' + t + '"').join(' OR ') + ')';
      const sql = 'SELECT c.* FROM terms JOIN cards c ON c.rowid=terms.rowid WHERE terms MATCH ?' +
        ' AND c.stream=? AND c.ignored=0 AND c.id<? ORDER BY c.id DESC LIMIT 128';
      for (const hit of db.prepare(sql).all(search, key, active.id)) {
        const row = decode(hit);
        if (allowed(row)) prior.push(row);
      }
    }
    return { active, changed, prior, terms, blocked,
      pins: blocked ? [] : pins.map(({ key, value, citation }) => ({ key, value, citation })) };
  });
}
