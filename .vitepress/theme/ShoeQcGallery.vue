<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { qcImages, qcSummary } from './qc-reference-logic.mjs';

const props = defineProps({
  product: { type: Object, required: true },
  selectedStyle: { type: String, default: '' },
});
const images = computed(() => qcImages(props.product.qc));
const selectedIndex = ref(0);
const selectedImage = computed(() => images.value[selectedIndex.value] || images.value[0]);
const failedImages = ref(new Set());
const dialog = ref(null);
const audit = computed(() => props.product.qc?.sourceAudit || 'not-checked');
const withheld = computed(() => props.product.qc?.status?.startsWith('withheld-'));
function failed(url) { failedImages.value = new Set([...failedImages.value, url]); }
function retry(url) {
  const next = new Set(failedImages.value);
  next.delete(url);
  failedImages.value = next;
}
function select(index) {
  selectedIndex.value = index;
  dialog.value?.close();
}
watch(() => props.product.productId, () => {
  selectedIndex.value = 0;
  failedImages.value = new Set();
  dialog.value?.close();
});
onBeforeUnmount(() => dialog.value?.close());
</script>

<template>
  <section id="item-qc" class="shoe-qc-gallery" :data-qc-product="product.productId" :data-qc-status="product.qc?.status || 'missing'" aria-labelledby="item-qc-title">
    <div class="shoe-qc-notes">
      <p class="shoe-qc-kicker">QC / THE SUPPLIED REFERENCES</p>
      <h2 id="item-qc-title">Look at the reference photos.</h2>
      <p class="shoe-qc-count">{{ qcSummary(product.qc) }}</p>
      <template v-if="images.length">
        <p>Supplied against this item's product links. View and enlarge the references here, without leaving the site.</p>
        <p class="shoe-qc-scope">Selected style: <b>{{ selectedStyle }}</b>. References belong to <b>{{ product.name }}</b>; the pictured style, size and batch have not been confirmed.</p>
        <p>Not your own order QC or a quality/authenticity guarantee. Check your ordered pair before international shipping.</p>
        <p class="shoe-qc-audit">{{ audit === 'not-checked' ? 'Source audit: not independently checked.' : `Source worksheet audit: ${audit}. This is a supplied assessment, not our verification.` }}</p>
        <p class="shoe-qc-provenance">SUPPLIED QC WORKBOOK · ROW {{ product.qc.provenance.sourceRow }}<br />MATCHED ITEM {{ product.weidianId }}</p>
      </template>
      <p v-else-if="withheld">{{ product.qc.status === 'withheld-mismatch' ? 'The source worksheet flags a possible image mismatch. We have not presented these photos as QC for this item.' : 'The source worksheet flags these links as unavailable. We have not presented them as usable QC for this item.' }} A corrected reference is needed; the item's listing images are still available above.</p>
      <p v-else>No usable QC references are linked to this item. Listing images are separate from warehouse QC; do not treat them as evidence for your own order.</p>
      <a href="#item-styles">Continue comparing styles ↓</a>
      <a href="#item-sizing">Check the supplied size notes ↓</a>
    </div>
    <div v-if="images.length" class="shoe-qc-viewer">
      <p class="shoe-qc-viewer-label">SUPPLIED QC · PARENT-ITEM REFERENCE</p>
      <div class="shoe-qc-image">
        <img v-if="selectedImage && !failedImages.has(selectedImage)" :key="selectedImage" :src="selectedImage" :alt="`${product.name}, supplied parent-item QC reference ${selectedIndex + 1}; exact style and batch not confirmed`" width="1000" height="800" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed(selectedImage)" />
        <div v-else class="shoe-qc-error"><span>QC reference image unavailable</span><button type="button" @click="retry(selectedImage)">Retry QC image ↻</button></div>
        <button v-if="selectedImage && !failedImages.has(selectedImage)" class="shoe-qc-enlarge" type="button" @click="dialog.showModal()">Enlarge QC reference ⤢</button>
      </div>
      <p class="shoe-qc-caption" aria-live="polite">REFERENCE {{ selectedIndex + 1 }} / {{ images.length }} · PARENT ITEM, NOT STYLE-SPECIFIC</p>
      <div class="shoe-qc-thumbnails" aria-label="Supplied QC reference images">
        <button v-for="(image, index) in images" :key="image" type="button" :data-qc-url="image" :aria-label="`View QC reference ${index + 1}`" :aria-pressed="selectedIndex === index" @click="select(index)">
          <img v-if="!failedImages.has(image)" :src="image" :alt="`QC reference ${index + 1} thumbnail for ${product.name}`" width="100" height="80" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed(image)" />
          <span v-else>Image unavailable</span>
          <b>{{ index + 1 }}</b>
        </button>
      </div>
    </div>
    <dialog ref="dialog" class="shoe-qc-dialog" aria-label="Enlarged supplied QC reference">
      <button class="shoe-qc-close" type="button" @click="dialog.close()">Close QC reference ×</button>
      <img v-if="selectedImage && !failedImages.has(selectedImage)" :src="selectedImage" :alt="`${product.name}, enlarged supplied QC reference ${selectedIndex + 1}; parent-item scope only`" referrerpolicy="no-referrer" @error="failed(selectedImage)" />
      <p v-else class="shoe-qc-error">QC reference image unavailable. Close this view and retry the image.</p>
      <p>{{ product.name }} · Reference {{ selectedIndex + 1 }} · Style, size and batch not confirmed. Not your own order QC.</p>
    </dialog>
  </section>
