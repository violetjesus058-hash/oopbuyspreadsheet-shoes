#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = spawnSync(process.execPath, ['scripts/shoe-release.mjs', 'render'], {
  cwd: root,
  env: process.env,
  stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status || 1);
const snapshot = JSON.parse(readFileSync(new URL('../.vitepress/theme/data/shoes-release-snapshot.json', import.meta.url), 'utf8'));
const handbook = [
  ['/', 'Oopbuy Spreadsheet Shoes'],
  ['/fit-guide', 'Size & fit'],
  ['/style-guide', 'Style notes'],
  ['/shipping-guide', 'Shipping guide'],
  ['/guide', 'Your first agent order'],
  ['/about', 'About & contact'],
  ['/privacy-policy', 'Privacy policy'],
  ['/style-preview', 'Footwear style index'],
  ['/new-arrivals', 'New arrivals & catalogue updates'],
];
const routes = [
  ...handbook.map(([path, title]) => ({ path, title })),
  ...snapshot.products.map(product => ({ path: `/shoes/${product.weidianId}`, title: product.name })),
];
writeFileSync(new URL('../public/manus-routes.json', import.meta.url), `${JSON.stringify({ routes }, null, 2)}\n`);
console.log(`Footwear ${snapshot.release.mode}: ${snapshot.products.length} parent items, ${snapshot.cards.length} styles, ${routes.length} routes. Unreleased records are excluded.`);
