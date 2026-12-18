export const LAYOUT_CSS = String.raw`
:root[data-accent=iris]{--cyan:#cbb5ff}
:root[data-accent=sky]{--cyan:#8ed0ff}
:root[data-accent=lime]{--cyan:#c1ed91}
:root[data-hub-theme=daylight][data-accent=iris]{--cyan:#6440a1}
:root[data-hub-theme=daylight][data-accent=sky]{--cyan:#145d93}
:root[data-hub-theme=daylight][data-accent=lime]{--cyan:#3d6610}
:root[data-density=compact] #main :is(.panel-body,.panel-head,.entry,.relay-card,.metric,.item){padding:8px 10px}
:root[data-density=compact] #main :is(.stack,.relay-stack,.relay-card,.relay-wrap){gap:8px}
:root[data-density=compact] #main .page-head{margin-block:6px}
#hub-layout{color:var(--ink);background:var(--surface);border:1px solid var(--strong);border-radius:14px;max-height:88dvh;width:min(460px,94vw);padding:0;overflow:auto}
#hub-layout::backdrop{background:rgb(3 11 22 / .65)}
#hub-layout .panel-body{padding:20px;display:grid;gap:14px}
#hub-layout fieldset{min-width:0;border:0;padding:0;margin:0}
#hub-layout legend{margin-bottom:6px;font-weight:600}
.layout-row{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--border);padding:6px 0}
.layout-row label{display:flex;align-items:center;gap:9px}
.layout-row input{width:auto;accent-color:var(--cyan)}
.layout-row .btn{padding:3px 9px}
#hub-layout .actions{flex-wrap:wrap}
#hub-layout select{max-width:100%}
#main .hub-block[hidden]{display:none!important}
.hub-block{display:contents}
:root[data-hub-theme=midnight]{--ground:#090e18;--surface:#101925;--raised:#192534;--border:#253445;--strong:#3b5066;--muted:#a2b3c7;--ink:#f0f5fa}
.frame{max-width:1920px;padding:0;display:grid;grid-template-columns:209px minmax(0,1fr)}
.hub-sidebar{position:sticky;top:0;display:flex;flex-direction:column;height:100dvh;overflow:auto;background:var(--surface);border-right:1px solid var(--border);padding:0 14px 16px}
.brand{padding:19px 7px;font-size:1.14rem;letter-spacing:-.03em}
.brand svg{width:31px;height:31px}
.hub-content{min-width:0;padding:0 clamp(18px,2vw,38px) 24px}
.top{min-height:70px;margin-bottom:24px}
.hub-theme{margin-top:auto;padding:16px 4px 0;border-top:1px solid var(--border);justify-content:space-between}
#hub-theme{max-width:115px}
.nav{flex-direction:column;overflow:visible;border:0;gap:4px}
.nav-group{color:var(--muted);font-size:.72rem;font-weight:650;text-transform:uppercase;letter-spacing:.12em;margin:22px 11px 6px}
.nav-group:first-child{margin-top:12px}
.nav button{display:flex;align-items:center;gap:12px;border:0;padding:11px 12px;font-weight:520;font-size:.94rem;border-radius:8px}
.nav button[aria-current=page],.nav button:hover{background:color-mix(in srgb,var(--cyan) 11%,transparent);color:var(--cyan);border:0}
.nav button[aria-current=page]{font-weight:680}
.btn,select,input:not([type=range]),textarea{border-radius:8px}
.btn{padding:8px 12px;gap:7px;font-size:.88rem;min-height:35px}
.hub-tools .btn{background:var(--surface);border-color:var(--border)}
.hub-tools .btn:last-child{color:var(--cyan);border-color:color-mix(in srgb,var(--cyan) 45%,var(--border))}
#reload{padding:8px}
.project-tools{gap:12px}
#project{max-width:min(230px,45vw);font-weight:650}
#project:disabled{opacity:1;background:transparent;border:none;color:var(--ink);padding:0;appearance:none}
#connection,#stream-health{font-size:.8rem;font-weight:520;line-height:1.5}
#connection.green,#stream-health.green{color:var(--green);background:transparent}
#stream-health{border-inline-start:1px solid var(--border);padding-left:14px;border-radius:0}
.page-head{margin:0 0 20px;flex-wrap:wrap}
.page-head h1{font-size:2.12rem;letter-spacing:-.04em}
.page-head p{font-size:.95rem}
.panel,.relay-card{border-radius:13px}
.panel-head{padding:12px 16px}
.panel-body{padding:15px}
.strip{border:0;background:transparent;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:16px}
.metric,.metric+.metric{background:var(--surface);border:1px solid var(--border);border-radius:12px;position:relative;padding:16px 18px}
.metric dt{display:flex;align-items:center;gap:8px;font-size:.88rem;font-weight:550}
.metric svg{color:var(--cyan)}
.metric:nth-child(2) svg{color:var(--blue)}.metric:nth-child(3) svg{color:var(--pink)}.metric:nth-child(4) svg{color:var(--amber)}
.metric dd{font:670 1.92rem/1.25 var(--sans);letter-spacing:-.04em;margin:8px 0 5px;font-variant-numeric:tabular-nums}
.metric-trace{position:absolute;right:16px;top:44%;width:30%}
.metric small{font-size:.8rem;overflow-wrap:anywhere}
.observatory{gap:16px;margin-bottom:16px}
.topology-head,.inbox-title{padding:16px 18px}
.topology-head h2,.inbox-title h2,.growth-heading h2{font-size:1.14rem}
:root[data-hub-theme=midnight] .topology-stage{
  background:radial-gradient(circle,rgba(144,178,227,.13) .7px,transparent .95px) 0 0/18px 18px,
  radial-gradient(ellipse at 50% 44%,#15384f 0%,#0d1929 49%,#0c1421 85%)}
.topology-nodes .topology-tool{border-radius:10px;gap:8px;padding:10px 9px}
@media(min-width:721px){
  .topology-nodes .topology-node{width:min(24%,230px)}
  .topology-core{width:min(34%,302px)}
  .topology-stage{height:clamp(360px,29vw,435px)}
}
@media(min-width:1150px) and (max-width:1340px){
  .topology-nodes .topology-tool{padding:9px 6px;gap:6px}
  .topology-tool .tool-mark{height:21px;width:21px}
  .topology-node-text strong{font-size:.86rem}
}
.growth-side{margin-bottom:16px}
@media(min-width:641px){
  .growth-side{display:grid;grid-template-columns:1.3fr 1fr 1fr}
  .growth-side>.growth-heading{grid-column:1/-1}
  .growth-section+.growth-section{border-top:0;border-left:1px solid var(--border)}
}
.relay-inbox{display:flex;flex-direction:column}
.inbox-title,.inbox-row:not(:last-child){border-bottom:1px solid var(--border)}
.inbox-list{display:grid;flex:1}
.inbox-row{width:100%;min-width:0;text-align:left;background:none;color:var(--ink);border:0;padding:14px 18px;display:grid;gap:6px;align-content:center;overflow-wrap:anywhere}
.inbox-row:is(:hover,:focus-visible){background:var(--raised);outline-offset:-3px}
.inbox-row .relay-author{font-size:.86rem;color:var(--cyan)}
.inbox-row .tool-mark{width:19px;height:19px}
.inbox-row small{margin-left:auto;font-size:.75rem;font-weight:460}
.inbox-row strong{font-size:1.04rem;letter-spacing:-.018em;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.inbox-step{font-size:.9rem;color:var(--muted);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.inbox-start{display:grid;place-items:center;align-content:center;text-align:center;gap:12px;flex:1;padding:15px}
.inbox-start .actions{justify-content:center}
.inbox-foot{padding:8px;border-top:1px solid var(--border);text-align:center}
.inbox-foot button{width:100%}
.relay-card .row{flex-wrap:wrap}.relay-card .tool-mark{flex:none}
.relay-card .facts>div{gap:20px}.relay-card .facts dd{min-width:0}
.relay-pills button[aria-pressed=true]{background:color-mix(in srgb,var(--cyan) 12%,transparent)!important;border-color:var(--cyan)!important;color:var(--cyan)!important}
.relay-search input{padding:10px 13px}
.relay-stack .form{gap:13px}.relay-stack .form label{gap:5px}
.relay-stack .small,.relay-card small{font-size:.86rem}
.strip .metric{--tone:var(--cyan);background:linear-gradient(115deg,color-mix(in srgb,var(--tone) 5%,var(--surface)),var(--surface) 72%);overflow:hidden}
.strip .metric:nth-child(2){--tone:var(--blue)}.strip .metric:nth-child(3){--tone:var(--pink)}.strip .metric:nth-child(4){--tone:var(--amber)}
.metric dt>svg,.quality-action svg{border-radius:8px;padding:6px;background:color-mix(in srgb,var(--tone) 12%,transparent);width:30px;height:30px}
.strip .metric dt{font-size:.9rem;color:var(--ink)}
.metric dd{display:flex;align-items:center;gap:8px;justify-content:space-between;min-height:38px}
.metric small{color:var(--muted);display:block}
.metric dd .mini-chart{width:min(37%,104px);height:auto;flex:none;position:static;overflow:visible}
.metric dd .mini-ring{width:44px}
.metric .metric-title{border:none;font:inherit;color:inherit;background:none;padding:0;cursor:pointer;text-align:left}
.metric .metric-title:after{content:"";position:absolute;inset:0}
.metric:has(.metric-title:hover),.metric:has(.metric-title:focus-visible){border-color:var(--tone)}
.metric dd .mini-chart,.metric dd .mini-ring{color:var(--tone)}
.metric dd .mini-ring{height:44px}.metric dd:has(.mini-ring){margin-block:5px 2px}
:root[data-hub-theme=midnight] .hub-sidebar{background:linear-gradient(175deg,#101d2c,#0c1420 85%)}
:root[data-hub-theme=midnight] .topology-stage{background:
  radial-gradient(circle,rgba(139,177,225,.18) .8px,transparent 1px) 0 0/20px 20px,
  radial-gradient(ellipse at 50% 40%,#114560 0%,#0c253b 27%,#0c1525 67%)}
.topology-core-art:after{content:"";pointer-events:none;position:absolute;inset:1.8%;border:1px dashed color-mix(in srgb,var(--cyan) 30%,transparent);border-radius:50%}
:root[data-hub-theme=midnight] .topology-tool[data-connected=true]{background:linear-gradient(125deg,#132f42,#101c2d 70%);border-color:#42818d;box-shadow:0 6px 18px #06131d66}
:root[data-hub-theme=midnight] .topology-tool[data-connected=true]:hover{border-color:var(--cyan)}
.inbox-row .tool-mark{width:23px;height:23px}
.inbox-row .relay-author{color:var(--ink)}
.inbox-row .relay-author small{display:flex;align-items:center;gap:5px;border-radius:6px;background:color-mix(in srgb,currentColor 8%,transparent);padding:3px 6px}
.inbox-row .relay-author small:before{content:"";width:6px;height:6px;border-radius:100%;background:currentColor}
.inbox-row .inbox-detail{color:var(--muted);font-size:.75rem;display:flex;gap:7px;align-items:center;white-space:nowrap;min-width:0;margin-top:1px}
.inbox-row .inbox-detail span{font:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inbox-row .inbox-detail svg{width:14px;height:14px;flex:none}
.inbox-row .inbox-step{line-height:1.42}
.inbox-row .inbox-detail.needs{color:var(--amber)}
@media(min-width:1150px){.inbox-row{gap:7px;padding:14px 17px}.inbox-row strong{font-size:1.08rem}.observatory{grid-template-columns:minmax(0,2.45fr) minmax(295px,1fr)}}
@media(max-width:1149px){.strip .metric{padding:12px}.metric dd .mini-chart{max-width:67px}}
@media(max-width:850px){.strip .metric dt{font-size:.78rem}.metric dt>svg{width:23px;height:23px;padding:4px}.metric dd .mini-ring{width:32px;height:32px}.metric dd .mini-chart{max-width:54px}.strip .metric dd{font-size:1.34rem;flex-wrap:wrap}.metric small{font-size:.73rem}}
@media(max-width:480px){.strip .metric{padding:10px}.strip .metric dt{gap:5px}.metric dd .mini-chart{width:42px}.strip .metric dd{font-size:1.23rem}.metric dd .mini-ring{width:27px;height:27px}.metric dd{gap:3px}.metric small{line-height:1.4}}

.metric dd .mini-ring.mini-chart{width:44px}
.metric .mini-budget{width:36%;position:absolute;right:14px;bottom:11px;color:var(--tone)}
.metric:has(.mini-budget) small{max-width:64%}
.brain-grid+#view-status:not(:empty){position:static}
#view-status:not(:empty){position:sticky;bottom:8px;margin:10px auto;width:fit-content;z-index:2;padding:8px 15px;border-radius:8px;background:var(--raised);border:1px solid var(--border)}
@media(max-width:1149px){
 .frame{display:block}.hub-sidebar{position:static;display:grid;grid-template-columns:1fr auto;align-items:center;height:auto;padding:0 16px;border:0;border-bottom:1px solid var(--border)}
 .brand{padding:10px 0}.hub-theme{grid-row:1;grid-column:2;border:0;padding:0;margin:0}
 .nav{grid-column:1/-1;flex-direction:row;overflow:auto;gap:4px;padding:4px 0 8px;margin:0}.nav-group{display:none}
 .nav button{padding:8px;gap:6px}.nav svg{width:16px}
 .hub-content{padding:0 16px 20px}.top{min-height:58px;margin-bottom:16px}
 .inbox-list{grid-template-columns:repeat(3,minmax(0,1fr))}
 .inbox-row:not(:last-child){border-bottom:0;border-right:1px solid var(--border)}
 .inbox-row .relay-author{flex-wrap:wrap}.inbox-start{grid-template-columns:auto 1fr}
}
@media(max-width:850px){
 .strip{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 .metric,.metric+.metric{padding:12px}.metric dd{font-size:1.55rem}
 .inbox-list{grid-template-columns:minmax(0,1fr)}
 .inbox-row:not(:last-child){border-right:0;border-bottom:1px solid var(--border)}
}
@media(max-width:680px){
 .hub-content,.hub-sidebar{padding-inline:12px}.top .actions{width:auto}.project-tools{gap:6px}
 .hub-tools{flex:1}.hub-tools #layout-launch{margin-left:auto}#stream-health{display:none}
 .nav button{min-height:40px}.page-head h1{font-size:1.8rem}
 .page-head{margin-bottom:13px}.page-head p{font-size:.88rem}
 .metric dt{font-size:.79rem}.metric small{font-size:.74rem}.metric-trace{display:none}
 .metric svg{width:16px}.relay-search .btn{flex:1}.relay-search input{flex-basis:100%}
 .relay-intro{gap:8px}.relay-intro .relay-path{display:none}
 .relay-card{padding:14px}.relay-card .actions{gap:6px}
 .relay-pills button{padding:6px 10px}
 .inbox-start{grid-template-columns:minmax(0,1fr)}
 .brand{font-size:1rem}.hub-theme{font-size:.8rem}.hub-theme select{font-size:.86rem}
}

`;

