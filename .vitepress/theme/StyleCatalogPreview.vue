<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import dataset from './data/shoes-release-snapshot.json';
import { styleDetailUrl } from './shoe-detail-logic.mjs';
import { qcImages, qcSummary } from './qc-reference-logic.mjs';
import {
  interleaveCards, filterCards, pageCards, referencePrice,
  approxUsd, homepageCards,
} from './style-preview-logic.mjs';

const props = defineProps({ compact: { type: Boolean, default: false } });
const productsById = Object.fromEntries(dataset.products.map(p => [p.productId, p]));
const query = ref('');
const brand = ref('');
const category = ref('');
const productId = ref('');
const page = ref(1);
const filtersOpen = ref(false);
let locationReady = false;
const failedImages = ref(new Set());
const resultsElement = ref(null);
const prefix = computed(() => props.compact ? 'home-pilot' : 'full-pilot');
const brands = [...new Set(dataset.products.map(p => p.brand))].sort((a, b) => a.localeCompare(b));
const categoryNames = {
  sneakers: 'Sneakers', casual_shoes: 'Casual shoes', slippers: 'Slippers',
  boots: 'Boots', football_boots: 'Football boots',
};
const categories = [...new Set(dataset.cards.map(c => c.category.l2))];
const orderedCards = interleaveCards(dataset.cards);
const filtered = computed(() => filterCards(orderedCards, productsById, {
  query: query.value, brand: brand.value, category: category.value, productId: productId.value,
}));
const results = computed(() => pageCards(filtered.value, page.value, 24));
const visibleCards = computed(() => props.compact ? homepageCards(dataset.cards) : results.value.items);
const activeFilterCount = computed(() => [query.value.trim(), brand.value, category.value, productId.value].filter(Boolean).length);
const shownParentCount = computed(() => new Set(filtered.value.map(c => c.productId)).size);
const selectedParent = computed(() => productsById[productId.value]);

