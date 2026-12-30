import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createInitialState, buildSnapshot, prepareBatch, finalizeBatch,
  normalizeTimestamp, localDay, validateCandidate
} from '../.vitepress/theme/release-logic.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourcePath = path.join(root, '.vitepress/theme/data/shoes-style-preview.json');
const canonicalPath = path.join(root, '.vitepress/theme/data/shoes-release-state.json');
const sourceBytes = await readFile(sourcePath, 'utf8');
const canonicalBytes = await readFile(canonicalPath, 'utf8');
const dataset = JSON.parse(sourceBytes);
const copy = value => structuredClone(value);
const initial = () => createInitialState(dataset);
function active() {
  return { ...initial(), mode: 'active', approvals: { publication: true, imageRights: true } };
}
const FIRST = '2026-12-01T00:17:00.000Z';
const SECOND = '2026-12-02T00:17:00.000Z';
const RECEIPT = { deployedAt: '2026-12-01T00:20:00.000Z', deploymentUrl: 'https://footwear-preview.pages.dev/' };
function commit(state, now) {
  const candidate = prepareBatch(dataset, state, { now });
  return finalizeBatch(state, candidate, { deployedAt: now, deploymentUrl: RECEIPT.deploymentUrl });
}
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}
function cli(args, env = {}) {
  return spawnSync(process.execPath, ['scripts/shoe-release.mjs', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, SHOES_RELEASE_CANDIDATE: '', ...env }
  });
}
async function temp(fn) {
  const directory = await mkdtemp(path.join(tmpdir(), 'shoe-release-test-'));
  try { return await fn(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
const save = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

test('immutable source has 39 parents and 838 styles; canonical ledger is a valid release state', () => {
  assert.equal(dataset.products.length, 39);
  assert.equal(dataset.cards.length, 838);
  assert.doesNotThrow(() => buildSnapshot(dataset, JSON.parse(canonicalBytes)));
});

test('initial state has exact version, gates, counts and no public history', () => {
  const state = initial();
  assert.equal(state.version, 1);
  assert.equal(state.revision, 0);
  assert.equal(state.mode, 'preview');
  assert.equal(state.paused, false);
  assert.equal(state.timezone, 'Asia/Shanghai');
  assert.equal(state.dailyLimit, 2);
  assert.deepEqual(state.approvals, { publication: false, imageRights: false });
  assert.equal(state.seedProductIds.length, 8);
  assert.equal(state.pendingProductIds.length, 31);
  assert.deepEqual(state.published, []);
  assert.deepEqual(state.events, []);
  assert.deepEqual(initial(), state);
});

test('seeds have two parents per available category and one in limited categories', () => {
  const selected = new Set(initial().seedProductIds);
  const counts = {};
  for (const product of dataset.products.filter(product => selected.has(product.productId))) {
    counts[product.category.l2] = (counts[product.category.l2] ?? 0) + 1;
  }
  assert.deepEqual(counts, { casual_shoes: 2, sneakers: 2, slippers: 2, boots: 1, football_boots: 1 });
});

test('AF1, TN and NB9060 win seed slots before ordinary category fill', () => {
  const ids = initial().seedProductIds;
  for (const id of ['wd_7874051689', 'wd_7874063629', 'wd_7876922630']) assert.ok(ids.includes(id));
  assert.deepEqual(ids.slice(0, 4), ['wd_7874051689', 'wd_7877121770', 'wd_7874063629', 'wd_7876922630']);
  assert.ok(!ids.includes('wd_7874035997'));
});

test('remaining queue uses stable category round-robin and covers the source exactly once', () => {
  const state = initial();
  assert.deepEqual(state.pendingProductIds.slice(0, 6), [
    'wd_7876995342', 'wd_7874035997', 'wd_7873985519',
    'wd_7877094088', 'wd_7876977404', 'wd_7874085947'
  ]);
  const all = [...state.seedProductIds, ...state.pendingProductIds];
  assert.equal(new Set(all).size, 39);
  assert.deepEqual([...all].sort(), dataset.products.map(product => product.productId).sort());
});

test('preview snapshot has only eight seeded parents with every sibling card', () => {
  const state = initial();
  const snapshot = buildSnapshot(dataset, state);
  assert.deepEqual(Object.keys(snapshot), ['meta', 'siteConfig', 'products', 'cards', 'release']);
  assert.equal(snapshot.products.length, 8);
  assert.equal(snapshot.meta.productCount, 8);
  assert.equal(snapshot.meta.cardCount, snapshot.cards.length);
  assert.equal(snapshot.release.parentCount, 8);
  assert.equal(snapshot.release.styleCount, snapshot.cards.length);
  assert.equal(snapshot.release.pendingCount, 31);
  for (const id of state.seedProductIds) {
    assert.deepEqual(snapshot.cards.filter(card => card.productId === id), dataset.cards.filter(card => card.productId === id));
  }
});

test('preview dates are null, with no release events or latest publication date', () => {
  const snapshot = buildSnapshot(dataset, initial());
  assert.ok(snapshot.products.every(product => product.firstPublishedAt === null && product.updatedAt === null));
  assert.deepEqual(snapshot.release.events, []);
  assert.equal(snapshot.release.latestPublishedAt, null);
});

test('future IDs and source issue lists cannot leak into snapshot metadata or JSON', () => {
  const state = initial();
  const withIssues = copy(dataset);
  withIssues.meta.issues = state.pendingProductIds.map(productId => ({ productId, message: 'future' }));
  withIssues.meta.pendingProductIds = [...state.pendingProductIds];
  withIssues.meta.unsafeNested = { cards: dataset.cards };
  const snapshot = buildSnapshot(withIssues, state);
  assert.ok(!Object.hasOwn(snapshot.meta, 'issues'));
  assert.ok(!Object.hasOwn(snapshot.meta, 'pendingProductIds'));
  assert.ok(!Object.hasOwn(snapshot.meta, 'unsafeNested'));
  const serialized = JSON.stringify(snapshot);
  for (const id of state.pendingProductIds) assert.ok(!serialized.includes(id), id);
  assert.equal(snapshot.meta.schemaVersion, dataset.meta.schemaVersion);
  assert.equal(snapshot.meta.sourceSha256, dataset.meta.sourceSha256);
});

test('snapshot preserves prices, links, QC, stock, nulls and all other source fields', () => {
  const snapshot = buildSnapshot(dataset, initial());
  assert.deepEqual(snapshot.siteConfig, dataset.siteConfig);
  for (const card of snapshot.cards) {
    assert.deepEqual(card, dataset.cards.find(original => original.cardId === card.cardId));
    assert.equal(card.qc, null);
    assert.equal(card.catalogTargetUrl, null);
  }
  for (const product of snapshot.products) {
    const { firstPublishedAt, updatedAt, ...originalFields } = product;
    assert.deepEqual(originalFields, dataset.products.find(original => original.productId === product.productId));
  }
});

test('functions accept frozen inputs and snapshot outputs share no mutable references', () => {
  const source = freeze(copy(dataset));
  const state = freeze(initial());
  const snapshot = buildSnapshot(source, state);
  snapshot.products[0].category.l2 = 'modified';
  snapshot.cards[0].price.amount_from = -1;
  snapshot.siteConfig.outboundAttributes.rel = 'modified';
  assert.notEqual(source.products[0].category.l2, 'modified');
  assert.notEqual(source.cards[0].price.amount_from, -1);
  assert.notEqual(source.siteConfig.outboundAttributes.rel, 'modified');
  createInitialState(source);
  const current = freeze(active());
  const candidate = prepareBatch(source, current, { now: FIRST });
  finalizeBatch(current, freeze(candidate), RECEIPT);
  assert.equal(current.published.length, 0);
});

test('active snapshot exposes only published records, never implicit preview seeds', () => {
  const snapshot = buildSnapshot(dataset, active());
  assert.equal(snapshot.products.length, 0);
  assert.equal(snapshot.cards.length, 0);
  assert.equal(snapshot.release.latestPublishedAt, null);
});

for (const [name, change, reason] of [
  ['preview mode', state => { state.mode = 'preview'; }, 'preview-mode'],
  ['pause', state => { state.paused = true; }, 'paused'],
  ['publication approval', state => { state.approvals.publication = false; }, 'publication-not-approved'],
  ['image-rights approval', state => { state.approvals.imageRights = false; }, 'image-rights-not-approved'],
  ['absent approvals', state => { delete state.approvals; }, 'publication-not-approved'],
  ['absent image approval', state => { delete state.approvals.imageRights; }, 'image-rights-not-approved'],
  ['truthy publication approval', state => { state.approvals.publication = 'true'; }, 'publication-not-approved'],
  ['truthy image approval', state => { state.approvals.imageRights = 1; }, 'image-rights-not-approved']
]) {
  test(`${name} blocks publication with an unchanged, explicitly no-op candidate`, () => {
    const state = active();
    change(state);
    const before = copy(state);
    const candidate = prepareBatch(dataset, state, { now: FIRST });
    assert.equal(candidate.changed, false);
    assert.equal(candidate.reason, reason);
    assert.deepEqual(candidate.productIds, []);
    assert.deepEqual(candidate.nextState, before);
    assert.deepEqual(state, before);
    assert.equal(validateCandidate(state, candidate), true);
    assert.deepEqual(buildSnapshot(dataset, candidate.nextState), buildSnapshot(dataset, state));
  });
}

test('first active batch contains all eight seeds, with real preparation timestamps', () => {
  const state = active();
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  assert.equal(candidate.changed, true);
  assert.equal(candidate.reason, 'initial-seed-batch');
  assert.equal(candidate.baseRevision, 0);
  assert.equal(candidate.nextState.revision, 1);
  assert.deepEqual(candidate.productIds, state.seedProductIds);
  assert.equal(candidate.nextState.published.length, 8);
  assert.deepEqual(candidate.nextState.pendingProductIds, state.pendingProductIds);
  assert.equal(candidate.nextState.events.length, 1);
  assert.ok(candidate.nextState.published.every(record => record.firstPublishedAt === FIRST && record.updatedAt === FIRST));
  assert.equal(state.published.length, 0);
  const snapshot = buildSnapshot(dataset, candidate.nextState);
  assert.equal(snapshot.release.latestPublishedAt, FIRST);
  assert.equal(snapshot.products.length, 8);
  assert.equal(snapshot.release.events[0].publishedAt, FIRST);
});

test('later daily batch adds at most two parents and all sibling styles atomically', () => {
  const state = commit(active(), FIRST);
  const candidate = prepareBatch(dataset, state, { now: SECOND });
  assert.equal(candidate.reason, 'daily-batch');
  assert.deepEqual(candidate.productIds, state.pendingProductIds.slice(0, 2));
  assert.equal(candidate.nextState.published.length, 10);
  assert.equal(candidate.nextState.pendingProductIds.length, 29);
  assert.deepEqual(candidate.nextState.published.slice(0, 8), state.published);
  const snapshot = buildSnapshot(dataset, candidate.nextState);
  for (const id of candidate.productIds) {
    assert.deepEqual(snapshot.cards.filter(card => card.productId === id), dataset.cards.filter(card => card.productId === id));
  }
  for (const id of candidate.nextState.pendingProductIds) assert.ok(!JSON.stringify(snapshot).includes(id));
  assert.ok(snapshot.release.events.every(event => event.productIds.every(id => snapshot.products.some(product => product.productId === id))));
});

test('repeated jobs during the same Shanghai day are idempotent, including the seed day', () => {
  let state = commit(active(), FIRST);
  for (const now of [FIRST, '2026-12-01T15:59:59.999Z']) {
    const candidate = prepareBatch(dataset, state, { now });
    assert.equal(candidate.changed, false);
    assert.equal(candidate.reason, 'already-published-today');
    assert.deepEqual(candidate.nextState, state);
  }
  state = commit(state, SECOND);
  const candidate = prepareBatch(dataset, state, { now: '2026-12-02T12:00:00Z' });
  assert.equal(candidate.changed, false);
  assert.equal(candidate.reason, 'already-published-today');
});

test('Shanghai midnight, not UTC midnight, opens the next two-parent batch', () => {
  const before = '2026-12-01T15:59:59.999Z';
  const after = '2026-12-01T16:00:00.000Z';
  const state = commit(active(), before);
  assert.equal(localDay(before), '2026-12-01');
  assert.equal(localDay(after), '2026-12-02');
  const candidate = prepareBatch(dataset, state, { now: after });
  assert.equal(candidate.changed, true);
  assert.equal(candidate.productIds.length, 2);
});

test('missed days never trigger catch-up floods', () => {
  const state = commit(active(), FIRST);
  const candidate = prepareBatch(dataset, state, { now: '2027-03-01T00:17:00.000Z' });
  assert.equal(candidate.productIds.length, 2);
  assert.equal(candidate.nextState.published.length, 10);
});

test('pause after publication preserves all history and queue state', () => {
  const state = { ...commit(active(), FIRST), paused: true };
  const candidate = prepareBatch(dataset, state, { now: SECOND });
  assert.equal(candidate.reason, 'paused');
  assert.deepEqual(candidate.nextState, state);
});

test('queue exhausts at 39 parents/838 styles; final single parent and later jobs are honest no-ops', () => {
  let state = commit(active(), FIRST);
  const batchSizes = [];
  for (let index = 1; state.pendingProductIds.length; index += 1) {
    const now = new Date(Date.parse(FIRST) + index * 86400000).toISOString();
    const candidate = prepareBatch(dataset, state, { now });
    batchSizes.push(candidate.productIds.length);
    state = finalizeBatch(state, candidate, { deployedAt: now, deploymentUrl: RECEIPT.deploymentUrl });
  }
  assert.equal(batchSizes.length, 16);
  assert.deepEqual(batchSizes.slice(0, -1), Array(15).fill(2));
  assert.equal(batchSizes.at(-1), 1);
  const snapshot = buildSnapshot(dataset, state);
  assert.equal(snapshot.products.length, 39);
  assert.equal(snapshot.cards.length, 838);
  assert.equal(snapshot.release.pendingCount, 0);
  const candidate = prepareBatch(dataset, state, { now: '2027-01-01T00:17:00.000Z' });
  assert.equal(candidate.changed, false);
  assert.equal(candidate.reason, 'exhausted');
  assert.deepEqual(candidate.nextState, state);
});

for (const value of [undefined, null, 123, '', 'tomorrow', '2026-12-01', '2026-12-01T00:17:00',
  '2026-02-30T00:17:00Z', '2026-13-01T00:17:00Z', '2026-12-01T24:00:00Z',
  '2026-12-01T00:60:00Z', '2026-12-01T00:00:00+24:00', new Date(NaN)]) {
  test(`invalid actual timestamp is rejected: ${String(value)}`, () => {
    assert.throws(() => prepareBatch(dataset, active(), { now: value }), /Invalid now/);
  });
}

test('valid offset times and Date objects normalize to real UTC ISO instants', () => {
  assert.equal(normalizeTimestamp('2026-12-01T08:17:00+08:00'), FIRST);
  assert.equal(normalizeTimestamp(new Date(FIRST)), FIRST);
  assert.equal(normalizeTimestamp('2024-02-29T00:00:00Z'), '2024-02-29T00:00:00.000Z');
  assert.equal(prepareBatch(dataset, active(), { now: '2026-12-01T08:17:00+08:00' }).preparedAt, FIRST);
});

test('backdated preparations cannot introduce out-of-order publication history', () => {
  const state = commit(active(), FIRST);
  assert.throws(() => prepareBatch(dataset, state, { now: '2026-11-30T00:17:00Z' }), /cannot precede/);
});

test('finalization needs a real receipt, adds it only after success, and keeps input ledgers unchanged', () => {
  const state = active();
  const before = copy(state);
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  const candidateBefore = copy(candidate);
  const finalized = finalizeBatch(state, candidate, RECEIPT);
  assert.equal(finalized.revision, 1);
  assert.equal(finalized.events[0].deployedAt, RECEIPT.deployedAt);
  assert.equal(finalized.events[0].deploymentUrl, RECEIPT.deploymentUrl);
  assert.deepEqual(state, before);
  assert.deepEqual(candidate, candidateBefore);
  assert.ok(!Object.hasOwn(candidate.nextState.events[0], 'deployedAt'));
  assert.equal(buildSnapshot(dataset, finalized).products[0].firstPublishedAt, FIRST);
});

test('receipt at exactly the preparation instant and a preview subdomain are accepted', () => {
  const state = active();
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  assert.equal(finalizeBatch(state, candidate, { deployedAt: FIRST, deploymentUrl: 'https://abc123.footwear-preview.pages.dev' }).events[0].deployedAt, FIRST);
});

for (const deploymentUrl of [undefined, '', 'http://footwear.pages.dev', 'https://pages.dev',
  'https://footwear.pages.dev.evil.example', 'https://example.com', 'https://user:pass@footwear.pages.dev',
  'https://footwear.pages.dev:8443', 'not-a-url']) {
  test(`invalid deployment URL cannot finalize: ${String(deploymentUrl)}`, () => {
    const state = active();
    const before = copy(state);
    const candidate = prepareBatch(dataset, state, { now: FIRST });
    assert.throws(() => finalizeBatch(state, candidate, { ...RECEIPT, deploymentUrl }), /deployment URL|Deployment URL/);
    assert.deepEqual(state, before);
  });
}

test('missing, invalid or earlier deployedAt timestamps fail without changing state', () => {
  const state = active();
  const before = copy(state);
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  for (const deployedAt of [undefined, 'bad', '2026-02-30T00:00:00Z', '2026-12-01T00:16:59.999Z']) {
    assert.throws(() => finalizeBatch(state, candidate, { ...RECEIPT, deployedAt }), /deployedAt|at or after/);
  }
  assert.deepEqual(state, before);
});

test('optimistic baseRevision rejects stale or replayed candidates', () => {
  const state = active();
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  const finalized = finalizeBatch(state, candidate, RECEIPT);
  assert.throws(() => finalizeBatch(finalized, candidate, RECEIPT), /baseRevision/);
  assert.throws(() => finalizeBatch({ ...state, revision: 9 }, candidate, RECEIPT), /baseRevision/);
});

for (const [name, mutate] of [
  ['batch IDs', candidate => { candidate.productIds[0] = candidate.nextState.pendingProductIds[0]; }],
  ['published IDs', candidate => { candidate.nextState.published[0].productId = 'future'; }],
  ['dropped sibling parent', candidate => { candidate.nextState.published.pop(); }],
  ['queue edits', candidate => { candidate.nextState.pendingProductIds.reverse(); }],
  ['published dates', candidate => { candidate.nextState.published[0].firstPublishedAt = SECOND; }],
  ['extra events', candidate => { candidate.nextState.events.push(copy(candidate.nextState.events[0])); }],
  ['next revision', candidate => { candidate.nextState.revision = 123; }],
  ['approval bypass', candidate => { candidate.nextState.approvals.imageRights = false; }],
  ['pause edits', candidate => { candidate.nextState.paused = true; }],
  ['mode edits', candidate => { candidate.nextState.mode = 'preview'; }],
  ['reason edits', candidate => { candidate.reason = 'invented'; }],
  ['preparedAt edits', candidate => { candidate.preparedAt = SECOND; }],
  ['extra candidate payload', candidate => { candidate.untrusted = true; }]
]) {
  test(`candidate tamper protection rejects ${name}`, () => {
    const state = active();
    const before = copy(state);
    const candidate = prepareBatch(dataset, state, { now: FIRST });
    mutate(candidate);
    assert.throws(() => finalizeBatch(state, candidate, RECEIPT), /Candidate|candidate/);
    assert.deepEqual(state, before);
  });
}

test('changed canonical gates invalidate a previously prepared candidate even at the same revision', () => {
  const state = active();
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  assert.throws(() => finalizeBatch({ ...state, paused: true }, candidate, RECEIPT), /tampered or stale/);
  assert.throws(() => finalizeBatch({ ...state, approvals: { publication: true, imageRights: false } }, candidate, RECEIPT), /tampered or stale/);
});

test('a no-op cannot be changed into an active candidate or finalized', () => {
  const state = initial();
  const candidate = prepareBatch(dataset, state, { now: FIRST });
  assert.throws(() => finalizeBatch(state, candidate, RECEIPT), /unchanged/);
  candidate.changed = true;
  assert.throws(() => finalizeBatch(state, candidate, RECEIPT), /tampered or stale/);
});

test('invalid state partitions, gates, limits and future events fail safely', () => {
  for (const change of [
    state => { state.pendingProductIds.reverse(); },
    state => { state.pendingProductIds.pop(); },
    state => { state.seedProductIds[0] = state.pendingProductIds[0]; },
    state => { state.dailyLimit = 100; },
    state => { state.timezone = 'UTC'; },
    state => { state.mode = 'unknown'; },
    state => { state.events.push({ type: 'release', publishedAt: FIRST, productIds: [state.pendingProductIds[0]] }); }
  ]) {
    const state = active();
    change(state);
    assert.throws(() => prepareBatch(dataset, state, { now: FIRST }));
  }
});

test('CLI init is absent-only; status is truthful; prepare writes an explicit no-op candidate without changing ledger', async () => {
  await temp(async directory => {
    const statePath = path.join(directory, 'state.json');
    const output = path.join(directory, 'candidate.json');
    let result = cli(['init', '--state', statePath]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).changed, true);
    const bytes = await readFile(statePath, 'utf8');
    result = cli(['init', '--state', statePath]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).reason, 'state-exists');
    assert.equal(await readFile(statePath, 'utf8'), bytes);
    result = cli(['status', '--state', statePath]);
    assert.equal(result.status, 0, result.stderr);
    const status = JSON.parse(result.stdout);
    assert.equal(status.visibleParentCount, 8);
    assert.equal(status.pendingProductCount, 31);
    assert.equal(status.publishedProductCount, 0);
    result = cli(['prepare', '--state', statePath, '--output', output, '--at', FIRST]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).changed, false);
    const candidate = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(candidate.reason, 'preview-mode');
    assert.deepEqual(buildSnapshot(dataset, candidate.nextState), buildSnapshot(dataset, JSON.parse(bytes)));
    assert.equal(await readFile(statePath, 'utf8'), bytes);
  });
});

