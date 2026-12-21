import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { sha256Hex, validateBundleOnDisk } from './validate-manifest.mjs';

export const EXPORTER_VERSION = 'convert-legacy/1.0.0';

// Physical stack order from bottom (Active) to top (Metal 4).
// Explicit sourceIndex maps legacy packed array index -> physical stack position.
export const PHYSICAL_LAYERS = [
  { pair: '22/0', name: 'Active', role: 'active', sourceIndex: 0, material: 0, thickness: 0.2, metal: '#508375', pigment: '#577f70', opacity: 0.42, defaultVisible: true, tiled: true, maskFile: '22.webp' },
  { pair: '30/0', name: 'Poly', role: 'poly', sourceIndex: 1, material: 1, thickness: 0.26, metal: '#bd805a', pigment: '#b58c61', opacity: 0.28, defaultVisible: true, tiled: true, maskFile: '30.webp' },
  { pair: '33/0', name: 'Contact', role: 'contact', sourceIndex: 3, material: 2, thickness: 0.4, metal: '#eacead', pigment: '#d7b890', opacity: 0.5, defaultVisible: true, tiled: true, maskFile: '33.webp' },
  { pair: '34/0', name: 'Metal 1', role: 'metal', sourceIndex: 2, material: 3, thickness: 0.4, metal: '#629eaa', pigment: '#54848b', opacity: 0.72, defaultVisible: true, tiled: true, maskFile: '34.webp' },
  { pair: '35/0', name: 'Via 1', role: 'via', sourceIndex: 4, material: 4, thickness: 0.48, metal: '#e5a35e', pigment: '#dcb17a', opacity: 0.68, defaultVisible: false, tiled: true, maskFile: '35.webp' },
  { pair: '36/0', name: 'Metal 2', role: 'metal', sourceIndex: 5, material: 5, thickness: 0.48, metal: '#70c6ab', pigment: '#77b8a0', opacity: 0.66, defaultVisible: true, tiled: true, maskFile: '36.webp' },
  { pair: '38/0', name: 'Via 2', role: 'via', sourceIndex: 6, material: 6, thickness: 0.52, metal: '#f4c587', pigment: '#f3ce92', opacity: 0.68, defaultVisible: false, tiled: true, maskFile: '38.webp' },
  { pair: '42/0', name: 'Metal 3', role: 'metal', sourceIndex: 7, material: 7, thickness: 0.58, metal: '#c2d9ba', pigment: '#b6d0b3', opacity: 0.7, defaultVisible: true, tiled: true, maskFile: '42.webp' },
  { pair: '40/0', name: 'Via 3', role: 'via', sourceIndex: 8, material: 8, thickness: 0.65, metal: '#e59d60', pigment: '#efad6a', opacity: 0.68, defaultVisible: false, tiled: true, maskFile: '40.webp' },
  { pair: '46/0', name: 'Metal 4', role: 'top', sourceIndex: 9, material: 9, thickness: 1.05, metal: '#ffda83', pigment: '#ffda83', opacity: 0.8, defaultVisible: true, tiled: false, maskFile: null },
];