watch([query, brand, category, productId], () => { page.value = 1; });
watch([query, brand, category, productId, page], () => {
  if (locationReady && !props.compact) window.history.replaceState(window.history.state, '', listLocation());
}, { flush: 'post' });
function listLocation() {
  if (props.compact) return '/#style-sample';
  const params = new URLSearchParams();
  if (query.value.trim()) params.set('q', query.value.trim());
  if (brand.value) params.set('brand', brand.value);
  if (category.value) params.set('category', category.value);
  if (productId.value) params.set('product', productId.value);
  if (results.value.page > 1) params.set('page', String(results.value.page));
  return `/style-preview${params.size ? `?${params}` : ''}#full-pilot-results`;
}
function detailHref(card) {
  return `${styleDetailUrl(card, productsById)}&from=${encodeURIComponent(listLocation())}`;
}
async function loadLocation() {
  if (props.compact) return;
  locationReady = false;
  const params = new URLSearchParams(window.location.search);
  query.value = (params.get('q') || '').slice(0, 200);
  brand.value = brands.includes(params.get('brand')) ? params.get('brand') : '';
  category.value = categories.includes(params.get('category')) ? params.get('category') : '';
  productId.value = productsById[params.get('product')] ? params.get('product') : '';
  await nextTick();
  page.value = pageCards(filtered.value, Number(params.get('page') || 1), 24).page;
  await nextTick();
  locationReady = true;
}
onMounted(() => {
  loadLocation();
  window.addEventListener('footwear:route-change', loadLocation);
});
onUnmounted(() => window.removeEventListener('footwear:route-change', loadLocation));
function reset() {
  query.value = ''; brand.value = ''; category.value = ''; productId.value = ''; page.value = 1;
}
function showSiblings(card) {
  query.value = ''; brand.value = ''; category.value = ''; productId.value = card.productId;
  resultsElement.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function changePage(next) {
  page.value = Math.max(1, Math.min(results.value.pageCount, next));
  resultsElement.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function imageFailed(id) {
  failedImages.value = new Set([...failedImages.value, id]);
}
function retryImage(id) {
  const next = new Set(failedImages.value);
  next.delete(id);
  failedImages.value = next;
}
</script>

<template>
  <section :id="compact ? 'style-sample' : 'style-catalog'" class="style-pilot" :class="{ 'pilot-compact': compact }" :aria-labelledby="`${prefix}-title`">
    <div v-if="dataset.release.mode !== 'active'" class="pilot-draft"><span class="draft-dot" aria-hidden="true"></span> STAGED CATALOGUE <span class="draft-divider">/</span> UNPUBLISHED PREVIEW</div>
    <header class="pilot-header">
      <div>
        <p class="pilot-kicker">THE STYLE INDEX</p>
        <h2 v-if="compact" :id="`${prefix}-title`">See the photos.<br /><span>Find your style.</span></h2>
        <h1 v-else :id="`${prefix}-title`">Compare shoe photos.<br /><span>Choose your style.</span></h1>
      </div>
      <div class="pilot-intro">
        <p>Compare styles, then inspect the supplied QC references and size notes on each item page. QC is linked at parent-item level, not to a confirmed style, size or batch; listing images remain separate.</p>
        <div class="pilot-stats"><div><b>{{ dataset.products.length }}</b><span>PARENT ITEMS</span></div><div><b>{{ dataset.cards.length }}</b><span>STYLE CARDS</span></div><div><b>{{ categories.length }}</b><span>SHOE TYPES</span></div></div>
      </div>
    </header>

    <div class="pilot-explainer">
      <p><b>Compare here, decide when you are ready.</b> Open a style, check its photos and size notes, then explore another pair or a useful guide without leaving this site.</p>
      <a href="/new-arrivals">Recently added items →</a>
    </div>
    <nav class="pilot-category-links" aria-label="Browse footwear types"><a v-if="!compact" href="/style-preview" :aria-current="!category && !activeFilterCount ? 'page' : undefined">All shoes →</a><a v-for="name in categories" :key="name" :href="`/style-preview?category=${encodeURIComponent(name)}`" :aria-current="!compact && category === name ? 'page' : undefined">{{ categoryNames[name] || name }} <span aria-hidden="true">→</span></a></nav>

    <div v-if="!compact" class="pilot-controls" aria-label="Filter style cards">
      <label class="pilot-search" :for="`${prefix}-search`"><span>SEARCH THE INDEX</span><div class="pilot-search-input"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input :id="`${prefix}-search`" v-model="query" type="search" placeholder="Try Nike, 9060 or a style code…" autocomplete="off" /></div></label>
      <button class="pilot-filter-toggle" type="button" :aria-expanded="filtersOpen" :aria-controls="`${prefix}-refinements`" @click="filtersOpen = !filtersOpen">Filters <span>{{ activeFilterCount ? `(${activeFilterCount} active)` : 'Brand, shoe type & item' }}</span><b aria-hidden="true">{{ filtersOpen ? '−' : '+' }}</b></button>
      <div :id="`${prefix}-refinements`" class="pilot-selects" :class="{ 'is-open': filtersOpen }">
        <label :for="`${prefix}-brand`"><span>BRAND AS LISTED</span><select :id="`${prefix}-brand`" v-model="brand"><option value="">All brands</option><option v-for="name in brands" :key="name" :value="name">{{ name }}</option></select></label>
        <label :for="`${prefix}-category`"><span>SHOE TYPE</span><select :id="`${prefix}-category`" v-model="category"><option value="">All footwear</option><option v-for="name in categories" :key="name" :value="name">{{ categoryNames[name] || name }}</option></select></label>
        <label class="pilot-parent-filter" :for="`${prefix}-parent`"><span>PARENT ITEM</span><select :id="`${prefix}-parent`" v-model="productId"><option value="">All {{ dataset.products.length }} available items</option><option v-for="product in dataset.products" :key="product.productId" :value="product.productId">{{ product.name }} · {{ product.styleCount }} styles · {{ product.weidianId }}</option></select></label>
      </div>
    </div>

    <div :id="`${prefix}-results`" ref="resultsElement" class="pilot-result-bar">
      <p v-if="compact"><b>{{ visibleCards.length }} STYLE SAMPLES</b><span>Two styles from each of three items</span></p>
      <p v-else aria-live="polite"><b>{{ results.total ? `${results.start}–${results.end}` : '0' }} OF {{ results.total }} STYLES</b><span>{{ shownParentCount }} parent {{ shownParentCount === 1 ? 'item' : 'items' }}{{ selectedParent ? ` · ${selectedParent.name}` : ' · mixed item order' }}</span></p>
      <a v-if="compact" class="pilot-see-all" href="/style-preview">Compare all {{ dataset.cards.length }} styles <span aria-hidden="true">→</span></a>
      <button v-else-if="activeFilterCount" class="pilot-reset" type="button" @click="reset">Clear filters <span aria-hidden="true">×</span></button>
      <span v-else class="pilot-small-note">Style cards, not unique products</span>
    </div>

    <div v-if="visibleCards.length" class="pilot-grid">
      <article v-for="card in visibleCards" :key="card.cardId" class="pilot-card" :data-card-id="card.cardId" :data-parent-id="card.productId">
        <div class="pilot-image-wrap">
          <a class="pilot-image-link" :href="detailHref(card)" :aria-label="`View ${productsById[card.productId].name}, ${card.styleLabel} details`">
          <img v-if="!failedImages.has(card.cardId)" :src="card.image" :alt="`${productsById[card.productId].name}, ${card.styleLabel}; supplied listing image`" width="600" height="600" loading="lazy" referrerpolicy="no-referrer" @error="imageFailed(card.cardId)" />
          <div v-else class="pilot-image-error"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 6h30v28H5zM5 27l9-9 7 6 5-5 9 9"/><circle cx="26" cy="13" r="3"/></svg><span>Listing image unavailable</span></div>
          </a>
          <button v-if="failedImages.has(card.cardId)" class="pilot-image-retry" type="button" @click="retryImage(card.cardId)">Retry image ↻</button>
          <span class="pilot-style-tag">{{ card.styleLabel }}</span>
        </div>
        <div class="pilot-card-body">
          <div class="pilot-card-meta"><span>{{ card.brand }}</span><span>{{ categoryNames[card.category.l2] || card.category.l2 }}</span></div>
          <h3><a :href="detailHref(card)">{{ productsById[card.productId].name }}</a></h3>
          <p class="pilot-style-name">{{ card.styleLabel }}</p>
          <div class="pilot-price"><strong>{{ referencePrice(card.price) }}</strong><span>{{ approxUsd(card.price) }}</span></div>
          <p class="pilot-price-note">Supplied reference price · shipping extra</p>
          <a v-if="compact" class="pilot-siblings" :href="`/style-preview?product=${encodeURIComponent(card.productId)}`">{{ productsById[card.productId].styleCount }} styles share this item <span aria-hidden="true">→</span></a>
          <button v-else class="pilot-siblings" type="button" @click="showSiblings(card)">{{ productsById[card.productId].styleCount }} styles share this item <span aria-hidden="true">→</span></button>
          <details class="pilot-details"><summary>Sizes & source notes <span aria-hidden="true">+</span></summary><div><p>{{ card.sizes || 'Size options were not supplied. Check the item page.' }}</p><p v-if="card.containsPurchaseTerms" class="pilot-terms-note">This source text includes purchase or return conditions. Confirm the current terms with the seller.</p><p class="pilot-source-id">ITEM {{ productsById[card.productId].weidianId }}<br />{{ card.legacyCardId }} · stock unknown · QC scope: parent item</p></div></details>
          <p class="pilot-qc-status">{{ qcSummary(productsById[card.productId].qc) }}</p>
          <a class="pilot-detail-link" :href="detailHref(card) + (qcImages(productsById[card.productId].qc).length ? '#item-qc' : '')">{{ qcImages(productsById[card.productId].qc).length ? 'View QC & compare styles' : 'Check photos & size notes' }} <span aria-hidden="true">→</span></a>
        </div>
      </article>
    </div>
    <div v-else class="pilot-empty"><p class="pilot-kicker">NO MATCHES</p><h2>Try another direction.</h2><p>No supplied styles match these filters. Clear a filter or search another item name.</p><button type="button" @click="reset">Reset all filters →</button></div>

    <nav v-if="!compact && results.pageCount > 1" class="pilot-pagination" aria-label="Style results pages"><button type="button" :disabled="results.page <= 1" @click="changePage(results.page - 1)">← Previous</button><p>PAGE <b>{{ results.page }}</b> / {{ results.pageCount }}</p><button type="button" :disabled="results.page >= results.pageCount" @click="changePage(results.page + 1)">Next →</button></nav>
    <div class="pilot-disclosure"><span class="pilot-note-number">NOTE / 01</span><p><template v-if="dataset.release.mode !== 'active'">Data and images supplied for this draft preview; public display permission is not yet confirmed. </template>Prices are starting references, not live quotes. USD is approximate at a fixed 1 USD = 7.25 CNY, with no dated rate. Stock, authenticity and QC are not verified. Cards and browse links stay on this site. An optional agent link appears at the end of each item detail.</p></div>
    <a v-if="!compact" href="/" class="pilot-back">← Back to the footwear handbook</a>
  </section>
</template>

<style scoped>
.style-pilot{padding:64px 5% 76px;color:var(--ink);font-family:var(--body);background:var(--paper);min-width:0}
.pilot-compact{border-top:1px solid var(--line);padding-top:54px}
.pilot-draft{display:flex;align-items:center;gap:9px;width:fit-content;max-width:100%;border:1px solid #bcc7f4;padding:6px 10px;color:var(--blue);font-size:10px;font-weight:600;letter-spacing:.09em;margin-bottom:30px;flex-wrap:wrap}
.draft-dot{width:6px;height:6px;background:var(--blue);border-radius:50%}.draft-divider{color:#9aa6cd}
.pilot-header{display:grid;grid-template-columns:1.1fr 1fr;gap:50px;align-items:end;margin-bottom:32px}
.pilot-kicker{font-size:11px;font-weight:600;letter-spacing:.14em;margin-bottom:14px;color:var(--muted)}
.pilot-header h1,.pilot-header h2{font-family:var(--display);font-size:clamp(56px,6.6vw,106px);line-height:.92;text-transform:uppercase;letter-spacing:-.025em}.pilot-header h2{font-size:clamp(52px,5.5vw,82px)}.pilot-header h1 span,.pilot-header h2 span{color:var(--blue)}
.pilot-intro>p{font-size:15px;line-height:1.7;max-width:510px;color:#525455}
.pilot-stats{display:flex;gap:34px;border-top:1px solid var(--line);padding-top:16px;margin-top:24px}.pilot-stats div{display:flex;flex-direction:column}.pilot-stats b{font-family:var(--display);font-size:43px;line-height:1}.pilot-stats span{font-size:9px;letter-spacing:.07em;margin-top:8px;white-space:nowrap;color:var(--muted)}
.pilot-explainer{display:flex;align-items:center;justify-content:space-between;gap:24px;background:#e9edfc;border-left:3px solid var(--blue);padding:17px 20px;font-size:12px;line-height:1.7;margin-bottom:32px}.pilot-explainer b{font-weight:600}.pilot-explainer>a{color:var(--blue);flex-shrink:0;font-size:11px;font-weight:600;text-decoration:underline;text-underline-offset:4px}
.pilot-controls{padding:2px 0 24px;border-bottom:1px solid var(--line)}.pilot-controls label{display:block;min-width:0}.pilot-controls label>span{display:block;font-size:9px;letter-spacing:.1em;font-weight:600;margin-bottom:9px;color:var(--muted)}
.pilot-search-input{position:relative}.pilot-search-input svg{position:absolute;left:14px;top:15px;width:19px;height:19px;fill:none;stroke:var(--muted);stroke-width:1.6}
.pilot-controls input,.pilot-controls select{font:inherit;font-size:13px;border:1px solid #c9cac5;border-radius:0;background:#fff;color:var(--ink);width:100%;min-width:0;min-height:49px;padding:12px 14px}.pilot-controls input{padding-left:43px}.pilot-controls input:focus-visible,.pilot-controls select:focus-visible{outline:2px solid var(--blue);outline-offset:2px}.pilot-controls select{padding-right:28px;text-overflow:ellipsis}
.pilot-selects{display:grid;grid-template-columns:1fr 1fr 1.65fr;gap:16px;margin-top:18px}
.pilot-result-bar{scroll-margin-top:25px;display:flex;justify-content:space-between;align-items:center;gap:20px;padding:24px 0 21px}.pilot-result-bar p{display:flex;align-items:baseline;gap:17px;flex-wrap:wrap;font-size:11px}.pilot-result-bar b{letter-spacing:.07em;font-size:10px}.pilot-result-bar p>span{color:var(--muted);font-size:11px}.pilot-small-note{font-size:10px;color:var(--muted)}
.pilot-see-all,.pilot-reset{font:inherit;font-size:11px;white-space:nowrap;background:none;border:0;color:var(--blue);padding:0;font-weight:600}.pilot-see-all span,.pilot-reset span{margin-left:10px}
.pilot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:28px 20px;align-items:start}.pilot-compact .pilot-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.pilot-card{min-width:0;background:transparent;border-top:1px solid var(--ink)}
.pilot-image-wrap{position:relative;aspect-ratio:1;overflow:hidden;background:#fff;border:1px solid #e6e5df;border-top:0}.pilot-image-link{display:block;width:100%;height:100%}.pilot-image-link>img{width:100%;height:100%;object-fit:contain;transition:transform .24s ease}.pilot-card:hover .pilot-image-link>img{transform:scale(1.035)}
.pilot-style-tag{position:absolute;bottom:10px;left:10px;max-width:calc(100% - 20px);background:var(--paper);border:1px solid #d8d8d0;padding:4px 9px;font-size:10px;font-weight:600;overflow-wrap:anywhere;line-height:1.5}
.pilot-card-body{padding:15px 0 0;min-width:0}.pilot-card-meta{display:flex;justify-content:space-between;gap:9px;font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);line-height:1.4}.pilot-card-meta>span{overflow-wrap:anywhere}.pilot-card-meta>span:last-child{text-align:right}
.pilot-card h3{font-family:var(--body);font-weight:600;letter-spacing:-.03em;line-height:1.35;font-size:15px;margin:10px 0 4px;min-height:40px;overflow-wrap:anywhere}.pilot-style-name{font-size:11px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}
.pilot-price{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;margin-top:14px;font-size:12px;line-height:1.6}.pilot-price strong{font-size:15px;font-weight:600}.pilot-price>span{color:var(--muted);font-size:12px}.pilot-price-note{font-size:9px;color:var(--muted);margin-top:1px;line-height:1.5}
.pilot-siblings{font:inherit;display:flex;justify-content:space-between;gap:8px;text-align:left;background:none;border:0;border-bottom:1px solid var(--line);padding:13px 0 11px;width:100%;font-size:10px;color:var(--blue);line-height:1.55;font-weight:600}.pilot-siblings span{flex-shrink:0}
.pilot-details{border-bottom:1px solid var(--line);font-size:10px;line-height:1.7}.pilot-details summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:8px;padding:11px 0}.pilot-details summary::-webkit-details-marker{display:none}.pilot-details summary span{color:var(--blue);font-size:14px;line-height:1}.pilot-details[open] summary span{transform:rotate(45deg)}.pilot-details>div{padding:0 0 13px}.pilot-details p{overflow-wrap:anywhere}.pilot-details .pilot-terms-note{padding:9px;margin-top:9px;background:#e9edfc}.pilot-source-id{font-size:9px;color:var(--muted);margin-top:10px;line-height:1.8}
.pilot-detail-link{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:46px;padding:12px 13px;background:var(--ink);color:#fff;font-size:12px;font-weight:600;margin-top:12px;transition:background .16s}.pilot-detail-link:hover{background:var(--blue)}
.pilot-image-error{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:22px;color:var(--muted);font-size:11px;text-align:center}.pilot-image-error svg{width:42px;height:42px;margin-bottom:10px;fill:none;stroke:#b4b5b0;stroke-width:1.4}
.pilot-pagination{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:36px;padding:24px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}.pilot-pagination p{font-size:10px;letter-spacing:.08em}.pilot-pagination button,.pilot-empty button{border:1px solid var(--ink);padding:11px 18px;background:transparent;font-size:12px}.pilot-pagination button:hover:not(:disabled),.pilot-empty button:hover{background:var(--blue);color:#fff;border-color:var(--blue)}.pilot-pagination button:disabled{opacity:.35;cursor:not-allowed}
.pilot-disclosure{display:grid;grid-template-columns:90px 1fr;gap:18px;padding-top:28px;margin-top:26px;border-top:1px solid var(--line);color:var(--muted);font-size:10px;line-height:1.9}.pilot-note-number{font-size:9px;letter-spacing:.06em;color:var(--blue);font-weight:600}.pilot-back{display:inline-block;margin-top:28px;color:var(--blue);font-size:12px}
.pilot-empty{border:1px solid var(--line);padding:55px 25px;text-align:center}.pilot-empty h2{font-size:44px;margin-bottom:15px}.pilot-empty>p:not(.pilot-kicker){font-size:13px;color:var(--muted);margin-bottom:22px}
@media(min-width:1600px){.style-pilot{padding-left:7%;padding-right:7%}}
@media(max-width:1100px){.pilot-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.pilot-stats{gap:24px}.pilot-header{gap:30px}.pilot-explainer{align-items:flex-start}.pilot-explainer>a{max-width:160px;flex-shrink:1}}
@media(max-width:800px){.pilot-header{grid-template-columns:1fr;gap:24px}.pilot-header h1{font-size:78px}.pilot-intro>p{max-width:none}.pilot-stats{justify-content:flex-start;gap:45px}.pilot-selects{grid-template-columns:1fr 1fr}.pilot-parent-filter{grid-column:1/-1}.pilot-grid,.pilot-compact .pilot-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pilot-result-bar p{gap:6px;flex-direction:column}.pilot-compact .pilot-result-bar{align-items:flex-end}.pilot-header h2{font-size:65px}}
@media(max-width:500px){.style-pilot{padding:36px 5% 44px}.pilot-header h1{font-size:67px}.pilot-header h2{font-size:57px}.pilot-draft{font-size:8px;margin-bottom:24px}.pilot-intro>p{font-size:13px}.pilot-stats{gap:28px}.pilot-stats b{font-size:38px}.pilot-stats span{font-size:8px}.pilot-explainer{display:block;padding:14px;font-size:11px}.pilot-explainer>a{display:inline-block;margin-top:10px;max-width:none}.pilot-selects{gap:12px}.pilot-controls input,.pilot-controls select{font-size:12px}.pilot-grid{gap:24px 13px}.pilot-card h3{font-size:13px;min-height:36px}.pilot-card-meta{font-size:8px;letter-spacing:0}.pilot-style-tag{left:7px;bottom:7px;padding:3px 6px;font-size:9px;max-width:calc(100% - 14px)}.pilot-price{gap:3px;margin-top:10px}.pilot-price strong{font-size:13px}.pilot-price>span{font-size:10px}.pilot-item-link{padding:11px 8px;font-size:10px}.pilot-siblings{font-size:9px}.pilot-result-bar{gap:12px}.pilot-see-all{font-size:10px;white-space:normal;text-align:right}.pilot-small-note{display:none}.pilot-pagination{gap:8px}.pilot-pagination button{padding:10px 12px;font-size:11px}.pilot-disclosure{grid-template-columns:1fr;gap:7px}.pilot-card-meta>span:last-child{max-width:72px}}
@media(max-width:340px){.pilot-grid,.pilot-compact .pilot-grid{grid-template-columns:1fr}.pilot-header h1{font-size:57px}.pilot-stats{gap:21px}.pilot-selects{grid-template-columns:1fr}.pilot-parent-filter{grid-column:auto}}
.pilot-filter-toggle{display:none}
.pilot-image-retry{position:absolute;top:7px;right:7px;min-height:44px;padding:7px 10px;background:var(--paper);border:1px solid var(--line);font-size:12px;color:var(--blue)}
.pilot-qc-status{font-size:11px;color:var(--muted);margin-top:12px;line-height:1.6}.pilot-category-links{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:22px}.pilot-category-links>a{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:44px;padding:10px 13px;border:1px solid var(--line);font-size:12px;color:var(--blue)}
@media(max-width:600px){.style-pilot{padding-top:26px}.pilot-header{gap:16px;margin-bottom:20px}.pilot-header h1{font-size:clamp(43px,12.3vw,60px)}.pilot-header h2{font-size:48px}.pilot-draft{margin-bottom:18px}.pilot-intro>p{font-size:13px;line-height:1.65}.pilot-stats{margin-top:15px;padding-top:12px;gap:24px}.pilot-stats b{font-size:32px}.pilot-stats span{font-size:9px}.pilot-explainer{margin-bottom:22px}.pilot-controls{padding-bottom:15px}.pilot-controls label>span{font-size:10px}.pilot-controls input,.pilot-controls select{font-size:16px;min-height:48px}.pilot-filter-toggle{display:flex;align-items:center;gap:12px;justify-content:space-between;width:100%;min-height:46px;border:1px solid var(--line);background:transparent;margin-top:12px;padding:10px 12px;color:var(--ink);font-size:13px;text-align:left}.pilot-filter-toggle>span{color:var(--muted);font-size:11px;flex:1}.pilot-filter-toggle>b{color:var(--blue)}.pilot-selects{display:none}.pilot-selects.is-open{display:grid}.pilot-result-bar{padding:17px 0}.pilot-result-bar p>span{font-size:12px}.pilot-reset,.pilot-see-all{display:inline-flex;align-items:center;min-height:44px;font-size:12px}.pilot-card-meta{font-size:10px;line-height:1.4}.pilot-style-name{font-size:12px}.pilot-price>span{font-size:12px}.pilot-price-note{font-size:11px;line-height:1.6}.pilot-siblings{font-size:12px;min-height:48px;align-items:center;line-height:1.55}.pilot-details{font-size:12px}.pilot-details summary{min-height:46px;align-items:center}.pilot-source-id{font-size:11px}.pilot-detail-link{font-size:12px;min-height:46px;padding:10px 8px}.pilot-disclosure{font-size:12px}.pilot-pagination button{min-height:44px}.pilot-back{min-height:44px;padding-top:10px}.pilot-card h3{min-height:40px;line-height:1.5}.pilot-card-meta>span:last-child{max-width:80px}}
@media(max-width:359px){.pilot-grid,.pilot-compact .pilot-grid{grid-template-columns:1fr}.pilot-selects.is-open{grid-template-columns:1fr}.pilot-card h3{min-height:0;font-size:16px}.pilot-card-meta{font-size:11px}.pilot-price strong{font-size:16px}.pilot-style-tag{font-size:12px}}
@media(prefers-reduced-motion:reduce){.pilot-image-link>img,.pilot-detail-link{transition:none}}
</style>
