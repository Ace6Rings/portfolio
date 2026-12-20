// One A4 layout at every window size keeps edits stable during resize.
function schematic(current, sheets) {
  const children = sheets.filter(s => s.parent === current.id);
  const width=1500, height=width*210.0072/297.0022;
  const ox=120, oy=70;
  const parts=[], wires=[];
  const pt=(x,y)=>({x,y});
  function wire(...coords){
    for(let i=2;i<coords.length;i+=2)
      wires.push([pt(coords[i-2]+ox,coords[i-1]+oy),pt(coords[i]+ox,coords[i+1]+oy)]);
  }
  function part(x,y,pins,svg){
    parts.push({x:x+ox,y:y+oy,pins,svg});
  }
  const line = (d, cls='wire') => `<path class="${cls}" d="${d}"/>`;
  const label = (x,y,text,cls='note',anchor='start') =>
    `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${escapeText(text)}</text>`;
  const at = (x,y,content) => `<g transform="translate(${x} ${y})">${content}</g>`;
  const gnd = (x,y) => at(x,y,line('M0 0v10M-13 10H13L0 24Z','part') + label(0,46,'GND','note','middle'));
  const power = (x,y) => at(x,y,line('M0 0v-20m-8 8 8-8 8 8','part') + label(0,-30,'+3V3','note','middle'));
  function indicator(y,num) {
    wire(1000,y,1090,y,1090,y+20);
    wire(1090,y+70,1090,y+90);
    wire(1090,y+120,1090,y+140);
    part(1090,y+140,[pt(0,0)],gnd(0,0));
    part(1000,y,[pt(90,20),pt(90,70)],
      line('M90 20v5m-9 0h18v40H81zM90 65v5','part')+
      label(67,40,'R'+num,'note','end')+label(67,62,'330','note','end'));
    part(1000,y,[pt(90,90),pt(90,120)],
      line('M90 90v30M76 92h28L90 118Z M76 118h28 M106 105l14 14-8-2m8 2-2-8 M112 96l14 14-8-2m8 2-2-8','part')+
      label(66,98,'D'+num,'note','end')+label(66,120,'LED','note','end'));
  }
  function pin(y,name,out,index,count) {
    // Spread dense labels inside the sheet while keeping their wire anchors fixed.
    const dy=count===5?16+index*47-y:count===3?28+index*80-y:0;
    const sign=out?-1:1;
    return at(out?300:0,y,line(out?'M0 0l-10-10h-10v20h10z':'M0 -10h10L20 0 10 10H0Z','pin') +
      (dy?line(`M${20*sign} 0L${36*sign} ${dy}`,'pin leader'):'')+
      `<text class="pin-name" x="${27*sign}" y="6" text-anchor="${out?'end':'start'}"
        style="--dx:${13*sign}px;--dy:${dy-6}px">${escapeText(name)}</text>`);
  }
  function symbol(s,x,y,inputs,outputs) {
    const pins = [inputs,outputs].map((list,side) => list.map(([offset,name],i) =>
      pin(offset,name,side,i,list.length)).join('')).join('');
    const size = Math.min(29,440/s.title.length);
    const title = size>=20 ? s.title : s.title.slice(0,20)+'…';
    const file = s.file.length>29 ? s.file.slice(0,18)+'…kicad_sch' : s.file;
    part(x,y,[...inputs.map(([y])=>pt(0,y)),...outputs.map(([y])=>pt(300,y))],`<a class="symbol" href="#${s.id}" aria-label="Open ${escapeText(s.title)}">
      <title>Open ${escapeText(s.title)}</title>
      <rect class="sheet-box" width="300" height="220"/>
      <text x="0" y="-12" font-size="${Math.max(20,size)}" class="sheet-name">${escapeText(title)}</text>
      ${label(0,244,'File: '+file,'filename')}
      ${pins}
    </a>`);
  }

  part(90,280,[pt(0,0)],power(0,0));
  part(90,450,[pt(0,0)],gnd(0,0));
  part(90,320,[pt(0,40),pt(0,60)],line('M-16 40H16M-16 60H16','part capacitor')+
    label(24,44,'C1')+label(24,68,'100n'));
  wire(90,280,90,360);
  wire(90,320,170,320);
  wire(90,380,90,450);
  wire(90,420,170,420);
  indicator(160,1);
  indicator(460,2);
  wire(470,300,510,300,510,120,700,120);
  wire(470,330,550,330,550,160,700,160);
  wire(470,360,610,360);
  wire(700,220,610,220,610,460,700,460);
  wire(470,390,550,390,550,520,700,520);
  wire(470,420,510,420,510,560,700,560);
  symbol(children[0],170,260,[[60,'VCC'],[160,'GND']],[[40,'TX'],[70,'EN1'],[100,'CLK'],[130,'EN2'],[160,'DATA']]);
  symbol(children[1],700,100,[[20,'RX'],[60,'EN'],[120,'CLK']],[[60,'LED']]);
  symbol(children[2],700,380,[[80,'CLK'],[140,'EN'],[180,'DATA']],[[80,'LED']]);

  // Stroked A4 worksheets exported with KiCad 10's pagelayout_default.
  const svg=`<image class="frame" width="${width}" height="${height}" href="pc/${escapeText(current.title)}.svg"/>
    <g id="nets"></g>
    ${parts.map((p,i)=>`<g data-part="${i}">${p.svg}</g>`).join('')}
    <g id="contacts"></g><g id="preview"></g><g id="measurement"></g>`;
  return {width,height,svg,parts,wires};
}
