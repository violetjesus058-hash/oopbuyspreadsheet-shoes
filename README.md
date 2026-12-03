# Oopbuy Spreadsheet Shoes

An English footwear handbook: sizing, everyday styling, shoebox packing and shopping-agent basics. Independent navigation site; it does not sell products or process orders, payments or refunds.

## Development and Cloudflare Pages

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm run dev
pnpm run build
```

Build command: `pnpm run build`. Output directory: `.vitepress/dist`. Node.js 22 and pnpm 10.15.1. The build-validation workflow checks production output on pushes to main.

The configured production origin is `https://oopbuyspreadsheet-shoes.com`, following the repository-name domain convention. Configure that domain in your hosting account before treating it as the canonical public address. This code does not register a domain or create a Cloudflare Pages project.

## Routes

`/`, `/fit-guide`, `/style-guide`, `/shipping-guide`, `/guide`, `/about`, `/privacy-policy`. Legacy copied QC paths redirect to the appropriate footwear pages.

## Content and links

Every product link follows the provided ProductSite filter specification with platform `oopbuy` and UTM source `oopbuy_shoes`. No QC filter is offered. Photo assets are illustrative editorial imagery, not product or warehouse evidence.

Community entry: https://discord.gg/jtc399kUQV

Third-party policies and prices may change. The site makes no claim of brand authorization or guaranteed authenticity.
