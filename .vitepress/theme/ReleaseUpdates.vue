<script setup>
import { computed } from 'vue';
import dataset from './data/shoes-release-snapshot.json';
import { qcSummary } from './qc-reference-logic.mjs';

const props = defineProps({ compact: { type: Boolean, default: false } });
const preview = dataset.release.mode !== 'active';
const categoryNames = { casual_shoes: 'Casual shoes', sneakers: 'Sneakers', slippers: 'Slippers', boots: 'Boots', football_boots: 'Football boots' };
const prefix = computed(() => props.compact ? 'home-updates' : 'catalogue-updates');
const products = computed(() => {
  const ordered = [...dataset.products].sort((a, b) => (b.updatedAt || b.firstPublishedAt || '').localeCompare(a.updatedAt || a.firstPublishedAt || ''));
  return props.compact ? ordered.slice(0, 3) : ordered;
});
const firstCard = product => dataset.cards.find(card => card.productId === product.productId);
const itemHref = product => `/shoes/${product.weidianId}?from=${encodeURIComponent(props.compact ? '/#home-updates' : '/new-arrivals#catalogue-updates')}`;
function dateLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: dataset.release.timezone }).format(new Date(value));
}
</script>

<template>
  <section :id="prefix" class="release-updates" :class="{ 'updates-compact': compact }" :aria-labelledby="`${prefix}-title`">
    <header class="updates-heading">
      <div><p class="updates-kicker">THE RELEASE NOTES</p><h2 v-if="compact" :id="`${prefix}-title`">New pairs.<br /><span>Clear records.</span></h2><h1 v-else :id="`${prefix}-title`">New footwear.<br /><span>More to compare.</span></h1></div>
      <div class="updates-intro"><p>Small releases, whole items. All styles of one parent item arrive together, so a new colour is not counted as another new product.</p><a v-if="compact" href="/new-arrivals">See all catalogue updates →</a><a v-else href="/style-preview">Compare the available photos & styles →</a></div>
    </header>
    <div v-if="preview" class="updates-status"><b>PREPARED FOR PREVIEW</b><p>{{ dataset.products.length }} starting items cover all five footwear categories. These are draft additions, not a backdated publication history. The daily release schedule is not active.</p></div>
    <p v-else class="updates-live-note">Dates below record first publication, not today's build date. Later releases add up to {{ dataset.release.dailyLimit }} parent items per release day; a paused or empty queue does not create a new entry.</p>
    <div class="updates-list">
      <article v-for="product in products" :key="product.productId" class="update-row" :data-release-product="product.productId">
        <a class="update-image" :href="itemHref(product)" tabindex="-1" aria-hidden="true"><img v-if="firstCard(product)" :src="firstCard(product).image" :alt="`${product.name}; source listing image`" width="180" height="180" loading="lazy" referrerpolicy="no-referrer" /></a>
        <div class="update-copy"><p class="update-meta"><span>{{ categoryNames[product.category.l2] || 'Footwear' }}</span><time v-if="!preview && product.firstPublishedAt" :datetime="product.firstPublishedAt">Added {{ dateLabel(product.firstPublishedAt) }}</time><span v-else>Preview selection · not yet public</span></p><h3><a :href="itemHref(product)">{{ product.name }}</a></h3><p>{{ product.styleCount }} styles · Listing photos available · {{ qcSummary(product.qc) }}</p><p v-if="!preview && product.updatedAt && product.updatedAt !== product.firstPublishedAt" class="update-revised">Content updated <time :datetime="product.updatedAt">{{ dateLabel(product.updatedAt) }}</time></p></div>
        <a class="update-action" :href="itemHref(product)">Compare photos & sizes <span aria-hidden="true">→</span></a>
      </article>
    </div>
    <div v-if="!compact" class="updates-explainer"><h2>What counts as an update?</h2><p>A newly available parent item gets one first-publication entry, including all its supplied styles. A substantive correction or a sourced QC addition can have a separate content-update date. Rebuilding the same catalogue, changing a footer year or reaching midnight does not make an item new.</p><p>Update thumbnails are listing images. Item pages show separately labelled, supplied parent-item QC references where usable; the exact style, size and batch are not confirmed. Flagged mismatches or unavailable links are not shown as usable QC. Inspect your own order's warehouse photos before international shipping.</p></div>
  </section>