export const LAYOUT_MARKUP = String.raw`
<dialog id="hub-layout" aria-labelledby="layout-title">
  <div class="row hub-menu-head"><h2 id="layout-title">Customize dashboard</h2><button id="layout-cancel" type="button" class="btn quiet">Cancel</button></div>
  <form id="layout-form" class="panel-body">
    <div class="actions"><button type="button" class="btn" data-preset="standard">Default</button><button type="button" class="btn" data-preset="focus">Focus</button><button type="button" class="btn" data-preset="monitor">Monitor</button></div>
    <div class="form-grid form">
      <label>Open on<select name="landing"></select></label>
      <label>Density<select name="density"><option value="roomy">Comfortable</option><option value="compact">Compact</option></select></label>
      <label>Accent<select name="accent"><option value="teal">Teal</option><option value="iris">Iris</option><option value="sky">Sky</option><option value="lime">Lime</option></select></label>
    </div>
    <fieldset><legend>Overview panels</legend><div id="layout-rows"></div></fieldset>
    <p class="small muted">Reorder panels with the arrows. These preferences stay in this browser at this dashboard address. Sharing settings are separate.</p>
    <div class="row"><button type="button" id="layout-reset" class="btn quiet">Reset</button><button type="submit" class="btn primary">Apply layout</button></div>
  </form>
</dialog>`;

