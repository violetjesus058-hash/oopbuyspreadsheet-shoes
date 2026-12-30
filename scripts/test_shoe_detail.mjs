import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import {
  productPath, styleDetailUrl, parentStyles, resolveStyle,
  galleryImages, relatedCards, safeReturnPath, cleanDetailLocation,
} from '../.vitepress/theme/shoe-detail-logic.mjs';
import { parentTarget } from '../.vitepress/theme/style-preview-logic.mjs';

const data = JSON.parse(readFileSync(
  new URL('../.vitepress/theme/data/shoes-style-preview.json', import.meta.url), 'utf8',
));
const originalData = JSON.stringify(data);
function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
deepFreeze(data);
const { products, cards } = data;
const productsById = Object.freeze(Object.fromEntries(products.map(parent => [parent.productId, parent])));
const fallback = '/style-preview';

after(() => assert.equal(JSON.stringify(data), originalData, 'source data must never change'));

test('real dataset contains exactly 39 canonical parents and 838 distinct styles', () => {
  assert.equal(products.length, 39);
  assert.equal(cards.length, 838);
  assert.equal(data.meta.productCount, 39);
  assert.equal(data.meta.cardCount, 838);
  assert.equal(new Set(products.map(parent => parent.productId)).size, 39);
  assert.equal(new Set(cards.map(card => card.cardId)).size, 838);
  assert.equal(new Set(products.map(productPath)).size, 39);
  for (const parent of products) {
    assert.match(parent.weidianId, /^\d+$/);
    assert.equal(parent.productId, `wd_${parent.weidianId}`);
    assert.equal(productPath(parent), `/shoes/${parent.weidianId}`);
    assert.equal(parentStyles(cards, parent.productId).length, parent.styleCount);
  }
});

test('detail address bar collapses style and from queries to the short parent route', () => {
  const card = cards[0];
  const short = productPath(productsById[card.productId]);
  const href = `${styleDetailUrl(card, productsById)}&from=${encodeURIComponent('/style-preview?page=2#full-pilot-results')}`;
  const url = new URL(href, 'https://oopbuyspreadsheet-shoes.com');
  assert.equal(cleanDetailLocation(url.pathname, url.hash), short);
  assert.equal(cleanDetailLocation(url.pathname, '#item-qc'), `${short}#item-qc`);
  assert.equal(cleanDetailLocation(url.pathname, '#bad hash'), short);
  assert.equal(cleanDetailLocation('/fit-guide', ''), null);
  assert.equal(cleanDetailLocation('/shoes/abc', ''), null);
  assert.equal(cleanDetailLocation('/shoes/12/34', ''), null);
  assert.equal(cleanDetailLocation(undefined, ''), null);
});

test('productPath rejects mismatched, nonnumeric, and malformed parent IDs', () => {
  const valid = products[0];
  for (const bad of [
    null, undefined, {}, { ...valid, productId: 'wd_123' },
    { ...valid, weidianId: '123/456' }, { ...valid, weidianId: '12?x' },
    { productId: 'wd_ 123', weidianId: ' 123' },
    { productId: 'wd_1e3', weidianId: '1e3' },
    { productId: 'wd_-1', weidianId: -1 },
    { productId: 'wd_1.5', weidianId: 1.5 },
    { productId: 'wd_Infinity', weidianId: Infinity },
    { productId: 'wd_9007199254740992', weidianId: 9007199254740992 },
    { productId: 'wd_123', weidianId: { toString: () => '123' } },
  ]) assert.equal(productPath(bad), null);
  assert.equal(productPath({ productId: 'wd_123', weidianId: 123 }), '/shoes/123');
});