export const LEGACY_PROJECTS = [
  {
    id: 'aceputerv2',
    title: 'AceputerV2',
    revision: 'legacy-packed-aceputerv2',
    topCell: null,
    width: 1440.32,
    height: 736.96,
    umPerUnit: 1,
    unit: 1 / 200,
    tile: 15000,
    columns: 20,
    rows: 10,
    legacyTileFormat: 'u16',
    overviewFile: 'viewer/metal.js',
    overviewVar: 'overviewMetal',
    layoutFile: 'viewer/aceputerv2-layout.js',
    layoutVar: 'aceputerLayout',
    images: {
      preview: '../../../aceputerv2-preview.webp',
      lite: '../../../aceputerv2-lite.webp',
      detail: '../../../aceputerv2.webp',
    },
    maskBase: '../../../layers/',
  },
  {
    id: 'aceputer',
    title: 'Aceputer',
    revision: 'legacy-packed-aceputer',
    topCell: 'tt_um_Ace6Rings',
    width: 1440,
    height: 658.771653543307,
    umPerUnit: 711.2 / 1440,
    unit: 1440 / 711200,
    tile: 35560,
    columns: 20,
    rows: 10,
    legacyTileFormat: 'u32',
    overviewFile: 'viewer/aceputer/metal.js',
    overviewVar: 'aceputerOverviewMetal',
    layoutFile: 'viewer/aceputer/aceputer-layout.js',
    layoutVar: 'aceputerV1Layout',
    images: {
      preview: '../../../aceputer/aceputer-preview.webp',
      lite: '../../../aceputer/aceputer-lite.webp',
      detail: '../../../aceputer/aceputer.webp',
    },
    maskBase: '../../../aceputer/layers/',
  },
];