</template>

<style scoped>
.shoe-qc-gallery { display: grid; grid-template-columns: minmax(0,.8fr) minmax(0,1.2fr); gap: 6%; margin-top: 42px; padding: 28px 0 0; border-top: 2px solid var(--ink); scroll-margin-top: 24px; min-width: 0; }
.shoe-qc-notes, .shoe-qc-viewer { min-width: 0; }
.shoe-qc-kicker { color: var(--blue); font-size: 11px; letter-spacing: .08em; font-weight: 600; }
.shoe-qc-notes h2 { font-family: var(--display); font-size: clamp(34px,4vw,48px); line-height: 1.05; margin: 12px 0 18px; }
.shoe-qc-notes > p:not(.shoe-qc-kicker) { color: var(--muted); font-size: 13px; line-height: 1.8; margin-top: 15px; }
.shoe-qc-notes .shoe-qc-count { color: var(--blue); font-weight: 600; }
.shoe-qc-scope { border-left: 3px solid var(--blue); background: #e9edfc; padding: 12px 14px; }
.shoe-qc-notes .shoe-qc-provenance { font-size: 10px; letter-spacing: .04em; }
.shoe-qc-notes > a { display: flex; align-items: center; min-height: 44px; color: var(--blue); font-size: 13px; margin-top: 5px; }
.shoe-qc-viewer-label { color: var(--blue); font-size: 10px; letter-spacing: .04em; margin-bottom: 12px; }
.shoe-qc-image { position: relative; aspect-ratio: 1.25; background: white; border: 1px solid var(--line); }
.shoe-qc-image > img { width: 100%; height: 100%; object-fit: contain; }
.shoe-qc-enlarge { position: absolute; top: 10px; right: 10px; min-height: 44px; padding: 9px 12px; background: var(--paper); border: 1px solid var(--line); font-size: 12px; color: var(--ink); }
.shoe-qc-caption { margin-top: 12px; font-size: 10px; color: var(--muted); line-height: 1.6; letter-spacing: .03em; }
.shoe-qc-thumbnails { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px; }
.shoe-qc-thumbnails > button { display: flex; flex-direction: column; flex: 0 0 90px; width: 90px; min-height: 80px; padding: 4px; background: white; border: 1px solid var(--line); color: var(--ink); }
.shoe-qc-thumbnails > button[aria-pressed="true"] { border: 2px solid var(--blue); padding: 3px; }
.shoe-qc-thumbnails img { width: 100%; height: 66px; object-fit: contain; }
.shoe-qc-thumbnails span { font-size: 10px; line-height: 1.5; margin: auto; }
.shoe-qc-thumbnails b { font-size: 10px; margin: 3px auto; color: var(--blue); }
.shoe-qc-error { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100px; height: 100%; gap: 12px; padding: 18px; color: var(--muted); font-size: 12px; text-align: center; }
.shoe-qc-error > button { min-height: 44px; padding: 8px 14px; background: var(--paper); border: 1px solid var(--line); color: var(--blue); }
.shoe-qc-dialog { width: min(1000px,94vw); max-height: 94dvh; border: 1px solid var(--line); padding: 18px; background: var(--paper); color: var(--ink); }
.shoe-qc-dialog::backdrop { background: #111b; }
.shoe-qc-close { display: block; margin: 0 0 12px auto; min-height: 44px; padding: 9px 13px; background: transparent; border: 1px solid var(--ink); color: var(--ink); }
.shoe-qc-dialog > img { width: 100%; max-height: 72dvh; object-fit: contain; background: white; }
.shoe-qc-dialog > p { margin-top: 10px; font-size: 12px; line-height: 1.7; }
button:focus-visible, a:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
@media(max-width:800px) { .shoe-qc-gallery { grid-template-columns: 1fr; gap: 22px; } .shoe-qc-viewer { grid-row: 1; } }
@media(max-width:600px) { .shoe-qc-gallery { margin-top: 30px; padding-top: 24px; } .shoe-qc-notes h2 { font-size: 37px; } .shoe-qc-thumbnails { gap: 10px; } .shoe-qc-thumbnails > button { flex-basis: 76px; width: 76px; } .shoe-qc-enlarge { right: 7px; top: 7px; font-size: 11px; } }
</style>
