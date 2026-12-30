import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { qcReferenceFor, applyQcReferences, qcImages, qcSummary } from '../.vitepress/theme/qc-reference-logic.mjs';
import { createInitialState, buildSnapshot, prepareBatch, finalizeBatch } from '../.vitepress/theme/release-logic.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = path.join(root, '.vitepress/theme/data');
const sourcePath = path.join(dataDir, 'shoes-style-preview.json');
const statePath = path.join(dataDir, 'shoes-release-state.json');
const snapshotPath = path.join(dataDir, 'shoes-release-snapshot.json');
const sidecarPath = path.join(dataDir, 'shoes-qc-source.json');
const workbookPath = '/home/ubuntu/upload/pasted_file_20wQe2_qc_products.xlsx';
const originals = new Map(await Promise.all([sourcePath, statePath, snapshotPath, sidecarPath].map(async file => [file, await readFile(file)])));
// Attachments are local audit evidence, not a dependency of clean-runner tests.
try {
  originals.set(workbookPath, await readFile(workbookPath));
} catch (error) {
  // Clean runners lack the sandbox-only attachment path entirely (ENOENT), or
  // cannot traverse the owning home directory (EACCES/ENOTDIR).
  if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) throw error;
}
const dataset = freeze(JSON.parse(originals.get(sourcePath).toString()));
const state = freeze(createInitialState(dataset));
const sidecar = freeze(JSON.parse(originals.get(sidecarPath).toString()));
// Seed-count safety tests must not depend on today's canonical release ledger.
const snapshot = () => buildSnapshot(dataset, createInitialState(dataset));
const copy = value => structuredClone(value);
const product = dataset.products[0];
const record = sidecar.records.find(value => value.productId === product.productId);
const reference = () => qcReferenceFor(product, sidecar);
const host = 'https://pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev';
const img = `${host}/qc_image/20250418/01_01/weidian_9999999999_reference.jpg`;
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}
function modifiedRecord(change) {
  const altered = copy(sidecar);
  change(altered.records.find(value => value.productId === product.productId));
  return altered;
}
function assertFiltered(projected, base, fullSidecar = sidecar) {
  const visible = new Set(base.products.map(value => value.productId));
  const serialized = JSON.stringify(projected);
  assert.equal(projected.products.length, base.products.length);
  for (const future of fullSidecar.records.filter(value => !visible.has(value.productId))) {
    assert.ok(!serialized.includes(future.productId), `future identity ${future.productId}`);
    for (const url of future.images) assert.ok(!serialized.includes(url), `future reference ${url}`);
  }
  assert.deepEqual(projected.cards, base.cards);
  assert.strictEqual(projected.cards, base.cards);
  assert.deepEqual(projected.release, base.release);
  assert.deepEqual(projected.meta, base.meta);
  for (const [index, value] of projected.products.entries()) {
    const { qc, ...unchanged } = value;
    assert.deepEqual(unchanged, base.products[index]);
    assert.notStrictEqual(value, base.products[index]);
  }
  const { qcDisplayEnabled, ...config } = projected.siteConfig;
  const { qcDisplayEnabled: ignored, ...originalConfig } = base.siteConfig;
  assert.deepEqual(config, originalConfig);
}

test('generated sidecar has exact schema, valid provenance, 39 parents and 117 original references', () => {
  assert.deepEqual(Object.keys(sidecar), ['schemaVersion', 'provenance', 'records']);
  assert.equal(sidecar.schemaVersion, 1);
  assert.equal(sidecar.provenance.fileName, 'pasted_file_20wQe2_qc_products.xlsx');
  assert.equal(sidecar.provenance.sheet, 'QC Products');
  assert.match(sidecar.provenance.sha256, /^[a-f0-9]{64}$/i);
  if (originals.has(workbookPath)) {
    assert.equal(sidecar.provenance.sha256, createHash('sha256').update(originals.get(workbookPath)).digest('hex'));
  }
  assert.equal(sidecar.records.length, 39);
  assert.equal(new Set(sidecar.records.map(value => value.productId)).size, 39);
  assert.equal(sidecar.records.reduce((sum, value) => sum + value.images.length, 0), 117);
  assert.deepEqual(sidecar.records.map(value => value.productId), dataset.products.map(value => value.productId));
  const auditCounts = {};
  for (const value of sidecar.records) {
    auditCounts[value.sourceAudit] = (auditCounts[value.sourceAudit] ?? 0) + 1;
    assert.deepEqual(Object.keys(value), ['productId', 'weidianId', 'sourceUrl', 'primaryUrl', 'sourceRow', 'legacyProductId', 'images', 'sourceAudit']);
    assert.equal(value.images.length, 3);
  }
  assert.deepEqual(auditCounts, { 'not-checked': 34, DEAD: 1, MATCH: 3, MISMATCH: 1 });
});

