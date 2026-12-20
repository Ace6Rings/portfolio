// The desktop owns navigation until the user opens a specific project.
function initDesktop(boards) {
 const get = selector => document.querySelector(selector);
 const windows = get('#windows');
 const programs = {
  explorer: ['File Explorer','pc/computer.ico'],
  kicad: ['KiCad','icons/icon_kicad_48.png'],
  projects: ['Projects','pc/folder.png'],
  about: ['About Me','pc/people.ico'],
  resume: ['Resume','pc/notepad.png'],
  welcome: ['Welcome','pc/win.png'],
  github: ['GitHub','pc/github.png']
 };
 const github='https://github.com/Ace6Rings';
 const img=src=>`<img src="${src}" draggable="false" alt="">`;
 const appIcon=id=>img(programs[id][1]);
 const shortcut=id=>{
   const url=id==='github'?`href="${github}" target="_blank" rel="noopener noreferrer"`:`href="#${id==='projects'?'explorer/projects':id}"`;
   return `<a ${url}>${appIcon(id)}<span>${programs[id][0]}</span></a>`;
 };
 const cards=projects.map(p=>({...p,hasBoard:boards.some(b=>b.id===p.id)}));
 const files=[
  ['explorer/projects','Projects','pc/folder.png','File folder'],
  ['about','About Me','pc/people.ico','Application'],
  ['resume','Resume','pc/notepad.png','Document'],
  ['kicad','KiCad','icons/icon_kicad_48.png','Application'],
  ['welcome','Welcome','pc/win.png','Application']
 ];
 const folders=[
   ['KiCad projects',cards.map(p=>['project/'+p.id,p.title+'.kicad_pro','icons/project_kicad_24.png','KiCad project'])],
   ['Project reports',cards.map(p=>['report/'+p.id,p.id+'.md','pc/notepad.png','Markdown document'])],
   ['Chip layouts',cards.filter(p=>p.hasBoard).map(p=>['pcb/'+p.id,p.title+'.gds','icons/icon_pcbnew_48.png','GDS layout'])]
 ];
 let active='', serial=1, shellActive=true;
 const tasks=new Map();
 const names=['explorer','kicad','projects','about','resume','github'];
 get('#shortcuts').innerHTML=names.map(shortcut).join('');
 const menu=get('#start-menu');
 menu.innerHTML=`<header>${img('pc/user.png')}Steven Xie</header>
    <div class="start-links"><div>${['kicad','explorer','welcome'].map(shortcut).join('')}</div>
    <div>${['projects','about','resume','github'].map(shortcut).join('')}</div></div>
    <footer><a href="#desktop">${appIcon('explorer')} Show Desktop</a></footer>`;
 function showWelcome(){
   try{return localStorage.getItem('skip-welcome')!=='yes'}catch{return true}
 }
 function welcome(el){
   el.innerHTML=`<div class="greeting">
     <div class="processor" aria-hidden="true"></div>
     <article>
       <h1>Hi, I’m Steven Xie.</h1>
       <p>I design CPUs and build computers.</p>
       <p>Open <strong>KiCad</strong> to explore my designs in 3D, or use <strong>File Explorer</strong> to browse my projects and write-ups.</p>
     </article>
    </div>
    <footer class="welcome-actions">
      <label><input type="checkbox" ${showWelcome()?'checked':''}> Show at startup</label>
      <a class="xp-button primary" href="#kicad">${appIcon('kicad')} Open KiCad</a>
      <a class="xp-button" href="#explorer">${appIcon('projects')} Browse files</a>
    </footer>`;
   el.querySelector('input').onchange=e=>{
     try {localStorage.setItem('skip-welcome',e.target.checked?'no':'yes')}catch{}
   };
 }
 function explorer(el,inside){
   const menus={
     File:['Open Projects','Close'],Edit:['Find'],View:['Tiles','List','Folders'],
     Favorites:['Steven’s PC','Projects','About Me','Resume'],Tools:['Search','Folders'],Help:['Welcome']
   };
   const path=inside?'Steven’s PC \\ Projects':'Steven’s PC';
   const group=(title,body)=>`<details open><summary>${title}</summary>${body}</details>`;
   el.innerHTML=`<nav class="xp-menus">${Object.entries(menus).map(([name,items])=>
     `<details><summary>${name}</summary><div>${items.map(item=>`<button data-op="${item}">${item}</button>`).join('')}</div></details>`).join('')}
     ${img('pc/win.png')}</nav>
    <div class="explorer-bar">
     <button data-back ${inside?'':'disabled'}>${img('pc/back.png')} Back</button>
     <button data-forward aria-label="Forward" ${inside?'disabled':''}>${img('pc/forward.png')}</button>
     <a href="${inside?'#explorer':'#desktop'}" title="Up one level">${img('pc/up.png')}</a>
     <i></i><button data-op="Search">${img('pc/search.png')} Search</button>
     <button data-op="Folders">${img('pc/folder.png')} Folders</button>
     <i></i><button data-op="Switch" title="Change view" aria-label="Change view"><span class="xp-views"></span>▾</button>
    </div>
    <form class="address"><span>Address</span><div>${appIcon(inside?'projects':'explorer')}<input aria-label="Address" value="${path}"><button type="button" data-op="Paths" aria-label="Address history">⌄</button></div><button>${img('pc/go.png')} Go</button>
    <section hidden><a href="#explorer">Steven’s PC</a><a href="#explorer/projects">Projects</a></section></form>
    <div class="folder-view">
      <aside>${group('File and Folder Tasks','<button data-op="Search">Search for files</button><button data-op="Switch">Change the view</button>')}
      ${group('Other Places',['explorer','projects','about','resume'].map(shortcut).join(''))}
      ${group('Details',`<p><b>${inside?'Projects':'Steven’s PC'}</b><br>${inside?'File folder':'My Computer'}</p>`)}
      </aside>
      <div class="file-cards"><div class="xp-search" hidden><input type="search" aria-label="Search files" placeholder="Search files"><button data-op="Search" aria-label="Close search">×</button></div><section></section></div>
    </div>
    <div class="explorer-status"></div>`;
   el.querySelector('.file-cards').classList.toggle('list-mode',el.dataset.list==='true');
   el.querySelector('aside').classList.toggle('tree-mode',el.dataset.tree==='true');
   el.querySelector('[data-back]').onclick=()=>location.hash='explorer';
   el.querySelector('[data-forward]').onclick=()=>location.hash='explorer/projects';
   const input=el.querySelector('input[type=search]');
   const addr=el.querySelector('.address'), paths=addr.querySelector('section');
   addr.onsubmit=e=>{
     e.preventDefault();
     const value=addr.querySelector('input').value.trim().toLowerCase().replace("'",'’');
     if(value.endsWith('projects'))location.hash='explorer/projects';
     else if(!value||value==='steven’s pc')location.hash='explorer';
     else {input.parentElement.hidden=false; input.value=value;draw()}
   };
   const dismissMenus=()=>{el.querySelectorAll('.xp-menus details').forEach(m=>m.open=false);paths.hidden=true};
   el.onfocusout=e=>{if(!el.contains(e.relatedTarget))dismissMenus()};
   el.onkeydown=e=>{if(e.key==='Escape'&&el.querySelector('.xp-menus details[open],.address section:not([hidden])')){dismissMenus();e.preventDefault()}};
   el.onclick=e=>{
     const summary=e.target.closest('.xp-menus summary');
     const wasOpen=summary?.parentNode.open;
     const op=e.target.closest('[data-op]')?.dataset.op;
     const showPaths=paths.hidden;
     dismissMenus();
     if(summary){e.preventDefault();summary.parentNode.open=!wasOpen;return}
     if(!op)return;
     const pane=el.querySelector('aside'),cards=el.querySelector('.file-cards');
     if(op==='Paths')paths.hidden=!showPaths;
     else if(op==='Folders')el.dataset.tree=pane.classList.toggle('tree-mode');
     else if(op==='Close')closeApp('explorer');
     else if(['Switch','List','Tiles'].includes(op))el.dataset.list=cards.classList.toggle('list-mode',op==='Switch'?!cards.classList.contains('list-mode'):op==='List');
     else if(op==='Search'||op==='Find'){
       input.parentElement.hidden=op==='Search'&&!input.parentElement.hidden;
       if(input.parentElement.hidden){input.value='';draw()}else input.focus();
     }else location.hash=({'Steven’s PC':'explorer',Projects:'explorer/projects','Open Projects':'explorer/projects','About Me':'about',Resume:'resume',Welcome:'welcome'})[op];
   };
   const draw=()=>{
     const q=input.value.trim().toLowerCase();
     let count=0;
     const groups=inside?folders:[['Files and folders',files],...(q?folders:[])];
     const html=groups.map(([title,items])=>{
       const matching=items.filter(item=>item[1].toLowerCase().includes(q));
       count+=matching.length;
       return matching.length?`<h3>${title}</h3><div>`+matching.map(([url,name,pic,type])=>
         `<a href="#${url}">${img(pic)}<span>${escapeText(name)}<small>${type}</small></span></a>`).join('')+'</div>':'';
     }).join('');
     el.querySelector('.file-cards section').innerHTML=html||'<p>No matching files</p>';
     el.querySelector('.explorer-status').textContent=count+' object'+(count===1?'':'s');
   };
   input.oninput=draw;
   input.onkeydown=e=>{if(e.key==='Enter')el.querySelector('.file-cards a')?.click()};
   draw();
 }
 function makeWindow(id){
   const win=document.createElement('section');
   win.className='xp-window '+id+'-app';
   win.setAttribute('aria-label',programs[id][0]);
   win.dataset.app=id;
   const title=id==='kicad'?'KiCad 10.0 — Project Manager':id==='welcome'?'Welcome to Steven’s PC':programs[id][0];
   win.innerHTML=`<header class="xp-caption">
    ${appIcon(id)}<strong>${title}</strong>
    <button class="min" aria-label="Minimize" title="Minimize"></button>
    ${id==='welcome'?'':'<button class="max" aria-label="Maximize" title="Maximize"></button>'}
    <button class="close" aria-label="Close" title="Close"></button>
    </header><div class="xp-content"></div>`;
   const content=win.lastElementChild;
   windows.append(win);
   if(id==='welcome')welcome(content);
   else if(id==='kicad'){
     content.classList.add('ki-start');
     mountKiCad(content,cards);
   }else if(id!=='explorer')content.innerHTML='<div class="construction">Under construction</div>';
   installWindowControls(win,id);
   return win;
 }
 function clampToScreen(win,x,y){
   const left=Math.max(0,Math.min(windows.clientWidth-win.offsetWidth,x));
   const top=Math.max(0,Math.min(windows.clientHeight-win.offsetHeight,y));
   win.style.left=left+'px';
   win.style.top=top+'px';
   win.style.transform='none';
 }
 function installWindowControls(win,id){
   const caption=win.firstElementChild;
   const max=caption.querySelector('.max');
   const maximize=()=>{
     if(!max)return;
     const expanded=win.classList.toggle('expanded');
     max.title=expanded?'Restore':'Maximize';
     max.setAttribute('aria-label',max.title);
     if(!expanded&&win.style.left)clampToScreen(win,win.offsetLeft,win.offsetTop);
   };
   if(max)max.onclick=maximize;
   caption.ondblclick=e=>{if(!e.target.closest('button'))maximize()};
   caption.querySelector('.min').onclick=()=>minimize(id);
   caption.querySelector('.close').onclick=()=>closeApp(id);
   win.onpointerdown=e=>{
     if(active!==id){
       history.replaceState(null,'','#'+tasks.get(id).route);
       focusApp(id);
     }
   };
   let drag;
   caption.onpointerdown=e=>{
     if(e.button||e.target.closest('button')||win.classList.contains('expanded')||innerWidth<=650)return;
     const rect=win.getBoundingClientRect();
     drag=[e.clientX-rect.left,e.clientY-rect.top];
     caption.setPointerCapture(e.pointerId);
   };
   caption.onpointermove=e=>{
     if(drag)clampToScreen(win,e.clientX-drag[0],e.clientY-drag[1]);
   };
   caption.onlostpointercapture=()=>drag=null;
 }
 function focusApp(id){
   active=id;
   const task=tasks.get(id);
   for(const [key,obj] of tasks){
     obj.win?.classList.toggle('inactive',key!==id);
   }
   if(task?.win&&shellActive){
     task.win.hidden=false;
     task.win.style.zIndex=++serial;
     if(task.win.style.left&&!task.win.classList.contains('expanded'))clampToScreen(task.win,task.win.offsetLeft,task.win.offsetTop);
   }
   document.title=(id?programs[id][0]+' — ':'')+'Steven Xie’s PC';
   taskButtons();
 }
 function taskButtons(){
   get('#tasks').innerHTML=Array.from(tasks,([id,task])=>
     `<button data-task="${id}" aria-pressed="${active===id}" title="${programs[id][0]}">${appIcon(id)}<span>${id==='kicad'&&task.route!=='kicad'?'KiCad — Project':programs[id][0]}</span></button>`).join('');
 }
 function dismiss(id){
   tasks.get(id)?.win?.remove();
   tasks.delete(id);
 }
 function minimize(id){
   const task=tasks.get(id);
   if(task?.win)task.win.hidden=true;
   const top=[...tasks.values()].filter(t=>t.win&&!t.win.hidden).sort((a,b)=>b.win.style.zIndex-a.win.style.zIndex)[0];
   location.hash=top?.route||'desktop';
 }
 function closeApp(id){
   dismiss(id);
   minimize(id);
 }
 function hidePopups(){
   menu.hidden=true;
   get('#calendar').hidden=true;
   get('#start').setAttribute('aria-expanded','false');
   get('#clock').setAttribute('aria-expanded','false');
 }
 function open(target){
   hidePopups();
   shellActive=true;
   get('#pc').hidden=false;
   if(!target||target==='index')target=showWelcome()?'welcome':'desktop';
   let id=target.split('/')[0];
   if(!['welcome','explorer','kicad','about','resume'].includes(id))id='desktop';
   if(id==='desktop'){
     for(const task of tasks.values())if(task.win)task.win.hidden=true;
     focusApp('');
     return;
   }
   if(id!=='welcome'&&active==='welcome')dismiss('welcome');
   let task=tasks.get(id);
   if(!task){
     task={win:makeWindow(id)};
     tasks.set(id,task);
   }
   task.route=target;
   if(id==='explorer'){
     explorer(task.win.lastElementChild,target==='explorer/projects');
     task.win.querySelector('.xp-caption strong').textContent=target==='explorer/projects'?'Projects — File Explorer':'File Explorer';
   }
   focusApp(id);
 }
 function workbench(hash){
   hidePopups();
   shellActive=false;
   get('#pc').hidden=true;
   if(active==='welcome')dismiss('welcome');
   let task=tasks.get('kicad');
   if(!task){
     task={win:makeWindow('kicad')};
     tasks.set('kicad',task);
   }
   task.win.hidden=true;
   task.route=hash;
   active='kicad';
   taskButtons();
 }
 get('#tasks').onclick=e=>{
   const task=e.target.closest('[data-task]')?.dataset.task;
   if(!task)return;
   if(task===active)minimize(task);
   else location.hash=tasks.get(task).route;
 };
 get('#show-desktop').onclick=()=>location.hash='desktop';
 get('[data-minimize]').onclick=()=>minimize('kicad');
 function clock(){
   const time=new Date();
   get('#clock').textContent=time.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
   get('#clock').title=time.toLocaleDateString('en-US',{dateStyle:'full'});
 }
 clock();
 setInterval(clock,10000);
 function drawMonth(){
   const date=new Date(), day=date.getDate();
   date.setDate(1);
   const length=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
   get('#calendar').innerHTML='<b>'+date.toLocaleDateString('en-US',{month:'long',year:'numeric'})+'</b>'+
     '<div>'+[...'SMTWTFS'].map(d=>'<strong>'+d+'</strong>').join('')+'<span></span>'.repeat(date.getDay())+
     Array.from({length},(_,i)=>`<span class="${i+1===day?'today':''}">${i+1}</span>`).join('')+'</div>';
 }
 for(const [btn,popup] of [[get('#start'),menu],[get('#clock'),get('#calendar')]]){
   btn.onclick=()=>{
     const show=popup.hidden;
     hidePopups();
     if(show){
       if(popup!==menu)drawMonth();
       popup.hidden=false;
       btn.setAttribute('aria-expanded','true');
     }
   };
 }
 document.addEventListener('pointerdown',e=>{
   if(!e.target.closest('#start,#clock,#calendar,#start-menu'))hidePopups();
 });
 document.addEventListener('click',e=>{if(e.target.closest('#start-menu a'))hidePopups()});
 document.addEventListener('keydown',e=>{
   if(e.key!=='Escape')return;
   if(!menu.hidden||!get('#calendar').hidden){
     hidePopups();
     e.preventDefault();
   }else if(shellActive&&active&&!e.defaultPrevented){
     closeApp(active);
     e.preventDefault();
   }
 });
 window.addEventListener('resize',()=>{
   for(const {win} of tasks.values())if(win?.style.left&&!win.hidden&&!win.classList.contains('expanded'))
     clampToScreen(win,win.offsetLeft,win.offsetTop);
 });
 return {open,workbench};
}
