import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { GlobalBrain } from '../dist/brain/global-brain.js';
import { projectStorage } from '../dist/brain/project-memory.js';
import { ProjectPolicyStore } from '../dist/brain/project-policy.js';
import { WorkspaceConnections } from '../dist/brain/workspace-connections.js';
import { assembleContext } from '../dist/brain/context-assembly.js';
import { enforceProjectContext } from '../dist/brain/project-policy-delivery.js';
import { FeatureSettingsStore } from '../dist/brain/feature-settings.js';
import { MCPServer } from '../dist/brain/mcp-server.js';
import { relayHook } from '../dist/brain/relay-hook.js';
import { startProjectWorkspace } from '../dist/dashboard/project-workspace.js';
import { ProjectSessions } from '../dist/brain/project-sessions.js';
import { rankRelay, relayItem } from '../dist/brain/session-relay.js';

const strictRules = () => ({ sources: true, conflicts: true, diversify: true, tests: true, ageDays: 0, importance: 50, agents: [] });

test('recall checks apply before ranking and reset without deleting project memories', async t => {
  const { root, policy, brain, store, client } = await fixture(t);
  const { memoryAnnotationsFor } = await import('../dist/brain/memory-annotations.js');
  const annotations = memoryAnnotationsFor(brain), projectId = store.projectId;
  const add = (content, source, importance = .8) => brain.writeSync({ projectId, projectName: 'checkout', agentTool: 'codex',
    category: 'decision', importance, content: 'Checkout retries ' + content, metadata: source ? { source } : {} });
  const a = add('use one attempt', 'docs/retries.md:5');
  const b = add('use three attempts', 'docs/retries.md:8');
  add('never change IDs', 'src/pay/retry.ts:44');
  add('uncited claim');
  add('weak guess', 'docs/legacy.md', .1);
  await brain.sync();
  await annotations.update({ kind: 'link', type: 'contradicts', fromId: a, toId: b, projectId });
  const peer = await client('Claude Code'), query = 'checkout retries';
  const brief = () => peer('project_brief', { query });
  const save = recall => policy.update({ kind: 'set-recall', expectedRevision: policy.get().revision, recall });
  await save(strictRules());
  const text = await brief();
  assert.match(text, /never change IDs/);
  assert.doesNotMatch(text, /one attempt|three attempts|uncited claim|weak guess/);
  for (const profile of ['legacy', 'adaptive']) {
    const pack = await peer('context_pack', { projectId, query, profile });
    assert.deepEqual(pack.policy.screening, { inspected: 5, eligible: 1, conflicts: 2, source: 1, age: 0, importance: 1 });
    assert.doesNotMatch(JSON.stringify(pack), /uncited claim|one attempt|three attempts|weak guess/);
  }
  await annotations.update({ kind: 'review', projectId, memoryId: b, state: 'archived' });
  assert.match(await brief(), /one attempt/);
  await save(null);
  assert.match(await brief(), /uncited claim/);
  assert.doesNotMatch(await brief(), /three attempts/);
  assert.equal([...brain.contextEntries({projectId})].length, 5);
  assert.equal(new ProjectPolicyStore(root, projectId).get().recall, undefined);
});