test('all 39 mappings preserve parent links, exact images and selected provenance only', () => {
  const statuses = {};
  for (const parent of dataset.products) {
    const value = sidecar.records.find(entry => entry.productId === parent.productId);
    assert.equal(value.weidianId, parent.weidianId);
    assert.equal(value.sourceUrl, parent.sourceUrl);
    assert.equal(value.primaryUrl, parent.primaryUrl);
    const qc = qcReferenceFor(parent, sidecar);
    assert.ok(qc);
    assert.deepEqual(Object.keys(qc), ['scope', 'provenance', 'sourceAudit', 'images', 'status']);
    assert.deepEqual(qc.provenance, { ...sidecar.provenance, sourceRow: value.sourceRow });
    assert.deepEqual(qc.images, value.images);
    assert.notStrictEqual(qc.images, value.images);
    assert.equal(qc.scope, 'parent');
    assert.equal(qc.sourceAudit, value.sourceAudit);
    statuses[qc.status] = (statuses[qc.status] ?? 0) + 1;
    assert.ok(!JSON.stringify(qc).includes('verified'));
  }
  assert.deepEqual(statuses, { supplied: 37, 'withheld-dead': 1, 'withheld-mismatch': 1 });
});

test('fresh preview seed fixture has eight parents and 24 visible / 93 withheld references', () => {
  const base = snapshot();
  const projected = applyQcReferences(base, sidecar);
  assert.equal(base.products.length, 8);
  assert.equal(projected.cards.length, 144);
  assert.ok(projected.products.every(parent => parent.qc.status === 'supplied' && parent.qc.sourceAudit === 'not-checked' && qcImages(parent.qc).length === 3));
  assert.equal(projected.products.reduce((sum, parent) => sum + qcImages(parent.qc).length, 0), 24);
  assert.equal(117 - 24, 93);
  assert.equal(projected.siteConfig.qcDisplayEnabled, true);
  assertFiltered(projected, base);
});

test('all 838 sibling styles share the exact parent-level mapping without assigning card QC', () => {
  const parents = new Map(dataset.products.map(parent => [parent.productId, parent]));
  let checked = 0;
  for (const card of dataset.cards) {
    const parent = parents.get(card.productId);
    assert.equal(card.targetUrl, parent.primaryUrl);
    assert.equal(card.qc, null);
    const qc = qcReferenceFor(parent, sidecar);
    assert.deepEqual(qc.images, sidecar.records.find(value => value.productId === card.productId).images);
    assert.equal(qc.scope, 'parent');
    assert.ok(!Object.hasOwn(qc, 'styleNo'));
    checked += 1;
  }
  assert.equal(checked, 838);
});

for (const [id, status, audit, summary] of [
  ['wd_7877017340', 'withheld-mismatch', 'MISMATCH', 'QC reference mismatch flagged'],
  ['wd_7874035997', 'withheld-dead', 'DEAD', 'QC links flagged unavailable']
]) {
  test(`${audit} is still matched and retains all provenance URLs, but cannot display photos`, () => {
    const parent = dataset.products.find(value => value.productId === id);
    const qc = qcReferenceFor(parent, sidecar);
    assert.equal(qc.status, status);
    assert.equal(qc.sourceAudit, audit);
    assert.equal(qc.images.length, 3);
    assert.deepEqual(qcImages(qc), []);
    assert.equal(qcSummary(qc), summary);
    assert.deepEqual(qcImages({ ...qc, status: 'supplied' }), []);
    assert.equal(qcSummary({ ...qc, status: 'supplied' }), summary);
    assert.equal(applyQcReferences({ products: [parent], cards: [], siteConfig: {} }, sidecar).siteConfig.qcDisplayEnabled, false);
  });
}

