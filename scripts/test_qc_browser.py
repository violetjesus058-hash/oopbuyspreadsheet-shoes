#!/usr/bin/env python3
"""Read-only QC gallery integration regression against the real footwear preview."""
from pathlib import Path
from urllib.parse import urlencode, urlsplit
import json
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path('/home/ubuntu/shoe-qc-audit/workbook-2026-12-29/browser')
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'http://127.0.0.1:3000'
DATA = json.loads((ROOT / '.vitepress/theme/data/shoes-release-snapshot.json').read_text())
REPORT = {'checks': [], 'errors': [], 'screenshots': []}


def check(condition, label):
    assert condition, label
    REPORT['checks'].append(label)


def ready(page):
    page.locator('.shoe-qc-gallery img').evaluate_all('(els)=>els.forEach(image=>{image.loading="eager"})')
    page.wait_for_function('''() => {const image=document.querySelector('.shoe-qc-image > img');
      return !!image && image.complete && image.naturalWidth > 0}''', timeout=45000)
    page.locator('.shoe-qc-image > img').evaluate('(image)=>image.decode()')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
                               args=['--no-sandbox', '--disable-http2'])
    context = browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce', ignore_https_errors=True)
    page = context.new_page()
    page.on('pageerror', lambda error: REPORT['errors'].append(str(error)))
    for product in DATA['products']:
        qc = product['qc']
        own = [c for c in DATA['cards'] if c['productId'] == product['productId']]
        card = own[-1]
        path = '/shoes/' + product['weidianId'] + '?' + urlencode({'style': card['cardId'], 'from': '/style-preview?brand=' + product['brand']})
        page.goto(BASE + path, wait_until='domcontentloaded')
        expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', card['cardId'])
        expect(page.locator('.shoe-qc-gallery')).to_have_attribute('data-qc-product', product['productId'])
        expect(page.locator('.shoe-qc-thumbnails button')).to_have_count(3)
        actual = page.locator('.shoe-qc-thumbnails button').evaluate_all('(els)=>els.map(el=>el.dataset.qcUrl)')
        check(actual == qc['images'], product['name'] + ': exact three matched parent QC URLs')
        expect(page.locator('.detail-primary')).to_have_attribute('href', '#item-qc')
        expect(page.locator('.detail-mobile-action a.detail-mobile-qc')).to_have_attribute('href', '#item-qc')
        page.locator('.detail-mobile-action a.detail-mobile-qc').click()
        check(urlsplit(page.url).fragment == 'item-qc', product['name'] + ': mobile QC action stays internal')
        ready(page)
        page.wait_for_function('''() => {const images=[...document.querySelectorAll('.shoe-qc-thumbnails img')];
          return images.length === 3 && images.every(image => image.complete && image.naturalWidth > 0)}''', timeout=45000)
        page.locator('.shoe-qc-thumbnails img').evaluate_all('(images)=>Promise.all(images.map(image=>image.decode()))')
        check(True, product['name'] + ': all three real QC images loaded and decoded')
        for width in [320, 360, 390, 430, 768, 1024, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), product['name'] + f': QC {width}px no overflow')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.get_by_role('button', name='View QC reference 2', exact=True).click()
        expect(page.locator('.shoe-qc-image > img')).to_have_attribute('src', qc['images'][1])
        ready(page)
        original_url = page.url
        page.get_by_role('button', name='Enlarge QC reference ⤢', exact=True).click()
        expect(page.locator('.shoe-qc-dialog')).to_be_visible()
        check(page.url == original_url and len(context.pages) == 1, product['name'] + ': QC enlargement does not leave or open tabs')
        page.keyboard.press('Escape')
        expect(page.locator('.shoe-qc-dialog')).not_to_be_visible()
        expect(page.locator('.shoe-qc-scope')).to_contain_text(card['styleLabel'])
        expect(page.locator('.shoe-qc-scope')).to_contain_text('have not been confirmed')
        check(page.locator('a[href*="oopbuy.com/product/"]').count() == 3, product['name'] + ': hero/mobile Buy Now plus final agent outlet only')
        if len(own) > 1:
            page.locator('.detail-style-option[aria-pressed="false"]').first.click()
            check(page.locator('.shoe-qc-thumbnails button').evaluate_all('(els)=>els.map(el=>el.dataset.qcUrl)') == qc['images'],
                  product['name'] + ': sibling style switching shares parent references without inventing a mapping')
        if product['weidianId'] in ['7874051689', '7874063629', '7876922630']:
            page.locator('#item-qc').scroll_into_view_if_needed()
            image = OUT / (product['weidianId'] + '-mobile-qc.png')
            page.screenshot(path=str(image))
            REPORT['screenshots'].append(str(image))
            if product['weidianId'] == '7874051689':
                page.set_viewport_size({'width': 1440, 'height': 1000})
                page.locator('#item-qc').scroll_into_view_if_needed()
                image = OUT / 'af1-desktop-qc.png'
                page.screenshot(path=str(image))
                REPORT['screenshots'].append(str(image))
                page.set_viewport_size({'width': 390, 'height': 844})
    page.goto(BASE + '/style-preview', wait_until='domcontentloaded')
    expect(page.locator('.pilot-card')).to_have_count(24)
    check(all('3 QC references' in (a.text_content() or '') for a in page.locator('.pilot-qc-status').all()), 'Cards show source-grounded parent QC counts')
    check(all('#item-qc' in (a.get_attribute('href') or '') for a in page.locator('.pilot-detail-link').all()), 'Card main actions lead to inline QC, not external image URLs')
    page.locator('.pilot-detail-link').first.click()
    check(urlsplit(page.url).fragment == 'item-qc', 'Actual card click lands on QC gallery')
    page.get_by_role('button', name='View QC reference 3', exact=True).click()
    related_href = page.locator('.detail-related-card').first.get_attribute('href')
    related_product = next(item for item in DATA['products'] if urlsplit(related_href).path == '/shoes/' + item['weidianId'])
    page.locator('.detail-related-card').first.click()
    expect(page.locator('.shoe-qc-gallery')).to_have_attribute('data-qc-product', related_product['productId'])
    expect(page.locator('.shoe-qc-image > img')).to_have_attribute('src', related_product['qc']['images'][0])
    expect(page.locator('.shoe-qc-thumbnails button').first).to_have_attribute('aria-pressed', 'true')
    check(True, 'Actual related-product navigation resets QC selection and uses the new parent references')
    failed = context.new_page()
    failed.route('https://pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev/**', lambda route: route.abort())
    failed.goto(BASE + '/shoes/7874051689#item-qc', wait_until='domcontentloaded')
    failed.locator('.shoe-qc-gallery img').evaluate_all('(els)=>els.forEach(image=>{image.loading="eager"})')
    expect(failed.locator('.shoe-qc-image .shoe-qc-error')).to_be_visible()
    expect(failed.get_by_role('button', name='Retry QC image ↻', exact=True)).to_be_visible()
    expect(failed.locator('.shoe-qc-enlarge')).to_have_count(0)
    failed.unroute('https://pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev/**')
    failed.get_by_role('button', name='Retry QC image ↻', exact=True).click()
    ready(failed)
    expect(failed.locator('.shoe-qc-image .shoe-qc-error')).to_have_count(0)
    check(True, 'QC load failure shows honest state; retry recovers a real image')
    failed.close()
    for width, item_id in [(390, '7876922630'), (1440, '7874051689')]:
        deep = context.new_page()
        deep.set_viewport_size({'width': width, 'height': 1000})
        deep.goto(BASE + '/shoes/' + item_id + '#item-qc', wait_until='domcontentloaded')
        deep.wait_for_function('''() => {const gallery=document.querySelector('#item-qc');
          return !!gallery && Math.abs(gallery.getBoundingClientRect().top) < 100}''', timeout=15000)
        ready(deep)
        check(True, f'QC direct deep link {width}px aligns after layout settles')
        deep.screenshot(path=str(OUT / f'direct-qc-{width}.png'))
        REPORT['screenshots'].append(str(OUT / f'direct-qc-{width}.png'))
        deep.close()
    check(not REPORT['errors'], 'No JavaScript page errors in QC navigation')
    browser.close()

(OUT / 'results.json').write_text(json.dumps(REPORT, indent=2) + '\n')
print(json.dumps(REPORT, indent=2), flush=True)