test('receiver limits constrain matching hooks and briefs on open connections', async t => {
  const { root, policy, client, enable } = await fixture(t);
  await enable();
  const [writer, reader, other] = await Promise.all(['OpenCode', 'Claude Code', 'Codex'].map(client));
  const { session } = await writer('session_open', { key: randomUUID(), title: 'Checkout retries', goal: 'Retry payments' });
  await writer('session_record', { sessionId: session.id, command: { key: randomUUID(), kind:'checkpoint',
    summary: 'Replay pending', nextSteps:['Run the sandbox case'], evidence:['src/pay/retry.ts'] } });
  const query = 'checkout retries', projectId = policy.get().projectId;
  const brief = peer => peer('project_brief', {query});
  const agent = {tool:'claude-code', tokens:350, entries:2, handoffs:false};
  const save = recall => policy.update({kind:'set-recall', expectedRevision:policy.get().revision, recall});
  const hook = () => relayHook(root, 'claude-code', Readable.from([Buffer.from(JSON.stringify({
    hook_event_name:'UserPromptSubmit',prompt:query,cwd:root,
  }))]));
  assert.ok(await hook());
  await save({...strictRules(),agents:[agent]});
  assert.equal(await hook(),undefined);
  assert.doesNotMatch(await brief(reader), /Replay pending/);
  assert.match(await brief(other), /Replay pending/);
  const pack = await reader('context_pack', {profile:'adaptive', projectId, query, tokenBudget:800, maxEntries:9});
  assert.equal(pack.budget.tokenBudget,350);
  assert.equal(pack.policy.effectiveMaxEntries,2);
  assert.equal((await reader('project_policy', {})).briefLimits.handoffs,false);
  await assert.rejects(save({...strictRules(),agents:[agent,agent]}));
  await assert.rejects(save({...strictRules(),importance:123}));
  await policy.update({kind:'set-context-limits',expectedRevision:policy.get().revision,context:{maxTokens:250,maxEntries:1}});
  assert.equal((await reader('project_policy',{})).briefLimits.maxTokens,250);
  await save(null);
  assert.match(await brief(reader), /Replay pending/);
});

test('code handoffs can cite a matching test path without inventing a passing result', async t => {
  const { policy, store, brain, client, enable } = await fixture(t);
  await enable();
  const writer=await client('Codex'), peer=await client('Cline');
  const { session }=await writer('session_open',{key:randomUUID(),title:'Wallet settlement',goal:'Payment retries'});
  await writer('session_record',{sessionId:session.id,command:{key:randomUUID(),kind:'checkpoint',summary:'Check idempotency',
    nextSteps:['Run regression tests'],evidence:['src/payments/retry.ts:48']}});
  const add=(source,content)=>brain.writeSync({projectId:store.projectId,projectName:'sample',agentTool:'codex',
    category:'verification',content,importance:.85,metadata:{source}});
  add('tests/orders/retry.spec.ts','Unrelated folder');
  add('tests/payments/retry.spec.ts:18','Replay the same request twice.');
  await brain.sync();
  const request=()=>peer('project_brief',{query:'wallet settlement'});
  assert.doesNotMatch(await request(), /Replay the same/);
  await policy.update({kind:'set-recall',expectedRevision:policy.get().revision,recall:strictRules()});
  const text=await request();
  assert.match(text,/Replay the same request twice/);
  assert.match(text,/Possible regression test/);
  assert.match(text,/No result is implied/);
  assert.doesNotMatch(text,/Unrelated folder/);
  add('src/payments/retry.test.ts','Other test file');
  await brain.sync();
  assert.doesNotMatch(await request(),/Possible regression test|Other test file|Replay the same request/);
});

test('old, missing and future dates stay out and lexical repeats yield to distinct evidence', async () => {
  const { screenMemories, diversifyMatches } = await import('../dist/brain/recall-controls.js');
  const now=1800000000000;
  const rows=[now,now-86400000,now-86400001,0,now+1].map((createdAt,id)=>({id:String(id),createdAt,projectId:'local',
    lastAccessed:now,sources:['docs/guide.md'],importance:.9}));
  const result=screenMemories({contextEntries:()=>rows},'local',new Set(),undefined,{...strictRules(),ageDays:1},now);
  assert.deepEqual([...result.blocked],['2','3','4']);
  const make=(id,score,content,source)=>({score,memory:{id,content},sources:[{source}],signals:[]});
  const ranked=[make('first',10,'always preserve checkout request identifiers','src/pay.ts:31'),
    make('repeat',9.9,'always preserve checkout request identifiers again','src/pay.ts:45'),
    make('distinct',9,'replay failures after a timeout','tests/pay.test.ts:16')];
  assert.deepEqual(diversifyMatches(ranked,3).map(c=>c.memory.id),['first','distinct','repeat']);
});

