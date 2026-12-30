import { RESCUE_CLIENT, RESCUE_CSS } from './brain-hub-rescue.js';

export const HANDOFF_CHECK_CSS = String.raw`
${RESCUE_CSS}
.handoff-check{container-type:inline-size}
.handoff-check .panel-body{padding:16px;gap:12px}
.handoff-check .row,.handoff-check .panel-head{flex-wrap:wrap}
.check-form{display:grid;gap:12px;min-width:0}
.check-fields{display:grid;grid-template-columns:minmax(0,1fr) 108px auto;gap:10px;align-items:end}
.check-fields label{display:grid;gap:5px;font-size:.84rem;font-weight:600;min-width:0}
.check-fields input,.check-fields button{width:100%;min-width:0;min-height:39px}
.check-agents{display:flex;gap:7px;flex-wrap:wrap}
.check-agents details{align-self:center}
.check-agents details[open]{flex-basis:100%}
.check-agents details[open] summary{margin-bottom:7px}
.check-agents summary{color:var(--cyan);font-size:.84rem;cursor:pointer}
.check-agents label{display:flex;align-items:center;gap:6px;cursor:pointer;padding:6px 10px;border:1px solid var(--border);border-radius:20px;font-size:.84rem}
.check-agents label:has(:checked){border-color:color-mix(in srgb,var(--cyan) 50%,var(--border));background:color-mix(in srgb,var(--cyan) 6%,var(--surface))}
.check-agents input[type=checkbox]{margin:0;accent-color:var(--cyan);width:15px;height:15px;min-height:0}
#handoff-result:empty{display:none}
.check-report{display:grid;gap:10px;border-top:1px solid var(--border);padding-top:13px}
.check-report,.check-report *{min-width:0;overflow-wrap:anywhere}
.check-report summary{cursor:pointer;list-style:none}
.check-report summary::-webkit-details-marker{display:none}
.check-info details summary{display:block;color:var(--cyan);padding:4px 0}
.check-info details[open] summary{margin-bottom:7px}
.check-info details summary:after{display:none}
.check-row{border:1px solid var(--border);border-radius:9px}
.check-row[open],.check-row:hover{border-color:var(--strong)}
.check-row summary{display:grid;align-items:center;grid-template-columns:1.26fr 1fr .88fr 1fr 14px;gap:10px;padding:11px 12px;font-variant-numeric:tabular-nums}
.check-row summary:after{content:"";width:7px;height:7px;border:solid var(--muted);border-width:0 2px 2px 0;transform:rotate(45deg);justify-self:center}
.check-row[open] summary:after{transform:rotate(225deg)}
.check-row summary>span{display:grid;gap:3px;font-size:.91rem}
.check-row small{color:var(--muted);font-size:.78rem}
.check-row .relay-author{gap:5px}
.check-row .tool-mark{flex:0 0 17px;width:17px;height:17px}
.check-row .retention{height:4px;border-radius:2px;display:flex;gap:2px;overflow:hidden}
.check-row .retention span{background:var(--strong)}
.check-row .retention span:first-child{background:var(--cyan)}
.check-row .retention span:nth-child(2){background:var(--amber)}
.check-info{display:grid;gap:10px;padding:12px;border-top:1px solid var(--border);background:color-mix(in srgb,var(--raised) 55%,var(--surface));border-radius:0 0 9px 9px}
.check-info pre{white-space:pre-wrap;overflow:auto;max-height:18rem;margin:0}
.check-share{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.check-share p{flex:1 1 190px}
@container(max-width:595px){
 .check-row summary{grid-template-columns:1fr 1fr 14px}
 .check-row summary:after{grid-area:1/3/3/4}
 .check-fields{grid-template-columns:minmax(0,1fr) 1.3fr}
 .check-fields label:first-child{grid-column:1/-1}
 .check-agents label{min-height:38px}
 .handoff-check .panel-body{padding:12px}
}
@container(max-width:320px){
 .check-row summary{grid-template-columns:1fr 14px}
 .check-row summary:after{grid-area:1/2/5/3}
 .check-fields{grid-template-columns:minmax(0,1fr)}
}
`;

