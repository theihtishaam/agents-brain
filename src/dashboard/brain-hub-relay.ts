import { HANDOFF_CHECK_CLIENT, HANDOFF_CHECK_CSS } from './brain-hub-handoff-check.js';

export const RELAY_CSS = String.raw`
${HANDOFF_CHECK_CSS}
.relay-wrap{display:grid;gap:16px;grid-template-columns:minmax(0,1fr) minmax(270px,320px);align-items:start}
.relay-stack{display:grid;gap:14px;min-width:0}
.relay-intro{display:flex;gap:18px;flex-wrap:wrap;align-items:center;padding:20px;border:1px solid var(--border);border-radius:12px;
 background:linear-gradient(115deg,color-mix(in srgb,var(--cyan) 9%,var(--surface)),var(--surface) 68%)}
.relay-intro h2{font-size:1.25rem;letter-spacing:-.025em;margin:4px 0}
.relay-intro p,.relay-card p{margin:0;overflow-wrap:anywhere}
.relay-intro>div{flex:1 1 240px;min-width:0}
.relay-path{width:110px;color:var(--cyan)}
.relay-search{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.relay-search input{flex:1 1 240px;min-width:0}
.relay-card{padding:17px 18px;background:var(--surface);border:1px solid var(--border);border-radius:10px;display:grid;gap:11px;min-width:0;overflow-wrap:anywhere}
.relay-card h3{font-size:1.15rem;letter-spacing:-.015em;margin:0}
.relay-author{display:inline-flex;align-items:center;gap:9px;font-weight:600}
.relay-card .relay-next{padding:10px 12px;border-inline-start:3px solid var(--cyan);background:var(--raised);border-radius:0 6px 6px 0}
.relay-next strong,.relay-kicker{font:600 .76rem var(--mono);text-transform:uppercase;letter-spacing:.09em;color:var(--cyan);display:block;margin-bottom:4px}
.relay-pills{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.relay-pills button{border-radius:20px}
.relay-pills button[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan)}
.relay-stack .form select,.relay-stack .form input:not([type=checkbox]){width:100%;min-width:0}
.relay-card .facts{margin:0}
.relay-stack pre{max-height:22rem}
@media(max-width:850px){.relay-wrap{grid-template-columns:minmax(0,1fr)}.relay-path{width:80px}.relay-intro{padding:14px}}
`;