test('the operator can compare filtered evidence without changing the rules or exposing private records', async t => {
  const { root, policy, store, brain } = await fixture(t);
  const projectId=store.projectId;
  const {memoryAnnotationsFor}=await import('../dist/brain/memory-annotations.js');
  const annotations=memoryAnnotationsFor(brain);
  const add=(content,source,id=projectId) => brain.writeSync({projectId:id,projectName:'checkout',agentTool:'codex',
    category:'decision',content,importance:.9,metadata:{source}});
  const left=add('Retry budget is two','docs/a.md'), right=add('Retry budget is four','docs/b.md');
  add('Retry budget is secret','docs/private.md','other-project');
  await brain.sync();
  await annotations.update({kind:'link',type:'contradicts',fromId:left,toId:right,projectId});
  const prior=process.env.SHADOW_BRAIN_DIRECTORY_HOME;
  process.env.SHADOW_BRAIN_DIRECTORY_HOME=join(root,'registry');
  const portal=await startProjectWorkspace(root);
  try {
    const post=(patch={},overrides={})=>fetch(portal.url+'/api/workspace/recall-preview',{method:'POST',
      headers:{'Content-Type':'application/json','X-Shadow-Brain-Project':projectId,...overrides},
      body:JSON.stringify({query:'retry budget',tool:'codex',expectedRevision:0,recall:strictRules(),...patch})});
    const response=await post();
    assert.equal(response.status,200);
    const comparison=await response.json();
    assert.equal(comparison.current.entries.length,2);
    assert.equal(comparison.proposed.entries.length,0);
    assert.equal(comparison.proposed.filters.conflicts,2);
    assert.deepEqual(comparison.conflicts[0].map(row=>row.source),['docs/a.md','docs/b.md']);
    assert.doesNotMatch(JSON.stringify(comparison),/secret|private.md/);
    assert.equal(policy.get().revision,0);
    assert.equal((await post({},{'X-Shadow-Brain-Project':'wrong'})).status,409);
    assert.equal((await post({},{origin:'https://example.org'})).status,403);
    assert.equal((await post({recall:{...strictRules(),ageDays:-1}})).status,400);
    await policy.update({kind:'set-tool-participation',tool:'codex',enabled:false,expectedRevision:0});
    assert.equal((await post()).status,409);
    assert.equal((await post({expectedRevision:1})).status,403);
    await annotations.update({kind:'review',projectId,memoryId:right,state:'contested'});
    const after=await (await post({expectedRevision:1,tool:'claude-code'})).json();
    assert.deepEqual(after.conflicts,[]);
    assert.doesNotMatch(JSON.stringify(after), /budget is four/);
  }finally{
    await portal.close();
    if(prior===undefined)delete process.env.SHADOW_BRAIN_DIRECTORY_HOME;
    else process.env.SHADOW_BRAIN_DIRECTORY_HOME=prior;
  }
});

async function fixture(t) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'shadow-relay-'));
  const store = projectStorage(root);
  const policy = new ProjectPolicyStore(root, store.projectId);
  const settings = new FeatureSettingsStore({ filePath: store.settingsPath });
  const brain = GlobalBrain.createIsolated({ dbPath: store.storagePath });
  const connections = [];
  await brain.init();
  t.after(async () => {
    for (const server of connections) await server.finishMemorySession();
    await brain.shutdown();
    rmSync(root, { recursive: true, force: true });
  });
  async function client(name) {
    const server = new MCPServer(null, { toolProfile: 'memory', authToken: '' }, {
      brain, projectDir: root, projectId: store.projectId, localProject: true, settings,
    });
    connections.push(server);
    let id = 0;
    const rpc = (method, params) => server.handleRequest({ jsonrpc: '2.0', id: ++id, method, params });
    await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name, version: 'fixture' } });
    return async (name, args) => {
      const response = await rpc('tools/call', { name, arguments: args });
      assert.equal(response.error, undefined, JSON.stringify(response.error));
      assert.ok(!response.result.isError, JSON.stringify(response.result));
      const text = response.result.content[0].text;
      return name === 'project_brief' ? text : JSON.parse(text);
    };
  }
  const enable = () => policy.update({ kind: 'set-relay', expectedRevision: policy.get().revision, relay: { days: 7, includeNotes: true } });
  return { root, store, brain, policy, settings, client, enable };
}