test('every style links to its own parent, has a unique query, and retains parent outbound', () => {
  const links = new Set();
  const queries = new Set();
  for (const card of cards) {
    const parent = productsById[card.productId];
    assert.ok(parent, `known parent for ${card.cardId}`);
    const href = styleDetailUrl(card, productsById);
    assert.equal(href, `${productPath(parent)}?style=${encodeURIComponent(card.cardId)}`);
    const url = new URL(href, 'https://local.invalid');
    assert.equal(url.pathname, productPath(parent));
    assert.equal(url.searchParams.get('style'), card.cardId);
    assert.deepEqual([...url.searchParams.keys()], ['style']);
    assert.strictEqual(resolveStyle(cards, parent.productId, url.searchParams.get('style')), card);
    assert.equal(parentTarget(card, productsById), parent.primaryUrl);
    for (const sibling of parentStyles(cards, parent.productId)) {
      assert.equal(parentTarget(sibling, productsById), parentTarget(card, productsById));
    }
    links.add(href);
    queries.add(url.search);
  }
  assert.equal(links.size, 838);
  assert.equal(queries.size, 838);
});

test('styleDetailUrl validates ownership, prefix, lookup ownership, and query encoding', () => {
  const card = cards[0];
  const foreign = cards.find(item => item.productId !== card.productId);
  for (const bad of [null, {}, { ...card, productId: foreign.productId },
    { ...card, cardId: foreign.cardId }, { ...card, cardId: 'other' },
    { ...card, cardId: null }, { ...card, cardId: `${card.productId}__style_\ud800` },
  ]) assert.equal(styleDetailUrl(bad, productsById), null);
  assert.equal(styleDetailUrl(card, null), null);
  assert.equal(styleDetailUrl(card, {}), null);
  assert.equal(styleDetailUrl(card, Object.create(productsById)), null);
  assert.equal(styleDetailUrl(card, { [card.productId]: productsById[foreign.productId] }), null);
  assert.equal(styleDetailUrl(card, {
    [card.productId]: { ...productsById[card.productId], weidianId: 'not-numeric' },
  }), null);
  const special = { ...card, cardId: `${card.productId}__style_a &?/#中文` };
  assert.equal(styleDetailUrl(special, productsById),
    `${productPath(productsById[card.productId])}?style=${encodeURIComponent(special.cardId)}`);
});

test('parentStyles returns a new ordered array and resolveStyle never crosses parents', () => {
  for (const parent of products) {
    const expected = cards.filter(card => card.productId === parent.productId);
    const siblings = parentStyles(cards, parent.productId);
    assert.notStrictEqual(siblings, cards);
    assert.notStrictEqual(siblings, parentStyles(cards, parent.productId));
    assert.deepEqual(siblings, expected);
    assert.strictEqual(resolveStyle(cards, parent.productId), expected[0]);
    assert.strictEqual(resolveStyle(cards, parent.productId, 'missing-style'), expected[0]);
    for (const otherParent of products.filter(item => item.productId !== parent.productId)) {
      const foreign = cards.find(card => card.productId === otherParent.productId);
      assert.strictEqual(resolveStyle(cards, parent.productId, foreign.cardId), expected[0]);
    }
  }
  assert.deepEqual(parentStyles(cards, 'unknown-parent'), []);
  assert.equal(resolveStyle(cards, 'unknown-parent', cards[0].cardId), null);
  assert.deepEqual(parentStyles(null, products[0].productId), []);
  assert.equal(resolveStyle([], products[0].productId), null);
  assert.deepEqual(parentStyles([null, {}, cards[0]], cards[0].productId), [cards[0]]);
});

