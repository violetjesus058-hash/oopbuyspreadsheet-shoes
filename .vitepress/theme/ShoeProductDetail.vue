<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useData } from 'vitepress';
import dataset from './data/shoes-release-snapshot.json';
import { productRel, discord, communityRel } from './site-data.js';
import { referencePrice, approxUsd, parentTarget } from './style-preview-logic.mjs';
import { parentStyles, resolveStyle, galleryImages, relatedCards, styleDetailUrl, safeReturnPath, cleanDetailLocation } from './shoe-detail-logic.mjs';
import { guideHref } from './internal-navigation.mjs';
import { qcImages, qcSummary } from './qc-reference-logic.mjs';
import ShoeQcGallery from './ShoeQcGallery.vue';

const { frontmatter } = useData();
const parents = Object.fromEntries(dataset.products.map(item => [item.productId, item]));
const product = computed(() => dataset.products.find(item => item.weidianId === String(frontmatter.value.itemId)));
const styles = computed(() => parentStyles(dataset.cards, product.value?.productId));
const selectedId = ref('');
const current = computed(() => resolveStyle(dataset.cards, product.value?.productId, selectedId.value));
const images = computed(() => galleryImages(current.value));
const references = computed(() => qcImages(product.value?.qc));
const imageIndex = ref(0);
const gallerySource = ref('listing');
const qcImageIndex = ref(0);
const isQcImage = computed(() => gallerySource.value === 'qc');
const currentImage = computed(() => isQcImage.value
  ? references.value[qcImageIndex.value] || references.value[0]
  : images.value[imageIndex.value] || images.value[0]);
const currentImageTag = computed(() => isQcImage.value
  ? `QC REFERENCE ${qcImageIndex.value + 1} · PARENT ITEM`
  : imageIndex.value === 0 ? current.value?.styleLabel : 'SOURCE IMAGE');
const currentImageAlt = computed(() => isQcImage.value
  ? `${product.value?.name}, supplied parent-item QC reference ${qcImageIndex.value + 1}; exact style, size and batch not confirmed`
  : `${product.value?.name}, ${current.value?.styleLabel}; ${imageIndex.value === 0 ? 'supplied style image' : 'additional source listing image'}`);
const failedImages = ref(new Set());
const styleQuery = ref('');
const shownStyles = computed(() => styles.value.filter(card => `${card.styleLabel} ${card.styleName}`.toLowerCase().includes(styleQuery.value.trim().toLowerCase())));
const related = computed(() => product.value ? relatedCards(dataset.products, dataset.cards, product.value, 4) : []);
const returnPath = ref('/style-preview');
const dialog = ref(null);
const categoryLabel = computed(() => product.value?.category.l2.replaceAll('_', ' ') || 'Footwear');
const outbound = computed(() => current.value ? parentTarget(current.value, parents) : null);
const categoryPeers = computed(() => dataset.products.filter(item => item.category.l2 === product.value?.category.l2));
const brandPeers = computed(() => dataset.products.filter(item => item.brand === product.value?.brand));
const categoryHref = computed(() => categoryPeers.value.length > 1 ? `/style-preview?category=${encodeURIComponent(product.value.category.l2)}` : '/style-preview');
const primarySection = computed(() => references.value.length ? '#item-qc' : '#item-styles');
function readingHref(path) {
  return guideHref(path, product.value, current.value, returnPath.value) || path;
}