test('four MCP clients share progress before a checkpoint and respect changes on warm connections', async t => {
  const { root, store, policy, client, enable, settings, brain } = await fixture(t);
  const [codex, claude, openCode, deepSeek] = await Promise.all(['Codex', 'Claude Code', 'OpenCode', 'DeepSeek Harness'].map(client));
  const { session } = await codex('session_open', { key: randomUUID(), title: 'Checkout retries', goal: 'Keep the same checkout request ID' });
  const sessionId = session.id;
  const query = 'checkout retries';
  const record = command => codex('session_record', { sessionId, command: { key: randomUUID(), ...command } });
  const brief = call => call('project_brief', { query });
  await record({ kind: 'message', role: 'user', text: 'Raw prompt must stay out.' });
  await record({ kind: 'message', role: 'note', text: 'Retry guard fixed in src/retry.ts' });
  assert.doesNotMatch(await brief(claude), /Retry guard/);
  await enable();
  for (const peer of [claude, openCode, deepSeek]) {
    const text = await brief(peer);
    assert.match(text, /Retry guard fixed/);
    assert.match(text, /expectedRevision 2/);
    assert.doesNotMatch(text, /Raw prompt/);
  }
  assert.doesNotMatch(await brief(codex), /Retry guard/);
  assert.doesNotMatch(await claude('project_brief', { query: 'unrelated database' }), /Retry guard/);
  const runHook = (target, cwd) => relayHook(root, target, Readable.from([Buffer.from(JSON.stringify({
    hook_event_name: 'UserPromptSubmit', prompt: 'src/retry.ts:42', cwd,
  }))]));
  for (const target of ['claude-code', 'codex']) {
    assert.match((await runHook(target, root)).hookSpecificOutput.additionalContext, /Retry guard fixed/);
    assert.equal(await runHook(target, tmpdir()), undefined);
  }
  const detail = await record({ kind: 'checkpoint', summary: 'Network timeout reproduced', decisions: ['Reuse the key'],
    nextSteps: ['Run the replay test'], constraints: ['No new dependencies'], evidence: ['src/retry.ts:52'] });
  const text = await openCode('project_brief', { query: 'src/retry.ts' });
  assert.doesNotMatch(await openCode('project_brief', {query:'checkout retries src/other/retry.ts'}), /Network timeout reproduced/);
  assert.match(text, /Network timeout reproduced/);
  assert.match(text, /Run the replay test/);
  assert.ok(text.includes(detail.checkpoints[0].sha256));
  const hook = spawnSync(process.execPath, [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), 'project', 'relay-hook', root, '--target', 'codex'], {
    input: JSON.stringify({ hook_event_name:'UserPromptSubmit', prompt:'src/retry.ts:52', cwd:root }), encoding:'utf8', windowsHide:true,
  });
  assert.equal(hook.status, 0, hook.stderr);
  assert.match(JSON.parse(hook.stdout).hookSpecificOutput.additionalContext, /Network timeout reproduced/);
  const { session: child } = await claude('session_resume', { sessionId, key: randomUUID(), checkpointId: detail.checkpoints[0].id, sha256: detail.checkpoints[0].sha256 });
  await claude('session_record', { sessionId: child.id, command: { kind: 'message', key: randomUUID(), role: 'note', text: 'Linked child progress' } });
  const list = () => new ProjectSessions(root, brain, undefined, policy.get()).relay().items;
  assert.equal(list().length, 2);
  await policy.update({ kind: 'set-tool-participation', expectedRevision: policy.get().revision, tool: 'codex', enabled: false });
  assert.equal(list().length, 0);
  assert.equal(await runHook('codex', root), undefined);
  await policy.update({ kind: 'set-tool-participation', expectedRevision: policy.get().revision, tool: 'codex', enabled: true });
  await settings.update({ checkpointContext: false }, settings.get().revision);
  assert.doesNotMatch(await brief(deepSeek), /Session relay/);
  await settings.update({ checkpointContext: true }, settings.get().revision);
  await policy.update({ kind: 'set-chat-sharing', expectedRevision: policy.get().revision, sessionId, shareContext: false }, session);
  assert.equal(list().length, 0);
  assert.doesNotMatch(await brief(deepSeek), /Network timeout|Linked child/);
  assert.equal((await openCode('project_policy', {})).relay.days, 7);
  assert.equal(store.projectId, policy.get().projectId);
});