test('CLI failed deploy/finalization leaves temp ledger byte-identical; valid receipt commits exactly once', async () => {
  await temp(async directory => {
    const statePath = path.join(directory, 'state.json');
    const candidatePath = path.join(directory, 'candidate.json');
    await save(statePath, active());
    const before = await readFile(statePath, 'utf8');
    let result = cli(['prepare', '--state', statePath, '--output', candidatePath, '--at', FIRST]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).changed, true);
    // A failed deploy makes no finalize call. Preparing alone cannot advance it.
    assert.equal(await readFile(statePath, 'utf8'), before);
    result = cli(['finalize', '--state', statePath, '--candidate', candidatePath, '--deployment-url', 'https://wrong.example', '--at', RECEIPT.deployedAt]);
    assert.equal(result.status, 1);
    assert.equal(await readFile(statePath, 'utf8'), before);
    result = cli(['finalize', '--state', statePath, '--deployment-url', RECEIPT.deploymentUrl, '--at', RECEIPT.deployedAt], { SHOES_RELEASE_CANDIDATE: candidatePath });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).revision, 1);
    const committed = await readFile(statePath, 'utf8');
    assert.equal(JSON.parse(committed).published.length, 8);
    result = cli(['finalize', '--state', statePath, '--candidate', candidatePath, '--deployment-url', RECEIPT.deploymentUrl, '--at', RECEIPT.deployedAt]);
    assert.equal(result.status, 1);
    assert.match(JSON.parse(result.stderr).error, /baseRevision/);
    assert.equal(await readFile(statePath, 'utf8'), committed);
  });
});