export const LAYOUT_CLIENT = String.raw`
const hubPaths={
  recall:'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  relay:'M3 7h17l-4-4 M20 7l-4 4 M21 17H4l4-4 M4 17l4 4',
  sessions:'M4 4h16v13H9l-5 4z M8 9h8 M8 13h5',
  room:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 4a4 4 0 0 1 0 7 M17 14a5 5 0 0 1 5 5v1',
  knowledge:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 6v12c0 4 18 4 18 0V6 M3 12c0 4 18 4 18 0',
  files:'M3 5h7l2 3h9v12H3z M3 11h18',
  context:'M8 4H4v16h4 M16 4h4v16h-4 M8 10h8 M8 14h5',
  learning:'M12 3 2 8l10 5 10-5z M6 11v6q6 5 12 0v-6 M22 8v7',
  workspaces:'M3 5h18v12H3z M8 21h8 M12 17v4',
  models:'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5 M12 12v10',
  usage:'M4 20v-6 M10 20V5 M16 20V9 M22 20V3',
  setup:'M4 7h8 M18 7h2 M4 17h2 M12 17h8 M18 7a3 3 0 1 0-6 0 3 3 0 1 0 6 0 M12 17a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  reload:'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
  customize:'M3 4h18v16H3z M10 4v16 M10 12h11',
  actions:'M4 5l7 7-7 7 M13 19h7'
};
function hubIcon(id){
  return '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="'+hubPaths[id]+'"/></svg>';
}
function hubNavigation(){
  const groups={overview:'Workspace',knowledge:'Memory',models:'System'};
  return Object.entries(nav).map(([id,label])=>
    (groups[id]?'<span class="nav-group">'+groups[id]+'</span>':'')+
    '<button type="button" data-view="'+id+'" '+(id===state.view?'aria-current="page"':'')+'>'+hubIcon(id)+label+'</button>').join('');
}
const layoutKey='shadow-brain:dashboard-layout:v1';
const panelNames={metrics:'Summary metrics',agents:local?'Agents and handoffs':'Agent activity',...(local?{growth:'Project knowledge'}:{}),evidence:'Memory evidence',signals:'Live signals',graph:'Memory graph',history:'Context and journal'};
const layoutPresets={
  standard:{},
  focus:{density:'compact',accent:'iris',order:['graph','metrics'],hidden:['signals','agents','growth','evidence','history']},
  monitor:{accent:'sky',order:['agents','signals','history','metrics'],hidden:['evidence']}
};
function validLayout(value){
  const known=id=>typeof id==='string'&&Object.hasOwn(panelNames,id);
  const order=[...new Set([...arr(value?.order).filter(known),...Object.keys(panelNames)])];
  const hidden=[...new Set(arr(value?.hidden).filter(known))];
  return {order,hidden:hidden.length===order.length?[]:hidden,
    accent:['iris','sky','lime'].includes(value?.accent)?value.accent:'teal',
    density:value?.density==='compact'?'compact':'roomy',
    landing:typeof value?.landing==='string'&&Object.hasOwn(nav,value.landing)?value.landing:'overview'};
}
let layout=validLayout({});
function layoutOverview(blocks,hasData){
  const order=layout.order.slice();
  if(!hasData&&order.join(',')===Object.keys(panelNames).join(','))order.splice(1,0,...order.splice(order.indexOf('evidence'),1));
  return order.map(id=>'<div class="hub-block" data-block="'+id+'"'+(layout.hidden.includes(id)?' hidden':'')+'>'+blocks[id]+'</div>').join('');
}
function installLayout(){
  const dialog=$('hub-layout'),form=$('layout-form'),rows=$('layout-rows');
  const apply=()=>{
    document.documentElement.dataset.accent=layout.accent;
    document.documentElement.dataset.density=layout.density;
  };
  try{layout=validLayout(JSON.parse(localStorage.getItem(layoutKey)));}catch{}
  apply();
  for(const [id,icon] of [['reload','reload'],['layout-launch','customize'],['menu-launch','actions']]){
    const button=$(id);button.innerHTML=hubIcon(icon)+(id==='reload'?'':button.textContent);
  }
  form.elements.landing.innerHTML=Object.entries(nav).map(([id,label])=>'<option value="'+id+'">'+esc(label)+'</option>').join('');
  function fill(value){
    const config=validLayout(value);
    for(const name of ['accent','density','landing'])form.elements[name].value=config[name];
    rows.innerHTML=config.order.map(id=>'<div class="layout-row" data-row="'+id+'"><label><input type="checkbox" name="'+id+'" '+(config.hidden.includes(id)?'':'checked')+'>'+esc(panelNames[id])+'</label>'+
      '<div class="actions">'+[-1,1].map(n=>btn(n===1?'↓':'↑','data-move="'+n+'" aria-label="Move '+esc(panelNames[id])+(n===1?' down':' up')+'"')).join('')+'</div></div>').join('');
  }
  $('layout-launch').addEventListener('click',()=>{fill(layout);dialog.showModal();});
  $('layout-cancel').addEventListener('click',()=>dialog.close());
  $('layout-reset').addEventListener('click',()=>fill({}));
  form.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.preset)fill(layoutPresets[button.dataset.preset]);
    const row=button.closest('[data-row]');
    if(row&&button.dataset.move){
      const down=button.dataset.move==='1',other=down?row.nextElementSibling:row.previousElementSibling;
      if(other)rows.insertBefore(down?other:row,down?row:other);
      button.focus();
    }
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();event.stopPropagation();
    const order=[...rows.children].map(row=>row.dataset.row);
    const hidden=order.filter(id=>!form.elements[id].checked);
    if(hidden.length===order.length){
      const first=form.elements[order[0]];
      first.setCustomValidity('Keep at least one panel visible.');first.reportValidity();first.setCustomValidity('');return;
    }
    layout=validLayout({...Object.fromEntries(new FormData(form)),order,hidden});apply();dialog.close();
    let message='Layout saved for this browser.';
    try{localStorage.setItem(layoutKey,JSON.stringify(layout));}catch{message='Layout applied for this visit. Browser storage is unavailable.';}
    render(true);status(message);$('layout-launch').focus();
  });
}
`;
