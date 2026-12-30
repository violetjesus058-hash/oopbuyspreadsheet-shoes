import { readFileSync } from 'node:fs';
import { qcImages } from '../.vitepress/theme/qc-reference-logic.mjs';

const dataset = JSON.parse(readFileSync(
  new URL('../.vitepress/theme/data/shoes-release-snapshot.json', import.meta.url),
  'utf8',
));

export default {
  paths() {
    return dataset.products.map(product => ({
      params: { item: product.weidianId },
      content: [
        '---',
        `title: ${JSON.stringify(`${product.name} — ${product.weidianId} | Oopbuy`)}`,
        `description: ${JSON.stringify(`Compare ${product.styleCount} ${product.name} styles, ${qcImages(product.qc).length ? `${qcImages(product.qc).length} supplied parent-item QC references` : 'QC reference status'}, listing photos and size notes on this site before opening the Oopbuy item.`)}`,
        'homepage: true',
        `itemId: ${JSON.stringify(product.weidianId)}`,
        '---',
        '',
        '<ShoeProductDetail />',
        '',
      ].join('\n'),
    }));
  },
};
