/*
 * Adapted from Ace6Rings/gds-viewer (assets/layout.js)
 * Pinned commit: 1cd2dbb0cfe430b3336bac31de549289d34a1424
 * License: GNU General Public License v3.0 (see icons/GPL-3.0.txt)
 * Portfolio static-provider changes:
 * - Parameterized as createLayoutRendererV2(redraw, model, assetProvider, options).
 * - Never reads or mutates global gdsModel / window.overviewMetal / window.aceputerLayout.
 * - Separates tileFormat from progressive polling; disables /quality and POST viewport.
 * - Adds AbortController per mount, byte-bounded CPU tile cache, bounded retries,
 *   header/length validation before allocation, and complete dispose().
 */
function createLayoutRendererV2(redraw, model, assetProvider, options = {}) {
  if (!model || !assetProvider) {
    throw new Error('createLayoutRendererV2 requires model and assetProvider');
  }

  let disposed = false;
  const abortController = new AbortController();
  const signal = abortController.signal;
  const safeRedraw = () => {
    if (!disposed) redraw();
  };

  // Clone layer descriptors so the caller's model is never mutated.
  const unit = model.unit;
  const columns = model.columns;
  const rows = model.rows;
  const size = model.tile * unit;
  const tileFormat = model.tileFormat || 'rect-u32-v1';
  const maxDecodedTileBytes = model.maxDecodedBytes || (16 * 1024 * 1024);
  const nonemptySet = Array.isArray(model.nonempty) ? new Set(model.nonempty) : null;

  const layers = model.layers.map((spec, index) => ({
    ...spec,
    index,
    id: index,
    maskPath: spec.mask ?? null,
    visible: spec.defaultVisible ?? (spec.role !== 'via'),
    overview: Float32Array.from(model.overview?.[index] || [], n => n * unit),
    mask: null,
    maskFailed: false,
    maskInk: null,
    filmCache: null,
    filmStamp: null,
    bareFilmCache: null,
    bareFilmStamp: null,
    mesh: new Float32Array(0),
    capLength: 0,
  }));

  function makeMesh(entry, t, e, x = 0, y = 0) {
    entry.capLength = t.length * 1.5;
    const vertices = new Float32Array(entry.capLength + e.length * 4.5);
    let pos = 0;
    function vertex(points, i, z) {
      vertices[pos++] = x + points[i] * unit;
      vertices[pos++] = y + points[i + 1] * unit;
      vertices[pos++] = z;
    }
    for (let i = 0; i < t.length; i += 2) vertex(t, i, 1);
    for (let i = 0; i < e.length; i += 4) {
      for (const k of [0, 1, 2, 2, 1, 3]) {
        const j = i + 2 * (k & 1);
        vertex(e, j, k >> 1);
      }
    }
    entry.mesh = vertices;
  }

  // Film colors are independent so the metal remains distinct at any zoom.
  const finishes = {
    original: {
      swatch: '#16382f, #5e9f8c 38%, #ecda95 58%, #31464d',
      reflection: ['#e0a878', '#6fe9b0', '#59c6b6', '#948ace', '#d36b6e'],
      lightLeft: [.80, 1.12, 1.02],
      lightRight: [1.10, .92, 1.15],
      coat: ['#244237', '#23544f', '#163a44', '#362e41'],
    },
    blue: {
      swatch: '#193053, #5685ca 33%, #87c7d6 50%, #ffd196 69%, #35305a',
      metals: ['#4b7895', '#ad806e', '#e3c5a4', '#7185ad', '#9abad4',
        '#76b4ca', '#e9bb8b', '#91b6ee', '#bed9f1', '#ffd29b'],
      face: ['#0d1831', '#183768', '#174252', '#211e42'],
      reflection: ['#e9b88d', '#7ddcd9', '#408df5', '#9487e7', '#f6b888'],
      lightLeft: [.86, 1.15, 1.08],
      lightRight: [1.14, .94, 1.16],
      coat: ['#11344b', '#185164', '#1c336b', '#352953'],
      inkBase: [112, 147, 189],
    },
    red: {
      swatch: '#130d10, #b51d17 32%, #ff7427 53%, #ffca60 68%, #390a10',
      metals: ['#6a2721', '#b4481d', '#ffc474', '#8b5943', '#ed6827',
        '#be4b1c', '#ff9639', '#c42817', '#ff7f24', '#ffb440'],
      face: ['#100b10', '#5a0e0b', '#662005', '#180b10'],
      reflection: ['#df531d', '#ff3415', '#d62d0c', '#ff922a', '#cf2616'],
      lightLeft: [1.14, .74, .56],
      lightRight: [1.13, 1.08, .74],
      coat: ['#0e0909', '#480c06', '#351006', '#110a0d'],
      coatFloor: .26,
      reflectionStrength: .70,
      detailStrength: .16,
    },
    pink: {
      swatch: '#442940, #cc86ab 30%, #f1b3bd 48%, #ffdaa0 63%, #709789',
      metals: ['#72978a', '#ac7772', '#ecc69b', '#987ba7', '#daa985',
        '#c090ad', '#dcbadc', '#f0b2c4', '#9dc9b4', '#ffdaa0'],
      face: ['#231930', '#49283d', '#572738', '#213734'],
      reflection: ['#9576b7', '#de79ad', '#f594a3', '#e4b080', '#77d5af'],
      lightLeft: [1.06, .92, 1.12],
      lightRight: [1.02, 1.06, .94],
      coat: ['#302139', '#4c2b44', '#562e3b', '#253e36'],
      inkBase: [184, 132, 156],
    },
  };

  let finish = finishes.original;
  let finishVersion = 0;
  function setFinish(name) {
    finish = finishes[name] || finishes.original;
    layers.forEach(layer => {
      const i = layer.material;
      layer.recolored = false;
      layer.gold = layer.role === 'top';
      layer.color = finish.metals?.[i] ?? layer.metal;
      layer.tint = layer.color.slice(1).match(/../g).map(x => parseInt(x, 16) / 255);
      // Give the buried masks a common undertone while leaving exposed
      // traces and their highlights in the full metal color.
      layer.ink = finish.inkBase
        ? '#' + layer.tint.map((value, k) => Math.round(.72 * value * 255 + .28 * finish.inkBase[k])
          .toString(16).padStart(2, '0')).join('')
        : finish.metals?.[i] ?? layer.pigment;
      layer.filmCache = null;
      layer.filmStamp = null;
      layer.bareFilmCache = null;
      layer.bareFilmStamp = null;
    });
    finishVersion++;
    safeRedraw();
  }

  const deviceMemGiB = Number(typeof navigator !== 'undefined' ? navigator.deviceMemory : 0) || 4;
  const maxBytes = options.maxCpuCacheBytes ?? (deviceMemGiB <= 4 ? 64 : 128) * 1024 * 1024;
  const maxConcurrent = options.maxConcurrent ?? ((typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 3 : 5);
  const maxRetries = options.maxRetries ?? 1;

  const tiles = new Map();
  let queue = [];
  let inflight = 0;
  let cacheBytes = 0;
  let failedTileCount = 0;
  let epoch = 0;
  let blend = 0, relief = 0, lastFrame = 0, filmBuildsLeft = 0;
  const reducedMotion = typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  let gpu = null;
  let gpuLost = false;
  if (!options.disableWebGL && typeof createPrismsV2 === 'function') {
    try {
      gpu = createPrismsV2({
        onContextLost: () => {
          gpuLost = true;
          options.onContextLost?.();
          safeRedraw();
        },
      });
    } catch (err) {
      console.warn('Using software 3D', err);
    }
  }

  function decodeTilePayload(buffer, x, y) {
    if (buffer.byteLength > maxDecodedTileBytes) {
      throw new Error(`Decoded tile exceeds limit (${buffer.byteLength} > ${maxDecodedTileBytes})`);
    }
    const view = new DataView(buffer);
    const out = [];
    let pos = 0;
    const isMesh = tileFormat === 'mesh-rect-u32-v1';
    for (let l = 0; l < layers.length; l++) {
      const entry = {};
      if (isMesh) {
        if (pos + 8 > buffer.byteLength) throw new Error('Truncated mesh header at layer ' + l);
        const capCount = view.getUint32(pos, true);
        const edgeCount = view.getUint32(pos + 4, true);
        pos += 8;
        if (capCount % 6 !== 0 || edgeCount % 4 !== 0) {
          throw new Error('Malformed mesh counts at layer ' + l);
        }
        const meshBytes = (capCount + edgeCount) * 4;
        if (pos + meshBytes > buffer.byteLength) throw new Error('Truncated mesh payload at layer ' + l);
        if (capCount) {
          const caps = new Int32Array(capCount);
          for (let i = 0; i < capCount; i++) caps[i] = view.getInt32(pos + i * 4, true);
          const edges = new Int32Array(edgeCount);
          for (let i = 0; i < edgeCount; i++) edges[i] = view.getInt32(pos + capCount * 4 + i * 4, true);
          makeMesh(entry, caps, edges, x, y);
          entry.clip = [x, y, x + size, y + size];
        }
        pos += meshBytes;
      }
      if (pos + 4 > buffer.byteLength) throw new Error('Truncated rect count at layer ' + l);
      const count = view.getUint32(pos, true);
      pos += 4;
      const rectBytes = count * 16;
      if (count > 0x0fffffff || pos + rectBytes > buffer.byteLength) {
        throw new Error('Invalid rect count at layer ' + l);
      }
      const rects = new Float32Array(count * 4);
      let prevX = 0, prevY = 0;
      const base = pos;
      for (let i = 0; i < count; i++) {
        const dx = view.getUint32(base + i * 4, true);
        const dy = view.getUint32(base + (count + i) * 4, true);
        prevX = i === 0 ? dx : (prevX + dx) >>> 0;
        prevY = i === 0 ? dy : (prevY + dy) >>> 0;
        const w = view.getUint32(base + (2 * count + i) * 4, true);
        const h = view.getUint32(base + (3 * count + i) * 4, true);
        rects[i * 4] = x + prevX * unit;
        rects[i * 4 + 1] = y + prevY * unit;
        rects[i * 4 + 2] = w * unit;
        rects[i * 4 + 3] = h * unit;
      }
      pos += rectBytes;
      entry.rects = rects;
      out.push(entry);
    }
    if (pos !== buffer.byteLength) {
      throw new Error(`Tile size mismatch: parsed ${pos}, expected ${buffer.byteLength}`);
    }
    return out;
  }

  async function unpack(index, x, y) {
    const buffer = await assetProvider.loadTile(index, {
      signal,
      maxDecodedBytes: maxDecodedTileBytes,
    });
    if (disposed || signal.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    return decodeTilePayload(buffer, x, y);
  }

  function boundsAt(v, layer, z) {
    const dx = (v.w / 2 - v.x) / v.scale;
    const dy = ((v.h / 2 - v.y) / v.scale + z * v.u) / v.t;
    const cx = dx * v.c + dy * v.s, cy = dy * v.c - dx * v.s;
    const pad = 2 + layer.thickness * v.u / v.t;
    const rx = (v.w * Math.abs(v.c) + v.h * Math.abs(v.s) / v.t) / (2 * v.scale) + pad;
    const ry = (v.w * Math.abs(v.s) + v.h * Math.abs(v.c) / v.t) / (2 * v.scale) + pad;
    return { left: cx - rx, right: cx + rx, top: cy - ry, bottom: cy + ry };
  }

  function smoothstep(low, high, value) {
    const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  }

  const EMPTY_TILE = Object.freeze({ empty: true, data: null, bytes: 0, used: 0 });
  const canDecompress = () => assetProvider.canDecompress?.() ?? (typeof DecompressionStream !== 'undefined');

  function pump() {
    if (disposed || signal.aborted) return;
    while (inflight < maxConcurrent && queue.length) {
      const i = queue.pop();
      const existing = tiles.get(i);
      if (existing && !existing.retryable) continue;
      if (nonemptySet && !nonemptySet.has(i)) {
        tiles.set(i, { ...EMPTY_TILE, used: epoch });
        continue;
      }
      const attempts = (existing?.attempts || 0) + 1;
      const tile = { used: epoch, attempts, pending: true };
      tiles.set(i, tile);
      inflight++;
      const tx = (i % columns) * size;
      const ty = Math.floor(i / columns) * size;
      unpack(i, tx, ty).then(data => {
        if (disposed || signal.aborted || tiles.get(i) !== tile) return;
        tile.pending = false;
        tile.data = data;
        tile.ready = performance.now();
        tile.bytes = data.reduce((sum, layer) => sum + layer.rects.byteLength + (layer.mesh?.byteLength || 0), 0);
        cacheBytes += tile.bytes;
        safeRedraw();
      }).catch(error => {
        if (disposed || signal.aborted || error?.name === 'AbortError' || tiles.get(i) !== tile) return;
        tile.pending = false;
        tile.failed = true;
        tile.retryable = attempts <= maxRetries;
        failedTileCount++;
        console.warn('Using overview mask for tile ' + i, error);
        options.onTileError?.(i, error);
      }).finally(() => {
        inflight--;
        if (!disposed && !signal.aborted) {
          pump();
          if (!queue.length && !inflight) safeRedraw();
        }
      });
    }
  }

  function evictTiles() {
    if (cacheBytes <= maxBytes) return;
    for (const [index, tile] of tiles) {
      if (cacheBytes <= maxBytes) break;
      if (!tile.data || tile.pending || tile.used === epoch) continue;
      cacheBytes -= tile.bytes;
      tiles.delete(index);
    }
    if (cacheBytes <= maxBytes) return;
    const candidates = [];
    for (const [index, tile] of tiles) {
      if (tile.data && !tile.pending) candidates.push([index, tile]);
    }
    candidates.sort((a, b) => (a[1].used - b[1].used) || ((a[1].ready || 0) - (b[1].ready || 0)));
    for (const [index, tile] of candidates) {
      if (cacheBytes <= maxBytes) break;
      cacheBytes -= tile.bytes;
      tiles.delete(index);
    }
  }

  function geometry(v) {
    const exporting = !!v.exporting;
    if (!exporting) epoch++;
    const now = performance.now();
    const elapsed = Math.max(1, now - lastFrame);
    if (!exporting) lastFrame = now;
    const density = Math.max(v.zoom * .25, v.cssScale * Math.sqrt(Math.max(.5, v.t)));
    // Continuous sliding-scale progression from macro overview to crisp 3D relief.
    const target = v.lite ? smoothstep(2.0, 6.8, density) : smoothstep(1.2, 4.8, density);
    const lift = smoothstep(1.6, 9.5, density);
    let activeBlend = blend;
    let activeRelief = relief;
    if (exporting) {
      activeBlend = target;
      activeRelief = lift;
    } else {
      const step = reducedMotion.matches ? 1 : 1 - Math.exp(-Math.min(32, elapsed) / 95);
      blend += (target - blend) * step;
      relief += (lift - relief) * step;
      if (Math.abs(target - blend) < .003) blend = target;
      else safeRedraw();
      if (Math.abs(lift - relief) < .003) relief = lift;
      else safeRedraw();
      activeBlend = blend;
      activeRelief = relief;
    }

    v.viewportReady = false;
    v.fullOpacity = 0;
    v.maskOpacity = 0;

    // Warm up the WebGL2 framebuffer & shader PSO right before the sliding scale begins.
    if (!exporting && gpu && !gpuLost && density > 1.15) gpu.warmup(v.w, v.h);

    const batches = [], detail = [];
    const missing = new Map();
    let complete = true;
    let anyFailed = false;
    const detailActive = canDecompress() && density >= (v.lite ? 3.5 : 1.2);
    for (const { layer, z } of v.stack) {
      if (layer.mesh.length && (layer.role === 'top' || activeBlend)) {
        batches.push({
          layer, z, data: layer.mesh, mesh: true, capLength: layer.capLength,
          opacity: layer.role === 'top' ? 1 : activeBlend,
          relief: layer.role === 'top' ? 1 : activeRelief,
        });
      }
      if (layer.overview.length) batches.push({ layer, z, data: layer.overview, opacity: 1 });
      if ((layer.role === 'top' && !layer.tiled) || !detailActive) continue;
      const box = boundsAt(v, layer, z);
      const x0 = Math.max(0, Math.floor(box.left / size));
      const y0 = Math.max(0, Math.floor(box.top / size));
      const x1 = Math.min(columns, Math.ceil(box.right / size));
      const y1 = Math.min(rows, Math.ceil(box.bottom / size));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const index = y * columns + x;
          if (nonemptySet && !nonemptySet.has(index)) continue;
          const tile = tiles.get(index);
          if (!tile || (tile.failed && tile.retryable && !tile.pending)) {
            const d = (2 * x + 1 - x0 - x1) ** 2 + (2 * y + 1 - y0 - y1) ** 2;
            missing.set(index, Math.min(d, missing.get(index) ?? Infinity));
            complete = false;
            continue;
          }
          if (!exporting) tile.used = epoch;
          if (tile.empty) continue;
          if (!tile.data) {
            if (tile.failed) anyFailed = true;
            else complete = false;
            continue;
          }
          if (!activeBlend) continue;
          const { rects, mesh, capLength, clip } = tile.data[layer.index];
          const fade = reducedMotion.matches || exporting ? 1 : smoothstep(0, 260, now - tile.ready);
          if (fade < 1) safeRedraw();
          const batch = { layer, z, opacity: activeBlend * fade, relief: activeRelief * fade };
          if (rects.length) detail.push({ ...batch, data: rects });
          if (mesh) detail.push({ ...batch, data: mesh, mesh: true, clip, capLength });
        }
      }
    }
    if (!exporting && missing.size) {
      queue = [...missing.keys()].sort((a, b) => missing.get(b) - missing.get(a));
      pump();
    } else if (!exporting) {
      queue = [];
    }
    v.degraded = anyFailed || (density >= (v.lite ? 3.5 : 1.2) && !canDecompress());
    // Publish visible detail tiles smoothly as they arrive; only mark meshReady
    // when all required visible tiles loaded without errors.
    v.meshReady = detailActive && complete && !anyFailed && detail.length > 0;
    if (detail.length) {
      for (const batch of detail) batches.push(batch);
      batches.sort((a, b) => a.layer.index - b.layer.index);
    }
    if (!exporting) evictTiles();
    return batches;
  }

  function maskReady(layer) {
    if (layer.role === 'top' && !layer.tiled) return true;
    if (!layer.maskPath) return false;
    if (layer.maskFailed) return false;
    if (!layer.mask) {
      const url = assetProvider.resolveMaskUrl(layer);
      if (!url) return false;
      const mask = new Image();
      mask.onload = () => {
        if (!disposed) safeRedraw();
      };
      mask.onerror = () => {
        if (!disposed) {
          layer.maskFailed = true;
          options.onMaskError?.(layer);
        }
      };
      mask.src = url;
      layer.mask = mask;
    }
    if (layer.mask instanceof Image) {
      if (!layer.mask.complete || !layer.mask.naturalWidth) return false;
      // The original WebP is already colored. Allocate a mutable copy only
      // when the user switches finishes, then reuse its exact alpha mask.
      if (!finish.metals && !layer.recolored) return true;
      const mask = document.createElement('canvas');
      mask.width = layer.mask.naturalWidth;
      mask.height = layer.mask.naturalHeight;
      mask.getContext('2d').drawImage(layer.mask, 0, 0);
      layer.mask = mask;
    }
    if (layer.maskInk !== layer.ink) {
      layer.mask.polish = null;
      const ctx = layer.mask.getContext('2d');
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = layer.ink;
      ctx.fillRect(0, 0, layer.mask.width, layer.mask.height);
      layer.maskInk = layer.ink;
    }
    return true;
  }

  function coating(ctx, v, layer, separate) {
    if (layer.role === 'top' && !layer.tiled) return;
    const sparse = layer.role === 'contact' || layer.role === 'via';
    const opacity = separate ? (sparse ? .96 : .85) : layer.opacity;
    ctx.globalAlpha = opacity;
    if (maskReady(layer)) drawCroppedLayer(ctx, layer.mask, v, layer);
    ctx.globalAlpha = 1;
  }

  function overcoat(ctx, v) {
    const strength = Math.min(.53, Math.max(finish.coatFloor ?? 0, Math.log2(v.cssScale + .35) * .135));
    if (strength < 0.005) return;
    const coat = ctx.createLinearGradient(0, 0, v.width, v.height * .4);
    [0, .32, .62, 1].forEach((stop, i) => coat.addColorStop(stop, finish.coat[i]));
    ctx.globalAlpha = strength;
    ctx.fillStyle = coat;
    ctx.fillRect(0, 0, v.width, v.height);
    ctx.globalAlpha = 1;
  }

  function paintFilmBase(ctx, v, layer) {
    const warm = layer.role === 'poly' || layer.role === 'contact' || layer.role === 'via';
    const base = ctx.createLinearGradient(0, 0, v.width, v.height * .4);
    if (finish.face) {
      [0, .36, .68, 1].forEach((stop, i) => base.addColorStop(stop, finish.face[i]));
    } else {
      base.addColorStop(0, warm ? '#281e1b' : '#0c1b1e');
      base.addColorStop(.45, warm ? '#382d24' : '#142b25');
      base.addColorStop(1, warm ? '#2a2021' : '#151d29');
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, v.width, v.height);
    if (finish.metals && layer.role !== 'top') {
      ctx.fillStyle = finish.inkBase ? '#090b1480' : '#090b14c4';
      ctx.fillRect(0, 0, v.width, v.height);
      ctx.fillStyle = layer.ink + (finish.inkBase ? '13' : '23');
      ctx.fillRect(0, 0, v.width, v.height);
    }
  }

  function transform(ctx, v, z) {
    ctx.setTransform(v.scale * v.c, v.scale * v.s * v.t, -v.scale * v.s, v.scale * v.c * v.t,
      v.x, v.y - v.scale * v.u * z);
  }

  // Orthographic fallback for browsers without WebGL2.
  function software(ctx, v, batches) {
    for (const { layer, z, data, opacity, relief = 1, mesh, capLength, clip } of batches) {
      ctx.globalAlpha = opacity;
      const caps = new Path2D(), sides = new Path2D(), ends = new Path2D();
      const height = layer.thickness * (.08 + .92 * relief);
      const dy = height * v.u / v.t;
      const bx = v.s * dy, by = v.c * dy;
      function face(path, x, y, dx, dy) {
        path.moveTo(x, y);
        path.lineTo(x + dx, y + dy);
        path.lineTo(x + dx + bx, y + dy + by);
        path.lineTo(x + bx, y + by);
        path.closePath();
      }
      if (mesh) {
        for (let i = 0; i < data.length; i += 9) {
          const path = i < capLength ? caps : sides;
          for (let j = i; j < i + 9; j += 3) {
            const x = data[j] + bx * (1 - data[j + 2]), y = data[j + 1] + by * (1 - data[j + 2]);
            if (j === i) path.moveTo(x, y); else path.lineTo(x, y);
          }
          path.closePath();
        }
      } else {
        for (let i = 0; i < data.length; i += 4) {
          const x = data[i], y = data[i + 1], w = data[i + 2], h = data[i + 3];
          caps.rect(x, y, w, h);
          face(sides, v.s > 0 ? x + w : x, y, 0, h);
          face(ends, x, v.c > 0 ? y + h : y, w, 0);
        }
      }
      transform(ctx, v, z + height);
      if (clip) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(clip[0], clip[1], size, size);
        ctx.clip();
      }
      ctx.fillStyle = '#25323b';
      ctx.fill(sides);
      ctx.fillStyle = '#544b3b';
      ctx.fill(ends);
      const metal = ctx.createLinearGradient(0, 0, v.width, v.height * .25);
      metal.addColorStop(0, layer.color);
      metal.addColorStop(.3, '#fff9dc');
      metal.addColorStop(.5, layer.color);
      metal.addColorStop(.75, '#f6e1c5');
      metal.addColorStop(1, layer.color);
      ctx.fillStyle = metal;
      ctx.fill(caps);
      if (clip) ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function renderFilmToCache(v, layer, reflect, stamp, refBucket) {
    const existing = layer.bareFilmCache;
    const hasCompatibleKey = existing && layer.bareFilmStamp?.startsWith(finishVersion + '|' + (v.lite ? 'L|' : 'H|') + layer.ink + '|');
    if (hasCompatibleKey && (v.zooming || filmBuildsLeft <= 0)) {
      if (!v.zooming) safeRedraw();
      return existing;
    }
    if (hasCompatibleKey) filmBuildsLeft--;
    const long = Math.max(v.width, v.height);
    const maxDim = 256;
    const scale = Math.min(1, maxDim / long);
    const cw = Math.max(1, Math.round(v.width * scale));
    const ch = Math.max(1, Math.round(v.height * scale));
    const off = existing || document.createElement('canvas');
    if (off.width !== cw || off.height !== ch) {
      off.width = cw;
      off.height = ch;
    }
    const octx = off.getContext('2d');
    octx.setTransform(scale, 0, 0, scale, 0, 0);
    octx.clearRect(0, 0, v.width, v.height);
    paintFilmBase(octx, v, layer);
    octx.save();
    reflect(v.cssScale, .52, octx);
    octx.restore();
    layer.bareFilmCache = off;
    layer.bareFilmStamp = stamp + refBucket;
    return off;
  }

  function drawCroppedLayer(ctx, img, v, layer, z = 0) {
    const box = boundsAt(v, layer, z);
    const cl = Math.max(0, box.left);
    const ct = Math.max(0, box.top);
    const cr = Math.min(v.width, box.right);
    const cb = Math.min(v.height, box.bottom);
    if (cr <= cl || cb <= ct) return false;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return false;
    const sx = cl * iw / v.width;
    const sy = ct * ih / v.height;
    const sw = (cr - cl) * iw / v.width;
    const sh = (cb - ct) * ih / v.height;
    ctx.drawImage(img, sx, sy, sw, sh, cl, ct, cr - cl, cb - ct);
    return true;
  }

  function paintFilmCached(ctx, v, layer, z, reflect) {
    const box = boundsAt(v, layer, z);
    if (box.right <= 0 || box.bottom <= 0 || box.left >= v.width || box.top >= v.height) return;
    const sparse = layer.role === 'contact' || layer.role === 'via';
    const pathAlpha = sparse ? .96 : .85;
    const refStrength = 0.84 - 0.55 * smoothstep(0, 1, (v.cssScale - 0.75) / 4);
    const baseStamp = finishVersion + '|' + (v.lite ? 'L|' : 'H|') + layer.ink + '|' +
      Math.round(v.c * 60) + '|' + Math.round(v.s * 60) + '|' + Math.round(v.u * 40) + '|';
    const refBucket = Math.round(refStrength * 10);
    const fullStamp = baseStamp + refBucket;
    const bareFilm = layer.bareFilmStamp === fullStamp && layer.bareFilmCache
      ? layer.bareFilmCache
      : renderFilmToCache(v, layer, reflect, baseStamp, refBucket);

    ctx.save();
    transform(ctx, v, z);
    drawCroppedLayer(ctx, bareFilm, v, layer, z);
    if (!(layer.role === 'top' && !layer.tiled) && maskReady(layer)) {
      ctx.globalAlpha = pathAlpha;
      drawCroppedLayer(ctx, layer.mask, v, layer, z);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function clear() {
    queue = [];
    tiles.clear();
    cacheBytes = 0;
    failedTileCount = 0;
    for (const layer of layers) {
      layer.filmCache = null;
      layer.filmStamp = null;
      layer.bareFilmCache = null;
      layer.bareFilmStamp = null;
    }
    gpu?.releaseAll();
    blend = relief = 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    abortController.abort();
    queue = [];
    tiles.clear();
    cacheBytes = 0;
    for (const layer of layers) {
      if (layer.mask instanceof Image) {
        layer.mask.onload = null;
        layer.mask.onerror = null;
      } else if (layer.mask && typeof layer.mask.width === 'number') {
        layer.mask.width = 0;
        layer.mask.height = 0;
      }
      layer.mask = null;
      if (layer.bareFilmCache) {
        layer.bareFilmCache.width = 0;
        layer.bareFilmCache.height = 0;
        layer.bareFilmCache = null;
      }
      if (layer.filmCache) {
        layer.filmCache.width = 0;
        layer.filmCache.height = 0;
        layer.filmCache = null;
      }
    }
    gpu?.dispose();
    gpu = null;
  }

  function draw(ctx, v, paintBase, reflect) {
    if (disposed) return;
    filmBuildsLeft = 2;
    const separate = v.gap > 0 || v.solo >= 0;
    const batches = geometry(v);
    ctx.save();
    ctx.resetTransform();
    if (v.solo < 0) {
      transform(ctx, v, 0);
      ctx.fillStyle = '#0c1620';
      ctx.fillRect(0, 0, v.width, v.height);
      if (!separate) {
        if (v.defaultStack && !finish.metals) paintBase();
        else {
          for (const { layer } of v.stack) coating(ctx, v, layer, false);
          if (v.defaultStack) {
            ctx.save();
            ctx.globalCompositeOperation = 'luminosity';
            ctx.globalAlpha = finish.detailStrength ?? .55;
            paintBase();
            ctx.restore();
          }
        }
        overcoat(ctx, v);
      }
      ctx.resetTransform();
    }
    function paintFilm({ layer, z }) {
      paintFilmCached(ctx, v, layer, z, reflect);
    }
    if (separate && gpu && !gpuLost) v.stack.forEach(paintFilm);
    if (!gpu || gpuLost || !gpu.draw(ctx, v, batches, finish)) {
      if (separate) {
        for (const item of v.stack) {
          paintFilm(item);
          software(ctx, v, batches.filter(b => b.layer === item.layer));
        }
      } else {
        software(ctx, v, batches);
      }
    }
    ctx.restore();
  }

  function getStats() {
    return {
      cpuCacheBytes: cacheBytes,
      maxCpuCacheBytes: maxBytes,
      cachedTiles: tiles.size,
      inflight,
      queued: queue.length,
      failedTiles: failedTileCount,
      webgl: !!(gpu && !gpuLost),
      gpu: gpu?.getMemoryStats?.() ?? null,
      disposed,
    };
  }

  return {
    draw,
    clear,
    dispose,
    layers,
    finishes,
    setFinish,
    getStats,
    get finish() { return finish; },
  };
}