export const HANDOFF_CHECK_CLIENT = String.raw`
const checkRecipients=['codex','claude-code','opencode','cline','kilo-code','deepseek-harness','openclaw','vscode'];
${RESCUE_CLIENT}
let handoffDraft, handoffExample;
async function tryHandoffExample(){
  const project=state.project,epoch=state.dataEpoch;
  if(handoffExample?.project===project&&handoffExample.epoch===epoch){handoffExample=null;return '';}
  const result=await api('handoff-example',json({}));
  if(state.view==='relay'&&project===state.project&&epoch===state.dataEpoch)handoffExample={project,epoch,result};
  return '';
}
function samplePanel(){
  const result=handoffExample?.project===state.project&&handoffExample.epoch===state.dataEpoch?handoffExample.result:null;
  return panel('Handoff Check','<div class="panel-body stack">'+
    '<p>Would your next agent see the rule <strong>Do not publish</strong>? Try a checkout handoff with two completed steps and a long list of restrictions.</p>'+
    '<div class="actions">'+action('handoff-example',result?'Close example':'Try a sample handoff','primary')+'</div>'+
    (result?handoffReport(result,true):'<p class="small muted">Runs in a temporary project. Your sessions and sharing settings stay unchanged.</p>')+'</div>',
    chip('Synthetic example','cyan'),'handoff-check');
}
function clearHandoffCheck(message=''){
  if(!handoffDraft?.result)return;
  handoffDraft.result=null;
  handoffDraft.notice=message;
  const node=$('handoff-result');
  if(node)node.textContent=message;
}
function handoffInput(form){
  return {query:field(form,'query'),tools:checkRecipients.filter(tool=>form.has('receive-'+tool)),tokenBudget:Number(form.get('tokenBudget'))};
}
// Do not keep a preview on screen after any form edit, including a change mid-request.
function editHandoffCheck(event){
  const form=event.target.form;
  if(form?.dataset.form!=='handoff-check'||!handoffDraft)return;
  handoffDraft.input=handoffInput(new FormData(form));
  clearHandoffCheck();
  handoffDraft.notice='';
  $('handoff-result').textContent='';
}
function handoffCheckPanel(feed,policy){
  const rescue=rescuePanel(feed);
  if(feed.reason)return rescue+samplePanel()+panel('Your project',empty('Check what reaches the next agent',
    feed.reason==='off'?'Choose a relay source in Project sharing and save to compare shared checkpoints.':'Enable project participation and shared checkpoints in Setup to compare handoffs.',
    feed.reason==='off'?'':view('setup')));
  if(handoffDraft?.project!==state.project||handoffDraft.epoch!==state.dataEpoch){
    handoffDraft={project:state.project,epoch:state.dataEpoch,input:{query:'',tools:checkRecipients.slice(0,3),tokenBudget:900}};
  }
  if(handoffDraft.result&&handoffDraft.result.revision!==policy.revision)clearHandoffCheck('Project controls changed. Run the check again.');
  const {input,result,notice}=handoffDraft;
  const agent=tool=>'<label><input type="checkbox" name="receive-'+tool+'" '+(input.tools.includes(tool)?'checked':'')+'>'+esc(hostName(tool))+'</label>';
  const extra=checkRecipients.slice(3);
  $('main').addEventListener('input',editHandoffCheck);
  return rescue+(!feed.items.length?samplePanel():'')+panel('Handoff Check','<div class="panel-body stack">'+
    '<p>Check what the next agent would miss before you switch sessions.</p>'+
    '<form class="check-form" data-form="handoff-check" data-id="'+esc(state.project)+'" autocomplete="off">'+
    '<div class="check-fields"><label>Task or file<input name="query" type="search" required maxlength="320" placeholder="Try checkout retries or PAY-142" value="'+esc(input.query)+'"></label>'+
    '<label>Brief tokens<input name="tokenBudget" type="number" required min="200" max="12000" value="'+esc(input.tokenBudget)+'"></label>'+submit('Check handoff')+'</div>'+
    '<div class="check-agents" role="group" aria-label="Receiving agents">'+checkRecipients.slice(0,3).map(agent).join('')+
    '<details id="check-more-agents" data-keep-open '+(extra.some(tool=>input.tools.includes(tool))?'open':'')+'><summary>More agents</summary>'+
    '<div class="check-agents">'+extra.map(agent).join('')+'</div></details></div></form>'+
    '<p class="small muted">Brief uses the selected token request and saved limits. The optional Codex and Claude Code prompt hooks have a 450-token cap. Checking sends nothing to an agent.</p>'+
    '<div id="handoff-result" role="status">'+(result?handoffReport(result):esc(notice))+'</div></div>',
    chip(policy.relay?.protect?'Protection on':'Standard delivery',policy.relay?.protect?'green':''),'handoff-check');
}
function protectedRemedy(row){
  const report=row.protected;
  if(report.status==='over-budget'){
    if(row.channel==='hook')return 'Try the full project brief or save a shorter checkpoint that retains the constraints.';
    if(report.requiredTokens<=row.ceiling)return 'Try a brief request of at least '+fmt(report.requiredTokens)+' tokens.';
    return 'The saved limit is too low. Review the receiver and project limits in Brain controls and Setup, or shorten the checkpoint.';
  }
  return {repeat:'A next step is also marked complete. Review the conflict and save a corrected checkpoint.',
    'missing-evidence':'Add a file, test or other evidence reference to the checkpoint.',
    'missing-next':'Record a concrete next step in a new checkpoint.',
    note:'Save a new checkpoint that includes the latest shared note and an explicit next step.',
    invalid:'Open the source and save a new checkpoint with a clear next step and evidence.'}[report.status];
}
function handoffRow(row,index,sample){
  const before=row.standard,after=row.protected,ready=after?.status==='ready';
  const title='<span><strong class="relay-author">'+toolMark(row.tool)+esc(hostName(row.tool))+'</strong><small>'+(row.channel==='hook'?'Prompt hook':'Project brief')+'</small></span>';
  if(row.status!=='available'||!before||!after)return '<div class="row check-info">'+title+
    '<p class="small muted">'+(row.status==='blocked'?'Blocked by project access. Check Setup.':'Handoffs disabled. Review Brain controls.')+'</p></div>';
  const gaps=(label,items)=>items.length?'<p class="small"><strong class="amber">'+label+'</strong> &nbsp; '+esc(items.join(', '))+'</p>':'';
  const bar='<span class="retention" aria-hidden="true">'+[before.kept,before.clipped.length,before.missing.length].map(count=>
    '<span '+(count?'style="flex:'+Number(count)+'"':'hidden')+'></span>').join('')+'</span>';
  const reason={repeat:'Repeat',note:'New note','missing-evidence':'No evidence','missing-next':'No next step','over-budget':'Over budget',invalid:'Review'}[after.status];
  return '<details class="check-row" id="checked-path-'+index+'" data-keep-open><summary>'+title+
    '<span><small>Cap / required</small><strong>'+fmt(row.budget)+' / '+(after.requiredTokens?fmt(after.requiredTokens):'—')+'</strong></span>'+
    '<span><small>Standard kept</small><strong class="'+(before.kept===before.total?'green':'amber')+'">'+fmt(before.kept)+' of '+fmt(before.total)+'</strong>'+bar+'</span>'+
    '<span><small>Protected</small><strong class="'+(ready?'green':'amber')+'">'+(ready?'Ready · '+fmt(after.kept)+' of '+fmt(after.total):'Held · '+esc(reason))+'</strong></span></summary>'+
    '<div class="check-info">'+gaps('Omitted',before.missing)+gaps('Clipped',before.clipped)+
    '<p class="small muted">Estimated tokens for the whole delivery · Standard '+fmt(before.tokens)+' · Protected '+fmt(after.tokens)+'</p>'+
    (before.markdown?'<details><summary class="small cyan">Show standard handoff</summary><pre tabindex="0">'+esc(before.markdown)+'</pre></details>':'')+
    (ready&&after.markdown?'<div class="row"><strong>Protected handoff</strong>'+(sample?'':action('handoff-check-copy','Copy protected handoff','','data-row="'+index+'"'))+'</div>'+
      '<pre tabindex="0">'+esc(after.markdown)+'</pre>':'<p class="small amber">'+esc(protectedRemedy(row))+'</p>')+'</div></details>';
}
function anonymousHandoffCounts(report){
  const rows=report.rows.filter(row=>row.status==='available'&&row.standard&&row.protected);
  const sum=read=>fmt(rows.reduce((count,row)=>count+read(row),0));
  const ready=rows.filter(row=>row.protected.status==='ready').length;
  return 'Delivery paths compared · '+fmt(rows.length)+'. Standard kept '+sum(row=>row.standard.kept)+' of '+sum(row=>row.standard.total)+
    ' items in full, clipped '+sum(row=>row.standard.clipped.length)+' and omitted '+sum(row=>row.standard.missing.length)+
    '. Protected delivery · '+fmt(ready)+' ready, '+fmt(rows.length-ready)+' held.';
}
function handoffReport(report,sample=false){
  const help={'no-match':'Try the issue number or exact file path of an unfinished, shared checkpoint.',
    ambiguous:'Several tasks match. Add the issue number or a more specific path.',
    blocked:'None of the selected recipients can receive this handoff. Check Setup and Brain controls.',
    off:'Enable relay in Project sharing.',paused:'Resume project participation in Setup.',disabled:'Enable shared checkpoints and context assembly in Setup.'};
  if(report.status!=='matched')return '<p class="amber">'+esc(help[report.status])+'</p>';
  const source=report.source;
  return '<div class="check-report"><div class="row"><strong>'+esc(source.title)+'</strong>'+
    (sample?chip('Example limits'):action('relay-open','Open source','quiet','data-id="'+esc(source.sessionId)+'"'))+'</div>'+
    '<p class="small muted">Open a row to inspect the protected handoff. The standard bar shows <span class="cyan">intact</span>, <span class="amber">clipped</span> and omitted items. Token estimates include the full delivery.</p>'+
    report.rows.map((row,i)=>handoffRow(row,i,sample)).join('')+
    (!sample&&report.rows.some(row=>row.status==='available')?'<div class="check-share"><p class="small">'+esc(anonymousHandoffCounts(report))+'</p>'+
      action('handoff-check-counts','Copy anonymous counts')+'</div>':'')+'</div>';
}
async function fetchHandoffCheck(draft,input){
  const feed=activeRelay();
  if(!feed||feed.reason||state.view!=='relay'||draft!==handoffDraft||draft.epoch!==state.dataEpoch||draft.input!==input||
      draft.project!==state.project)throw new Error('Refresh the session relay before checking.');
  const report=await api('handoff-check',json({...input,expectedRevision:feed.revision}));
  const current=activeRelay(),source=report.source;
  if(state.view!=='relay'||draft!==handoffDraft||draft.epoch!==state.dataEpoch||draft.input!==input||
     !current||current.reason||report.projectId!==state.project||report.revision!==current.revision||
     (source&&!current.items.some(item=>item.sessionId===source.sessionId&&item.revision===source.revision))){
    throw new Error('The request or shared work changed. Refresh and check again.');
  }
  return report;
}
async function runHandoffCheck(form){
  const draft=handoffDraft,input=handoffInput(form);
  clearHandoffCheck();
  draft.input=input;
  try{
    if(!input.query||!input.tools.length)throw new Error('Enter a task and choose at least one receiving agent.');
    await reloadRelay();
    draft.result=await fetchHandoffCheck(draft,input);
    return '';
  }catch(error){
    const target=$('handoff-result');
    if(target&&draft===handoffDraft&&state.view==='relay')target.textContent=error.message;
    throw error;
  }
}
async function copyCheckedHandoff(index){
  const draft=handoffDraft,prior=draft?.result;
  if(!prior||prior.status!=='matched')throw new Error('Check the handoff again before copying.');
  let fresh;
  try{
    fresh=await fetchHandoffCheck(draft,draft.input);
    if(draft.result!==prior||JSON.stringify(prior)!==JSON.stringify(fresh))throw new Error('The handoff changed. Check again before copying.');
  }catch(error){
    if(draft===handoffDraft)clearHandoffCheck('Check again before copying. The preview could not be confirmed.');
    throw error;
  }
  if(index===undefined){
    await clipboard(anonymousHandoffCounts(fresh));
    return 'Anonymous counts copied.';
  }
  const row=fresh.rows[index];
  if(row?.status!=='available'||row.protected?.status!=='ready')throw new Error('Review this handoff before copying.');
  await clipboard(row.protected.markdown);
  return 'Protected handoff copied.';
}
`;
