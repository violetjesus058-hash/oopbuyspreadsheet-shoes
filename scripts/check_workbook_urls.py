from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
from io import BytesIO
import json
import requests
from openpyxl import load_workbook
from PIL import Image

ROOT = Path('/home/ubuntu/oopshoes')
OUT = Path('/home/ubuntu/shoe-qc-audit/workbook-2026-12-29')
OUT.mkdir(parents=True, exist_ok=True)
wb = load_workbook('/home/ubuntu/upload/pasted_file_20wQe2_qc_products.xlsx', data_only=True)
ws = wb['QC Products']
headers = [c.value for c in ws[1]]
rows = [dict(zip(headers, row)) for row in ws.iter_rows(min_row=2, values_only=True)]
source = json.loads((ROOT / '.vitepress/theme/data/shoes-style-preview.json').read_text())
visible = json.loads((ROOT / '.vitepress/theme/data/shoes-release-snapshot.json').read_text())
visible_ids = {p['weidianId'] for p in visible['products']}
shoe_ids = {p['weidianId'] for p in source['products']}
items = []
for row in rows:
    item = str(row['Weidian Item ID'])
    if item not in shoe_ids:
        continue
    for index, field in enumerate(['QC Link 1', 'QC Link 2', 'QC Link 3'], 1):
        if row[field]:
            items.append({'item': item, 'index': index, 'url': row[field],
                          'sourceAudit': row['QC Spot-check'], 'visible': item in visible_ids})

def check(record):
    result = dict(record)
    try:
        response = requests.get(record['url'], timeout=18, headers={'User-Agent': 'Mozilla/5.0'})
        result.update(status=response.status_code, contentType=response.headers.get('Content-Type'), finalUrl=response.url)
        if response.status_code == 200:
            image = Image.open(BytesIO(response.content))
            image.verify()
            result['size'] = Image.open(BytesIO(response.content)).size
            result['validImage'] = True
            if record['item'] in ['7874051689', '7874063629', '7876922630'] and record['index'] == 1:
                path = OUT / (record['item'] + Path(urlsplit(record['url']).path).suffix)
                path.write_bytes(response.content)
                result['samplePath'] = str(path)
        else:
            result['validImage'] = False
    except Exception as error:
        result.update(validImage=False, error=str(error))
    print(record['item'], record['index'], result.get('status'), result['validImage'], flush=True)
    return result

with ThreadPoolExecutor(max_workers=6) as pool:
    results = list(pool.map(check, items))
(OUT / 'image-health.json').write_text(json.dumps(results, indent=2) + '\n')
print(json.dumps({'total': len(results), 'valid': sum(r['validImage'] for r in results),
                  'visibleTotal': sum(r['visible'] for r in results),
                  'visibleValid': sum(r['visible'] and r['validImage'] for r in results),
                  'failures': [r for r in results if not r['validImage']]}, indent=2), flush=True)
