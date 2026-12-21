import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const ALLOWED_TILE_FORMATS = new Set(['rect-u32-v1', 'mesh-rect-u32-v1']);
export const MAX_ALLOWED_LAYERS = 64;
export const MAX_ALLOWED_GRID = 4096;
export const MAX_ALLOWED_TILE_DECODED_BYTES = 32 * 1024 * 1024;
export const MAX_ALLOWED_OVERVIEW_BYTES = 16 * 1024 * 1024;

function isFinitePositive(n) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function isSafeRelativeAssetPath(rel, baseDir, allowedRoot) {
  if (typeof rel !== 'string' || !rel.length) return false;
  if (rel.startsWith('/') || rel.includes('\\') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rel) || rel.includes('\0')) {
    return false;
  }
  const resolved = path.resolve(baseDir, rel);
  const root = path.resolve(allowedRoot);
  return resolved === root || resolved.startsWith(root + path.sep);
}

export function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function validateManifestObject(manifest, options = {}) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['Manifest must be an object'];
  }
  if (manifest.schemaVersion !== 1) errors.push(`Unsupported schemaVersion: ${manifest.schemaVersion}`);
  if (typeof manifest.projectId !== 'string' || !/^[a-z0-9-]+$/.test(manifest.projectId)) {
    errors.push(`Invalid projectId: ${manifest.projectId}`);
  }
  if (!manifest.source || typeof manifest.source !== 'object') {
    errors.push('Missing source metadata');
  } else {
    if (!['legacy-packed', 'verified-gds'].includes(manifest.source.kind)) {
      errors.push(`Invalid source.kind: ${manifest.source.kind}`);
    }
    if (typeof manifest.source.revision !== 'string' || !manifest.source.revision.length) {
      errors.push('Missing source.revision');
    }
    if (typeof manifest.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(manifest.source.sha256)) {
      errors.push('Invalid source.sha256');
    }
    if (typeof manifest.source.exporterVersion !== 'string' || !manifest.source.exporterVersion.length) {
      errors.push('Missing source.exporterVersion');
    }
  }
  for (const field of ['width', 'height', 'umPerUnit', 'unit', 'tile']) {
    if (!isFinitePositive(manifest[field])) {
      errors.push(`Field ${field} must be finite and > 0 (got ${manifest[field]})`);
    }
  }
  if (!Number.isInteger(manifest.columns) || manifest.columns < 1 || manifest.columns > MAX_ALLOWED_GRID) {
    errors.push(`Invalid columns: ${manifest.columns}`);
  }
  if (!Number.isInteger(manifest.rows) || manifest.rows < 1 || manifest.rows > MAX_ALLOWED_GRID) {
    errors.push(`Invalid rows: ${manifest.rows}`);
  }
  if (
    isFinitePositive(manifest.columns) &&
    isFinitePositive(manifest.rows) &&
    isFinitePositive(manifest.tile) &&
    isFinitePositive(manifest.unit) &&
    isFinitePositive(manifest.width) &&
    isFinitePositive(manifest.height)
  ) {
    const coverW = manifest.columns * manifest.tile * manifest.unit;
    const coverH = manifest.rows * manifest.tile * manifest.unit;
    if (coverW + 1e-6 < manifest.width || coverH + 1e-6 < manifest.height) {
      errors.push(`Tile grid (${coverW}x${coverH}) does not cover die (${manifest.width}x${manifest.height})`);
    }
  }
  if (!ALLOWED_TILE_FORMATS.has(manifest.tileFormat)) {
    errors.push(`Unsupported tileFormat: ${manifest.tileFormat}`);
  }
  if (!manifest.images || typeof manifest.images !== 'object') {
    errors.push('Missing images object');
  } else {
    for (const key of ['preview', 'lite', 'detail']) {
      if (typeof manifest.images[key] !== 'string' || !manifest.images[key].length) {
        errors.push(`Missing images.${key}`);
      }
    }
  }
  if (!Array.isArray(manifest.layers) || manifest.layers.length < 1 || manifest.layers.length > MAX_ALLOWED_LAYERS) {
    errors.push(`Invalid layers array (length ${manifest.layers?.length})`);
  } else {
    const seenPairs = new Set();
    const seenNames = new Set();
    for (let i = 0; i < manifest.layers.length; i++) {
      const layer = manifest.layers[i];
      if (!layer || typeof layer !== 'object') {
        errors.push(`layers[${i}] must be an object`);
        continue;
      }
      if (typeof layer.pair !== 'string' || !/^\d+\/\d+$/.test(layer.pair)) {
        errors.push(`layers[${i}].pair invalid: ${layer.pair}`);
      } else if (seenPairs.has(layer.pair)) {
        errors.push(`Duplicate layer pair: ${layer.pair}`);
      } else {
        seenPairs.add(layer.pair);
      }
      if (typeof layer.name !== 'string' || !layer.name.length) {
        errors.push(`layers[${i}].name missing`);
      } else if (seenNames.has(layer.name)) {
        errors.push(`Duplicate layer name: ${layer.name}`);
      } else {
        seenNames.add(layer.name);
      }
      if (typeof layer.role !== 'string' || !layer.role.length) {
        errors.push(`layers[${i}].role missing`);
      }
      if (!Number.isInteger(layer.material) || layer.material < 0) {
        errors.push(`layers[${i}].material invalid: ${layer.material}`);
      }
      if (!isFinitePositive(layer.thickness)) {
        errors.push(`layers[${i}].thickness invalid: ${layer.thickness}`);
      }
      for (const colorKey of ['metal', 'pigment']) {
        if (typeof layer[colorKey] !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(layer[colorKey])) {
          errors.push(`layers[${i}].${colorKey} invalid: ${layer[colorKey]}`);
        }
      }
      if (typeof layer.opacity !== 'number' || !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1) {
        errors.push(`layers[${i}].opacity invalid: ${layer.opacity}`);
      }
      if (typeof layer.defaultVisible !== 'boolean') {
        errors.push(`layers[${i}].defaultVisible must be boolean`);
      }
      if (typeof layer.tiled !== 'boolean') {
        errors.push(`layers[${i}].tiled must be boolean`);
      }
      if (layer.mask !== null && (typeof layer.mask !== 'string' || !layer.mask.length)) {
        errors.push(`layers[${i}].mask must be non-empty string or null`);
      }
    }
  }
  if (typeof manifest.overview !== 'string' || !manifest.overview.length) {
    errors.push('Missing overview path');
  }
  if (!manifest.tiles || typeof manifest.tiles !== 'object') {
    errors.push('Missing tiles descriptor');
  } else {
    if (typeof manifest.tiles.pathTemplate !== 'string' || !manifest.tiles.pathTemplate.includes('{index}')) {
      errors.push('tiles.pathTemplate must contain {index}');
    }
    if (!Number.isInteger(manifest.tiles.maxDecodedBytes) || manifest.tiles.maxDecodedBytes < 4 || manifest.tiles.maxDecodedBytes > MAX_ALLOWED_TILE_DECODED_BYTES) {
      errors.push(`Invalid tiles.maxDecodedBytes: ${manifest.tiles.maxDecodedBytes}`);
    }
    if (!Array.isArray(manifest.tiles.nonempty)) {
      errors.push('tiles.nonempty must be an array');
    } else {
      const totalTiles = (manifest.columns || 0) * (manifest.rows || 0);
      const seen = new Set();
      let prev = -1;
      for (const idx of manifest.tiles.nonempty) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= totalTiles) {
          errors.push(`tiles.nonempty index out of range: ${idx}`);
          break;
        }
        if (seen.has(idx)) {
          errors.push(`Duplicate tile index in tiles.nonempty: ${idx}`);
          break;
        }
        if (idx <= prev) {
          errors.push(`tiles.nonempty must be strictly sorted ascending (got ${idx} after ${prev})`);
          break;
        }
        seen.add(idx);
        prev = idx;
      }
    }
  }
  if (options.manifestDir && options.allowedRoot && errors.length === 0) {
    const dir = options.manifestDir;
    const root = options.allowedRoot;
    for (const [label, rel] of [
      ['images.preview', manifest.images.preview],
      ['images.lite', manifest.images.lite],
      ['images.detail', manifest.images.detail],
      ['overview', manifest.overview],
    ]) {
      if (!isSafeRelativeAssetPath(rel, dir, root)) {
        errors.push(`Unsafe asset path for ${label}: ${rel}`);
      } else if (!fs.existsSync(path.resolve(dir, rel))) {
        errors.push(`Missing asset file for ${label}: ${rel}`);
      }
    }
    for (let i = 0; i < manifest.layers.length; i++) {
      const mask = manifest.layers[i].mask;
      if (mask === null) continue;
      if (!isSafeRelativeAssetPath(mask, dir, root)) {
        errors.push(`Unsafe mask path for layers[${i}]: ${mask}`);
      } else if (!fs.existsSync(path.resolve(dir, mask))) {
        errors.push(`Missing mask file for layers[${i}]: ${mask}`);
      }
    }
    const samplePath = manifest.tiles.pathTemplate.replace('{index}', '0');
    if (!isSafeRelativeAssetPath(samplePath, dir, root)) {
      errors.push(`Unsafe tiles.pathTemplate: ${manifest.tiles.pathTemplate}`);
    }
  }
  return errors;
}