for (const audit of ['MATCH', 'LIKELY', 'not-checked']) {
  test(`${audit} remains a supplied prior-audit label, never verified`, () => {
    const altered = modifiedRecord(value => { value.sourceAudit = audit; });
    const qc = qcReferenceFor(product, altered);
    assert.equal(qc.sourceAudit, audit);
    assert.equal(qc.status, 'supplied');
    assert.equal(qcImages(qc).length, 3);
    assert.equal(qcSummary(qc), '3 QC references · parent item');
    assert.ok(!JSON.stringify(qc).includes('verified'));
  });
}

test('filename IDs and legacy/name/style differences are not matching keys; exact URL bytes and order survive', () => {
  const images = [img, `${host}/qc_image/no_parent_ID.webp?token=AbC%2B123`, img, `${host}/qc_image/MixedCase.JPEG`];
  const altered = modifiedRecord(value => { value.images = images; value.legacyProductId = 'P0001'; value.name = 'Unrelated'; value.Styles = 0; });
  const qc = qcReferenceFor({ ...product, legacyProductId: 'DIFFERENT', name: 'Different name' }, altered);
  assert.deepEqual(qc.images, [images[0], images[1], images[3]]);
  assert.deepEqual(qcImages(qc), qc.images);
  qc.images.push(`${host}/qc_image/changed.png`);
  assert.deepEqual(altered.records.find(value => value.productId === product.productId).images, images);
});

for (const [label, change] of [
  ['forged parent productId', parent => { parent.productId = 'wd_9999999999'; }],
  ['forged parent id alias', parent => { parent.id = 'wd_9999999999'; }],
  ['wrong parent weidianId', parent => { parent.weidianId = '9999999999'; }],
  ['missing parent identity', parent => { delete parent.productId; }],
  ['numeric weidianId', parent => { parent.weidianId = Number(parent.weidianId); }],
  ['source itemID differs', parent => { parent.sourceUrl = parent.sourceUrl.replace(parent.weidianId, '9999999999'); }],
  ['source duplicate itemID', parent => { parent.sourceUrl += `&itemID=${parent.weidianId}`; }],
  ['buying itemID differs', parent => { parent.primaryUrl = parent.primaryUrl.replace(parent.weidianId, '9999999999'); }],
  ['buying exact invite differs', parent => { parent.primaryUrl += '&extra=1'; }],
  ['source exact URL differs', parent => { parent.sourceUrl += '&extra=1'; }],
  ['unsafe source', parent => { parent.sourceUrl = parent.sourceUrl.replace('https:', 'http:'); }],
  ['unsafe purchase credentials', parent => { parent.primaryUrl = parent.primaryUrl.replace('https://', 'https://user:pass@'); }],
  ['explicit default source port', parent => { parent.sourceUrl = parent.sourceUrl.replace('weidian.com/', 'weidian.com:443/'); }],
  ['source URL fragment', parent => { parent.sourceUrl += '#x'; }]
]) {
  test(`identity forgery rejected: ${label}`, () => {
    const parent = copy(product); change(parent);
    assert.equal(qcReferenceFor(parent, sidecar), null);
  });
}

test('an exact id alias without productId is supported, but both aliases must agree', () => {
  const { productId, ...parent } = product;
  assert.deepEqual(qcReferenceFor({ ...parent, id: productId }, sidecar), reference());
  assert.deepEqual(qcReferenceFor({ ...product, id: productId }, sidecar), reference());
});

for (const [label, change] of [
  ['forged record productId', value => { value.productId = 'wd_9999999999'; }],
  ['forged record alias', value => { value.id = 'wd_9999999999'; }],
  ['wrong record weidianId', value => { value.weidianId = '9999999999'; }],
  ['wrong record source identity', value => { value.sourceUrl = dataset.products[1].sourceUrl; }],
  ['wrong record buy identity', value => { value.primaryUrl = dataset.products[1].primaryUrl; }],
  ['missing row', value => { delete value.sourceRow; }],
  ['invalid row', value => { value.sourceRow = 1; }],
  ['fractional row', value => { value.sourceRow = 2.5; }],
  ['fake verified audit', value => { value.sourceAudit = 'verified'; }],
  ['unknown lowercase audit', value => { value.sourceAudit = 'match'; }],
  ['missing images', value => { delete value.images; }],
  ['non-array images', value => { value.images = img; }],
  ['overlarge array', value => { value.images = Array(25).fill(img); }]
]) {
  test(`malformed record rejected: ${label}`, () => {
    assert.equal(qcReferenceFor(product, modifiedRecord(change)), null);
  });
}