test('relay excludes sensitive, stale, future, completed, imported and exact conversation content', () => {
  const now = Date.now();
  const config = { includeNotes: true, days: 1 };
  const row = { id: randomUUID(), revision: 1, title: 'Build runner', goal: 'CI runner', reportedStatus: 'working' };
  const message = { id: randomUUID(), actor: { tool: 'opencode' }, role: 'note', text: 'Run smoke test', createdAt: new Date(now).toISOString() };
  const project = (fields, changes) => relayItem({ ...row, ...fields }, undefined, { ...message, ...changes }, config, now);
  for (const fields of [{ reportedStatus: 'completed' }, { native: {} }, { sourceId: randomUUID() }, { exactTranscript: {} }, { title: 'token=secret' }])
    assert.equal(project(fields), undefined);
  for (const changes of [{ role: 'assistant' }, { role: 'user' }, { text: 'API_KEY=example' },
    { createdAt: new Date(now + 1).toISOString() }, { createdAt: new Date(now - 86400001).toISOString() }])
    assert.equal(project({}, changes), undefined);
  const a = { item: project({}), goal: 'Fix CI' };
  const b = { item: project({ id: randomUUID() }, { text: 'Check runner settings' }), goal: 'Ship release' };
  assert.equal(rankRelay([a, b], ['runner']).ambiguous, true);
  assert.equal(rankRelay([a, a], ['runner']).items.length, 1);
  assert.equal(rankRelay([a, b], ['continue', 'work']).items.length, 0);
});

test('a specific issue cannot silently pick another task with similar words or a matching line number', async t => {
  const { root, client, enable } = await fixture(t);
  await enable();
  const writer = await client('Codex'), reader = await client('OpenCode');
  const { session } = await writer('session_open', { key: randomUUID(), title: 'Fix checkout retries PAY-142',
    goal: 'Retry an order for #9' });
  await writer('session_record', { sessionId: session.id, command: { key: randomUUID(), kind: 'checkpoint',
    summary: 'Idempotency guard added', evidence: ['src/payments/retry.ts:312'], nextSteps: ['Replay a timeout'] } });
  const tagged = /Idempotency guard added/;
  const lookup = prompt => relayHook(root, 'claude-code', Readable.from([Buffer.from(JSON.stringify({
    hook_event_name: 'UserPromptSubmit', cwd: root, prompt,
  }))]));
  for (const query of ['#9', 'checkout retries pay-142']) {
    assert.match(await reader('project_brief', { query }), tagged);
    assert.match((await lookup(query)).hookSpecificOutput.additionalContext, tagged);
  }
  for (const query of ['checkout retries #312', 'checkout retries PAY-143', 'src/payments/retry.ts #90']) {
    assert.doesNotMatch(await reader('project_brief', { query }), tagged);
    assert.equal(await lookup(query), undefined);
  }
});

