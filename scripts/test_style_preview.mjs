import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  interleaveCards, filterCards, pageCards, referencePrice, approxUsd,
  homepageCards, parentTarget,
} from '../.vitepress/theme/style-preview-logic.mjs';

// This repository copy is the unchanged owner-supplied normalized source data.
const { products, cards } = JSON.parse(readFileSync(
  new URL('../.vitepress/theme/data/shoes-style-preview.json', import.meta.url), 'utf8',
));
const productsById = Object.fromEntries(products.map(product => [product.productId, product]));
const ids = values => values.map(value => value.cardId);
const homeIds = ['wd_7874051689', 'wd_7874063629', 'wd_7876922630'];

test('real source: 39 parents, 838 distinct styles and valid relationships', () => {
  assert.equal(products.length, 39);
  assert.equal(cards.length, 838);
  assert.equal(Object.keys(productsById).length, 39);
  assert.equal(new Set(ids(cards)).size, 838);
  for (const product of products) {
    const siblings = cards.filter(card => card.productId === product.productId);
    assert.equal(siblings.length, product.styleCount);
    assert.ok(siblings.length > 0);
    for (const card of siblings) {
      assert.ok(card.styleName);
      assert.equal(card.targetUrl, product.primaryUrl);
      assert.equal(parentTarget(card, productsById), product.primaryUrl);
    }
  }
  assert.ok(cards.every(card => Object.hasOwn(productsById, card.productId)));
});

test('interleave preserves first-seen parent order and each parent’s source order', () => {
  const source = [
    { productId: 'b', cardId: 'b2', styleNo: 2 },
    { productId: 'b', cardId: 'b1', styleNo: 1 },
    { productId: 'a', cardId: 'a1' },
    { productId: 'c', cardId: 'c1' },
    { productId: 'a', cardId: 'a2' },
    { productId: 'b', cardId: 'b3' },
  ];
  const before = structuredClone(source);
  assert.deepEqual(ids(interleaveCards(source)), ['b2', 'a1', 'c1', 'b1', 'a2', 'b3']);
  assert.deepEqual(source, before);
  assert.deepEqual(interleaveCards([]), []);
});

test('real interleave retains all 838 styles and shows 24 different parents first', () => {
  const mixed = interleaveCards(cards);
  const parentOrder = [...new Set(cards.map(card => card.productId))];
  assert.equal(mixed.length, 838);
  assert.equal(new Set(ids(mixed)).size, 838);
  assert.deepEqual(mixed.slice(0, 39).map(card => card.productId), parentOrder);
  assert.equal(new Set(pageCards(mixed).items.map(card => card.productId)).size, 24);
  for (const product of products) {
    assert.deepEqual(ids(mixed.filter(card => card.productId === product.productId)),
      ids(cards.filter(card => card.productId === product.productId)));
  }
});

const parents = { a: { name: 'Parent Runner', weidianId: '123456' } };
const sample = [
  { cardId: 'one', productId: 'a', title: 'Cool Shoe', styleName: 'Red Mesh', brand: 'Nike', category: { l2: 'sneakers' } },
  { cardId: 'two', productId: 'a', title: 'Cool Shoe', styleName: 'Blue', brand: 'Nike', category: { l2: 'casual_shoes' } },
  { cardId: 'three', productId: 'b', title: 'Boot', styleName: 'Red', brand: 'Adidas', category: { l2: 'boots' } },
];

test('query is case-insensitive multiword AND across all five searchable fields', () => {
  assert.deepEqual(ids(filterCards(sample, parents, { query: '  COOL\tmesh NIKE\nrunner 123456 ' })), ['one']);
  for (const query of ['cool', 'mesh', 'NIKE', 'runner', '123456']) {
    assert.ok(ids(filterCards(sample, parents, { query })).includes('one'), query);
  }
  assert.deepEqual(filterCards(sample, parents, { query: 'red blue' }), []);
  assert.deepEqual(filterCards(sample, parents, { query: 'not-present' }), []);
  assert.deepEqual(filterCards(sample, parents, { query: ' \n\t ' }), sample);
});

