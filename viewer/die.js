(() => {
  function initDieViewer(cfg) {
  const hostEl = document.querySelector(cfg.hostSelector);
  const die = hostEl?.querySelector('.die');
  if (!die) return;
  const canvas = die.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const storeKey = name => cfg.storagePrefix + '-' + name;
  const preview = die.querySelector('img');
  let detail = new Image();
  const mode = die.querySelector('.die-mode input');
  const brightness = die.querySelector('.die-brightness input');
  function updateBrightness() {
    const level = brightness.value + '%';
    canvas.style.setProperty('--brightness', level);
    brightness.nextElementSibling.textContent = level;
    brightness.setAttribute('aria-valuetext', level);
  }
  if (brightness) {
    try { brightness.value = localStorage.getItem(storeKey('brightness')) || brightness.defaultValue; } catch {}
    brightness.oninput = updateBrightness;
    brightness.onchange = () => {
      try { localStorage.setItem(storeKey('brightness'), brightness.value); } catch {}
    };
    updateBrightness();
  }
  const layout = createLayoutRenderer(requestDraw, cfg.layoutConfig);
  try { mode.checked = localStorage.getItem(storeKey('performance')) === 'on'; } catch {}
  const dialog = document.querySelector(cfg.dialogSelector);
  const scaleBar = die.querySelector('.die-scale');
  const button = action => die.querySelector('[data-action="' + action + '"]');
  const pointers = new Map();
  // Normalized scene bounds. The cut silicon thickness is illustrative.
  const width = cfg.width, height = cfg.height, thickness = 40;
  const umPerUnit = cfg.umPerUnit ?? 1;
  const corners = [[0, 0], [width, 0], [width, height], [0, height]];
  let angle, tilt, fitAngle, fitTilt, zoom, panX, panY, frame;
  // Fixed studio lights for both the overview and detailed metal renderer.
  const lightX = 0, lightY = 0;

  let disposed = false;
  function requestDraw() {
    if (!disposed && !frame) frame = requestAnimationFrame(draw);
  }

  const explode = button('explode');
  const list = die.querySelector('.die-layers');
  const picker = die.querySelector('.die-picker');
  const stackView = {angle: .465, tilt: .996};
  const assembledView = {angle: .245, tilt: .76};
  const maxZoom = 48;
  // Keep animation progress independent of the user's layer spacing.
  let exploded = true, gap = 1, solo = -1, transition;
  let savedView = {...assembledView, zoom: 1, panX: 0, panY: 0};
  const customize = button('customize');
  const options = die.querySelector('.die-options, #die-options');
  const spacingControl = options.querySelector('.die-spacing input');
  const palettes = options.querySelectorAll('.die-palettes button');
  function setPalette(name) {
    die.dataset.palette = name;
    layout.setFinish(name);
    for (const button of list.querySelectorAll('button')) {
      const layer = layout.layers[button.value];
      if (layer) button.style.setProperty('--metal', layer.color);
    }
    for (const preset of palettes) {
      preset.setAttribute('aria-pressed', preset.value === name);
      if (preset.value === name) options.querySelector('legend span').textContent = preset.textContent;
    }
  }
  function updateSpacing() {
    const percent = spacingControl.value + '%';
    spacingControl.previousElementSibling.lastElementChild.textContent = percent;
    spacingControl.setAttribute('aria-valuetext', percent);
    requestDraw();
  }
  function saveOptions() {
    try {
      localStorage.setItem(storeKey('palette'), die.dataset.palette);
      localStorage.setItem(storeKey('spacing'), spacingControl.value);
    } catch {}
  }
  let palette;
  try {
    palette = localStorage.getItem(storeKey('palette'));
    spacingControl.value = localStorage.getItem(storeKey('spacing')) || spacingControl.defaultValue;
  } catch {}
  setPalette([...palettes].some(p => p.value === palette) ? palette : 'original');
  for (const preset of palettes) {
    preset.title = preset.textContent;
    preset.style.setProperty('--swatch', layout.finishes[preset.value].swatch);
    preset.onclick = () => {
      setPalette(preset.value);
      saveOptions();
    };
  }
  spacingControl.oninput = updateSpacing;
  spacingControl.onchange = saveOptions;
  button('defaults').onclick = () => {
    setPalette('original');
    spacingControl.value = spacingControl.defaultValue;
    updateSpacing();
    saveOptions();
  };
  function showOptions(open) {
    togglePicker(false);
    customize.setAttribute('aria-expanded', open);
    options.hidden = !open;
    if (open) button('dismiss').focus({preventScroll:true});
    else customize.focus({preventScroll:true});
    requestDraw();
  }
  customize.onclick = () => showOptions(true);
  button('dismiss').onclick = () => showOptions(false);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function smooth(value) {
    const t = Math.min(1, Math.max(0, value));
    return t*t*(3-2*t);
  }

  function togglePicker(open) {
    if (open && !options.hidden) showOptions(false);
    list.classList.toggle('open',open);
    picker.setAttribute('aria-expanded',open);
  }
  picker.onclick = () => togglePicker(!list.classList.contains('open'));
  die.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !options.hidden) {
      e.preventDefault();
      showOptions(false);
    } else if (e.key === 'Escape' && list.classList.contains('open')) {
      e.preventDefault();
      togglePicker(false);
      picker.focus();
    }
  });
  die.addEventListener('pointerdown',e => {
    if (!list.contains(e.target) && !picker.contains(e.target)) togglePicker(false);
  });

  function updateControls() {
    die.classList.toggle('exploded', exploded);
    explode.setAttribute('aria-pressed', exploded);
    explode.querySelector('span').textContent = exploded ? 'Assemble' : 'Explode';
    explode.title = exploded ? 'Reassemble the die' : 'Separate the GDS layers';
    list.hidden = picker.hidden = !exploded;
    spacingControl.closest('label').hidden = !exploded || solo >= 0;
    const count = layout.layers.filter(layer => layer.visible).length;
    picker.textContent = solo < 0 ? 'Layers (' + count + ') ▾' : layout.layers[solo].name + ' ▾';
    for (const b of list.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', +b.value === solo);
    }
  }

  function selectLayer(index) {
    const keepCamera = solo >= 0 && index >= 0;
    const top = tilt === 0;
    transition = null;
    solo = index;
    if (keepCamera) requestDraw();
    else reset(top);
    togglePicker(false);
    updateControls();
  }

  for (let i = layout.layers.length-1; i >= -1; i--) {
    const layer = layout.layers[i];
    const row = document.createElement('div');
    const b = document.createElement('button');
    b.type = 'button';
    b.value = i;
    b.textContent = layer?.name || 'All layers';
    if (layer) {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = layer.visible;
      check.setAttribute('aria-label','Include ' + layer.name);
      check.title = 'Show ' + layer.name + ' in All layers';
      check.onchange = () => {
        stopTransition();
        layer.visible = check.checked;
        if (solo >= 0) {
          solo = -1;
          reset(tilt === 0);
        }
        updateControls();
        requestDraw();
      };
      row.append(check);
      b.style.setProperty('--metal',layer.color);
      b.title = 'Isolate ' + layer.name + ' (GDS ' + layer.id + ')';
    } else b.title = 'Compare the checked layers';
    b.onclick = () => selectLayer(solo === i ? -1 : i);
    row.append(b);
    list.append(row);
  }
  explode.onclick = () => {
    if (!exploded) savedView = { angle, tilt, zoom, panX, panY };
    else if (tilt === 0 && solo < 0) savedView = { angle, tilt, zoom, panX, panY };
    exploded = !exploded;
    solo = -1;
    moveTo(exploded ? {...stackView, zoom: 1, panX: 0, panY: 0} : savedView);
    updateControls();
  };

  function moveTo(to) {
    // Follow the short arc even after several rotations.
    const delta = angle - to.angle;
    const fitDelta = fitAngle - to.angle;
    transition = {
      start: performance.now(),
      from: {
        angle: to.angle + Math.atan2(Math.sin(delta), Math.cos(delta)),
        tilt,
        fitAngle: to.angle + Math.atan2(Math.sin(fitDelta), Math.cos(fitDelta)),
        fitTilt,
        zoom, panX, panY, gap
      },
      to: {...to, fitAngle: to.angle, fitTilt: to.tilt, gap: exploded && solo < 0 ? 1 : 0}
    };
    requestDraw();
  }

  function animate() {
    if (!transition) return;
    const {start,from,to} = transition;
    const t = reducedMotion.matches ? 1 : smooth((performance.now()-start)/800);
    const mix = name => t === 1 ? to[name] : from[name]+(to[name]-from[name])*t;
    angle = mix('angle');
    tilt = mix('tilt');
    fitAngle = mix('fitAngle');
    fitTilt = mix('fitTilt');
    zoom = from.zoom * Math.pow(to.zoom / from.zoom, t);
    panX = zoom * ((1-t)*from.panX/from.zoom + t*to.panX/to.zoom);
    panY = zoom * ((1-t)*from.panY/from.zoom + t*to.panY/to.zoom);
    gap = mix('gap');
    if (t === 1) transition = null;
    else requestDraw();
  }

  function stopTransition() {
    if (!transition) return;
    ({ angle,tilt,fitAngle,fitTilt,zoom,panX,panY,gap } = transition.to);
    transition = null;
  }

  function reset(top = false) {
    transition = null;
    gap = exploded && solo < 0 ? 1 : 0;
    angle = top ? 0 : gap ? stackView.angle : assembledView.angle;
    tilt = top ? 0 : gap ? stackView.tilt : assembledView.tilt;
    fitAngle = angle;
    fitTilt = tilt;
    zoom = 1;
    panX = panY = 0;
    requestDraw();
  }

  // Dicing leaves directional striations and small fractures in the silicon.
  const edge = document.createElement('canvas');
  edge.width = 2880;
  edge.height = 164;
  const stripes = edge.getContext('2d');
  const grain = stripes.createImageData(edge.width, edge.height);
  for (let x = 0; x < edge.width; x++) {
    const groove = 16 * Math.random() + 32 * Math.random() ** 10;
    let fracture = 0;
    for (let y = 0; y < edge.height; y++) {
      const i = (y * edge.width + x) * 4;
      if (Math.random() < 0.12) fracture = 26 * Math.random() ** 3;
      const value = groove + fracture + Math.random() * 20;
      grain.data[i] = value;
      grain.data[i + 1] = value * 1.06;
      grain.data[i + 2] = value * 1.14;
      grain.data[i + 3] = 255;
    }
  }
  stripes.putImageData(grain, 0, 0);

  function drawWalls(top, drop, scale, dpr) {
    ctx.save();
    ctx.beginPath();
    for (const [x, y] of top) ctx.lineTo(x, y + drop);
    ctx.closePath();
    ctx.fillStyle = '#121819';
    // A broad cast shadow and a narrower, darker contact shadow at the base.
    const spread = Math.min(30, 42 * scale) * dpr;
    ctx.shadowColor = 'rgba(16, 25, 33, .37)';
    ctx.shadowBlur = mode.checked ? 6 : spread;
    ctx.shadowOffsetY = spread * 0.56;
    ctx.shadowOffsetX = -spread * 0.3;
    ctx.fill();
    if (!mode.checked) {
      ctx.shadowBlur = spread * 0.24;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = spread * 0.08;
      ctx.shadowColor = 'rgba(12, 21, 29, .52)';
      ctx.fill();
    }
    ctx.restore();

    for (let i = 0; i < 4; ++i) {
      const [x, y] = top[i], [nx, ny] = top[(i + 1) % 4];
      if (nx >= x || drop < 0.01) continue;
      const length = i % 2 ? height : width;
      const normalX = (ny - y) / (length * scale * Math.cos(tilt));
      const normalY = (x - nx) / (length * scale);
      const brightness = Math.max(0, normalY * 0.65 - normalX * 0.76);
      ctx.save();
      ctx.transform(nx - x, ny - y, 0, drop + 0.45, x, y - 0.45);
      ctx.fillStyle = '#080b10';
      ctx.fillRect(0, 0, 1, 1);
      ctx.globalAlpha = 0.35 + 0.65 * brightness;
      ctx.drawImage(edge, 0, 0, length * 2, edge.height, 0, 0, 1, 1);
      ctx.globalAlpha = 1;
      const wall = ctx.createLinearGradient(0, 0, 0, 1);
      wall.addColorStop(0, '#060811');
      wall.addColorStop(0.025, '#c9d0c589');
      wall.addColorStop(0.055, '#12181d');
      wall.addColorStop(0.11, '#29344722');
      wall.addColorStop(0.76, '#08091622');
      wall.addColorStop(1, '#020408ba');
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, 1, 1);
      if (!mode.checked) {
        const center = 0.5 + 0.7 * normalX + lightX * 0.28;
        const shine = ctx.createLinearGradient(center - 0.42, 0, center + 0.42, 0);
        shine.addColorStop(0, '#9fb8c000');
        shine.addColorStop(0.5, '#afc4cc30');
        shine.addColorStop(1, '#88999900');
        ctx.fillStyle = shine;
        ctx.fillRect(0, 0, 1, 1);
      }
      ctx.restore();
    }
  }

  function reflectLight(scale, strength = 1, ctx = canvas.getContext('2d')) {
    // Resolved metal already carries its own specular highlights.
    strength *= 0.84 - 0.55 * smooth((scale - 0.75) / 4);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    // Orient the lighting in the room, independently of the rotating die.
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-angle);
    const radius = Math.hypot(width, height) / 2;
    function coat(blend, gradient, opacity = 1) {
      ctx.globalCompositeOperation = blend;
      ctx.globalAlpha = opacity * strength;
      ctx.fillStyle = gradient;
      ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
    }

    // The apparent colour of the passivation changes with the viewing angle.
    const shift = 185 * Math.sin(2 * angle) + 230 * (tilt - 0.76) + lightX * 210;
    const film = ctx.createLinearGradient(-780 + shift, -170, 780 + shift, 170);
    strength *= layout.finish.reflectionStrength ?? 1;
    [0,.25,.48,.75,1].forEach((stop,i) => film.addColorStop(stop,layout.finish.reflection[i]));
    coat('soft-light', film, 0.67);
    coat('screen', film, 0.07 + 0.24 * (1 - Math.cos(tilt)) ** 4);

    // A broad softbox and a narrow strip light. Colour dodge keeps the
    // brightest reflections on the metal instead of bleaching the dark gaps.
    const beam = 330 + lightX * 410 + lightY * 140 + 680 * (0.76 - tilt);
    const key = ctx.createLinearGradient(beam - 440, -85, beam + 440, 85);
    key.addColorStop(0, '#beaaff00');
    key.addColorStop(0.25, '#dac9fc40');
    key.addColorStop(0.45, '#fff9e985');
    key.addColorStop(0.54, '#fffdfcab');
    key.addColorStop(0.68, '#ffdfeb49');
    key.addColorStop(1, '#cea3db00');
    coat(mode.checked ? 'screen' : 'color-dodge', key, mode.checked ? 0.43 : 0.54);
    if (!mode.checked) {
      coat('screen', key, 0.28);
      // Low, crosswise reflected light gives the unlit metal contrast
      // without turning the dark channels between traces white.
      const fill = ctx.createLinearGradient(-260,-490 + shift,180,440 + shift);
      fill.addColorStop(0, '#edbb7a30');
      fill.addColorStop(.24, '#b5f5d456');
      fill.addColorStop(.44, '#16323944');
      fill.addColorStop(.62, '#bbe7ff44');
      fill.addColorStop(.83, '#25313a3d');
      fill.addColorStop(1, '#facc9552');
      coat('overlay',fill,0.88);
      const strip = ctx.createLinearGradient(-640 + shift, -120, -420 + shift, 120);
      strip.addColorStop(0, '#f8ffdf00');
      strip.addColorStop(0.5, '#efffcd5c');
      strip.addColorStop(1, '#c2f6fc00');
      coat('color-dodge', strip, 0.66);
    }
    ctx.restore();

    // A narrow polished perimeter catches the light along the cut edge.
    const rim = ctx.createLinearGradient(0, 0, width, height);
    rim.addColorStop(0, '#eeecca8c');
    rim.addColorStop(0.36, '#eaffffec');
    rim.addColorStop(0.6, '#ceccec65');
    rim.addColorStop(1, '#ffffe3ca');
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(0.32, 0.9 / scale);
    ctx.strokeRect(0, 0, width, height);
  }

  function separation() {
    return smooth(tilt / .48) * smooth(gap);
  }

  function margins() {
    if (die.clientWidth <= 710) {
      const reserve = !options.hidden && (die.clientHeight < 540 || die.clientWidth > 430);
      return {left: 0, right: reserve ? 196 : 32};
    }
    const side = solo >= 0 ? 1 : separation();
    return {left: 157 * side, right: options.hidden ? 74 * side : 226};
  }

  const composite = document.createElement('canvas');
  // Project the same local basis as the die. Layout Y increases toward the top.
  const axes = document.querySelectorAll('#axes g');
  function orientAxes(c, s, t, u) {
    const directions = [[c,s*t],[s,-c*t],[0,-u]];
    axes.forEach((axis,i) => {
      const [x,y] = directions[i];
      axis.firstElementChild.setAttribute('x2', x*24);
      axis.firstElementChild.setAttribute('y2', y*24);
      axis.lastElementChild.setAttribute('x', x*32);
      axis.lastElementChild.setAttribute('y', y*32);
      axis.style.opacity = Math.min(1, Math.hypot(x,y)*2);
    });
  }
  function draw() {
    frame = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || !preview.naturalWidth) return;
    animate();
    // Supersample fine routing on standard screens and bound the framebuffer
    // size on large displays. Performance mode stays at one pixel per CSS px.
    const dpr = mode.checked ? 1 : Math.max(1, Math.min(3,
      Math.max(2, window.devicePixelRatio || 1), Math.sqrt(6000000 / (w*h))));
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const c = Math.cos(angle), s = Math.sin(angle);
    const t = Math.cos(tilt), u = Math.sin(tilt);
    // Overhead projection is identical in both modes, including framing.
    const amount = separation();
    die.classList.toggle('overhead', solo < 0 && amount < .01);
    list.style.opacity = solo < 0 && die.clientWidth > 710 && !picker.offsetWidth ? amount : 1;
    const spacing = gap * smooth(tilt / .48) * 150 * spacingControl.valueAsNumber / 100;
    const stack = [];
    let base = 0;
    layout.layers.forEach((layer,i) => {
      if (solo < 0 ? layer.visible : solo === i) {
        stack.push({layer, z: solo >= 0 ? 0 : base + (stack.length+1)*spacing});
      }
      base += layer.thickness;
    });
    const depth = solo < 0 ? thickness : 0;
    const topZ = solo >= 0 ? 1.05 : base + stack.length*spacing;
    const fc = Math.cos(fitAngle), fs = Math.sin(fitAngle);
    const ft = Math.cos(fitTilt), fu = Math.sin(fitTilt);
    const boxW = Math.abs(fc) * width + Math.abs(fs) * height;
    const boxH = (Math.abs(fs)*width + Math.abs(fc)*height)*ft + (depth+topZ)*fu;
    const previewing = document.body.classList.contains('manager') && !dialog.open;
    if (previewing) orientAxes(c, s, t, u);
    const {left, right} = previewing ? {left:0,right:0} : margins();
    // The XP toolbar wraps to a second row at this container width.
    const narrow = die.clientWidth <= 710;
    const space = w - left - right;
    const fit = Math.min(space * (previewing ? .89 : .94) / boxW, (h - (previewing ? 66 : narrow ? 148 : 116)) / boxH);
    const scale = zoom * Math.max(0.01, Math.min(fit, space * 0.85 / width));
    const ox = (w + left - right)/2 + panX;
    const oy = h/2 + panY + (topZ-depth)*u*scale/2 + (previewing ? -6 : narrow ? 20 : 0);
    const x0 = ox - scale * (c*width - s*height) / 2;
    const y0 = oy - scale * t * (s*width + c*height) / 2;
    if (solo < 0) {
      const top = corners.map(([x,y]) => [
        x0 + scale*(c*x - s*y), y0 + scale*t*(s*x + c*y)
      ]);
      drawWalls(top, depth*u*scale, scale, dpr);
    }
    const density = scale*dpr;
    const defaultStack = solo < 0 && layout.layers.every(l => l.visible === !l.name.startsWith('Via'));
    const view = { w:pw, h:ph, x:x0*dpr, y:y0*dpr, scale:density, cssScale:scale, width, height,
      occlusion:spacing ? 1 : 0, c,s,t,u,stack,gap:spacing,solo,zoom,defaultStack,
      lightX,lightY,lite:mode.checked };
    function paintBase(target) {
      if (!detail.src && density > 1.1) {
        detail.onload = requestDraw;
        detail.src = mode.checked ? cfg.liteSrc : cfg.detailSrc;
      }
      const surface = detail.complete && detail.naturalWidth ? detail : preview;
      target.drawImage(surface,0,0,width,height);
    }
    // Crossfade the opaque films into the combined mask while the layer
    // spacing collapses. At zero tilt both modes use exactly the same pass.
    if (solo >= 0 || amount > 0) layout.draw(ctx, view, null, reflectLight);
    if (solo < 0 && amount < 1) {
      const blending = amount > 0;
      if (blending && (composite.width !== pw || composite.height !== ph)) {
        composite.width = pw;
        composite.height = ph;
      }
      const target = blending ? composite.getContext('2d') : ctx;
      const flat = blending ? {...view, gap:0, occlusion:0,
        y:view.y - (topZ-base)*u*density,
        stack:stack.map(({layer,z},i) => ({layer,z:z-(i+1)*spacing}))} : view;
      if (blending) target.clearRect(0,0,pw,ph);
      layout.draw(target, flat, () => paintBase(target), reflectLight);
      target.save();
      target.setTransform(density*c,density*s*t,-density*s,density*c*t,flat.x,flat.y-base*u*density);
      reflectLight(scale, 1, target);
      target.restore();
      if (blending) {
        ctx.save();
        ctx.resetTransform();
        ctx.globalAlpha = 1-amount;
        ctx.drawImage(composite,0,0);
        ctx.restore();
      }
    }

    const units = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    // The scale follows the unforeshortened horizontal screen axis.
    const pxPerUm = scale / umPerUnit;
    const length = units.filter(n => n * pxPerUm <= 82).pop() || 1;
    scaleBar.style.setProperty('--length', length * pxPerUm + 'px');
    scaleBar.textContent = length + ' µm';
    die.querySelector('output').value = +zoom.toFixed(1) + '×';
    button('out').disabled = zoom <= 0.5;
    button('in').disabled = zoom >= maxZoom;
  }

  function magnify(factor, x = 0, y = 0) {
    stopTransition();
    const next = Math.max(0.5, Math.min(maxZoom, zoom * factor));
    const previewing = document.body.classList.contains('manager') && !dialog.open;
    const {left, right} = previewing ? {left:0,right:0} : margins();
    x -= (left - right) / 2;
    if (previewing) y += 6;
    else if (die.clientWidth <= 710) y -= 20;
    panX = x + (panX - x) * next / zoom;
    panY = y + (panY - y) * next / zoom;
    zoom = next;
    requestDraw();
  }

  function drag(dx, dy, pan) {
    stopTransition();
    if (pan) {
      panX += dx;
      panY += dy;
    } else {
      angle -= dx * 0.008;
      tilt = Math.max(0, Math.min(1.49, tilt - dy * 0.008));
    }
    requestDraw();
  }

  canvas.oncontextmenu = event => event.preventDefault();
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  };
  canvas.onlostpointercapture = e => pointers.delete(e.pointerId);
  canvas.onpointermove = e => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    pointers.set(e.pointerId, e);
    const dx = e.clientX - old.clientX, dy = e.clientY - old.clientY;
    if (pointers.size === 1) {
      drag(dx, dy, e.shiftKey || e.buttons === 2);
    } else if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p !== e);
      const dist = p => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      magnify(dist(e) / Math.max(1, dist(old)),
        (old.offsetX + other.offsetX - canvas.clientWidth) / 2,
        (old.offsetY + other.offsetY - canvas.clientHeight) / 2);
      drag(dx / 2, dy / 2, true);
    }
  };
  canvas.addEventListener('wheel', e => {
    if ((zoom <= 0.5 && e.deltaY > 0) || (zoom >= maxZoom && e.deltaY < 0)) return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode ? 16 : 1);
    magnify(Math.exp(-delta * 0.002), e.offsetX - canvas.clientWidth / 2,
      e.offsetY - canvas.clientHeight / 2);
  }, { passive: false });
  canvas.onkeydown = e => {
    const arrows = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] };
    if (Object.hasOwn(arrows, e.key)) drag(...arrows[e.key], e.shiftKey);
    else if (e.key === '+' || e.key === '=') magnify(1.5);
    else if (e.key === '-') magnify(1 / 1.5);
    else if (e.key === 'Home') reset();
    else return;
    e.preventDefault();
  };

  function placeViewer() {
    if (dialog.open) dialog.close();
    if (die.parentElement !== hostEl) hostEl.append(die);
    requestDraw();
    button('expand').title = 'Expand viewer';
    button('expand').setAttribute('aria-label', 'Expand viewer');
  }

  button('reset').onclick = () => moveTo({
    ...(exploded && solo < 0 ? stackView : assembledView),
    zoom: 1, panX: 0, panY: 0
  });
  button('top').onclick = () => moveTo({angle: 0, tilt: 0, zoom: 1, panX: 0, panY: 0});
  button('in').onclick = () => magnify(1.5);
  button('out').onclick = () => magnify(1 / 1.5);
  button('expand').onclick = () => {
    if (dialog.open) return dialog.close();
    // Keep the document height stable while the viewer lives in the dialog.
    die.parentElement.style.minHeight = die.offsetHeight + 'px';
    dialog.append(die);
    dialog.showModal();
    button('expand').title = 'Close viewer';
    button('expand').setAttribute('aria-label', 'Close viewer');
    canvas.focus();
  };
  dialog.onclose = () => {
    const mainHost = document.querySelector(cfg.hostSelector);
    if (mainHost) mainHost.style.minHeight = '';
    placeViewer();
    button('expand').focus({ preventScroll: true });
  };
  window.addEventListener('hashchange', placeViewer);
  mode.onchange = () => {
    try { localStorage.setItem(storeKey('performance'), mode.checked ? 'on' : 'off'); } catch {}
    layout.clear();
    detail.removeAttribute('src');
    detail = new Image();
    requestDraw();
  };
  const observer = new ResizeObserver(requestDraw);
  function start() {
    preview.hidden = true;
    die.querySelectorAll(':scope > [hidden]:not(img)').forEach(el => el.hidden = false);
    updateSpacing();
    updateControls();
    placeViewer();
    observer.observe(canvas);
    reset();
  }
  if (preview.complete && preview.naturalWidth) start();
  else preview.onload = start;
  return () => {
    disposed = true;
    observer.disconnect();
    preview.onload = null;
    cancelAnimationFrame(frame);
    window.removeEventListener('hashchange', placeViewer);
    dialog.onclose = null;
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    hostEl.replaceChildren();
    hostEl.style.minHeight = '';
    layout.clear();
  };
  }

  // Keep one viewer mounted for the project currently in the workbench.
  let dispose, mounted;
  window.showDie = (project) => {
    if (mounted === project?.id) return;
    dispose?.();
    dispose = null;
    mounted = project?.id;
    if (!project) return;
    const host = document.querySelector('#gds');
    host.innerHTML=`
      <figure class="die" aria-label="Interactive 3D GDS viewer">
        <img alt="Die layout">
        <canvas hidden tabindex="0" aria-label="Die layout. Use arrow keys to rotate, Shift and arrows to pan, plus or minus to zoom, and Home to reset."></canvas>
        <figcaption>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1"/><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/></svg>
          <b class="die-name"></b> <span> / 3D GDS</span>
        </figcaption>
        <div class="die-settings" hidden>
          <label class="die-mode" title="Performance mode">
            <input type="checkbox" role="switch" aria-label="Performance mode" /> <span>Performance mode</span><span class="compact-mode">Fast</span>
          </label>
          <label class="die-brightness" title="Die brightness">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>
            <input type="range" min="30" max="140" value="85" aria-label="Brightness" />
            <span>85%</span>
          </label>
          <button type="button" class="theme-switch" aria-label="Dark mode" aria-pressed="false" title="Dark mode">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/></svg>
          </button>
        </div>
        <div class="die-tools" hidden>
          <button type="button" data-action="explode" aria-pressed="false" title="Separate the GDS layers">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></svg>
            <span>Explode</span>
          </button>
          <button type="button" data-action="top" aria-label="Top view" title="Top view">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11h18v10H3zM12 2v6m-3-3 3 3 3-3"/></svg>
          </button>
          <button type="button" data-action="reset" aria-label="Reset view" title="Reset view">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/></svg>
          </button>
          <button type="button" data-action="expand" aria-label="Expand viewer" title="Expand viewer">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg>
          </button>
        </div>
        <button class="die-picker" type="button" aria-expanded="false" aria-controls="layer-list" hidden>Layers</button>
        <nav class="die-layers" id="layer-list" aria-label="Layer visibility and isolation" hidden></nav>
        <div class="die-custom" hidden>
          <button type="button" data-action="customize" aria-expanded="false" aria-controls="die-options">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg>
            Customize
          </button>
          <section id="die-options" aria-label="Customize viewer" hidden>
            <div class="die-options-heading">Customize
              <button type="button" data-action="dismiss" aria-label="Close customization">×</button>
            </div>
            <fieldset class="die-palettes">
              <legend>Color scheme <span></span></legend>
              <div>
                <button type="button" value="original">Original</button>
                <button type="button" value="blue">Blue</button>
                <button type="button" value="red">Red</button>
                <button type="button" value="pink">Pink</button>
              </div>
            </fieldset>
            <label class="die-spacing">
              <span>Layer spacing <span>100%</span></span>
              <input type="range" min="10" max="300" step="5" value="100" aria-label="Layer spacing" />
            </label>
            <button type="button" data-action="defaults">Restore defaults</button>
          </section>
        </div>
        <div class="die-scale" hidden></div>
        <div class="die-help" hidden>
          <span>Drag to rotate · Scroll to zoom · Shift-drag to pan</span>
          <span>Drag to rotate · Pinch to zoom</span>
        </div>
        <div class="die-zoom" hidden>
          <button type="button" data-action="out" aria-label="Zoom out">−</button>
          <output aria-label="Zoom">1×</output>
          <button type="button" data-action="in" aria-label="Zoom in">+</button>
        </div>
      </figure>
    `;
    host.querySelector('.die-name').textContent = project.title;
    host.querySelector('img').src = project.preview;
    setTheme(document.documentElement.classList.contains('dark'));
    dispose = initDieViewer(project.id === 'aceputerv2' ? {
    hostSelector: '#gds',
    dialogSelector: '#expanded-die',
    storagePrefix: 'aceputerv2',
    width: 1440.32,
    height: 736.96,
    umPerUnit: 1,
    liteSrc: 'viewer/aceputerv2-lite.webp',
    detailSrc: 'viewer/aceputerv2.webp',
    } : {
      hostSelector: '#gds',
      dialogSelector: '#expanded-die',
      storagePrefix: 'aceputer',
      width: 1440,
      height: 658.7717,
      umPerUnit: 711.2 / 1440,
      liteSrc: 'viewer/aceputer/aceputer-lite.webp',
      detailSrc: 'viewer/aceputer/aceputer.webp',
      layoutConfig: {
        overview: window.aceputerOverviewMetal,
        unitScale: 1440 / 711200,
        tileFormat: 'u32',
        sourceSrc: 'viewer/aceputer/aceputer-layout.js',
        sourceVar: 'aceputerV1Layout',
        layersPath: 'viewer/aceputer/layers/',
        size: 72,
        columns: 20,
        rows: 10,
      },
    });
  };
})();




