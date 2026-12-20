// The route identifies the project and the section, even on a fresh visit.
function showSimple(hash,desktop){
  const root=$('#simple');
  const [,page,slug,section]=hash.split('/');
  const board=page==='project'&&boards.find(b=>b.id===slug);
  const destination=board?['layout','report'].includes(section)?section:'top':
    page==='projects'?'projects':'top';
  const key=board?board.id:'home';
  if(root.firstElementChild?.dataset.page!==key){
    showDie(null);
    root.innerHTML=`
      <header class="simple-nav" data-page="${key}">
        <nav aria-label="Portfolio">
          <a class="brand" href="#simple"><img src="pc/computer.ico" alt="">Steven Xie</a>
          <a href="#simple/projects">Projects</a>
          <a href="#resume">Résumé</a>
          <a class="switch" data-view="desktop" href="#${escapeText(desktop)}"><img src="pc/win.png" alt="">Desktop view</a>
        </nav>
      </header>
      <main>${board?projectPage(board):simpleHome()}</main>
      <footer class="simple-footer">
        <strong>Steven Xie</strong>
        <a href="#about">About me</a>
        <a href="#resume">Résumé</a>
        <a href="https://github.com/Ace6Rings">GitHub ↗</a>
      </footer>`;
    if(board)showDie(board);
  }
  document.title=(board?board.title+' — ':'')+'Steven Xie · Computer engineering';
  const heading=root.querySelector('[data-section="'+destination+'"]');
  heading.focus({preventScroll:true});
  root.scrollTop=destination==='top'?0:heading.getBoundingClientRect().top+root.scrollTop-92;
}

function simpleHome(){
  return `
    <section class="intro">
      <div class="simple-width">
        <div>
          <h1 data-section="top" tabindex="-1">Hi, I’m <span>Steven Xie.</span></h1>
          <p>I design CPUs and build computers.</p>
          <div class="simple-actions">
            <a class="primary-link" href="#simple/projects">View projects ↓</a>
            <a class="secondary-link" href="#resume">View résumé</a>
          </div>
        </div>
        <svg class="timing" viewBox="0 0 360 160" aria-hidden="true">
          <path d="M0 36h24V8h24v28h24V8h24v28h24V8h24v28h24V8h24v28h24V8h24v28h24V8h24v28h24V8h24v28h24"/>
          <path d="M0 92h72V64h144v28h144"/>
          <path d="M0 148h24l8-28h80l8 28h88l8-28h88l8 28h48M0 120h24l8 28h80l8-28h88l8 28h88l8-28h48"/>
          <path class="marker" d="M168 0v160"/><circle cx="168" cy="64" r="5"/>
        </svg>
      </div>
    </section>
    <section class="simple-width projects-list">
      <h2 data-section="projects" tabindex="-1">Projects</h2>
      <div class="project-grid">${boards.map(b=>`
        <article>
          <a class="project-image" href="#simple/project/${b.id}"><img src="${b.preview}" alt="Explore the ${b.title} chip layout"></a>
          <div class="card-copy">
            <h3><a href="#simple/project/${b.id}">${b.title}</a></h3>
            <p>${b.overview}</p>
            <div class="card-links">
              <a href="#simple/project/${b.id}/report">Read project</a>
              <a href="#simple/project/${b.id}/layout">View 3D layout</a>
              <a href="#schematic/${b.id}">Explore schematic ↗</a>
            </div>
          </div>
        </article>`).join('')}</div>
    </section>`;
}

function projectPage(b){
  return `<div class="simple-width project-page">
    <a href="#simple/projects">← All projects</a>
    <h1 data-section="top" tabindex="-1">${b.title}</h1>
    <p>${b.overview}</p>
    <ul>${b.details.map(f=>`<li>${f}</li>`).join('')}<li>${b.size}</li></ul>
    <div class="simple-actions">
      <a class="primary-link" href="#simple/project/${b.id}/report">Read report ↓</a>
      <a class="secondary-link" href="#project/${b.id}">Open in desktop ↗</a>
      <a href="#schematic/${b.id}">Explore schematic ↗</a>
    </div>
    <section class="simple-layout">
      <h2 data-section="layout" tabindex="-1">3D layout</h2>
      <p>Drag to rotate. Scroll or pinch to zoom.</p>
      <div id="gds"></div>
    </section>
    <article id="report">
      <h2 data-section="report" tabindex="-1">${b.title} project report</h2>
      <a href="#simple/project/${b.id}/layout">↑ View 3D layout</a>
      <div id="copy">${b.html}</div>
    </article>
  </div>`;
}
