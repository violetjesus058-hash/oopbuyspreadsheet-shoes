import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { createSSRApp } from 'vue';
import {
  GUIDE_PATHS, guideHref, readGuideContext, guideRecommendations,
} from '../.vitepress/theme/internal-navigation.mjs';
import { productPath, styleDetailUrl, safeReturnPath } from '../.vitepress/theme/shoe-detail-logic.mjs';
import { createInitialState, buildSnapshot } from '../.vitepress/theme/release-logic.mjs';

const snapshotUrl = new URL('../.vitepress/theme/data/shoes-release-snapshot.json', import.meta.url);
const snapshotText = readFileSync(snapshotUrl, 'utf8');
const dataset = JSON.parse(snapshotText);
function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
deepFreeze(dataset);
const originalData = JSON.stringify(dataset);
const { products, cards } = dataset;
const productsById = Object.fromEntries(products.map(product => [product.productId, product]));
const availableIds = new Set(products.map(product => product.productId));
const availableStyles = new Set(cards.map(card => card.cardId));
const firstProduct = products[0];
const firstCard = cards.find(card => card.productId === firstProduct.productId);
const foreignCard = cards.find(card => card.productId !== firstProduct.productId);
const futureItem = '999999999999999999';
const localUrl = href => new URL(href, 'https://footwear.invalid');
const queryFor = (item = firstProduct.weidianId, style = firstCard.cardId, from = '/style-preview') =>
  `?${new URLSearchParams({ item, style, from })}`;

after(() => {
  assert.equal(JSON.stringify(dataset), originalData, 'in-memory snapshot is unchanged');
  assert.equal(readFileSync(snapshotUrl, 'utf8'), snapshotText, 'snapshot file is unchanged');
});

test('current release snapshot counts track its available parents and complete styles', () => {
  assert.equal(products.length, dataset.release.parentCount);
  assert.equal(cards.length, dataset.release.styleCount);
  assert.equal(dataset.meta.productCount, products.length);
  assert.equal(dataset.meta.cardCount, cards.length);
  assert.equal(availableIds.size, products.length);
  assert.equal(availableStyles.size, cards.length);
  assert.ok(!products.some(product => String(product.weidianId) === futureItem));
});

test('GUIDE_PATHS is the exact immutable four-route allowlist', () => {
  assert.deepEqual(GUIDE_PATHS, ['/fit-guide', '/style-guide', '/shipping-guide', '/guide']);
  assert.ok(Object.isFrozen(GUIDE_PATHS));
});

test('guideHref validates parent/style ownership and emits only local guide context', () => {
  for (const path of GUIDE_PATHS) {
    const url = localUrl(guideHref(path, firstProduct, firstCard));
    assert.equal(url.origin, 'https://footwear.invalid');
    assert.equal(url.pathname, path);
    assert.equal(url.searchParams.get('item'), String(firstProduct.weidianId));
    assert.equal(url.searchParams.get('style'), firstCard.cardId);
    assert.equal(url.searchParams.get('from'), '/style-preview');
    assert.deepEqual([...url.searchParams.keys()], ['item', 'style', 'from']);
  }
  for (const product of [null, {}, { ...firstProduct, productId: 'wd_123' },
    { ...firstProduct, weidianId: '123/456' }]) {
    assert.equal(guideHref('/fit-guide', product, firstCard), null);
  }
  for (const card of [null, {}, foreignCard, { ...firstCard, cardId: foreignCard.cardId },
    { ...firstCard, cardId: 'other' }, { ...firstCard, cardId: `${firstProduct.productId}__style_\ud800` }]) {
    assert.equal(guideHref('/fit-guide', firstProduct, card), null);
  }
});

test('guideHref uses URLSearchParams encoding without inventing source identities', () => {
  const product = { productId: 'wd_123', weidianId: 123 };
  const card = { productId: 'wd_123', cardId: 'wd_123__style_a &?/#中文' };
  const from = '/style-preview?query=a%20b&plus=a+b&literal=%26#full-pilot-results';
  const expected = new URLSearchParams({ item: '123', style: card.cardId, from });
  assert.equal(guideHref('/style-guide', product, card, from), `/style-guide?${expected}`);
  assert.equal(localUrl(guideHref('/style-guide', product, card, from)).searchParams.get('style'), card.cardId);
});