for (const [label, change] of [
  ['identical duplicate', altered => { altered.records.push(copy(record)); }],
  ['conflicting duplicate', altered => { altered.records.push({ ...record, images: [img] }); }],
  ['same item ID forged other record ID', altered => { altered.records.push({ ...record, productId: 'wd_9999999999' }); }],
  ['same source URL with forged IDs', altered => { altered.records.push({ ...record, productId: 'wd_9999999999', weidianId: '9999999999', primaryUrl: 'https://oopbuy.com/product/weidian/9999999999' }); }],
  ['same buying URL with forged IDs', altered => { altered.records.push({ ...record, productId: 'wd_9999999999', weidianId: '9999999999', sourceUrl: 'https://weidian.com/item.html?itemID=9999999999' }); }]
]) {
  test(`ambiguous mapping rejected: ${label}`, () => {
    const altered = copy(sidecar); change(altered);
    assert.equal(qcReferenceFor(product, altered), null);
  });
}

for (const invalid of [
  null, undefined, [], {}, { ...sidecar, schemaVersion: 2 }, { ...sidecar, records: null },
  { ...sidecar, records: Array(1001).fill(record) }, { ...sidecar, provenance: null },
  { ...sidecar, provenance: { ...sidecar.provenance, sha256: 'bad' } },
  { ...sidecar, provenance: { ...sidecar.provenance, fileName: '../private.xlsx' } },
  { ...sidecar, provenance: { ...sidecar.provenance, sheet: 'Other' } }
]) {
  test(`missing or malformed sidecar falls back without unsafe photos: ${JSON.stringify(invalid)?.slice(0, 80)}`, () => {
    assert.equal(qcReferenceFor(product, invalid), null);
    const base = snapshot();
    const projected = applyQcReferences(base, invalid);
    assert.ok(projected.products.every(parent => parent.qc === null));
    assert.equal(projected.siteConfig.qcDisplayEnabled, false);
    assertFiltered(projected, base);
  });
}

const unsafeImages = [
  img.replace('https:', 'http:'), img.replace('https:', ''), img.replace('.r2.dev/', '.r2.dev.evil.example/'),
  'https://evil.example/qc_image/image.jpg', img.replace('https://', 'https://user:pass@'),
  img.replace('.r2.dev/', '.r2.dev:443/'), img.replace('.r2.dev/', '.r2.dev:8443/'), img + '#x',
  img + '\n', img.replace('/qc_image/', '/qc_image/\\'), img.replace('/qc_image/', '/qc_image/%5c'),
  img.replace('/qc_image/', '/qc_image/%0a'), img.replace('/qc_image/', '/qc_image/../'),
  img.replace('/qc_image/', '/qc_image/%2e%2e/'), img.replace('/qc_image/', '/listing/'),
  img.replace('.jpg', '.svg'), img.replace('.jpg', '.jpg.exe'), `${host}/redirect?url=${img}`,
  img + '?redirect=http://evil.example/other.jpg', img + '?url=https%3A%2F%2Fevil.example%2Fother.jpg',
  img + '?unknown=https%3A%2F%2Fevil.example%2Fother.jpg', '', null, 123, {}, 'not-a-url'
];
for (const url of unsafeImages) {
  test(`unsafe QC URL rejected with honest fallback: ${String(url)}`, () => {
    const altered = modifiedRecord(value => { value.images = [record.images[0], url]; });
    assert.equal(qcReferenceFor(product, altered), null);
    const qc = { ...reference(), images: [url, img, img] };
    assert.deepEqual(qcImages(qc), [img]);
    assert.equal(qcSummary(qc), '1 QC references · parent item');
  });
}

for (const invalid of [null, undefined, {}, { ...reference(), scope: 'style' }, { ...reference(), status: 'verified' },
  { ...reference(), sourceAudit: 'verified' }, { ...reference(), images: 'bad' }, { ...reference(), images: Array(25).fill(img) }]) {
  test(`invalid QC object exposes no gallery references: ${JSON.stringify(invalid)?.slice(0, 80)}`, () => {
    assert.deepEqual(qcImages(invalid), []);
    assert.equal(qcSummary(invalid), 'No linked QC references');
  });
}

