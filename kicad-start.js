// KiCad's empty Project Manager window inside the desktop shell. Opening a project sends users to File Explorer.
function mountKiCad(el) {
  const icon = (name, size = 24) => `<img src="icons/${name}_${size}.png" alt="">`;
  const menus = {
    File: [['project','Open Project…'],['exit','Exit to desktop']],
    Edit: [['find','Find a project…']],
    View: [['expand','Expand project tree',true],['collapse','Collapse project tree',true]],
    Tools: [['schematic','Schematic Editor',true],['pcb','PCB Editor',true],['report','Project Reports',true]],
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
        <div class="ki-projects">
          <p class="ki-empty-note">No project loaded</p>
        </div>
      </section>
      <div class="ki-main">
        <div class="ki-blank">
          <p>No project open</p>
          <span>Use <strong>File → Open Project…</strong> to select a <code>.kicad_pro</code> file in File Explorer.</span>
        </div>
      </div>
      <div class="ki-overlay" hidden>
        <section class="ki-picker" role="dialog" aria-labelledby="ki-dialog-name">
          <div class="ki-picker-title"><strong id="ki-dialog-name"></strong><button data-close aria-label="Close dialog">×</button></div>
          <div class="ki-options"></div>
        </section>
      </div>
    </div>
    <div class="ki-status">No project loaded</div>`;
  const overlay = el.querySelector('.ki-overlay');
  const options = el.querySelector('.ki-options');
  const dropdown = el.querySelector('.ki-dropdown');
  const status = el.querySelector('.ki-status');
  const tree = el.querySelector('.ki-tree');
  const background = el.querySelectorAll('.ki-rail, .ki-tree, .ki-main, .ki-menu');
  let returnFocus;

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
    dropdown.innerHTML=menus[name].map(([id,label,disabled])=>
      `<button data-action="${id}"${disabled?' disabled':''}>${label}</button>`).join('');
    dropdown.hidden=false;
    dropdown.style.left=Math.min(button.offsetLeft,el.clientWidth-dropdown.offsetWidth-3)+'px';
  }
  function showGuide(trigger){
    returnFocus=dropdown.contains(trigger)?el.querySelector('[data-menu][aria-expanded=true]'):trigger;
    closeMenu();
    overlay.hidden=false;
    background.forEach(section=>section.inert=true);
    overlay.querySelector('strong').textContent='Getting started';
    options.innerHTML='<p>Use <strong>File → Open Project…</strong> to open File Explorer and choose a <code>.kicad_pro</code> file to load.</p><p>You can also open a <code>.kicad_sch</code>, <code>.gds</code>, or <code>.md</code> file directly from File Explorer.</p>';
    overlay.querySelector('[data-close]').focus();
  }
  el.addEventListener('click', e=>{
    const menuButton=e.target.closest('[data-menu]');
    if(menuButton)return menu(menuButton);
    const trigger=e.target.closest('[data-action]');
    if(trigger?.disabled)return;
    const action=trigger?.dataset.action;
    if(action==='guide')return showGuide(trigger);
    closeMenu();
    if(e.target===overlay||e.target.closest('[data-close]'))return closePanel();
    if(!action)return;
    if(action==='project'||action==='find')location.hash=action==='find'?'explorer/find-project':'explorer/open-project';
    else if(action==='tree')tree.hidden=!tree.hidden;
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