test('guide helpers reject external, normalized, suffixed and unknown guide destinations', () => {
  for (const path of [null, undefined, '', '/', '/about', '/future-guide', '/fit-guide/',
    '/fit-guide.html', '/FIT-GUIDE', '/guide?item=1', '/guide#notes', '//evil.example/guide',
    'https://evil.example/guide', '/x/../guide', '/%67uide']) {
    assert.equal(guideHref(path, firstProduct, firstCard), null);
    assert.deepEqual(guideRecommendations(dataset, path), []);
  }
});

test('every released style round-trips exactly through every guide with original list state', () => {
  const from = '/style-preview?query=Nike%20AF1&brand=Nike&category=casual_shoes&page=3&query=again&empty=&plus=a+b#full-pilot-results';
  for (const card of cards) {
    const product = productsById[card.productId];
    for (const path of GUIDE_PATHS) {
      const href = guideHref(path, product, card, from);
      const context = readGuideContext(localUrl(href).search, dataset);
      assert.strictEqual(context.product, product);
      assert.strictEqual(context.card, card);
      assert.equal(context.returnPath, from);
      const detail = localUrl(context.detailHref);
      assert.equal(detail.pathname, productPath(product));
      assert.equal(detail.searchParams.get('style'), card.cardId);
      assert.equal(detail.searchParams.get('from'), from);
      assert.deepEqual([...detail.searchParams.keys()], ['style', 'from']);
    }
  }
});

test('readGuideContext accepts a query with or without the leading question mark', () => {
  const query = queryFor();
  assert.deepEqual(readGuideContext(query, dataset), readGuideContext(query.slice(1), dataset));
});

test('foreign and unknown styles fall back only to the first valid sibling', () => {
  for (const product of products) {
    const first = cards.find(card => card.productId === product.productId);
    const foreign = cards.find(card => card.productId !== product.productId);
    for (const style of [foreign.cardId, 'unknown-style', `${product.productId}__style_future`, '']) {
      const context = readGuideContext(queryFor(product.weidianId, style), dataset);
      assert.strictEqual(context.product, product);
      assert.strictEqual(context.card, first);
      assert.equal(localUrl(context.detailHref).searchParams.get('style'), first.cardId);
    }
    assert.strictEqual(readGuideContext(`?item=${product.weidianId}`, dataset).card, first);
  }
});

test('unknown, withheld, mismatched and malformed item identities cannot create context', () => {
  for (const item of [futureItem, firstProduct.productId, '', 'undefined', '__proto__',
    '123/456', '123?x', ` ${firstProduct.weidianId}`, `${firstProduct.weidianId}/..`]) {
    assert.equal(readGuideContext(queryFor(item), dataset), null);
  }
  assert.equal(readGuideContext(`?style=${firstCard.cardId}`, dataset), null);
  const unavailable = deepFreeze({ products: products.slice(1), cards });
  assert.equal(readGuideContext(queryFor(), unavailable), null, 'orphan style cannot expose a withheld parent');
});

test('query parsing is bounded and malformed or ambiguous context fails gracefully', () => {
  for (const search of [undefined, null, {}, [], 123, '', '?', '?item=%', '?item=%E0%A4%A',
    '?item=1#bad', '?item=1\\x', '?item=1\n', 'https://evil.example/?item=1',
    `?${'x'.repeat(8192)}`, `${queryFor()}&item=${firstProduct.weidianId}`,
    `${queryFor()}&style=${firstCard.cardId}`, `${queryFor()}&from=%2Fguide`]) {
    assert.equal(readGuideContext(search, dataset), null);
  }
  const prefix = `${queryFor()}&ignored=`;
  const boundary = prefix + 'a'.repeat(8192 - prefix.length);
  assert.equal(boundary.length, 8192);
  assert.ok(readGuideContext(boundary, dataset));
  assert.equal(readGuideContext(`${boundary}a`, dataset), null);
});