test('empty valid reference set has no linked references and cannot enable display', () => {
  const altered = modifiedRecord(value => { value.images = []; });
  const qc = qcReferenceFor(product, altered);
  assert.equal(qc.status, 'supplied');
  assert.deepEqual(qcImages(qc), []);
  assert.equal(qcSummary(qc), 'No linked QC references');
  assert.equal(applyQcReferences({ products: [product], cards: [], siteConfig: {} }, altered).siteConfig.qcDisplayEnabled, false);
});

test('projection copies only selected provenance fields, not future/unrelated sidecar payloads', () => {
  const altered = copy(sidecar);
  const future = altered.records.find(value => !state.seedProductIds.includes(value.productId));
  altered.provenance.futureIds = [future.productId];
  altered.provenance.futureUrls = future.images;
  altered.futureRecords = altered.records;
  altered.records[0].unexpected = { future: future.images };
  const base = snapshot();
  const projected = applyQcReferences(base, altered);
  assertFiltered(projected, base, altered);
  assert.deepEqual(Object.keys(projected.products[0].qc.provenance), ['fileName', 'sha256', 'sheet', 'sourceRow']);
  assert.ok(!Object.hasOwn(projected, 'provenance'));
});

test('frozen inputs remain unchanged and repeated attachment has idempotent serialization', () => {
  const source = freeze(copy(dataset));
  const ledger = freeze(copy(state));
  const base = freeze(buildSnapshot(source, ledger));
  const mappings = freeze(copy(sidecar));
  const before = JSON.stringify({ source, ledger, base, mappings });
  const projected = applyQcReferences(base, mappings);
  const repeated = applyQcReferences(freeze(projected), mappings);
  assert.equal(JSON.stringify(projected), JSON.stringify(repeated));
  assert.equal(JSON.stringify(applyQcReferences(base, mappings)), JSON.stringify(projected));
  assert.equal(JSON.stringify({ source, ledger, base, mappings }), before);
  assert.notStrictEqual(projected, base);
  assert.notStrictEqual(projected.siteConfig, base.siteConfig);
  assertFiltered(projected, base);
});

test('active candidates retain 8-to-10 release identity/date/queue semantics without ledger writes', () => {
  const active = freeze({ ...createInitialState(dataset), mode: 'active', approvals: { publication: true, imageRights: true } });
  const firstTime = '2026-12-01T00:17:00.000Z';
  const nextTime = '2026-12-02T00:17:00.000Z';
  const firstCandidate = prepareBatch(dataset, active, { now: firstTime });
  const base8 = buildSnapshot(dataset, firstCandidate.nextState);
  const projected8 = applyQcReferences(freeze(base8), freeze(copy(sidecar)));
  assert.equal(projected8.products.length, 8);
  assertFiltered(projected8, base8);
  const published = freeze(finalizeBatch(active, firstCandidate, { deployedAt: firstTime, deploymentUrl: 'https://qc-test.pages.dev' }));
  const nextCandidate = prepareBatch(dataset, published, { now: nextTime });
  const base10 = buildSnapshot(dataset, nextCandidate.nextState);
  const projected10 = applyQcReferences(freeze(base10), sidecar);
  assert.equal(projected10.products.length, 10);
  assert.deepEqual(nextCandidate.productIds, published.pendingProductIds.slice(0, 2));
  assert.equal(projected10.products.reduce((sum, parent) => sum + parent.qc.images.length, 0), 30);
  assert.equal(projected10.products.reduce((sum, parent) => sum + qcImages(parent.qc).length, 0), 27);
  assert.equal(projected10.products.find(parent => parent.productId === 'wd_7874035997').qc.status, 'withheld-dead');
  assertFiltered(projected10, base10);
  for (const id of nextCandidate.productIds) {
    assert.deepEqual(projected10.cards.filter(card => card.productId === id), dataset.cards.filter(card => card.productId === id));
  }
  const finalized = finalizeBatch(published, nextCandidate, { deployedAt: nextTime, deploymentUrl: 'https://qc-test.pages.dev' });
  const repeated = prepareBatch(dataset, finalized, { now: nextTime });
  assert.equal(repeated.changed, false);
  assert.equal(repeated.reason, 'already-published-today');
  assert.deepEqual(repeated.nextState, finalized);
  assert.equal(active.published.length, 0);
});