export const RELAY_CLIENT = String.raw`
${HANDOFF_CHECK_CLIENT}
let relayFilter='',relayPageIndex=0,relayGapsOnly=false;
function relayGaps(item){return [!item.evidence&&'evidence',!item.nextStep&&'a next step'].filter(Boolean);}
function invalidateRelay(){
  clearHandoffCheck();
  state.relay=null;
  if(state.context?.relay||state.comparison?.adaptive?.relay){
    state.context=null;state.comparison=null;
  }
}
function installRelay(feed){
  const changed=JSON.stringify(state.relay)!==JSON.stringify(feed);
  if(changed)clearHandoffCheck('Shared work changed. Check the handoff again.');
  const shown=state.context?.relay??state.comparison?.adaptive?.relay;
  if(shown&&(feed.reason||!feed.items.some(item=>item.sessionId===shown.sessionId&&item.revision===shown.revision))){
    invalidateRelay();status('Shared progress changed. Preview again for current results.');
  }
  state.relay=feed;
  return changed;
}
function activeRelay(){
  const feed=state.relay;
  return state.connection==='reachable'&&!state.errors.relay&&!state.errors.policy&&feed?.projectId===state.project&&
    feed.revision===state.policy?.policy?.revision?feed:null;
}
function relayInboxContent(){
  const feed=activeRelay(),rows=arr(feed?.items);
  const header='<div class="row inbox-title"><h2>Session relay</h2>'+chip(!feed?'Unavailable':feed.reason?'Inactive':'Matching on',feed&&!feed.reason?'green':'')+'</div>';
  if(!feed||feed.reason||!rows.length){
    const copy=!feed?['No current data','Refresh to check project access.']:feed.reason?['Continue across agents','Choose which shared checkpoints and progress notes can follow you to another agent.']:['Ready for shared work','Save a checkpoint or a progress note in Sessions.'];
    return header+'<div class="inbox-start">'+relayPath+empty(copy[0],copy[1],view('relay',feed?.reason?'Configure relay':'Open session relay'))+'</div>';
  }
  return header+'<div class="inbox-list">'+rows.slice(0,3).map(item=>
    '<button type="button" class="inbox-row" data-action="relay-open" data-id="'+esc(item.sessionId)+'"><span class="relay-author">'+toolMark(item.sourceTool)+esc(hostName(item.sourceTool))+
    '<small class="'+(item.source.kind==='checkpoint'?'green':'amber')+'">'+esc(item.source.kind==='checkpoint'?'Checkpoint':'Note')+'</small></span><strong>'+esc(item.title)+'</strong>'+
    '<span class="inbox-step">'+esc(item.nextStep??item.summary)+'</span>'+
    (item.evidence?'<span class="inbox-detail">'+hubIcon('files')+'<span>'+esc(item.evidence)+'</span></span>':
      '<span class="inbox-detail needs">'+hubIcon('context')+'<span>Evidence needed</span></span>')+'</button>').join('')+'</div>'+
    '<div class="inbox-foot">'+view('relay','View all handoffs ('+fmt(rows.length)+')')+'</div>';
}
function relayInbox(){
  return '<aside class="panel relay-inbox" id="relay-inbox" aria-label="Recent handoffs">'+relayInboxContent()+'</aside>';
}
function updateRelayInbox(){
  const box=$('relay-inbox');if(!box)return;
  const html=relayInboxContent();
  if(box.dataset.markup!==html){
    const focused=box.contains(document.activeElement)?document.activeElement.dataset.id:null;
    box.innerHTML=html;box.dataset.markup=html;
    if(focused)[...box.querySelectorAll('button')].find(node=>node.dataset.id===focused)?.focus({preventScroll:true});
  }
}
const relayPath='<svg class="relay-path" viewBox="0 0 120 68" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">'+
  '<path d="M14 9H30C48 9 36 34 55 34H101M14 59H30C48 59 36 34 55 34M14 34H34M92 25L101 34L92 43"/>'+
  '<g fill="var(--surface)"><circle cx="10" cy="9" r="5"/><circle cx="10" cy="34" r="5"/><circle cx="10" cy="59" r="5"/><circle cx="61" cy="34" r="11"/></g>'+
  '<path fill="currentColor" d="M57 34l4-4 4 4-4 4Z"/><circle cx="110" cy="34" r="6"/></svg>';
function relayCard(item){
  const cp=item.source.kind==='checkpoint',tool=hostName(item.sourceTool);
  const gaps=relayGaps(item);
  const details=[['Prior checkpoint',item.prior&&hostName(item.prior.sourceTool)],['Constraint',item.constraint],['Decision',item.decision],['Evidence',item.evidence]].filter(pair=>pair[1]);
  return '<article class="relay-card"><div class="row"><span class="relay-author">'+toolMark(item.sourceTool)+
    esc(tool)+'</span><div class="actions">'+chip(cp?'Checkpoint':'Shared note',cp?'cyan':'pink')+'<small class="muted">'+esc(isoTime(item.savedAt))+'</small></div></div>'+
    '<h3>'+esc(item.title)+'</h3><p>'+esc(item.summary)+'</p>'+
    (item.nextStep?'<p class="relay-next"><strong>Next step</strong>'+esc(item.nextStep)+'</p>':'')+
    (gaps.length?'<p class="small amber">Missing '+gaps.join(' and ')+'. Open the source to add a checkpoint.</p>':'')+
    (details.length?'<dl class="facts">'+details.map(pair=>fact(...pair)).join('')+'</dl>':'')+
    '<div class="row"><small class="mono muted">Revision '+fmt(item.revision)+'</small><div class="actions">'+
    action('relay-open','Open source','quiet','data-id="'+esc(item.sessionId)+'"')+
    (state.policy?.policy.relay?.protect?'':action('relay-copy','Copy for agent','','data-id="'+esc(item.sessionId)+'"'))+'</div></div></article>';
}
function relayControls(config){
  const modes=[['off','Standard checkpoint matching'],['checkpoints','Relay recent checkpoints'],['notes','Relay checkpoints and notes']];
  const mode=config?(config.includeNotes?'notes':'checkpoints'):'off';
  return panel('Project sharing','<form class="form panel-body" data-form="relay-config" data-id="'+state.policy.policy.revision+'">'+
    '<label>Briefing source<select name="mode">'+modes.map(([value,label])=>'<option value="'+value+'" '+(mode===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    '<label>Relay window<select name="days">'+[1,7,30].map(d=>'<option value="'+d+'" '+((config?.days??7)===d?'selected':'')+'>'+d+(d===1?' day':' days')+'</option>').join('')+'</select></label>'+
    '<label class="rule-toggle"><span>Protect handoffs<small id="relay-protect-info">Share the full checkpoint, including completed work and rules. Hold delivery if it cannot fit, repeats a completed step, lacks evidence or a next step, or has a newer note.</small></span>'+
      '<input type="checkbox" name="protect" aria-label="Protect handoffs" aria-describedby="relay-protect-info" '+(config?.protect?'checked':'')+'></label>'+
    '<p class="small muted">Relay replaces standard checkpoint matching in adaptive briefs. Only unfinished, shared work is eligible. Notes can include existing progress saved in Sessions.</p>'+
    submit('Save project settings')+view('setup','Manage chat access')+'</form>')+
    panel('Connect an agent','<div class="panel-body stack"><p>Point each MCP client at this project and request a <code>project_brief</code> with a short task or file name.</p>'+
    '<p class="small muted">Codex, Claude Code, OpenCode, DeepSeek Harness, Kilo Code, Cline and other MCP clients share the same project store.</p>'+
    '<details id="relay-hooks" data-keep-open><summary>Automatic prompt lookup</summary><p class="small">Use a UserPromptSubmit command hook from the project root. Replace the target with claude-code for Claude Code.</p>'+
    '<pre>shadow-brain project relay-hook . --target codex</pre></details>'+view('setup','Host connections')+'</div>');
}
function relayPage(){
  const head=heading('Session relay','Pick up shared work from another agent in '+scopeName()+'.',view('sessions','All sessions')+view('context','Context'));
  if(state.connection==='offline')return head+empty('Workspace unavailable','Reconnect to check current sharing permissions.');
  if(state.errors.policy||state.errors.relay)return head+(error('policy','project controls')||error('relay','session relay'));
  const feed=state.relay,policy=state.policy?.policy;
  if(!feed||!policy||feed.projectId!==state.project||feed.revision!==policy.revision)return head+empty('Checking project access','Loading the latest sharing preferences.');
  const items=arr(feed.items),hosts=[...new Set(items.map(item=>item.sourceTool))].sort();
  const active=hosts.includes(relayFilter)?relayFilter:'';
  const gaps=items.filter(item=>relayGaps(item).length);
  const rows=(relayGapsOnly?gaps:items).filter(item=>!active||item.sourceTool===active);
  const page=Math.min(relayPageIndex,Math.max(0,Math.ceil(rows.length/8)-1));
  const explanation={off:'Choose a relay source to preview recent work here. Standard checkpoint matching still follows Setup.',
    paused:'Project participation is paused. Enable it in Setup to resume sharing.',
    disabled:'Enable context assembly and shared checkpoints in Setup to use the relay.'};
  const intro='<div class="relay-intro">'+relayPath+'<div><span class="relay-kicker">'+(feed.reason?'Relay inactive':'Automatic matching on')+'</span><h2>'+
    (feed.reason?'Choose what agents can pick up':fmt(items.length)+' available '+(items.length===1?'handoff':'handoffs')+' across '+fmt(hosts.length)+(hosts.length===1?' source':' sources'))+'</h2>'+
    '<p class="small muted">'+esc(explanation[feed.reason]??'One matching handoff per brief. Private chats, imports and transcripts stay out.')+'</p></div></div>';
  const filters='<div class="relay-pills" role="group" aria-label="Filter shared handoffs">'+['',...hosts].map((host,i)=>
    action('relay-filter',host?hostName(host):'All sources','','id="relay-filter-'+i+'" data-tool="'+esc(host)+'" aria-pressed="'+(active===host)+'"')).join('')+action('relay-gaps','Needs detail ('+fmt(gaps.length)+')','','id="relay-gaps" aria-pressed="'+relayGapsOnly+'"')+'</div>';
  const preview=state.context?.policy?.revision===policy.revision&&state.context?.projectId===state.project&&state.contextInput?.relayPreview?state.context:null;
  const lookup='<form class="relay-search" data-form="relay-preview"><input type="search" aria-label="Preview a task briefing" name="query" required maxlength="320" placeholder="Try a task, file path or error code" value="'+
    esc(preview?state.contextInput.query:'')+'">'+submit('Preview brief')+'</form>'+
    (preview?panel('Brief preview','<div class="panel-body stack">'+(preview.relay?'<p class="small">Matched '+esc(preview.relay.matches.join(', '))+'</p>':'')+
      (preview.warnings.length?'<p class="small amber">'+esc(preview.warnings.join(' '))+'</p>':'')+
      (preview.markdown?'<pre>'+esc(preview.markdown)+'</pre>':'')+'<div class="actions">'+(preview.markdown?action('copy-pack','Copy brief'):'')+view('context','Inspect context')+'</div>'+'</div>',chip(fmt(preview.budget.estimatedTokens)+' est. tokens')):'');
  const pages=rows.length>8?'<div class="row">'+action('relay-page','Previous','','data-page="'+(page-1)+'" '+(!page?'disabled':''))+
    '<span>Page '+(page+1)+' of '+Math.ceil(rows.length/8)+'</span>'+action('relay-page','Next','','data-page="'+(page+1)+'" '+((page+1)*8>=rows.length?'disabled':''))+'</div>':'';
  return head+'<div class="relay-wrap"><div class="relay-stack">'+handoffCheckPanel(feed,policy)+intro+(feed.reason?'':lookup+filters)+
    (rows.length?rows.slice(page*8,page*8+8).map(relayCard).join('')+pages:items.length?empty('No handoffs match these filters','Choose another source or reset the filters.',action('relay-clear','Reset filters')):panel('Start a handoff',empty('Save progress in Sessions',
      'Open a project conversation, record a note or save a checkpoint with a next step. Keep credentials out of shared work.',view('sessions','Open sessions'))))+
    '</div><aside class="relay-stack">'+relayControls(policy.relay)+'</aside></div>';
}
async function reloadRelay(){
  const feed=await api('sessions/relay');
  if(feed.projectId!==state.project||feed.revision!==state.policy?.policy.revision)throw new Error('Project sharing changed. Refresh the relay.');
  installRelay(feed);delete state.errors.relay;
  return feed;
}
async function copyRelay(id){
  if(state.policy?.policy.relay?.protect)throw new Error('Use Handoff Check to copy a protected handoff.');
  const prior=state.relay?.items.find(row=>row.sessionId===id);
  const current=(await reloadRelay()).items.find(row=>row.sessionId===id);
  if(!prior||!current||current.revision!==prior.revision){render(true);throw new Error('Sharing or progress changed. Review the updated list before copying.');}
  const source=current.source;
  const reference=source.kind==='note'?{sessionId:id,expectedRevision:current.revision,noteId:source.messageId}:{sessionId:id,checkpointId:source.checkpointId,sha256:source.sha256};
  await clipboard(['Shared project reference only. Verify the task and evidence before continuing.',current.title,current.summary,
    ...[['Constraint',current.constraint],['Decision',current.decision],['Evidence',current.evidence],['Next step',current.nextStep]].filter(row=>row[1]).map(row=>row.join(' — ')),
    'Source '+hostName(current.sourceTool)+' · '+current.savedAt,'If authorized, add a new operation key and use '+(source.kind==='note'?'session_recover':'session_resume')+' '+JSON.stringify(reference)].join('\n'));
  return 'Handoff copied.';
}
`;