test('absent or unsafe original returns use the existing safe local fallback', () => {
  const unsafe = ['https://evil.example/style-preview', '//evil.example', 'javascript:alert(1)',
    '/unknown', '/shoes/123', '/guide/../about', '/%2f%2fevil.example', '/guide#external',
    '/style-preview?query=%', '/style-preview?query=%0A', '/style-preview?x=\\evil',
    `/style-preview?query=${'a'.repeat(2048)}`];
  for (const from of unsafe) {
    const context = readGuideContext(queryFor(firstProduct.weidianId, firstCard.cardId, from), dataset);
    assert.ok(context);
    assert.equal(context.returnPath, '/style-preview');
    assert.equal(localUrl(context.detailHref).searchParams.get('from'), '/style-preview');
    const outbound = localUrl(guideHref('/guide', firstProduct, firstCard, from));
    assert.equal(outbound.searchParams.get('from'), '/style-preview');
  }
  assert.equal(readGuideContext(`?item=${firstProduct.weidianId}`, dataset).returnPath, '/style-preview');
});

test('all four guide returns are allowed and remain exact through the guide loop', () => {
  for (const path of GUIDE_PATHS) {
    for (const from of [path, `${path}?note=a%20b&plus=a+b`]) {
      assert.equal(safeReturnPath(from), from);
      const context = readGuideContext(localUrl(guideHref(path, firstProduct, firstCard, from)).search, dataset);
      assert.equal(context.returnPath, from);
      assert.equal(localUrl(context.detailHref).searchParams.get('from'), from);
    }
  }
});

test('safe list, home and updates return queries and known anchors stay byte-for-byte exact', () => {
  for (const from of ['/?query=a%23b#style-sample', '/#home-updates', '/new-arrivals#catalogue-updates',
    '/style-preview?query=%E4%B8%AD%E6%96%87&literal=%25&url=https%3A%2F%2Fexample.com#full-pilot-results']) {
    const context = readGuideContext(localUrl(guideHref('/guide', firstProduct, firstCard, from)).search, dataset);
    assert.equal(context.returnPath, from);
    assert.equal(localUrl(context.detailHref).searchParams.get('from'), from);
  }
});

test('invalid or incomplete dataset inputs never produce context or recommendations', () => {
  for (const data of [null, undefined, {}, { products }, { cards }, { products: {}, cards },
    { products, cards: {} }, { products: [], cards }, { products, cards: [] }]) {
    assert.equal(readGuideContext(queryFor(), data), null);
    assert.deepEqual(guideRecommendations(data, '/guide'), []);
  }
});

test('contexts ignore invalid parent identities and invalid or cross-parent cards', () => {
  const fixture = deepFreeze({
    products: [null, {}, { ...firstProduct, productId: 'wrong' }, firstProduct],
    cards: [null, {}, { ...firstCard, cardId: foreignCard.cardId }, foreignCard, firstCard],
  });
  assert.strictEqual(readGuideContext(queryFor(), fixture).card, firstCard);
  assert.deepEqual(guideRecommendations(fixture, '/guide'), [firstCard]);
});

test('seed recommendations prefer the requested categories with stable parent order', () => {
  const source = JSON.parse(readFileSync(new URL('../.vitepress/theme/data/shoes-style-preview.json', import.meta.url), 'utf8'));
  const seed = deepFreeze(buildSnapshot(source, createInitialState(source)));
  assert.equal(seed.products.length, 8);
  assert.equal(seed.cards.length, 144);
  const seedParents = Object.fromEntries(seed.products.map(product => [product.productId, product]));
  const expected = {
    '/fit-guide': ['casual_shoes', 'casual_shoes', 'sneakers'],
    '/guide': ['casual_shoes', 'casual_shoes', 'sneakers'],
    '/style-guide': ['sneakers', 'sneakers', 'casual_shoes'],
    '/shipping-guide': ['boots', 'sneakers', 'sneakers'],
  };
  for (const path of GUIDE_PATHS) {
    const recommended = guideRecommendations(seed, path);
    assert.equal(recommended.length, 3);
    assert.deepEqual(recommended.map(card => seedParents[card.productId].category.l2), expected[path]);
    assert.deepEqual(recommended, guideRecommendations(seed, path));
  }
});

