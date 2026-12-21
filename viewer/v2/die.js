/*
 * Portfolio GDS v2 viewer controller adapter.
 * Adapted from Ace6Rings/gds-viewer (assets/die.js) at commit
 * 1cd2dbb0cfe430b3336bac31de549289d34a1424 (GPL-3.0).
 * Preserves window.showDie(project), #gds, #expanded-die, [data-action=reset],
 * portfolio-theme, per-project storage keys, and strict mount/dispose lifecycle.
 */
(() => {
  const MAX_OVERVIEW_DECODED_BYTES = 16 * 1024 * 1024;
  const MAX_COMPRESSED_TILE_BYTES = 16 * 1024 * 1024;

  function isPositiveFinite(n) {
    return typeof n === 'number' && Number.isFinite(n) && n > 0;
  }

  function validateManifestRuntime(m) {
    if (!m || m.schemaVersion !== 1) throw new Error('Unsupported manifest schemaVersion');
    if (!isPositiveFinite(m.width) || !isPositiveFinite(m.height) ||
        !isPositiveFinite(m.umPerUnit) || !isPositiveFinite(m.unit) ||
        !isPositiveFinite(m.tile)) {
      throw new Error('Invalid manifest dimensions');
    }
    if (!Number.isInteger(m.columns) || m.columns < 1 || !Number.isInteger(m.rows) || m.rows < 1) {
      throw new Error('Invalid manifest grid');
    }
    if (m.tileFormat !== 'rect-u32-v1' && m.tileFormat !== 'mesh-rect-u32-v1') {
      throw new Error('Unsupported tileFormat: ' + m.tileFormat);
    }
    if (!Array.isArray(m.layers) || !m.layers.length) {
      throw new Error('Manifest has no layers');
    }
    if (!m.tiles || typeof m.tiles.pathTemplate !== 'string' || !m.tiles.pathTemplate.includes('{index}')) {
      throw new Error('Invalid manifest tiles template');
    }
  }

  async function decompressDeflate(response, maxBytes, signal) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream unavailable');
    }
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_COMPRESSED_TILE_BYTES) {
      throw new Error('Compressed payload exceeds limit');
    }
    const compressedBytes = new Uint8Array(await response.arrayBuffer());
    if (signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    if (compressedBytes.byteLength > MAX_COMPRESSED_TILE_BYTES) {
      throw new Error('Compressed payload exceeds limit');
    }
    const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        }
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Decoded payload exceeds limit (' + total + ' > ' + maxBytes + ')');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged.buffer;
  }

  function decodeOverviewPayload(buffer, layerCount) {
    const view = new DataView(buffer);
    const layers = [];
    let pos = 0;
    for (let l = 0; l < layerCount; l++) {
      if (pos + 4 > buffer.byteLength) throw new Error('Truncated overview header at layer ' + l);
      const count = view.getUint32(pos, true);
      pos += 4;
      const bytes = count * 16;
      if (count > 0x03ffffff || pos + bytes > buffer.byteLength) {
        throw new Error('Invalid overview rect count at layer ' + l);
      }
      const rects = new Uint32Array(count * 4);
      for (let i = 0; i < count * 4; i++) rects[i] = view.getUint32(pos + i * 4, true);
      pos += bytes;
      layers.push(rects);
    }
    if (pos !== buffer.byteLength) {
      throw new Error('Overview length mismatch: ' + pos + ' !== ' + buffer.byteLength);
    }
    return layers;
  }

  function createAssetProvider(manifest, manifestUrl) {
    const registry = window.gdsV2Registry;
    const resolve = rel => registry.resolveAssetUrl(rel, manifestUrl);
    return {
      canDecompress: () => typeof DecompressionStream !== 'undefined',
      resolveImageUrl: key => resolve(manifest.images[key]),
      resolveMaskUrl: layer => (layer.maskPath ? resolve(layer.maskPath) : null),
      async loadOverview(signal) {
        const url = resolve(manifest.overview);
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error('Overview HTTP ' + res.status);
        const buffer = await decompressDeflate(res, MAX_OVERVIEW_DECODED_BYTES, signal);
        return decodeOverviewPayload(buffer, manifest.layers.length);
      },
      async loadTile(index, { signal, maxDecodedBytes }) {
        const rel = manifest.tiles.pathTemplate.replace('{index}', String(index));
        const url = resolve(rel);
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error('Tile ' + index + ' HTTP ' + res.status);
        return decompressDeflate(res, maxDecodedBytes, signal);
      },
    };
  }

  function initDieViewerV2(cfg) {
    const hostEl = document.querySelector(cfg.hostSelector);
    const die = hostEl?.querySelector('.die');
    if (!die) return null;
    const canvas = die.querySelector('canvas');
    const ctx = canvas?.getContext('2d');
    if (!ctx) return null;

    const preview = die.querySelector('img');
    const statusBar = die.querySelector('.die-status');
    const mode = die.querySelector('.die-mode input');
    const brightness = die.querySelector('.die-brightness input');
    const dialog = document.querySelector(cfg.dialogSelector);
    const scaleBar = die.querySelector('.die-scale');
    const explode = die.querySelector('[data-action="explode"]');
    const list = die.querySelector('.die-layers');
    const picker = die.querySelector('.die-picker');
    const customize = die.querySelector('[data-action="customize"]');
    const options = die.querySelector('.die-options, #die-options');
    const spacingControl = options.querySelector('.die-spacing input');
    const palettes = options.querySelectorAll('.die-palettes button');
    const button = action => die.querySelector('[data-action="' + action + '"]');
    const zoomOutput = die.querySelector('output');
    const outButton = button('out');
    const inButton = button('in');

    const { manifest, assetProvider } = cfg;
    const storeKey = name => cfg.storagePrefix + '-' + name;
    const width = manifest.width;
    const height = manifest.height;
    const thickness = 40;
    const umPerUnit = manifest.umPerUnit;
    const corners = [[0, 0], [width, 0], [width, height], [0, height]];
    const stackView = { angle: .465, tilt: .996 };
    const assembledView = { angle: .245, tilt: .76 };
    const maxZoom = 48;
    const lightX = 0, lightY = 0;

    const listenerAbort = new AbortController();
    const lSig = listenerAbort.signal;
    const pointers = new Map();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let firstFramePainted = false;
    let degradedReason = '';
    let frame = 0;
    let angle, tilt, fitAngle, fitTilt, zoom, panX, panY;
    let exploded = true, gap = 1, solo = -1, transition = null, zoomGoal = null;
    let savedView = { ...assembledView, zoom: 1, panX: 0, panY: 0 };
    let spacePan = false, lastTap = null, lastTouchZoom = 0;
    let detail = new Image();
    let canvasRect = { left: 0, top: 0, width: 0, height: 0 };
    let lastScaleLen = '', lastScaleText = '', lastZoomText = '', lastListOpacity = '';
    let lastOutDisabled = null, lastInDisabled = null, lastOverhead = null;
    let drawCount = 0;
    let errorCount = 0;

    function setStatus(message, showRetry = false) {
      if (!statusBar) return;
      if (!message) {
        statusBar.hidden = true;
        statusBar.replaceChildren();
        return;
      }
      statusBar.replaceChildren();
      const span = document.createElement('span');
      span.textContent = message;
      statusBar.append(span);
      if (showRetry && typeof cfg.onRetry === 'function') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.textContent = 'Retry';
        retryBtn.onclick = () => cfg.onRetry();
        statusBar.append(retryBtn);
      }
      statusBar.hidden = false;
    }

    function safeGetStorage(key) {
      try { return localStorage.getItem(key); } catch { return null; }
    }
    function safeSetStorage(key, val) {
      try { localStorage.setItem(key, val); } catch {}
    }

    function updateBrightness() {
      const level = brightness.value + '%';
      canvas.style.setProperty('--brightness', level);
      brightness.nextElementSibling.textContent = level;
      brightness.setAttribute('aria-valuetext', level);
    }
    if (brightness) {
      const savedB = Number(safeGetStorage(storeKey('brightness')));
      if (Number.isFinite(savedB) && savedB >= 30 && savedB <= 140) {
        brightness.value = String(savedB);
      }
      brightness.oninput = updateBrightness;
      brightness.onchange = () => safeSetStorage(storeKey('brightness'), brightness.value);
      updateBrightness();
    }

    // Build a fresh owned model instance for this mount (never shared or mutated globally).
    const model = {
      width: manifest.width,
      height: manifest.height,
      umPerUnit: manifest.umPerUnit,
      unit: manifest.unit,
      tile: manifest.tile,
      columns: manifest.columns,
      rows: manifest.rows,
      tileFormat: manifest.tileFormat,
      maxDecodedBytes: manifest.tiles.maxDecodedBytes,
      nonempty: manifest.tiles.nonempty.slice(),
      local: false,
      viewport: false,
      streamed: true,
      progressive: false,
      layers: manifest.layers.map(l => ({ ...l })),
      overview: cfg.overview,
    };

    const layout = createLayoutRendererV2(requestDraw, model, assetProvider, {
      onContextLost: () => {
        degradedReason = 'Software 3D fallback active';
        setStatus(degradedReason);
      },
      onTileError: () => {
        errorCount++;
        if (!degradedReason) {
          degradedReason = 'High-detail tile unavailable · showing overview';
          setStatus(degradedReason);
        }
      },
      onMaskError: () => {
        errorCount++;
        if (!degradedReason) {
          degradedReason = 'Layer mask unavailable · showing geometry';
          setStatus(degradedReason);
        }
      },
    });

    if (mode) mode.checked = safeGetStorage(storeKey('performance')) === 'on';

    function smooth(value) {
      const t = Math.min(1, Math.max(0, value));
      return t * t * (3 - 2 * t);
    }

    function requestDraw() {
      if (disposed || frame) return;
      if (document.body.classList.contains('editor') && !dialog?.open) return;
      frame = requestAnimationFrame(draw);
    }

    function setPalette(name) {
      const valid = Object.prototype.hasOwnProperty.call(layout.finishes, name) ? name : 'original';
      die.dataset.palette = valid;
      layout.setFinish(valid);
      for (const b of list.querySelectorAll('button')) {
        const layer = layout.layers[b.value];
        if (layer) b.style.setProperty('--metal', layer.color);
      }
      for (const preset of palettes) {
        preset.setAttribute('aria-pressed', preset.value === valid);
        if (preset.value === valid) options.querySelector('legend span').textContent = preset.textContent;
      }
    }

    function updateSpacing() {
      const percent = spacingControl.value + '%';
      spacingControl.previousElementSibling.lastElementChild.textContent = percent;
      spacingControl.setAttribute('aria-valuetext', percent);
      requestDraw();
    }

    function saveOptions() {
      safeSetStorage(storeKey('palette'), die.dataset.palette);
      safeSetStorage(storeKey('spacing'), spacingControl.value);
    }

    const savedPalette = safeGetStorage(storeKey('palette'));
    const savedSpacing = Number(safeGetStorage(storeKey('spacing')));
    if (Number.isFinite(savedSpacing) && savedSpacing >= 10 && savedSpacing <= 300) {
      spacingControl.value = String(savedSpacing);
    }
    setPalette([...palettes].some(p => p.value === savedPalette) ? savedPalette : 'original');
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
      if (open) button('dismiss').focus({ preventScroll: true });
      else customize.focus({ preventScroll: true });
      requestDraw();
    }
    customize.onclick = () => showOptions(true);
    button('dismiss').onclick = () => showOptions(false);

    function togglePicker(open) {
      if (open && !options.hidden) showOptions(false);
      list.classList.toggle('open', open);
      picker.setAttribute('aria-expanded', open);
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
    }, { signal: lSig });
    die.addEventListener('pointerdown', e => {
      if (!list.contains(e.target) && !picker.contains(e.target)) togglePicker(false);
    }, { signal: lSig });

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

    for (let i = layout.layers.length - 1; i >= -1; i--) {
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
        check.setAttribute('aria-label', 'Include ' + layer.name);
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
        b.style.setProperty('--metal', layer.color);
        b.title = 'Isolate ' + layer.name + ' (GDS ' + layer.pair + ')';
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
      moveTo(exploded ? { ...stackView, zoom: 1, panX: 0, panY: 0 } : savedView);
      updateControls();
    };

    function moveTo(to) {
      zoomGoal = null;
      const delta = angle - to.angle;
      const fitDelta = fitAngle - to.angle;
      transition = {
        start: performance.now(),
        from: {
          angle: to.angle + Math.atan2(Math.sin(delta), Math.cos(delta)),
          tilt,
          fitAngle: to.angle + Math.atan2(Math.sin(fitDelta), Math.cos(fitDelta)),
          fitTilt,
          zoom, panX, panY, gap,
        },
        to: { ...to, fitAngle: to.angle, fitTilt: to.tilt, gap: exploded && solo < 0 ? 1 : 0 },
      };
      requestDraw();
    }

    function animate() {
      if (zoomGoal) {
        const now = performance.now();
        const dt = Math.min(50, Math.max(0, now - zoomGoal.time));
        const t = 1 - Math.exp(-dt / 52);
        zoomGoal.time = now;
        const delta = Math.log(zoomGoal.zoom / zoom);
        const next = Math.abs(delta) < .0015 ? zoomGoal.zoom : zoom * Math.exp(delta * t);
        const span = zoomGoal.zoom - zoom;
        const ratio = span ? Math.max(0, Math.min(1, (next - zoom) / span)) : 1;
        panX += (zoomGoal.x - panX) * ratio;
        panY += (zoomGoal.y - panY) * ratio;
        zoom = next;
        if (next === zoomGoal.zoom) zoomGoal = null;
        else requestDraw();
      }
      if (!transition) return;
      const { start, from, to } = transition;
      const t = reducedMotion.matches ? 1 : smooth((performance.now() - start) / 800);
      const mix = name => t === 1 ? to[name] : from[name] + (to[name] - from[name]) * t;
      angle = mix('angle');
      tilt = mix('tilt');
      fitAngle = mix('fitAngle');
      fitTilt = mix('fitTilt');
      zoom = from.zoom * Math.pow(to.zoom / from.zoom, t);
      panX = zoom * ((1 - t) * from.panX / from.zoom + t * to.panX / to.zoom);
      panY = zoom * ((1 - t) * from.panY / from.zoom + t * to.panY / to.zoom);
      gap = mix('gap');
      if (t === 1) transition = null;
      else requestDraw();
    }

    function stopTransition() {
      if (!transition) return;
      ({ angle, tilt, fitAngle, fitTilt, zoom, panX, panY, gap } = transition.to);
      transition = null;
    }

    function reset(top = false) {
      zoomGoal = null;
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
      const lite = mode.checked;
      ctx.save();
      ctx.beginPath();
      for (const [x, y] of top) ctx.lineTo(x, y + drop);
      ctx.closePath();
      ctx.fillStyle = '#121819';
      if (!zoomGoal) {
        const spread = Math.min(30, 42 * scale) * dpr;
        ctx.shadowColor = 'rgba(16, 25, 33, .37)';
        ctx.shadowBlur = lite ? 6 : spread;
        ctx.shadowOffsetY = spread * 0.56;
        ctx.shadowOffsetX = -spread * 0.3;
        ctx.fill();
        if (!lite) {
          ctx.shadowBlur = spread * 0.24;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = spread * 0.08;
          ctx.shadowColor = 'rgba(12, 21, 29, .52)';
          ctx.fill();
        }
      } else {
        ctx.fill();
      }
      ctx.restore();

      for (let i = 0; i < 4; ++i) {
        const [x, y] = top[i], [nx, ny] = top[(i + 1) % 4];
        if (nx >= x || drop < 0.01) continue;
        const length = i % 2 ? height : width;
        const normalX = (ny - y) / (length * scale * Math.cos(tilt));
        const normalY = (x - nx) / (length * scale);
        const brightnessVal = Math.max(0, normalY * 0.65 - normalX * 0.76);
        ctx.save();
        ctx.transform(nx - x, ny - y, 0, drop + 0.45, x, y - 0.45);
        ctx.fillStyle = '#080b10';
        ctx.fillRect(0, 0, 1, 1);
        ctx.globalAlpha = 0.35 + 0.65 * brightnessVal;
        ctx.drawImage(edge, 0, 0, Math.min(edge.width, length * 2), edge.height, 0, 0, 1, 1);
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
        if (!lite) {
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

    function reflectLight(scale, strength = 1, targetCtx = ctx) {
      strength *= 0.84 - 0.55 * smooth((scale - 0.75) / 4);
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(0, 0, width, height);
      targetCtx.clip();
      targetCtx.translate(width / 2, height / 2);
      targetCtx.rotate(-angle);
      const radius = Math.hypot(width, height) / 2;
      function coat(blendMode, gradient, opacity = 1) {
        targetCtx.globalCompositeOperation = blendMode;
        targetCtx.globalAlpha = opacity * strength;
        targetCtx.fillStyle = gradient;
        targetCtx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
      }

      const shift = 185 * Math.sin(2 * angle) + 230 * (tilt - 0.76) + lightX * 210;
      const film = targetCtx.createLinearGradient(-780 + shift, -170, 780 + shift, 170);
      strength *= layout.finish.reflectionStrength ?? 1;
      [0, .25, .48, .75, 1].forEach((stop, i) => film.addColorStop(stop, layout.finish.reflection[i]));
      coat('soft-light', film, 0.67);
      coat('screen', film, 0.07 + 0.24 * (1 - Math.cos(tilt)) ** 4);

      const beam = 330 + lightX * 410 + lightY * 140 + 680 * (0.76 - tilt);
      const key = targetCtx.createLinearGradient(beam - 440, -85, beam + 440, 85);
      key.addColorStop(0, '#beaaff00');
      key.addColorStop(0.25, '#dac9fc40');
      key.addColorStop(0.45, '#fff9e985');
      key.addColorStop(0.54, '#fffdfcab');
      key.addColorStop(0.68, '#ffdfeb49');
      key.addColorStop(1, '#cea3db00');
      coat(mode.checked ? 'screen' : 'color-dodge', key, mode.checked ? 0.43 : 0.54);
      if (!mode.checked) {
        coat('screen', key, 0.28);
        const fill = targetCtx.createLinearGradient(-260, -490 + shift, 180, 440 + shift);
        fill.addColorStop(0, '#edbb7a30');
        fill.addColorStop(.24, '#b5f5d456');
        fill.addColorStop(.44, '#16323944');
        fill.addColorStop(.62, '#bbe7ff44');
        fill.addColorStop(.83, '#25313a3d');
        fill.addColorStop(1, '#facc9552');
        coat('overlay', fill, 0.88);
        const strip = targetCtx.createLinearGradient(-640 + shift, -120, -420 + shift, 120);
        strip.addColorStop(0, '#f8ffdf00');
        strip.addColorStop(0.5, '#efffcd5c');
        strip.addColorStop(1, '#c2f6fc00');
        coat('color-dodge', strip, 0.66);
      }
      targetCtx.restore();

      const rim = targetCtx.createLinearGradient(0, 0, width, height);
      rim.addColorStop(0, '#eeecca8c');
      rim.addColorStop(0.36, '#eaffffec');
      rim.addColorStop(0.6, '#ceccec65');
      rim.addColorStop(1, '#ffffe3ca');
      targetCtx.strokeStyle = rim;
      targetCtx.lineWidth = Math.max(0.32, 0.9 / scale);
      targetCtx.strokeRect(0, 0, width, height);
    }

    function separation() {
      return smooth(tilt / .48) * smooth(gap);
    }

    function margins() {
      if (die.clientWidth <= 710) {
        const reserve = !options.hidden && (die.clientHeight < 540 || die.clientWidth > 430);
        return { left: 0, right: reserve ? 196 : 32 };
      }
      const side = solo >= 0 ? 1 : separation();
      return { left: 157 * side, right: options.hidden ? 74 * side : 226 };
    }

    const composite = document.createElement('canvas');
    const axes = document.querySelectorAll('#axes g');
    function orientAxes(c, s, t, u) {
      const directions = [[c, s * t], [s, -c * t], [0, -u]];
      axes.forEach((axis, i) => {
        const [x, y] = directions[i];
        axis.firstElementChild.setAttribute('x2', x * 24);
        axis.firstElementChild.setAttribute('y2', y * 24);
        axis.lastElementChild.setAttribute('x', x * 32);
        axis.lastElementChild.setAttribute('y', y * 32);
        axis.style.opacity = Math.min(1, Math.hypot(x, y) * 2);
      });
    }

    function revealInteractive() {
      if (firstFramePainted) return;
      firstFramePainted = true;
      canvas.hidden = false;
      preview.hidden = true;
      die.querySelectorAll(':scope > [hidden]:not(img):not(.die-status)').forEach(el => {
        el.hidden = false;
      });
      die.dataset.ready = 'true';
      cfg.onReady?.();
    }

    function draw() {
      frame = 0;
      if (disposed) return;
      if (document.body.classList.contains('editor') && !dialog?.open) return;
      const w = canvasRect.width || canvas.clientWidth;
      const h = canvasRect.height || canvas.clientHeight;
      if (!w || !h) return;
      animate();
      const dpr = mode.checked ? 1 : Math.max(1, Math.min(2,
        Math.max(1.5, window.devicePixelRatio || 1), Math.sqrt(3600000 / (w * h))));
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const c = Math.cos(angle), s = Math.sin(angle);
      const t = Math.cos(tilt), u = Math.sin(tilt);
      const amount = separation();
      const overhead = solo < 0 && amount < .01;
      if (overhead !== lastOverhead) die.classList.toggle('overhead', lastOverhead = overhead);
      const nextListOpacity = String(solo < 0 && w > 710 && !picker.offsetWidth ? amount : 1);
      if (nextListOpacity !== lastListOpacity) {
        list.style.opacity = lastListOpacity = nextListOpacity;
      }
      const spacing = gap * smooth(tilt / .48) * 150 * spacingControl.valueAsNumber / 100;
      const stack = [];
      let base = 0;
      layout.layers.forEach((layer, i) => {
        if (solo < 0 ? layer.visible : solo === i) {
          stack.push({ layer, z: solo >= 0 ? 0 : base + (stack.length + 1) * spacing });
        }
        base += layer.thickness;
      });
      const depth = solo < 0 ? thickness : 0;
      const topZ = solo >= 0 ? 1.05 : base + stack.length * spacing;
      const fc = Math.cos(fitAngle), fs = Math.sin(fitAngle);
      const ft = Math.cos(fitTilt), fu = Math.sin(fitTilt);
      const boxW = Math.abs(fc) * width + Math.abs(fs) * height;
      const boxH = (Math.abs(fs) * width + Math.abs(fc) * height) * ft + (depth + topZ) * fu;
      const previewing = document.body.classList.contains('manager') && !dialog.open;
      if (previewing) orientAxes(c, s, t, u);
      const { left, right } = previewing ? { left: 0, right: 0 } : margins();
      const narrow = die.clientWidth <= 710;
      const space = w - left - right;
      const fit = Math.min(space * (previewing ? .89 : .94) / boxW, (h - (previewing ? 66 : narrow ? 148 : 116)) / boxH);
      const scale = zoom * Math.max(0.01, Math.min(fit, space * 0.85 / width));
      const ox = (w + left - right) / 2 + panX;
      const oy = h / 2 + panY + (topZ - depth) * u * scale / 2 + (previewing ? -6 : narrow ? 20 : 0);
      const x0 = ox - scale * (c * width - s * height) / 2;
      const y0 = oy - scale * t * (s * width + c * height) / 2;

      if (solo < 0) {
        const drop = depth * u * scale;
        const top = corners.map(([x, y]) => [
          x0 + scale * (c * x - s * y), y0 + scale * t * (s * x + c * y),
        ]);
        const pad = Math.min(30, 42 * scale) * 1.6 + 16;
        const cross0 = (top[1][0] - top[0][0]) * (top[2][1] - top[1][1]) - (top[1][1] - top[0][1]) * (top[2][0] - top[1][0]);
        const sign = cross0 >= 0 ? 1 : -1;
        let edgesOffscreen = cross0 !== 0;
        if (edgesOffscreen) {
          const viewCorners = [[-pad, -pad], [w + pad, -pad], [w + pad, h + pad], [-pad, h + pad]];
          for (let ci = 0; ci < 4 && edgesOffscreen; ci++) {
            const px = viewCorners[ci][0], py = viewCorners[ci][1];
            for (let i = 0; i < 4; i++) {
              const ax = top[i][0], ay = top[i][1];
              const bx = top[(i + 1) & 3][0], by = top[(i + 1) & 3][1];
              const ex = bx - ax, ey = by - ay;
              const len = Math.hypot(ex, ey);
              if (!len || sign * (ex * (py - ay) - ey * (px - ax)) / len < 0) {
                edgesOffscreen = false;
                break;
              }
            }
          }
        }
        if (!edgesOffscreen) drawWalls(top, drop, scale, dpr);
      }

      const density = scale * dpr;
      const defaultStack = solo < 0 && layout.layers.every(l => l.visible === (l.defaultVisible ?? (l.role !== 'via')));
      const view = {
        w: pw, h: ph, x: x0 * dpr, y: y0 * dpr, scale: density, cssScale: scale, width, height,
        occlusion: spacing ? 1 : 0, c, s, t, u, stack, gap: spacing, solo, zoom, defaultStack,
        lightX, lightY, lite: mode.checked, zooming: !!zoomGoal,
      };
      function paintBase(target) {
        if (!detail.src && density > 1.1) {
          detail.onload = requestDraw;
          detail.onerror = () => { errorCount++; };
          detail.src = assetProvider.resolveImageUrl(mode.checked ? 'lite' : 'detail');
        }
        const surface = (detail.complete && detail.naturalWidth) ? detail : (preview.complete && preview.naturalWidth ? preview : null);
        if (surface) target.drawImage(surface, 0, 0, width, height);
      }
      if (solo >= 0 || amount > 0) layout.draw(ctx, view, null, reflectLight);
      if (solo < 0 && amount < 1) {
        const blending = amount > 0;
        if (blending && (composite.width !== pw || composite.height !== ph)) {
          composite.width = pw;
          composite.height = ph;
        }
        const target = blending ? composite.getContext('2d') : ctx;
        const flat = blending ? {
          ...view, gap: 0, occlusion: 0,
          y: view.y - (topZ - base) * u * density,
          stack: stack.map(({ layer, z }, i) => ({ layer, z: z - (i + 1) * spacing })),
        } : view;
        if (blending) target.clearRect(0, 0, pw, ph);
        layout.draw(target, flat, () => paintBase(target), reflectLight);
        view.meshReady = flat.meshReady;
        view.degraded = flat.degraded;
        target.save();
        target.setTransform(density * c, density * s * t, -density * s, density * c * t, flat.x, flat.y - base * u * density);
        reflectLight(scale, 1, target);
        target.restore();
        if (blending) {
          ctx.save();
          ctx.resetTransform();
          ctx.globalAlpha = 1 - amount;
          ctx.drawImage(composite, 0, 0);
          ctx.restore();
        }
      }

      canvas.toggleAttribute('data-mesh', !!view.meshReady);
      canvas.toggleAttribute('data-degraded', !!view.degraded);
      drawCount++;
      revealInteractive();

      const physicalScale = scale / umPerUnit;
      const decade = 10 ** Math.floor(Math.log10(82 / physicalScale));
      const length = [5, 2, 1].find(n => n * decade * physicalScale <= 82.001) * decade;
      const scaleLen = (length * physicalScale).toFixed(1) + 'px';
      if (scaleLen !== lastScaleLen) scaleBar.style.setProperty('--length', lastScaleLen = scaleLen);
      const scaleText = Number(length.toPrecision(3)) + ' \u00b5m';
      if (scaleText !== lastScaleText) scaleBar.textContent = lastScaleText = scaleText;
      const zoomText = +zoom.toFixed(1) + '×';
      if (zoomText !== lastZoomText) zoomOutput.value = lastZoomText = zoomText;
      const outDisabled = zoom <= 0.5;
      if (outDisabled !== lastOutDisabled) outButton.disabled = lastOutDisabled = outDisabled;
      const inDisabled = zoom >= maxZoom;
      if (inDisabled !== lastInDisabled) inButton.disabled = lastInDisabled = inDisabled;
    }

    function magnify(factor, x = 0, y = 0) {
      stopTransition();
      const goal = zoomGoal || { zoom, x: panX, y: panY, time: performance.now() - 12 };
      const next = Math.max(0.5, Math.min(maxZoom, goal.zoom * factor));
      const previewing = document.body.classList.contains('manager') && !dialog.open;
      const { left, right } = previewing ? { left: 0, right: 0 } : margins();
      x -= (left - right) / 2;
      if (previewing) y += 6;
      else if (die.clientWidth <= 710) y -= 20;
      goal.x = x + (goal.x - x) * next / goal.zoom;
      goal.y = y + (goal.y - y) * next / goal.zoom;
      goal.zoom = next;
      if (reducedMotion.matches || pointers.size >= 2 || next === zoom) {
        zoomGoal = null;
        zoom = next; panX = goal.x; panY = goal.y;
      } else {
        zoomGoal = goal;
      }
      requestDraw();
    }

    function drag(dx, dy, pan) {
      zoomGoal = null;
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

    function zoomAtPoint(clientX, clientY) {
      const cw = canvasRect.width || canvas.clientWidth;
      const ch = canvasRect.height || canvas.clientHeight;
      if (zoom >= maxZoom * 0.75) {
        moveTo({ angle, tilt, zoom: 1, panX: 0, panY: 0 });
      } else {
        magnify(2.2, clientX - canvasRect.left - cw / 2, clientY - canvasRect.top - ch / 2);
      }
    }

    document.addEventListener('keydown', e => {
      if (e.code === 'Space' && document.activeElement === canvas) {
        spacePan = true;
        canvas.style.cursor = 'grab';
        e.preventDefault();
      }
    }, { signal: lSig });
    document.addEventListener('keyup', e => {
      if (e.code === 'Space') {
        spacePan = false;
        canvas.style.cursor = '';
      }
    }, { signal: lSig });
    window.addEventListener('blur', () => {
      spacePan = false;
      pointers.clear();
      canvas.style.cursor = '';
    }, { signal: lSig });

    canvas.oncontextmenu = event => event.preventDefault();
    canvas.ondblclick = e => {
      if (performance.now() - lastTouchZoom < 500) return;
      canvasRect = canvas.getBoundingClientRect();
      zoomAtPoint(e.clientX, e.clientY);
    };
    canvas.onpointerdown = e => {
      canvasRect = canvas.getBoundingClientRect();
      if (document.activeElement !== canvas) canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
      if (e.pointerType === 'touch' && pointers.size === 1) {
        const now = performance.now();
        if (lastTap && now - lastTap.time < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 28) {
          lastTap = null;
          lastTouchZoom = now;
          zoomAtPoint(e.clientX, e.clientY);
        } else {
          lastTap = { time: now, x: e.clientX, y: e.clientY };
        }
      } else if (pointers.size > 1) {
        lastTap = null;
      }
    };
    const endPointer = e => pointers.delete(e.pointerId);
    canvas.onpointerup = endPointer;
    canvas.onpointercancel = endPointer;
    canvas.onlostpointercapture = endPointer;
    canvas.onpointermove = e => {
      const old = pointers.get(e.pointerId);
      if (!old) return;
      pointers.set(e.pointerId, e);
      const dx = e.clientX - old.clientX, dy = e.clientY - old.clientY;
      if (lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) > 12) lastTap = null;
      if (pointers.size === 1) {
        drag(dx, dy, e.shiftKey || spacePan || e.buttons === 2 || e.buttons === 4);
      } else if (pointers.size === 2) {
        const other = [...pointers.values()].find(p => p !== e);
        const dist = p => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
        const cw = canvasRect.width || canvas.clientWidth;
        const ch = canvasRect.height || canvas.clientHeight;
        magnify(dist(e) / Math.max(1, dist(old)),
          (old.clientX + other.clientX) / 2 - canvasRect.left - cw / 2,
          (old.clientY + other.clientY) / 2 - canvasRect.top - ch / 2);
        drag(dx / 2, dy / 2, true);
      }
    };
    canvas.addEventListener('wheel', e => {
      const targetZoom = zoomGoal ? zoomGoal.zoom : zoom;
      if ((targetZoom <= 0.5 && zoom <= 0.5 && e.deltaY > 0) ||
          (targetZoom >= maxZoom && zoom >= maxZoom && e.deltaY < 0)) return;
      e.preventDefault();
      canvasRect = canvas.getBoundingClientRect();
      const ch = canvasRect.height || canvas.clientHeight;
      const cw = canvasRect.width || canvas.clientWidth;
      const modeScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? ch : 1;
      const delta = e.deltaY * modeScale;
      const sensitivity = e.ctrlKey ? 0.01 : 0.002;
      magnify(Math.exp(-delta * sensitivity),
        e.clientX - canvasRect.left - cw / 2,
        e.clientY - canvasRect.top - ch / 2);
    }, { passive: false, signal: lSig });
    canvas.onkeydown = e => {
      const arrows = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] };
      const k = e.key.toLowerCase();
      if (Object.hasOwn(arrows, e.key)) drag(...arrows[e.key], e.shiftKey);
      else if (e.key === '+' || e.key === '=') magnify(1.5);
      else if (e.key === '-') magnify(1 / 1.5);
      else if (e.key === 'Home' || k === 'r') moveTo({ ...(exploded && solo < 0 ? stackView : assembledView), zoom: 1, panX: 0, panY: 0 });
      else if (k === 'e') explode.click();
      else if (k === 't') button('top').click();
      else return;
      e.preventDefault();
    };

    function placeViewer() {
      if (disposed) return;
      if (dialog.open) dialog.close();
      if (die.parentElement !== hostEl) hostEl.append(die);
      canvasRect = canvas.getBoundingClientRect();
      button('expand').title = 'Expand viewer';
      button('expand').setAttribute('aria-label', 'Expand viewer');
      requestDraw();
    }

    button('reset').onclick = () => moveTo({
      ...(exploded && solo < 0 ? stackView : assembledView),
      zoom: 1, panX: 0, panY: 0,
    });
    button('top').onclick = () => moveTo({ angle: 0, tilt: 0, zoom: 1, panX: 0, panY: 0 });
    button('in').onclick = () => magnify(1.5);
    button('out').onclick = () => magnify(1 / 1.5);

    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement === die;
      die.classList.toggle('full', full);
      const label = full ? 'Close viewer' : 'Expand viewer';
      button('expand').title = label;
      button('expand').setAttribute('aria-label', label);
      canvasRect = canvas.getBoundingClientRect();
      requestDraw();
    }, { signal: lSig });

    button('expand').onclick = async () => {
      if (document.fullscreenElement === die) return document.exitFullscreen();
      if (dialog.open) return dialog.close();
      die.parentElement.style.minHeight = die.offsetHeight + 'px';
      dialog.append(die);
      dialog.showModal();
      canvasRect = canvas.getBoundingClientRect();
      button('expand').title = 'Close viewer';
      button('expand').setAttribute('aria-label', 'Close viewer');
      canvas.focus();
      requestDraw();
    };
    dialog.onclose = () => {
      const mainHost = document.querySelector(cfg.hostSelector);
      if (mainHost) mainHost.style.minHeight = '';
      placeViewer();
      button('expand').focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', placeViewer, { signal: lSig });

    mode.onchange = () => {
      safeSetStorage(storeKey('performance'), mode.checked ? 'on' : 'off');
      layout.clear();
      detail.onload = null;
      detail.onerror = null;
      detail.removeAttribute('src');
      detail = new Image();
      degradedReason = '';
      setStatus('');
      requestDraw();
    };

    const observer = new ResizeObserver(() => {
      if (disposed) return;
      canvasRect = canvas.getBoundingClientRect();
      requestDraw();
    });

    function start() {
      if (disposed) return;
      canvas.hidden = false;
      updateSpacing();
      updateControls();
      placeViewer();
      observer.observe(canvas);
      reset();
      if (typeof DecompressionStream === 'undefined') {
        degradedReason = 'Overview only (browser lacks deflate stream)';
        setStatus(degradedReason);
      }
    }
    start();

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      listenerAbort.abort();
      observer.disconnect();
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      pointers.clear();
      if (document.fullscreenElement === die) {
        document.exitFullscreen?.().catch(() => {});
      }
      dialog.onclose = null;
      if (dialog.open) dialog.close();
      dialog.replaceChildren();
      hostEl.replaceChildren();
      hostEl.style.minHeight = '';
      detail.onload = null;
      detail.onerror = null;
      edge.width = 0; edge.height = 0;
      composite.width = 0; composite.height = 0;
      layout.dispose();
    };

    dispose.getStats = () => ({
      engine: 'v2',
      projectId: manifest.projectId,
      firstFramePainted,
      drawCount,
      errorCount,
      degradedReason,
      zoom,
      exploded,
      solo,
      layout: layout.getStats(),
    });

    return dispose;
  }

  function renderViewerMarkup(project) {
    return `
      <figure class="die" aria-label="Interactive 3D GDS viewer">
        <img alt="Die layout">
        <canvas hidden tabindex="0" aria-label="Die layout. Use arrow keys to rotate, Shift and arrows to pan, plus or minus to zoom, E to explode or assemble, T for top view, and Home or R to reset."></canvas>
        <figcaption>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1"/><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/></svg>
          <b class="die-name"></b> <span> / 3D GDS</span>
        </figcaption>
        <div class="die-status" role="status" aria-live="polite" hidden></div>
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
  }

  let dispose = null;
  let mounted = null;
  let mountGen = 0;
  let mountAbort = null;
  let lastError = null;
  let previewTimestamp = 0;
  let readyTimestamp = 0;

  window.showDie = (project) => {
    const host = document.querySelector('#gds');
    if (!host) return;
    if (!project || !project.id) {
      mountGen++;
      mountAbort?.abort();
      mountAbort = null;
      dispose?.();
      dispose = null;
      mounted = null;
      host.replaceChildren();
      return;
    }
    const entry = window.gdsV2Registry?.getEntry(project.id);
    if (!entry) {
      // Unknown project: clear viewer cleanly, never fall back to a different chip.
      mountGen++;
      mountAbort?.abort();
      mountAbort = null;
      dispose?.();
      dispose = null;
      mounted = null;
      host.replaceChildren();
      return;
    }
    if (mounted === project.id) return;

    const myGen = ++mountGen;
    mountAbort?.abort();
    const ac = new AbortController();
    mountAbort = ac;
    dispose?.();
    dispose = null;
    mounted = project.id;
    lastError = null;
    previewTimestamp = performance.now();
    readyTimestamp = 0;

    // Immediately show preview figure so first paint never blocks on manifest/overview.
    host.innerHTML = renderViewerMarkup(project);
    const dieName = host.querySelector('.die-name');
    if (dieName) dieName.textContent = project.title;
    const previewImg = host.querySelector('img');
    if (previewImg) {
      previewImg.onerror = () => { lastError = 'Preview image failed to load'; };
      previewImg.src = project.preview;
    }
    if (typeof setTheme === 'function') {
      setTheme(document.documentElement.classList.contains('dark'));
    }

    const showLoadError = (msg) => {
      if (myGen !== mountGen) return;
      lastError = msg;
      const bar = host.querySelector('.die-status');
      if (!bar) return;
      bar.replaceChildren();
      const span = document.createElement('span');
      span.textContent = msg;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.onclick = () => {
        mounted = null;
        window.showDie(project);
      };
      bar.append(span, retry);
      bar.hidden = false;
    };

    const manifestUrl = window.gdsV2Registry.resolveManifestUrl(project.id);
    fetch(manifestUrl, { signal: ac.signal })
      .then(res => {
        if (!res.ok) throw new Error('Manifest HTTP ' + res.status);
        return res.json();
      })
      .then(async manifest => {
        if (myGen !== mountGen || ac.signal.aborted) return;
        validateManifestRuntime(manifest);
        if (manifest.projectId !== project.id) {
          throw new Error('Manifest projectId mismatch');
        }
        const assetProvider = createAssetProvider(manifest, manifestUrl);
        let overview;
        try {
          overview = await assetProvider.loadOverview(ac.signal);
        } catch (err) {
          if (myGen !== mountGen || ac.signal.aborted || err?.name === 'AbortError') return;
          showLoadError('Overview unavailable · showing preview');
          return;
        }
        if (myGen !== mountGen || ac.signal.aborted) return;
        dispose = initDieViewerV2({
          hostSelector: '#gds',
          dialogSelector: '#expanded-die',
          storagePrefix: entry.storagePrefix,
          manifest,
          overview,
          assetProvider,
          onReady: () => {
            if (myGen === mountGen) readyTimestamp = performance.now();
          },
          onRetry: () => {
            mounted = null;
            window.showDie(project);
          },
        });
      })
      .catch(err => {
        if (myGen !== mountGen || ac.signal.aborted || err?.name === 'AbortError') return;
        console.warn('GDS v2 viewer load failed:', err);
        showLoadError('3D viewer unavailable · showing preview');
      });
  };

  window.addEventListener('pagehide', () => {
    mountGen++;
    mountAbort?.abort();
    mountAbort = null;
    dispose?.();
    dispose = null;
    mounted = null;
  });

  // Read-only diagnostic hook for verification & benchmarking.
  window.__gdsV2Stats = () => ({
    mounted,
    mountGen,
    lastError,
    previewTimestamp,
    readyTimestamp,
    viewer: dispose?.getStats?.() ?? null,
  });
})();
