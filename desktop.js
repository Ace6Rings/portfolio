const paper=$('#paper'),drawing=$('#drawing'),reading=$('#reader');
let narrow=false;
let sheets=[], allFiles=[], current, diagram, view, board, project;
let editor, cursor, pickup, pointer;
let mode='select',scale=1,tx=0,ty=0,fit=1,startPoint;
let treeOpen=!narrow;
const isDiagram=()=>view==='editor'&&!drawing.hidden;
const sheetById=id=>sheets.find(s=>s.id===id);
function pathFor(page){
  return page+'/'+project.id;
}
const visible={grid:true,wires:true,labels:true,frame:true,pins:true,parts:true,cross:false};
const commands={
 manager:['project_kicad','Project Manager'],leave:['project_close','Close project'],close:['project_close','Close editor'],sidebar:['hierarchy_nav','Toggle sidebar'],open:['open_project','Open project file'],
 print:['print_button','Print'],find:['find','Find a file'],copy:['copy','Copy page link'],
 back:['left','Previous sheet'],forward:['right','Next sheet'],parent:['up','Parent sheet'],root:['icon_eeschema_24','Schematic Editor'],
 pcb:['icon_pcbnew_24','PCB Editor'],plus:['zoom_in','Zoom in'],minus:['zoom_out','Zoom out'],fit:['zoom_fit_in_page','Fit to window'],
 grid:['grid','Grid'],select:['cursor','Select'],measure:['measurement','Measure distance'],wire:['add_line','Draw wire (W)'],delete:['','Delete wire (Del)'],undo:['','Undo (Ctrl+Z)'],redo:['','Redo (Ctrl+Y)'],
 pins:['pin_show_etype','Pins'],parts:['add_power','Components'],labels:['add_label','Labels'],frame:['sheetset','Drawing frame'],
 help:['help','Help and credits'],theme:['contrast_mode','Toggle theme'],cross:['cursor_fullscreen','Crosshair'],
 projects:['add_hierarchical_subsheet','Root sheet'],reports:['datasheet','Read project report'],fullscreen:['zoom_fit_to_objects','Toggle full screen'],
 reset:['refresh','Reset view'],download:['save','Download Markdown'],filelist:['directory_browser','Project files'],
 source:['library_browser','GitHub profile'],preview:['shape_3d','Open 3D viewer']
};
function commandIcon(id){
 const glyph={delete:'×',undo:'↶',redo:'↷'}[id];
 return glyph?`<span class="edit-icon" aria-hidden="true">${glyph}</span>`:icon(commands[id][0]);
}
function tools(list){
 return list.split(' ').map(id=>{
  if(id==='|')return '<i></i>';
  const [,title]=commands[id];
  return `<button data-cmd="${id}" aria-label="${title}" title="${title}">${commandIcon(id)}</button>`;
 }).join('');
}
function menus(){
 const groups=view==='editor'?{File:['manager','open','download','print'],Edit:['undo','redo','delete','copy','find'],View:['sidebar','grid','cross','frame','fit','fullscreen'],Inspect:['measure','projects','pcb'],Tools:['reports','source']}:
  {File:['manager','open','root','pcb'],Edit:['undo','redo','delete','copy','find'],View:['sidebar','reset','fullscreen'],Tools:['projects','reports','source']};
 if(view==='pcb')groups.View.shift();
 if(view==='manager')groups.File.shift();
 groups.File.push(view==='manager'?'leave':'close');
 if(!current?.isReport&&view==='editor')groups.File.splice(2,1);
 $('#menus').innerHTML=tools('sidebar')+Object.entries({...groups,Preferences:['theme'],Help:['help']}).map(([name,items])=>
  `<details><summary>${name}</summary><div>${items.map(id=>
   `<button data-cmd="${id}">${commandIcon(id)}${commands[id][1]}</button>`).join('')}</div></details>`).join('');
}
const closeMenus=except=>document.querySelectorAll('#menus details[open]').forEach(m=>{if(m!==except)m.open=false});
$('#toolbar').innerHTML=tools('manager open print | undo redo | copy find | reset plus minus fit | back parent forward | projects reports pcb')+'<nav id="path" aria-label="Sheet path"></nav>';
$('#quick').innerHTML=tools('filelist open | root pcb | find reset | help');
$('#left').innerHTML=tools('grid cross | pins labels | sidebar frame | help');
$('#right').innerHTML=tools('select | wire delete | parts projects | measure | find');
$('#preview-tools').innerHTML=tools('reset preview');
$('#filters .checks').innerHTML=Object.entries({all:'All items',parts:'Components',wires:'Wires',pins:'Pins',labels:'Labels',frame:'Frame'}).map(([k,v])=>`<label><input type="checkbox" value="${k}">${v}</label>`).join('');
$('#filters .checks').onchange=e=>{
 const key=e.target.value;
 for(const item of document.querySelectorAll('.checks input:not([value=all])')){
  if(key==='all'||key===item.value)visible[item.value]=e.target.checked;
 }
 if(!visible.wires&&(key==='all'||key==='wires')){
   editor?.cancel();
   pickup=null;
   if(mode==='wire')mode=paper.dataset.tool='select';
 }
 if((key==='frame'||key==='all')&&scale===1)resetView();
 sync();
};
function launch(href,image,name,description){
 return `<a class="launch" href="#${href}">${icon(image,48)}<span><b>${escapeText(name)}</b><small>${escapeText(description)}</small></span><i>›</i></a>`;
}
const file=(route,image,text)=>`<a href="#${route}">${icon(image)}<span>${escapeText(text)}</span></a>`;
function branch(s){
 const kids=sheets.filter(k=>k.parent===s.id);
 const link=`<a href="#${s.id}">${escapeText(s.title)} (page ${s.page})</a>`;
 return kids.length?`<details open><summary>${link}</summary><div>${kids.map(branch).join('')}</div></details>`:link;
}

