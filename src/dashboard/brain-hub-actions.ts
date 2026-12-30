export const BRAIN_HUB_ACTIONS = String.raw`
async function roomWrite(input){
  if(!state.room)throw new Error('Select a room first.');
  state.room=await hubWrite('hub/rooms/'+encodeURIComponent(state.room.room.id)+'/actions',input);
}
async function lessonWrite(id,input){
  const {lesson}=await hubWrite('hub/lessons/'+encodeURIComponent(id)+'/actions',input);
  if(lesson)state.hub={...state.hub,lessons:arr(state.hub?.lessons).map(item=>item.id===id?lesson:item)};
  return afterSave(refreshHub,...(input.kind!=='evaluate'?[refreshGraph]:[]));
}
async function inspectApprovedMemory(id){
  state.graph=await api('graph'+projectQuery({limit:graphMemoryLimit,memory:id}));
  openView('overview');
  await chooseMemory('memory:'+id);
}
async function recoverSharedSession(){
  const detail=state.session,source=detail?.session;
  if(!source||!sessionHandoffAllowed(source.id)||!sessionCanRecover(detail))throw new Error('Choose a conversation with shared updates to continue.');
  const epoch=state.dataEpoch;
  const next=await hubWrite('sessions/'+encodeURIComponent(source.id)+'/recover',{expectedRevision:source.revision});
  if(state.dataEpoch!==epoch||state.session?.session.id!==source.id)return;
  const link=next?.session?.resumedFrom;
  if(!next?.session?.id||next.session.id===source.id||link?.sessionId!==source.id||
    next.handoff?.sessionId!==source.id||next.handoff?.id!==link.checkpointId)throw new Error('Could not open the matching recovery checkpoint.');
  state.session=next;state.sessionBefore=null;state.sessionCheckpoint=null;
  return afterSave(refreshSessions);
}
function handleClick(event){
  const button=event.target.closest('button');
  if(!button||button.disabled)return;
  const data=button.dataset;
  if(data.launchWorkspace){void mutation(async()=>{
    const result=await api('directory/open',{...json({projectId:data.launchWorkspace}),headers:{...directoryHeader(),'Content-Type':'application/json'}});
    const url=new URL(result.url);
    if(result.projectId!==data.launchWorkspace||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/hub')throw new Error('The project portal returned an invalid destination.');
    url.searchParams.set('view',data.landing==='files'?'files':data.landing==='sessions'?'sessions':'overview');
    window.location.assign(url.href);
  },button,'Opening project dashboard.');return;}
  if(data.openWorkspace){void selectDirectory(data.openWorkspace);return;}
  if(data.directoryForget){void mutation(async()=>{await directoryWrite({kind:'forget',projectId:data.directoryForget});portfolio.selected=null;},button,'Workspace listing stopped.');return;}
  if(data.directoryDiscover){
    if(data.directoryDiscover==='close'){portfolio.epoch++;portfolio.discovery=null;render(true);$('directory-discover')?.focus({preventScroll:true});}
    else void mutation(()=>discoverDirectoryWorkspaces(data.directoryDiscover),button,'Codex workspace index checked.');
    return;
  }
  if(data.directoryCandidate){void mutation(()=>addDirectoryCandidate(data.directoryCandidate),button,'Workspace added to the local directory.');return;}
  if(data.directoryRecentStop){stopDirectoryRecent();render(true);$('directory-recent-start')?.focus({preventScroll:true});return;}
  if(data.directoryTitles){void mutation(()=>loadDirectoryTitles(data.directoryTitles,data.step),button,'Codex titles checked.');return;}
  if(data.directoryOpencode){void mutation(()=>loadDirectoryOpenCode(data.directoryOpencode,data.step),button,'OpenCode sessions checked.');return;}
  if(data.directoryWatch){
    if(portfolio.nativeWatch)stopDirectoryWatch();
    else {portfolio.nativeWatch=true;portfolio.nextIndexCheck=0;void checkDirectoryIndexes();}
    render(true);return;
  }
  if(data.directoryNative){void mutation(async()=>{
    await loadDirectoryTitles(data.directoryNative);
  },button,'Codex index checked.');return;}
  if(data.growthDay){growthDay=growthDay===data.growthDay?null:data.growthDay;updateGrowth();return;}
  if(data.filePath!==undefined){void openProjectFiles(data.filePath,Number(data.fileOffset??0));return;}
  if(data.fileSelect){selectProjectFile(data.fileSelect);return;}
  if(data.reviewDocument){void mutation(async()=>{
    const result=await api('files/review',{...json({path:data.reviewDocument}),headers:{...directoryHeader(),'Content-Type':'application/json'}});
    state.source=result.source;openView('knowledge');
  },button,'Review the passages to add to project memory.');return;}
  if(data.fileContext){openFileContext(data.fileContext);return;}
  if(handleAgentDock(button))return;
  if((data.overviewResume||data.overviewRefresh||data.overviewIndex||data.overviewFile)&&handleOverviewEvidence(button))return;
  if(data.action==='copy-handoff'){void copyPortableHandoff(data.checkpoint,button);return;}
  if(data.connectionAction&&handleWorkspaceConnection(button))return;
  if(data.policyTool){void mutation(()=>saveProjectPolicy({kind:'set-tool-participation',tool:data.policyTool,enabled:data.enabled==='true'}),button,'Tool participation saved.');return;}
  if(data.policyChat){void mutation(()=>saveProjectPolicy({kind:'set-chat-sharing',sessionId:data.policyChat,shareContext:data.enabled==='true'}),button,'Conversation sharing saved.');return;}
  if(data.view){openView(data.view);return;}
  if(data.project){
    if(!state.pending&&data.project!==state.project){state.project=data.project;resetScope();render();void refresh(true);}
    return;
  }
  if(data.node){
    void chooseMemory(data.node).then(()=>{
      if(!Object.hasOwn(data,'topologyMemory')||state.view!=='overview'||state.picked!==data.node)return;
      const inspector=$('inspector');
      inspector?.scrollIntoView({block:'nearest'});inspector?.focus({preventScroll:true});
    });
    return;
  }
  if(data.graphMemory){void focusGraphMemory(data.graphMemory,data.graphProject);return;}
  if(data.graphFilter){filterGraph(data.graphFilter);return;}
  if(data.inspect){state.inspector=data.inspect;renderInspector();$('inspector').querySelector('[data-inspect="'+data.inspect+'"]')?.focus({preventScroll:true});return;}
  if(data.event){
    setReplay(state.events.findIndex(item=>item.id===data.event));
    const replacement=[...(button.closest('#graph-exchanges')?$('graph-exchanges'):button.closest('#timeline')?$('timeline'):button.closest('#trace-list')?$('trace-list'):$('inspector'))?.querySelectorAll('[data-event]')??[]]
      .find(item=>item.dataset.event===data.event);
    (replacement??$('inspector')?.querySelector('[data-inspect=event]'))?.focus({preventScroll:true});
    return;
  }
  if(data.nativeThread){void mutation(async()=>{invalidateNativeRequest();state.nativeThreadCursor=null;state.nativeThread=await api('sessions/codex/threads/'+encodeURIComponent(data.nativeThread),{timeoutMs:15000});nativeTimer=setTimeout(()=>void refreshNativeChats(),10000);},button,'Original history page opened.');return;}
  if(data.session){void mutation(async()=>{state.sessionBefore=null;state.sessionCheckpoint=null;state.sessionExact=null;state.session=await api('sessions/'+encodeURIComponent(data.session));},button,'Conversation opened.');return;}
  if(data.source){void mutation(async()=>{state.source=(await api('sources/'+encodeURIComponent(data.source))).source;},button,'Source opened.');return;}
  if(data.document){void mutation(()=>loadDocuments(data.document),button,'Document opened.');return;}
  if(data.page){state.docPage=Number(data.page);render();return;}
  if(data.room){void mutation(()=>loadRoom(data.room),button,'Room opened.');return;}
  if(data.feature){
    if(!state.features||featureLimit(data.feature))return;
    const feature=data.feature;
    void mutation(async()=>{
      state.features=await api('features',json({patch:{[feature]:!state.features.features[feature]},expectedRevision:state.features.revision}));
      if(feature==='liveActivity'||feature==='activityRecording'){
        if(!state.features.features.liveActivity){state.live=false;state.events=[];state.replayId=null;state.replayExpired=false;state.cursor=undefined;state.journalId=undefined;}
        else state.live=true;
        void refresh();
      }
    },button,'Feature setting saved.');return;
  }
  if(data.roomAction){
    const kind=data.roomAction;
    const payload=kind==='ack-message'||kind==='ack-artifact'?{kind:'ack',targetType:kind.slice(4),targetId:data.id,...(data.sha256?{sha256:data.sha256}:{})}:
      kind==='accept'?{kind,artifactId:data.id}:{kind,taskId:data.id,revision:Number(data.revision)};
    void mutation(()=>roomWrite(payload),button);return;
  }
  if(data.lessonAction){void mutation(()=>lessonWrite(data.id,{kind:data.lessonAction}),button);return;}
  if(data.lessonRoom){void mutation(async()=>{await loadRoom(data.lessonRoom);openView('room');},button,'Source outcome opened.').then(()=>{
    if(state.view!=='room'||state.room?.room.id!==data.lessonRoom)return;
    const outcome=$('outcome-'+data.lessonOutcome);outcome?.scrollIntoView({block:'nearest'});outcome?.focus({preventScroll:true});
  });return;}
  if(data.lessonFrom){state.lessonFrom=data.lessonFrom;openView('learning');return;}
  if(!data.action)return;
  if(data.action.startsWith('copy-')){
    if(data.action==='copy-pack'&&local){
      const pack=state.context;
      if(!pack?.markdown)return;
      void api('project-policy').then(async result=>{
        installPolicy(result);
        if(pack.relay)await reloadRelay();
        if(state.context!==pack){render(true);status('Project controls changed. Build a fresh context pack.',true);return;}
        return clipboard(pack.markdown);
      }).catch(failure=>status(failure.message,true));
      return;
    }
    const host=arr(state.integrations?.agents).find(item=>item.id===data.host);
    const current=displayEvent();
    const checkpoint=arr(state.session?.checkpoints).find(item=>item.id===data.checkpoint);
    const copies={
      'copy-resume':checkpoint?JSON.stringify({tool:'session_resume',arguments:{sessionId:state.session.session.id,checkpointId:checkpoint.id,sha256:checkpoint.sha256,key:crypto.randomUUID()}},null,2):null,
      'copy-host':host?.config?.content,'copy-command':host?.command,'copy-diagnostics':state.integrations?.diagnostics,
      'copy-project-command':'shadow-brain project workspace .','copy-pack':state.context?.markdown,
      'copy-memory':state.memory?.memory?.content??arr(state.graph?.nodes).find(node=>node.id===state.picked)?.snippet,
      'copy-event':current?JSON.stringify(current,null,2):null,
    };
    void clipboard(copies[data.action]).catch(failure=>status(failure.message,true));return;
  }
  switch(data.action){
    case 'recall-save':{
      const form=button.closest('form');
      if(form.reportValidity())void mutation(()=>applyRecallForm(new FormData(form),form,button),button);
      break;
    }
    case 'recall-preset':recallPreset(data.preset);break;
    case 'recall-clear':clearReceiver();break;
    case 'handoff-example':void mutation(()=>tryHandoffExample(),button);break;
    case 'rescue-example':void mutation(()=>runRescue(),button);break;
    case 'rescue-copy':void mutation(copyRescue,button);break;
    case 'handoff-check-copy':void mutation(()=>copyCheckedHandoff(Number(data.row)),button);break;
    case 'handoff-check-counts':void mutation(()=>copyCheckedHandoff(),button);break;
    case 'relay-filter':relayFilter=data.tool;relayPageIndex=0;render(true);$(button.id)?.focus();break;
    case 'relay-gaps':relayGapsOnly=!relayGapsOnly;relayPageIndex=0;render(true);$('relay-gaps')?.focus();break;
    case 'relay-clear':relayGapsOnly=false;relayFilter='';relayPageIndex=0;render(true);$('relay-filter-0')?.focus();break;
    case 'relay-page':relayPageIndex=Number(data.page);render(true);$('title')?.focus();break;
    case 'relay-copy':void mutation(()=>copyRelay(data.id),button);break;
    case 'relay-open':void mutation(async()=>{
      const prior=state.relay?.items.find(item=>item.sessionId===data.id);
      const current=(await reloadRelay()).items.find(item=>item.sessionId===data.id);
      if(!prior||prior.revision!==current?.revision){render(true);throw new Error('Progress changed. Review the updated list.');}
      const detail=await api('sessions/'+encodeURIComponent(data.id));
      if(detail.projectId!==state.project||detail.session.revision!==prior.revision)throw new Error('Session changed. Refresh the list.');
      state.sessionBefore=null;state.sessionCheckpoint=null;state.sessionExact=null;state.session=detail;openView('sessions');
    },button,'Conversation opened.').then(()=>$('conversation-continuity')?.focus());break;
    case 'usage-page':moveUsagePage(Number(data.usagePage));break;
    case 'context-use-profile':useContextProfile(data.profile);break;
    case 'managed-skill-preview':void mutation(async()=>{state.managedSkillPlan=await api('managed-skills/preview',json({id:data.id,action:data.kind}));},button,'Review the exact skill paths before applying.');break;
    case 'managed-skill-cancel':state.managedSkillPlan=null;render(true);break;
    case 'managed-skill-apply':void mutation(async()=>{const plan=state.managedSkillPlan;if(!plan||arr(plan.conflicts).length)return;
      const result=await api('managed-skills/apply',json({id:plan.skill.id,action:plan.action,planHash:plan.planHash}));
      state.managedSkillPlan=null;state.managedSkills=await api('managed-skills');delete state.errors.managedSkills;
      return 'Managed skill '+result.finalState+'. '+result.hostRefreshNote;},button);break;
    case 'download-example':{
      const examples={
        knowledge:{schemaVersion:1,kind:'knowledge',title:'Project notes',records:[{title:'Build command',content:'Run the build before release.',source:'README.md'}]},
        transcript:{schemaVersion:1,kind:'transcript',title:'Review discussion',messages:[{role:'user',content:'Preserve Unicode.'},{role:'assistant',content:'The proposed constraint is to preserve Unicode.'}]},
        simple:{messages:[{role:'user',content:'Preserve Unicode.'}]}
      };
      if(!Object.hasOwn(examples,data.example))break;
      const url=URL.createObjectURL(new Blob([JSON.stringify(examples[data.example],null,2)+'\n'],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='shadow-brain-'+data.example+'-example.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);break;
    }
    case 'native-connect':void mutation(async()=>{invalidateNativeRequest();state.nativeConnection=await api('sessions/codex/connect',{...json({}),timeoutMs:30000});await refreshNativeChats(true);},button,'Read-only native connection opened.');break;
    case 'native-disconnect':void mutation(async()=>{invalidateNativeRequest();nativeReload=false;state.nativeConnection=await api('sessions/codex/disconnect',json({}));nativeFollow=await api('sessions/codex/follow',{headers:directoryHeader()});state.nativeThreads=null;state.nativeThread=null;state.nativeListCursor=null;state.nativeThreadCursor=null;},button,'Native connection closed.');break;
    case 'native-follow-start':void mutation(startNativeFollow,button,'This portal is following the selected chat.');break;
    case 'native-follow-stop':void mutation(stopNativeFollow,button,'Capture stopped. Saved text stays in the archive.');break;
    case 'native-follow-open':void mutation(async()=>{
      const archiveId=nativeFollow?.result?.archiveId;if(!archiveId)return;
      state.sessionBefore=null;state.sessionCheckpoint=null;state.session=await api('sessions/'+encodeURIComponent(archiveId));
      requestAnimationFrame(()=>$('conversation-continuity')?.scrollIntoView({block:'start'}));
    },button,'Saved conversation archive opened.');break;
    case 'native-refresh':void refreshNativeChats(true);break;
    case 'native-archive':invalidateNativeRequest();state.nativeArchived=!state.nativeArchived;state.nativeListCursor=null;state.nativeThreads=null;state.nativeThread=null;state.nativeThreadCursor=null;void refreshNativeChats(true);break;
    case 'native-next':invalidateNativeRequest();state.nativeListCursor=data.cursor;state.nativeThread=null;state.nativeThreadCursor=null;void refreshNativeChats(true);break;
    case 'native-first':invalidateNativeRequest();state.nativeListCursor=null;state.nativeThread=null;state.nativeThreadCursor=null;void refreshNativeChats(true);break;
    case 'native-earlier':void mutation(async()=>{invalidateNativeRequest();state.nativeThreadCursor=data.cursor;state.nativeThread=await api('sessions/codex/threads/'+encodeURIComponent(state.nativeThread.thread.id)+'?cursor='+encodeURIComponent(data.cursor),{timeoutMs:15000});nativeTimer=setTimeout(()=>void refreshNativeChats(),10000);},button,'Earlier original history opened.');break;
    case 'native-import':void mutation(async()=>{const result=await hubWrite('sessions/codex/threads/'+encodeURIComponent(state.nativeThread.thread.id)+'/import',{sha256:state.nativeThread.sha256,...(state.nativeThreadCursor?{cursor:state.nativeThreadCursor}:{})});state.session=result;state.sessionBefore=null;state.sessionCheckpoint=null;await refreshSessions();},button,'Original history page saved as a project snapshot.');break;
    case 'session-checkpoint-open':void mutation(async()=>{state.sessionCheckpoint=(await api('sessions/'+state.session.session.id+'/checkpoints/'+data.checkpoint)).checkpoint;},button,'Checkpoint opened.');break;
    case 'context-open-checkpoint':void openContextContinuation(button);break;
    case 'session-policy':state.policySelection=data.sessionPolicy;openView('setup');break;
    case 'session-exact-read':case 'session-exact-older':void mutation(()=>readSessionExact(data.before),button,'Original messages opened.').then(()=>{
      if(state.sessionExact)$('exact-history-title')?.focus({preventScroll:true});
    });break;
    case 'session-exact-close':state.sessionExact=null;render(true);$('open-exact-history')?.focus({preventScroll:true});break;
    case 'session-older':void mutation(async()=>{state.sessionBefore=data.before;await refreshSessions();},button,'Earlier messages loaded.');break;
    case 'session-latest':void mutation(async()=>{state.sessionBefore=null;await refreshSessions();},button,'Latest messages loaded.');break;
    case 'session-status':void mutation(async()=>{state.session=await hubWrite('sessions/'+state.session.session.id+'/actions',{kind:'status',status:data.status,expectedRevision:state.session.session.revision});await refreshSessions();},button,'Reported status saved.');break;
    case 'session-recover':{
      const source=state.session?.session.id;
      void mutation(recoverSharedSession,button,'New session opened with the latest shared updates.').then(()=>{
        if(source&&state.session?.session.resumedFrom?.sessionId===source)$('session-inherited-handoff')?.querySelector('summary')?.focus();
      });
      break;
    }
    case 'session-resume':void mutation(async()=>{const cp=arr(state.session.checkpoints).find(item=>item.id===data.checkpoint);if(!cp)throw new Error('Choose a saved checkpoint.');state.sessionBefore=null;state.sessionCheckpoint=null;state.session=await hubWrite('sessions/'+state.session.session.id+'/resume',{checkpointId:cp.id,sha256:cp.sha256});await refreshSessions();},button,'New portal session created from this checkpoint.');break;
    case 'import-session':void mutation(async()=>{if(!state.source)throw new Error('Choose a reviewed transcript.');state.session=await hubWrite('sessions/import',{sourceId:state.source.id});openView('sessions');await refreshSessions();},button,'Reviewed conversation snapshot opened.');break;
    case 'source-evidence':void mutation(async()=>{state.evidence=await api('memory-evidence?'+new URLSearchParams({memoryId:data.memory}));if(state.view!=='knowledge')openView('knowledge');},button,'Source checked.');break;
    case 'close-evidence':state.evidence=null;render(true);break;
    case 'toggle-feedback':void mutation(async()=>{state.feedback=await api('project-feedback',json({kind:'toggle',enabled:!state.feedback.enabled,expectedRevision:state.feedback.revision}));},button,'Learning preference saved.');break;
    case 'remove-feedback':void mutation(async()=>{state.feedback=await api('project-feedback',json({kind:'remove',id:data.feedback,expectedRevision:state.feedback.revision}));},button,'Feedback removed.');break;
    case 'refresh':void refresh(true);break;
    case 'refresh-room':void mutation(async()=>{await refreshHub();if(state.room)await loadRoom(state.room.room.id);},button,'Room refreshed.');break;
    case 'graph':case 'trace':
      state.graphMode=data.action;state.listing=false;state.pulseIds=[];render();$('main').querySelector('[data-action="'+data.action+'"]')?.focus();break;
    case 'topology-find-memory':state.graphMode='graph';state.listing=true;render(true);$('graph-search')?.focus();break;
    case 'node-list':{
      state.listing=!state.listing;button.setAttribute('aria-expanded',String(state.listing));
      const target=$('node-list');target.hidden=!state.listing;syncGraphControls();drawGraph();if(state.listing)$('graph-search')?.focus();break;
    }
    case 'clear-graph-search':void findGraphMemories('');$('graph-search')?.focus();break;
    case 'graph-zoom-in':if(button.getAttribute('aria-disabled')!=='true')zoomGraph(1);break;
    case 'graph-zoom-out':if(button.getAttribute('aria-disabled')!=='true')zoomGraph(-1);break;
    case 'graph-fit':zoomGraph('fit');break;
    case 'clear-focus':state.focus=false;renderInspector();drawGraph();$('main').querySelector('[data-action=graph]')?.focus({preventScroll:true});break;
    case 'pause':state.motionPaused=!state.motionPaused;state.pulseIds=[];updateOverviewLive();break;
    case 'inspect-latest':state.inspector='event';renderInspector();break;
    case 'live':state.replayId=null;state.replayExpired=false;renderChrome();updateOverviewLive();$('replay')?.focus({preventScroll:true});break;
    case 'open-memory':void inspectApprovedMemory(data.memory).catch(failure=>status(failure.message,true));break;
    case 'apply-skill':void mutation(async()=>{
      if(!state.skill?.planHash||!state.skillInput)throw new Error('Preview a project skill before applying it.');
      state.skill={...await api('project-skill-apply',json({...state.skillInput,expectedPlanHash:state.skill.planHash})),applied:true};
    },button,'Reviewed project skill applied.');break;
    case 'review-page':void mutation(async()=>{
      const id=state.documents?.document?.id;
      if(!id)throw new Error('Choose a document page first.');
      state.documents=await hubWrite('hub/documents/'+encodeURIComponent(id)+'/review',{page:state.docPage,decision:data.decision});
      return afterSave(refreshHub,refreshGraph);
    },button,data.decision==='approve'?'Page approved and added to project memory.':'Page rejected.');break;
  }
}
function handleSubmit(event){
  const target=event.target;
  if(target.id==='graph-find-form'){
    event.preventDefault();
    void findGraphMemories(field(new FormData(target),'query'));return;
  }
  const kind=target.dataset.form;
  if(!kind)return;
  event.preventDefault();
  const form=new FormData(target,event.submitter),button=event.submitter;
  if(kind==='directory-add'){
    const name=field(form,'name');
    void mutation(async()=>{await directoryWrite({kind:'add',root:field(form,'root'),...(name?{projectName:name}:{})});target.reset();},button,'Workspace added to the local directory.');return;
  }
  if(kind==='directory-recent'){void startDirectoryRecent(field(form,'parent').trim());return;}
  if(kind==='usage-filter'){applyUsageFilters(form);return;}
  const tasks={
    'recall-controls':()=>applyRecallForm(form,target,button),
    'handoff-check':()=>runHandoffCheck(form),
    'rescue':()=>runRescue(form),
    'relay-config':async()=>{
      if(Number(target.dataset.id)!==state.policy?.policy.revision)throw new Error('Reload the current project settings first.');
      const mode=field(form,'mode');
      if(mode==='off'&&form.has('protect'))throw new Error('Choose a relay source for protected delivery or clear Protect handoffs to use standard matching.');
      await saveProjectPolicy({kind:'set-relay',relay:mode==='off'?null:{days:Number(form.get('days')),includeNotes:mode==='notes',...(form.has('protect')?{protect:true}:{})}});
      relayFilter='';relayPageIndex=0;relayGapsOnly=false;await reloadRelay();return 'Project sharing updated.';
    },
    'relay-preview':async()=>{
      const input={projectId:state.project,query:field(form,'query'),tokenBudget:900,maxEntries:6,profile:'adaptive'};
      const pack=await api('context',json(input));
      if(pack.policy?.revision!==state.policy?.policy.revision)throw new Error('Project sharing changed. Refresh and preview again.');
      state.contextInput={...input,relayPreview:true};state.comparison=null;state.context=pack;return 'Brief preview updated.';
    },
    'policy-context':()=>saveProjectPolicy({kind:'set-context-limits',context:{maxTokens:Number(form.get('maxTokens')),maxEntries:Number(form.get('maxEntries'))}}),
    'policy-role':()=>saveProjectPolicy({kind:'set-session-role',sessionId:target.dataset.id,role:field(form,'role')||null}),
    'native-export':async()=>{const file=form.get('export');if(!(file instanceof File)||!file.size)throw new Error('Choose a native export.');if(file.size>2*1024*1024)throw new Error('Choose an export smaller than 2 MiB.');const query=new URLSearchParams({tool:field(form,'tool'),name:file.name,key:crypto.randomUUID()});state.session=await api('sessions/native?'+query,{method:'POST',body:file,headers:{'Content-Type':file.name.endsWith('.zip')?'application/zip':'application/octet-stream'},timeoutMs:15000});state.sessionBefore=null;state.sessionCheckpoint=null;await refreshSessions();},
    'session-open':async()=>{state.sessionBefore=null;state.sessionCheckpoint=null;state.session=await hubWrite('sessions',{title:field(form,'title'),goal:field(form,'goal')});await refreshSessions();},
    'session-note':async()=>{state.session=await hubWrite('sessions/'+state.session.session.id+'/actions',{kind:'message',role:'note',text:field(form,'text'),expectedRevision:state.session.session.revision});await refreshSessions();},
    'session-checkpoint':async()=>{const input={kind:'checkpoint',summary:field(form,'summary'),expectedRevision:state.session.session.revision};const approach=field(form,'approach').trim(),constraints=field(form,'constraints').split(/\r?\n/).map(item=>item.trim()).filter(Boolean);if(approach)input.approach=approach;if(constraints.length)input.constraints=constraints;for(const name of ['decisions','completed','nextSteps','evidence'])input[name]=field(form,name).split(/\r?\n/).map(item=>item.trim()).filter(Boolean);state.session=await hubWrite('sessions/'+state.session.session.id+'/actions',input);await refreshSessions();},
    teach:async()=>{
      state.teachDraft=field(form,'text');
      const save=form.get('mode')==='save';
      state.source=(await api(save?'sources/remember':'sources?name=My-notes.txt',{method:'POST',body:state.teachDraft,headers:{'Content-Type':'text/plain'},timeoutMs:30000})).source;
      await afterSave(async()=>{state.sources=await api('sources');},...(save?[refreshGraph]:[]));
    },
    'source-upload':async()=>{
      const file=form.get('source');if(!(file instanceof File)||!file.size)throw new Error('Choose a text, Markdown or JSON file.');
      if(file.size>1024*1024)throw new Error('Choose a file smaller than 1 MiB.');
      state.source=(await api('sources?'+new URLSearchParams({name:file.name}),{method:'POST',body:file,headers:{'Content-Type':file.name.toLowerCase().endsWith('.json')?'application/json':'text/plain'}})).source;
      state.sources=await api('sources');
    },
    'source-review':async()=>{
      if(!state.source)throw new Error('Choose a source first.');
      const decision=field(form,'decision');
      const input={itemId:target.dataset.item,decision,...(decision==='approve'?{title:field(form,'title'),text:field(form,'text'),category:field(form,'category')}: {})};
      state.source=(await hubWrite('sources/'+state.source.id+'/review',input)).source;
      return afterSave(async()=>{state.sources=await api('sources');},refreshGraph);
    },
    feedback:async()=>{
      state.feedback=await api('project-feedback',json({kind:'upsert',memoryId:field(form,'memoryId'),task:field(form,'task'),rating:field(form,'rating'),reason:field(form,'reason'),expectedRevision:state.feedback.revision}));
    },
    context:async()=>{
      const input={projectId:state.project,query:field(form,'query'),tokenBudget:Number(form.get('tokenBudget')),maxEntries:Number(form.get('maxEntries')),profile:field(form,'profile'),expandRelated:form.has('expandRelated')};
      const compare=form.get('compare')==='yes';
      const result=await api(compare?'context-compare':'context',json(input));
      const pack=compare?result[input.profile]:result;
      if(pack.policy?.revision<state.policy?.policy.revision)throw new Error('Project controls changed. Build a fresh context pack.');
      state.contextInput=input;
      state.comparison=compare?result:null;
      state.context=pack;
    },
    upload:async()=>{
      const pdf=form.get('pdf');
      if(!(pdf instanceof File)||!pdf.size)throw new Error('Choose a PDF to upload.');
      if(state.hub?.limits?.pdfBytes&&pdf.size>state.hub.limits.pdfBytes)throw new Error('The PDF exceeds this workspace’s upload limit.');
      state.documents=await api('hub/documents?'+new URLSearchParams({name:pdf.name}),{method:'POST',body:pdf,headers:{'Content-Type':'application/pdf'},timeoutMs:30000});
      state.docPage=arr(state.documents.pages)[0]?.page??1;
      return afterSave(refreshHub);
    },
    knowledge:async()=>{
      const input={title:field(form,'title'),content:field(form,'content')};
      const source=field(form,'source');if(source)input.source=source;
      await api('project-knowledge',json(input));return afterSave(refreshGraph);
    },
    skill:async()=>{
      const input={requirement:field(form,'requirement'),target:field(form,'target')};
      const name=field(form,'name'),knowledge=field(form,'knowledge');
      if(name)input.name=name;if(knowledge)input.knowledge=knowledge;
      state.skill=await api('project-skill-preview',json(input));state.skillInput=input;
    },
    room:async()=>{state.room=await hubWrite('hub/rooms',{goal:field(form,'goal')});return afterSave(refreshHub);},
    message:async()=>{const replyTo=field(form,'replyTo');await roomWrite({kind:'message',type:field(form,'type'),text:field(form,'text'),...(replyTo?{replyTo}:{})});},
    task:()=>roomWrite({kind:'task',title:field(form,'title')}),
    artifact:async()=>{
      const taskId=field(form,'taskId'),task=arr(state.room?.tasks).find(item=>item.id===taskId);
      if(!task)throw new Error('Choose a claimed task.');
      await roomWrite({kind:'artifact',taskId,revision:task.revision,path:field(form,'path')});
    },
    outcome:()=>{const artifactId=field(form,'artifactId');return roomWrite({kind:'outcome',taskId:field(form,'taskId'),result:field(form,'result'),check:field(form,'check'),evidence:field(form,'evidence'),...(artifactId?{artifactId}:{})});},
    lesson:async()=>{const {lesson}=await hubWrite('hub/lessons',{outcomeId:field(form,'outcomeId'),title:field(form,'title'),text:field(form,'text')});if(lesson)state.hub={...state.hub,lessons:[...arr(state.hub?.lessons),lesson]};state.lessonFrom=null;return afterSave(refreshHub);},
    evaluate:()=>lessonWrite(target.dataset.id,{kind:'evaluate',baseline:form.has('baseline'),candidate:form.has('candidate'),control:form.has('control'),evidence:field(form,'evidence')}),
  };
  const operation=tasks[kind];
  if(operation)void mutation(operation,button,kind==='teach'?(form.get('mode')==='save'?'Added to project memory. Try a related question in Context.':'Notes organized. Review each part before saving.'):kind==='source-upload'?'Source ready for review.':kind==='source-review'?'Review saved.':kind==='upload'?'PDF intake recorded.':kind==='context'?'Context pack assembled.':'Saved.');
}
`;