test('every guide offers three other available parents for every current parent', () => {
  for (const path of GUIDE_PATHS) {
    for (const product of products) {
      const recommended = guideRecommendations(dataset, path, product.productId);
      assert.equal(recommended.length, 3);
      assert.equal(new Set(recommended.map(card => card.productId)).size, 3);
      for (const card of recommended) {
        assert.notEqual(card.productId, product.productId);
        assert.ok(availableIds.has(card.productId));
        assert.ok(availableStyles.has(card.cardId));
        assert.strictEqual(card, cards.find(style => style.productId === card.productId));
        assert.ok(styleDetailUrl(card, productsById));
      }
    }
  }
});

function sparseFixture() {
  const parent = (id, category) => ({ productId: `wd_${id}`, weidianId: String(id), category: { l2: category } });
  const card = (id, suffix = 'first') => ({ productId: `wd_${id}`, cardId: `wd_${id}__style_${suffix}` });
  return deepFreeze({
    products: [parent(1, 'slippers'), parent(2, 'boots'), parent(3, 'slippers'),
      parent(4, 'football_boots'), parent(5, 'sneakers'), parent(6, 'casual_shoes'),
      parent(2, 'boots'), parent(7, 'casual_shoes')],
    cards: [card(99), card(4), card(3), card(1), card(3, 'second'), card(5),
      { productId: 'wd_2', cardId: 'foreign' }, card(2), card(6)],
  });
}

test('sparse categories fill from remaining parents deterministically, never card ordering', () => {
  const fixture = sparseFixture();
  const ids = path => guideRecommendations(fixture, path, null, 20).map(card => card.productId);
  assert.deepEqual(ids('/shipping-guide'), ['wd_2', 'wd_5', 'wd_1', 'wd_3', 'wd_4', 'wd_6']);
  assert.deepEqual(ids('/fit-guide'), ['wd_6', 'wd_5', 'wd_1', 'wd_2', 'wd_3', 'wd_4']);
  assert.deepEqual(ids('/style-guide'), ['wd_5', 'wd_6', 'wd_1', 'wd_2', 'wd_3', 'wd_4']);
  assert.deepEqual(guideRecommendations(fixture, '/guide', 'wd_6').map(card => card.productId), ['wd_5', 'wd_1', 'wd_2']);
  const noPreferred = deepFreeze({ products: fixture.products.filter(product => ['wd_1', 'wd_3', 'wd_4'].includes(product.productId)), cards: fixture.cards });
  assert.deepEqual(guideRecommendations(noPreferred, '/guide').map(card => card.productId), ['wd_1', 'wd_3', 'wd_4']);
  assert.equal(guideRecommendations(noPreferred, '/guide', 'wd_3').length, 2);
});

test('recommendation limits are nonnegative integers and never exceed available unique parents', () => {
  assert.equal(guideRecommendations(dataset, '/guide', null, 0).length, 0);
  assert.equal(guideRecommendations(dataset, '/guide', null, -5).length, 0);
  assert.equal(guideRecommendations(dataset, '/guide', null, 2.9).length, 2);
  assert.equal(guideRecommendations(dataset, '/guide', null, 1000).length, products.length);
  assert.equal(guideRecommendations(dataset, '/guide', firstProduct.productId, 1000).length, products.length - 1);
  for (const limit of [undefined, NaN, Infinity, -Infinity, '3', null]) {
    assert.equal(guideRecommendations(dataset, '/guide', null, limit).length, 3);
  }
});

test('a one-parent catalogue is honest about the lack of other recommendations', () => {
  const fixture = deepFreeze({ products: [firstProduct], cards: cards.filter(card => card.productId === firstProduct.productId) });
  assert.deepEqual(guideRecommendations(fixture, '/guide'), [firstCard]);
  assert.deepEqual(guideRecommendations(fixture, '/guide', firstProduct.productId), []);
});