test('portal checks project identity, revision, origin and the same briefing budget', async t => {
  const { root, store, client } = await fixture(t);
  const prior = process.env.SHADOW_BRAIN_DIRECTORY_HOME;
  process.env.SHADOW_BRAIN_DIRECTORY_HOME = join(root, 'registry');
  const portal = await startProjectWorkspace(root);
  try {
    const call = await client('OpenCode');
    const { session } = await call('session_open', { key: randomUUID(), title: 'Invoice printing', goal: 'Render receipts' });
    await call('session_record', { sessionId: session.id, command: { key: randomUUID(), kind: 'message', role: 'note', text: 'Receipt template restored' } });
    const base = portal.url + '/api/workspace/';
    const headers = { 'X-Shadow-Brain-Project': store.projectId, 'Content-Type': 'application/json' };
    const post = (path, body) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    const relay = () => fetch(base + 'sessions/relay', { headers }).then(res => res.json());
    assert.equal((await fetch(base + 'sessions/relay')).status, 409);
    assert.equal((await fetch(base + 'sessions/relay', { headers: { ...headers, origin: 'https://example.com' } })).status, 403);
    assert.equal((await relay()).reason, 'off');
    const update = { kind: 'set-relay', expectedRevision: 0, relay: { days: 7, includeNotes: true } };
    assert.equal((await post('project-policy', update)).status, 200);
    assert.equal((await post('project-policy', update)).status, 409);
    assert.equal((await relay()).items[0].summary, 'Receipt template restored');
    const pack = await (await post('context', { projectId: store.projectId, query: 'invoice printing', tokenBudget: 300, profile: 'adaptive' })).json();
    assert.equal(pack.relay.source.kind, 'note');
    assert.ok(pack.budget.estimatedTokens <= 300);
    assert.ok(pack.markdown.length <= pack.budget.maxChars);
    assert.equal((await post('project-policy', { ...update, expectedRevision: 1, relay: null })).status, 200);
    assert.deepEqual((await relay()).items, []);
  } finally {
    await portal.close();
    if (prior === undefined) delete process.env.SHADOW_BRAIN_DIRECTORY_HOME;
    else process.env.SHADOW_BRAIN_DIRECTORY_HOME = prior;
  }
});

test('each named client and a portable client can hand off to the next, revoke and resume sharing', async t => {
  const { root, store, client, enable, policy } = await fixture(t);
  const names = ['Codex', 'Claude Code', 'DeepSeek Harness', 'OpenCode', 'Kilo Code', 'Cline', 'Other MCP'];
  const ids = ['codex', 'claude-code', 'deepseek-harness', 'opencode', 'kilo-code', 'cline', 'Other MCP'];
  const clients = await Promise.all(names.map(client));
  const connections = new WorkspaceConnections(root, store.projectId);
  await enable();
  let revision = 0;
  for (const [index, sender] of clients.entries()) {
    const receiver = clients[(index + 1) % clients.length];
    const query = 'PROJ-' + (431 + index);
    const { session } = await sender('session_open', { key: randomUUID(), title: query, goal: 'Reproduce ' + query });
    assert.equal(session.actor.tool, ids[index]);
    const summary = 'Checked case ' + index;
    const saved = await sender('session_record', { sessionId: session.id, command: {
      kind: 'checkpoint', key: randomUUID(), summary, nextSteps: ['Run the next test'], evidence: ['src/jobs/' + index + '.ts'],
    } });
    const brief = () => receiver('project_brief', { query });
    assert.ok((await brief()).includes(saved.checkpoints[0].sha256), names[index] + ' to ' + names[(index + 1) % clients.length]);
    const toggle = async enabled => {
      if (index < 6) {
        revision = connections.apply({ kind: 'set-allowed', expectedRevision: revision, id: ids[index], enabled }).revision;
      } else {
        await policy.update({ kind: 'set-tool-participation', expectedRevision: policy.get().revision, tool: 'other mcp', enabled });
      }
    };
    await toggle(false);
    assert.ok(!(await brief()).includes(summary));
    await toggle(true);
    assert.ok((await brief()).includes(summary));
  }
});

