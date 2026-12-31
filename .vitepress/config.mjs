import { defineConfig } from "vitepress";
import { readFileSync } from "node:fs";
import { siteName, domain, faq } from "./theme/site-data.js";

const siteTitle = "Oopbuy Spreadsheet Shoes 2027: Fit, Style & Shipping";
const siteDescription =
  "An independent Oopbuy shoe handbook: compare shapes, measure your feet, build everyday outfits and understand shoebox shipping before you browse.";
const releaseData = JSON.parse(readFileSync(new URL('./theme/data/shoes-release-snapshot.json', import.meta.url), 'utf8'));
const isPreview = releaseData.release.mode !== 'active';
const footwearIds = new Set(releaseData.products.map(product => product.weidianId));
const releaseProducts = new Map(releaseData.products.map(product => [`/shoes/${product.weidianId}`, product]));
const latestCatalogueChange = [...releaseData.products.map(product => product.updatedAt), releaseData.release.latestPublishedAt]
  .filter(value => typeof value === 'string' && Number.isFinite(Date.parse(value)))
  .sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) || null;
const isCataloguePath = path => path === '/style-preview' || path === '/new-arrivals' || path.startsWith('/shoes/');

function pagePath(relativePath) {
  if (relativePath === "index.md") return "/";
  return "/" + relativePath.replace(/(?:\/index)?\.md$/, "").replace(/\/$/, "");
}

export default defineConfig({
  title: siteTitle,
  titleTemplate: false,
  description: siteDescription,
  lang: "en-US",
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ["README.md", "TODO.md", "requirements.md", "architecture.md", "sites/**"],
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/logo.svg" }],
    ["link", { rel: "icon", type: "image/png", href: "/favicon.png" }],
    ["link", { rel: "apple-touch-icon", href: "/favicon.png" }],
    [
      "link",
      {
        rel: "preload",
        href: "/fonts/barlow-condensed-1.ttf",
        as: "font",
        type: "font/ttf",
        crossorigin: "",
      },
    ],
    ["meta", { name: "theme-color", content: "#2049ee" }],
    ["meta", { property: "og:site_name", content: siteName }],
    ["meta", { property: "og:image", content: `${domain}/favicon.png` }],
    ["meta", { property: "og:image:alt", content: `${siteName} symbol` }],
    ["meta", { name: "twitter:card", content: "summary" }],
    ["meta", { name: "twitter:image", content: `${domain}/favicon.png` }],
    [
      "script",
      {
        charset: "UTF-8",
        id: "LA_COLLECT",
        src: "//sdk.51.la/js-sdk-pro.min.js",
      },
    ],
    ["script", {}, 'LA.init({id:"3SJCXa7aGEzP6NlZ",ck:"3SJCXa7aGEzP6NlZ"})'],
  ],
  transformHead({ pageData, title, description }) {
    if (pageData.isNotFound || pageData.relativePath === "404.md") {
      return [["meta", { name: "robots", content: "noindex, follow" }]];
    }
    const path = pagePath(pageData.relativePath);
    const url = domain + path;
    const desc =
      pageData.frontmatter.description || description || siteDescription;
    const isArticle = [
      "fit-guide.md",
      "style-guide.md",
      "shipping-guide.md",
      "guide.md",
    ].includes(pageData.relativePath);
    const head = [
      ["link", { rel: "canonical", href: url }],
      [
        "meta",
        { property: "og:type", content: isArticle ? "article" : "website" },
      ],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: desc }],
      ["meta", { property: "og:url", content: url }],
      ["meta", { name: "twitter:title", content: title }],
      ["meta", { name: "twitter:description", content: desc }],
    ];
    if (isPreview && isCataloguePath(path)) head.push(['meta', { name: 'robots', content: 'noindex, nofollow' }]);
    const ld =
      path === "/"
        ? {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faq.map(({ question, answer }) => ({
              "@type": "Question",
              name: question,
              acceptedAnswer: { "@type": "Answer", text: answer },
            })),
          }
        : {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: siteName,
                item: domain + "/",
              },
              {
                "@type": "ListItem",
                position: 2,
                name: pageData.title,
                item: url,
              },
            ],
          };
    head.push([
      "script",
      { type: "application/ld+json" },
      JSON.stringify(ld).replace(/</g, "\\u003c"),
    ]);
    return head;
  },
  sitemap: {
    hostname: domain,
    transformItems: (items) => items.flatMap(item => {
      const path = '/' + item.url.replace(/^\//, '').replace(/\.html$/, '').replace(/\/$/, '');
      if (isPreview && isCataloguePath(path)) return [];
      const product = releaseProducts.get(path);
      const lastmod = product?.updatedAt || (['/', '/style-preview', '/new-arrivals'].includes(path) ? latestCatalogueChange : null);
      return [{ ...item, ...(lastmod ? { lastmod } : {}) }];
    }),
  },
  vite: {
    plugins: [{
      name: 'footwear-preview-missing-item',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const match = (req.url || '').split(/[?#]/)[0].match(/^\/shoes\/([^/.]+)(?:\.html)?\/?$/);
          if (!match || footwearIds.has(match[1])) return next();
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' });
          res.end('<!doctype html><html lang="en"><head><meta name="robots" content="noindex, nofollow"><title>Item not found | Oopbuy Shoes</title></head><body><main><h1>This item is not in the available shoe index.</h1><p>The item is unknown or has not been released.</p><a href="/style-preview">Back to the style index</a></main></body></html>');
        });
      },
    }],
    server: {
      host: "0.0.0.0",
      port: 3000,
      strictPort: true,
      allowedHosts: true,
    },
  },
  markdown: { anchor: { placement: "after" } },
});