test('guide-to-next-guide round trips preserve the same selected style and original return', () => {
  const selected = cards.filter(card => card.productId === firstProduct.productId).at(-1);
  const original = '/style-preview?query=AF1&brand=Nike&page=2#full-pilot-results';
  let context = { product: firstProduct, card: selected, returnPath: original };
  for (const path of GUIDE_PATHS) {
    context = readGuideContext(localUrl(guideHref(path, context.product, context.card, context.returnPath)).search, dataset);
    assert.strictEqual(context.card, selected);
    assert.equal(context.returnPath, original);
  }
});

test('logic and component browser imports cannot load the unreleased source or release ledger', () => {
  const component = readFileSync(new URL('../.vitepress/theme/GuideRecommendations.vue', import.meta.url), 'utf8');
  const logic = readFileSync(new URL('../.vitepress/theme/internal-navigation.mjs', import.meta.url), 'utf8');
  const imports = [...component.matchAll(/from\s+['"]([^'"]+\.json)['"]/g)].map(match => match[1]);
  assert.deepEqual(imports, ['./data/shoes-release-snapshot.json']);
  for (const source of [component, logic]) {
    assert.ok(!/shoes-style-preview\.json|shoes-release-state\.json/.test(source));
    assert.ok(!source.includes(futureItem));
  }
  assert.match(component, /onMounted\(/);
  assert.match(component, /watch\(\(\) => props\.guidePath/);
  assert.match(component, /addEventListener\('footwear:route-change', loadContext\)/);
  assert.match(component, /removeEventListener\('footwear:route-change', loadContext\)/);
  assert.match(component, /<style scoped>/);
  assert.ok(!/target\s*=/.test(component), 'guide navigation stays in the same tab');
});

test('initial server rendering has three real local cards and useful non-self onward links', async () => {
  // Compile and render entirely in memory with existing VitePress/Vue dependencies.
  // No dev server, build output, browser, network or additional files are needed.
  const require = createRequire(import.meta.url);
  const vitepressRequire = createRequire(require.resolve('vitepress'));
  const { parse, compileScript } = vitepressRequire('@vue/compiler-sfc');
  const { renderToString } = vitepressRequire('@vue/server-renderer');
  const componentUrl = new URL('../.vitepress/theme/GuideRecommendations.vue', import.meta.url);
  const source = readFileSync(componentUrl, 'utf8');
  const { descriptor, errors } = parse(source, { filename: componentUrl.pathname });
  assert.deepEqual(errors, []);
  let compiled = compileScript(descriptor, {
    id: 'guide-loop-test', inlineTemplate: true, templateOptions: { ssr: true },
  }).content;
  compiled = compiled.replace(/import dataset from ['"]\.\/data\/shoes-release-snapshot\.json['"];?/, `const dataset = ${JSON.stringify(dataset)};`);
  compiled = compiled.replace(/from (['"])([^'"]+)\1/g, (_, quote, specifier) => {
    const href = specifier.startsWith('.') ? new URL(specifier, componentUrl).href : import.meta.resolve(specifier);
    return `from ${quote}${href}${quote}`;
  });
  const { default: component } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
  for (const path of GUIDE_PATHS) {
    const html = await renderToString(createSSRApp(component, { guidePath: path }));
    assert.match(html, /class="guide-loop"/);
    assert.match(html, /id="guide-loop-title"/);
    assert.equal((html.match(/class="guide-item-card"/g) || []).length, 3);
    assert.ok(!html.includes('class="guide-return-context"'), 'SSR does not fabricate visitor context');
    assert.match(html, /class="guide-browse-all" href="\/style-preview"/);
    const nextHref = html.match(/class="guide-next-reading" href="([^"]+)"/)?.[1];
    assert.ok(GUIDE_PATHS.includes(nextHref));
    assert.notEqual(nextHref, path);
    const recommended = guideRecommendations(dataset, path);
    for (const card of recommended) {
      const url = localUrl(`${styleDetailUrl(card, productsById)}&${new URLSearchParams({ from: path })}`);
      const encoded = url.pathname + url.search.replaceAll('&', '&amp;');
      assert.ok(html.includes(`href="${encoded}"`), 'SSR recommendation preserves its own first style and guide return');
    }
    assert.match(html, /source listing image/);
  }
});
