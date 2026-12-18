export const BRAIN_HUB_CLIENT = String.raw`
const $ = id => document.getElementById(id);
const arr = value => Array.isArray(value) ? value : [];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt = value => Number.isFinite(value) ? value.toLocaleString() : 'Unavailable';
const clock = new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const time = value => value && Number.isFinite(new Date(value).getTime()) ? clock.format(new Date(value)) : '—';
const isoTime = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString() : 'Unavailable';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const local = document.documentElement.dataset.projectLocal === 'true';
const projectFeatureLimits={crossProjectContext:'Project memory stays scoped to this project.',automaticBriefing:'Automatic briefing requires a legacy analysis session.'};
const workspaceFeatureLimits={projectFileActivity:'Open a project workspace to observe project files.',exactConversationCapture:'Open a project workspace to control exact conversation capture.'};
const featureLimit = id => (local?projectFeatureLimits:workspaceFeatureLimits)[id];
const nav = {overview:'Overview',...(local?{relay:'Session relay'}:{}),sessions:'Sessions',room:'Collaboration',knowledge:'Knowledge',...(local?{recall:'Brain controls'}:{}),context:'Context',learning:'Learning',...(local?{files:'Files',workspaces:'Workspaces'}:{}),models:'Models',usage:'Usage',setup:'Setup'};
const labels = {codex:'Codex','claude-code':'Claude Code',opencode:'OpenCode','deepseek-harness':'DeepSeek Harness',vscode:'VS Code / Copilot',cline:'Cline','kilo-code':'Kilo Code',openclaw:'OpenClaw',user:'Operator'};
const hostName = value => Object.hasOwn(labels,value) ? labels[value] : value ?? 'Unknown host';
const state = {relay:null,view:'overview',project:'',overview:null,server:null,connection:'connecting',errors:{},graph:null,features:null,integrations:null,
  nativeConnection:null,nativeThreads:null,nativeThread:null,nativeArchived:false,nativeListCursor:null,nativeThreadCursor:null,sessions:null,session:null,sessionBefore:null,sessionCheckpoint:null,sessionExact:null,usage:null,sources:null,source:null,evidence:null,teachDraft:'',profile:null,feedback:null,hub:null,documents:null,docPage:1,room:null,context:null,contextInput:null,comparison:null,skill:null,skillInput:null,
  picked:null,memory:null,focus:false,inspector:'record',graphMode:'graph',listing:false,events:[],cursor:undefined,journalId:undefined,
  live:false,recording:false,journalGap:false,replayId:null,replayExpired:false,motionPaused:false,motionStarted:0,pulseIds:[],pending:false,message:'',messageError:false,
  dataEpoch:0,viewEpoch:0,graphEpoch:0,graphFilter:'all',search:null,lessonFrom:null,policy:null,policySelection:null,managedSkills:null,managedSkillPlan:null,presence:null,connections:null,growth:null,directory:null};
let timer, polling=false, pollAgain=false, failures=0, polls=0;
let controller;
const list = (content,attributes='',classes='') => '<ul class="list '+classes+'" '+attributes+'>'+content+'</ul>';
const chip = (text,tone='') => '<span class="chip '+tone+'">'+esc(text)+'</span>';
const btn = (text, attrs='', kind='') => '<button type="button" class="btn '+kind+'" '+attrs+'>'+esc(text)+'</button>';
const submit = (text, kind='primary') => '<button type="submit" class="btn '+kind+'" '+(state.pending?'disabled':'')+'>'+esc(text)+'</button>';
const panel = (title, content, meta='', cls='') => '<section class="panel '+cls+'"><div class="panel-head"><h2>'+esc(title)+'</h2>'+meta+'</div>'+content+'</section>';
const heading = (title, body, actions='') => '<div class="page-head"><div><h1 id="title" tabindex="-1">'+esc(title)+'</h1><p class="small muted">'+esc(body)+'</p></div><div class="actions">'+actions+'</div></div>';
const empty = (title, detail, action='') => '<div class="empty"><strong>'+esc(title)+'</strong><p class="small">'+esc(detail)+'</p>'+(action?'<div class="actions">'+action+'</div>':'')+'</div>';
const fact = (label,value) => '<div><dt>'+esc(label)+'</dt><dd>'+esc(value ?? 'Unavailable')+'</dd></div>';
const error = (key, fallback) => state.errors[key] ? empty('Could not load '+fallback,state.errors[key],btn('Retry','data-action="refresh"')) : '';
const action = (id,text,kind='',extra='') => btn(text,'data-action="'+id+'" '+extra,kind);
const view = (id,text=nav[id]) => btn(text,'data-view="'+id+'"','quiet');
const json = body => ({method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}});
const retryKeys=new Map();
async function hubWrite(route,input){
  const id=route+'\n'+JSON.stringify(input);
  if(!retryKeys.has(id)){
    if(retryKeys.size>=40)retryKeys.delete(retryKeys.keys().next().value);
    retryKeys.set(id,crypto.randomUUID());
  }
  try{
    const result=await api(route,json({...input,key:retryKeys.get(id)}));
    retryKeys.delete(id);return result;
  }catch(failure){
    if(failure.status&&failure.status<500)retryKeys.delete(id);
    throw failure;
  }
}
function status(message='',isError=false){
  state.message=message;state.messageError=isError;
  const target=$('view-status');
  if(target){target.textContent=message;target.dataset.error=String(isError);}
}
function projectQuery(extra={}){
  return '?'+new URLSearchParams({...extra,...(state.project?{project:state.project}:{})});
}
async function api(route,options={}){
  const {timeoutMs=6500,...request}=options;
  const timeout=AbortSignal.timeout(timeoutMs);
  const signal=request.signal ? AbortSignal.any([request.signal,timeout]) : timeout;
  const pinned=local&&(state.server?.project?.id??state.overview?.projectKit?.projectId);
  const headers={Accept:'application/json',...request.headers,...(pinned&&(request.method==='POST'||route.split('?')[0]==='directory'||route==='sessions/relay')?{'X-Shadow-Brain-Project':pinned}:{})};
  const response=await fetch('/api/workspace/'+route,{...request,signal,cache:'no-store',headers});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data){
    const failure=new Error(data?.error ?? 'Workspace request returned HTTP '+response.status+'.');
    failure.status=response.status;failure.code=data?.code;throw failure;
  }
  return data;
}
function validStatus(data){
  return data&&typeof data.version==='string'&&/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(data.version)&&
    typeof data.serverInstanceId==='string'&&data.serverInstanceId.length>0&&['project','shared','demo'].includes(data.mode)&&
    (data.mode!=='project'||typeof data.project?.id==='string'&&typeof data.project.name==='string')&&
    ['ready','error','initializing'].includes(data.storage?.status)&&data.capabilities?.memory===true;
}
function validOverview(data){return data&&typeof data.version==='string'&&Array.isArray(data.projects)&&data.totals&&data.projectKit;}
function scopeName(){return state.overview?.projectKit?.projectName ?? arr(state.overview?.projects).find(project=>project.id===state.project)?.name ?? (state.project||'All projects');}
function renderChrome(){
  const selector=$('project');
  const projects=arr(state.overview?.projects);
  const fixed=state.overview?.projectKit?.projectId;
  const options=(fixed?'':'<option value="">All projects</option>')+projects.map(project=>'<option value="'+esc(project.id)+'">'+esc(project.name)+'</option>').join('');
  if(selector.dataset.options!==options){selector.innerHTML=options||'<option value="">Loading…</option>';selector.dataset.options=options;}
  selector.disabled=!!fixed||!state.overview||state.pending;
  selector.value=state.project;
  const connection=$('connection');
  const connected=state.connection==='reachable';
  const isDemo=state.overview?.demo===true||state.server?.mode==='demo';
  connection.className='chip '+(connected?'green':state.connection==='connecting'?'':'amber');
  connection.innerHTML='<i class="dot" aria-hidden="true"></i> '+(connected?(isDemo?'Demo workspace · Example data':'Workspace reachable'):state.connection==='connecting'?'Connecting to workspace':'Workspace unavailable');
  const notice=$('notice');
  notice.textContent=state.connection==='offline'?'The local workspace did not respond. Keep this tab open while the launcher restarts the server, or refresh to retry. '+(state.overview?'Showing the last loaded snapshot.':''):
    state.errors.overview||state.server?.storage?.status==='error'?'The server responded, but the memory store is unavailable. '+(state.errors.overview||state.server.storage.error||''):
    state.replayExpired?'The selected replay record is outside the loaded history. Choose another record or return to latest.':
    state.journalGap?'Some activity expired before this page could read it. The timeline shows retained records.':liveStream.notice??'';
  $('scope-note').textContent=state.overview?(fixed?'Project-local workspace · ':'Global workspace · ')+scopeName()+(state.overview.version?' · v'+state.overview.version:''):'';
  const buttons=hubNavigation();
  if($('nav').dataset.buttons!==buttons){
    const bar=$('nav');bar.innerHTML=buttons;bar.dataset.buttons=buttons;
    const selected=bar.querySelector('[aria-current]');
    if(selected&&bar.scrollWidth>bar.clientWidth)bar.scrollLeft=selected.offsetLeft-bar.offsetLeft-16;
  }
}
function resetScope(){
  resetOverviewEvidence();
  resetProjectFiles();
  clearTopologyActivity();
  state.dataEpoch++;state.viewEpoch++;state.graph=null;state.picked=null;state.memory=null;state.focus=false;state.context=null;
  state.usageFilters=null;state.usagePage=0;
  state.comparison=null;state.contextInput=null;state.hub=null;state.documents=null;state.room=null;state.profile=null;state.feedback=null;
  state.skill=null;state.skillInput=null;state.search=null;state.events=[];state.cursor=undefined;state.journalId=undefined;state.lessonFrom=null;
  state.replayId=null;state.replayExpired=false;state.journalGap=false;state.pulseIds=[];state.motionStarted=0;
  state.recallDraft=null;state.relay=null;state.policy=null;state.policySelection=null;state.managedSkills=null;state.managedSkillPlan=null;
  if(typeof observedPulses!=='undefined'){observedPulses.clear();dockTool=null;dockSession=null;dockPinned=false;clearTimeout(dockPresenceTimer);}
  state.presence=null;state.connections=null;state.growth=null;growthDay=null;state.directory=null;portfolio.selected=null;portfolio.epoch++;stopDirectoryWatch();stopDirectoryRecent();
  nativeFollow=null;invalidateNativeRequest();state.nativeConnection=null;state.nativeThreads=null;state.nativeThread=null;state.nativeListCursor=null;state.nativeThreadCursor=null;state.nativeArchived=false;state.sessions=null;state.session=null;state.sessionBefore=null;state.sessionCheckpoint=null;state.sessionExact=null;state.usage=null;state.sources=null;state.source=null;state.evidence=null;state.teachDraft='';
  state.graphEpoch++;state.graphFilter='all';state.listing=false;graphCamera=defaultCamera();
}
function updateOverview(value){
  const fixed=value.projectKit?.projectId;
  const next=fixed ?? (arr(value.projects).some(project=>project.id===state.project)?state.project:'');
  if(next!==state.project){state.project=next;resetScope();}
  state.overview=value;
}
function installTelemetry(page){
  if(!page.liveEnabled){
    clearTopologyActivity();
    state.events=[];state.cursor=undefined;state.journalId=undefined;state.live=false;state.recording=page.recordingEnabled;state.replayId=null;state.replayExpired=false;state.pulseIds=[];
    return;
  }
  state.live=true;state.recording=page.recordingEnabled;
  const journalChanged=page.gap||page.reset||(state.journalId&&state.journalId!==page.journalId);
  if(journalChanged){
    clearTopologyActivity();
    state.events=[];state.journalGap=!!page.gap;state.pulseIds=[];
  }
  const hasHistory=state.cursor!==undefined;
  const unique=new Map(state.events.map(event=>[event.id,event]));
  const added=arr(page.events).filter(event=>!unique.has(event.id));
  for(const event of added)unique.set(event.id,event);
  if(added.length||unique.size!==state.events.length)state.events=[...unique.values()].sort((a,b)=>a.sequence-b.sequence).slice(-200);
  state.cursor=page.cursor;
  state.journalId=page.journalId;
  if(state.replayId&&!state.events.some(event=>event.id===state.replayId))state.replayExpired=true;
  if(state.suppressLivePulse){state.suppressLivePulse=false;clearTopologyActivity();return;}
  if(hasHistory&&!journalChanged&&!page.hasMore&&typeof noteAgentActivity==='function')noteAgentActivity(added);
  if(hasHistory&&!journalChanged&&!page.hasMore&&state.view==='overview'&&state.graphMode==='graph'&&!state.replayId&&!state.motionPaused&&!reduced.matches){
    const now=Date.now();
    const fresh=added.filter(event=>{
      const age=now-Date.parse(event.timestamp);
      return exchangeKey(event)&&age>=0&&age<=6500;
    });
    if(fresh.length){state.pulseIds=fresh.slice(-4).map(event=>event.id);state.motionStarted=performance.now();}
  }
}
async function refresh(manual=false,areas=null){
  if(document.hidden&&!manual)return;
  clearTimeout(timer);
  if(polling){if(areas)queueLive(areas);else pollAgain ||= manual;return;}
  polling=true;
  controller=new AbortController();
  const signal=controller.signal;
  const options={signal};
  try{
    const scope=state.view;
    if(state.sessionExact&&areas?.has('connections')){state.sessionExact=null;render(true);}
    const needsHealth=!areas||!state.server,needsSummary=!areas||areas.has('graph');
    const [health,summary]=await Promise.allSettled([
      needsHealth?api('status',options):state.server,
      needsSummary?api('overview',options):state.overview,
    ]);
    if(signal.aborted)return;
    const old=state.server?.serverInstanceId;
    const healthOk=health.status==='fulfilled'&&validStatus(health.value);
    const summaryOk=summary.status==='fulfilled'&&validOverview(summary.value);
    if(healthOk){
      const next=health.value;
      if(old&&next.serverInstanceId&&old!==next.serverInstanceId){resetScope();state.features=null;state.integrations=null;}
      state.server=next;
    }
    const reachable=healthOk||summaryOk;
    state.connection=reachable?'reachable':'offline';
    if(summaryOk){updateOverview(summary.value);delete state.errors.overview;}
    else if(reachable)state.errors.overview=summary.reason?.message??'The workspace returned an invalid overview.';
    renderChrome();
    if(!reachable){invalidateRelay();failures++;state.pulseIds=[];stopOverviewEvidence();drawGraph();updateOverviewEvidence(false);updateAgentDock();if(state.sessionExact||['setup','workspaces','relay','overview','context'].includes(state.view)||!$('title'))render(true);return;}
    failures=0;
    polls++;
    const epoch=state.dataEpoch,graphEpoch=state.graphEpoch,directoryEpoch=portfolio.epoch;
    const params=new URLSearchParams(projectQuery({limit:'200'}).slice(1));
    if(state.cursor!==undefined)params.set('cursor',state.cursor);
    if(state.journalId)params.set('journalId',state.journalId);
    const wanted=area=>!areas||areas.has(area);
    const jobs=[];
    if(local&&scope==='overview'&&!state.directory&&state.server?.project?.id)jobs.push(['directory',api('directory',options)]);
    if(local&&scope==='overview'&&!portfolio.timer)directoryPoll();
    const lastGrowthDay=state.growth?.memory?.days?.at(-1)?.date;
    if(local&&scope==='overview'&&(manual||!state.growth||wanted('graph')||wanted('hub')||wanted('policy')||lastGrowthDay!==new Date().toISOString().slice(0,10)))jobs.push(['growth',api('growth',options)]);
    if(local&&(['relay','overview'].includes(scope)||state.context?.relay||state.comparison?.adaptive?.relay)&&!state.pending&&(!areas||['policy','connections','sessions','features'].some(wanted))){
      jobs.push(['relay',api('sessions/relay',options)]);
    }
    if(local&&scope==='setup'&&!state.pending&&(!areas||wanted('policy')||wanted('presence')||wanted('connections')))jobs.push(['connections',api('connections',options)]);
    if(local&&wanted('presence')&&dockVisible(scope))jobs.push(['presence',api('presence',options)]);
    if(local&&(wanted('policy')||scope==='setup'&&wanted('sessions'))&&!state.pending&&
      (['setup','sessions','context','overview','relay','recall'].includes(scope)||state.context))jobs.push(['policy',api('project-policy',options)]);
    if(wanted('telemetry'))jobs.push(['telemetry',api('telemetry?'+params,options)]);
    if(local&&wanted('usage')&&['models','usage','sessions','overview'].includes(scope))jobs.push(['usage',api('usage',options)]);
    if(local&&wanted('sessions')&&(dockVisible(scope)||scope==='setup')&&!state.pending){
      jobs.push(['sessions',api('sessions',options)]);
      if(scope==='sessions'&&state.session)jobs.push(['session',api('sessions/'+state.session.session.id+(state.sessionBefore?'?before='+encodeURIComponent(state.sessionBefore):''),options)]);
    }
    if(local&&wanted('feedback')&&scope==='learning'&&!state.pending)jobs.push(['feedback',api('project-feedback',options)]);
    if(local&&wanted('sources')&&scope==='knowledge'&&!state.pending){
      jobs.push(['sources',api('sources',options)]);
      if(state.source)jobs.push(['source',api('sources/'+encodeURIComponent(state.source.id),options)]);
    }
    if(wanted('graph')&&(!state.graph||manual||(scope==='overview'&&(areas||polls%3===0||state.graph.totalMemories!==state.overview?.quality?.total))))jobs.push(['graph',api('graph'+projectQuery({limit:graphMemoryLimit,...(state.picked?.startsWith('memory:')?{memory:state.picked.slice(7)}:{})}),options)]);
    if(wanted('features')&&(!state.features||manual||areas||scope==='setup'||state.sessionExact))jobs.push(['features',api('features',options)]);
    if(local&&wanted('hub')&&state.server?.capabilities?.hub!==false&&!state.pending&&(!state.hub||manual||['room','knowledge','learning'].includes(scope)))jobs.push(['hub',api('hub',options)]);
    if(local&&wanted('hub')&&!state.pending&&scope==='room'&&state.room)jobs.push(['room',api('hub/rooms/'+encodeURIComponent(state.room.room.id),options)]);
    const results=await Promise.allSettled(jobs.map(([,job])=>job));
    if(signal.aborted||epoch!==state.dataEpoch)return;
    let needsRender=false;
    results.forEach((result,index)=>{
      const name=jobs[index][0];
      if(result.status==='rejected'){if(name==='relay'||name==='policy')invalidateRelay();needsRender ||= state.errors[name]!==result.reason.message;state.errors[name]=result.reason.message;return;}
      needsRender ||= !!state.errors[name];
      delete state.errors[name];
      if(name==='directory'){if(state.view===scope&&directoryEpoch===portfolio.epoch&&installDirectory(result.value))updateWorkspaceNav();return;}
      if(name==='growth'){state.growth=result.value;return;}
      if(name==='policy'){const changed=installPolicy(result.value);needsRender ||= scope!=='overview'&&changed;return;}
      if(name==='presence'){installDockPresence(result.value);scheduleDockExpiry();return;}
      if(name==='session'&&state.session?.session.id!==result.value.session.id)return;
      if(name==='source'){
        if(state.source?.id!==result.value.source.id)return;
        needsRender ||= state.view==='knowledge'&&JSON.stringify(state.source)!==JSON.stringify(result.value.source);
        state.source=result.value.source;return;
      }
      if(name==='relay'){if(scope===state.view)needsRender=installRelay(result.value)||needsRender;return;}
      if(name==='sessions'||name==='session'||name==='sources'||name==='connections'){needsRender ||= scope!=='overview'&&state.view===scope&&JSON.stringify(state[name])!==JSON.stringify(result.value);state[name]=result.value;}
      else if(name==='feedback'){needsRender ||= state.view==='learning'&&state.feedback?.revision!==result.value.revision;state.feedback=result.value;}
      else if(name==='usage'){needsRender ||= ['models','usage','sessions'].includes(state.view)&&JSON.stringify(state.usage)!==JSON.stringify(result.value);state.usage=result.value;}
      else if(name==='telemetry'){const before=JSON.stringify([state.live,state.recording,state.cursor,state.events.map(event=>event.id)]);installTelemetry(result.value);needsRender ||= ['models','usage'].includes(state.view)&&before!==JSON.stringify([state.live,state.recording,state.cursor,state.events.map(event=>event.id)]);if(result.value.hasMore)pollAgain=true;}
      else if(name==='graph'&&graphEpoch===state.graphEpoch&&JSON.stringify(state.graph)!==JSON.stringify(result.value)){state.graph=result.value;needsRender ||= state.view==='overview';}
      else if(name==='features'&&(!state.features||result.value.revision>=state.features.revision)){
        needsRender ||= ['setup','sessions'].includes(state.view)&&state.features?.revision!==result.value.revision;
        state.features=result.value;
      }else if(name==='hub'&&(!state.hub||result.value.revision>=state.hub.revision)){
        needsRender ||= ['room','knowledge','learning'].includes(state.view)&&state.hub?.revision!==result.value.revision;
        state.hub=result.value;
      }else if(name==='room'&&state.room?.room?.id===result.value.room.id&&result.value.revision>=state.room.revision){
        needsRender ||= state.view==='room'&&state.room.revision!==result.value.revision;
        state.room=result.value;
      }
    });
    syncProjectStream();streamBadge();renderChrome();
    if(local&&(!areas||areas.has('features'))&&state.features?.features?.projectFileActivity)void readLiveFiles();
    if(state.view==='overview'){
      if(manual||!$('brain-stage')||needsRender)render(true);
      else updateOverviewLive();
    }else if(manual||!$('title')||needsRender)render(true);
    updateAgentDock();
    if(manual)await loadView();
    else if(local && state.view==='files')void openProjectFiles();
  } finally {
    polling=false;controller=undefined;
    if(!document.hidden){
      const delay=pollAgain?20:failures?Math.min(15000,1800*2**Math.min(3,failures-1)):local&&liveStream.status==='off'?5000:2600;
      const next=local&&liveStream.status==='live'?new Set(['telemetry']):null;
      if(pollAgain||!next){pollAgain=false;timer=setTimeout(()=>void refresh(false,next),delay);}
    }
  }
}
async function loadView(){
  const epoch=++state.viewEpoch;
  const current=state.view,directoryEpoch=portfolio.epoch;
  if(current!=='workspaces'){stopDirectoryWatch();stopDirectoryRecent();}
  directoryPoll();
  if(current==='files'&&local)void openProjectFiles();
  const jobs=[];
  if(local&&(current==='workspaces'||current==='overview'&&!state.directory))jobs.push(['directory',directoryRoute(current==='workspaces'?portfolio.selected:null)]);
  if(local&&['overview','relay'].includes(current))jobs.push(['relay','sessions/relay']);
  if(current==='setup')jobs.push(['integrations','integrations']);
  if(local&&current==='setup')jobs.push(['managedSkills','managed-skills'],['connections','connections']);
  if(local&&['setup','sessions','context','relay','recall'].includes(current))jobs.push(['policy','project-policy']);
  if(current==='knowledge'||current==='room'||current==='learning'){
    if(local&&!state.hub)jobs.push(['hub','hub']);
    if(local&&current==='knowledge'&&!state.profile)jobs.push(['profile','project-profile']);
    if(local&&current==='learning')jobs.push(['feedback','project-feedback']);
  }
  if(local&&['sessions','setup'].includes(current))jobs.push(['sessions','sessions']);
  if(local&&current==='overview'&&!state.sessions)jobs.push(['sessions','sessions']);
  if(local&&current==='overview'&&!state.growth)jobs.push(['growth','growth']);
  if(local&&current==='overview'&&!state.usage)jobs.push(['usage','usage']);
  if(local&&current==='overview')jobs.push(['policy','project-policy']);
  if(local&&dockVisible(current))jobs.push(['presence','presence']);
  if(local&&['models','usage','sessions'].includes(current))jobs.push(['usage','usage']);
  if(local&&current==='knowledge')jobs.push(['sources','sources']);
  if(current==='models')jobs.push(['integrations','integrations']);
  const results=await Promise.allSettled(jobs.map(([,url])=>api(url)));
  if(epoch!==state.viewEpoch||current!==state.view)return;
  results.forEach((result,index)=>{
    const name=jobs[index][0];
    if(name==='directory'&&directoryEpoch!==portfolio.epoch)return;
    if(result.status==='fulfilled'){
      if(name==='policy')installPolicy(result.value);
      else if(name==='relay')installRelay(result.value);
      else if(name==='presence')installDockPresence(result.value);
      else if(name==='directory')installDirectory(result.value);
      else state[name]=result.value;
      delete state.errors[name];
    }
    else {if(name==='relay'||name==='policy')invalidateRelay();state.errors[name]=result.reason.message;}
  });
  if(jobs.length)render(true);
  if(local&&current==='workspaces'&&portfolio.nativeWatch)void checkDirectoryIndexes();
  scheduleDockExpiry();
  if(local&&current==='sessions')void refreshNativeChats();
  if(local&&current==='sessions')void readLiveFiles();
}
function openView(next){
  if(!Object.hasOwn(nav,next))return;
  if(next==='overview'||next==='relay'||state.view==='relay'||state.view==='overview'){state.relay=null;relayFilter='';relayPageIndex=0;relayGapsOnly=false;}
  if(next!=='overview')stopOverviewEvidence();
  if(next!=='sessions')state.sessionExact=null;
  clearTopologyActivity();
  if(state.view==='recall'&&next!=='recall')state.recallDraft=null;
  state.view=next;state.message='';state.messageError=false;state.pulseIds=[];
  scheduleDockExpiry();
  render();window.scrollTo(0,0);$('title')?.focus({preventScroll:true});void loadView();
}
function render(restore=false){
  if(state.sessionExact&&(state.view!=='sessions'||state.sessionExact.sessionId!==state.session?.session.id||!sessionExactAllowed(state.session.session)))state.sessionExact=null;
  const continuityFocus=restore&&$('conversation-continuity')?.contains(document.activeElement)?document.activeElement?.id:null;
  const workspaceFocus=$('workspace-portfolio')?.contains(document.activeElement)?document.activeElement?.id:null;
  const openDetails=restore?[...$('main').querySelectorAll('details[data-keep-open][id][open]')].map(node=>node.id):[];
  const focusedDisclosure=restore?document.activeElement?.matches('details[data-keep-open][id] > summary')&&document.activeElement.parentElement.id:null;
  const hostFocus=restore&&document.activeElement?.closest('#host-connections')?document.activeElement.id:null;
  const captureFocus=restore&&$('exact-capture-setting')?.contains(document.activeElement)?document.activeElement.id:null;
  const overviewFocus=restore&&document.activeElement?.closest('#overview-evidence')?document.activeElement.id:null;
  const topologyExpanded=restore&&$('topology-more')?.open;
  const dockFocus=$('tool-dock')?.contains(document.activeElement)?document.activeElement:null;
  const policyToolsOpen=$('policy-tools')?.open;
  const finder=$('node-list');
  const finderFocus=finder?.contains(document.activeElement)?document.activeElement:null;
  const finderDraft=$('graph-search')?.value;
  const formValues=restore?[...$('main').querySelectorAll('form[data-form]')].map(form=>{
    const fields=[...form.elements].filter(node=>node.name&&node.type!=='submit'&&node.type!=='button');
    return {kind:form.dataset.form,id:form.dataset.id,item:form.dataset.item,fields:fields.map(node=>({name:node.name,value:node.value,checked:node.checked,
      file:node.type==='file'?node:null,active:node===document.activeElement,start:node.selectionStart,end:node.selectionEnd}))};
  }):[];
  unmountGraph();
  renderChrome();
  const viewBody=views[state.view]();
  $('main').innerHTML=viewBody+'<p class="status small" id="view-status" role="status"></p>';
  for(const id of openDetails)$(id)?.setAttribute('open','');
  if(focusedDisclosure)$(focusedDisclosure)?.querySelector('summary')?.focus({preventScroll:true});
  if(workspaceFocus)$(workspaceFocus)?.focus({preventScroll:true});
  if(continuityFocus)$(continuityFocus)?.focus({preventScroll:true});
  if(hostFocus)$(hostFocus)?.focus({preventScroll:true});
  if(captureFocus)($(captureFocus)??$('exact-capture-switch'))?.focus({preventScroll:true});
  if(overviewFocus)$(overviewFocus)?.focus({preventScroll:true});
  updateAgentDock();
  if(topologyExpanded&&$('topology-more'))$('topology-more').open=true;
  if(dockFocus?.dataset.dockTool)focusDockTool(dockFocus.dataset.dockTool);
  else if(dockFocus?.dataset.dockRecord)[...$('tool-dock')?.querySelectorAll('[data-dock-record]')??[]].find(button=>button.dataset.dockRecord===dockFocus.dataset.dockRecord)?.focus({preventScroll:true});
  else if(dockFocus?.id)$(dockFocus.id)?.focus({preventScroll:true});
  if(policyToolsOpen&&$('policy-tools'))$('policy-tools').open=true;
  status(state.message,state.messageError);
  if(state.view==='overview'){mountGraph();updateLiveFilePulse();updateOverviewEvidence();}
  if(state.listing&&typeof finderDraft==='string'&&$('graph-search'))$('graph-search').value=finderDraft;
  if(finderFocus&&state.listing){
    const next=finderFocus.id==='graph-search'?$('graph-search'):[...$('node-list')?.querySelectorAll('button')??[]].find(button=>
      button.dataset.node===finderFocus.dataset.node&&button.dataset.graphMemory===finderFocus.dataset.graphMemory&&button.type===finderFocus.type);
    next?.focus({preventScroll:true});
  }
  for(const form of $('main').querySelectorAll('form[data-form]')){
    const saved=formValues.find(item=>item.kind===form.dataset.form&&item.id===form.dataset.id&&item.item===form.dataset.item);
    if(!saved)continue;
    for(const field of saved.fields){
      let node=form.elements.namedItem(field.name);
      if(!node)continue;
      if(field.file?.files?.length){node.replaceWith(field.file);node=field.file;}
      else if(node.type!=='file'&&(node.tagName!=='SELECT'||[...node.options].some(option=>option.value===field.value)))node.value=field.value;
      if(node.type==='checkbox')node.checked=field.checked;
      if(field.active){node.closest('details')?.setAttribute('open','');node.focus({preventScroll:true});if(field.start!==null)node.setSelectionRange?.(field.start,field.end);}
    }
  }
  $('main').querySelectorAll('[id^="policy-"][type="range"]').forEach(reflectPolicySlider);
}
async function chooseMemory(id){
  const item=arr(state.graph?.nodes).find(node=>node.id===id);
  if(!item)return;
  state.picked=id;state.memory=null;state.focus=true;state.inspector='record';state.pulseIds=[];
  if(graphCamera.scale>1&&graphSurface?.points.has(id)){
    const point=graphSurface.points.get(id);
    graphCamera.x=(graphSurface.width/2-point.x)*graphCamera.scale;
    graphCamera.y=(graphSurface.height/2-point.y)*graphCamera.scale;
    boundCamera(graphSurface);
  }
  renderInspector();drawGraph();
  if(item.kind!=='memory')return;
  const epoch=state.dataEpoch;
  try{
    const detail=await api('memory?'+new URLSearchParams({id:item.memoryId,project:item.project}));
    if(epoch!==state.dataEpoch||state.picked!==id)return;
    state.memory=detail;renderInspector();
  }catch(failure){if(epoch===state.dataEpoch&&state.picked===id)status(failure.message,true);}
}
async function loadDocuments(id){state.documents=await api('hub/documents/'+encodeURIComponent(id));state.docPage=arr(state.documents.pages)[0]?.page??1;}
async function loadRoom(id){state.room=await api('hub/rooms/'+encodeURIComponent(id));}
async function refreshHub(){state.hub=await api('hub');delete state.errors.hub;}
async function refreshGraph(){state.graph=await api('graph'+projectQuery({limit:graphMemoryLimit}));delete state.errors.graph;}
function field(form,name){return String(form.get(name)??'').trim();}
async function clipboard(text){
  if(!text)throw new Error('There is no text to copy.');
  await navigator.clipboard.writeText(text);
  status('Copied to clipboard.');
}
async function mutation(operation,source,success='Saved.'){
  if(state.pending)return;
  state.pending=true;
  const submissionView=state.view;
  const directoryFocus=submissionView==='workspaces'&&document.activeElement===source?source.id:null;
  if(source)source.disabled=true;
  renderChrome();
  status('Working…');
  try{
    const message=await operation();
    state.pending=false;status(typeof message==='string'?message:success);render(state.view!==submissionView);
    if(directoryFocus&&state.view==='workspaces'&&document.activeElement===document.body){
      const button=$(directoryFocus),disclosure=button?.closest('details:not([open])');
      (disclosure?.querySelector('summary')??button??$('workspace-card-'+selectedDirectory()?.projectId)??$('title'))?.focus({preventScroll:true});
    }
    if(source?.dataset.feature)[...$('main').querySelectorAll('[data-feature]')].find(node=>node.dataset.feature===source.dataset.feature)?.focus({preventScroll:true});
    if(source?.dataset.policyTool||source?.dataset.policyChat)[...$('main').querySelectorAll('[data-policy-tool],[data-policy-chat]')].find(node=>
      source.dataset.policyTool?node.dataset.policyTool===source.dataset.policyTool:node.dataset.policyChat===source.dataset.policyChat)?.focus({preventScroll:true});
  }
  catch(failure){
    if(failure.status===409){
      if(source?.dataset.feature){try{state.features=await api('features');render(true);}catch{}}
      else if(source?.dataset.action?.startsWith('managed-skill-')){state.managedSkillPlan=null;try{state.managedSkills=await api('managed-skills');render(true);}catch{}}
      else if(source?.closest?.('[data-form=feedback]')||['toggle-feedback','remove-feedback'].includes(source?.dataset.action)){try{state.feedback=await api('project-feedback');render(true);}catch{}}
      else if(source?.dataset.roomAction&&state.room){try{await loadRoom(state.room.room.id);render(true);}catch{}}
    }
    status(failure.message||'The workspace request failed.',true);
  }finally{
    state.pending=false;
    if(source)source.disabled=false;
    $('main').querySelectorAll('button[type=submit]').forEach(node=>node.disabled=false);
    renderChrome();
  }
}
async function afterSave(...refreshers){
  const results=await Promise.allSettled(refreshers.map(refresh=>refresh()));
  return results.some(result=>result.status==='rejected')?'Saved. Refresh the workspace to reload related records.':undefined;
}
function setReplay(index){
  const event=state.events[index];
  if(!event)return;
  state.replayId=event.id;state.replayExpired=false;state.pulseIds=[];state.inspector='event';state.focus=false;
  renderChrome();
  updateOverviewLive();renderInspector();drawGraph();
}
function start(){
  const initial=local?new URLSearchParams(window.location.search).get('view'):null;
  if(initial&&Object.hasOwn(nav,initial))state.view=initial;
  else if(typeof layout!=='undefined')state.view=layout.landing;
  render();
  $('reload').addEventListener('click',()=>void refresh(true));
  $('project').addEventListener('change',event=>{
    state.project=event.target.value;resetScope();render();void refresh(true);
  });
  $('main').addEventListener('input',event=>{if(state.view==='recall')readRecallInput(event.target);if(event.target.id==='replay')setReplay(Number(event.target.value));else reflectPolicySlider(event.target);});
  $('main').addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.target.id==='recall-query'){
      event.preventDefault();event.target.form.querySelector('button[value="preview"]')?.click();
    }
  });
  $('main').addEventListener('change',event=>{
    if(event.target.id==='policy-chat'){state.policySelection=event.target.value;render();$('policy-chat')?.focus();}
  });
  $('main').addEventListener('focusin',event=>previewDockTool(event.target));
  $('main').addEventListener('pointerover',event=>{if(event.pointerType==='mouse')previewDockTool(event.target);});
  for(const type of ['focusout','pointerout'])$('main').addEventListener(type,event=>{
    const pin=event.target.closest?.('.topology-memory-pin');
    if(pin&&!pin.contains(event.relatedTarget))pin.classList.remove('topology-tip-dismissed');
  });
  $('main').addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      const pin=$('tool-dock')?.querySelector('.topology-memory-pin:not(.topology-tip-dismissed):has(.topology-memory-point:is(:hover,:focus),.topology-memory-tip:hover)');
      if(pin){event.preventDefault();pin.classList.add('topology-tip-dismissed');return;}
    }
    if(event.key==='Escape'&&dockTool&&event.target.closest('#tool-dock')){
      const close=$('tool-dock')?.querySelector('[data-dock-close]');
      if(close){event.preventDefault();handleAgentDock(close);}
    }
  });
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(timer);state.pulseIds=[];drawGraph();updateAgentDock();scheduleDockExpiry();
    if(document.hidden){controller?.abort();stopProjectStream();stopOverviewEvidence();cancelDirectoryIndexChecks();stopDirectoryRecent();directoryPoll();}
    else {state.suppressLivePulse=!!liveStream.cursor;void refresh(true);}
  });
  reduced.addEventListener('change',()=>{state.pulseIds=[];updateOverviewLive();updateAgentDock();});
  window.addEventListener('online',()=>void refresh(true));
  document.addEventListener('click',handleClick);
  document.addEventListener('submit',handleSubmit);
  void refresh(true);
}
`;
