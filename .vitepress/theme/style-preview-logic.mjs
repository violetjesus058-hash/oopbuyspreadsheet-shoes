const HOME_PRODUCT_IDS = ['wd_7874051689', 'wd_7874063629', 'wd_7876922630'];
const CNY_PER_USD = 7.25; // Supplied undated reference rate, not a live quote.
const isAmount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const parentOf = (card, productsById) =>
  card && productsById && Object.hasOwn(productsById, card.productId)
    ? productsById[card.productId]
    : undefined;

export function interleaveCards(cards) {
  const groups = new Map();
  for (const card of cards) {
    if (!groups.has(card.productId)) groups.set(card.productId, []);
    groups.get(card.productId).push(card);
  }
  const result = [];
  for (let index = 0; result.length < cards.length; index++) {
    for (const group of groups.values()) {
      if (index < group.length) result.push(group[index]);
    }
  }
  return result;
}

export function filterCards(cards, productsById, {
  query = '', brand = '', category = '', productId = '',
} = {}) {
  const words = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter(card => {
    if (brand && card.brand !== brand) return false;
    if (category && card.category?.l2 !== category) return false;
    if (productId && card.productId !== productId) return false;
    const parent = parentOf(card, productsById);
    const text = [card.title, card.styleName, card.brand, parent?.name, parent?.weidianId]
      .filter(value => value != null).join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function pageCards(cards, page = 1, pageSize = 24) {
  const size = Number.isFinite(pageSize) && pageSize >= 1 ? Math.trunc(pageSize) : 24;
  const total = cards.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requested = Number.isFinite(page) ? Math.trunc(page) : 1;
  const current = Math.min(pageCount, Math.max(1, requested));
  const offset = (current - 1) * size;
  return {
    items: cards.slice(offset, offset + size),
    page: current,
    pageCount,
    total,
    start: total ? offset + 1 : 0,
    end: Math.min(offset + size, total),
  };
}

export function referencePrice(price) {
  const from = price?.amount_from;
  if (!isAmount(from)) return '';
  const to = price?.amount_to;
  return isAmount(to) && to > from
    ? `¥${from.toFixed(2)}–¥${to.toFixed(2)}`
    : `From ¥${from.toFixed(2)}`;
}

export function approxUsd(price) {
  const from = isAmount(price?.usd_approx_from) ? price.usd_approx_from
    : isAmount(price?.amount_from) ? price.amount_from / CNY_PER_USD : null;
  if (!isAmount(from)) return '';
  const to = isAmount(price?.usd_approx_to) ? price.usd_approx_to
    : isAmount(price?.amount_to) ? price.amount_to / CNY_PER_USD : null;
  return isAmount(to) && to > from
    ? `≈ $${from.toFixed(2)}–$${to.toFixed(2)}`
    : `≈ $${from.toFixed(2)}`;
}

export function homepageCards(cards) {
  return HOME_PRODUCT_IDS.flatMap(id => cards.filter(card => card.productId === id).slice(0, 2));
}

export function parentTarget(card, productsById) {
  const parent = parentOf(card, productsById);
  if (!parent || typeof parent.primaryUrl !== 'string' || !/^\d+$/.test(parent.weidianId)) {
    return null;
  }
  try {
    const url = new URL(parent.primaryUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'oopbuy.com' || url.port ||
        url.username || url.password || url.hash ||
        url.pathname !== `/product/weidian/${parent.weidianId}`) return null;
    return url.href;
  } catch {
    return null;
  }
}
