export const RECALL_CSS = String.raw`
.brain-grid{display:grid;grid-template-columns:minmax(330px,.86fr) minmax(0,1.3fr);gap:18px;align-items:start}
.brain-grid .panel{min-width:0}.brain-grid .panel-body,.brain-preview{padding:18px}
.brain-grid h2{font-size:1.06rem}.brain-grid .small{font-size:.86rem}
.brain-grid label{display:grid;gap:6px;font-size:.87rem;min-width:0;font-weight:550}
.brain-grid input,.brain-grid select{min-width:0;max-width:100%;width:100%;padding:9px 10px}
.rule-fields{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.rule-toggle{display:flex!important;align-items:center;justify-content:space-between;gap:14px;border-bottom:1px solid var(--border);padding:12px 0;cursor:pointer}
.rule-toggle small{display:block;font-size:.8rem;font-weight:400;color:var(--muted);margin-top:3px}
.rule-toggle input[type=checkbox]{appearance:none;position:relative;flex:0 0 38px;width:38px;height:22px;min-height:0;margin:0;padding:0;border-radius:25px;border:1px solid var(--strong);background:var(--raised);cursor:pointer}
.rule-toggle input:after{content:"";position:absolute;top:3px;left:3px;height:14px;width:14px;border-radius:100%;background:var(--muted)}
.rule-toggle input[type=checkbox]:checked{background:var(--cyan);border-color:var(--cyan)}
.rule-toggle input:checked:after{left:19px;background:var(--ground)}
.brain-preset{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:18px}
.brain-preset button{display:flex;gap:13px;align-items:center;text-align:left;color:var(--ink);background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px;cursor:pointer;font:inherit}
.brain-preset svg,.quality-action svg{color:var(--cyan);flex:none}
.brain-preset strong,.brain-preset small{display:block}.brain-preset small{color:var(--muted);margin-top:3px;font-size:.81rem}
.brain-preset button:is([aria-pressed=true],:hover){border-color:var(--cyan);background:color-mix(in srgb,var(--cyan) 7%,var(--surface))}
.brain-compare{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.brain-compare>div,.screen-key{border-radius:10px;background:var(--raised);border:1px solid var(--border);padding:13px}
.brain-compare>div:last-child{border-color:color-mix(in srgb,var(--cyan) 52%,var(--border));background:color-mix(in srgb,var(--cyan) 6%,var(--surface))}
.brain-compare strong{display:block;letter-spacing:-.035em;font-size:1.55rem;margin:6px 0;font-variant-numeric:tabular-nums}
.brain-compare strong small{font-size:.8rem;font-weight:400;color:var(--muted);letter-spacing:0}
.screen-key{display:grid;grid-template-columns:108px 1fr;align-items:center;gap:22px;background:transparent}
.screen-ring{position:relative;display:grid;place-items:center}.screen-ring svg{width:100%;height:auto}
.screen-ring div{position:absolute;text-align:center}.screen-ring strong{font-size:1.55rem;line-height:1.2;display:block}
.screen-key ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.screen-key li{display:grid;grid-template-columns:10px 1fr auto;align-items:center;gap:8px;font-size:.84rem}
.screen-key i{width:9px;height:9px;border-radius:3px;background:var(--cyan)}
.brain-callout summary{cursor:pointer;font-weight:600}.brain-callout p{margin:6px 0;overflow-wrap:anywhere}.brain-callout ol{padding-inline-start:21px}.brain-callout li{padding:4px;overflow-wrap:anywhere}
.brain-result{border-top:1px solid var(--border);padding-block:11px;overflow-wrap:anywhere;line-height:1.45}
.brain-result p{margin:5px 0}.brain-result .mono{font-size:.79rem}
.brain-preview{border-top:1px solid var(--border)}
.brain-save{width:100%;justify-content:center}
.brain-preview pre{max-height:295px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.brain-callout{border-inline-start:3px solid var(--amber);padding:10px 14px;font-size:.86rem;background:color-mix(in srgb,var(--amber) 7%,var(--surface))}
.brain-grid .stack{gap:14px}.brain-grid+#view-status:not(:empty){position:static}.brain-grid .actions{flex-wrap:wrap}
@media(max-width:1020px){.brain-grid{grid-template-columns:1fr}.brain-preset button{display:block}.brain-preset svg{margin-bottom:4px}}
@media(max-width:620px){.brain-preset{gap:6px}.brain-preset button{padding:10px;text-align:center;font-size:.85rem}.brain-preset small{display:none}.brain-grid .panel-body,.brain-preview{padding:12px}.rule-fields{gap:9px}.screen-key{gap:12px;grid-template-columns:80px 1fr}.brain-compare>div{padding:9px}.brain-compare strong small{display:block}}
`;
export const RECALL_CLIENT = String.raw`
const recallPresets={
  balanced:{ageDays:0,importance:0,sources:false,conflicts:false,diversify:false,tests:false},
  evidence:{ageDays:0,importance:0,sources:true,conflicts:true,diversify:true,tests:true},
  recent:{ageDays:30,importance:50,sources:false,conflicts:true,diversify:true,tests:true}
};
function newRecallDraft(snapshot){
  return {project:state.project,revision:snapshot.revision,tool:'codex',query:'',preview:null,
    rules:{...recallPresets.balanced,...snapshot.recall,agents:arr(snapshot.recall?.agents).map(a=>({...a}))}};
}
function draftRules(d){
  return d.rules.agents.length||!matchesPreset(d,'balanced')?d.rules:null;
}
function matchesPreset(d,name){return Object.entries(recallPresets[name]).every(([key,value])=>d.rules[key]===value);}
function recallPreset(name){
  const d=state.recallDraft;
  if(!d||state.pending||!Object.hasOwn(recallPresets,name))return;
  Object.assign(d.rules,recallPresets[name]);d.preview=null;render();$('preset-'+name)?.focus();
  status('Project filters staged. Agent limits are unchanged.');
}
function clearReceiver(){
  const d=state.recallDraft;if(!d||state.pending)return;
  d.rules.agents=d.rules.agents.filter(a=>a.tool!==d.tool);d.preview=null;render();$('recall-tool')?.focus();
  status('Project limits restored in this draft. Save to apply.');
}
function recallToggle(name,label,description,on){
  return '<label class="rule-toggle"><span>'+esc(label)+'<small>'+esc(description)+'</small></span>'+
    '<input type="checkbox" role="switch" name="'+name+'" '+(on?'checked':'')+'></label>';
}
function recallNumber(name,label,value,min,max){
  return '<label>'+esc(label)+'<input type="number" required name="'+name+'" min="'+min+'" max="'+max+'" step="1" value="'+esc(value)+'"></label>';
}
function readRecallInput(input){
  const d=state.recallDraft;
  if(!d||!input.closest('[data-form="recall-controls"]')||!input.name)return;
  d.preview=null;
  const name=input.name,value=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(name==='tool'){
    d.tool=value;render();$('recall-tool')?.focus();return;
  }
  if(name==='query')d.query=value;
  else if(['entries','tokens','handoffs'].includes(name)){
    let receiver=d.rules.agents.find(a=>a.tool===d.tool);
    if(!receiver){
      const limits=state.policy.policy.context;
      receiver={tool:d.tool,entries:limits.maxEntries,tokens:limits.maxTokens,handoffs:true};d.rules.agents.push(receiver);
    }
    receiver[name]=value;
  }else if(Object.hasOwn(recallPresets.balanced,name))d.rules[name]=value;
  for(const key of Object.keys(recallPresets))$('preset-'+key)?.setAttribute('aria-pressed',String(matchesPreset(d,key)));
  if($('recall-output'))$('recall-output').innerHTML=recallOutput(d);
  if($('recall-status'))$('recall-status').textContent=recallDirty(d)?'Unsaved changes':'Saved settings';
}
function recallDirty(d){return JSON.stringify(draftRules(d))!==JSON.stringify(state.policy.policy.recall??null);}
async function applyRecallForm(form,target,button){
  const d=state.recallDraft;
  if(!d||d.revision!==state.policy?.policy.revision||d.project!==state.project||Number(target.dataset.id)!==d.revision)
    throw new Error('Reload the project settings before continuing.');
  const recall=draftRules(d);
  const stamp=JSON.stringify([d.query,d.tool,recall]);
  if(button?.value==='save'){
    await saveProjectPolicy({kind:'set-recall',recall});
    if(state.view==='recall'&&d.project===state.project)state.recallDraft={...newRecallDraft(state.policy.policy),query:d.query,tool:d.tool};
    return 'Brain controls saved. Connected clients use them on the next brief.';
  }
  if(!d.query.trim())throw new Error('Enter a task or file to preview a brief.');
  const result=await api('recall-preview',json({expectedRevision:d.revision,tool:d.tool,query:d.query.trim(),recall}));
  if(result.revision!==d.revision||result.projectId!==state.project||d!==state.recallDraft||
    stamp!==JSON.stringify([d.query,d.tool,draftRules(d)]))throw new Error('The draft changed. Preview it again.');
  d.preview=result;
  return 'Preview updated. No settings were saved.';
}
function recallRing(counts){
  if(!counts||!counts.inspected)return '';
  const bands=[['Eligible',counts.eligible,'--cyan'],['Conflicting',counts.conflicts,'--pink'],['Outside age limit',counts.age,'--blue'],
    ['Missing source',counts.source,'--amber'],['Low importance',counts.importance,'--muted']];
  let offset=0;
  const arcs=bands.map(([,n,color])=>{
    const portion=100*n/counts.inspected;
    const arc='<circle cx="55" cy="55" r="47" fill="none" stroke="var('+color+')" stroke-width="10" pathLength="100" stroke-dasharray="'+portion+' '+(100-portion)+'" stroke-dashoffset="'+(-offset)+'"/>';
    offset+=portion;return n?arc:'';
  }).join('');
  return '<div class="screen-key"><div class="screen-ring"><svg viewBox="0 0 110 110" aria-hidden="true"><g transform="rotate(-90 55 55)">'+arcs+
    '</g></svg><div><strong>'+fmt(counts.inspected)+'</strong><small class="muted">reviewed</small></div></div><ul>'+
    bands.map(([title,n,color])=>'<li><i style="background:var('+color+')"></i><span>'+title+'</span><strong>'+fmt(n)+'</strong></li>').join('')+'</ul></div>';
}
function recallOutput(d){
  if(!d.preview)return empty('Test the next brief','Enter a task above. Compare the saved rules with your draft before applying changes.');
  const {current,proposed}=d.preview;
  const stat=(title,p)=>'<div><span class="small muted">'+title+'</span><strong>'+fmt(p.tokens)+' <small>/ '+fmt(p.budget)+' est. tokens</small></strong>'+
    '<span class="small">'+fmt(p.entries.length)+(p.entries.length===1?' memory':' memories')+(p.handoff?' + handoff':'')+'</span></div>';
  const filters=proposed.filters;
  const issues=filters?.conflicts?'<details class="brain-callout"><summary>Compare conflicting evidence • '+fmt(filters.conflicts)+' held</summary>'+
    '<p>Up to five pairs are shown here for review. Check the original sources before acting.</p>'+
    arr(d.preview.conflicts).map(pair=>'<ol>'+pair.map(row=>'<li>'+esc(row.excerpt)+'<p class="mono cyan">'+esc(row.source||'No source recorded')+'</p></li>').join('')+'</ol>').join('')+'</details>':'';
  return '<div class="stack"><div class="brain-compare">'+stat('Current brief',current)+stat('Proposed brief',proposed)+'</div>'+
    (filters?'<div class="row"><strong>Project memory checks</strong>'+chip(fmt(filters.inspected-filters.eligible)+' withheld')+'</div>'+recallRing(filters):'')+issues+
    '<div><div class="row"><strong>Selected evidence</strong>'+chip(hostName(d.tool))+'</div>'+
    (proposed.entries.length?proposed.entries.map(row=>
      '<div class="brain-result"><div class="row">'+chip(row.category)+
      '<span class="small muted">'+esc(hostName(row.agent))+'</span></div><p>'+esc(row.excerpt)+'</p><span class="mono cyan">'+esc(row.testReference?'Test to verify • '+row.testReference:row.source||'No source recorded')+'</span></div>').join(''):
      '<p class="small muted">'+esc(proposed.handoff?'Only the task handoff fits this brief.':'No eligible memories matched. Check the project files before acting.')+'</p>')+'</div>'+
    [proposed,current].map((p,i)=>'<details><summary>'+ (i?'Current':'Proposed') +' brief text</summary><pre>'+esc(p.markdown||p.warnings.join(' '))+'</pre></details>').join('')+'</div>';
}
function recallPage(){
  const head=heading('Brain controls','Choose what agents recall and test a brief before saving.',view('relay')+view('context','Inspect context'));
  if(state.errors.policy||state.connection==='offline')return head+empty('Project controls unavailable','Refresh to check access.');
  if(!state.policy)return head+empty('Loading project settings','Reading the latest rules.');
  const p=state.policy.policy;
  if(!state.recallDraft||state.recallDraft.project!==state.project||state.recallDraft.revision!==p.revision)state.recallDraft=newRecallDraft(p);
  const d=state.recallDraft,r=d.rules;
  const agent=r.agents.find(a=>a.tool===d.tool);
  const presets=[['balanced','Balanced','All active memories','knowledge'],['evidence','Evidence first','Citations and conflict checks','context'],['recent','Recent work','Last 30 days, importance ≥ 50%','usage']];
  const choices='<div class="brain-preset">'+presets.map(([key,title,detail,icon])=>'<button type="button" data-action="recall-preset" data-preset="'+key+'" id="preset-'+key+'" aria-pressed="'+matchesPreset(d,key)+'">'+hubIcon(icon)+'<span><strong>'+title+'</strong><small>'+detail+'</small></span></button>').join('')+'</div>';
  const rules=panel('Recall rules','<div class="panel-body"><div class="rule-fields">'+
    recallNumber('ageDays','Max age in days',r.ageDays,0,3650)+recallNumber('importance','Min importance (%)',r.importance,0,100)+'</div>'+
    '<p class="small muted">Zero disables a limit. Age starts at creation.</p>'+
    recallToggle('sources','Require a source','Only include memories with recorded references.',r.sources)+
    recallToggle('conflicts','Hold conflicting decisions','Withhold both sides of an active contradiction.',r.conflicts)+
    recallToggle('tests','Find regression tests','Match the handoff file to a recorded test path.',r.tests)+
    recallToggle('diversify','Broaden the evidence','Prefer different files and ideas after the top match.',r.diversify)+
    '<p class="small muted">Applies to project briefs and context packs. Stored records stay intact.</p></div>',chip('Project'));
  const agentPanel=panel('Agent limits','<div class="panel-body stack"><label>Receiving agent<select id="recall-tool" name="tool">'+
    state.policy.tools.map(tool=>'<option value="'+esc(tool)+'" '+(tool===d.tool?'selected':'')+'>'+esc(hostName(tool))+(r.agents.some(a=>a.tool===tool)?' • Custom':'')+'</option>').join('')+'</select></label>'+
    '<div class="rule-fields">'+recallNumber('tokens','Token ceiling',agent?.tokens??p.context.maxTokens,200,12000)+recallNumber('entries','Entry ceiling',agent?.entries??p.context.maxEntries,1,30)+'</div>'+
    recallToggle('handoffs','Include handoffs','Allow eligible session suggestions in briefs and hooks.',agent?.handoffs??true)+
    '<div class="row"><span class="small muted">Project cap • '+fmt(p.context.maxTokens)+' tokens, '+fmt(p.context.maxEntries)+' entries</span>'+action('recall-clear','Use project limits','quiet')+'</div></div>',chip(hostName(d.tool)));
  const preview=panel('Preview impact','<div class="panel-body stack"><div class="relay-search"><input id="recall-query" name="query" aria-label="Task or file" maxlength="2000" placeholder="Task, issue ID or file path" value="'+esc(d.query)+'">'+
    '<button class="btn primary" type="submit" value="preview">Preview brief</button></div><span class="small muted">Simulates a new '+esc(hostName(d.tool))+' connection with a 900-token, six-entry request. Lower limits take priority.</span></div>'+
    '<div class="brain-preview" id="recall-output" aria-live="polite">'+recallOutput(d)+'</div>',chip('Read only'));
  return head+choices+'<form data-form="recall-controls" data-id="'+p.revision+'" class="brain-grid"><div class="stack">'+rules+agentPanel+
    '<div class="row"><span class="small muted" id="recall-status">'+(recallDirty(d)?'Unsaved changes':'Saved settings')+'</span>'+
    '<button class="btn primary" type="button" data-action="recall-save" value="save">Save brain controls</button></div></div>'+preview+'</form>';
}
`;
