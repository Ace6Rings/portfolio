import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import {
  LEGACY_PROJECTS,
  PHYSICAL_LAYERS,
  decodeLegacyTile,
  encodeRectU32V1,
} from './convert-legacy.mjs';
import {
  validateManifestObject,
  validateBundleOnDisk,
  decodeStaticTileBuffer,
  decodeOverviewBuffer,
} from './validate-manifest.mjs';

const REPO_ROOT = process.cwd();
const VIEWER_ROOT = path.join(REPO_ROOT, 'viewer');

function loadLegacyArray(filePath, varName) {
  const code = fs.readFileSync(filePath, 'utf8');
  const ctx = Object.create(null);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${code}\n;__result__ = (typeof ${varName} !== "undefined" ? ${varName} : window.${varName});`, ctx);
  return ctx.__result__;
}

function loadRegistry() {
  const ctx = { URL, globalThis: null };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('viewer/v2/registry.js', 'utf8'), ctx);
  return ctx.gdsV2Registry;
}

for (const proj of LEGACY_PROJECTS) {
  test(`${proj.id}: bundle passes full disk, hash, and schema validation`, () => {
    const manifestPath = path.join(REPO_ROOT, 'viewer/v2/projects', proj.id, 'manifest.json');
    const res = validateBundleOnDisk(manifestPath, VIEWER_ROOT, {
      verifyHashes: true,
      verifyAllTiles: true,
    });
    assert.equal(res.ok, true, res.errors.join('; '));
    const m = res.manifest;
    assert.equal(m.projectId, proj.id);
    assert.equal(m.tileFormat, 'rect-u32-v1');
    assert.equal(m.layers.length, PHYSICAL_LAYERS.length);
    // Verify physical dimensions match legacy dimensions exactly.
    assert.ok(Math.abs(m.width * m.umPerUnit - proj.width * proj.umPerUnit) < 1e-6);
    assert.ok(Math.abs(m.height * m.umPerUnit - proj.height * proj.umPerUnit) < 1e-6);
    // Verify Contact (33/0) comes before Metal 1 (34/0) in physical stack order.
    assert.equal(m.layers[2].pair, '33/0');
    assert.equal(m.layers[3].pair, '34/0');
    // Verify top layer (Metal 4, 46/0) is resident (tiled: false, mask: null).
    assert.equal(m.layers[9].pair, '46/0');
    assert.equal(m.layers[9].tiled, false);
    assert.equal(m.layers[9].mask, null);
    // Verify vias default hidden.
    for (const viaIdx of [4, 6, 8]) assert.equal(m.layers[viaIdx].defaultVisible, false);
  });

  test(`${proj.id}: exhaustive round-trip matches legacy decoder across all 200 tiles and overview`, () => {
    const bundleDir = path.join(REPO_ROOT, 'viewer/v2/projects', proj.id);
    const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
    const legacyOverview = loadLegacyArray(path.join(REPO_ROOT, proj.overviewFile), proj.overviewVar);
    const legacyTiles = loadLegacyArray(path.join(REPO_ROOT, proj.layoutFile), proj.layoutVar);

    // Check overview exact match after physical stack reorder.
    const ovRaw = zlib.inflateSync(fs.readFileSync(path.join(bundleDir, manifest.overview)));
    const ovDecoded = decodeOverviewBuffer(ovRaw, manifest.layers.length);
    for (let pIdx = 0; pIdx < PHYSICAL_LAYERS.length; pIdx++) {
      const expected = legacyOverview[PHYSICAL_LAYERS[pIdx].sourceIndex] || [];
      const actual = ovDecoded[pIdx];
      assert.equal(actual.length, expected.length, `${proj.id} overview layer ${pIdx} length mismatch`);
      for (let k = 0; k < expected.length; k++) {
        assert.equal(actual[k], expected[k] >>> 0, `${proj.id} overview layer ${pIdx}[${k}] mismatch`);
      }
    }

    // Check every single tile and rectangle.
    const nonemptySet = new Set(manifest.tiles.nonempty);
    let totalRects = 0;
    for (let idx = 0; idx < legacyTiles.length; idx++) {
      const rawLegacy = zlib.inflateSync(Buffer.from(legacyTiles[idx], 'base64'));
      const legacyBySource = decodeLegacyTile(rawLegacy, proj.legacyTileFormat);
      const hasAny = PHYSICAL_LAYERS.some(def => (legacyBySource[def.sourceIndex]?.count || 0) > 0);
      assert.equal(nonemptySet.has(idx), hasAny, `${proj.id} tile ${idx} nonempty mismatch`);
      if (!hasAny) continue;

      const rawV2 = zlib.inflateSync(fs.readFileSync(path.join(bundleDir, 'tiles', `${idx}.bin`)));
      const decodedV2 = decodeStaticTileBuffer(rawV2, manifest.layers.length, manifest.tileFormat, {
        maxDecodedBytes: manifest.tiles.maxDecodedBytes,
      });
      for (let pIdx = 0; pIdx < PHYSICAL_LAYERS.length; pIdx++) {
        const exp = legacyBySource[PHYSICAL_LAYERS[pIdx].sourceIndex] || {
          count: 0,
          xs: new Uint32Array(0),
          ys: new Uint32Array(0),
          ws: new Uint32Array(0),
          hs: new Uint32Array(0),
        };
        const act = decodedV2[pIdx];
        assert.equal(act.count, exp.count, `${proj.id} tile ${idx} layer ${pIdx} count mismatch`);
        totalRects += act.count;
        assert.deepEqual(act.xs, exp.xs, `${proj.id} tile ${idx} layer ${pIdx} xs mismatch`);
        assert.deepEqual(act.ys, exp.ys, `${proj.id} tile ${idx} layer ${pIdx} ys mismatch`);
        assert.deepEqual(act.ws, exp.ws, `${proj.id} tile ${idx} layer ${pIdx} ws mismatch`);
        assert.deepEqual(act.hs, exp.hs, `${proj.id} tile ${idx} layer ${pIdx} hs mismatch`);
      }
    }
    assert.ok(totalRects > 100000, `${proj.id} expected substantial rect count, got ${totalRects}`);
  });
}

test('synthetic fixture: u16 wraparound widens cleanly to u32 delta coding', () => {
  // Craft two rectangles where x wraps mod 2^16: 65000 + 1000 -> 464 (mod 65536).
  const raw = Buffer.alloc(4 + 2 * 4 * 2);
  raw.writeUInt32LE(2, 0);
  raw.writeUInt16LE(65000, 4);
  raw.writeUInt16LE(1000, 6);
  raw.writeUInt16LE(100, 8);
  raw.writeUInt16LE(65500, 10);
  raw.writeUInt16LE(10, 12);
  raw.writeUInt16LE(20, 14);
  raw.writeUInt16LE(30, 16);
  raw.writeUInt16LE(40, 18);

  const decoded = decodeLegacyTile(raw, 'u16');
  assert.equal(decoded[0].xs[0], 65000);
  assert.equal(decoded[0].xs[1], 464);
  assert.equal(decoded[0].ys[0], 100);
  assert.equal(decoded[0].ys[1], 64);

  const encodedV1 = encodeRectU32V1(decoded);
  const roundtrip = decodeStaticTileBuffer(encodedV1, 1, 'rect-u32-v1');
  assert.deepEqual(roundtrip[0].xs, decoded[0].xs);
  assert.deepEqual(roundtrip[0].ys, decoded[0].ys);
  assert.deepEqual(roundtrip[0].ws, decoded[0].ws);
  assert.deepEqual(roundtrip[0].hs, decoded[0].hs);
});

test('synthetic fixture: mesh-rect-u32-v1 decodes negative cap and edge coordinates', () => {
  const caps = [-10, -20, 100, -20, 50, 80]; // 1 triangle (6 coords)
  const edges = [-10, -20, 100, -20]; // 1 edge (4 coords)
  const buf = Buffer.alloc(8 + (caps.length + edges.length) * 4 + 4 + 16);
  let pos = 0;
  buf.writeUInt32LE(caps.length, pos); pos += 4;
  buf.writeUInt32LE(edges.length, pos); pos += 4;
  for (const c of caps) { buf.writeInt32LE(c, pos); pos += 4; }
  for (const e of edges) { buf.writeInt32LE(e, pos); pos += 4; }
  buf.writeUInt32LE(1, pos); pos += 4;
  buf.writeUInt32LE(5, pos); pos += 4;
  buf.writeUInt32LE(6, pos); pos += 4;
  buf.writeUInt32LE(7, pos); pos += 4;
  buf.writeUInt32LE(8, pos); pos += 4;

  const decoded = decodeStaticTileBuffer(buf, 1, 'mesh-rect-u32-v1');
  assert.deepEqual([...decoded[0].caps], caps);
  assert.deepEqual([...decoded[0].edges], edges);
  assert.equal(decoded[0].count, 1);
  assert.equal(decoded[0].xs[0], 5);
  assert.equal(decoded[0].hs[0], 8);
});

test('validation rejects malformed manifests and corrupt tile payloads', () => {
  const baseManifest = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'viewer/v2/projects/aceputer/manifest.json'), 'utf8')
  );
  assert.equal(validateManifestObject(baseManifest).length, 0);

  // Bad schema version
  assert.ok(validateManifestObject({ ...baseManifest, schemaVersion: 99 }).length > 0);
  // NaN / negative dimension
  assert.ok(validateManifestObject({ ...baseManifest, width: -1 }).length > 0);
  assert.ok(validateManifestObject({ ...baseManifest, unit: NaN }).length > 0);
  // Unsupported format
  assert.ok(validateManifestObject({ ...baseManifest, tileFormat: 'invalid' }).length > 0);
  // Duplicate pair
  const dupLayers = baseManifest.layers.map((l, i) => (i === 1 ? { ...l, pair: baseManifest.layers[0].pair } : l));
  assert.ok(validateManifestObject({ ...baseManifest, layers: dupLayers }).length > 0);
  // Path traversal
  assert.ok(
    validateManifestObject(
      { ...baseManifest, overview: '../../server.js' },
      { manifestDir: path.join(REPO_ROOT, 'viewer/v2/projects/aceputer'), allowedRoot: VIEWER_ROOT }
    ).length > 0
  );
  // Unsorted / duplicate nonempty
  assert.ok(validateManifestObject({ ...baseManifest, tiles: { ...baseManifest.tiles, nonempty: [5, 2] } }).length > 0);
  assert.ok(validateManifestObject({ ...baseManifest, tiles: { ...baseManifest.tiles, nonempty: [2, 2] } }).length > 0);
  // Grid doesn't cover die
  assert.ok(validateManifestObject({ ...baseManifest, columns: 1 }).length > 0);

  // Truncated tile buffer
  assert.throws(() => decodeStaticTileBuffer(Buffer.alloc(2), 1, 'rect-u32-v1'));
  // Oversized rect count
  const badCount = Buffer.alloc(4);
  badCount.writeUInt32LE(999999, 0);
  assert.throws(() => decodeStaticTileBuffer(badCount, 1, 'rect-u32-v1'));
  // Trailing bytes
  const trailing = Buffer.alloc(5);
  trailing.writeUInt32LE(0, 0);
  assert.throws(() => decodeStaticTileBuffer(trailing, 1, 'rect-u32-v1'));
  // Bad mesh cap count (not multiple of 6)
  const badMesh = Buffer.alloc(12);
  badMesh.writeUInt32LE(4, 0);
  assert.throws(() => decodeStaticTileBuffer(badMesh, 1, 'mesh-rect-u32-v1'));
});

test('registry resolves exact projects, never falls back for unknown ID, and works on subpaths', () => {
  const reg = loadRegistry();
  assert.ok(reg.getEntry('aceputer'));
  assert.ok(reg.getEntry('aceputerv2'));
  assert.equal(reg.getEntry('unknown-board'), null);
  assert.equal(reg.getEntry('__proto__'), null);
  assert.equal(reg.getEntry('constructor'), null);
  assert.equal(reg.resolveManifestUrl('unknown-board', 'https://example.com/portfolio/'), null);

  const rootUrl = reg.resolveManifestUrl('aceputerv2', 'https://example.com/workbench.html');
  assert.equal(rootUrl, 'https://example.com/viewer/v2/projects/aceputerv2/manifest.json');
  assert.equal(
    reg.resolveAssetUrl('../../../aceputerv2-preview.webp', rootUrl),
    'https://example.com/viewer/aceputerv2-preview.webp'
  );

  const subUrl = reg.resolveManifestUrl('aceputer', 'https://example.com/portfolio/workbench.html');
  assert.equal(subUrl, 'https://example.com/portfolio/viewer/v2/projects/aceputer/manifest.json');
  assert.equal(
    reg.resolveAssetUrl('../../../aceputer/layers/34.webp', subUrl),
    'https://example.com/portfolio/viewer/aceputer/layers/34.webp'
  );

  assert.throws(() => reg.resolveAssetUrl('/viewer/foo.webp', rootUrl));
  assert.throws(() => reg.resolveAssetUrl('https://evil.example/x.bin', rootUrl));
  assert.throws(() => reg.resolveAssetUrl('..\\x.bin', rootUrl));
  assert.throws(() => reg.resolveAssetUrl('../../../../server.js', rootUrl));
  assert.throws(() => reg.resolveAssetUrl('../../../../reports/aceputer.md', subUrl));
});

test('layout renderer: fresh model not mutated, empty tiles skipped, retry/degraded status, abort and dispose clean', async () => {
  const layoutSrc = fs.readFileSync('viewer/v2/layout.js', 'utf8');
  const ctx = {
    console: { warn() {}, error() {} },
    navigator: { deviceMemory: 4 },
    performance: { now: () => 1000 },
    matchMedia: () => ({ matches: true }),
    AbortController,
    DataView,
    Float32Array,
    Int32Array,
    Uint32Array,
    Map,
    Set,
    Math,
    Image: class MockImage {},
    Path2D: class MockPath2D {
      rect() {} moveTo() {} lineTo() {} closePath() {}
    },
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ setTransform() {}, clearRect() {}, fillRect() {}, save() {}, restore() {}, createLinearGradient: () => ({ addColorStop() {} }) }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(layoutSrc, ctx);

  const model = {
    width: 200,
    height: 100,
    umPerUnit: 1,
    unit: 1,
    tile: 100,
    columns: 2,
    rows: 1,
    tileFormat: 'rect-u32-v1',
    maxDecodedBytes: 1024,
    nonempty: [0], // Tile 1 is genuinely empty and must never be fetched.
    local: false,
    viewport: false,
    streamed: true,
    progressive: false,
    layers: [
      { pair: '34/0', name: 'Metal 1', role: 'metal', material: 3, thickness: 0.4, metal: '#629eaa', pigment: '#54848b', opacity: 0.7, defaultVisible: true, tiled: true, mask: null },
    ],
    overview: [[0, 0, 10, 10]],
  };
  const fetched = [];
  let resolveSlow;
  let abortedCount = 0;
  const provider = {
    canDecompress: () => true,
    resolveMaskUrl: () => null,
    loadTile: (idx, { signal }) => {
      fetched.push(idx);
      signal.addEventListener('abort', () => abortedCount++);
      return new Promise((resolve) => { resolveSlow = resolve; });
    },
  };

  let redraws = 0;
  const renderer = ctx.createLayoutRendererV2(() => redraws++, model, provider, { disableWebGL: true });
  // Caller model must remain intact.
  assert.equal(model.layers.length, 1);
  assert.deepEqual(model.overview, [[0, 0, 10, 10]]);
  renderer.setFinish('original');

  const view = {
    w: 800, h: 400, x: 0, y: 0, scale: 4, cssScale: 4, width: 200, height: 100,
    occlusion: 0, c: 1, s: 0, t: 1, u: 0,
    stack: [{ layer: renderer.layers[0], z: 0 }],
    gap: 0, solo: -1, zoom: 8, defaultStack: true,
    lightX: 0, lightY: 0, lite: false,
  };
  const noopCtx = {
    save() {}, restore() {}, resetTransform() {}, setTransform() {}, fillRect() {},
    beginPath() {}, rect() {}, clip() {}, strokeRect() {}, fill() {},
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  renderer.draw(noopCtx, view, () => {}, () => {});
  assert.deepEqual(fetched, [0]); // Only nonempty tile 0 requested!
  assert.equal(renderer.getStats().inflight, 1);

  // Dispose while tile fetch is still in flight; late completion must not update cache or redraw.
  renderer.dispose();
  assert.equal(abortedCount, 1);
  const redrawsBefore = redraws;
  const validTile = encodeRectU32V1([{ count: 1, xs: new Uint32Array([0]), ys: new Uint32Array([0]), ws: new Uint32Array([5]), hs: new Uint32Array([5]) }]);
  resolveSlow(validTile.buffer.slice(validTile.byteOffset, validTile.byteOffset + validTile.byteLength));
  await new Promise(r => setImmediate(r));
  assert.equal(redraws, redrawsBefore);
  assert.equal(renderer.getStats().cpuCacheBytes, 0);
  assert.equal(renderer.getStats().disposed, true);

  // Bounded retry & degraded flag when tile repeatedly fails.
  let attempts = 0;
  let errorNotified = 0;
  const failRenderer = ctx.createLayoutRendererV2(() => {}, model, {
    canDecompress: () => true,
    resolveMaskUrl: () => null,
    loadTile: async () => {
      attempts++;
      throw new Error('HTTP 404');
    },
  }, { disableWebGL: true, maxRetries: 1, onTileError: () => errorNotified++ });
  failRenderer.setFinish('original');
  for (let pass = 0; pass < 4; pass++) {
    failRenderer.draw(noopCtx, { ...view }, () => {}, () => {});
    await new Promise(r => setImmediate(r));
  }
  assert.equal(attempts, 2); // Initial attempt + 1 retry only; no HTTP spam.
  assert.equal(errorNotified, 2);
  const checkView = { ...view };
  failRenderer.draw(noopCtx, checkView, () => {}, () => {});
  assert.equal(checkView.degraded, true);
  assert.equal(checkView.meshReady, false);
  failRenderer.dispose();
});

test('prisms GPU accounting: budget, OOM rejection, and dispose zero out owned bytes', () => {
  const prismsSrc = fs.readFileSync('viewer/v2/prisms.js', 'utf8');
  let nextErr = 0;
  let lost = false;
  const deletedBuffers = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6, STATIC_DRAW: 7, STREAM_DRAW: 8,
    FLOAT: 9, DEPTH_TEST: 10, CULL_FACE: 11, COLOR_BUFFER_BIT: 12, DEPTH_BUFFER_BIT: 13,
    TRIANGLES: 14, UNSIGNED_BYTE: 15, OUT_OF_MEMORY: 0x0505,
    createProgram: () => ({}),
    createShader: () => ({}),
    shaderSource() {}, compileShader() {}, getShaderParameter: () => true,
    getShaderInfoLog: () => '', attachShader() {}, deleteShader() {},
    linkProgram() {}, getProgramParameter: () => true, getProgramInfoLog: () => '',
    useProgram() {}, deleteProgram() {}, getUniformLocation: () => ({}),
    createBuffer: () => ({ id: Math.random() }),
    deleteBuffer: b => deletedBuffers.push(b),
    bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {},
    vertexAttribDivisor() {}, bufferData() {}, enable() {}, disable() {},
    viewport() {}, clear() {}, uniform1f() {}, uniform1i() {}, uniform2f() {},
    uniform3f() {}, uniform3fv() {}, uniform4f() {}, uniform4fv() {},
    colorMask() {}, drawElementsInstanced() {}, drawArrays() {},
    getError: () => { const e = nextErr; nextErr = 0; return e; },
    isContextLost: () => lost,
    getExtension: () => ({ loseContext: () => { lost = true; } }),
  };
  const listeners = {};
  const ctx = {
    navigator: { deviceMemory: 4 },
    Float32Array, Uint8Array, Map, Math, Number,
    document: {
      createElement: () => ({
        width: 0, height: 0,
        getContext: () => gl,
        addEventListener: (k, fn) => { listeners[k] = fn; },
        removeEventListener: k => { delete listeners[k]; },
      }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(prismsSrc, ctx);

  const prisms = ctx.createPrismsV2({ maxGpuBytes: 128, maxLayerBufferBytes: 64 });
  const layer = { index: 0, thickness: 1, tint: [1, 1, 1] };
  assert.equal(prisms.prewarmLayer(layer, new Float32Array(12)), true); // 48 bytes
  assert.equal(prisms.getMemoryStats().fullLayerBytes, 48);
  // Exceeds per-layer cap (80 > 64)
  assert.equal(prisms.prewarmLayer({ index: 1 }, new Float32Array(20)), false);
  // OOM rejection
  nextErr = gl.OUT_OF_MEMORY;
  assert.equal(prisms.prewarmLayer({ index: 2 }, new Float32Array(8)), false);
  assert.equal(prisms.getMemoryStats().oomRejections, 1);

  prisms.dispose();
  const after = prisms.getMemoryStats();
  assert.equal(after.totalBytes, 0);
  assert.equal(after.disposed, true);
  assert.equal(listeners.webglcontextlost, undefined);
  assert.ok(deletedBuffers.length >= 4);
});
