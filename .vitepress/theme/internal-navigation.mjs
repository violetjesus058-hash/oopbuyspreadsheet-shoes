import { productPath, styleDetailUrl, safeReturnPath } from './shoe-detail-logic.mjs';

export const GUIDE_PATHS = Object.freeze([
  '/fit-guide', '/style-guide', '/shipping-guide', '/guide',
]);

const MAX_SEARCH_LENGTH = 8192;
const CATEGORY_ORDER = Object.freeze({
  '/fit-guide': ['casual_shoes', 'sneakers'],
  '/style-guide': ['sneakers', 'casual_shoes'],
  '/shipping-guide': ['boots', 'sneakers'],
  '/guide': ['casual_shoes', 'sneakers'],
});

function ownStyleHref(product, card) {
  if (!productPath(product) || card?.productId !== product.productId) return null;
  return styleDetailUrl(card, { [product.productId]: product });
}

/** Carry only a validated parent/style identity and a whitelisted local return. */
export function guideHref(guidePath, product, card, from = '/style-preview') {
  if (!GUIDE_PATHS.includes(guidePath) || !ownStyleHref(product, card)) return null;
  const query = new URLSearchParams({
    item: String(product.weidianId),
    style: card.cardId,
    from: safeReturnPath(from),
  });
  return `${guidePath}?${query}`;
}

/** Resolve query context against the supplied released snapshot, never the full source. */
export function readGuideContext(search, dataset) {
  if (typeof search !== 'string' || search.length > MAX_SEARCH_LENGTH ||
      !Array.isArray(dataset?.products) || !Array.isArray(dataset?.cards)) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (!query || query.includes('#') || /[\u0000-\u001f\u007f-\u009f\\]/.test(query)) return null;
  let params;
  try {
    // URLSearchParams tolerates broken percent escapes; contextual URLs do not.
    decodeURIComponent(query.replace(/\+/g, ' '));
    params = new URLSearchParams(query);
  } catch {
    return null;
  }
  if (['item', 'style', 'from'].some(key => params.getAll(key).length > 1)) return null;
  const item = params.get('item');
  if (!item || !/^\d+$/.test(item)) return null;
  const product = dataset.products.find(parent =>
    productPath(parent) && String(parent.weidianId) === item);
  if (!product) return null;
  const siblings = dataset.cards.filter(card => ownStyleHref(product, card));
  const card = siblings.find(style => style.cardId === params.get('style')) ?? siblings[0];
  if (!card) return null;
  const returnPath = safeReturnPath(params.get('from'));
  const detailHref = `${ownStyleHref(product, card)}&${new URLSearchParams({ from: returnPath })}`;
  return { product, card, returnPath, detailHref };
}

/** Category ordering is a browsing aid, not a claim about fit, quality or suitability. */
export function guideRecommendations(dataset, guidePath, excludeProductId = null, limit = 3) {
  if (!GUIDE_PATHS.includes(guidePath) || !Array.isArray(dataset?.products) ||
      !Array.isArray(dataset?.cards)) return [];
  const count = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 3;
  if (!count) return [];
  const firstCards = new Map();
  const parents = new Map();
  for (const product of dataset.products) {
    if (productPath(product) && product.productId !== excludeProductId &&
        !parents.has(product.productId)) parents.set(product.productId, product);
  }
  for (const card of dataset.cards) {
    const product = parents.get(card?.productId);
    if (product && !firstCards.has(product.productId) && ownStyleHref(product, card)) {
      firstCards.set(product.productId, card);
    }
  }
  const preferred = CATEGORY_ORDER[guidePath];
  const groups = preferred.map(() => []);
  groups.push([]);
  for (const product of parents.values()) {
    const card = firstCards.get(product.productId);
    if (!card) continue;
    const rank = preferred.indexOf(product.category?.l2);
    groups[rank < 0 ? preferred.length : rank].push(card);
  }
  return groups.flat().slice(0, count);
}
