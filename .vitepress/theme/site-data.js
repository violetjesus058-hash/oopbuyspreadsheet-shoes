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
      "No. Oopbuy Spreadsheet Shoes is an independent footwear guide and navigation site. We do not sell products, take payments or manage shopping-agent orders. Browse links open a separate product directory with Oopbuy selected for the buying links.",
  },
  {
    question: "Does selecting Oopbuy change which shoes are available?",
    answer:
      "No. The platform parameter selects the buying-link platform on the external directory. It does not prove that a seller has stock or that Oopbuy offers a particular service. Confirm availability and restrictions before ordering.",
  },
  {
    question: "Should I buy my usual shoe size?",
    answer:
      "Not without checking the listing. Measure both feet and compare the longer foot and width with the specific seller’s chart. EU, UK and US labels are not a universal fit guarantee, and an insole measurement is not the same as foot length.",
  },
  {
    question: "Can I view real QC photos here?",
    answer:
      "No. The linked directory currently has no usable QC-photo data. This site explains what to check, but the photographs on our pages are illustrative editorial images, not warehouse QC photos or evidence for a listed product.",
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