export function decodeStaticTileBuffer(rawBuffer, layerCount, tileFormat, options = {}) {
  const maxBytes = options.maxDecodedBytes ?? MAX_ALLOWED_TILE_DECODED_BYTES;
  if (!(rawBuffer instanceof Uint8Array) || rawBuffer.byteLength > maxBytes) {
    throw new Error(`Decoded tile exceeds limit (${rawBuffer?.byteLength} > ${maxBytes})`);
  }
  if (!ALLOWED_TILE_FORMATS.has(tileFormat)) {
    throw new Error(`Unsupported tileFormat: ${tileFormat}`);
  }
  const view = new DataView(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
  const layers = [];
  let pos = 0;
  for (let l = 0; l < layerCount; l++) {
    let caps = null;
    let edges = null;
    if (tileFormat === 'mesh-rect-u32-v1') {
      if (pos + 8 > rawBuffer.byteLength) throw new Error(`Truncated mesh header at layer ${l}`);
      const capCount = view.getUint32(pos, true);
      const edgeCount = view.getUint32(pos + 4, true);
      pos += 8;
      if (capCount % 6 !== 0) throw new Error(`Invalid cap count ${capCount} at layer ${l}`);
      if (edgeCount % 4 !== 0) throw new Error(`Invalid edge count ${edgeCount} at layer ${l}`);
      const meshBytes = (capCount + edgeCount) * 4;
      if (pos + meshBytes > rawBuffer.byteLength) throw new Error(`Truncated mesh payload at layer ${l}`);
      caps = new Int32Array(capCount);
      for (let i = 0; i < capCount; i++) caps[i] = view.getInt32(pos + i * 4, true);
      pos += capCount * 4;
      edges = new Int32Array(edgeCount);
      for (let i = 0; i < edgeCount; i++) edges[i] = view.getInt32(pos + i * 4, true);
      pos += edgeCount * 4;
    }
    if (pos + 4 > rawBuffer.byteLength) throw new Error(`Truncated rect count at layer ${l}`);
    const count = view.getUint32(pos, true);
    pos += 4;
    const rectBytes = count * 16;
    if (pos + rectBytes > rawBuffer.byteLength || count > 0x0fffffff) {
      throw new Error(`Invalid rect count ${count} at layer ${l} (pos=${pos}, len=${rawBuffer.byteLength})`);
    }
    const xs = new Uint32Array(count);
    const ys = new Uint32Array(count);
    const ws = new Uint32Array(count);
    const hs = new Uint32Array(count);
    const base = pos;
    for (let i = 0; i < count; i++) {
      const dx = view.getUint32(base + i * 4, true);
      const dy = view.getUint32(base + (count + i) * 4, true);
      xs[i] = i === 0 ? dx : (xs[i - 1] + dx) >>> 0;
      ys[i] = i === 0 ? dy : (ys[i - 1] + dy) >>> 0;
      ws[i] = view.getUint32(base + (2 * count + i) * 4, true);
      hs[i] = view.getUint32(base + (3 * count + i) * 4, true);
    }
    pos += rectBytes;
    layers.push({ count, xs, ys, ws, hs, caps, edges });
  }
  if (pos !== rawBuffer.byteLength) {
    throw new Error(`Trailing or missing bytes in tile: parsed ${pos}, expected ${rawBuffer.byteLength}`);
  }
  return layers;
}

export function decodeOverviewBuffer(rawBuffer, layerCount) {
  if (!(rawBuffer instanceof Uint8Array) || rawBuffer.byteLength > MAX_ALLOWED_OVERVIEW_BYTES) {
    throw new Error(`Decoded overview exceeds limit`);
  }
  const view = new DataView(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
  const layers = [];
  let pos = 0;
  for (let l = 0; l < layerCount; l++) {
    if (pos + 4 > rawBuffer.byteLength) throw new Error(`Truncated overview header at layer ${l}`);
    const count = view.getUint32(pos, true);
    pos += 4;
    const bytes = count * 16;
    if (pos + bytes > rawBuffer.byteLength || count > 0x03ffffff) {
      throw new Error(`Invalid overview rect count ${count} at layer ${l}`);
    }
    const rects = new Uint32Array(count * 4);
    for (let i = 0; i < count * 4; i++) rects[i] = view.getUint32(pos + i * 4, true);
    pos += bytes;
    layers.push(rects);
  }
  if (pos !== rawBuffer.byteLength) {
    throw new Error(`Overview byte mismatch: parsed ${pos}, expected ${rawBuffer.byteLength}`);
  }
  return layers;
}

export function validateBundleOnDisk(manifestPath, allowedRoot, options = {}) {
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(manifestText);
  const dir = path.dirname(manifestPath);
  const errors = validateManifestObject(manifest, { manifestDir: dir, allowedRoot });
  if (errors.length) return { ok: false, errors, manifest };

  const verifyHashes = options.verifyHashes ?? true;
  const ovPath = path.resolve(dir, manifest.overview);
  const ovComp = fs.readFileSync(ovPath);
  if (verifyHashes && manifest.hashes?.overview && sha256Hex(ovComp) !== manifest.hashes.overview) {
    errors.push(`Overview SHA-256 mismatch`);
  }
  const ovRaw = zlib.inflateSync(ovComp);
  decodeOverviewBuffer(ovRaw, manifest.layers.length);

  if (options.verifyAllTiles) {
    let maxSeen = 0;
    for (const idx of manifest.tiles.nonempty) {
      const rel = manifest.tiles.pathTemplate.replace('{index}', String(idx));
      const full = path.resolve(dir, rel);
      if (!fs.existsSync(full)) {
        errors.push(`Missing nonempty tile ${idx}: ${rel}`);
        continue;
      }
      const comp = fs.readFileSync(full);
      if (verifyHashes && manifest.hashes?.tiles?.[idx] && sha256Hex(comp) !== manifest.hashes.tiles[idx]) {
        errors.push(`Tile ${idx} SHA-256 mismatch`);
      }
      const raw = zlib.inflateSync(comp);
      if (raw.byteLength > maxSeen) maxSeen = raw.byteLength;
      decodeStaticTileBuffer(raw, manifest.layers.length, manifest.tileFormat, {
        maxDecodedBytes: manifest.tiles.maxDecodedBytes,
      });
    }
    if (maxSeen > manifest.tiles.maxDecodedBytes) {
      errors.push(`Observed tile decoded size ${maxSeen} exceeds maxDecodedBytes ${manifest.tiles.maxDecodedBytes}`);
    }
  }
  return { ok: errors.length === 0, errors, manifest };
}