test('galleryImages keeps main first, deduplicates exact strings, and rejects unsafe URLs', () => {
  const main = 'https://images.example/main.jpg?x=1&y=%2F#source';
  const second = 'https://images.example/next.png';
  const untouched = 'HTTPS://IMAGES.EXAMPLE:443/original%2f.jpg';
  const card = deepFreeze({
    image: main,
    gallery: [main, second, null, undefined, 42, {}, ['https://images.example/nested'],
      '', '/relative.jpg', '//images.example/no.jpg', 'http://images.example/no.jpg',
      'data:image/png;base64,AAA', 'javascript:alert(1)', 'https:images.example/no.jpg',
      'https://', 'https://user:password@images.example/secret.jpg',
      'https://user@images.example/secret.jpg', 'https://@images.example/empty-credentials.jpg',
      ' https://images.example/trimmed.jpg', 'https://images.example/new\nline.jpg',
      'https://images.example/back\\slash.jpg', 'https://exa mple.com/image.jpg',
      second, untouched],
  });
  assert.deepEqual(galleryImages(card), [main, second, untouched]);
  assert.deepEqual(galleryImages(null), []);
  assert.deepEqual(galleryImages({ image: 'bad', gallery: second }), []);
  assert.deepEqual(galleryImages({ image: 'bad', gallery: [second] }), [second]);
});

test('real galleries retain supplied main images and valid additional source images', () => {
  for (const card of cards) {
    const images = galleryImages(card);
    assert.equal(images[0], card.image);
    assert.deepEqual(images, [...new Set([card.image, ...card.gallery])]);
    assert.equal(new Set(images).size, images.length);
    for (const image of images) {
      const url = new URL(image);
      assert.equal(url.protocol, 'https:');
      assert.equal(url.username, '');
      assert.equal(url.password, '');
    }
  }
});

test('relatedCards ranks category, then brand, then others with stable parent order', () => {
  const parent = (id, category, brand) => ({
    productId: `wd_${id}`, weidianId: String(id), category: { l2: category }, brand,
  });
  const current = parent(1, 'sneakers', 'Nike');
  const fixtureProducts = deepFreeze([
    current, parent(2, 'boots', 'Other'), parent(3, 'boots', 'Nike'),
    parent(4, 'sneakers', 'Other'), parent(5, 'sneakers', 'Nike'),
    parent(6, 'boots', 'Nike'), parent(7, 'boots', 'Other'), parent(8, 'sneakers', 'Nike'),
    parent(4, 'sneakers', 'Other'),
  ]);
  const first = id => ({ productId: `wd_${id}`, cardId: `wd_${id}__style_first` });
  const fixtureCards = deepFreeze([
    first(99), first(7), first(4), { productId: 'wd_4', cardId: 'wd_4__style_second' },
    first(2), first(1), first(6), first(5), first(3),
  ]);
  assert.deepEqual(relatedCards(fixtureProducts, fixtureCards, current, 12).map(card => card.productId),
    ['wd_4', 'wd_5', 'wd_3', 'wd_6', 'wd_2', 'wd_7']);
  assert.strictEqual(relatedCards(fixtureProducts, fixtureCards, current)[0], fixtureCards[2]);
  assert.equal(relatedCards(fixtureProducts, fixtureCards, current).length, 4);
});

test('real related results have unique parents, omit the current parent, and use first styles', () => {
  for (const current of products) {
    const related = relatedCards(products, cards, current);
    assert.equal(related.length, 4);
    assert.equal(new Set(related.map(card => card.productId)).size, 4);
    let lastRank = -1;
    for (const card of relatedCards(products, cards, current, 12)) {
      assert.notEqual(card.productId, current.productId);
      assert.strictEqual(card, cards.find(item => item.productId === card.productId));
      const parent = productsById[card.productId];
      const rank = parent.category.l2 === current.category.l2 ? 0 : parent.brand === current.brand ? 1 : 2;
      assert.ok(rank >= lastRank);
      lastRank = rank;
      assert.ok(styleDetailUrl(card, productsById));
    }
    assert.equal(relatedCards(products, cards, current, 999).length, 12);
  }
});

test('relatedCards handles numeric bounds and incomplete inputs without mutations', () => {
  const current = products[0];
  for (const limit of [0, -1, -Infinity]) {
    assert.equal(relatedCards(products, cards, current, limit).length, limit === -Infinity ? 4 : 0);
  }
  assert.equal(relatedCards(products, cards, current, 2.9).length, 2);
  assert.equal(relatedCards(products, cards, current, NaN).length, 4);
  assert.equal(relatedCards(products, cards, current, '12').length, 4);
  assert.deepEqual(relatedCards(null, cards, current), []);
  assert.deepEqual(relatedCards(products, null, current), []);
  assert.deepEqual(relatedCards(products, cards, null), []);
  assert.deepEqual(relatedCards(products, [], current), []);
});

