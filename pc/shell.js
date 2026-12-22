// Apps and project windows share the XP window manager.
function initDesktop(boards) {
 const get = selector => document.querySelector(selector);
 const windows = get('#windows');
 const programs = {
  simple: ['README.md','pc/notepad.png'],
  picker: ['Open KiCad Project','pc/folder.png'],
  explorer: ['File Explorer','pc/computer.ico'],
  kicad: ['KiCad','icons/icon_kicad_48.png'],
  projects: ['Projects','pc/folder.png'],
  about: ['About Me','pc/people.ico'],
  resume: ['Resume','pc/notepad.png'],
  welcome: ['Welcome','pc/win.png'],
  notepad: ['Notepad','pc/notepad.png'],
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
  ['simple','README.md','pc/notepad.png','Markdown document'],
  ['explorer/projects','Projects','pc/folder.png','File folder'],
  ['about','About Me','pc/people.ico','Application'],
  ['resume','Resume','pc/notepad.png','Document'],
  ['kicad','KiCad','icons/icon_kicad_48.png','Application'],
  ['welcome','Welcome','pc/win.png','Application']
 ];
 const folders=[
   ['KiCad projects',cards.map(p=>['project/'+p.id,p.title+'.kicad_pro','icons/project_kicad_24.png','KiCad project'])],
   ['Schematics',cards.map(p=>['schematic/'+p.id,p.title+'.kicad_sch','icons/icon_eeschema_48.png','KiCad schematic'])],
   ['Chip layouts',cards.filter(p=>p.hasBoard).map(p=>['pcb/'+p.id,p.title+'.gds','icons/icon_pcbnew_48.png','GDS layout'])],
   ['Project reports',cards.map(p=>['open-md/'+p.id,p.id+'.md','pc/notepad.png','Markdown document'])]
 ];
 let active='', serial=1;
 const tasks=new Map();
 const names=['explorer','kicad','projects','about','resume','github'];
 get('#shortcuts').innerHTML=names.map(shortcut).join('');
 const menu=get('#start-menu');
 menu.innerHTML=`<header>${img('pc/user.png')}Steven Xie</header>
    <div class="start-links"><div>${['kicad','explorer','welcome'].map(shortcut).join('')}<a href="simple.html" data-view="simple">${appIcon('simple')}Simple view</a></div>
    <div>${['projects','about','resume','github'].map(shortcut).join('')}</div></div>
    <footer><a href="#desktop">${appIcon('explorer')} Show Desktop</a></footer>`;
 function welcome(el){
   el.innerHTML=`<div class="greeting">
     <div class="processor" aria-hidden="true"></div>
     <article>
       <h1>Hi, I’m Steven Xie.</h1>
       <p>I design cool projects like CPUs and [placeholder].</p>
       <p>Choose a view. You can switch again from the Start menu or README.md.</p>
     </article>
    </div>
    <footer class="welcome-actions">
      <div class="simple-callout-wrap">
        <div class="sc-btn-box">
          <a class="xp-button" href="simple.html" data-view="simple">${appIcon('simple')}<span><b>Simple view</b>Open plain HTML page</span></a>
          <div class="simple-callout" aria-hidden="true">
            <img class="sc-circle" src="public/assets/callout/red-circle.svg" alt="">
            <img class="sc-arrow sc-a1" src="public/assets/callout/red-arrow.svg" alt="">
            <img class="sc-arrow sc-a2" src="public/assets/callout/red-arrow.svg" alt="">
            <img class="sc-arrow sc-a3" src="public/assets/callout/red-arrow.svg" alt="">
            <img class="sc-arrow sc-a4" src="public/assets/callout/red-arrow.svg" alt="">
            <img class="sc-arrow sc-a5" src="public/assets/callout/red-arrow.svg" alt="">
          </div>
        </div>
        <span class="sc-note">click if you are Johnny or Nick</span>
      </div>
      <a class="xp-button" href="#desktop" data-view="desktop">${appIcon('explorer')}<span><b>Interactive desktop</b>Explore Windows XP and KiCad</span></a>
    </footer>`;
 }
 function readme(el){
   el.innerHTML=`<article class="readme">${readmeHtml}</article>
     <footer class="np-status"><span>Markdown</span><a href="#desktop" data-view="desktop">Show desktop</a></footer>`;
 }
 function explorer(el,inside,nav,projectOnly=false){
   const fromReadme=nav.stack[nav.index]==='simple/projects';
   const projectsPath=fromReadme?'simple/projects':'explorer/projects';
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
     <button data-back ${nav.index>0||fromReadme?'':'disabled'}>${img('pc/back.png')} Back</button>
     <button data-forward aria-label="Forward" ${nav.index<nav.stack.length-1?'':'disabled'}>${img('pc/forward.png')}</button>
     <a href="${fromReadme?'#simple':inside?'#explorer':'#desktop'}" title="Up one level">${img('pc/up.png')}</a>
     <i></i><button data-op="Search">${img('pc/search.png')} Search</button>
     <button data-op="Folders">${img('pc/folder.png')} Folders</button>
     <i></i><button data-op="Switch" title="Change view" aria-label="Change view"><span class="xp-views"></span>▾</button>
    </div>
    <form class="address"><span>Address</span><div>${appIcon(inside?'projects':'explorer')}<input aria-label="Address" value="${path}"><button type="button" data-op="Paths" aria-label="Address history">⌄</button></div><button>${img('pc/go.png')} Go</button>
    <section hidden><a href="#explorer">Steven’s PC</a><a href="#${projectsPath}">Projects</a></section></form>
    <div class="folder-view">
      <aside>${group('File and Folder Tasks','<button data-op="Search">Search for files</button><button data-op="Switch">Change the view</button>')}
      ${group('Other Places',(fromReadme?['simple','about','resume']:['explorer','projects','about','resume']).map(shortcut).join(''))}
      ${group('Details',`<p><b>${inside?'Projects':'Steven’s PC'}</b><br>${fromReadme||projectOnly?'Select a KiCad project (.kicad_pro)':inside?'File folder':'My Computer'}</p>`)}
      </aside>
      <div class="file-cards"><div class="xp-search" hidden><input type="search" aria-label="Search files" placeholder="Search files"><button data-op="Search" aria-label="Close search">×</button></div><section></section></div>
    </div>
    ${projectOnly?`<div class="xp-filter-bar"><label>Files of type: <select data-filter-type><option value="pro" selected>KiCad project files (*.kicad_pro)</option><option value="all">All files (*.*)</option></select></label><button type="button" class="xp-button" data-op="Close">Cancel</button></div>`:''}
    <div class="explorer-status"></div>
    <div class="xp-openwith-overlay" hidden>
      <section class="xp-openwith" role="dialog" aria-modal="true" aria-labelledby="xp-ow-title">
        <header><strong id="xp-ow-title">Open With</strong><button type="button" data-ow-close aria-label="Close">×</button></header>
        <div class="xp-ow-body">
          <p class="xp-ow-prompt"></p>
          <div class="xp-ow-list">
            <a class="xp-ow-opt" data-ow-kicad href="#report/aceputer">${img('icons/icon_kicad_48.png')}<span><strong>KiCad</strong><small>Open report in KiCad viewer</small></span></a>
            <a class="xp-ow-opt" data-ow-notepad href="#notepad/aceputer">${img('pc/notepad.png')}<span><strong>Notepad</strong><small>Open raw Markdown in Notepad</small></span></a>
          </div>
          <footer><button type="button" class="xp-button" data-ow-close>Cancel</button></footer>
        </div>
      </section>
    </div>`;
   el.querySelector('.file-cards').classList.toggle('list-mode',el.dataset.list==='true');
   el.querySelector('aside').classList.toggle('tree-mode',el.dataset.tree==='true');
   const stepHistory=delta=>{
     const next=nav.index+delta;
     if(next<0||next>=nav.stack.length)return;
     nav.index=next;
     const dest=nav.stack[next];
     if(location.hash==='#'+dest){
       open(dest);
       return;
     }
     nav.moving=true;
     location.hash=dest;
   };
   el.querySelector('[data-back]').onclick=()=>{
     if(fromReadme)location.hash='simple';
     else stepHistory(-1);
   };
   el.querySelector('[data-forward]').onclick=()=>stepHistory(1);
   const input=el.querySelector('input[type=search]');
   const addr=el.querySelector('.address'), paths=addr.querySelector('section');
   const owOverlay=el.querySelector('.xp-openwith-overlay');
   let owReturnFocus;
   const closeOpenWith=()=>{
     if(owOverlay.hidden)return;
     owOverlay.hidden=true;
     owReturnFocus?.focus({preventScroll:true});
   };
   const showOpenWith=(slug,trigger)=>{
     owReturnFocus=trigger;
     owOverlay.querySelector('.xp-ow-prompt').innerHTML=`Choose the program you want to use to open <strong>${escapeText(slug)}.md</strong>:`;
     owOverlay.querySelector('[data-ow-kicad]').href='#report/'+slug;
     owOverlay.querySelector('[data-ow-notepad]').href='#notepad/'+slug;
     owOverlay.hidden=false;
     owOverlay.querySelector('[data-ow-kicad]').focus();
   };
   addr.onsubmit=e=>{
     e.preventDefault();
     const value=addr.querySelector('input').value.trim().toLowerCase().replace("'",'’');
     if(value.endsWith('projects'))location.hash=projectsPath;
     else if(!value||value==='steven’s pc')location.hash='explorer';
     else {input.parentElement.hidden=false; input.value=value;draw()}
   };
   const dismissMenus=()=>{el.querySelectorAll('.xp-menus details').forEach(m=>m.open=false);paths.hidden=true};
   el.onfocusout=e=>{if(!el.contains(e.relatedTarget))dismissMenus()};
   el.onkeydown=e=>{
     if(e.key==='Escape'&&!owOverlay.hidden){closeOpenWith();e.preventDefault();return}
     if(e.key==='Escape'&&el.querySelector('.xp-menus details[open],.address section:not([hidden])')){dismissMenus();e.preventDefault()}
   };
   el.onclick=e=>{
     const owTrigger=e.target.closest('[data-open-md]');
     if(owTrigger){dismissMenus();showOpenWith(owTrigger.dataset.openMd,owTrigger);return}
     if(e.target===owOverlay||e.target.closest('[data-ow-close]')){closeOpenWith();return}
     if(e.target.closest('.xp-ow-opt')){owOverlay.hidden=true;return}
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
     else if(op==='Close')closeApp(projectOnly?'picker':'explorer');
     else if(['Switch','List','Tiles'].includes(op))el.dataset.list=cards.classList.toggle('list-mode',op==='Switch'?!cards.classList.contains('list-mode'):op==='List');
     else if(op==='Search'||op==='Find'){
       input.parentElement.hidden=op==='Search'&&!input.parentElement.hidden;
       if(input.parentElement.hidden){input.value='';draw()}else input.focus();
     }else location.hash=({'Steven’s PC':'explorer',Projects:projectsPath,'Open Projects':projectsPath,'About Me':'about',Resume:'resume',Welcome:'welcome'})[op];
   };
   const filterSelect=el.querySelector('[data-filter-type]');
   const draw=()=>{
     const q=input.value.trim().toLowerCase();
     const onlyPro=fromReadme||(projectOnly&&filterSelect?.value!=='all');
     let count=0;
     const sourceGroups=onlyPro?folders.slice(0,1):folders;
     const groups=inside?sourceGroups:[['Files and folders',files],...(q?sourceGroups:[])];
     const html=groups.map(([title,items])=>{
       const matching=items.filter(item=>item[1].toLowerCase().includes(q));
       count+=matching.length;
       return matching.length?`<h3>${title}</h3><div>`+matching.map(([url,name,pic,type])=>{
         if(url.startsWith('open-md/')){
           const slug=url.slice(8);
           return `<button type="button" class="file-card" data-open-md="${slug}">${img(pic)}<span>${escapeText(name)}<small>${type}</small></span></button>`;
         }
         return `<a href="#${url}">${img(pic)}<span>${escapeText(name)}<small>${type}</small></span></a>`;
       }).join('')+'</div>':'';
     }).join('');
     el.querySelector('.file-cards section').innerHTML=html||'<p>No matching files</p>';
     el.querySelector('.explorer-status').textContent=count+' object'+(count===1?'':'s')+(onlyPro?'  ·  *.kicad_pro':'');
   };
   if(filterSelect)filterSelect.onchange=draw;
   input.oninput=draw;
   input.onkeydown=e=>{if(e.key==='Enter')el.querySelector('.file-cards :is(a,button[data-open-md])')?.click()};
   draw();
 }
 // Drafts survive switching files and closing Notepad, but never leave the page.
 const drafts=new Map();
 function notepad(win,task,slug){
   const content=win.lastElementChild;
   const hasDoc=Boolean(slug&&cards.some(p=>p.id===slug));
   const filename=hasDoc?slug+'.md':'Untitled';
   win.querySelector('.xp-caption strong').textContent=filename+' - Notepad';
   content.innerHTML=`<nav class="xp-menus">
     <details><summary>File</summary><div>
       <button data-np="new">New</button>
       <button data-np="save">Save As…</button>
       ${hasDoc?`<button data-np="kicad">Open in KiCad</button>`:''}
       <button data-np="exit">Exit</button>
     </div></details>
     <details><summary>Edit</summary><div>
       <button data-np="selectall">Select All</button>
       <button data-np="datetime">Time/Date</button>
     </div></details>
     <details><summary>Format</summary><div>
       <button data-np="wrap">✓ Word Wrap</button>
     </div></details>
     <details><summary>View</summary><div>
       <button data-np="status">✓ Status Bar</button>
     </div></details>
     <details><summary>Help</summary><div>
       <button data-np="about">About Notepad</button>
     </div></details>
   </nav>
   <textarea class="np-area" spellcheck="false" aria-label="Notepad text editor">${hasDoc?'Loading '+escapeText(filename)+'…':''}</textarea>
   <div class="np-status">Ln 1, Col 1</div>`;
   const area=content.querySelector('.np-area');
   const bar=content.querySelector('.np-status');
   const remember=()=>{
     drafts.set(filename,area.value);
     updateCursor();
   };
   let wrapping=true;
   let showStatus=true;
   const updateCursor=()=>{
     const pos=area.selectionStart||0;
     const lines=area.value.slice(0,pos).split('\n');
     bar.textContent=`Ln ${lines.length}, Col ${lines[lines.length-1].length+1}`;
   };
   const dismiss=()=>content.querySelectorAll('.xp-menus details').forEach(m=>m.open=false);
   content.onfocusout=e=>{if(!content.contains(e.relatedTarget))dismiss()};
   content.onkeydown=e=>{
     if(e.key==='Escape'&&content.querySelector('.xp-menus details[open]')){dismiss();e.preventDefault()}
   };
   content.onclick=e=>{
     const summary=e.target.closest('.xp-menus summary');
     const wasOpen=summary?.parentNode.open;
     const op=e.target.closest('[data-np]')?.dataset.np;
     dismiss();
     if(summary){e.preventDefault();summary.parentNode.open=!wasOpen;return}
     if(!op)return;
     if(op==='new'){
       if(hasDoc){location.hash='notepad';return}
       if(area.value&&!confirm('Discard the current untitled note?'))return;
       drafts.delete(filename);
       area.value='';
       area.focus();
       updateCursor();
     }else if(op==='save'){
       const blob=new Blob([area.value],{type:'text/plain;charset=utf-8'});
       const url=URL.createObjectURL(blob);
       const a=document.createElement('a');
       a.href=url;
       a.download=hasDoc?filename:'untitled.txt';
       a.click();
       setTimeout(()=>URL.revokeObjectURL(url),1000);
     }else if(op==='kicad'&&hasDoc){
       location.hash='report/'+slug;
     }else if(op==='exit'){
       closeApp('notepad');
     }else if(op==='selectall'){
       area.focus();
       area.select();
       updateCursor();
     }else if(op==='datetime'){
       const stamp=new Date().toLocaleString();
       area.setRangeText(stamp,area.selectionStart,area.selectionEnd,'end');
       area.focus();
       remember();
     }else if(op==='wrap'){
       wrapping=!wrapping;
       area.classList.toggle('nowrap',!wrapping);
       e.target.closest('[data-np]').textContent=(wrapping?'✓ ':'\u00a0\u00a0 ')+'Word Wrap';
     }else if(op==='status'){
       showStatus=!showStatus;
       bar.hidden=!showStatus;
       e.target.closest('[data-np]').textContent=(showStatus?'✓ ':'\u00a0\u00a0 ')+'Status Bar';
     }else if(op==='about'){
       bar.hidden=false;
       showStatus=true;
       bar.textContent='Notepad — Windows XP-style text viewer/editor';
     }
   };
   area.oninput=remember;
   area.onclick=area.onkeyup=updateCursor;
   if(drafts.has(filename)){
     area.value=drafts.get(filename);
     updateCursor();
   }else if(hasDoc){
     const req=(task.req||0)+1;
     task.req=req;
     area.readOnly=true;
     const pending=content.querySelectorAll('[data-np=save],[data-np=datetime]');
     pending.forEach(button=>button.disabled=true);
     fetch('reports/'+encodeURIComponent(slug)+'.md')
       .then(res=>{if(!res.ok)throw new Error('Failed to load');return res.text()})
       .then(text=>{
         if(task.req!==req)return;
         area.readOnly=false;
         pending.forEach(button=>button.disabled=false);
         area.value=text;
         area.setSelectionRange(0,0);
         updateCursor();
       })
       .catch(()=>{
         if(task.req!==req)return;
         area.readOnly=false;
         pending.forEach(button=>button.disabled=false);
         area.value=`Unable to load ${filename}.`;
         updateCursor();
       });
   }
 }
 function makeWindow(id){
   const win=document.createElement('section');
   win.className='xp-window '+(id.startsWith('workspace-')?'workspace':id==='picker'?'explorer':id)+'-app';
   win.setAttribute('aria-label',programs[id][0]);
   win.dataset.app=id;
   win.tabIndex=-1;
   const title=id==='kicad'?'KiCad 10.0 — Project Manager':id==='welcome'?'Welcome to Steven’s PC':programs[id][0];
   win.innerHTML=`<header class="xp-caption">
    ${appIcon(id)}<strong>${title}</strong>
    <button class="min" aria-label="Minimize" title="Minimize"></button>
    ${id==='welcome'?'':'<button class="max" aria-label="Maximize" title="Maximize"></button>'}
    <button class="close" aria-label="Close" title="Close"></button>
    </header><div class="xp-content"></div>`;
   const content=win.lastElementChild;
   windows.append(win);
   if(id.startsWith('workspace-')){
     const frame=document.createElement('iframe');
     frame.title=title;
     frame.allowFullscreen=true;
     content.replaceWith(frame);
   }else if(id==='simple')readme(content);
   else if(id==='welcome')welcome(content);
   else if(id==='kicad'){
     content.classList.add('ki-start');
     mountKiCad(content,cards);
   }else if(id!=='explorer'&&id!=='picker'&&id!=='notepad')content.innerHTML='<div class="construction">Under construction</div>';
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
 function setMaximized(win,expanded){
   const max=win.querySelector('.xp-caption .max');
   win.classList.toggle('expanded',expanded);
   max.title=expanded?'Restore':'Maximize';
   max.setAttribute('aria-label',max.title);
   if(!expanded&&!win.hidden&&win.style.left)clampToScreen(win,win.offsetLeft,win.offsetTop);
 }
 function installResizeHandles(win,id){
   // Measure the frame once per drag so the opposite edge stays anchored.
   const [minWidth,minHeight]=({
     simple:[300,260],workspace:[360,405],explorer:[355,300],picker:[355,300],kicad:[320,325],welcome:[340,280],notepad:[300,210]
   })[id.startsWith('workspace-')?'workspace':id]||[250,130];
   for(const edge of ['n','s','w','e','nw','ne','sw','se']){
     const grip=document.createElement('span');
     grip.className='resize-grip '+edge;
     grip.setAttribute('aria-hidden','true');
     win.firstElementChild.after(grip);
     let start;
     grip.onpointerdown=e=>{
       if(e.button!==0||!e.isPrimary||win.classList.contains('expanded'))return;
       e.preventDefault();
       const frame=win.getBoundingClientRect();
       const area=windows.getBoundingClientRect();
       start={frame,area,x:e.clientX,y:e.clientY};
       grip.setPointerCapture(e.pointerId);
     };
     grip.onpointermove=e=>{
       if(!start||!grip.hasPointerCapture(e.pointerId))return;
       const {frame,area,x,y}=start;
       const dx=e.clientX-x,dy=e.clientY-y;
       const w=Math.min(minWidth,frame.width),h=Math.min(minHeight,frame.height);
       let {left,top,right,bottom}=frame;
       if(edge.includes('w'))left=Math.max(area.left,Math.min(left+dx,right-w));
       if(edge.includes('e'))right=Math.min(area.right,Math.max(right+dx,left+w));
       if(edge.includes('n'))top=Math.max(area.top,Math.min(top+dy,bottom-h));
       if(edge.includes('s'))bottom=Math.min(area.bottom,Math.max(bottom+dy,top+h));
       win.classList.add('resized');
       Object.assign(win.style,{
         transform:'none',left:(left-area.left)+'px',top:(top-area.top)+'px',
         width:(right-left)+'px',height:(bottom-top)+'px'
       });
     };
     grip.onlostpointercapture=()=>start=null;
   }
 }
 function installWindowControls(win,id){
   installResizeHandles(win,id);
   const caption=win.firstElementChild;
   const max=caption.querySelector('.max');
   const maximize=()=>{if(max)setMaximized(win,!win.classList.contains('expanded'))};
   if(max)max.onclick=maximize;
   caption.ondblclick=e=>{if(!e.target.closest('button'))maximize()};
   caption.querySelector('.min').onclick=()=>minimize(id);
   caption.querySelector('.close').onclick=()=>{
     const task=tasks.get(id);
     if(task.manager)leaveProject(task.project.id);
     else closeApp(id);
   };
   win.onpointerdown=win.onfocusin=()=>{
     if(active!==id){
       history.replaceState(null,'','#'+tasks.get(id).route);
       focusApp(id);
     }
   };
   let drag;
   caption.onpointerdown=e=>{
     if(e.button||e.target.closest('button')||win.classList.contains('expanded'))return;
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
   if(task?.win){
     task.win.hidden=false;
     task.win.style.zIndex=++serial;
     if(task.win.style.left&&!task.win.classList.contains('expanded'))clampToScreen(task.win,task.win.offsetLeft,task.win.offsetTop);
   }
   document.title=task?.project?task.title:(id?programs[id][0]+' — ':'')+'Steven Xie’s PC';
   taskButtons();
   get('#tasks [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
   if(task?.frame)task.frame.contentWindow.focus();
   else if(task){
     if(!task.win.contains(document.activeElement))task.win.focus({preventScroll:true});
   }else get('#pc').focus({preventScroll:true});
 }
 function taskButtons(){
   get('#tasks').innerHTML=Array.from(tasks.keys(),id=>
     `<button data-task="${id}" aria-label="${escapeText(programs[id][0])}" aria-pressed="${active===id}" title="${escapeText(programs[id][0])}">${appIcon(id)}<span>${escapeText(programs[id][0])}</span></button>`).join('');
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
   get('#clock')?.setAttribute('aria-expanded','false');
 }
 function open(target){
   hidePopups();
   if(active==='welcome'&&target!=='welcome')dismiss('welcome');
   let id=target==='simple/projects'?'explorer':target.split('/')[0];
   const slug=target.split('/')[1];
   if(!['simple','welcome','explorer','kicad','about','resume','notepad'].includes(id))id='desktop';
   const projectOnly=target==='explorer/open-project'||target==='explorer/find-project';
   if(projectOnly)id='picker';
   else if(id==='explorer'||id==='notepad')dismiss('picker');
   if(id==='desktop'){
     for(const task of tasks.values())if(task.win)task.win.hidden=true;
     focusApp('');
     return;
   }
   let task=tasks.get(id);
   if(!task){
     task={win:makeWindow(id)};
     tasks.set(id,task);
   }
   const changed=task.route!==target||(target==='simple/projects'&&active==='simple');
   task.route=target;
   if((id==='explorer'||projectOnly) && changed){
     const nav=task.history||(task.history={stack:[],index:-1,moving:false});
     if(nav.moving)nav.moving=false;
     else if(nav.stack[nav.index]!==target){
       nav.stack.splice(nav.index+1);
       nav.stack.push(target);
       nav.index=nav.stack.length-1;
     }
     const inProjects=target==='explorer/projects'||target==='simple/projects'||projectOnly;
     explorer(task.win.lastElementChild,inProjects,nav,projectOnly);
     task.win.querySelector('.xp-caption strong').textContent=projectOnly?'Open KiCad Project':inProjects?'Projects — File Explorer':'File Explorer';
   }else if(id==='notepad' && changed){
     notepad(task.win,task,slug);
   }
   focusApp(id);
   if(id==='simple')task.win.querySelector('.readme a')?.focus({preventScroll:true});
   if(target==='simple/projects')task.win.querySelector('.file-cards a')?.focus({preventScroll:true});
   if(changed&&target==='explorer/find-project'){
     const search=task.win.querySelector('input[type=search]');
     search.parentElement.hidden=false;
     search.focus();
   }
 }
 function taskFor(child){
   return [...tasks.values()].find(t=>t.frame?.contentWindow===child);
 }
 function closeEditor(child){
   const task=taskFor(child);
   if(task&&!task.manager)closeApp(task.win.dataset.app);
 }
 function activate(child){
   hidePopups();
   const id=taskFor(child)?.win.dataset.app;
   if(!id)return;
   if(active!==id){
     history.replaceState(null,'','#'+tasks.get(id).route);
     focusApp(id);
   }
 }
 function workbench(target,project,part){
   hidePopups();
   if(active==='welcome')dismiss('welcome');
   const chooser=tasks.get('kicad');
   if(chooser)chooser.win.hidden=true;
   dismiss('picker');
   const manager=part==='project', pcb=part==='pcb'&&boards.some(b=>b.id===project.id);
   const group='workspace-'+project.id;
   const id=manager?group:group+(pcb?'-pcb':'-schematic');
   if(!manager&&!tasks.has(group))workbench('project/'+project.id,project,'project');
   const title=project.title+' — '+(manager?'KiCad Project Manager':pcb?'PCB Editor':'Schematic Editor');
   const icon='icons/'+(manager?'icon_kicad':pcb?'icon_pcbnew':'icon_eeschema')+'_48.png';
   programs[id]=[title,icon];
   let task=tasks.get(id);
   if(!task){
     const win=makeWindow(id);
     const count=[...tasks.values()].filter(t=>t.project).length;
     const offset=(count%5-2)*30;
     clampToScreen(win,(windows.clientWidth-win.offsetWidth)/2+offset,(windows.clientHeight-win.offsetHeight)/2+offset);
     task={win,project,frame:win.querySelector('iframe')};
     tasks.set(id,task);
   }
   const {win,frame,route}=task;
   Object.assign(task,{title,route:target,manager});
   win.setAttribute('aria-label',title);
   frame.title=title;
   const caption=win.firstElementChild;
   caption.querySelector('strong').textContent=title;
   caption.querySelector('img').src=icon;
   const close=caption.querySelector('.close');
   close.title=manager?'Close project':pcb?'Close PCB Editor':'Close Schematic Editor';
   close.setAttribute('aria-label',close.title);
   focusApp(id);
   if(!route)frame.src=new URLSearchParams(location.search).get('gdsViewer')==='v2'?'workbench-v2.html':'workbench.html';
   else if(route!==target)frame.contentWindow.showPage?.(target);
 }
 function pageFor(child){
   return taskFor(child).route;
 }
 function leaveProject(slug){
   for(const [id,task] of tasks)if(task.project?.id===slug)dismiss(id);
   if([...tasks.values()].some(t=>(t.project||t.route==='simple/projects'||t.route==='simple')&&!t.win.hidden))minimize();
   else location.hash='kicad';
 }
 get('#tasks').onclick=e=>{
   const task=e.target.closest('[data-task]')?.dataset.task;
   if(!task)return;
   if(task===active)minimize(task);
   else location.hash=tasks.get(task).route;
 };
 get('#show-desktop').onclick=()=>location.hash='desktop';
 function clock(){
   const el=get('#clock');
   if(!el)return;
   const time=new Date();
   el.textContent=time.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
   el.title=time.toLocaleDateString('en-US',{dateStyle:'full'});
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
   if(!btn)continue;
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
   }else if(active&&!tasks.get(active)?.project&&!e.defaultPrevented){
     closeApp(active);
     e.preventDefault();
   }
 });
 window.addEventListener('resize',()=>{
   for(const {win} of tasks.values())if(win?.style.left&&!win.hidden&&!win.classList.contains('expanded'))
     clampToScreen(win,win.offsetLeft,win.offsetTop);
 });
 function isActive(child){
   const task=tasks.get(active);
   return !!task&&!task.win.hidden&&task.frame?.contentWindow===child;
 }
 return {open,workbench,leaveProject,closeEditor,activate,isActive,pageFor,navigate};
}

function navigate(target){
 const raw=String(target||'').replace(/^#/,'');
 const hash='#'+raw;
 if(location.hash!==hash){
   try{history.pushState(null,'',hash)}
   catch{try{location.hash=hash}catch{}}
 }
 route(raw);
}
window.pcShell=initDesktop(boards);
function route(explicitHash){
 let hash=(typeof explicitHash==='string'?explicitHash:location.hash).replace(/^#/,'');
 if(!hash||hash==='index'){
   hash='welcome';
   try{
     const choice=localStorage.getItem('portfolio-view');
     if(choice==='desktop'||choice==='simple')hash=choice;
   }catch{}
 }
 if(hash==='simple'){
   location.replace('simple.html');
   return;
 }
 // Keep previously shared Simple view links pointing to their XP equivalents.
 const [,projectId,section]=/^simple\/project\/([^/]+)(?:\/(layout|report))?$/.exec(hash)||[];
 if(projectId)hash=(section==='layout'?'pcb':section||'project')+'/'+projectId;
 const legacy=hash.replace(/^(report-)?proj-/,'');
 const aliases={'gds':'pcb/aceputerv2','gds-aceputer':'pcb/aceputer',root:'kicad',projects:'explorer/projects'};
 const target=Object.hasOwn(aliases,hash)?aliases[hash]:
   projects.some(p=>p.id===legacy)?'report/'+legacy:hash;
 const [part,slug]=target.split('/');
 const selected=projects.find(p=>p.id===slug);
 const inProject=selected&&['project','schematic','pcb','report','resume','about'].includes(part);
 if(inProject)pcShell.workbench(target,selected,part);
 else pcShell.open(target);
}
// Only an explicit choice changes the next visit. Shared URLs always win.
document.addEventListener('click',e=>{
 const link=e.target.closest('a');
 if(!link||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey)return;
 if(link.hash&&link.hash===location.hash){
   e.preventDefault();
   route(link.hash);
 }
 const choice=link.dataset.view;
 if(choice){
   try{localStorage.setItem('portfolio-view',choice)}catch{}
 }
});
window.addEventListener('popstate',()=>route());
window.addEventListener('hashchange',()=>route());
route();