test('brand, card category.l2, parent and query filters are an intersection', () => {
  assert.deepEqual(ids(filterCards(sample, parents, { brand: 'Nike' })), ['one', 'two']);
  assert.deepEqual(ids(filterCards(sample, parents, { category: 'boots' })), ['three']);
  assert.deepEqual(ids(filterCards(sample, parents, { productId: 'a' })), ['one', 'two']);
  assert.deepEqual(ids(filterCards(sample, parents, {
    query: 'red runner', brand: 'Nike', category: 'sneakers', productId: 'a',
  })), ['one']);
  assert.deepEqual(filterCards(sample, parents, { brand: 'Adidas', productId: 'a' }), []);
  assert.deepEqual(filterCards(sample, parents, { category: 'footwear' }), []);
  assert.deepEqual(filterCards([], {}, {}), []);
  assert.deepEqual(filterCards([{ cardId: 'missing' }], {}, { query: 'undefined' }), []);
  assert.deepEqual(filterCards(sample, parents), sample);
});

test('real filters retain siblings sharing a target and search parent ID/name', () => {
  const product = productsById.wd_7874063629;
  const expected = cards.filter(card => card.productId === product.productId);
  assert.equal(expected.length, 32);
  assert.equal(new Set(expected.map(card => card.targetUrl)).size, 1);
  assert.deepEqual(filterCards(cards, productsById, { productId: product.productId }), expected);
  assert.deepEqual(filterCards(cards, productsById, { query: product.weidianId }), expected);
  assert.deepEqual(filterCards(cards, productsById, {
    query: product.name.toUpperCase(), brand: product.brand,
    category: product.category.l2, productId: product.productId,
  }), expected);
});

test('pagination defaults, final page, empty results and out-of-range clamping', () => {
  const first = pageCards(cards);
  assert.deepEqual(first, { items: cards.slice(0, 24), page: 1, pageCount: 35, total: 838, start: 1, end: 24 });
  assert.deepEqual(pageCards(cards, 999), {
    items: cards.slice(816), page: 35, pageCount: 35, total: 838, start: 817, end: 838,
  });
  assert.deepEqual(pageCards(cards, 0), first);
  assert.deepEqual(pageCards(cards, -5), first);
  assert.deepEqual(pageCards([], 999), { items: [], page: 1, pageCount: 1, total: 0, start: 0, end: 0 });
  assert.deepEqual(pageCards(sample, 2, 2), { items: sample.slice(2), page: 2, pageCount: 2, total: 3, start: 3, end: 3 });
  assert.equal(pageCards(cards.slice(0, 48), 99).pageCount, 2);
});

test('pagination safely normalizes invalid sizes and non-integer page numbers', () => {
  for (const size of [0, -1, NaN, Infinity, null]) {
    assert.deepEqual(pageCards(cards, 1, size), pageCards(cards));
  }
  for (const page of [NaN, Infinity, null]) {
    assert.deepEqual(pageCards(cards, page), pageCards(cards));
  }
  assert.deepEqual(pageCards(cards, 2.9, 24.9), pageCards(cards, 2, 24));
});

test('CNY and approximate USD format starting prices and ranges', () => {
  assert.equal(referencePrice(cards[0].price), 'From ¥93.60');
  assert.equal(approxUsd(cards[0].price), '≈ $12.91');
  assert.equal(referencePrice({ amount_from: 100, amount_to: 120 }), '¥100.00–¥120.00');
  assert.equal(approxUsd({ amount_from: 100, amount_to: 120 }), '≈ $13.79–$16.55');
  assert.equal(referencePrice({ amount_from: 100, amount_to: 100 }), 'From ¥100.00');
  assert.equal(referencePrice({ amount_from: 100 }), 'From ¥100.00');
  assert.equal(approxUsd({ amount_from: 100 }), '≈ $13.79');
  assert.equal(approxUsd({ usd_approx_from: 13.79, usd_approx_to: 16.55 }), '≈ $13.79–$16.55');
  assert.equal(approxUsd({ amount_from: 100, usd_approx_from: 14 }), '≈ $14.00');
});

