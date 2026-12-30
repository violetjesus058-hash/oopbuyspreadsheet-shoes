export const siteName = "Oopbuy Spreadsheet Shoes";
export const domain = "https://oopbuyspreadsheet-shoes.com";
export const discord = "https://discord.gg/jtc399kUQV";
export const productRel = "nofollow sponsored noopener noreferrer";
export const communityRel = "nofollow noopener noreferrer";

export function productUrl(options = {}, campaign = "content") {
  const params = new URLSearchParams({ view: "styles", platform: "oopbuy" });
  const filters = { category: "shoe", ...options };
  for (const key of [
    "category",
    "price",
    "season",
    "use",
    "brand",
    "sort",
    "page",
    "limit",
  ]) {
    if (filters[key]) params.set(key, String(filters[key]));
  }
  params.set("utm_source", "oopbuy_shoes");
  params.set("utm_medium", "referral");
  params.set("utm_campaign", campaign);
  return `https://productsite-8wf.pages.dev/?${params.toString()}`;
}

export const faq = [
  {
    question: "Does this website sell shoes?",
    answer:
      "No. Oopbuy Spreadsheet Shoes is an independent footwear guide and navigation site. Browse photos, styles, size notes and related items here. Only the optional agent link at the end of an item detail opens Oopbuy; we do not take payments or manage orders.",
  },
  {
    question: "Why do different style cards belong to the same item?",
    answer:
      "Each card represents one supplied style. Several styles can share one parent item, so you can switch images and compare them on the same detail page. If you later open the agent, all those styles use the same item link; choose your style and size again there.",
  },
  {
    question: "Should I buy my usual shoe size?",
    answer:
      "Not without checking the listing. Measure both feet and compare the longer foot and width with the specific seller’s chart. EU, UK and US labels are not a universal fit guarantee, and an insole measurement is not the same as foot length.",
  },
  {
    question: "Can I view real QC photos here?",
    answer:
      "Yes. Matched item pages show the supplied QC-reference images inline, separately from listing photos. The QC workbook maps them to parent product links, not a confirmed style, size or batch, and most have not been independently checked. Source-flagged mismatches or unavailable links are not shown as usable QC. These references never replace checking your own warehouse order.",
  },
  {
    question: "Will removing the shoebox always save money?",
    answer:
      "Not always. Removing packaging may reduce weight or volume, but the saving depends on your shipping line and final parcel. Keep appropriate protection, and compare the packed dimensions and total quoted cost before deciding.",
  },
  {
    question: "Where can I ask for product-finding or after-sales help?",
    answer:
      "Join the linked Discord community for product pointers and discussions about sizing, QC or shipping. For refunds, returns, payments or a specific order, contact the shopping agent or seller directly. Do not post private order details in public channels.",
  },
];
