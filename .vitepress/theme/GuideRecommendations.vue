<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import dataset from './data/shoes-release-snapshot.json';
import { GUIDE_PATHS, guideHref, readGuideContext, guideRecommendations } from './internal-navigation.mjs';
import { styleDetailUrl, safeReturnPath } from './shoe-detail-logic.mjs';
import { referencePrice } from './style-preview-logic.mjs';

const props = defineProps({ guidePath: { type: String, default: '/guide' } });
const context = ref(null);
const failedImages = ref(new Set());
const currentGuide = computed(() => GUIDE_PATHS.includes(props.guidePath) ? props.guidePath : '/guide');
const productsById = Object.fromEntries(dataset.products.map(product => [product.productId, product]));
const categoryNames = {
  casual_shoes: 'Casual shoes', sneakers: 'Sneakers', slippers: 'Slippers',
  boots: 'Boots', football_boots: 'Football boots',
};
const nextGuides = {
  '/fit-guide': { path: '/style-guide', label: 'Read the style notes' },
  '/style-guide': { path: '/fit-guide', label: 'Check the measuring guide' },
  '/shipping-guide': { path: '/guide', label: 'Review the agent-order steps' },
  '/guide': { path: '/shipping-guide', label: 'Plan the shipping checks' },
};
const nextGuide = computed(() => nextGuides[currentGuide.value]);
const nextHref = computed(() => context.value
  ? guideHref(nextGuide.value.path, context.value.product, context.value.card, context.value.returnPath)
  : nextGuide.value.path);
const recommendations = computed(() => guideRecommendations(
  dataset, currentGuide.value, context.value?.product.productId ?? null, 3,
));
const styleLabel = card => card.styleLabel || `Style ${card.styleName || card.styleNo || 'shown'}`;
const itemName = card => productsById[card.productId]?.name || card.title;
const itemHref = card => {
  const detail = styleDetailUrl(card, productsById);
  return detail ? `${detail}&${new URLSearchParams({ from: safeReturnPath(currentGuide.value) })}` : null;
};
function imageFailed(cardId) {
  failedImages.value = new Set([...failedImages.value, cardId]);
}
function loadContext() {
  context.value = typeof window === 'undefined' ? null : readGuideContext(window.location.search, dataset);
}
onMounted(() => {
  loadContext();
  window.addEventListener('footwear:route-change', loadContext);
});
watch(() => props.guidePath, loadContext, { flush: 'post' });
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('footwear:route-change', loadContext);
});
</script>

<template>
  <section class="guide-loop" aria-labelledby="guide-loop-title">
    <header class="guide-loop-heading">
      <p class="guide-loop-kicker">BACK TO THE COMPARISON</p>
      <h2 id="guide-loop-title">Put the notes to work.</h2>
      <p>Continue comparing here. Open an item to review its supplied QC references, listing photos, sizes and styles.</p>
    </header>

    <div v-if="context" class="guide-return-context">
      <div>
        <p class="guide-loop-kicker">YOUR SELECTED ITEM</p>
        <p class="guide-selected-name">{{ context.product.name }}</p>
        <p class="guide-selected-style">{{ styleLabel(context.card) }} · Your original list return is kept.</p>
      </div>
      <a class="guide-return-item" :href="context.detailHref">
        Back to this item & style <span aria-hidden="true">→</span>
      </a>
    </div>

    <p class="guide-recommendation-label">{{ context ? 'Other items to compare' : 'Items to compare' }}</p>
    <div class="guide-item-grid">
      <a v-for="card in recommendations" :key="card.productId" class="guide-item-card" :href="itemHref(card)">
        <div class="guide-item-image">
          <img v-if="!failedImages.has(card.cardId)" :src="card.image" :alt="`${itemName(card)} — ${styleLabel(card)}; source listing image`"
            width="220" height="180" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="imageFailed(card.cardId)" />
          <span v-else class="guide-image-error">Listing image unavailable</span>
        </div>
        <div class="guide-item-copy">
          <p class="guide-item-category">{{ categoryNames[productsById[card.productId]?.category?.l2] || 'Footwear' }}</p>
          <h3>{{ itemName(card) }}</h3>
          <p class="guide-item-style">{{ styleLabel(card) }}</p>
          <p v-if="referencePrice(card.price)" class="guide-item-price">{{ referencePrice(card.price) }} <span>source reference</span></p>
          <span class="guide-item-action">Compare this item <span aria-hidden="true">→</span></span>
        </div>
      </a>
    </div>
    <p class="guide-loop-disclosure">These card images are listing photos; supplied QC references have their own labelled section on the item page. Prices are undated source references, excluding shipping, fees and taxes. Category order is a browsing aid, not a fit or quality recommendation.</p>
    <nav class="guide-loop-links" aria-label="Continue comparing and reading">
      <a class="guide-browse-all" href="/style-preview">Browse the local style index <span aria-hidden="true">→</span></a>
      <a class="guide-next-reading" :href="nextHref">{{ nextGuide.label }} <span aria-hidden="true">→</span></a>
    </nav>
  </section>
