// KiCad's project chooser runs inside a desktop window. Each file opens a scoped route.
function mountKiCad(el, projects) {
  const icon = (name, size = 24) => `<img src="icons/${name}_${size}.png" alt="">`;
  const launchers = {
    project: ['Open Project','open_project','Open an existing KiCad project'],
    schematic: ['Schematic Editor','icon_eeschema','Explore the project schematic'],
    pcb: ['PCB Editor','icon_pcbnew','Inspect the 3D chip layout'],
    report: ['Project Reports','datasheet','Read project documentation'],
  };
  const menus = {
    File: [['project','Open Project…'],['exit','Exit to desktop']],
    Edit: [['find','Find a project…']],
    View: [['expand','Expand project tree'],['collapse','Collapse project tree']],
    Tools: [['schematic','Schematic Editor'],['pcb','PCB Editor'],['report','Project Reports']],
    Preferences: [['theme','Toggle editor theme']],
    Help: [['guide','Getting started'],['credits','Icon credits']]
  };
  el.innerHTML = `
    <div class="ki-menu">
      ${Object.keys(menus).map(name=>`<button data-menu="${name}" aria-expanded="false">${name}</button>`).join('')}
      <div class="ki-dropdown" hidden></div>
    </div>
    <div class="ki-body">
      <div class="ki-rail">
        <button data-action="project" title="Open Project" aria-label="Open Project">${icon('open_project')}</button>
        <button data-action="find" title="Find a project" aria-label="Find a project">${icon('find')}</button>
        <button data-action="tree" title="Toggle project tree" aria-label="Toggle project tree">${icon('hierarchy_nav')}</button>
      </div>
      <section class="ki-tree">
        <div class="ki-heading">Project Files</div>
        <div class="ki-projects"></div>
      </section>
      <div class="ki-main">
        <div class="ki-launch"></div>
      </div>
      <div class="ki-overlay" hidden>
        <section class="ki-picker" role="dialog" aria-labelledby="ki-dialog-name">
          <div class="ki-picker-title"><strong id="ki-dialog-name"></strong><button data-close aria-label="Close dialog">×</button></div>
          <div class="ki-options"></div>
        </section>
      </div>
    </div>
    <div class="ki-status">Ready</div>`;
  const list = el.querySelector('.ki-projects');
  const launch = el.querySelector('.ki-launch');
  const overlay = el.querySelector('.ki-overlay');
  const options = el.querySelector('.ki-options');
  const dropdown = el.querySelector('.ki-dropdown');
  const status = el.querySelector('.ki-status');
  const tree = el.querySelector('.ki-tree');
  const background = el.querySelectorAll('.ki-rail, .ki-tree, .ki-main, .ki-menu');
  let returnFocus;

  list.innerHTML = projects.map(({id,title,hasBoard}) => {
    const name=escapeText(title);
    return `<div class="ki-node">
      <div class="ki-node-head">
        <button class="ki-toggle" aria-label="Toggle ${name}" aria-expanded="true">−</button>
        <a href="#project/${id}">${icon('project_kicad')}${name}.kicad_pro</a>
      </div>
      <div class="ki-children">
        <a href="#schematic/${id}">${icon('icon_eeschema_24')}${name}.kicad_sch</a>
        ${hasBoard?`<a href="#pcb/${id}">${icon('icon_pcbnew_24')}${name}.gds</a>`:''}
        <a href="#report/${id}">${icon('datasheet')}${id}.md</a>
      </div>
    </div>`;
  }).join('');
  launch.innerHTML=Object.entries(launchers).map(([route,[title,img,detail]])=>{
    const content=`${icon(img,48)}<span><strong>${title}</strong><em>${detail}</em></span>`;
    return `<button class="ki-launch-row" data-action="${route}">${content}</button>`;
  }).join('');

  function toggleNode(button,expanded){
    button.closest('.ki-node').querySelector('.ki-children').hidden=!expanded;
    button.textContent=expanded?'−':'+';
    button.setAttribute('aria-expanded',String(expanded));
  }
  function closeMenu(){
    dropdown.hidden=true;
    el.querySelectorAll('[data-menu]').forEach(button=>button.setAttribute('aria-expanded','false'));
  }
  function closePanel(){
    if(overlay.hidden)return;
    overlay.hidden=true;
    background.forEach(section=>section.inert=false);
    returnFocus?.focus({preventScroll:true});
  }
  function menu(button){
    const name=button.dataset.menu;
    const toggle=button.getAttribute('aria-expanded')==='true';
    closeMenu();
    if(toggle)return;
    button.setAttribute('aria-expanded','true');
    dropdown.innerHTML=menus[name].map(([id,label])=>`<button data-action="${id}">${label}</button>`).join('');
    dropdown.hidden=false;
    dropdown.style.left=Math.min(button.offsetLeft,el.clientWidth-dropdown.offsetWidth-3)+'px';
  }
  function pick(action,trigger){
    const find=action==='find';
    const route=find?'project':action;
    returnFocus=dropdown.contains(trigger)?el.querySelector('[data-menu][aria-expanded=true]'):trigger;
    closeMenu();
    overlay.hidden=false;
    background.forEach(section=>section.inert=true);
    overlay.querySelector('strong').textContent=find?'Find a project':route==='guide'?'Getting started':launchers[route][0];
    if(route==='guide'){
      options.innerHTML='<p>Open a .kicad_pro file to see its schematic, 3D layout and report. Close the project to choose another one.</p><p>Use the desktop taskbar to switch windows.</p>';
      overlay.querySelector('[data-close]').focus();
      return;
    }
    options.innerHTML=(find?'<input type="search" placeholder="Project name" aria-label="Project name">':'<p>Select a project</p>')+
      projects.filter(p=>route!=='pcb'||p.hasBoard).map(p=>
        `<a href="#${route}/${p.id}">${icon('project_kicad')}${escapeText(p.title)}</a>`).join('')+
      '<p class="ki-empty" hidden>No matching projects</p>';
    const input=options.querySelector('input');
    if(input){
      input.focus();
      input.oninput=()=>{
        for(const a of options.querySelectorAll('a'))a.hidden=!a.textContent.toLowerCase().includes(input.value.trim().toLowerCase());
        options.querySelector('.ki-empty').hidden=!!options.querySelector('a:not([hidden])');
      };
      input.onkeydown=e=>{if(e.key==='Enter')options.querySelector('a:not([hidden])')?.click()};
    }else options.querySelector('a')?.focus();
  }
  el.addEventListener('click', e=>{
    const menuButton=e.target.closest('[data-menu]');
    if(menuButton)return menu(menuButton);
    const trigger=e.target.closest('[data-action]');
    const action=trigger?.dataset.action;
    if(['project','schematic','pcb','report','guide','find'].includes(action))return pick(action,trigger);
    closeMenu();
    if(e.target===overlay||e.target.closest('[data-close],a'))return closePanel();
    const node=e.target.closest('.ki-toggle');
    if(node)return toggleNode(node,node.getAttribute('aria-expanded')!=='true');
    if(!action)return;
    if(action==='collapse'||action==='expand'){
      tree.hidden=false;
      list.querySelectorAll('.ki-toggle').forEach(b=>toggleNode(b,action==='expand'));
    }else if(action==='tree')tree.hidden=!tree.hidden;
    else if(action==='exit')location.hash='desktop';
    else if(action==='credits')window.open('icons/NOTICE.txt','_blank','noopener');
    else if(action==='theme'){
      document.querySelector('#theme').click();
      status.textContent='Editor theme · '+(document.documentElement.classList.contains('dark')?'Dark':'Light');
    }
  });
  el.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&(!overlay.hidden||!dropdown.hidden)){
      e.preventDefault();
      closeMenu();
      closePanel();
    }
  });
  el.addEventListener('focusout',e=>{if(!el.contains(e.relatedTarget))closeMenu()});
}
