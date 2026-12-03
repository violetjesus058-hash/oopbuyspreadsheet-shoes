import { defineConfig } from "vitepress";
import { siteName, domain, faq } from "./theme/site-data.js";

const siteTitle = "Oopbuy Spreadsheet Shoes 2027: Fit, Style & Shipping";
const siteDescription =
  "An independent Oopbuy shoe handbook: compare shapes, measure your feet, build everyday outfits and understand shoebox shipping before you browse.";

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
  srcExclude: ["README.md", "TODO.md"],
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
  sitemap: { hostname: domain },
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
      strictPort: true,
      allowedHosts: true,
    },
  },
  markdown: { anchor: { placement: "after" } },
});