</template>

<style scoped>
.guide-loop {
  min-width: 0;
  margin-top: 42px;
  padding-top: 28px;
  border-top: 2px solid var(--ink);
  color: var(--ink);
  background: var(--paper);
  font-family: var(--body);
}
.guide-loop-heading h2 {
  margin: 8px 0 12px;
  font-family: var(--display);
  font-size: clamp(32px, 4.5vw, 44px);
  line-height: 1.04;
}
.guide-loop-kicker {
  margin: 0;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.6;
  letter-spacing: .1em;
  color: var(--blue);
}
.guide-loop-heading > p:last-child {
  max-width: 600px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.8;
}
.guide-return-context {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  margin-top: 22px;
  padding: 18px;
  border-left: 3px solid var(--blue);
  background: #e9edfc;
}
.guide-return-context > div { min-width: 0; flex: 1 1 230px; }
.guide-selected-name { margin: 6px 0; font-size: 16px; font-weight: 600; line-height: 1.5; }
.guide-selected-style { font-size: 12px; line-height: 1.7; color: var(--muted); }
.guide-return-item {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 46px;
  max-width: 100%;
  padding: 11px 14px;
  background: var(--blue);
  color: white;
  font-size: 13px;
  line-height: 1.7;
  font-weight: 600;
}
.guide-return-item:hover { background: var(--ink); }
.guide-recommendation-label { margin: 24px 0 12px; font-size: 13px; font-weight: 600; }
.guide-item-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; min-width: 0; }
.guide-item-card { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--line); background: var(--white); }
.guide-item-card:hover { border-color: var(--blue); }
.guide-item-image { aspect-ratio: 1.25; overflow: hidden; background: white; }
.guide-item-image img { width: 100%; height: 100%; object-fit: contain; }
.guide-image-error { display: flex; align-items: center; justify-content: center; height: 100%; min-height: 90px; padding: 12px; color: var(--muted); font-size: 11px; line-height: 1.7; text-align: center; }
.guide-item-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; padding: 13px 12px 0; }
.guide-item-category { margin: 0 0 7px; font-size: 10px; line-height: 1.5; letter-spacing: .05em; text-transform: uppercase; color: var(--blue); }
.guide-item-copy h3 { margin: 0 0 6px; font-family: var(--body); font-size: 14px; font-weight: 600; line-height: 1.5; }
.guide-item-style { font-size: 12px; line-height: 1.7; color: var(--muted); }
.guide-item-price { margin-top: 9px; font-size: 12px; line-height: 1.7; }
.guide-item-price > span { display: block; font-size: 10px; color: var(--muted); }
.guide-item-action { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 46px; margin-top: auto; padding: 8px 0; font-size: 12px; font-weight: 600; line-height: 1.6; color: var(--blue); }
.guide-loop-disclosure { margin: 14px 0 18px; color: var(--muted); font-size: 11px; line-height: 1.8; }
.guide-loop-links { display: flex; flex-wrap: wrap; gap: 6px 22px; border-top: 1px solid var(--line); padding-top: 10px; }
.guide-browse-all, .guide-next-reading { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 46px; max-width: 100%; font-size: 13px; font-weight: 600; line-height: 1.7; color: var(--blue); }
.guide-loop a { overflow-wrap: anywhere; text-decoration: none; }
.guide-loop a:focus-visible { outline: 3px solid var(--blue); outline-offset: 3px; }
.guide-browse-all:hover, .guide-next-reading:hover { text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 620px) {
  .guide-item-grid { grid-template-columns: minmax(0, 1fr); }
  .guide-item-card { flex-direction: row; }
  .guide-item-image { width: 30%; flex: 0 0 30%; aspect-ratio: auto; align-self: stretch; }
  .guide-item-copy { padding: 12px 12px 0; }
  .guide-loop-links { flex-direction: column; gap: 2px; }
  .guide-browse-all, .guide-next-reading { align-self: stretch; }
}
@media (max-width: 360px) {
  .guide-return-context { padding: 14px; }
  .guide-return-item { width: 100%; }
  .guide-item-image { width: 27%; flex-basis: 27%; }
  .guide-item-copy { padding: 10px 10px 0; }
}
</style>