// Deep links may carry ?style= and ?from=; show the short parent route in the address bar.
function cleanAddress() {
  if (!window.location.search) return;
  const clean = cleanDetailLocation(window.location.pathname, window.location.hash);
  if (clean) window.history.replaceState(window.history.state, '', clean);
}
function loadQuery() {
  const query = new URLSearchParams(window.location.search);
  selectedId.value = resolveStyle(dataset.cards, product.value?.productId, query.get('style'))?.cardId || '';
  returnPath.value = safeReturnPath(query.get('from'));
  // Route changes call loadQuery more than once (route event + itemId watcher);
  // clean only in a later macrotask, after every reader has seen the query.
  clearTimeout(cleanTimer);
  cleanTimer = setTimeout(cleanAddress, 0);
}
let cleanTimer;
function selectStyle(card) {
  selectedId.value = card.cardId;
  cleanAddress();
}
function imageFailed(url) {
  failedImages.value = new Set([...failedImages.value, url]);
}
function retryImage(url) {
  const next = new Set(failedImages.value);
  next.delete(url);
  failedImages.value = next;
}
// Image errors fired before hydration never reach @error; scan once after mount settles.
function markBrokenImages() {
  document.querySelectorAll('.shoe-detail img').forEach(img => {
    const url = img.currentSrc || img.src;
    if (url && img.complete && img.naturalWidth === 0 && !failedImages.value.has(url)) imageFailed(url);
  });
}
function scheduleBrokenScan() {
  nextTick(() => { markBrokenImages(); setTimeout(markBrokenImages, 1500); });
}
function selectListingImage(index) {
  gallerySource.value = 'listing';
  imageIndex.value = index;
  dialog.value?.close();
}
function selectQcImage(index) {
  gallerySource.value = 'qc';
  qcImageIndex.value = index;
  dialog.value?.close();
}
function relatedHref(card) {
  return `${styleDetailUrl(card, parents)}&from=${encodeURIComponent(returnPath.value)}`;
}
let cancelDeepLink = () => {};
async function settleQcDeepLink() {
  cancelDeepLink();
  if (window.location.hash !== '#item-qc') return;
  const route = window.location.pathname + window.location.hash;
  let cancelled = false;
  const gestures = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const cancel = () => { cancelled = true; };
  const cleanup = () => gestures.forEach(event => window.removeEventListener(event, cancel));
  cancelDeepLink = () => { cancel(); cleanup(); };
  gestures.forEach(event => window.addEventListener(event, cancel, { passive: true }));
  // Initial hash scrolling can precede the responsive CSS/fonts and listing image.
  // Align once after that layout settles; never pull back a visitor who interacted.
  let timer;
  const cover = document.querySelector('.detail-main-image > img');
  await Promise.race([
    Promise.allSettled([document.fonts?.ready, cover?.decode()]),
    new Promise(resolve => { timer = setTimeout(resolve, 2000); }),
  ]);
  clearTimeout(timer);
  await nextTick();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (!cancelled && window.location.hash === '#item-qc' && route === window.location.pathname + window.location.hash) {
    document.getElementById('item-qc')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  cleanup();
}
watch(() => current.value?.cardId, () => {
  imageIndex.value = 0;
  dialog.value?.close();
  scheduleBrokenScan();
});
watch(() => frontmatter.value.itemId, () => {
  selectedId.value = '';
  imageIndex.value = 0;
  gallerySource.value = 'listing';
  qcImageIndex.value = 0;
  failedImages.value = new Set();
  styleQuery.value = '';
  if (typeof window !== 'undefined') nextTick(() => { loadQuery(); settleQcDeepLink(); scheduleBrokenScan(); });
});
onMounted(() => {
  loadQuery();
  nextTick(settleQcDeepLink);
  scheduleBrokenScan();
  window.addEventListener('footwear:route-change', loadQuery);
});
onUnmounted(() => {
  cancelDeepLink();
  window.removeEventListener('footwear:route-change', loadQuery);
});
</script>

<template>
  <section v-if="product && current" class="shoe-detail" :data-product-id="product.productId" :data-selected-style="current.cardId">
    <nav class="detail-breadcrumb" aria-label="Breadcrumb">
      <a href="/">Handbook</a><span aria-hidden="true">/</span><a href="/style-preview">Style index</a><span aria-hidden="true">/</span><span>{{ product.name }}</span>
    </nav>
    <div class="detail-toolbar"><a class="detail-back" :href="returnPath">← Back to browsing</a><span v-if="dataset.release.mode !== 'active'" class="detail-draft">UNPUBLISHED DATA PREVIEW</span><span v-else-if="product.firstPublishedAt" class="detail-draft">Added {{ new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: dataset.release.timezone }).format(new Date(product.firstPublishedAt)) }}</span></div>

    <div class="detail-hero">
      <div class="detail-gallery">
        <div class="detail-main-image">
          <img v-if="currentImage && !failedImages.has(currentImage)" :key="currentImage" :src="currentImage" :alt="currentImageAlt" width="800" height="800" fetchpriority="high" referrerpolicy="no-referrer" @error="imageFailed($event.target.currentSrc || $event.target.src)" />
          <div v-else class="detail-image-error"><span>{{ isQcImage ? 'QC reference image unavailable' : 'Source image unavailable' }}</span><button v-if="currentImage" type="button" @click="retryImage(currentImage)">Retry image ↻</button></div>
          <span class="detail-image-tag" :class="{ 'detail-image-tag-qc': isQcImage }">{{ currentImageTag }}</span>
          <button v-if="currentImage && !failedImages.has(currentImage)" class="detail-enlarge" type="button" @click="dialog.showModal()">Enlarge image ⤢</button>
        </div>
        <div class="detail-thumbnails" aria-label="Listing image gallery">
          <button v-for="(image, index) in images" :key="image" type="button" :aria-label="index === 0 ? 'Show style image' : `Show additional source image ${index}`" :aria-pressed="!isQcImage && imageIndex === index" @click="selectListingImage(index)">
            <img :src="image" :alt="index === 0 ? `${current.styleLabel} thumbnail` : 'Additional source listing thumbnail'" width="72" height="72" loading="lazy" referrerpolicy="no-referrer" />
          </button>
          <p>Supplied listing images.<br />Not order-specific QC or proof of authenticity.</p>
        </div>
        <template v-if="references.length">
          <p class="detail-hero-qc-label">QC REFERENCES · PARENT ITEM</p>
          <div class="detail-qc-thumbnails" aria-label="Parent-item QC reference gallery">
            <button v-for="(image, index) in references" :key="image" type="button" :data-qc-url="image" :aria-label="`Show QC reference ${index + 1}`" :aria-pressed="isQcImage && qcImageIndex === index" @click="selectQcImage(index)">
              <img v-if="!failedImages.has(image)" :src="image" :alt="`${product.name}, parent-item QC reference ${index + 1} thumbnail`" width="72" height="72" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="imageFailed(image)" />
              <span v-else>Unavailable</span>
              <b>QC {{ index + 1 }}</b>
            </button>
          </div>
          <p class="detail-gallery-note" aria-live="polite"><template v-if="isQcImage">Reference {{ qcImageIndex + 1 }} of {{ references.length }}. </template>Style, size and batch are not confirmed. Not QC for your own order.</p>
        </template>
      </div>

      <div class="detail-summary">
        <p class="detail-kicker">{{ product.brand }} <span>/</span> {{ categoryLabel }}</p>
        <h1>{{ product.name }}</h1>
        <p class="detail-deck">One item. {{ product.styleCount }} supplied styles. Compare the options here before you visit the agent.</p>
        <div class="detail-current-style"><span>SELECTED STYLE</span><b aria-live="polite">{{ current.styleLabel }}</b></div>
        <div class="detail-price"><strong>{{ referencePrice(current.price) }}</strong><span>{{ approxUsd(current.price) }}</span></div>
        <p class="detail-price-note">Supplied starting reference · not a live quote.<br />Shipping, agent fees and any taxes are extra.</p>
        <div class="detail-qc-reference"><p class="detail-qc-label">{{ qcSummary(product.qc) }}</p><h2>QC references, kept on this page.</h2><p>{{ references.length ? 'Supplied against this parent item. Exact style, size and batch are not confirmed; these are not QC for your own order.' : 'No usable reference gallery is available. Check the source status below; listing photos are not order QC.' }}</p><a href="#item-qc">{{ references.length ? 'Inspect the supplied QC references ↓' : 'Read the QC reference status ↓' }}</a></div>
        <div class="detail-quick-facts"><span>{{ product.styleCount }} source styles</span><span>Stock unknown</span><span>{{ references.length ? `${references.length} parent QC references` : 'QC status below' }}</span></div>
        <div class="detail-desktop-action"><a class="detail-primary" :href="primarySection">{{ references.length ? `View ${references.length} QC reference photos` : `Compare all ${styles.length} styles` }} <span aria-hidden="true">↓</span></a><a v-if="outbound" class="detail-buy-now" data-buy-now="true" :href="outbound" target="_blank" :rel="productRel">Buy Now <span aria-hidden="true">↗</span></a><p>Buy Now opens the Oopbuy item page in a new tab. Confirm the style, size and current price there before paying.</p></div>
        <nav class="detail-section-links" aria-label="On this item page"><a href="#item-styles">Compare styles ↓</a><a href="#item-sizing">Size notes ↓</a><a href="#related-shoes">Similar footwear ↓</a></nav>
      </div>
    </div>
    <nav class="detail-continue" aria-label="Keep exploring this site"><a :href="categoryHref">{{ categoryPeers.length > 1 ? `More ${categoryLabel} styles` : 'Explore other footwear' }} →</a><a v-if="brandPeers.length > 1" :href="`/style-preview?brand=${encodeURIComponent(product.brand)}`">Browse {{ product.brand }} items →</a><a href="/new-arrivals">Recent catalogue updates →</a></nav>
    <ShoeQcGallery :product="product" :selected-style="current.styleLabel" />

    <section id="item-styles" class="detail-section" aria-labelledby="detail-styles-title">
      <div class="detail-section-heading"><div><p class="detail-kicker">01 / THE OPTIONS</p><h2 id="detail-styles-title">Find your style.</h2></div><p>Changing style updates the image and reference price, not the final product destination.</p></div>
      <label v-if="styles.length > 8" class="detail-style-search" for="detail-style-search"><span>Search this item's styles</span><input id="detail-style-search" v-model="styleQuery" type="search" placeholder="Enter a style label or code…" /></label>
      <div v-if="shownStyles.length" class="detail-style-grid" aria-label="Available source styles" tabindex="0">
        <button v-for="card in shownStyles" :key="card.cardId" class="detail-style-option" type="button" :data-style-id="card.cardId" :aria-pressed="current.cardId === card.cardId" @click="selectStyle(card)">
          <img :src="card.image" :alt="`${card.styleLabel} source listing thumbnail`" width="80" height="80" loading="lazy" referrerpolicy="no-referrer" />
          <span>{{ card.styleLabel }}</span><b>{{ referencePrice(card.price) }}</b><span v-if="current.cardId === card.cardId" class="detail-selected-mark">✓ Selected</span>
        </button>
      </div>
      <p v-else class="detail-no-styles">No style label matches. <button type="button" @click="styleQuery = ''">Clear style search</button></p>
      <p class="detail-source-note">{{ shownStyles.length }} of {{ styles.length }} supplied styles shown. Options and availability can change on the live item page.</p>
    </section>

    <section id="item-sizing" class="detail-section detail-sizing" aria-labelledby="detail-sizing-title">
      <div><p class="detail-kicker">02 / BEFORE YOU CHOOSE</p><h2 id="detail-sizing-title">Size & source notes.</h2><p>These are the source-file options for <b>{{ current.styleLabel }}</b>, not a measured fit recommendation.</p><a :href="readingHref('/fit-guide')">Read the fit guide, then return to this style →</a></div>
      <div class="detail-size-box"><h3>As supplied in the listing</h3><p class="detail-size-source">{{ current.sizes || 'Size options were not supplied. Check the current item page.' }}</p><p v-if="current.containsPurchaseTerms" class="detail-condition">This source text includes purchase, custom-order or return conditions. Confirm the current terms before paying.</p><p class="detail-source-note">SOURCE ITEM {{ product.weidianId }} · {{ current.legacyCardId }}<br />QC references are parent-level only; no current stock or seller-policy verification is included.</p></div>
    </section>

    <section class="detail-section" aria-labelledby="detail-checks-title">
      <div class="detail-section-heading"><div><p class="detail-kicker">03 / A BETTER FIRST ORDER</p><h2 id="detail-checks-title">A little less guesswork.</h2></div><p>Practical reading, without turning a listing photo into a quality guarantee.</p></div>
      <div class="detail-reading-grid">
        <a :href="readingHref('/fit-guide')"><span>FIT / 01</span><h3>Measure, then compare.</h3><p>Measure both feet and compare the seller's length guidance. A familiar size label alone does not establish the fit of this shoe.</p><b>Open the fit guide & return to this pair →</b></a>
        <a :href="readingHref('/guide')"><span>QC / 02</span><h3>Inspect your own order.</h3><p>Source photos are references. If your agent provides warehouse photos, check the actual ordered style, pair, size labels and visible finish.</p><b>Read the QC steps & keep comparing →</b></a>
        <a :href="readingHref('/shipping-guide')"><span>SHIPPING / 03</span><h3>Look beyond the item price.</h3><p>Consider local delivery, fees and international shipping. Shoebox volume can affect the quote; removing the box also changes protection.</p><b>Read the packing notes & return to this pair →</b></a>
      </div>
    </section>

    <section id="related-shoes" class="detail-section" aria-labelledby="detail-related-title">
      <div class="detail-section-heading"><div><p class="detail-kicker">04 / KEEP EXPLORING</p><h2 id="detail-related-title">Another direction.</h2></div><a class="detail-index-link" href="/style-preview">Compare all {{ dataset.cards.length }} available styles →</a></div>
      <div class="detail-related-grid"><a v-for="card in related" :key="card.productId" class="detail-related-card" :href="relatedHref(card)"><div class="detail-related-image"><img :src="card.image" :alt="`${parents[card.productId].name}; supplied listing image`" width="400" height="400" loading="lazy" referrerpolicy="no-referrer" /></div><span>{{ card.brand }} · {{ parents[card.productId].styleCount }} styles</span><h3>{{ parents[card.productId].name }}</h3><p>{{ referencePrice(card.price) }} <span aria-hidden="true">→</span></p></a></div>
    </section>

    <div class="detail-community"><div><h2>A question before you decide?</h2><p>Keep reading the first-order notes here. For a product search or after-sales discussion, <a :href="discord" target="_blank" :rel="communityRel">Discord is an optional community help link ↗</a>, not official Oopbuy support.</p></div><a :href="readingHref('/guide')">Read the buying guide →</a></div>
    <section id="item-destination" class="detail-section detail-final-step" aria-labelledby="item-destination-title"><p class="detail-kicker">05 / OPTIONAL FINAL STEP</p><h2 id="item-destination-title">Ready to open the agent?</h2><p>You are viewing <b>{{ product.name }} · {{ current.styleLabel }}</b>. This is an external Oopbuy item page, not a checkout on this site. Confirm the style, size, current price and terms again there. All sibling styles share this same destination; no QC availability is promised.</p><a v-if="outbound" class="detail-outbound" data-final-agent-link="true" :href="outbound" target="_blank" :rel="productRel">Buy Now <span aria-hidden="true">↗</span></a><a class="detail-final-continue" :href="categoryHref">Not ready? Keep comparing footwear here →</a></section>
    <div class="detail-disclosure"><p><template v-if="dataset.release.mode !== 'active'">Draft data preview. Public display permission is unconfirmed. </template>Listing images and supplied QC references are labelled separately. QC references are not independently verified or specific to your order. Stock and authenticity are not verified. USD uses the supplied undated 1 USD = 7.25 CNY reference rate. This independent site does not sell items or handle orders, payments or returns.</p><a href="/style-preview">Return to the shoe index →</a></div>
    <div class="detail-mobile-action"><div><strong>{{ referencePrice(current.price) }}</strong><span>{{ current.styleLabel }} · reference only</span></div><a class="detail-mobile-qc" :href="primarySection">{{ references.length ? 'View QC photos ↓' : 'Compare styles ↓' }}</a><a v-if="outbound" class="detail-buy-now-mobile" data-buy-now="true" :href="outbound" target="_blank" :rel="productRel">Buy Now <span aria-hidden="true">↗</span></a></div>
    <dialog ref="dialog" class="detail-lightbox" :aria-label="isQcImage ? 'Enlarged parent-item QC reference' : 'Enlarged source listing image'"><button type="button" class="detail-lightbox-close" @click="dialog.close()">Close ×</button><img v-if="currentImage && !failedImages.has(currentImage)" :src="currentImage" :alt="`${currentImageAlt}; enlarged view`" referrerpolicy="no-referrer" @error="imageFailed($event.target.currentSrc || $event.target.src)" /><p v-if="isQcImage">{{ product.name }} · QC reference {{ qcImageIndex + 1 }} · Parent item only. Style, size and batch not confirmed. Not QC for your own order.</p><p v-else>{{ product.name }} · {{ current.styleLabel }} · Source listing image, not verified QC.</p></dialog>
  </section>
