// Static GDS v2 project registry keyed by exact portfolio project ID.
// Never falls back to a different chip when an unknown ID is requested.
(function (root) {
  const PROJECTS = Object.freeze({
    aceputerv2: Object.freeze({
      id: 'aceputerv2',
      manifest: 'viewer/v2/projects/aceputerv2/manifest.json',
      storagePrefix: 'aceputerv2',
    }),
    aceputer: Object.freeze({
      id: 'aceputer',
      manifest: 'viewer/v2/projects/aceputer/manifest.json',
      storagePrefix: 'aceputer',
    }),
  });

  function getEntry(projectId) {
    if (typeof projectId !== 'string' || !Object.prototype.hasOwnProperty.call(PROJECTS, projectId)) {
      return null;
    }
    return PROJECTS[projectId];
  }

  function resolveManifestUrl(projectId, baseHref) {
    const entry = getEntry(projectId);
    if (!entry) return null;
    const base = baseHref || (typeof document !== 'undefined' ? document.baseURI : 'http://localhost/');
    return new URL(entry.manifest, base).href;
  }

  function resolveAssetUrl(relativePath, manifestUrl) {
    if (typeof relativePath !== 'string' || !relativePath.length) {
      throw new Error('Asset path must be a non-empty string');
    }
    if (
      relativePath.startsWith('/') ||
      relativePath.includes('\\') ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(relativePath) ||
      relativePath.includes('\0')
    ) {
      throw new Error('Rejected non-relative asset path: ' + relativePath);
    }
    const base = new URL(manifestUrl);
    const resolved = new URL(relativePath, base);
    if (resolved.origin !== base.origin) {
      throw new Error('Rejected cross-origin asset path: ' + relativePath);
    }
    const allowedRoot = new URL('../../../', base);
    if (allowedRoot.pathname.endsWith('/viewer/') && !resolved.pathname.startsWith(allowedRoot.pathname)) {
      throw new Error('Rejected asset path outside viewer root: ' + relativePath);
    }
    return resolved.href;
  }

  root.gdsV2Registry = Object.freeze({
    projects: PROJECTS,
    getEntry,
    resolveManifestUrl,
    resolveAssetUrl,
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
