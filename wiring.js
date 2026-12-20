// Segments share integer coordinates. A crossing connects only when an
// endpoint lands on it. Split there so deletion acts on one branch at a time.
function wireEditor(sheet,paper) {
  const {parts}=sheet;
  const nets=paper.querySelector('#nets'), contacts=paper.querySelector('#contacts');
  const preview=paper.querySelector('#preview');
  const elements=[...paper.querySelectorAll('[data-part]')];
  const key=p=>p.x+','+p.y;
  const same=(a,b)=>a.x===b.x&&a.y===b.y;
  const grid=v=>Math.round(v/10)*10;
  const pins=i=>parts[i].pins.map(p=>({x:p.x+parts[i].x,y:p.y+parts[i].y}));
  const allPins=()=>parts.flatMap((_,i)=>pins(i));
  const clamp=(v,a,b)=>Math.max(Math.min(a,b),Math.min(Math.max(a,b),v));
  const project=(p,[a,b])=>({x:clamp(grid(p.x),a.x,b.x),y:clamp(grid(p.y),a.y,b.y)});
  function split(lines){
    const points=[...lines.flat(),...allPins()];
    const result=new Map();
    for(const line of lines){
      const sorted=points.filter(p=>same(p,project(p,line))).sort((a,b)=>a.x-b.x||a.y-b.y);
      sorted.slice(1).forEach((b,i)=>{
        const a=sorted[i];
        if(!same(a,b))result.set(key(a)+'/'+key(b),[a,b]);
      });
    }
    // Collapse obsolete junctions after a branch is removed.
    const nodes=new Map();
    const fixed=new Set(allPins().map(key));
    for(const [a,b] of result.values()){
      for(const [p,q] of [[a,b],[b,a]]){
        if(!nodes.has(key(p)))nodes.set(key(p),new Set());
        nodes.get(key(p)).add(q);
      }
    }
    for(const [k,edges] of nodes){
      if(fixed.has(k)||edges.size!==2)continue;
      const [a,b]=[...edges].sort((a,b)=>a.x-b.x||a.y-b.y);
      if(a.x!==b.x&&a.y!==b.y)continue;
      result.delete(key(a)+'/'+k);
      result.delete(k+'/'+key(b));
      result.set(key(a)+'/'+key(b),[a,b]);
      for(const [p,q] of [[a,b],[b,a]]){
        const adjacent=nodes.get(key(p));
        for(const old of adjacent)if(key(old)===k)adjacent.delete(old);
        adjacent.add(q);
      }
    }
    return [...result.values()];
  }
  let lines=split(sheet.wires), selected=-1, route=[], drag;
  const undo=[], redo=[];
  const snapshot=()=>({lines,positions:parts.map(({x,y})=>({x,y}))});
  function restore(state){
    lines=state.lines;
    state.positions.forEach((p,i)=>Object.assign(parts[i],p));
  }
  function save(state=snapshot()){
    undo.push(state);
    if(undo.length>100)undo.shift();
    redo.length=0;
  }
  const path=([a,b])=>'M'+key(a)+'L'+key(b);
  function render(){
    elements.forEach((el,i)=>el.setAttribute('transform','translate('+key(parts[i])+')'));
    const counts=new Map();
    for(const p of [...lines.flat(),...allPins()])counts.set(key(p),(counts.get(key(p))||0)+1);
    nets.innerHTML=lines.map((line,i)=>
      `<g data-wire="${i}" class="${selected===i?'selected':''}"><path class="hit" d="${path(line)}"/><path class="wire" d="${path(line)}"/></g>`).join('')+
      [...counts].map(([k,n])=>n<3?'':`<circle class="junction" cx="${k.split(',')[0]}" cy="${k.split(',')[1]}" r="5"/>`).join('');
    contacts.innerHTML=allPins().map(p=>`<circle class="contact" cx="${p.x}" cy="${p.y}" r="7"/>`).join('');
  }
  function snap(p){
    const nearest=list=>list.filter(q=>distance(p,q)<=Math.min(14,8/(scale*fit)+4))
      .sort((a,b)=>distance(p,a)-distance(p,b))[0];
    const target=nearest([...allPins(),...lines.flat()])||nearest(lines.map(l=>project(p,l)));
    return {point:target||{x:grid(p.x),y:grid(p.y)},connected:!!target};
  }
  function elbow(a,b,horizontal){
    if(a.x===b.x||a.y===b.y)return [b];
    return [horizontal?{x:b.x,y:a.y}:{x:a.x,y:b.y},b];
  }
  let horizontal;
  function extension(b){
    const a=route.at(-1);
    if(horizontal===undefined&&!same(a,b))horizontal=Math.abs(b.x-a.x)>=Math.abs(b.y-a.y);
    return elbow(a,b,horizontal);
  }
  function hover(p){
    const {point,connected}=snap(p);
    const poly=route.length?[...route,...extension(point)]:[];
    preview.innerHTML=`<polyline points="${poly.map(key).join(' ')}"/><circle cx="${point.x}" cy="${point.y}" r="${connected?7:3}"/>`;
  }
  function place(p,finish){
    const {point,connected}=snap(p);
    if(!route.length)route.push(point);
    else {
      if(!same(route.at(-1),point))route.push(...extension(point));
      if((connected||finish)&&route.length>1){
        save();
        lines=split([...lines,...route.slice(1).map((b,i)=>[route[i],b])]);
        cancel();
        return true;
      }
    }
    horizontal=undefined;
    hover(p);
    return false;
  }
  function cancel(){
    if(drag)restore(drag.before);
    drag=null;
    route=[];
    horizontal=undefined;
    selected=-1;
    preview.replaceChildren();
    render();
  }
  function edit(action){
    if(action==='delete'){
      if(selected<0)return;
      save();
      lines=split(lines.filter((_,i)=>i!==selected));
    }else{
      const [from,to]=action==='undo'?[undo,redo]:[redo,undo];
      if(!from.length)return;
      to.push(snapshot());
      restore(from.pop());
    }
    cancel();
  }
  // Split segments already share endpoints at every junction. Label each
  // connected group before dragging so new bends cannot silently join nets.
  function netLabels(lines){
    const parents=new Map();
    function root(k){
      while(parents.has(k))k=parents.get(k);
      return k;
    }
    for(const [a,b] of lines){
      const u=root(key(a)),v=root(key(b));
      if(u!==v)parents.set(u,v);
    }
    return p=>root(key(p));
  }
  function begin(i,detach=false){
    selected=-1;
    const anchors=detach?[]:pins(i);
    const fixed=new Set(allPins().map(key));
    // Slide the first bend with the part, leaving other pins and junctions fixed.
    const bends=new Map();
    for(const line of lines){
      const a=line.find(p=>anchors.some(q=>same(p,q)));
      if(!a)continue;
      const b=line.find(p=>p!==a);
      if(fixed.has(key(b)))continue;
      const neighbors=lines.filter(l=>l.some(p=>same(p,b)));
      const horizontal=a.y===b.y;
      // A branch can slide along a straight trunk just like a single bend.
      const trunk=neighbors.filter(l=>l!==line).map(l=>l.find(p=>!same(p,b)));
      if(trunk.length&&trunk.every(p=>horizontal?p.x===b.x:p.y===b.y))
        bends.set(key(b),{horizontal,trunk});
    }
    const net=netLabels(lines);
    drag={i,before:snapshot(),anchors,bends,net,pinNets:allPins().map(net),detach};
  }
  function move(dx,dy){
    if(!drag)return;
    const {before,i,anchors}=drag;
    const offset=p=>({x:p.x+grid(dx),y:p.y+grid(dy)});
    Object.assign(parts[i],offset(before.positions[i]));
    const attached=p=>anchors.some(q=>same(p,q));
    function shift(p){
      if(attached(p))return offset(p);
      const bend=drag.bends.get(key(p));
      if(!bend)return p;
      const axis=bend.horizontal?'y':'x';
      const value=offset(p)[axis];
      if(bend.trunk.length===2){
        const [a,b]=bend.trunk;
        if(value<=Math.min(a[axis],b[axis])||value>=Math.max(a[axis],b[axis]))return p;
      }
      return {...p,[axis]:value};
    }
    const occupied={x:new Set(),y:new Set()};
    for(const [a,b] of before.lines){
      const axis=a.x===b.x?'x':'y';
      occupied[axis].add(a[axis]);
    }
    function reroute([a,b]){
      const start=shift(a),end=shift(b);
      if(start.x===end.x||start.y===end.y)return [[start,end]];
      // A straight connection between fixed terminals needs two new bends.
      const horizontal=a.y===b.y;
      const axis=horizontal?'x':'y';
      const center=grid((start[axis]+end[axis])/2);
      const used=occupied[axis];
      let mid=center;
      for(let n=1;used.has(mid)&&n<=used.size;n++){
        mid=center+10*Math.ceil(n/2)*(n%2?1:-1);
      }
      used.add(mid);
      const bend=p=>horizontal?{x:mid,y:p.y}:{x:p.x,y:mid};
      return [[start,bend(start)],[bend(start),bend(end)],[bend(end),end]];
    }
    const routes=before.lines.map(reroute);
    lines=routes.flat();
    drag.routes=routes;
    render();
  }
  function wouldJoinNets(){
    const terminals=allPins().map((p,i)=>[p,drag.pinNets[i]]);
    const groups=drag.routes.map((_,i)=>drag.net(drag.before.lines[i][0]));
    drag.routes.forEach((route,i)=>{
      for(const p of route.flat())terminals.push([p,groups[i]]);
    });
    // Crossings are legal unless an endpoint or pin lands on the other wire.
    return drag.routes.some((route,i)=>route.some(line=>
      terminals.some(([p,net])=>net!==groups[i]&&same(p,project(p,line)))));
  }
  function drop(){
    if(!drag)return;
    if(!drag.detach&&drag.routes&&wouldJoinNets()){
      cancel();
      return false;
    }
    if(!same(parts[drag.i],drag.before.positions[drag.i]))save(drag.before);
    lines=split(lines);
    drag=null;
    render();
    return true;
  }
  render();
  return {hover,place,cancel,edit,begin,move,drop,
    flip(p){horizontal=!horizontal;hover(p)},
    select(i){selected=i;render()},
    get dragging(){return !!drag},
    get selected(){return selected>=0},
    get routing(){return route.length>0}
  };
}