</template>

<style scoped>
.shoe-detail { padding: 24px 5% 64px; color: var(--ink); font-family: var(--body); min-width: 0; }
.detail-breadcrumb { display: flex; flex-wrap: wrap; gap: 8px; color: var(--muted); font-size: 11px; }
.detail-breadcrumb a:hover, .detail-back { color: var(--blue); }
.detail-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 15px 0 24px; }
.detail-back { display: inline-flex; align-items: center; min-height: 44px; font-size: 12px; font-weight: 600; }
.detail-draft { border: 1px solid #b8c4f7; padding: 5px 9px; color: var(--blue); font-size: 9px; letter-spacing: .05em; }
.detail-hero { display: grid; grid-template-columns: minmax(0,1.08fr) minmax(0,1fr); gap: 6%; align-items: start; }
.detail-gallery, .detail-summary { min-width: 0; }
.detail-main-image { position: relative; aspect-ratio: 1; background: #fff; border: 1px solid var(--line); }
.detail-main-image > img { width: 100%; height: 100%; object-fit: contain; }
.detail-image-tag { position: absolute; left: 14px; bottom: 14px; padding: 5px 10px; max-width: 55%; background: var(--paper); border: 1px solid var(--line); font-size: 11px; overflow-wrap: anywhere; }
.detail-enlarge { position: absolute; right: 10px; top: 10px; min-height: 44px; padding: 9px 12px; border: 1px solid var(--line); background: var(--paper); color: var(--ink); font-size: 12px; }
.detail-image-error { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; color: var(--muted); }
.detail-image-error button { min-height: 44px; background: transparent; border: 1px solid var(--line); padding: 8px 16px; color: var(--blue); }
.detail-thumbnails { display: flex; align-items: center; gap: 12px; padding-top: 14px; flex-wrap: wrap; }
.detail-thumbnails button { flex: 0 0 64px; height: 64px; border: 1px solid var(--line); background: #fff; padding: 3px; }
.detail-thumbnails button[aria-pressed="true"] { border: 2px solid var(--blue); }
.detail-thumbnails img { width: 100%; height: 100%; object-fit: contain; }
.detail-thumbnails p { font-size: 11px; color: var(--muted); line-height: 1.6; flex: 1; min-width: 140px; }
.detail-hero-qc-label { margin-top: 18px; color: var(--blue); font-size: 10px; letter-spacing: .06em; font-weight: 600; }
.detail-qc-thumbnails { display: flex; flex-wrap: wrap; gap: 12px; padding-top: 9px; }
.detail-qc-thumbnails button { display: flex; flex-direction: column; flex: 0 0 72px; min-width: 0; min-height: 80px; padding: 3px; border: 1px solid var(--line); background: #fff; color: var(--ink); }
.detail-qc-thumbnails button[aria-pressed="true"] { border: 2px solid var(--blue); padding: 2px; }
.detail-qc-thumbnails img { width: 100%; height: 57px; object-fit: contain; }
.detail-qc-thumbnails span { font-size: 9px; margin: auto; overflow-wrap: anywhere; }
.detail-qc-thumbnails b { margin: 4px auto 0; color: var(--blue); font-size: 9px; font-weight: 600; }
.detail-gallery-note { margin-top: 9px; color: var(--muted); font-size: 11px; line-height: 1.6; }
.detail-image-tag-qc { color: var(--blue); background: #e9edfc; max-width: 70%; }
.detail-thumbnails button:focus-visible, .detail-qc-thumbnails button:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
.detail-kicker { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .1em; line-height: 1.6; }
.detail-kicker > span { color: var(--blue); margin: 0 8px; }
.detail-summary h1 { font-size: clamp(42px,4.5vw,70px); line-height: 1; text-transform: uppercase; margin: 14px 0 18px; overflow-wrap: anywhere; }
.detail-deck { font-size: 14px; color: var(--muted); line-height: 1.8; }
.detail-current-style { padding: 20px 0 12px; margin-top: 18px; border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 12px; align-items: baseline; }
.detail-current-style > span { color: var(--muted); font-size: 10px; letter-spacing: .08em; }
.detail-current-style b { color: var(--blue); font-size: 16px; overflow-wrap: anywhere; }
.detail-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; }
.detail-price strong { font-size: 27px; font-weight: 600; }
.detail-price > span { color: var(--muted); font-size: 16px; }
.detail-price-note { font-size: 12px; color: var(--muted); margin-top: 6px; line-height: 1.7; }
.detail-qc-reference { margin-top: 22px; padding: 17px 19px; border-left: 3px solid var(--blue); background: #e9edfc; scroll-margin-top: 20px; }
.detail-qc-label { font-size: 10px; color: var(--blue); font-weight: 600; letter-spacing: .06em; }
.detail-qc-reference h2 { font-family: var(--body); font-size: 16px; line-height: 1.5; margin: 8px 0; }
.detail-qc-reference > p:not(.detail-qc-label) { font-size: 12px; line-height: 1.8; color: #515866; }
.detail-qc-reference > a { display: inline-flex; align-items: center; min-height: 44px; font-size: 12px; color: var(--blue); margin-top: 4px; line-height: 1.6; }
.detail-quick-facts { display: flex; flex-wrap: wrap; gap: 7px; margin: 20px 0; }
.detail-quick-facts span { font-size: 11px; border: 1px solid var(--line); padding: 4px 8px; }
.detail-outbound { display: flex; justify-content: space-between; align-items: center; gap: 15px; min-height: 50px; padding: 14px 18px; background: var(--blue); color: white; font-size: 14px; font-weight: 600; }
.detail-outbound:hover { background: var(--ink); }
.detail-desktop-action > p { margin-top: 10px; color: var(--muted); font-size: 12px; line-height: 1.7; }
.detail-primary{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:50px;padding:14px 18px;background:var(--blue);color:#fff;font-size:14px;font-weight:600}.detail-primary:hover{background:var(--ink)}.detail-buy-now{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:50px;margin-top:10px;padding:14px 18px;background:var(--ink);color:#fff;font-size:14px;font-weight:600}.detail-buy-now:hover{background:var(--blue)}.detail-continue{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}.detail-continue>a{display:inline-flex;align-items:center;min-height:44px;padding:10px 14px;border:1px solid var(--line);font-size:12px;color:var(--blue)}
.detail-final-step{background:#eeede7;padding:26px;border:1px solid var(--line)}.detail-final-step>p:not(.detail-kicker){max-width:800px;font-size:13px;line-height:1.9;color:var(--muted);margin:18px 0}.detail-final-step .detail-outbound{max-width:480px;margin-top:18px}.detail-final-continue{display:inline-flex;align-items:center;min-height:44px;font-size:13px;color:var(--blue);margin-top:12px}.detail-community p>a{text-decoration:underline;text-underline-offset:3px}
.detail-section-links { display: flex; flex-wrap: wrap; gap: 10px 24px; margin-top: 20px; border-top: 1px solid var(--line); }
.detail-section-links a { display: inline-flex; align-items: center; min-height: 44px; font-size: 12px; color: var(--blue); }
.detail-section { margin-top: 54px; padding-top: 28px; border-top: 1px solid var(--ink); scroll-margin-top: 24px; min-width: 0; }
.detail-section-heading { display: flex; justify-content: space-between; gap: 32px; align-items: end; margin-bottom: 24px; }
.detail-section h2 { font-size: 44px; margin-top: 7px; line-height: 1; }
.detail-section-heading > p { color: var(--muted); font-size: 13px; max-width: 365px; line-height: 1.7; }
.detail-style-search { display: block; max-width: 460px; margin-bottom: 18px; }
.detail-style-search span { display: block; font-size: 12px; margin-bottom: 7px; }
.detail-style-search input { font: inherit; font-size: 16px; color: var(--ink); width: 100%; padding: 11px 14px; min-height: 46px; border: 1px solid var(--line); border-radius: 0; background: #fff; }
.detail-style-grid { display: grid; grid-template-columns: repeat(8,minmax(0,1fr)); gap: 10px; max-height: 360px; overflow-y: auto; padding: 4px; scrollbar-gutter: stable; overscroll-behavior: contain; }
.detail-style-option { display: flex; align-items: center; flex-direction: column; min-width: 0; padding: 7px; border: 1px solid var(--line); background: transparent; color: var(--ink); font-size: 12px; text-align: center; line-height: 1.5; }
.detail-style-option[aria-pressed="true"] { border: 2px solid var(--blue); padding: 6px; background: #e9edfc; }
.detail-style-option img { aspect-ratio: 1; object-fit: contain; width: 100%; background: white; margin-bottom: 7px; }
.detail-style-option span, .detail-style-option b { overflow-wrap: anywhere; }
.detail-style-option b { font-size: 11px; font-weight: 400; color: var(--muted); margin-top: 4px; }
.detail-selected-mark { color: var(--blue); font-size: 10px; font-weight: 600; margin-top: 4px; }
.detail-source-note { color: var(--muted); font-size: 12px; line-height: 1.8; margin-top: 14px; }
.detail-no-styles { padding: 24px 0; font-size: 14px; }
.detail-no-styles button { padding: 10px; min-height: 44px; background: none; border: 1px solid var(--line); color: var(--blue); }
.detail-sizing { display: grid; grid-template-columns: minmax(0,.85fr) minmax(0,1.25fr); gap: 8%; }
.detail-sizing > div > p:not(.detail-kicker) { font-size: 14px; color: var(--muted); margin-top: 18px; line-height: 1.8; }
.detail-sizing a { display: inline-flex; align-items: center; min-height: 44px; color: var(--blue); font-size: 13px; margin-top: 8px; }
.detail-size-box { padding: 24px; border: 1px solid var(--line); background: #eeede7; min-width: 0; }
.detail-size-box h3 { font-size: 16px; line-height: 1.5; }
.detail-size-source { overflow-wrap: anywhere; font-size: 14px; }
.detail-size-box .detail-condition { padding: 13px; background: #e1e7fe; color: #293c90; font-size: 12px; }
.detail-reading-grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 30px; }
.detail-reading-grid > a { display: flex; flex-direction: column; border-top: 1px solid var(--line); padding-top: 20px; }
.detail-reading-grid > a > span { color: var(--blue); font-size: 10px; letter-spacing: .07em; }
.detail-reading-grid h3 { font-size: 19px; line-height: 1.3; margin: 14px 0; }
.detail-reading-grid p { color: var(--muted); font-size: 13px; line-height: 1.8; margin-bottom: 16px; }
.detail-reading-grid b { color: var(--blue); font-size: 12px; line-height: 1.6; font-weight: 600; margin-top: auto; }
.detail-index-link { display: inline-flex; min-height: 44px; align-items: center; color: var(--blue); font-size: 12px; }
.detail-related-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 22px; }
.detail-related-card { min-width: 0; border-top: 1px solid var(--ink); }
.detail-related-image { aspect-ratio: 1; background: white; overflow: hidden; }
.detail-related-image img { width: 100%; height: 100%; object-fit: contain; }
.detail-related-card > span { display: block; color: var(--muted); font-size: 11px; margin: 12px 0 7px; }
.detail-related-card h3 { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.detail-related-card > p { display: flex; justify-content: space-between; gap: 10px; margin-top: 10px; font-size: 13px; }
.detail-related-card > p > span { color: var(--blue); }
.detail-community { display: flex; justify-content: space-between; gap: 36px; align-items: center; background: var(--ink); color: white; padding: 28px; margin-top: 48px; }
.detail-community h2 { font-size: 34px; line-height: 1.1; }
.detail-community p { font-size: 12px; line-height: 1.8; max-width: 600px; color: #d1d2d5; margin-top: 12px; }
.detail-community > a { flex-shrink: 0; font-size: 13px; padding: 13px 18px; min-height: 46px; border: 1px solid #777; }
.detail-disclosure { border-top: 1px solid var(--line); margin-top: 32px; padding-top: 24px; color: var(--muted); font-size: 11px; line-height: 1.9; }
.detail-disclosure > a { display: inline-block; color: var(--blue); margin-top: 10px; }
.detail-mobile-action { display: none; }
.detail-lightbox { border: 1px solid var(--line); background: var(--paper); width: min(900px,94vw); max-height: 94dvh; padding: 18px; color: var(--ink); }
.detail-lightbox::backdrop { background: #111b; }
.detail-lightbox > img { width: 100%; max-height: 72dvh; object-fit: contain; background: #fff; }
.detail-lightbox p { font-size: 12px; margin-top: 10px; }
.detail-lightbox-close { display: block; min-height: 44px; padding: 8px 14px; margin: 0 0 12px auto; background: transparent; border: 1px solid var(--ink); color: var(--ink); }
@media(max-width:1100px) {
  .detail-hero { gap: 4%; }
  .detail-style-grid { grid-template-columns: repeat(6,minmax(0,1fr)); }
  .detail-summary h1 { font-size: 46px; }
}
@media(max-width:800px) {
  .detail-hero { grid-template-columns: 1fr; gap: 28px; }
  .detail-main-image { max-width: 580px; margin: 0 auto; }
  .detail-style-grid { grid-template-columns: repeat(5,minmax(0,1fr)); }
  .detail-sizing { grid-template-columns: 1fr; gap: 22px; }
  .detail-related-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .detail-reading-grid { gap: 18px; }
}
@media(max-width:600px) {
  .shoe-detail { padding: 18px 5% 40px; }
  .detail-breadcrumb { font-size: 11px; gap: 6px; }
  .detail-breadcrumb > span:last-child { display: none; }
  .detail-toolbar { padding: 8px 0 16px; gap: 8px; }
  .detail-draft { font-size: 8px; padding: 4px 6px; max-width: 49%; }
  .detail-main-image { max-height: 390px; }
  .detail-summary h1 { font-size: 43px; margin-top: 10px; }
  .detail-deck { font-size: 14px; }
  .detail-price strong { font-size: 26px; }
  .detail-thumbnails { gap: 9px; }
  .detail-thumbnails button { flex-basis: 54px; height: 54px; }
  .detail-thumbnails p { font-size: 11px; min-width: 120px; }
  .detail-qc-thumbnails { gap: 9px; }
  .detail-qc-thumbnails button { flex-basis: 64px; min-height: 72px; }
  .detail-qc-thumbnails img { height: 49px; }
  .detail-section { margin-top: 34px; padding-top: 23px; }
  .detail-section-heading { display: block; margin-bottom: 18px; }
  .detail-section h2 { font-size: 37px; }
  .detail-section-heading > p { margin-top: 14px; font-size: 13px; }
  .detail-style-grid { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 9px; max-height: 370px; }
  .detail-style-option { font-size: 12px; }
  .detail-style-option b { font-size: 11px; }
  .detail-reading-grid { grid-template-columns: 1fr; gap: 24px; }
  .detail-reading-grid h3 { font-size: 18px; }
  .detail-size-box { padding: 18px; }
  .detail-related-grid { gap: 24px 14px; }
  .detail-related-card h3 { font-size: 14px; }
  .detail-community { display: block; padding: 22px; margin-top: 34px; }
  .detail-community h2 { font-size: 32px; }
  .detail-community > a { display: inline-block; margin-top: 20px; }
  .detail-disclosure { font-size: 12px; }
  .detail-mobile-action { display: flex; align-items: center; justify-content: space-between; gap: 12px; position: fixed; z-index: 20; bottom: 0; left: 0; right: 0; border-top: 1px solid var(--line); padding: 12px 5% calc(12px + env(safe-area-inset-bottom,0px)); background: var(--paper); box-shadow: 0 -3px 12px #1617190a; }
  .detail-mobile-action > div { display: flex; flex-direction: column; min-width: 0; max-width: 34%; }
  .detail-mobile-action strong { font-size: 15px; line-height: 1.5; }
  .detail-mobile-action > div > span { font-size: 10px; color: var(--muted); line-height: 1.5; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .detail-mobile-action > a { display: flex; align-items: center; justify-content: center; flex-shrink: 0; white-space: nowrap; min-height: 48px; padding: 12px 12px; background: var(--blue); color: #fff; font-size: 12px; font-weight: 600; }
  .detail-mobile-action > a.detail-buy-now-mobile { margin-left: 8px; background: var(--ink); }
  @media(max-width:380px) { .detail-mobile-action > div { max-width: none; flex: 1 1 auto; } .detail-mobile-action > a { padding: 10px 6px; font-size: 11px; } .detail-mobile-action > a.detail-buy-now-mobile { margin-left: 6px; } .detail-mobile-action strong { font-size: 12px; white-space: nowrap; } .detail-mobile-action > div > span { display: none; } }
  :global(body:has(.shoe-detail)) { padding-bottom: calc(96px + env(safe-area-inset-bottom,0px)); }
}
@media(prefers-reduced-motion:reduce) { .shoe-detail { scroll-behavior: auto; } }
</style>