for (const [parentCount, batches, visibleReferences] of [[0, 0, 0], [10, 2, 27], [12, 3, 33]]) {
  test(`canonical-like active ledger with ${parentCount} parents attaches only visible parent QC`, () => {
    let ledger = freeze({ ...createInitialState(dataset), mode: 'active', approvals: { publication: true, imageRights: true } });
    for (const now of ['2026-12-01T00:17:00.000Z', '2026-12-02T00:17:00.000Z', '2026-12-03T00:17:00.000Z'].slice(0, batches)) {
      const candidate = freeze(prepareBatch(dataset, ledger, { now }));
      assert.equal(candidate.changed, true);
      assert.deepEqual(candidate.productIds, ledger.published.length ? ledger.pendingProductIds.slice(0, 2) : ledger.seedProductIds);
      const finalized = finalizeBatch(ledger, candidate, { deployedAt: now, deploymentUrl: 'https://qc-test.pages.dev' });
      ledger = freeze(finalized);
    }
    const before = JSON.stringify(ledger);
    const base = freeze(buildSnapshot(dataset, ledger));
    const projected = applyQcReferences(base, sidecar);
    assert.equal(projected.products.length, parentCount);
    assert.equal(projected.release.parentCount, parentCount);
    assert.deepEqual(new Set(projected.products.map(parent => parent.productId)), new Set(ledger.published.map(parent => parent.productId)));
    assert.equal(projected.products.reduce((sum, parent) => sum + qcImages(parent.qc).length, 0), visibleReferences);
    assert.equal(projected.siteConfig.qcDisplayEnabled, parentCount > 0);
    for (const parent of projected.products) {
      assert.deepEqual(parent.qc, qcReferenceFor(parent, sidecar));
      const published = ledger.published.find(value => value.productId === parent.productId);
      assert.equal(parent.firstPublishedAt, published.firstPublishedAt);
      assert.equal(parent.updatedAt, published.updatedAt);
      assert.deepEqual(projected.cards.filter(card => card.productId === parent.productId), dataset.cards.filter(card => card.productId === parent.productId));
    }
    assert.ok(projected.cards.every(card => card.qc === null));
    if (parentCount === 0) {
      assert.deepEqual(projected.products, []);
      assert.deepEqual(projected.cards, []);
      assert.deepEqual(projected.release.events, []);
      assert.equal(projected.release.latestPublishedAt, null);
      assert.equal(prepareBatch(dataset, ledger, { now: '2026-12-01T00:17:00.000Z' }).changed, true);
    } else {
      const withheld = projected.products.find(parent => parent.productId === 'wd_7874035997').qc;
      assert.equal(withheld.status, 'withheld-dead');
      assert.equal(withheld.images.length, 3);
      assert.deepEqual(qcImages(withheld), []);
      assert.equal(qcSummary(withheld), 'QC links flagged unavailable');
    }
    assertFiltered(projected, base);
    assert.equal(JSON.stringify(ledger), before);
  });
}

test('current canonical ledger projection remains filtered regardless of release progress', () => {
  const ledger = JSON.parse(originals.get(statePath).toString());
  const base = freeze(buildSnapshot(dataset, ledger));
  const projected = applyQcReferences(base, sidecar);
  for (const parent of projected.products) assert.deepEqual(parent.qc, qcReferenceFor(parent, sidecar));
  assert.equal(projected.siteConfig.qcDisplayEnabled, projected.products.some(parent => qcImages(parent.qc).length > 0));
  assert.ok(projected.cards.every(card => card.qc === null));
  assertFiltered(projected, base);
});

test('browser-safe helper does not import the full source, sidecar, ledger or Node modules', async () => {
  const text = await readFile(path.join(root, '.vitepress/theme/qc-reference-logic.mjs'), 'utf8');
  assert.ok(!/^\s*import\s/m.test(text));
  assert.ok(!/\b(?:require\s*\(|import\s*\()/.test(text));
  for (const name of ['shoes-qc-source.json', 'shoes-style-preview.json', 'shoes-release-state.json', 'node:']) assert.ok(!text.includes(name));
});

test('all original catalogue, sidecar, optional workbook and canonical release/snapshot bytes remain unchanged', async () => {
  for (const [file, bytes] of originals) assert.deepEqual(await readFile(file), bytes, file);
});