// Decode a legacy tile buffer exactly like legacy viewer/layout.js unpack(),
// keeping tile-relative integer coordinates and honoring unsigned wrap at the
// original word width (uint16 mod 2^16 or uint32 mod 2^32).
export function decodeLegacyTile(rawBuffer, legacyFormat) {
  const is32 = legacyFormat === 'u32';
  const view = new DataView(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
  const layersBySource = [];
  let pos = 0;
  while (pos < rawBuffer.byteLength) {
    if (pos + 4 > rawBuffer.byteLength) throw new Error('Truncated legacy layer count');
    const count = view.getUint32(pos, true);
    pos += 4;
    const elemSize = is32 ? 4 : 2;
    const byteLen = count * 4 * elemSize;
    if (pos + byteLen > rawBuffer.byteLength) throw new Error('Truncated legacy layer payload');
    const xs = new Uint32Array(count);
    const ys = new Uint32Array(count);
    const ws = new Uint32Array(count);
    const hs = new Uint32Array(count);
    const mask = is32 ? 0xffffffff : 0xffff;
    for (let i = 0; i < count; i++) {
      const dx = is32 ? view.getUint32(pos + i * 4, true) : view.getUint16(pos + i * 2, true);
      const dy = is32 ? view.getUint32(pos + (count + i) * 4, true) : view.getUint16(pos + (count + i) * 2, true);
      xs[i] = i === 0 ? dx : ((xs[i - 1] + dx) & mask) >>> 0;
      ys[i] = i === 0 ? dy : ((ys[i - 1] + dy) & mask) >>> 0;
      ws[i] = is32 ? view.getUint32(pos + (2 * count + i) * 4, true) : view.getUint16(pos + (2 * count + i) * 2, true);
      hs[i] = is32 ? view.getUint32(pos + (3 * count + i) * 4, true) : view.getUint16(pos + (3 * count + i) * 2, true);
    }
    layersBySource.push({ count, xs, ys, ws, hs });
    pos += byteLen;
  }
  if (pos !== rawBuffer.byteLength) {
    throw new Error(`Legacy tile size mismatch: ${pos} !== ${rawBuffer.byteLength}`);
  }
  return layersBySource;
}

// Re-encode an array of physical-order layers into rect-u32-v1 binary format
// (delta-coded modulo 2^32 for X and Y, raw uint32 for W and H).
export function encodeRectU32V1(physicalLayers) {
  let totalBytes = 0;
  for (const layer of physicalLayers) totalBytes += 4 + layer.count * 16;
  const out = Buffer.allocUnsafe(totalBytes);
  let pos = 0;
  for (const layer of physicalLayers) {
    const { count, xs, ys, ws, hs } = layer;
    out.writeUInt32LE(count, pos);
    pos += 4;
    for (let i = 0; i < count; i++) {
      const dx = i === 0 ? (xs[i] >>> 0) : ((xs[i] - xs[i - 1]) >>> 0);
      out.writeUInt32LE(dx, pos + i * 4);
      const dy = i === 0 ? (ys[i] >>> 0) : ((ys[i] - ys[i - 1]) >>> 0);
      out.writeUInt32LE(dy, pos + (count + i) * 4);
      out.writeUInt32LE(ws[i] >>> 0, pos + (2 * count + i) * 4);
      out.writeUInt32LE(hs[i] >>> 0, pos + (3 * count + i) * 4);
    }
    pos += count * 16;
  }
  return out;
}

// Encode overview arrays (physical order) into uint32 LE binary format.
export function encodeOverview(physicalOverview) {
  let totalBytes = 0;
  for (const arr of physicalOverview) totalBytes += 4 + arr.length * 4;
  const out = Buffer.allocUnsafe(totalBytes);
  let pos = 0;
  for (const arr of physicalOverview) {
    if (arr.length % 4 !== 0) throw new Error(`Overview array length ${arr.length} is not a multiple of 4`);
    out.writeUInt32LE(arr.length / 4, pos);
    pos += 4;
    for (let i = 0; i < arr.length; i++) {
      out.writeUInt32LE(arr[i] >>> 0, pos);
      pos += 4;
    }
  }
  return out;
}

function loadLegacyArray(filePath, varName) {
  const code = fs.readFileSync(filePath, 'utf8');
  const ctx = Object.create(null);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${code}\n;__result__ = (typeof ${varName} !== "undefined" ? ${varName} : window.${varName});`, ctx, {
    filename: filePath,
    timeout: 10000,
  });
  if (!Array.isArray(ctx.__result__)) {
    throw new Error(`Expected array global ${varName} in ${filePath}`);
  }
  return ctx.__result__;
}

function deflateDeterministic(buf) {
  return zlib.deflateSync(buf, { level: 9 });
}

export function convertLegacyProject(project, options = {}) {
  const repoRoot = options.repoRoot ?? process.cwd();
  const outRoot = options.outRoot ?? path.join(repoRoot, 'viewer/v2/projects');
  const outDir = path.join(outRoot, project.id);
  const tilesDir = path.join(outDir, 'tiles');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(tilesDir, { recursive: true });

  const overviewAbs = path.join(repoRoot, project.overviewFile);
  const layoutAbs = path.join(repoRoot, project.layoutFile);
  const overviewBytes = fs.readFileSync(overviewAbs);
  const layoutBytes = fs.readFileSync(layoutAbs);
  const sourceSha256 = sha256Hex(Buffer.concat([overviewBytes, layoutBytes]));

  const overviewSource = loadLegacyArray(overviewAbs, project.overviewVar);
  const packedTiles = loadLegacyArray(layoutAbs, project.layoutVar);
  const expectedTileCount = project.columns * project.rows;
  if (packedTiles.length !== expectedTileCount) {
    throw new Error(`${project.id}: expected ${expectedTileCount} tiles, got ${packedTiles.length}`);
  }

  // Reorder overview from sourceIndex -> physical stack order.
  const physicalOverview = PHYSICAL_LAYERS.map(def => {
    const src = overviewSource[def.sourceIndex] || [];
    return src;
  });
  const overviewRaw = encodeOverview(physicalOverview);
  const overviewComp = deflateDeterministic(overviewRaw);
  fs.writeFileSync(path.join(outDir, 'overview.bin'), overviewComp);
  const overviewHash = sha256Hex(overviewComp);

  const nonempty = [];
  const tileHashes = {};
  let maxDecodedBytes = 0;
  let totalCompBytes = 0;
  let totalRawBytes = 0;
  const emptyLayer = { count: 0, xs: new Uint32Array(0), ys: new Uint32Array(0), ws: new Uint32Array(0), hs: new Uint32Array(0) };

  for (let idx = 0; idx < packedTiles.length; idx++) {
    const compIn = Buffer.from(packedTiles[idx], 'base64');
    const rawIn = zlib.inflateSync(compIn);
    const bySource = decodeLegacyTile(rawIn, project.legacyTileFormat);
    const byPhysical = PHYSICAL_LAYERS.map(def => bySource[def.sourceIndex] ?? emptyLayer);
    const hasGeometry = byPhysical.some(l => l.count > 0);
    if (!hasGeometry) continue;

    const rawOut = encodeRectU32V1(byPhysical);
    if (rawOut.byteLength > maxDecodedBytes) maxDecodedBytes = rawOut.byteLength;
    const compOut = deflateDeterministic(rawOut);
    fs.writeFileSync(path.join(tilesDir, `${idx}.bin`), compOut);
    nonempty.push(idx);
    tileHashes[idx] = sha256Hex(compOut);
    totalRawBytes += rawOut.byteLength;
    totalCompBytes += compOut.byteLength;
  }

  const manifest = {
    schemaVersion: 1,
    projectId: project.id,
    source: {
      revision: project.revision,
      sha256: sourceSha256,
      topCell: project.topCell,
      kind: 'legacy-packed',
      exporterVersion: EXPORTER_VERSION,
    },
    width: project.width,
    height: project.height,
    umPerUnit: project.umPerUnit,
    unit: project.unit,
    tile: project.tile,
    columns: project.columns,
    rows: project.rows,
    tileFormat: 'rect-u32-v1',
    images: { ...project.images },
    layers: PHYSICAL_LAYERS.map(def => ({
      pair: def.pair,
      name: def.name,
      role: def.role,
      material: def.material,
      thickness: def.thickness,
      metal: def.metal,
      pigment: def.pigment,
      opacity: def.opacity,
      defaultVisible: def.defaultVisible,
      tiled: def.tiled,
      mask: def.maskFile ? `${project.maskBase}${def.maskFile}` : null,
    })),
    overview: 'overview.bin',
    tiles: {
      pathTemplate: 'tiles/{index}.bin',
      nonempty,
      maxDecodedBytes: Math.max(4, maxDecodedBytes),
    },
    hashes: {
      overview: overviewHash,
      tiles: tileHashes,
    },
  };

  const manifestPath = path.join(outDir, 'manifest.json');
  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  fs.writeFileSync(manifestPath, manifestJson);

  return {
    projectId: project.id,
    manifestPath,
    manifestHash: sha256Hex(Buffer.from(manifestJson)),
    nonemptyCount: nonempty.length,
    overviewCompBytes: overviewComp.byteLength,
    totalTileCompBytes: totalCompBytes,
    totalTileRawBytes: totalRawBytes,
    maxDecodedBytes,
  };
}

function parseArgs(argv) {
  const args = { outRoot: null, project: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) args.outRoot = argv[++i];
    else if (argv[i] === '--project' && argv[i + 1]) args.project = argv[++i];
  }
  return args;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repoRoot = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const outRoot = args.outRoot ? path.resolve(repoRoot, args.outRoot) : path.join(repoRoot, 'viewer/v2/projects');
  const selected = args.project
    ? LEGACY_PROJECTS.filter(p => p.id === args.project)
    : LEGACY_PROJECTS;
  if (!selected.length) {
    console.error(`Unknown project: ${args.project}`);
    process.exit(1);
  }
  for (const proj of selected) {
    const res = convertLegacyProject(proj, { repoRoot, outRoot });
    const isDefaultOut = path.resolve(outRoot) === path.resolve(repoRoot, 'viewer/v2/projects');
    if (isDefaultOut) {
      const check = validateBundleOnDisk(res.manifestPath, path.join(repoRoot, 'viewer'), {
        verifyHashes: true,
        verifyAllTiles: true,
      });
      if (!check.ok) {
        console.error(`Validation failed for ${proj.id}:`, check.errors);
        process.exit(1);
      }
    }
    console.log(JSON.stringify(res));
  }
}