test('missing/invalid prices never become a fabricated zero; explicit zero stays zero', () => {
  for (const price of [undefined, null, {}, { amount_to: 120 }]) {
    assert.equal(referencePrice(price), '');
    assert.equal(approxUsd(price), '');
  }
  for (const value of [null, undefined, '', '100', NaN, Infinity, -1]) {
    assert.equal(referencePrice({ amount_from: value }), '');
    assert.equal(approxUsd({ amount_from: value, usd_approx_from: value }), '');
  }
  assert.equal(referencePrice({ amount_from: 0 }), 'From ¥0.00');
  assert.equal(approxUsd({ amount_from: 0 }), '≈ $0.00');
  assert.equal(referencePrice({ amount_from: 100, amount_to: 90 }), 'From ¥100.00');
  assert.equal(approxUsd({ amount_from: 100, amount_to: 90 }), '≈ $13.79');
});

test('homepage contains exactly the first two styles of each designated parent', () => {
  const home = homepageCards(cards);
  assert.equal(home.length, 6);
  assert.equal(new Set(ids(home)).size, 6);
  assert.equal(new Set(home.map(card => card.targetUrl)).size, 3);
  assert.deepEqual(home, homeIds.flatMap(id => cards.filter(card => card.productId === id).slice(0, 2)));
  assert.deepEqual(homepageCards([]), []);
  // Neither style numbers nor a shared URL collapse or reorder sibling cards.
  const sameTarget = home.map(card => ({ ...card, targetUrl: 'https://same.invalid/', styleNo: 1 }));
  assert.deepEqual(ids(homepageCards(sameTarget)), ids(home));
});

const targetCard = { productId: 'p', targetUrl: 'https://evil.invalid/' };
const targetParent = primaryUrl => ({ p: { weidianId: '123', primaryUrl } });

test('parent target uses only parent URL and preserves its original query encoding/order', () => {
  const url = 'https://oopbuy.com/product/weidian/123?inviteCode=Y5DH4UF2W&x=a%2Fb&x=c+d';
  assert.equal(parentTarget(targetCard, targetParent(url)), url);
  assert.equal(parentTarget({ productId: 'p' }, targetParent(url)), url);
  assert.equal(parentTarget(targetCard, targetParent('https://oopbuy.com/product/weidian/123')),
    'https://oopbuy.com/product/weidian/123');
});

test('parent target rejects missing parents, malformed URLs and off-allowlist destinations', () => {
  assert.equal(parentTarget(targetCard, {}), null);
  assert.equal(parentTarget(null, {}), null);
  assert.equal(parentTarget(targetCard, null), null);
  assert.equal(parentTarget(targetCard, { p: { primaryUrl: targetCard.targetUrl } }), null);
  assert.equal(parentTarget(targetCard, { p: { weidianId: '../123', primaryUrl: 'https://oopbuy.com/product/weidian/123' } }), null);
  assert.equal(parentTarget(targetCard, Object.create({ p: { weidianId: '123', primaryUrl: 'https://oopbuy.com/product/weidian/123' } })), null);
  for (const url of [
    undefined, null, '', '/product/weidian/123', 'not a URL',
    'http://oopbuy.com/product/weidian/123', 'javascript:alert(1)',
    'https://evil.invalid/product/weidian/123',
    'https://oopbuy.com.evil.invalid/product/weidian/123',
    'https://www.oopbuy.com/product/weidian/123',
    'https://oopbuy.com@evil.invalid/product/weidian/123',
    'https://user:pass@oopbuy.com/product/weidian/123',
    'https://oopbuy.com:8443/product/weidian/123',
    'https://oopbuy.com/product/weidian/999',
    'https://oopbuy.com/product/taobao/123',
    'https://oopbuy.com/product/weidian/123/extra',
    'https://oopbuy.com/product/weidian/123/',
    'https://oopbuy.com/product/weidian/%31%32%33',
    'https://oopbuy.com/product/weidian/123#style',
  ]) assert.equal(parentTarget(targetCard, targetParent(url)), null, String(url));
});

test('all pure operations leave source objects unchanged', () => {
  const before = JSON.stringify({ products, cards });
  interleaveCards(cards);
  filterCards(cards, productsById, { query: 'NIKE', category: 'casual_shoes' });
  pageCards(cards, 2);
  homepageCards(cards);
  for (const card of cards) {
    referencePrice(card.price);
    approxUsd(card.price);
    parentTarget(card, productsById);
  }
  assert.equal(JSON.stringify({ products, cards }), before);
});
