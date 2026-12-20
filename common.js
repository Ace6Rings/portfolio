const $ = selector => document.querySelector(selector);
function escapeText(text) {
  return String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
const icon=(name,size=24)=>`<span class="icon" aria-hidden="true"><img class="day" src="icons/${name}_${size}.png" alt=""><img class="night" src="icons/${name}_dark_${size}.png" alt=""></span>`;
const boards=[
  {id:'aceputerv2',
   size:'1440.32 × 736.96 µm',preview:'viewer/aceputerv2-preview.webp',description:'16-bit CPU with CORDIC'},
  {id:'aceputer',
   size:'711.20 × 325.36 µm',preview:'viewer/aceputer/aceputer-preview.webp',description:'8-bit computer'}
].map(board=>({...projects.find(project=>project.id===board.id),...board}));

function setTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  for (const toggle of document.querySelectorAll('.theme-switch')) {
    toggle.setAttribute('aria-pressed', dark);
    toggle.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    if (!toggle.querySelector('svg, img')) toggle.textContent = dark ? 'Light mode' : 'Dark mode';
  }
}
setTheme(document.documentElement.classList.contains('dark'));
window.addEventListener('storage',e=>{
  if(e.key==='portfolio-theme')setTheme(e.newValue==='dark');
});
function toggleTheme(){
  const dark = !document.documentElement.classList.contains('dark');
  setTheme(dark);
  try { localStorage.setItem('portfolio-theme', dark ? 'dark' : 'light'); } catch {}
}
document.addEventListener('click',e=>{
  if(e.target.closest('.theme-switch'))toggleTheme();
});