test('CLI rejects missing/unknown/duplicate arguments, invalid timestamps and protected output paths', async () => {
  await temp(async directory => {
    const statePath = path.join(directory, 'state.json');
    const output = path.join(directory, 'candidate.json');
    await save(statePath, active());
    const before = await readFile(statePath, 'utf8');
    for (const args of [
      [], ['unknown'], ['status', '--unknown', 'x'], ['status', '--state'],
      ['status', '--state', statePath, '--state', statePath],
      ['prepare', '--state', statePath],
      ['prepare', '--state', statePath, '--output', output, '--at', 'not-time'],
      ['prepare', '--state', statePath, '--output', statePath, '--at', FIRST],
      ['prepare', '--state', statePath, '--output', sourcePath, '--at', FIRST],
      ['finalize', '--state', statePath],
      ['finalize', '--state', statePath, '--candidate', output],
      ['init', '--state', sourcePath]
    ]) {
      const result = cli(args);
      assert.equal(result.status, 1, `Expected invalid args: ${args.join(' ')}`);
      assert.equal(typeof JSON.parse(result.stderr).error, 'string');
    }
    assert.equal(await readFile(statePath, 'utf8'), before);
  });
});

test('CLI help and real-clock default work on temporary files without activating canonical preview', async () => {
  const result = cli(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /SHOES_RELEASE_CANDIDATE/);
  await temp(async directory => {
    const statePath = path.join(directory, 'state.json');
    const output = path.join(directory, 'candidate.json');
    await save(statePath, initial());
    const before = Date.now();
    const prepared = cli(['prepare', '--state', statePath, '--output', output]);
    const after = Date.now();
    assert.equal(prepared.status, 0, prepared.stderr);
    const candidate = JSON.parse(await readFile(output, 'utf8'));
    assert.ok(Date.parse(candidate.preparedAt) >= before && Date.parse(candidate.preparedAt) <= after);
    assert.equal(candidate.changed, false);
  });
});

test('all tests preserve original source bytes and the canonical ledger; no render is invoked', async () => {
  assert.equal(await readFile(sourcePath, 'utf8'), sourceBytes);
  assert.equal(await readFile(canonicalPath, 'utf8'), canonicalBytes);
});
