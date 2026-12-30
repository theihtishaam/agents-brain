export const RESCUE_CSS = String.raw`
.rescue{container-type:inline-size}
.rescue .panel-body{padding:16px;gap:12px}
.rescue .row,.rescue .panel-head{flex-wrap:wrap}
.rescue-form{display:grid;gap:12px;align-items:end;grid-template-columns:repeat(6,minmax(0,1fr))}
.rescue-form label{min-width:0;display:grid;gap:5px;font-size:.84rem;font-weight:600;grid-column:span 2}
.rescue-form label:nth-child(4){grid-column:span 3}
.rescue-form label:nth-child(n+5){grid-column:span 1}
.rescue-form :is(select,input,button){min-height:39px;width:100%;min-width:0}
.rescue-budget{display:grid;gap:7px;font-variant-numeric:tabular-nums}
.rescue-meter{display:flex;gap:3px;height:7px;border-radius:4px;overflow:hidden}
.rescue-meter i{background:var(--cyan)}
.rescue-meter i:nth-child(2){background:var(--blue)}
.rescue-meter i:nth-child(3){background:var(--strong)}
.rescue-report{display:grid;gap:11px;padding:14px;border:1px solid var(--border);border-radius:10px;background:color-mix(in srgb,var(--cyan) 4%,var(--surface))}
.rescue-report,.rescue-report *{min-width:0;overflow-wrap:anywhere}
.rescue-route{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:1.08rem}
.rescue-report summary{cursor:pointer;color:var(--cyan);font-weight:560;padding:4px 0}
.rescue-report pre{white-space:pre-wrap;overflow:auto;max-height:19rem;margin:7px 0 0}
.rescue-agents{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding-top:6px}
.rescue-agents>div{border:1px solid var(--border);border-radius:7px;background:var(--surface);padding:8px 11px}
.rescue-agents p{margin-top:3px}
#rescue-output:empty,#rescue-estimate:empty{display:none}
@container(max-width:720px){
 .rescue-form{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
 .rescue-form label{grid-column:span 1}
 .rescue-form label:nth-child(4){grid-column:span 3}
}
@container(max-width:490px){
 .rescue .panel-body,.rescue-report{padding:12px}
 .rescue-form{grid-template-columns:repeat(2,minmax(0,1fr))}
 .rescue-form label:nth-child(3),.rescue-form label:nth-child(4),.rescue-form button{grid-column:span 2}
 .rescue-agents{grid-template-columns:minmax(0,1fr)}
}
`;