test('safeReturnPath preserves valid local paths, list queries, and allowed hashes verbatim', () => {
  for (const valid of [
    '/', '/?', '/#', '/#style-sample', '/#full-pilot-results', '/style-preview',
    '/style-preview?', '/style-preview#', '/style-preview#full-pilot-results',
    '/style-preview#style-sample', '/?query=AF1&page=2#style-sample',
    '/style-preview?query=Nike%20AF1&brand=Nike&category=casual_shoes&productId=wd_7874051689&page=3#full-pilot-results',
    '/style-preview?query=%E4%B8%AD%E6%96%87&query=second&empty=&plus=a+b',
    '/style-preview?query=https%3A%2F%2Fexample.com%2Fshoe%3Fa%3D1',
    '/style-preview?query=//example.com&email=user@example.com&percent=100%25',
    '/style-preview?query=a%23b%3Fc%26d%3De',
    '/new-arrivals', '/new-arrivals#catalogue-updates', '/#home-updates',
    '/fit-guide', '/style-guide', '/shipping-guide', '/guide',
    '/fit-guide?item=7874051689&style=wd_7874051689__style_1&from=%2Fstyle-preview',
  ]) assert.equal(safeReturnPath(valid), valid);
  const prefix = '/?q=';
  const boundary = prefix + 'a'.repeat(2048 - prefix.length);
  assert.equal(boundary.length, 2048);
  assert.equal(safeReturnPath(boundary), boundary);
  assert.equal(safeReturnPath(`${boundary}a`), fallback);
});

test('safeReturnPath blocks external origins, credentials, unknown routes, and unsafe hashes', () => {
  for (const bad of [
    undefined, null, 0, {}, [], '', 'style-preview', 'https://example.com/style-preview',
    'https://shoe-detail.invalid/style-preview', 'https://user:pass@example.com/',
    'http://example.com/', 'javascript:alert(1)', '//example.com', '///example.com/',
    '//user:password@example.com/style-preview', '/shoes/7874051689', '/unknown',
    '/style-preview/', '/STYLE-PREVIEW', '/./style-preview', '/x/../style-preview',
    '/style-preview/..', '/%2f%2fexample.com', '/%252f%252fexample.com',
    '/%5cexample.com', '/%255cexample.com', '/%2e%2e//example.com',
    '/%73tyle-preview', '/style-preview%3fquery=x', '/style-preview%23style-sample',
    '/style-preview#other', '/#https://example.com', '/style-preview#style-sample#other',
    '/style-preview#%73tyle-sample', '/style-preview?query=ok#unknown',
    '/style-preview?query=%', '/style-preview?query=%E0%A4%A',
    '/new-arrivals/', '/new-arrivals#https://example.com', '/new-arrivals/../about',
    '/fit-guide/', '/guide/extra', '/style-guide#unknown', '/shipping-guide/../about',
    '/FIT-GUIDE', '/%66it-guide', '/guide?item=123#https://evil.example',
  ]) assert.equal(safeReturnPath(bad), fallback, `must reject ${String(bad)}`);
});

test('safeReturnPath rejects literal or encoded controls and backslashes', () => {
  for (const unsafe of ['\0', '\n', '\r', '\t', '\u001f', '\u007f', '\u0085', '\\']) {
    assert.equal(safeReturnPath(`/style-preview?query=${unsafe}evil`), fallback);
    assert.equal(safeReturnPath(`/style-preview?query=${encodeURIComponent(unsafe)}evil`), fallback);
    assert.equal(safeReturnPath(`/${unsafe}/example.com`), fallback);
  }
});
