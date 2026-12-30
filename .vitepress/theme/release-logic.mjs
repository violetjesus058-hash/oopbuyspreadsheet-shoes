import { isDeepStrictEqual } from 'node:util';

export const TIMEZONE = 'Asia/Shanghai';
export const DAILY_LIMIT = 2;
const PRIORITIES = ['wd_7874051689', 'wd_7874063629', 'wd_7876922630'];
// Deliberately omit source issue lists and any unrecognized metadata: they can
// contain unreleased parent/card identities even when the catalogue is filtered.
const SAFE_META = ['schemaVersion', 'siteId', 'sourceSha256', 'model', 'status', 'priceNote', 'linkNote'];
const clone = value => structuredClone(value);
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const same = (a, b) => isDeepStrictEqual(a, b);
const uniqueIds = values => Array.isArray(values) && values.every(id => typeof id === 'string' && id.length > 0) && new Set(values).size === values.length;

/** Accept an actual ISO instant, with an explicit timezone; reject rolled dates. */
export function normalizeTimestamp(value, label = 'timestamp') {
  if (value instanceof Date) {
    assert(Number.isFinite(value.getTime()), `Invalid ${label}: expected a valid ISO timestamp`);
    return value.toISOString();
  }
  assert(typeof value === 'string', `Invalid ${label}: expected an ISO timestamp`);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  assert(match, `Invalid ${label}: expected an ISO timestamp with timezone`);
  const [, year, month, day, hour, minute, second, , offset] = match;
  const calendar = new Date(0);
  calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  assert(calendar.getUTCFullYear() === Number(year) && calendar.getUTCMonth() === Number(month) - 1 && calendar.getUTCDate() === Number(day), `Invalid ${label}: calendar date`);
  assert(Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60, `Invalid ${label}: clock time`);
  if (offset !== 'Z') assert(Number(offset.slice(1, 3)) < 24 && Number(offset.slice(4)) < 60, `Invalid ${label}: timezone offset`);
  const instant = new Date(value);
  assert(Number.isFinite(instant.getTime()), `Invalid ${label}: ISO timestamp`);
  return instant.toISOString();
}