export const RESCUE_CLIENT = String.raw`
const rescueReasons={quota:'Usage limit',context:'Context full',interrupted:'Interrupted'};
let rescueDraft;
function rescueScope(feed){
  return JSON.stringify([state.dataEpoch,state.project,feed.revision,feed.reason,feed.items.map(item=>[item.sessionId,item.revision])]);
}
function rescueInput(form){
  const preferred=field(form,'preferred');
  const tools=preferred?[preferred,...checkRecipients.filter(tool=>tool!==preferred)]:checkRecipients.slice();
  return {from:field(form,'from'),reason:field(form,'reason'),query:field(form,'query'),tools,
    remainingTokens:Number(form.get('remainingTokens')),reserveTokens:Number(form.get('reserveTokens'))};
}
function rescueEstimate(input){
  const amount=input.remainingTokens-input.reserveTokens;
  const rule=input.reason==='quota'?'Skip the interrupted agent.':'A fresh chat with the same agent can qualify.';
  return '<strong class="'+(amount>0?'cyan':'amber')+'">'+fmt(Math.max(0,amount))+' tokens for the handoff</strong> · '+
    (amount>0?'First fit in preference order. '+rule:'The reply reserve uses all available space. Try a fresh destination session.');
}
function editRescue(event){
  const form=event.target.form,draft=rescueDraft;
  if(form?.dataset.form!=='rescue'||!draft||draft.demo)return;
  const values=new FormData(form);
  draft.input=rescueInput(values);
  draft.preferred=field(values,'preferred');
  draft.result=null;
  $('rescue-output').textContent='';
  $('rescue-estimate').innerHTML=rescueEstimate(draft.input);
}
function rescuePanel(feed){
  const demo=!!feed.reason||!feed.items.length,scope=rescueScope(feed);
  if(rescueDraft?.scope!==scope){
    const source=feed.items[0];
    rescueDraft={scope,demo,preferred:'',input:demo?{demo:true}:{
      from:checkRecipients.includes(source.sourceTool)?source.sourceTool:'codex',reason:'quota',query:source.title,
      remainingTokens:900,reserveTokens:512,tools:checkRecipients.slice()}};
  }
  const {input,preferred,result}=rescueDraft;
  const options=(keys,current,display)=>keys.map(key=>'<option value="'+esc(key)+'" '+(current===key?'selected':'')+'>'+esc(display(key))+'</option>').join('');
  const tokens=(name,label,min)=>'<label>'+label+'<input name="'+name+'" type="number" min="'+min+'" max="2000000" required value="'+esc(input[name])+'"></label>';
  $('main').addEventListener('input',editRescue);
  const body=demo?'<div class="check-share"><p>Try a sample checkout task after Codex hits its usage limit. See which agent can receive the full handoff with room to reply.</p>'+
    action('rescue-example',result?'Close sample':'Try a rescue','primary')+'</div><p class="small muted">Uses example data in isolation. Your project and agents stay untouched.</p>':
    '<p>Enter the space left in the destination chat. Keep some tokens for the reply.</p>'+
    '<form class="rescue-form" data-form="rescue" data-id="'+esc(state.project)+'" autocomplete="off">'+
    '<label>Interrupted agent<select name="from">'+options(checkRecipients,input.from,hostName)+'</select></label>'+
    '<label>Stop reason<select name="reason">'+options(Object.keys(rescueReasons),input.reason,key=>rescueReasons[key])+'</select></label>'+
    '<label>Preferred destination<select name="preferred"><option value="">First that fits</option>'+options(checkRecipients,preferred,hostName)+'</select></label>'+
    '<label>Task to resume<input type="search" name="query" required maxlength="320" value="'+esc(input.query)+'" placeholder="Task, file or issue"></label>'+
    tokens('remainingTokens','Tokens left',1)+tokens('reserveTokens','Reply reserve',0)+submit('Find a fit')+'</form>'+
    '<p class="small muted" id="rescue-estimate">'+rescueEstimate(input)+'</p>';
  return panel('Resume after a limit','<div class="panel-body stack">'+body+
    '<div id="rescue-output" role="status">'+(result?rescueReport(result,demo):'')+'</div></div>',
    chip(demo?'Synthetic example':'Context guard','cyan'),'rescue');
}
function rescueExplanation(row,result){
  if(row.status==='over-budget'){
    const shortfall=row.requiredTokens+result.reserveTokens-result.remainingTokens;
    return shortfall>0&&row.budget===result.availableTokens?'Free up '+fmt(shortfall)+' more tokens in the destination or shorten the checkpoint.':
      'Review the saved agent and project limits, or shorten the checkpoint.';
  }
  return {ready:'Fits the available space.',interrupted:'Skipped because this agent hit its usage limit.',
    blocked:'Review agent participation in Setup.',disabled:'Review handoff access in Brain controls.'}[row.status]??
    protectedRemedy({protected:row});
}
function rescueReport(result,demo){
  const {rows,selected,source}=result;
  const ready=rows.filter(row=>row.status==='ready').length;
  const fit=result.status==='ready'&&selected;
  const route=tool=>'<span class="relay-author">'+toolMark(tool)+esc(hostName(tool))+'</span>';
  const statuses={'no-match':'Try the exact file path or issue number from a shared task.',
    ambiguous:'Several tasks match. Narrow the search with a file path or issue number.',
    blocked:'Check agent access in Setup and Brain controls.',off:'Choose a relay source in Project sharing.',
    paused:'Enable project participation in Setup.',disabled:'Enable context assembly and shared checkpoints in Setup.'};
  const problem=rows.find(row=>!['blocked','disabled','interrupted'].includes(row.status));
  const advice=statuses[result.status]??(problem?rescueExplanation(problem,result):'Review agent access or try a different destination.');
  const choices=rows.length&&['ready','held','blocked'].includes(result.status)?'<details class="small"><summary>Destinations · '+fmt(ready)+' of '+fmt(rows.length)+' fit</summary>'+
    '<div class="rescue-agents">'+rows.map(row=>'<div><strong>'+esc(hostName(row.tool))+'</strong>'+
      (row.requiredTokens?' · '+fmt(row.requiredTokens)+' required / '+fmt(row.budget)+' available':'')+
      '<p class="'+(row.status==='ready'?'green':'muted')+'">'+esc(rescueExplanation(row,result))+'</p></div>').join('')+'</div></details>':'';
  const open=!demo&&source?action('relay-open','Open source','quiet','data-id="'+esc(source.sessionId)+'"'):'';
  if(!fit)return '<div class="rescue-report"><div class="row"><strong class="amber">Handoff held</strong>'+open+'</div>'+
    '<p>'+esc(advice)+'</p>'+choices+'</div>';
  const meter=[fit.tokens,result.reserveTokens,fit.headroom].map(n=>'<i '+(n>0?'style="flex:'+Number(n)+'"':'hidden')+'></i>').join('');
  return '<div class="rescue-report"><div class="row"><strong class="rescue-route">'+route(result.from)+'<span class="muted">→</span>'+route(fit.tool)+'</strong>'+
    (demo?chip('Example only'):action('rescue-copy','Copy resume text','primary'))+'</div>'+
    '<p><strong>'+esc(source?.title)+'</strong> · '+fmt(fit.items)+' items kept · '+fmt(fit.baselineTokens)+' full → <strong class="cyan">'+fmt(fit.tokens)+' compact tokens</strong></p>'+
    '<div class="rescue-budget"><div class="rescue-meter" aria-hidden="true">'+meter+'</div>'+
    '<div class="row small"><span class="cyan">'+fmt(fit.tokens)+' handoff</span><span style="color:var(--blue)">'+fmt(result.reserveTokens)+' reserved for reply</span>'+
    '<span class="muted">'+fmt(fit.headroom)+' spare</span></div></div>'+
    '<p class="small muted">Estimated token counts. '+(demo?'This preview uses a sample session.':'Review the text and paste it into the destination chat. No agent has started.')+'</p>'+
    choices+'<details class="small"><summary>Review protected text</summary><pre tabindex="0">'+esc(fit.markdown)+'</pre></details></div>';
}
async function fetchRescue(draft,input){
  const viewEpoch=state.viewEpoch;
  const current=()=>state.view==='relay'&&state.viewEpoch===viewEpoch&&draft===rescueDraft&&input===draft.input&&activeRelay()&&rescueScope(activeRelay())===draft.scope;
  if(!current())throw new Error('Refresh the relay and try again.');
  const revision=state.relay.revision;
  const result=await api('handoff-rescue',json(draft.demo?{demo:true}:{...input,expectedRevision:revision}));
  const source=result.source;
  if(!current()||(!draft.demo&&(result.projectId!==state.project||result.revision!==revision||
      (source&&!state.relay.items.some(item=>item.sessionId===source.sessionId&&item.revision===source.revision))||
      (result.status==='ready'&&(!source||!result.selected?.markdown||!input.tools.includes(result.selected.tool)||
        (input.reason==='quota'&&input.from===result.selected.tool)))))){
    throw new Error('The task or sharing settings changed. Check again.');
  }
  return result;
}
function rescueError(draft,message){
  if(draft!==rescueDraft)return;
  draft.result=null;
  const output=$('rescue-output');
  if(output)output.textContent=message;
}
async function runRescue(form){
  const draft=rescueDraft;
  if(!draft||draft.demo!==(form===undefined))throw new Error('Refresh the session relay before trying again.');
  if(draft.demo&&draft.result){draft.result=null;return '';}
  if(form){draft.input=rescueInput(form);draft.preferred=field(form,'preferred');}
  const input=draft.input;
  rescueError(draft,'');
  try{
    if(!draft.demo&&!input.query)throw new Error('Enter a task to resume.');
    draft.result=await fetchRescue(draft,input);
    return '';
  }catch(error){rescueError(draft,error.message);throw error;}
}
async function copyRescue(){
  const draft=rescueDraft,prior=draft?.result;
  if(draft?.demo||prior?.status!=='ready')throw new Error('Find a matching destination before copying.');
  let fresh;
  try{
    fresh=await fetchRescue(draft,draft.input);
    if(draft.result!==prior||JSON.stringify(prior)!==JSON.stringify(fresh))throw new Error('The handoff changed. Check again before copying.');
  }catch(error){rescueError(draft,'The preview could not be confirmed. Check again before copying.');throw error;}
  await clipboard(fresh.selected.markdown);
  return 'Resume text copied.';
}
`;
