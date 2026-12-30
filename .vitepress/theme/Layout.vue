<script setup>
import { computed, ref, watch } from "vue";
import { useData, useRoute } from "vitepress";
import { discord, communityRel } from "./site-data.js";
import GuideRecommendations from './GuideRecommendations.vue';

const { frontmatter, page } = useData();
const route = useRoute();
const guidePath = computed(() => route.path.replace(/\.html$/, '').replace(/\/$/, ''));
const isGuide = computed(() => ['/fit-guide', '/style-guide', '/shipping-guide', '/guide'].includes(guidePath.value));
const menuOpen = ref(false);
watch(
  () => route.path,
  () => {
    menuOpen.value = false;
  },
);
const nav = [
  ["The handbook", "/"],
  ["Style index", "/style-preview"],
  ["New arrivals", "/new-arrivals"],
  ["Size & fit", "/fit-guide"],
  ["Style notes", "/style-guide"],
  ["Shipping", "/shipping-guide"],
];
</script>

<template>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <div class="site-shell">
    <div class="notice-bar">
      An independent footwear handbook. Not a shop, not a shopping agent.
    </div>
    <header class="site-header" @keydown.esc="menuOpen = false">
      <a class="wordmark" href="/" aria-label="Oopbuy Spreadsheet Shoes home">
        <img
          src="/logo.svg"
          alt="Oopbuy Spreadsheet Shoes logo"
          width="34"
          height="34"
        />
        <span>OOPBUY<span class="wordmark-sub">SPREADSHEET SHOES</span></span>
      </a>
      <button
        class="menu-toggle"
        type="button"
        :aria-expanded="menuOpen"
        aria-controls="primary-nav"
        @click="menuOpen = !menuOpen"
      >
        {{ menuOpen ? "Close" : "Menu" }}
        <span aria-hidden="true">{{ menuOpen ? "−" : "+" }}</span>
      </button>
      <nav
        id="primary-nav"
        class="primary-nav"
        :class="{ 'is-open': menuOpen }"
        aria-label="Main navigation"
      >
        <a
          v-for="[label, href] in nav"
          :key="href"
          :href="href"
          @click="menuOpen = false"
          :aria-current="
            route.path === href || route.path === href + '.html'
              ? 'page'
              : undefined
          "
          >{{ label }}</a
        >
        <a
          class="nav-community"
          href="/guide"
          @click="menuOpen = false"
          >Buying guide <span aria-hidden="true">→</span></a
        >
      </nav>
    </header>

    <main
      id="main-content"
      :class="[frontmatter.homepage ? 'home-main' : 'article-main']"
    >
      <template v-if="page.isNotFound">
        <div class="not-found">
          <p class="eyebrow">404 / OFF THE ROUTE</p>
          <h1>This page took a wrong turn.</h1>
          <p>Try the footwear handbook or one of our practical guides.</p>
          <a class="button" href="/"
            >Back to the handbook <span aria-hidden="true">→</span></a
          >
        </div>
      </template>
      <template v-else-if="frontmatter.homepage">
        <Content />
      </template>
      <template v-else>
        <div class="article-top">
          <a href="/">The handbook</a><span aria-hidden="true">/</span
          ><span>{{ frontmatter.section || "Field notes" }}</span>
        </div>
        <div class="article-layout">
          <article class="article-content"><Content class="vp-doc" /><GuideRecommendations v-if="isGuide" :guide-path="guidePath" /></article>
          <aside class="reading-aside" aria-label="More from the handbook">
            <span class="eyebrow">KEEP READING</span>
            <a href="/fit-guide"
              >01 / Measure before you choose <span>→</span></a
            >
            <a href="/style-guide"
              >02 / Build the outfit from the ground up <span>→</span></a
            >
            <a href="/shipping-guide"
              >03 / Keep the box, or leave it? <span>→</span></a
            >
            <a href="/guide"
              >New to shopping agents? Start here <span>→</span></a
            >
            <a href="/style-preview">Back to comparing shoes <span>→</span></a>
            <a href="/new-arrivals">Recently added items <span>→</span></a>
            <div class="aside-note">
              <b>A guide, not a guarantee.</b>
              <p>
                Listing details, prices and agent policies can change. Check the
                current source before you order.
              </p>
            </div>
          </aside>
        </div>
      </template>
    </main>

    <footer class="site-footer">
      <div class="footer-top">
        <div>
          <a class="footer-brand" href="/"
            >OOPBUY<br />SPREADSHEET SHOES<span aria-hidden="true">.</span></a
          >
          <p>Less guesswork. Better-informed footwear choices.</p>
        </div>
        <div class="footer-links">
          <span class="eyebrow">THE HANDBOOK</span
          ><a href="/style-preview">Style index</a
          ><a href="/new-arrivals">New arrivals & updates</a
          ><a href="/fit-guide">Size & fit</a
          ><a href="/style-guide">Style notes</a
          ><a href="/shipping-guide">Shipping guide</a
          ><a href="/guide">Your first agent order</a>
        </div>
        <div class="footer-links">
          <span class="eyebrow">MORE TO EXPLORE</span
          ><a href="/style-preview"
            >Compare the available shoes →</a
          ><a :href="discord" target="_blank" :rel="communityRel"
            >Discord community ↗</a
          ><a href="/about">About & contact</a
          ><a href="/privacy-policy">Privacy policy</a>
        </div>
      </div>
      <div class="footer-bottom">
        <p>
          Independent navigation site. We do not sell products or manage
          payments, orders, returns or refunds. No affiliation with Oopbuy or
          any footwear brand is claimed.
        </p>
        <span>© 2026 · Made for thoughtful browsing.</span>
      </div>
    </footer>
  </div>
</template>