export function localDay(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(normalizeTimestamp(value)));
  const part = type => parts.find(entry => entry.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function validateDataset(dataset) {
  assert(dataset && Array.isArray(dataset.products) && Array.isArray(dataset.cards), 'Dataset requires products and cards arrays');
  assert(uniqueIds(dataset.products.map(product => product.productId)), 'Dataset product IDs must be unique');
  const ids = new Set(dataset.products.map(product => product.productId));
  assert(dataset.products.every(product => typeof product.category?.l2 === 'string' && product.category.l2.length), 'Every product requires category.l2');
  assert(uniqueIds(dataset.cards.map(card => card.cardId)), 'Dataset card IDs must be unique');
  assert(dataset.cards.every(card => ids.has(card.productId)), 'Every card must belong to a known parent');
}

/** Source category order, then source parent order, are the stable tie-breakers. */
export function createInitialState(dataset) {
  validateDataset(dataset);
  const groups = new Map();
  for (const product of dataset.products) {
    if (!groups.has(product.category.l2)) groups.set(product.category.l2, []);
    groups.get(product.category.l2).push(product.productId);
  }
  const seedProductIds = [];
  const remaining = [];
  for (const ids of groups.values()) {
    const preferred = PRIORITIES.filter(id => ids.includes(id));
    const seeds = [...preferred, ...ids.filter(id => !preferred.includes(id))].slice(0, 2);
    seedProductIds.push(...seeds);
    remaining.push(ids.filter(id => !seeds.includes(id)));
  }
  const pendingProductIds = [];
  for (let index = 0; remaining.some(ids => index < ids.length); index += 1) {
    for (const ids of remaining) if (index < ids.length) pendingProductIds.push(ids[index]);
  }
  return {
    version: 1, revision: 0, mode: 'preview', paused: false,
    timezone: TIMEZONE, dailyLimit: DAILY_LIMIT,
    approvals: { publication: false, imageRights: false },
    seedProductIds, pendingProductIds, published: [], events: []
  };
}

function validateState(state, dataset) {
  assert(state && state.version === 1, 'Unsupported release state version');
  assert(Number.isSafeInteger(state.revision) && state.revision >= 0, 'Invalid state revision');
  assert(['preview', 'active'].includes(state.mode), 'Invalid release mode');
  assert(typeof state.paused === 'boolean', 'paused must be boolean');
  assert(state.timezone === TIMEZONE && state.dailyLimit === DAILY_LIMIT, 'Release timezone and daily limit must remain Asia/Shanghai and 2');
  // Missing/nonboolean approval values are unapproved, not implicit consent.
  // The initial ledger always writes both booleans explicitly.
  assert(uniqueIds(state.seedProductIds) && uniqueIds(state.pendingProductIds), 'Seed and pending IDs must be unique arrays');
  assert(Array.isArray(state.published) && uniqueIds(state.published.map(record => record.productId)), 'Published IDs must be unique');
  assert(Array.isArray(state.events), 'Release events must be an array');
  const publishedIds = state.published.map(record => record.productId);
  const published = new Map(state.published.map(record => [record.productId, record]));
  const seeds = new Set(state.seedProductIds);
  assert(state.pendingProductIds.every(id => !seeds.has(id) && !published.has(id)), 'Pending IDs cannot overlap seeds or published parents');
  assert(!publishedIds.length || (publishedIds.length >= seeds.size && same(publishedIds.slice(0, seeds.size), state.seedProductIds)), 'Initial publication must include all seeds atomically');
  const eventIds = [];
  const days = new Set();
  let previousTime = null;
  for (const [index, event] of state.events.entries()) {
    assert(event && uniqueIds(event.productIds) && event.productIds.length > 0, 'Event requires unique parent IDs');
    const time = normalizeTimestamp(event.publishedAt, 'event publishedAt');
    assert(!previousTime || time >= previousTime, 'Events must be chronological');
    const day = localDay(time);
    assert(!days.has(day), 'Only one release batch is allowed per local day');
    days.add(day);
    previousTime = time;
    assert(index === 0 ? event.type === 'initial' && same(event.productIds, state.seedProductIds) : event.type === 'release' && event.productIds.length <= DAILY_LIMIT, 'Invalid initial or daily release batch');
    assert(event.productIds.every(id => published.has(id) && published.get(id).firstPublishedAt === time), 'Event must match visible publication records');
    if (event.deployedAt !== undefined || event.deploymentUrl !== undefined) {
      assert(normalizeTimestamp(event.deployedAt, 'event deployedAt') >= time, 'Event deployment precedes preparation');
      validateDeploymentUrl(event.deploymentUrl);
    }
    eventIds.push(...event.productIds);
  }
  assert(same(eventIds, publishedIds), 'Publication records and event IDs must match in order');
  for (const record of state.published) {
    const first = normalizeTimestamp(record.firstPublishedAt, 'firstPublishedAt');
    const updated = normalizeTimestamp(record.updatedAt, 'updatedAt');
    assert(first === record.firstPublishedAt && updated === record.updatedAt && updated >= first, 'Publication dates must be canonical ISO timestamps with updatedAt >= firstPublishedAt');
  }
  assert(state.mode !== 'preview' || (!publishedIds.length && !state.events.length), 'Preview ledger cannot claim public history');
  if (dataset) {
    const initial = createInitialState(dataset);
    assert(same(state.seedProductIds, initial.seedProductIds), 'Seed IDs do not match the deterministic source seeds');
    const releasedPending = publishedIds.filter(id => !seeds.has(id));
    assert(same(releasedPending, initial.pendingProductIds.slice(0, releasedPending.length)), 'Published parents must follow the stable queue');
    assert(same(state.pendingProductIds, initial.pendingProductIds.slice(releasedPending.length)), 'Pending queue must preserve every remaining source parent');
  }
}

/** Projection never includes pending records, queue IDs or unsafe source metadata. */
export function buildSnapshot(dataset, state) {
  validateDataset(dataset);
  validateState(state, dataset);
  const records = new Map(state.published.map(record => [record.productId, record]));
  const visible = new Set(state.mode === 'preview' ? state.seedProductIds : records.keys());
  const products = dataset.products.filter(product => visible.has(product.productId)).map(product => ({
    ...clone(product),
    firstPublishedAt: records.get(product.productId)?.firstPublishedAt ?? null,
    updatedAt: records.get(product.productId)?.updatedAt ?? null
  }));
  const cards = dataset.cards.filter(card => visible.has(card.productId)).map(clone);
  const meta = {};
  for (const key of SAFE_META) if (Object.hasOwn(dataset.meta ?? {}, key)) meta[key] = clone(dataset.meta[key]);
  meta.productCount = products.length;
  meta.cardCount = cards.length;
  const events = state.mode === 'preview' ? [] : state.events.map(event => ({
    type: event.type, publishedAt: event.publishedAt, productIds: [...event.productIds],
    ...(event.deployedAt === undefined ? {} : { deployedAt: event.deployedAt, deploymentUrl: event.deploymentUrl })
  }));
  return {
    meta, siteConfig: clone(dataset.siteConfig ?? {}), products, cards,
    release: {
      mode: state.mode, timezone: state.timezone, dailyLimit: state.dailyLimit,
      parentCount: products.length, styleCount: cards.length,
      pendingCount: state.pendingProductIds.length, events,
      latestPublishedAt: events.at(-1)?.publishedAt ?? null
    }
  };
}

// This state-only transition is also replayed during finalization, so edits to
// the candidate's IDs, records, gates, revision or nextState are not trusted.
function transition(state, preparedAt) {
  let reason;
  if (state.mode !== 'active') reason = 'preview-mode';
  else if (state.paused) reason = 'paused';
  else if (state.approvals?.publication !== true) reason = 'publication-not-approved';
  else if (state.approvals?.imageRights !== true) reason = 'image-rights-not-approved';
  const previous = state.events.at(-1);
  if (!reason && previous) {
    assert(preparedAt >= previous.publishedAt, 'Preparation timestamp cannot precede the last publication');
    if (localDay(previous.publishedAt) === localDay(preparedAt)) reason = 'already-published-today';
  }
  const initial = state.published.length === 0;
  const productIds = reason ? [] : initial ? [...state.seedProductIds] : state.pendingProductIds.slice(0, DAILY_LIMIT);
  if (!reason && productIds.length === 0) reason = 'exhausted';
  const nextState = clone(state);
  if (!reason) {
    nextState.revision += 1;
    if (!initial) nextState.pendingProductIds = state.pendingProductIds.slice(productIds.length);
    nextState.published.push(...productIds.map(productId => ({ productId, firstPublishedAt: preparedAt, updatedAt: preparedAt })));
    nextState.events.push({ type: initial ? 'initial' : 'release', publishedAt: preparedAt, productIds: [...productIds] });
  }
  return {
    version: 1, changed: !reason, reason: reason ?? (initial ? 'initial-seed-batch' : 'daily-batch'),
    baseRevision: state.revision, preparedAt, productIds, nextState
  };
}

export function prepareBatch(dataset, state, { now } = {}) {
  validateDataset(dataset);
  validateState(state, dataset);
  return transition(state, normalizeTimestamp(now, 'now'));
}

/** Recompute rather than trusting a deserialized candidate, including no-ops. */
export function validateCandidate(state, candidate) {
  validateState(state);
  assert(candidate && candidate.version === 1 && typeof candidate.changed === 'boolean', 'Invalid release candidate');
  assert(candidate.baseRevision === state.revision, 'Candidate baseRevision does not match canonical revision');
  const preparedAt = normalizeTimestamp(candidate.preparedAt, 'candidate preparedAt');
  assert(preparedAt === candidate.preparedAt, 'Candidate preparedAt must be canonical ISO');
  assert(same(candidate, transition(state, preparedAt)), 'Candidate does not match the canonical release transition (tampered or stale)');
  return true;
}

function validateDeploymentUrl(value) {
  assert(typeof value === 'string', 'A deployment URL is required');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid deployment URL'); }
  assert(url.protocol === 'https:' && !url.username && !url.password && !url.port && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+pages\.dev$/i.test(url.hostname), 'Deployment URL must be HTTPS on a *.pages.dev host');
  return url.href;
}

/** Call ONLY after a successful deploy; this function performs no deployment. */
export function finalizeBatch(state, candidate, { deployedAt, deploymentUrl } = {}) {
  validateCandidate(state, candidate);
  assert(candidate.changed, 'Cannot finalize an unchanged candidate');
  const time = normalizeTimestamp(deployedAt, 'deployedAt');
  assert(time >= candidate.preparedAt, 'Deployment timestamp must be at or after candidate preparation');
  const url = validateDeploymentUrl(deploymentUrl);
  const finalized = clone(candidate.nextState);
  Object.assign(finalized.events.at(-1), { deployedAt: time, deploymentUrl: url });
  validateState(finalized);
  return finalized;
}