test('pinned note recovery preserves constraints and excludes later raw turns, even on retry', async t => {
  const { client, root, brain, enable, policy } = await fixture(t);
  await enable();
  const author = await client('Cline'), peer = await client('Kilo Code');
  const { session } = await author('session_open', { key: randomUUID(), title: 'Widget queue', goal: 'Repair queue' });
  const sessionId = session.id;
  const record = command => author('session_record', { sessionId, command: { key: randomUUID(), ...command } });
  await record({ kind: 'checkpoint', summary: 'Initial attempt', constraints: ['Keep wire compatibility'], nextSteps: ['Obsolete action'] });
  await record({ kind: 'message', role: 'note', text: 'Concurrent writes now pass' });
  for (let i = 0; i < 4; i++) await record({ kind: 'message', role: i % 2 ? 'assistant' : 'user', text: 'Excluded raw turn ' + i });
  const text = await peer('project_brief', { query: 'widget queue' });
  assert.match(text, /Concurrent writes now pass/);
  assert.match(text, /Keep wire compatibility/);
  assert.doesNotMatch(text, /Obsolete action|Excluded raw/);
  const noteId = text.match(/noteId ([a-f\d-]{36})/u)?.[1];
  assert.ok(noteId);
  const args = { sessionId, noteId, expectedRevision: 6, key: randomUUID() };
  const sessions = new ProjectSessions(root, brain, undefined, policy.get());
  const { sessionId: _id, ...recovery } = args;
  const actor = { id: 'fixture-recovery', kind: 'agent', tool: 'kilo-code' };
  assert.throws(() => sessions.recover(sessionId, { ...recovery, noteId: randomUUID() }, actor), /unavailable/i);
  const next = await peer('session_recover', args);
  assert.equal(next.handoff.recovery.messages.length, 1);
  assert.equal(next.handoff.recovery.messages[0].id, noteId);
  assert.deepEqual(next.handoff.constraints, ['Keep wire compatibility']);
  assert.doesNotMatch(JSON.stringify(next), /Excluded raw|Obsolete action/);
  assert.equal((await peer('session_recover', args)).session.id, next.session.id);
  await record({ kind: 'message', role: 'note', text: 'Newer result' });
  assert.throws(() => sessions.recover(sessionId, { ...recovery, key: randomUUID() }, actor), /changed/);
});

test('an exact evidence path brings in a cited memory while filtering other folders, projects and hidden records', async t => {
  const { client, store, brain, enable, root, policy } = await fixture(t);
  await enable();
  const author = await client('OpenCode'), peer = await client('Claude Code');
  const { session } = await author('session_open', { key: randomUUID(), title: 'Wallet settlement', goal: 'Verify settlement' });
  await author('session_record', { sessionId: session.id, command: { kind: 'checkpoint', key: randomUUID(),
    summary: 'Bank transfer delayed', evidence: ['src/payments/retry.ts:44'], nextSteps: ['Run a replay'] } });
  const path = 'src/payments/retry.ts';
  const save = (content, source, projectId = store.projectId) => brain.writeSync({
    projectId, projectName: 'sample', category: 'decision', agentTool: 'codex', importance: 0.8, content, metadata: { source },
  });
  const known = save('Use the stable request ID.', path + ':87');
  save('Wrong folder', 'src/orders/retry.ts');
  save('Foreign project', path, 'other-project');
  await brain.sync();
  const query = 'wallet settlement';
  const text = await peer('project_brief', { query });
  assert.ok(text.includes(known), text);
  assert.match(text, /Shares the handoff evidence path/);
  assert.doesNotMatch(text, /Wrong folder|Foreign project/);
  const assemble = (options = {}) => assembleContext(brain, enforceProjectContext(root, brain, policy.get(), {
    projectId: store.projectId, query, profile: 'adaptive', ...options,
  }));
  assert.equal(assemble({ expandRelated: false }).entries.length, 0);
  assert.equal(assemble({ maxEntries: 1 }).entries.length, 0);
  const hidden = assemble({ annotations: { reviews: { [known]: { memoryId: known, projectId: store.projectId, state: 'contested' } }, links: [] } });
  assert.doesNotMatch(hidden.markdown, /stable request ID/);
  for (const tokenBudget of [0, 100, 200, 250, 300, 450, 900]) {
    const result = assemble({ tokenBudget });
    assert.ok(result.budget.estimatedTokens <= tokenBudget);
    assert.ok(result.markdown.length <= result.budget.maxChars);
    if (result.relay) assert.ok(result.markdown.includes(result.relay.source.sha256));
  }
});

