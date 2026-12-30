const RETURN_ORIGIN = 'https://shoe-detail.invalid';
const RETURN_FALLBACK = '/style-preview';
const RETURN_PATHS = new Set(['/', '/style-preview', '/new-arrivals', '/fit-guide', '/style-guide', '/shipping-guide', '/guide']);
const RETURN_HASHES = new Set(['', '#', '#full-pilot-results', '#style-sample', '#catalogue-updates', '#home-updates']);
const UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\\]/;

/** A parent has exactly one internal route, independent of its selected style. */
export function productPath(product) {
  if (!product || !['string', 'number'].includes(typeof product.weidianId)) return null;
  const id = product.weidianId;
  if (typeof id === 'number' && (!Number.isSafeInteger(id) || id < 0)) return null;
  if (!/^\d+$/.test(String(id)) || product.productId !== `wd_${id}`) return null;
  return `/shoes/${id}`;
}

export function styleDetailUrl(card, productsById) {
  if (!card || typeof card.productId !== 'string' ||
      typeof card.cardId !== 'string' ||
      !card.cardId.startsWith(`${card.productId}__style_`) ||
      !productsById || !Object.hasOwn(productsById, card.productId)) return null;
  const parent = productsById[card.productId];
  const path = productPath(parent);
  if (!path || parent.productId !== card.productId) return null;
  try {
    return `${path}?style=${encodeURIComponent(card.cardId)}`;
  } catch {
    return null;
  }
}

/** Return a new array while retaining source order and original card objects. */
export function parentStyles(cards, productId) {
  if (!Array.isArray(cards) || typeof productId !== 'string' || !productId) return [];
  return cards.filter(card => card && card.productId === productId);
}

export function resolveStyle(cards, productId, cardId = '') {
  const siblings = parentStyles(cards, productId);
  return siblings.find(card => card.cardId === cardId) ?? siblings[0] ?? null;
}

function isSafeImage(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value) ||
      UNSAFE_CHARACTERS.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    const authority = value.slice(value.indexOf('//') + 2).split(/[/?#]/, 1)[0];
    return url.protocol === 'https:' && Boolean(url.hostname) &&
      !url.username && !url.password && !authority.includes('@');
  } catch {
    return false;
  }
}

/** Validate without normalizing URLs: exact source strings are deduplicated. */
export function galleryImages(card) {
  const candidates = [card?.image, ...(Array.isArray(card?.gallery) ? card.gallery : [])];
  return [...new Set(candidates.filter(isSafeImage))];
}

/** Stable parent order within category, brand, and remaining-parent groups. */
export function relatedCards(products, cards, currentProduct, limit = 4) {
  const count = Number.isFinite(limit) ? Math.min(12, Math.max(0, Math.trunc(limit))) : 4;
  if (!count || !Array.isArray(products) || !Array.isArray(cards) ||
      !currentProduct || typeof currentProduct.productId !== 'string') return [];
  const firstStyles = new Map();
  for (const card of cards) {
    if (card && typeof card.productId === 'string' && !firstStyles.has(card.productId)) {
      firstStyles.set(card.productId, card);
    }
  }
  const groups = [[], [], []];
  const seen = new Set([currentProduct.productId]);
  for (const parent of products) {
    if (!productPath(parent) || seen.has(parent.productId)) continue;
    seen.add(parent.productId);
    const card = firstStyles.get(parent.productId);
    if (!card) continue;
    const sameCategory = Boolean(currentProduct.category?.l2) &&
      parent.category?.l2 === currentProduct.category.l2;
    const sameBrand = Boolean(currentProduct.brand) && parent.brand === currentProduct.brand;
    groups[sameCategory ? 0 : sameBrand ? 1 : 2].push(card);
  }
  return groups.flat().slice(0, count);
}

/**
 * The address bar keeps the short parent route. Style and return context are read
 * from the query on arrival, then dropped so copied links stay shareable.
 */
export function cleanDetailLocation(pathname, hash = '') {
  if (typeof pathname !== 'string' || !/^\/shoes\/\d+$/.test(pathname)) return null;
  return typeof hash === 'string' && /^#[A-Za-z][\w-]*$/.test(hash) ? `${pathname}${hash}` : pathname;
}

/** Only known local list/update/guide routes may be used as a return destination. */
export function safeReturnPath(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') ||
      value.startsWith('//') || UNSAFE_CHARACTERS.test(value)) return RETURN_FALLBACK;
  try {
    // Inspect the unnormalized path too: URL parsing otherwise hides dot segments.
    const rawPath = value.split(/[?#]/, 1)[0];
    if (!RETURN_PATHS.has(rawPath)) return RETURN_FALLBACK;
    const decoded = decodeURIComponent(value);
    if (UNSAFE_CHARACTERS.test(decoded)) return RETURN_FALLBACK;
    const decodedPath = decodeURIComponent(rawPath);
    if (!RETURN_PATHS.has(decodedPath) || decodedPath.startsWith('//')) return RETURN_FALLBACK;
    const url = new URL(value, RETURN_ORIGIN);
    const hashIndex = value.indexOf('#');
    const hash = hashIndex < 0 ? '' : value.slice(hashIndex);
    if (url.origin !== RETURN_ORIGIN || url.username || url.password ||
        !RETURN_PATHS.has(url.pathname) || !RETURN_HASHES.has(hash)) return RETURN_FALLBACK;
    return value;
  } catch {
    return RETURN_FALLBACK;
  }
}