</template>

<style scoped>
.release-updates{padding:52px 5% 64px;background:var(--paper);color:var(--ink);font-family:var(--body);border-top:1px solid var(--line);min-width:0}.updates-heading{display:flex;justify-content:space-between;align-items:end;gap:42px;margin-bottom:28px}.updates-kicker{font-size:11px;letter-spacing:.13em;color:var(--muted);margin-bottom:14px;font-weight:600}.updates-heading h1,.updates-heading h2{font-family:var(--display);font-size:clamp(48px,5.5vw,78px);line-height:.95;text-transform:uppercase}.updates-heading h1 span,.updates-heading h2 span{color:var(--blue)}.updates-intro{max-width:420px;font-size:14px;line-height:1.8;color:var(--muted)}.updates-intro>a{display:inline-flex;align-items:center;min-height:44px;color:var(--blue);font-weight:600;margin-top:10px;font-size:13px}.updates-status{border-left:3px solid var(--blue);background:#e9edfc;padding:16px 20px;margin-bottom:10px;font-size:12px;line-height:1.8}.updates-status>b{font-size:10px;letter-spacing:.08em;color:var(--blue)}.updates-status>p{margin-top:4px}.updates-live-note{font-size:13px;color:var(--muted);line-height:1.8;margin-bottom:20px}.update-row{display:flex;align-items:center;gap:22px;padding:22px 0;border-bottom:1px solid var(--line);min-width:0}.update-image{width:105px;flex:0 0 105px;aspect-ratio:1;background:#fff;overflow:hidden}.update-image img{width:100%;height:100%;object-fit:contain}.update-copy{min-width:0;flex:1}.update-meta{display:flex;flex-wrap:wrap;gap:6px 15px;font-size:10px;line-height:1.7;color:var(--muted)}.update-meta>span:first-child{text-transform:uppercase;letter-spacing:.05em;color:var(--blue)}.update-copy h3{font-family:var(--body);font-size:18px;line-height:1.5;margin:5px 0}.update-copy>p:not(.update-meta){font-size:12px;line-height:1.8;color:var(--muted)}.update-copy h3 a:hover{color:var(--blue)}.update-action{display:flex;align-items:center;justify-content:space-between;min-height:46px;gap:18px;font-size:12px;font-weight:600;color:var(--blue);border-bottom:1px solid var(--blue);flex-shrink:0}.updates-explainer{max-width:800px;margin-top:40px}.updates-explainer h2{font-size:36px;line-height:1.1;margin-bottom:18px}.updates-explainer p{font-size:14px;line-height:1.9;color:var(--muted);margin-top:14px}
@media(max-width:800px){.updates-heading{display:block}.updates-intro{max-width:650px;margin-top:22px}.update-row{gap:16px;flex-wrap:wrap}.update-action{margin-left:121px}.update-copy{flex-basis:calc(100% - 125px)}.updates-heading h1,.updates-heading h2{font-size:56px}}
@media(max-width:600px){.release-updates{padding:32px 5% 40px}.updates-heading h1,.updates-heading h2{font-size:47px}.updates-intro{font-size:13px;margin-top:18px}.updates-status{padding:13px 15px;font-size:12px}.update-image{width:72px;flex-basis:72px}.update-row{gap:10px 14px;padding:19px 0}.update-copy{flex-basis:calc(100% - 90px)}.update-meta{font-size:10px;gap:3px}.update-copy h3{font-size:16px;overflow-wrap:anywhere}.update-action{margin-left:86px;font-size:12px;min-height:44px}.update-copy>p:not(.update-meta){font-size:12px}.updates-explainer h2{font-size:32px}.updates-explainer p{font-size:13px}}
</style>