test('project MCP recipes preserve existing files and configure a new Kilo Code project exclusively', async t => {
  const { root, store } = await fixture(t);
  const connections = new WorkspaceConnections(root, store.projectId);
  const original = join(root, 'opencode.json');
  writeFileSync(original, '{"custom":true}');
  assert.throws(() => connections.apply({ kind: 'configure', id: 'opencode', expectedRevision: 0 }));
  assert.equal(readFileSync(original, 'utf8'), '{"custom":true}');
  const next = connections.apply({ kind: 'configure', id: 'kilo-code', expectedRevision: 0 });
  assert.equal(next.connectors.find(row => row.id === 'kilo-code').status, 'configured');
  const file = join(root, 'kilo.json');
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).mcp.shadow_brain.command.includes(store.storagePath));
  connections.apply({ kind: 'remove', id: 'kilo-code', expectedRevision: next.revision });
  assert.equal(existsSync(file), false);
});

test('completing a linked continuation retires the old suggestion until new progress arrives', async t => {
  const { client, enable } = await fixture(t);
  await enable();
  const a = await client('Codex'), b = await client('DeepSeek Harness'), c = await client('Cline');
  const { session } = await a('session_open', { key: randomUUID(), title: 'Order history', goal: 'Check pagination' });
  const sessionId = session.id;
  const handoff = await a('session_record', { sessionId, command: { key: randomUUID(), kind: 'checkpoint', summary: 'Awaiting cursor check' } });
  const { id: checkpointId, sha256 } = handoff.checkpoints[0];
  const child = await b('session_resume', { key: randomUUID(), sessionId, checkpointId, sha256 });
  const brief = () => c('project_brief', { query: 'order history' });
  assert.match(await brief(), /Awaiting cursor check/);
  await b('session_record', { sessionId: child.session.id, command: { key: randomUUID(), kind: 'status', status: 'completed' } });
  assert.doesNotMatch(await brief(), /Awaiting cursor check/);
  await a('session_record', { sessionId, command: { key: randomUUID(), kind: 'message', role: 'note', text: 'New cursor regression' } });
  assert.match(await brief(), /New cursor regression/);
});

test('the CLI generates project-scoped recipes for six named agents and a portable client', async t => {
  const { root, store } = await fixture(t);
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  for (const target of ['codex','claude-code','opencode','deepseek-harness','kilo-code','cline','portable']) {
    const result = spawnSync(process.execPath, [cli, 'project', 'config', root, '--target', target], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    const recipe = JSON.parse(result.stdout);
    assert.equal(recipe.target, target);
    assert.ok(recipe.content.includes(store.projectId));
    assert.ok(recipe.content.includes('--stdio'));
    assert.ok(recipe.content.includes('project-memory.json'));
  }
});
