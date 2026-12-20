const $ = selector => document.querySelector(selector);
function escapeText(text) {
  return String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

const sheets = [
  { id:'root', title:'Root', file:'Steven Xie.kicad_sch' },
  { id:'about', title:'About Me', parent:'root', file:'about_me.kicad_sch' },
  { id:'projects', title:'Projects', parent:'root' },
  ...projects.map(p => ({...p, parent:'projects'})),
  { id:'resume', title:'Resume', parent:'root' }
].map((s,n) => ({file:s.id+'.kicad_sch',page:n+1,...s}));
const sheetById = id => sheets.find(s=>s.id===id);
const paper = $('#paper'), drawing = $('#drawing'), reading = $('#reading');
const narrow = matchMedia('(max-width: 760px)');
let current, diagram, mode='select', scale=1, tx=0, ty=0, fit=1, startPoint;
let treeOpen = !narrow.matches;
const isDiagram = () => !drawing.hidden;
const visible = {grid:true, wires:true, labels:true, frame:true};
const commands = {
  hierarchy:'Toggle hierarchy', open:'Open sheet', print:'Print current sheet', find:'Find a sheet',
  back:'Previous sheet', forward:'Next sheet', parent:'Parent sheet', root:'Root sheet',
  plus:'Zoom in', minus:'Zoom out', fit:'Fit to window', grid:'Show grid',
  select:'Select', hand:'Pan', measure:'Measure distance', wires:'Show wires',
  labels:'Show labels', frame:'Show drawing frame', help:'Keyboard shortcuts', theme:'Toggle dark mode'
};
const menuItems = {
  File:['open','print'], View:['hierarchy','plus','minus','fit','grid','wires','labels','frame'],
  Navigate:['root','parent','back','forward','find'], Preferences:['theme'], Help:['help']
};
function toolButtons(list) {
  return list.split(' ').map(id=>id==='|'?'<i></i>':
    `<button data-cmd="${id}" title="${commands[id]}" aria-label="${commands[id]}">${icon(id)}</button>`
  ).join('');
}
$('#logo').innerHTML=icon('logo');
$('#theme').innerHTML=icon('moon')+icon('sun')+'<span>Dark mode</span>';
$('#tools').innerHTML=toolButtons('hierarchy open print | back forward parent root | plus minus fit | find');
$('#rail').innerHTML=toolButtons('select hand measure | grid wires labels frame | help');
$('#menus').innerHTML=Object.entries(menuItems).map(([name,items])=>
  `<details><summary>${name}</summary><div>${items.map(id=>
    `<button data-cmd="${id}">${icon(id==='theme'?'moon':id)}${commands[id]}</button>`).join('')}</div></details>`
).join('');
const closeMenus = except => document.querySelectorAll('#menus details[open]').forEach(m=>{
  if (m!==except) m.open=false;
});
function branch(s) {
  const children=sheets.filter(child=>child.parent===s.id);
  return `<li><div class="row">
    ${children.length?`<button aria-expanded="true" aria-label="Toggle ${escapeText(s.title)} children"></button>`:'<i></i>'}
    <a href="#${s.id}">${icon('sheet')}<span>${escapeText(s.title)}</span></a>
    </div>${children.length?`<ul>${children.map(branch).join('')}</ul>`:''}</li>`;
}
$('#tree').innerHTML='<ul>'+branch(sheets[0])+'</ul>';
$('#tree').onclick=e=>{
  const b=e.target.closest('button');
  if(b) b.setAttribute('aria-expanded',b.getAttribute('aria-expanded')!=='true');
};
function sync() {
  $('#sidebar').hidden=!treeOpen;
  const disabled={parent:!current.parent,back:current.page===1, forward:current.page===sheets.length};
  const pressed={hierarchy:treeOpen, ...visible};
  for(const key of ['select','hand','measure']) pressed[key]=mode===key;
  for(const b of document.querySelectorAll('[data-cmd]')) {
    const id=b.dataset.cmd;
    b.disabled=!!disabled[id] || (!isDiagram() && id in pressed && id!=='hierarchy');
    if(id in pressed) b.setAttribute('aria-pressed',pressed[id]);
  }
  for(const [key,on] of Object.entries(visible)) drawing.classList.toggle('hide-'+key,!on);
  $('#message').textContent = !isDiagram()? current.title : mode==='measure'?'Click two points to measure · Esc to cancel':
    mode==='hand'?'Drag to pan · Scroll to zoom':'Click a sheet to open  ·  Drag to pan  ·  Scroll to zoom';
  $('#coords').hidden=$('#pitch').hidden=!isDiagram();
  $('#pitch').textContent=visible.grid?'Grid 2.54 mm':'Grid off';
  $('#page').textContent='Sheet '+current.page+'/'+sheets.length;
}
function route() {
  const id=location.hash.slice(1).replace(/^(report-)?proj-/,'');
  current=sheetById(id==='gds'?'aceputerv2':id)||sheets[0];
  const title=current.id==='root'?'Steven Xie':current.title+' — Steven Xie';
  document.title=title+' — Schematic Editor';
  $('#caption').textContent=document.title;
  const path=[];
  for(let s=current;s;s=sheetById(s.parent)) {
    path.unshift(`<a href="#${s.id}">${escapeText(s.title)}</a>`);
  }
  $('#path').innerHTML=icon('sheet')+path.join('<span>/</span>');
  $('#tree [aria-current]')?.removeAttribute('aria-current');
  const active=$('#tree a[href="#'+current.id+'"]');
  active.setAttribute('aria-current','page');
  for(let el=active.closest('ul').closest('li');el;el=el.parentElement.closest('li')){
    el.querySelector('button').setAttribute('aria-expanded',true);
  }
  $('#properties dl').innerHTML=Object.entries({
    'Sheet name':current.title,'File':current.file,'Page':current.page+' / '+sheets.length,
    'Parent':sheetById(current.parent)?.title||'—'
  }).map(([key,val])=>`<dt>${key}</dt><dd title="${escapeText(val)}">${escapeText(val)}</dd>`).join('');
  if(narrow.matches) treeOpen=false;
  mode='select';
  paper.dataset.tool=mode;
  diagram=null;
  drawing.hidden=!['root','projects'].includes(current.id);
  reading.hidden=!drawing.hidden;
  $('#jump').hidden=$('#gds').hidden=current.id!=='aceputerv2';
  reading.classList.toggle('placeholder',!current.html);
  $('#reading h1').textContent=current.title;
  // The compiler escapes raw HTML and rejects unsafe links. The URL only selects a known sheet.
  $('#body-copy').innerHTML=current.html||'<p>Under construction</p>';
  for(const table of $('#body-copy').querySelectorAll('table')){
    const wrap=document.createElement('div');
    wrap.className='table-wrap';
    table.replaceWith(wrap);
    wrap.append(table);
  }
  sync();
  resetView();
  reading.scrollTop=0;
  if(id==='gds') requestAnimationFrame(()=>$('#gds').scrollIntoView({block:'center'}));
}
function paint() {
  $('#zoom').textContent='Z '+Math.round(scale*100)+'%';
  if(!isDiagram()) {
    $('#reading article').style.fontSize=scale+'em';
    return;
  }
  const factor=scale*fit;
  paper.setAttribute('viewBox',[-tx/factor,-ty/factor,drawing.clientWidth/factor,drawing.clientHeight/factor].join(' '));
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
    const portrait=w/h<0.84;
    if(!diagram||diagram.portrait!==portrait) {
      diagram=schematic(current,sheets,portrait);
      diagram.portrait=portrait;
      paper.innerHTML=diagram.svg;
    }
    startPoint=null;
    $('#measurement').replaceChildren();
    fit=Math.min(w/diagram.width,h/diagram.height);
    tx=(w-diagram.width*fit)/2;
    ty=(h-diagram.height*fit)/2;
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
function run(id) {
  if(id==='hierarchy') treeOpen=!treeOpen;
  if(id==='theme') $('#theme').click();
  if(id==='help') $('#help').showModal();
  if(id==='print') window.print();
  if(id==='plus') zoomBy(1.2);
  if(id==='minus') zoomBy(1/1.2);
  if(id==='fit') resetView();
  if(id in visible) visible[id]=!visible[id];
  if(['select','hand','measure'].includes(id)){
    mode=id;
    startPoint=null;
    $('#measurement')?.replaceChildren();
    if(isDiagram()) paper.dataset.tool=mode;
  }
  if(['root','back','forward','parent'].includes(id)) {
    const target={root:'root',parent:current.parent,back:sheets[current.page-2]?.id,forward:sheets[current.page]?.id}[id];
    if(target) location.hash=target;
  }
  if(id==='open'||id==='find'){
    const input=$('#finder input');
    input.value='';
    input.oninput();
    $('#finder').showModal();
    input.focus();
  }
  sync();
}
$('#finder input').oninput=()=>{
  const query=$('#finder input').value.trim().toLowerCase();
  $('#finder nav').innerHTML=sheets.filter(s=>(s.title+' '+s.file).toLowerCase().includes(query)).map(s=>
    `<a href="#${s.id}">${icon('sheet')}${escapeText(s.title)}</a>`).join('') || '<p>No sheets found</p>';
};
$('#finder input').onkeydown=e=>{
  if(e.key==='Enter') $('#finder nav a')?.click();
};
document.addEventListener('click',e=>{
  closeMenus(e.target.closest('summary')?.parentElement);
  if(e.target.closest('#finder a')) $('#finder').close();
  const cmd=e.target.closest('[data-cmd]')?.dataset.cmd;
  if(cmd) run(cmd);
  if(narrow.matches && treeOpen && !cmd && (!e.target.closest('#sidebar')||e.target.closest('a'))){
    treeOpen=false;
    sync();
  }
});
document.addEventListener('keydown',e=>{
  if($('dialog[open]')||e.target.closest('.die')||e.altKey) return;
  if(e.key==='Escape' && $('#menus details[open]')) return closeMenus();
  const key=e.key.toLowerCase();
  const action=e.ctrlKey||e.metaKey ? key==='k'?'find':null:
    {escape:mode!=='select'?'select':'parent',home:'fit','+':'plus','=':'plus','-':'minus',g:'grid','?':'help'}[key];
  if(action){
    e.preventDefault();
    run(action);
  }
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
    `<text x="${p.x+6}" y="${p.y-10}" class="note">${(distance(a,p)*.254).toFixed(2)} mm</text>`;
}
paper.addEventListener('wheel',e=>{
  e.preventDefault();
  const p=local(e);
  zoomBy(Math.exp(-Math.sign(e.deltaY)*Math.min(.24,Math.abs(e.deltaY)*.002)),p.x,p.y);
},{passive:false});
paper.onpointerdown=e=>{
  if(e.button>1) return;
  const p=local(e);
  points.set(e.pointerId,p);
  if(points.size===1) {
    origin=p;
    moved=false;
  } else moved=true;
  // Capture on the original element so a stationary click still follows the sheet link.
  e.target.setPointerCapture(e.pointerId);
};
paper.onpointermove=e=>{
  const p=local(e), w=world(p);
  $('#coords').textContent='X '+(w.x*.254).toFixed(2)+'   Y '+(w.y*.254).toFixed(2);
  if(startPoint) measure(w);
  const prev=points.get(e.pointerId);
  if(!prev) return;
  if(!moved && distance(origin,p)<4) return;
  moved=true;
  points.set(e.pointerId,p);
  if(points.size===1) {
    tx+=p.x-prev.x;
    ty+=p.y-prev.y;
    paint();
  } else if(points.size===2) {
    const other=[...points.values()].find(pt=>pt!==p);
    zoomBy(distance(p,other)/Math.max(1,distance(prev,other)),other.x,other.y);
  }
};
paper.onpointerup=paper.onpointercancel=e=>points.delete(e.pointerId);
paper.addEventListener('click',e=>{
  if(!e.detail) return;
  if(moved||mode!=='select') e.preventDefault();
  if(!moved&&mode==='measure'){
    const p=world(local(e));
    if(startPoint) {measure(p); startPoint=null;}
    else {startPoint=p; measure(p);}
  }
});
$('#jump').onclick=()=>{
  const report=$('#body-copy');
  report.focus({preventScroll:true});
  report.scrollIntoView({block:'start'});
};
narrow.onchange=()=>{treeOpen=!narrow.matches;sync();};
window.addEventListener('hashchange',route);
route();
new ResizeObserver(()=>{if(isDiagram()) resetView();}).observe(drawing);