// Derive every entry point, including file search and keyboard navigation, from one project.
function openProject(p){
 project=p;
 board=boards.find(b=>b.id===p.id);
 const root=pathFor('schematic'), report=pathFor('report'), pcb=pathFor('pcb');
 const heading=p.title;
 sheets=[
   {id:root,title:heading,file:heading+'.kicad_sch'},
   {id:pathFor('about'),title:'About Me',heading:heading+' — About Me',html:typeof projectAbout!=='undefined'?projectAbout[p.id]:'',file:'about_me.kicad_sch',parent:root},
   {id:report,title:heading+' report',html:p.html,isReport:true,file:p.id+'.md',parent:root},
   {id:pathFor('resume'),title:'Resume',heading:heading+' — Resume',file:'resume.kicad_sch',parent:root}
 ].map((s,n)=>({...s,page:n+1}));
 allFiles=[
  [root,'icon_eeschema_24',heading+'.kicad_sch'],
  ...(board?[[pcb,'icon_pcbnew_24',heading+'.gds']]:[]),
  [report,'datasheet',p.id+'.md'],
  [pathFor('about'),'icon_eeschema_24','about_me.kicad_sch'],
  [pathFor('resume'),'icon_eeschema_24','resume.kicad_sch']
 ];
 $('#files').innerHTML=`<details open><summary>${icon('project')}${escapeText(heading)}.kicad_pro</summary><div>${allFiles.map(f=>file(...f)).join('')}</div></details>`;
 $('#tree').innerHTML=branch(sheets[0]);
 $('#launcher h1').textContent=heading;
 $('#launcher .identity p').textContent=board?.description||'Engineering project';
 $('#editors').innerHTML=launch(root,'icon_eeschema','Schematic Editor','Explore the project sheets')+
   (board?launch(pcb,'icon_pcbnew','PCB Editor','Inspect the 3D GDS layout'):'');
 $('#mobile-report').href='#'+report;
 $('#launch-reports').innerHTML=launch(report,'datasheet',heading,'Read the project report');
 $('#board').hidden=!board;
 if(board){
   $('#preview-foot strong').textContent=heading+'.gds';
   $('#preview-foot small').textContent=board.size;
   $('#preview-foot a').href='#'+pcb;
   $('#model-name').textContent=board.description;
   $('#boardbar').innerHTML=`<a href="#${pathFor('project')}">${icon('project_kicad')} Project Manager</a><strong>${escapeText(heading)}.gds</strong><a href="#${report}">${icon('datasheet')} Read report</a>`;
 }
}
function sync(){
 $('#side').hidden=!treeOpen||view==='pcb';
 const disabled={delete:!isDiagram()||!editor?.selected,undo:!isDiagram(),redo:!isDiagram(),parent:!current.parent,back:current.page===1,forward:current.page===sheets.length};
 const pressed={sidebar:treeOpen,...visible,wire:mode==='wire',select:mode==='select',measure:mode==='measure'};
 for(const b of document.querySelectorAll('[data-cmd]')){
   const id=b.dataset.cmd;
   b.disabled=(!board&&(id==='pcb'||id==='preview'||id==='reset'&&!isDiagram()))||!!disabled[id]||(!isDiagram()&&id in pressed&&id!=='sidebar');
   if(id in pressed)b.setAttribute('aria-pressed',pressed[id]);
 }
 for(const [key,on] of Object.entries(visible))drawing.classList.toggle('hide-'+key,!on);
 const boxes=[...document.querySelectorAll('.checks input')];
 for(const box of boxes.slice(1))box.checked=visible[box.value];
 boxes[0].checked=boxes.slice(1).every(box=>box.checked);
 boxes[0].indeterminate=!boxes[0].checked&&boxes.slice(1).some(box=>box.checked);
 $('#filters').hidden=!isDiagram();
 $('#message').textContent=view==='manager'?'Project: '+project.title+'.kicad_pro':view==='pcb'?board.title+'.gds   ·   '+board.size:!isDiagram()?current.title:
  mode==='measure'?'Click two points to measure · Esc to cancel':mode==='wire'?'Click to place · Double-click to finish · Esc to cancel':
  editor?.selected?'Delete removes segment · Ctrl+Z undoes':'Drag sheets · Click to open · W draws a wire';
 $('#coords').hidden=!isDiagram();
 $('#zoom').hidden=view!=='editor';
 $('#page').textContent=view==='manager'?project.title:view==='pcb'?'3D GDS Viewer':'Sheet '+current.page+'/'+sheets.length;
}
// The desktop owns URL history. Each project keeps its own editor state.
function showPage(target){
 const [part,slug]=target.split('/');
 const selected=projects.find(p=>p.id===slug);
 closeMenus();
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 if(project!==selected)openProject(selected);
 current=sheetById(target)||sheets[0];
 view=part==='project'?'manager':part==='pcb'&&board?'pcb':'editor';
 if(part==='pcb'&&!board)current=sheetById(pathFor('report'));
 document.body.className=view;
 const inManager=view==='manager';
 if(inManager||view==='pcb')showDie(board);
 $('#side-title').textContent=inManager?'Project Files':'Schematic Hierarchy';
 menus();
 const path=[];
 for(let s=current;s;s=sheetById(s.parent))path.unshift(`<a href="#${s.id}">${escapeText(s.title)}</a>`);
 $('#path').innerHTML=path.join('<span>/</span>');
 $('#tree [aria-current]')?.removeAttribute('aria-current');
 const active=$('#tree a[href="#'+current.id+'"]');
 active.setAttribute('aria-current','page');
 for(let el=active.closest('details');el;el=el.parentElement.closest('details'))el.open=true;
 if(narrow)treeOpen=false;
 mode='select';
 paper.dataset.tool=mode;
 editor?.cancel();
 pointer=pickup=cursor=null;
 drawing.hidden=view!=='editor'||current!==sheets[0];
 reading.hidden=view!=='editor'||!drawing.hidden;
 reading.classList.toggle('placeholder',!current.html);
 $('#report h1').textContent=current.heading||project.title;
 $('#inspect').hidden=!board;
 $('#inspect').href='#'+pathFor('pcb');
 $('#copy').innerHTML=current.html||'<p>Under construction</p>';
 sync();
 if(view==='editor')resetView();
 reading.scrollTop=0;
}
function paint() {
  $('#zoom').textContent='Z '+Math.round(scale*100)+'%';
  if(!isDiagram()) {
    $('#report').style.fontSize=scale+'rem';
    return;
  }
  const factor=scale*fit;
  paper.setAttribute('viewBox',[-tx/factor,-ty/factor,drawing.clientWidth/factor,drawing.clientHeight/factor].join(' '));
  paper.classList.toggle('compact-pins',factor<.46);
  paper.style.setProperty('--pin-size',Math.min(52,Math.max(19,10.5/factor))+'px');
  if(pointer)updateCursor(pointer);
  let step=10*factor;
  while(step<6) step*=2;
  drawing.style.backgroundSize=step+'px '+step+'px';
  drawing.style.backgroundPosition=(tx-step/2)+'px '+(ty-step/2)+'px';
}
function resetView(){
  scale=1;
  if(isDiagram()){
    const w=drawing.clientWidth, h=drawing.clientHeight;
    if(!w||!h) return;
    if(!diagram) {
      diagram=schematic(current,sheets);
      paper.innerHTML=diagram.svg;
      editor=wireEditor(diagram,paper);
    }
    startPoint=null;
    $('#measurement').replaceChildren();
    fit=Math.min(w/diagram.width,h/diagram.height);
    tx=(w-diagram.width*fit)/2;
    ty=(h-diagram.height*fit)/2 + (visible.frame ? 0 : 40*fit);
  }
  paint();
}
function zoomBy(mult,x=drawing.clientWidth/2,y=drawing.clientHeight/2) {
  const next=Math.min(isDiagram()?8:2,Math.max(isDiagram() ? .35 : .7,scale*mult));
  tx=x-(x-tx)*next/scale;
  ty=y-(y-ty)*next/scale;
  scale=next;
  paint();
}
function run(id){
 if(id==='close')return parent.pcShell.closeEditor(window);
 if(id==='leave'){
   parent.pcShell.leaveProject(project.id);
   return;
 }
 if(id==='sidebar'||id==='filelist')treeOpen=!treeOpen;
 if(id==='theme')$('#theme').click();
 if(id==='help')$('#help').showModal();
 if(id==='print')window.print();
 if(id==='fullscreen'){
   if(document.fullscreenElement)document.exitFullscreen();
   else document.documentElement.requestFullscreen().catch(()=>$('#message').textContent='Full screen is unavailable in this browser');
 }
 if(id==='copy')navigator.clipboard.writeText(parent.location.href).then(()=>$('#message').textContent='Page link copied').catch(()=>$('#message').textContent=parent.location.href);
 if(id==='source')$('.github').click();
 if(id==='download'&&current.isReport){
   const a=document.createElement('a');
   a.href='reports/'+project.id+'.md';
   a.download=project.id+'.md';
   a.click();
 }
 if(id==='plus')zoomBy(1.2);
 if(id==='minus')zoomBy(1/1.2);
 if(id==='fit'||id==='reset'){
   if(view==='editor')resetView();
   else $('#gds [data-action=reset]')?.click();
 }
 if(id in visible)visible[id]=!visible[id];
 if(id==='frame'&&scale===1)resetView();
 if(id==='delete'&&!visible.wires)return;
 if(['undo','redo','delete'].includes(id)){
   visible.wires=true;
   editor?.edit(id);
   id='select';
 }
 if(['select','measure','wire'].includes(id)){
   pickup=null;
   editor?.cancel();
   if(id==='wire')visible.wires=true;
   mode=id;
   startPoint=null;
   $('#measurement')?.replaceChildren();
   paper.dataset.tool=mode;
 }
 const target={manager:pathFor('project'),root:pathFor('schematic'),
   parent:current.parent||pathFor('project'),projects:pathFor('schematic'),reports:pathFor('report'),
   pcb:pathFor('pcb'),preview:pathFor('pcb'),back:sheets[current.page-2]?.id,forward:sheets[current.page]?.id}[id];
 if(target)navigateTo(target);
 if(id==='open'){
   navigateTo('explorer/open-project');
   return;
 }
 if(id==='find'){
   const input=$('#finder input');
   input.value='';
   input.oninput();
   $('#finder').showModal();
   input.select();
 }
 sync();
}
function navigateTo(href){
 if(parent?.pcShell?.navigate)parent.pcShell.navigate(href);
 else parent.location.hash=href;
}
$('#finder input').oninput=()=>{
 const query=$('#finder input').value.trim().toLowerCase();
 $('#finder nav').innerHTML=allFiles.filter(([id,img,text])=>
   (text+' '+(sheetById(id)?.title||'')).toLowerCase().includes(query)).map(f=>file(...f)).join('')||'<p>No files found</p>';
};
$('#finder input').onkeydown=e=>{if(e.key==='Enter')$('#finder nav a')?.click()};
document.addEventListener('click',e=>{
 const link=e.target.closest('a[href^="#"]');
 if(link&&!e.defaultPrevented&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
   e.preventDefault();
   navigateTo(link.getAttribute('href'));
 }
 closeMenus(e.target.closest('#menus summary')?.parentElement);
 if(e.target.closest('#finder a'))$('#finder').close();
 const cmd=e.target.closest('[data-cmd]')?.dataset.cmd;
 if(cmd)run(cmd);
 if(narrow&&treeOpen&&!cmd&&(!e.target.closest('#side')||e.target.closest('a'))){treeOpen=false;sync()}
});
document.addEventListener('keydown',e=>{
 if(!parent.pcShell.isActive(window)||e.defaultPrevented||$('dialog[open]')||e.altKey)return;
 if(e.key==='Escape'&&$('#menus details[open]'))return closeMenus();
 const key=e.key.toLowerCase();
 if(isDiagram()&&editor){
   const ctrl=e.ctrlKey||e.metaKey;
   if(ctrl&&['z','y'].includes(key)){
     e.preventDefault();
     if(editor.dragging||editor.routing)return run('select');
     return run(key==='y'||e.shiftKey?'redo':'undo');
   }
   if(key==='escape'&&(mode!=='select'||editor.selected||editor.dragging))return run('select');
   if(!ctrl&&cursor&&mode==='wire'&&editor.routing){
     if(key==='k'){
       if(editor.place(cursor,true))run('select');
       return;
     }
     if(key==='/'){
       e.preventDefault();
       return editor.flip(cursor);
     }
   }
   if(!ctrl&&cursor&&mode==='select'&&(key==='g'||key==='m')){
     const part=paper.querySelector('[data-part]:hover');
     if(part&&!editor.dragging){
       e.preventDefault();
       pickup=cursor;
       editor.begin(+part.dataset.part,key==='m');
       $('#message').textContent='Click to place · Esc to cancel';
     }
     return;
   }
   if(!ctrl&&key==='w'){
     e.preventDefault();
     if(mode!=='wire')run('wire');
     if(cursor&&!editor.routing)editor.place(cursor);
     return;
   }
   if(key==='delete'&&mode==='select'&&!editor.selected){
     const hovered=paper.querySelector('[data-wire]:hover');
     if(hovered)editor.select(+hovered.dataset.wire);
   }
   if((key==='delete'||key==='backspace')&&editor.selected){
     e.preventDefault();
     return run('delete');
   }
 }
 if(key==='escape'&&narrow&&treeOpen)return run('sidebar');
 if(key==='escape'&&view==='manager')return;
 if(key==='escape')return run(view==='pcb'?'manager':mode!=='select'?'select':'parent');
 if(e.target.closest('.die'))return;
 const action=e.ctrlKey||e.metaKey?key==='k'?'find':null:view==='editor'?
   {home:'fit','+':'plus','=':'plus','-':'minus','?':'help'}[key]:key==='?'?'help':null;
 if(action){e.preventDefault();run(action)}
});
const points = new Map();
let origin, moved=false;
function local(e){
  const bounds=drawing.getBoundingClientRect();
  return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};
}
function world({x,y}) {
  return {x:(x-tx)/(scale*fit),y:(y-ty)/(scale*fit)};
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function measure(p) {
  const a=startPoint;
  $('#measurement').innerHTML=`<path d="M${a.x} ${a.y}L${p.x} ${p.y}" stroke="#0087ff" fill="none" stroke-width="2"/>`+
    `<circle cx="${a.x}" cy="${a.y}" r="4" fill="#0087ff"/>`+
    `<text x="${p.x+6}" y="${p.y-10}" class="note">${(distance(a,p)*297.0022/diagram.width).toFixed(2)} mm</text>`;
}
paper.addEventListener('wheel',e=>{
  e.preventDefault();
  const p=local(e);
  zoomBy(Math.exp(-Math.sign(e.deltaY)*Math.min(.24,Math.abs(e.deltaY)*.002)),p.x,p.y);
},{passive:false});
paper.onpointerdown=e=>{
  if(e.button>1) return;
  if(pickup&&!e.button){
    finishDrag();
    moved=true;
    return;
  }
  const p=local(e);
  points.set(e.pointerId,p);
  if(points.size===1) {
    origin=p;
    moved=false;
    const part=e.target.closest('[data-part]');
    if(!e.button&&part&&mode==='select')editor.begin(+part.dataset.part);
  } else {
    editor.cancel();
    moved=true;
  }
  // Capture on the original element so a stationary click still follows the sheet link.
  e.target.setPointerCapture(e.pointerId);
};
function updateCursor(event){
  const p=local(event), w=world(p);
  $('#coords').textContent='X '+(w.x*297.0022/diagram.width).toFixed(2)+'   Y '+(w.y*297.0022/diagram.width).toFixed(2);
  if(visible.cross){drawing.style.setProperty('--x',p.x+'px');drawing.style.setProperty('--y',p.y+'px');}
  cursor=w;
  if(mode==='wire')editor.hover(w);
  if(startPoint) measure(w);
  return p;
}
paper.onpointermove=e=>{
  pointer={clientX:e.clientX,clientY:e.clientY};
  const p=updateCursor(pointer);
  if(pickup)return editor.move(cursor.x-pickup.x,cursor.y-pickup.y);
  const prev=points.get(e.pointerId);
  if(!prev) return;
  if(!moved && distance(origin,p)<4) return;
  moved=true;
  points.set(e.pointerId,p);
  if(points.size===1) {
    if(editor.dragging)return editor.move((p.x-origin.x)/(fit*scale),(p.y-origin.y)/(fit*scale));
    tx+=p.x-prev.x;
    ty+=p.y-prev.y;
    paint();
  } else if(points.size===2) {
    const other=[...points.values()].find(pt=>pt!==p);
    zoomBy(distance(p,other)/Math.max(1,distance(prev,other)),other.x,other.y);
  }
};
function finishDrag(){
  const placed=editor.drop();
  pickup=null;
  sync();
  if(placed===false)$('#message').textContent='Move cancelled to keep separate wires from connecting';
}
paper.onpointerleave=()=>pointer=cursor=null;
paper.onpointerup=e=>{
  points.delete(e.pointerId);
  if(!pickup&&editor.dragging)finishDrag();
};
paper.onpointercancel=e=>{
  points.delete(e.pointerId);
  pickup=null;
  editor.cancel();
};
paper.oncontextmenu=e=>{
  if(mode==='wire'||pickup){e.preventDefault();run('select')}
};
paper.addEventListener('click',e=>{
  if(!e.detail) return;
  if(moved||mode!=='select') e.preventDefault();
  if(moved)return;
  if(mode==='select'&&e.target.closest('.contact'))run('wire');
  if(mode==='wire'){
    e.preventDefault();
    if(editor.place(world(local(e)),e.detail>=2))run('select');
  }else if(mode==='select'){
    const line=e.target.closest('[data-wire]');
    editor.select(line?+line.dataset.wire:-1);
    sync();
  }else if(mode==='measure'){
    const p=world(local(e));
    if(startPoint) {measure(p); startPoint=null;}
    else {startPoint=p; measure(p);}
  }
});

// Use the project window size, independent of the browser viewport.
new ResizeObserver(([entry])=>{
  const width=entry.contentRect.width;
  if(!width||narrow===(width<=900))return;
  narrow=width<=900;
  treeOpen=!narrow;
  if(current)sync();
}).observe($('#workbench'));
document.addEventListener('pointerdown',()=>parent.pcShell.activate(window),true);
showPage(parent.pcShell.pageFor(window));
let previousSize='';
new ResizeObserver(()=>{
 if(!isDiagram()||!drawing.clientWidth||!drawing.clientHeight)return;
 const size=drawing.clientWidth+'x'+drawing.clientHeight;
 if(size!==previousSize)resetView();
 previousSize=size;
}).observe(drawing);
