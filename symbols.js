// Compact multicolor toolbar glyphs, on a 24-unit grid.
function icon(name) {
  const lens = '<path d="m15 15 6 6" stroke="#35578b" stroke-width="4"/><circle cx="9.7" cy="9.7" r="7.6" fill="#cceeff" stroke="#3476a8"/>';
  const glyphs = {
    logo:'<path d="M4 2h11l5 5v15H4z" fill="#fff" stroke="#bb3532"/><path d="M15 2v5h5M2 11h20M2 16h20" stroke="#ac2b22"/><path fill="#ffec8a" stroke="#ac2b22" d="M7 8h10v11H7z"/>',
    hierarchy:'<path d="M5 7v12h7M5 12h7" stroke="#477aa4"/><g fill="#b8ddff" stroke="#276397"><path d="M2 2h9v5H2zM12 9h9v5h-9zM12 17h9v5h-9z"/></g>',
    sheet:'<path d="M4 2h11l5 5v15H4z" fill="#fff" stroke="#577494"/><path d="M15 2v5h5" stroke="#577494"/><path d="M1 12h8m6 4h7" stroke="#008400"/><path d="M8 9h8v10H8z" fill="#fff5a5" stroke="#b03022"/>',
    open:'<path d="M2 20V4h7l2 3h9v13z" fill="#ffa52c" stroke="#99611d"/><path d="M2 20 5 10h18l-3 10z" fill="#ffdb66" stroke="#99611d"/>',
    print:'<g stroke="#50617a"><path d="M6 2h12v8H6z" fill="white"/><rect x="2" y="8" width="20" height="10" rx="2" fill="#a5b7cf"/><path d="M6 14h12v8H6z" fill="white"/><path d="M9 17h6m-6 2h5"/></g><path d="M17 11h2" stroke="green"/>',
    back:'<path d="M3 12 12 3v6h9v6h-9v6z" fill="#63ba62" stroke="#267936"/>',
    forward:'<path d="m21 12-9-9v6H3v6h9v6z" fill="#63ba62" stroke="#267936"/>',
    parent:'<path d="M3 12 12 3l9 9h-6v9H9v-9z" fill="#5ca5f1" stroke="#295c99"/>',
    root:'<path d="M5 10v11h5v-7h4v7h5V10" fill="#ffe6a2" stroke="#945c25"/><path d="m2 12 10-9 10 9" stroke="#c5412e" stroke-width="3"/>',
    plus:lens+'<path d="M6 10h8m-4-4v8" stroke="#197036" stroke-width="2"/>',
    minus:lens+'<path d="M6 10h8" stroke="#ba2222" stroke-width="2"/>',
    fit:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" stroke="#246cb3" stroke-width="2.4"/><path d="M7 8h10v8H7z" stroke="#367c9e" fill="#c7ecff"/>',
    find:lens+'<path d="M5 9q0-3 4-4" stroke="white" stroke-width="2"/>',
    select:'<path d="M5 2v19l5-5 4 7 3-2-4-7h7z" fill="white" stroke="#222e40"/>',
    hand:'<path d="M6 13V6a1.6 1.6 0 0 1 3.2 0v5-7a1.6 1.6 0 0 1 3.2 0v7-6a1.6 1.6 0 0 1 3.2 0v7-4a1.6 1.6 0 0 1 3.2 0v7l-3 7H9L2 13q0-3 4 0Z" fill="#ffddad" stroke="#8e5324"/>',
    measure:'<g transform="rotate(-45 12 12)" stroke="#96621a"><path d="M1 8h22v8H1z" fill="#ffde74"/><path d="M5 8v4m4-4v2m4-2v4m4-4v2"/></g>',
    grid:Array.from({length:16},(_,i)=>`<circle cx="${3+i%4*6}" cy="${3+Math.floor(i/4)*6}" r="1.35" fill="currentColor" stroke="none"/>`).join(''),
    wires:'<path d="M3 18h8V6h10M11 12h9" stroke="#159440" stroke-width="2.2"/><circle cx="11" cy="12" r="2.6" fill="#159440" stroke="none"/>',
    labels:'<path d="M2 6h14l6 6-6 6H2z" fill="#fff3ce" stroke="#a12e29"/><path d="m5 15 2.5-6 2.5 6m-4-2h3m3-1h4" stroke="#a12e29"/>',
    frame:'<path d="M2 4h20v16H2z" stroke="#b54033"/><path d="M12 20v-6h10m-10 3h10M5 7h4m-4 3h6" stroke="#b54033"/>',
    moon:'<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" fill="#a0bdea" stroke="#324c7a"/>',
    sun:'<circle cx="12" cy="12" r="5" fill="#ffd244"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" stroke="#ffda5c"/>',
    help:'<circle cx="12" cy="12" r="10" fill="#498ada" stroke="#2c65a3"/><path d="M9 9c0-5 8-4 6 0-1 2-3 2-3 5m0 3v.3" stroke="white" stroke-width="2.2"/>'
  };
  return `<svg class="glyph ${name}" viewBox="0 0 24 24" stroke-width="1.55" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
}
