// Drawing coordinates are in tenths of an inch per 10 units.
function schematic(current, sheets, portrait) {
  const isRoot = current.id === 'root';
  const children = sheets.filter(s => s.parent === current.id);
  const width = portrait ? 490 : 1200;
  const height = portrait ? 340 * children.length + 180 :
    isRoot ? 800 : Math.max(800, 370 * Math.ceil(children.length / 2) + 210);
  const line = (d, cls='wire') => `<path class="${cls}" d="${d}"/>`;
  const label = (x,y,text,cls='note',anchor='start') =>
    `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${escapeText(text)}</text>`;
  const dot = (x,y) => `<circle class="junction" cx="${x}" cy="${y}" r="5"/>`;
  const at = (x,y,content) => `<g transform="translate(${x} ${y})">${content}</g>`;
  const gnd = (x,y) => at(x,y,line('M0 0v10M-13 10H13L0 24Z','part') + label(0,46,'GND','note','middle'));
  const power = (x,y) => at(x,y,line('M0 0v-20m-8 8 8-8 8 8','part') + label(0,-30,'+3V3','note','middle'));
  function supply(x,y) {
    return at(x,y, power(0,-40) + line('M0 -40V42M0 0H80M0 58V100H80M0 100V130') +
      dot(0,0) + dot(0,100) + line('M-16 42H16M-16 58H16','part capacitor') +
      label(24,44,'C1') + label(24,68,'100n') + gnd(0,130));
  }
  function indicator(x,y,num) {
    return at(x,y,line('M0 0H90V20M90 70V90M90 120V140') +
      line('M90 20v5m-9 0h18v40H81zM90 65v5M90 90v30M76 92h28L90 118Z M76 118h28 M106 105l14 14-8-2m8 2-2-8 M112 96l14 14-8-2m8 2-2-8','part') +
      label(67,40,'R'+num,'note','end') + label(67,62,'330','note','end') +
      label(66,98,'D'+num,'note','end') + label(66,120,'LED','note','end') + gnd(90,140));
  }
  function pin(y,name,out) {
    return at(out?300:0,y,line(out?'M0 0l-10-10h-10v20h10z':'M0 -10h10L20 0 10 10H0Z','pin') +
      label(out?-27:27,6,name,'pin-name',out?'end':'start'));
  }
  function symbol(s,x,y,inputs,outputs) {
    const pins = [inputs,outputs].map((list,side) => list.map(([offset,name]) =>
      pin(offset,name,side)).join('')).join('');
    const size = Math.min(33,440/s.title.length);
    const title = size>=20 ? s.title : s.title.slice(0,20)+'…';
    const file = s.file.length>29 ? s.file.slice(0,18)+'…kicad_sch' : s.file;
    return at(x,y,`<a class="symbol" href="#${s.id}" aria-label="Open ${escapeText(s.title)}">
      <title>Open ${escapeText(s.title)}</title>
      <rect class="box" width="300" height="220"/>
      <text x="0" y="-12" font-size="${Math.max(20,size)}" class="name">${escapeText(title)}</text>
      ${label(0,244,'File: '+file,'filename')}
      ${pins}
    </a>`);
  }
  function frame() {
    const w=width-40, h=height-40;
    let ticks='';
    const nx=portrait?4:8, ny=portrait?8:6;
    for(let i=0;i<nx;i++) {
      let x=(i+0.5)*w/nx;
      ticks+=label(x,13,i+1,'','middle')+label(x,h-3,i+1,'','middle');
      if(i) ticks+=line(`M${i*w/nx} 0v15M${i*w/nx} ${h}v-15`,'border');
    }
    for(let i=0;i<ny;i++) {
      let y=(i+0.5)*h/ny, c=String.fromCharCode(65+i);
      ticks+=label(8,y+5,c,'','middle')+label(w-8,y+5,c,'','middle');
      if(i) ticks+=line(`M0 ${i*h/ny}h15M${w} ${i*h/ny}h-15`,'border');
    }
    const block = at(w-435,h-115,
      line('M0 100V0H420M0 43H420M0 75H420M110 75v25M289 75v25','border') +
      label(8,18,isRoot?'Sheet: /':'Sheet: /Projects/','') +
      label(8,37,'File: '+current.file,'') +
      label(8,66,'Title: Steven Xie — '+(isRoot?'Portfolio':'Projects'),'block-title') +
      label(8,93,'Size: A4','') + label(120,93,'Rev: 1.0','') +
      label(300,93,'Id: '+current.page+'/'+sheets.length,''));
    return `<g class="frame" transform="translate(20 20)">
      <rect width="${w}" height="${h}"/><rect x="15" y="15" width="${w-30}" height="${h-30}"/>
      ${ticks}${block}</g>`;
  }
  let diagram='';
  if (portrait) {
    children.forEach((s,i) => {
      const y=90+i*340;
      const inputs=i?[[85,'IN']]:[[85,'VCC'],[135,'GND']];
      const outputs=i<children.length-1?[[85,'OUT']]:[[85,'LED']];
      if (!i) diagram+=power(62,y+55)+line(`M62 ${y+55}v30h28M90 ${y+135}H62v25`)+gnd(62,y+160);
      if (i<children.length-1) {
        diagram+=line(`M390 ${y+85}H425V${y+278}H60V${y+425}H90`);
      } else {
        diagram+=line(`M390 ${y+85}H425v40`)+at(425,y+125,line('M0 0v20M-12 5h24L0 20ZM-12 20h24','part'))+gnd(425,y+145);
      }
      diagram+=symbol(s,90,y,inputs,outputs);
    });
  } else if (isRoot) {
    diagram = supply(90,320) + indicator(1000,160,1) + indicator(1000,460,2) +
      line('M470 320H540V160H700 M470 370H610 M610 220V460 M610 220H700 M610 460H700 M470 420H540V520H700') +
      dot(610,370) +
      symbol(children[0],170,260,[[60,'VCC'],[160,'GND']],[[60,'D0'],[110,'CLK'],[160,'D1']]) +
      symbol(children[1],700,80,[[80,'IN'],[140,'CLK']],[[80,'LED']]) +
      symbol(children[2],700,380,[[80,'CLK'],[140,'IN']],[[80,'LED']]);
  } else {
    const rows = Math.ceil(children.length/2);
    for(let i=0;i<rows;i++) {
      const y = rows===1?250:100+i*370;
      const left = children[2*i], right = children[2*i+1];
      const x=right?170:450;
      diagram+=supply(x-80,y+60)+symbol(left,x,y,[[60,'VCC'],[160,'GND']],right?
        [[80,'OUT'],[140,'CLK']]:[[80,'LED']]);
      if (right) {
        diagram+=line(`M470 ${y+80}H700 M470 ${y+140}H700`) +
          label(585,y+72,'DATA','net','middle') + label(585,y+132,'CLK','net','middle') +
          symbol(right,700,y,[[80,'IN'],[140,'CLK']],[[80,'LED']]);
      }
      diagram+=indicator(right?1000:750,y+80,i+1);
    }
  }
  return {width,height,svg:frame()+diagram+'<g id="measurement"></g>'};
}
