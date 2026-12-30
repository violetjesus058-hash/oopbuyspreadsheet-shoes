<script setup>
import StyleCatalogPreview from './StyleCatalogPreview.vue';
import ReleaseUpdates from './ReleaseUpdates.vue';
import {
  discord,
  communityRel,
  faq,
} from "./site-data.js";

const useCases = [
  {
    number: "01",
    title: "Everyday, pared back.",
    tag: "THE LOW-PROFILE PAIR",
    text: "A lower sole and a quieter upper work with straight trousers, jeans and a simple tee. Start here if you want one understated pair rather than a statement shoe.",
    detail: "Check: toe room, heel hold and how the collar sits.",
    href: '/style-preview?category=casual_shoes',
    label: 'Compare casual-shoe styles',
  },
  {
    number: "02",
    title: "A little more volume.",
    tag: "THE RETRO-INSPIRED PAIR",
    text: "A fuller shape can balance relaxed denim or a wider trouser leg. Look at the whole silhouette, not just the side profile in a close-up photo.",
    detail: "Check: width, sole shape and trouser proportions.",
    href: '/style-preview?category=sneakers',
    label: 'Compare sneaker silhouettes',
  },
  {
    number: "03",
    title: "Room in the budget.",
    tag: "THE CONSIDERED FIRST ORDER",
    text: "Set aside money for shipping before you set an item-price limit. A lower sticker price is only useful if the size, materials and delivery costs make sense too.",
    detail: "Check: the item price is not the landed cost.",
    href: '/style-preview',
    label: 'Compare item-price references',
  },
];
const steps = [
  [
    "Choose & order",
    "Confirm the size, colour and source link. Your first payment covers the item and any shipping within China.",
  ],
  [
    "Wait for the warehouse",
    "The seller sends the pair to the agent. Arrival time and storage rules depend on the seller and platform.",
  ],
  [
    "Review before shipping",
    "Check the size label, both shoes and any measurements. Ask about a problem while the pair is still in China.",
  ],
  [
    "Pack & send abroad",
    "Choose protection, a shipping line and any insurance. International shipping is a separate payment.",
  ],
];
</script>

