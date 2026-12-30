// Pure, browser-safe validation. Callers supply only the already-filtered snapshot.
// This module deliberately imports neither the full sidecar nor release/source data.
const IMAGE_HOST = 'pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev';
const MAX_IMAGES = 24;
const AUDITS = new Set(['not-checked', 'MATCH', 'LIKELY', 'MISMATCH', 'DEAD']);
const unsafeText = /[\s\u0000-\u001f\u007f\\]/;
const unsafeEncoded = /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function safeUrl(value, host) {
  if (typeof value !== 'string' || !value.startsWith(`https://${host}/`) || unsafeText.test(value) || unsafeEncoded.test(value) || value.includes('#')) return null;
  try {
    const url = new URL(value);
    // Original-prefix validation also rejects explicit :443, normalized by URL.
    if (url.protocol !== 'https:' || url.hostname !== host || url.username || url.password || url.port || url.hash) return null;
    const originalPath = value.slice(`https://${host}`.length).split('?')[0];
    const decoded = decodeURIComponent(originalPath);
    if (unsafeText.test(decoded) || decoded.split('/').some(part => part === '.' || part === '..')) return null;
    return url;
  } catch { return null; }
}

function safeImage(value) {
  const url = safeUrl(value, IMAGE_HOST);
  if (!url || !url.pathname.startsWith('/qc_image/') || !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return false;
  for (const [key, target] of url.searchParams) {
    if (['redirect', 'redirect_url', 'redirecturi', 'url', 'target', 'destination'].includes(key.toLowerCase()) || /(?:https?:)?\/\//i.test(target)) return false;
  }
  return true;
}

function identity(product) {
  if (!object(product) || typeof product.weidianId !== 'string' || !/^[1-9][0-9]*$/.test(product.weidianId)) return null;
  const id = `wd_${product.weidianId}`;
  // Normalized catalogue uses productId; also validate any explicit id alias.
  if (product.productId !== undefined && product.productId !== id) return null;
  if (product.id !== undefined && product.id !== id) return null;
  if (product.productId === undefined && product.id === undefined) return null;
  const source = safeUrl(product.sourceUrl, 'weidian.com');
  const primary = safeUrl(product.primaryUrl, 'oopbuy.com');
  if (!source || source.pathname !== '/item.html' || source.searchParams.getAll('itemID').length !== 1 || source.searchParams.get('itemID') !== product.weidianId) return null;
  if (!primary || primary.pathname !== `/product/weidian/${product.weidianId}`) return null;
  return id;
}

function validProvenance(value) {
  return object(value) && typeof value.fileName === 'string' && value.fileName.length > 0 && value.fileName.length <= 255 && !/[\u0000-\u001f\u007f/\\]/.test(value.fileName)
    && typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(value.sha256) && value.sheet === 'QC Products';
}

/** Exact parent buying identity only: no legacy/name/style/filename inference. */
export function qcReferenceFor(product, sidecar) {
  const id = identity(product);
  if (!id || !object(sidecar) || sidecar.schemaVersion !== 1 || !validProvenance(sidecar.provenance) || !Array.isArray(sidecar.records) || sidecar.records.length > 1000) return null;
  // A second row claiming this ID, item ID, or either buying URL is ambiguous,
  // even if it is identical or has a forged ID. Never silently pick one row.
  const candidates = sidecar.records.filter(record => object(record) && (
    record.productId === id || record.id === id || record.weidianId === product.weidianId
    || record.sourceUrl === product.sourceUrl || record.primaryUrl === product.primaryUrl
  ));
  if (candidates.length !== 1) return null;
  const record = candidates[0];
  if (record.productId !== id || identity(record) !== id || record.weidianId !== product.weidianId || record.sourceUrl !== product.sourceUrl || record.primaryUrl !== product.primaryUrl) return null;
  if (!Number.isSafeInteger(record.sourceRow) || record.sourceRow < 2 || !AUDITS.has(record.sourceAudit) || !Array.isArray(record.images) || record.images.length > MAX_IMAGES || !record.images.every(safeImage)) return null;
  const { fileName, sha256, sheet } = sidecar.provenance;
  return {
    scope: 'parent',
    provenance: { fileName, sha256, sheet, sourceRow: record.sourceRow },
    sourceAudit: record.sourceAudit,
    images: [...new Set(record.images)],
    status: record.sourceAudit === 'MISMATCH' ? 'withheld-mismatch' : record.sourceAudit === 'DEAD' ? 'withheld-dead' : 'supplied'
  };
}

/** Only normal, supplied parent references may be requested by the gallery. */
export function qcImages(qc) {
  if (!object(qc) || qc.scope !== 'parent' || qc.status !== 'supplied' || !AUDITS.has(qc.sourceAudit) || qc.sourceAudit === 'DEAD' || qc.sourceAudit === 'MISMATCH' || !Array.isArray(qc.images) || qc.images.length > MAX_IMAGES) return [];
  return [...new Set(qc.images.filter(safeImage))];
}

export function qcSummary(qc) {
  if (!object(qc) || qc.scope !== 'parent') return 'No linked QC references';
  if (qc.sourceAudit === 'MISMATCH' || qc.status === 'withheld-mismatch') return 'QC reference mismatch flagged';
  if (qc.sourceAudit === 'DEAD' || qc.status === 'withheld-dead') return 'QC links flagged unavailable';
  const count = qcImages(qc).length;
  return count ? `${count} QC references · parent item` : 'No linked QC references';
}

/** Attach only visible parents; preserve cards, release metadata and timestamps. */
export function applyQcReferences(snapshot, sidecar) {
  const products = snapshot.products.map(product => ({ ...product, qc: qcReferenceFor(product, sidecar) }));
  return {
    ...snapshot,
    products,
    siteConfig: { ...snapshot.siteConfig, qcDisplayEnabled: products.some(product => qcImages(product.qc).length > 0) }
  };
}