<template>
  <div class="handbook-home">
    <section class="hero" aria-labelledby="home-title">
      <div class="hero-copy">
        <p class="eyebrow">
          <span class="blue-dot" aria-hidden="true"></span> THE FOOTWEAR
          HANDBOOK / 2027 EDITION
        </p>
        <h1 id="home-title">
          Oopbuy<br />Spreadsheet<br /><span>Shoes.</span>
        </h1>
        <p class="hero-strap">Find the shoe.<br />Look a little closer.</p>
        <p class="hero-intro">
          Find a style, inspect the supplied QC reference photos and compare the size
          notes—all on this site. QC references belong to the parent item, not a
          confirmed style or your own warehouse order.
        </p>
        <div class="hero-actions">
          <a class="button" href="/style-preview"
            >Browse shoes & QC references <span aria-hidden="true">→</span></a
          ><a class="text-link" href="/guide"
            >How to check your order QC <span aria-hidden="true">→</span></a
          >
        </div>
        <div class="hero-footnote">
          <span>01 / PHOTOS</span><span>02 / SIZE</span><span>03 / SHIPPING</span>
        </div>
      </div>
      <figure class="hero-visual">
        <img
          class="hero-photo"
          src="/images/shoe-editorial.webp"
          alt="Illustrative unbranded low-top sneaker worn with relaxed charcoal trousers on a concrete ledge"
          width="1000"
          height="1250"
          fetchpriority="high"
        />
        <div class="photo-sticker" aria-hidden="true">
          LOOK CLOSER.<br />ORDER SMARTER.
        </div>
        <figcaption>
          <span>FIELD NOTE / 001</span
          ><span>Illustrative editorial image · not a product listing</span>
        </figcaption>
      </figure>
    </section>

    <div class="editorial-strip">
      <p>
        A shoe directory helps you browse.<br /><b
          >A handbook helps you choose.</b
        >
      </p>
      <a href="/new-arrivals"
        >Already know what you want?<br /><span
          >See the latest items here →</span
        ></a
      >
    </div>

    <StyleCatalogPreview compact />
    <ReleaseUpdates compact />

    <section
      id="choose"
      class="section-wrap choose-section"
      aria-labelledby="choose-title"
    >
      <div class="section-heading">
        <div>
          <p class="eyebrow">01 / CHOOSE YOUR DIRECTION</p>
          <h2 id="choose-title">Start with your day,<br />not a logo.</h2>
        </div>
        <p>
          You do not need fifty tabs. You need a useful starting point, a
          realistic budget and a few good questions.
        </p>
      </div>
      <div class="use-cases">
        <article v-for="item in useCases" :key="item.number" class="use-case">
          <span class="case-number">{{ item.number }}</span>
          <p class="eyebrow">{{ item.tag }}</p>
          <h3>{{ item.title }}</h3>
          <p>{{ item.text }}</p>
          <p class="case-check">{{ item.detail }}</p>
          <a
            class="inline-link"
            :href="item.href"
            >{{ item.label }} <span aria-hidden="true">→</span></a
          >
        </article>
      </div>
      <p class="section-note">
        Keep comparing on this site. These are source-data browsing directions,
        not tested product recommendations or promises of fit. Reference prices
        exclude shipping, and current availability must be checked before ordering.
      </p>
    </section>

    <section class="fit-feature" aria-labelledby="fit-title">
      <div class="fit-feature-title">
        <p class="eyebrow">02 / THE FIT NOTE</p>
        <h2 id="fit-title">
          Your usual size<br />is not a<br /><em>measurement.</em>
        </h2>
        <a class="button light" href="/fit-guide"
          >Read the measuring guide <span aria-hidden="true">→</span></a
        >
      </div>
      <div class="fit-feature-copy">
        <p class="large-copy">
          Two shoes can share a size label and feel completely different.
        </p>
        <p>
          Start with the length and width of both feet, wearing the socks you
          plan to use. Compare the longer foot with the listing’s own chart,
          then check what the chart actually measures: foot length, insole
          length or something else.
        </p>
        <div class="fit-points">
          <div>
            <span>01</span>
            <p>
              <b>Measure both feet.</b><br />Record the longer foot and the
              width, rather than guessing from a familiar label.
            </p>
          </div>
          <div>
            <span>02</span>
            <p>
              <b>Read the specific chart.</b><br />Do not treat an EU / UK / US
              conversion as proof of a good fit.
            </p>
          </div>
          <div>
            <span>03</span>
            <p>
              <b>Ask before you order.</b><br />If the chart is unclear or the
              width is missing, resolve it before paying.
            </p>
          </div>
        </div>
      </div>
    </section>

    <section class="section-wrap style-feature" aria-labelledby="style-title">
      <figure class="style-visual">
        <img
          src="/images/style-editorial.webp"
          alt="Illustrative everyday outfits pairing neutral low-top shoes with straight trousers and relaxed denim"
          width="1200"
          height="800"
          loading="lazy"
        />
        <figcaption>
          Different proportions. One simple idea: let the shoe and the hem work
          together. Illustrative image.
        </figcaption>
      </figure>
      <div class="style-copy">
        <p class="eyebrow">03 / STYLE NOTES</p>
        <h2 id="style-title">The outfit starts<br />at ground level.</h2>
        <p>
          A slim sneaker can disappear under a very wide hem. A chunky sole can
          overwhelm a narrow trouser leg. Neither is a rule against wearing it;
          it is a reason to check the proportions.
        </p>
        <p>
          Our style notes start with shape, colour and the clothes you already
          own—not a must-buy list.
        </p>
        <a class="inline-link" href="/style-guide"
          >Read the everyday styling notes <span aria-hidden="true">→</span></a
        >
      </div>
    </section>

    <section
      class="section-wrap shipping-feature"
      aria-labelledby="shipping-title"
    >
      <div class="shipping-intro">
        <p class="eyebrow">04 / THE BOX QUESTION</p>
        <h2 id="shipping-title">Keep the box.<br />Or leave it?</h2>
        <p>
          There is a trade-off, not a universal answer. Think about the shoe,
          the packaging you need and how the chosen line charges.
        </p>
        <a class="inline-link" href="/shipping-guide"
          >Understand shoe shipping <span aria-hidden="true">→</span></a
        >
      </div>
      <div class="shipping-options">
        <article>
          <span class="option-tag">KEEP IT WHEN…</span>
          <h3>Protection matters more.</h3>
          <p>
            A box can protect shape, separate a delicate finish and make storage
            easier. It also adds size and weight. Ask about outer packing rather
            than assuming the original box is enough.
          </p>
        </article>
        <article>
          <span class="option-tag">REMOVE IT WHEN…</span>
          <h3>The parcel can pack smarter.</h3>
          <p>
            Less packaging may mean a smaller parcel. Confirm how the shoes will
            be protected instead, and compare the final quote. Removing a box
            does not guarantee a saving.
          </p>
        </article>
      </div>
    </section>

    <section class="journey-section" aria-labelledby="journey-title">
      <div class="section-wrap">
        <div class="section-heading">
          <div>
            <p class="eyebrow">05 / YOUR FIRST AGENT ORDER</p>
            <h2 id="journey-title">From a link<br />to your doorstep.</h2>
          </div>
          <p>
            A shopping agent buys on your behalf in China and forwards the
            parcel abroad. The warehouse stop is part of the process, not a
            second purchase.
          </p>
        </div>
        <ol class="journey-steps">
          <li v-for="(step, index) in steps" :key="step[0]">
            <span class="step-number" aria-hidden="true">0{{ index + 1 }}</span>
            <h3>{{ step[0] }}</h3>
            <p>{{ step[1] }}</p>
          </li>
        </ol>
        <a class="inline-link" href="/guide"
          >Read the first-order guide <span aria-hidden="true">→</span></a
        >
      </div>
    </section>

    <section
      id="community"
      class="community-feature"
      aria-labelledby="community-title"
    >
      <div>
        <p class="eyebrow">A SECOND OPINION HELPS.</p>
        <h2 id="community-title">Find a pair.<br />Ask a question.</h2>
      </div>
      <div>
        <p>
          Looking for a particular style, unsure about a size chart or working
          through an after-sales question? Bring the question to our Discord
          community.
        </p>
        <a class="button" href="/guide"
          >Read the first-order guide <span aria-hidden="true">→</span></a>
        <p><a class="inline-link" :href="discord" target="_blank" :rel="communityRel">Still need a hand? Ask on Discord ↗</a></p>
        <p class="community-note">
          Community advice is not official agent support. Orders, returns and
          refunds must be handled with the platform or seller. Never post
          passwords, payment details or your full address.
        </p>
      </div>
    </section>

    <section
      id="faq"
      class="section-wrap faq-section"
      aria-labelledby="faq-title"
    >
      <div>
        <p class="eyebrow">06 / GOOD QUESTIONS</p>
        <h2 id="faq-title">Before you<br />open another tab.</h2>
        <p>The useful answers, without the sales pitch.</p>
      </div>
      <div class="faq-list">
        <details v-for="item in faq" :key="item.question">
          <summary>
            {{ item.question
            }}<span class="faq-toggle" aria-hidden="true">+</span>
          </summary>
          <p>{{ item.answer }}</p>
        </details>
      </div>
    </section>
  </div>
</template>
