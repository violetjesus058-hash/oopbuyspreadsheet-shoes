#!/usr/bin/env python3
"""Read-only acceptance for internal footwear discovery and contextual guide loops."""
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
import json
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path('/home/ubuntu/shoe-style-preview-checks/internal-loop')
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'http://127.0.0.1:3000'
DATA = json.loads((ROOT / '.vitepress/theme/data/shoes-release-snapshot.json').read_text())
PRODUCTS = {p['productId']: p for p in DATA['products']}
FIRST_PAGE_COUNTS = {category: min(24, sum(c['category']['l2'] == category for c in DATA['cards']))
                     for category in ['casual_shoes', 'sneakers', 'boots']}
AF1 = next(p for p in DATA['products'] if p['weidianId'] == '7874051689')
AF1_STYLE = [c for c in DATA['cards'] if c['productId'] == AF1['productId']][1]
ORIGINAL = '/style-preview?brand=Nike&category=casual_shoes#full-pilot-results'
DETAIL = '/shoes/' + AF1['weidianId'] + '?' + urlencode({'style': AF1_STYLE['cardId'], 'from': ORIGINAL})
GUIDES = ['/fit-guide', '/style-guide', '/shipping-guide', '/guide']
results = {'checks': [], 'screenshots': [], 'console_errors': []}


def check(condition, label):
    assert condition, label
    results['checks'].append(label)


def no_overflow(page, label):
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), label)


def query(href: str | None) -> dict[str, list[str]]:
    return parse_qs(urlsplit(href or '').query)


def settled_images(page, scope, label):
    page.locator(scope + ' img').evaluate_all('(images)=>images.forEach(image=>{image.loading="eager"})')
    page.wait_for_function('scope => {const boxes=[...document.querySelectorAll(scope)]; return boxes.length > 0 && boxes.every(box=>{const image=box.querySelector("img"); return image ? image.complete && image.naturalWidth > 0 : !!box.querySelector(".detail-image-error,.guide-image-error")})}', arg=scope, timeout=45000)
    page.locator(scope + ' img').evaluate_all('(images)=>Promise.all(images.map(image=>image.decode()))')
    check(True, label + ': images decoded or genuine error fallback rendered')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
                               args=['--no-sandbox', '--disable-http2'])
    context = browser.new_context(viewport={'width': 390, 'height': 844},
                                  ignore_https_errors=True, reduced_motion='reduce')
    page = context.new_page()
    page.on('pageerror', lambda error: results['console_errors'].append(str(error)))
    page.goto(BASE + '/', wait_until='domcontentloaded')
    expect(page.locator('#style-sample .pilot-card')).to_have_count(6)
    check(page.locator('a[href*="productsite-8wf.pages.dev"], a[href*="oopbuy.com/product/"]').count() == 0,
          'Home discovery has no external product exits')
    for link in page.locator('.use-case a, .editorial-strip a, .hero-actions a').all():
        check((link.get_attribute('href') or '').startswith('/'), 'Home scenario and main entry stay internal')
    page.locator('.use-case a').first.click()
    expect(page.locator('.pilot-card')).to_have_count(FIRST_PAGE_COUNTS['casual_shoes'])
    expect(page.locator('#full-pilot-category')).to_have_value('casual_shoes')
    page.locator('.pilot-category-links a[href="/style-preview?category=sneakers"]').click()
    expect(page.locator('#full-pilot-category')).to_have_value('sneakers')
    expect(page.locator('.pilot-card')).to_have_count(FIRST_PAGE_COUNTS['sneakers'])
    page.locator('.pilot-category-links a[href="/style-preview?category=boots"]').click()
    expect(page.locator('#full-pilot-category')).to_have_value('boots')
    expect(page.locator('.pilot-card')).to_have_count(FIRST_PAGE_COUNTS['boots'])
    page.locator('.pilot-category-links a[href="/style-preview"]').click()
    expect(page.locator('#full-pilot-category')).to_have_value('')
    expect(page.locator('.pilot-card')).to_have_count(24)
    check(True, 'Same-path category chips apply real categories, clear old state, and return to all styles')

    for guide in GUIDES:
        page.goto(BASE + guide, wait_until='domcontentloaded')
        expect(page.locator('.guide-item-card')).to_have_count(3)
        expect(page.locator('.guide-return-context')).to_have_count(0)
        hrefs = page.locator('.guide-item-card').evaluate_all('(els)=>els.map(a=>a.getAttribute("href"))')
        check(len({urlsplit(href).path for href in hrefs}) == 3, guide + ': direct visit shows three distinct parents')
        check(all(query(href).get('from') == [guide] for href in hrefs), guide + ': cards retain a safe guide return')
        check(page.locator('a[href*="productsite-8wf.pages.dev"], a[href*="oopbuy.com/product/"]').count() == 0,
              guide + ': no external product exits')
        for width in [320, 360, 390, 430, 768, 1024, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            no_overflow(page, guide + f': {width}px no overflow')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.locator('.guide-item-card').first.click()
        expect(page.locator('.detail-back')).to_have_attribute('href', guide)
        page.locator('.detail-back').click()
        expect(page.locator('.guide-item-card')).to_have_count(3)
        check(urlsplit(page.url).path == guide, guide + ': recommended item returns to the same guide')

    # Follow real links from a chosen style into each directly linked guide.
    for guide in ['/fit-guide', '/shipping-guide', '/guide']:
        page.goto(BASE + DETAIL, wait_until='domcontentloaded')
        expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', AF1_STYLE['cardId'])
        guide_link = page.locator('.detail-reading-grid a').filter(has=page.locator('h3')).all()
        link = next(a for a in guide_link if urlsplit(a.get_attribute('href') or '').path == guide)
        check(query(link.get_attribute('href')).get('style') == [AF1_STYLE['cardId']], guide + ': detail carries selected style')
        link.click()
        expect(page.locator('.guide-return-item')).to_be_visible()
        returned = page.locator('.guide-return-item').get_attribute('href')
        check(query(returned).get('style') == [AF1_STYLE['cardId']] and query(returned).get('from') == [ORIGINAL],
              guide + ': contextual return keeps exact style and original filtered list')
        other_paths = page.locator('.guide-item-card').evaluate_all('(els)=>els.map(a=>new URL(a.href).pathname)')
        check('/shoes/' + AF1['weidianId'] not in other_paths, guide + ': suggestions omit the selected parent')
        next_guide = page.locator('.guide-next-reading').get_attribute('href')
        check(urlsplit(next_guide).path != guide and query(next_guide).get('style') == [AF1_STYLE['cardId']],
              guide + ': next reading preserves item context')
        if guide == '/fit-guide':
            page.locator('.guide-next-reading').click()
            expect(page.locator('.guide-return-item')).to_be_visible()
            check(query(page.locator('.guide-return-item').get_attribute('href')).get('style') == [AF1_STYLE['cardId']],
                  'Guide-to-guide navigation preserves chosen style')
        page.locator('.guide-return-item').click()
        expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', AF1_STYLE['cardId'])
        expect(page.locator('.detail-back')).to_have_attribute('href', ORIGINAL)
        page.locator('.detail-back').click()
        expect(page.locator('#full-pilot-brand')).to_have_value('Nike')
        expect(page.locator('#full-pilot-category')).to_have_value('casual_shoes')
        check(True, guide + ': actual product-guide-product-list roundtrip passes')

    page.goto(BASE + DETAIL, wait_until='domcontentloaded')
    expect(page.locator('.detail-mobile-action a.detail-mobile-qc')).to_have_attribute('href', '#item-qc')
    expect(page.locator('.detail-primary')).to_have_attribute('href', '#item-qc')
    check(page.locator('a[href*="oopbuy.com/product/"]').count() == 3,
          'Detail carries hero/mobile Buy Now buttons and the final agent link only')
    check(page.locator('#item-destination a[data-final-agent-link="true"]').count() == 1,
          'Final agent link stays in the labelled final section')
    external = page.locator('#item-destination a[data-final-agent-link="true"]')
    expect(external).to_have_attribute('href', AF1['primaryUrl'])
    expect(external).to_have_attribute('target', '_blank')
    check(set((external.get_attribute('rel') or '').split()) >= {'nofollow', 'sponsored', 'noopener', 'noreferrer'},
          'Final destination retains original parent link and outbound safeguards')
    page.locator('.detail-mobile-action a.detail-mobile-qc').click()
    check(urlsplit(page.url).fragment == 'item-qc', 'Mobile sticky action stays on the supplied QC gallery')
    hero_buy = page.locator('.detail-buy-now[data-buy-now="true"]')
    expect(hero_buy).to_have_attribute('href', AF1['primaryUrl'])
    expect(hero_buy).to_have_attribute('target', '_blank')
    check(set((hero_buy.get_attribute('rel') or '').split()) >= {'nofollow', 'sponsored', 'noopener', 'noreferrer'},
          'Hero Buy Now keeps the same parent link and outbound safeguards')
    expect(page.locator('.detail-mobile-action .detail-buy-now-mobile')).to_have_attribute('href', AF1['primaryUrl'])
    expect(external).to_be_visible()
    for width in [320, 360, 390, 430, 768, 1024, 1440]:
        page.set_viewport_size({'width': width, 'height': 900})
        no_overflow(page, f'New detail navigation {width}px no overflow')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate('scrollTo(0,0)')
    settled_images(page, '.detail-main-image', 'Product screenshot')
    page.screenshot(path=str(OUT / 'mobile-detail-internal.png'), full_page=True)
    results['screenshots'].append(str(OUT / 'mobile-detail-internal.png'))
    page.locator('.detail-reading-grid a').first.click()
    expect(page.locator('.guide-return-item')).to_be_visible()
    page.locator('.guide-loop').scroll_into_view_if_needed()
    settled_images(page, '.guide-item-image', 'Guide screenshots')
    page.screenshot(path=str(OUT / 'mobile-guide-continuation.png'), full_page=True)
    results['screenshots'].append(str(OUT / 'mobile-guide-continuation.png'))
    page.set_viewport_size({'width': 1440, 'height': 1000})
    page.screenshot(path=str(OUT / 'desktop-guide-continuation.png'), full_page=True)
    results['screenshots'].append(str(OUT / 'desktop-guide-continuation.png'))

    fallback_context = browser.new_context(viewport={'width': 390, 'height': 844},
                                           ignore_https_errors=True, reduced_motion='reduce')
    fallback_page = fallback_context.new_page()
    fallback_page.route('https://si.geilicdn.com/**', lambda route: route.abort())
    fallback_page.goto(BASE + '/fit-guide', wait_until='domcontentloaded')
    fallback_page.locator('.guide-loop').scroll_into_view_if_needed()
    fallback_page.locator('.guide-item-image img').evaluate_all('(images)=>images.forEach(image=>{image.loading="eager"})')
    expect(fallback_page.locator('.guide-image-error')).to_have_count(3)
    fallback_page.locator('.guide-item-card').first.click()
    expect(fallback_page.locator('.detail-back')).to_have_attribute('href', '/fit-guide')
    check(True, 'Guide image failures show an honest fallback without breaking item links')
    fallback_page.close()
    fallback_context.close()

    source = json.loads((ROOT / '.vitepress/theme/data/shoes-style-preview.json').read_text())
    withheld = next(p for p in source['products'] if p['productId'] not in PRODUCTS)
    forged = urlencode({'item': withheld['weidianId'], 'style': AF1_STYLE['cardId'], 'from': 'https://evil.example/'})
    page.goto(BASE + '/fit-guide?' + forged, wait_until='domcontentloaded')
    expect(page.locator('.guide-return-context')).to_have_count(0)
    check(True, 'Unreleased guide context cannot create a future item link')
    forged = urlencode({'item': AF1['weidianId'], 'style': 'foreign-style', 'from': 'https://evil.example/'})
    page.goto(BASE + '/guide?' + forged, wait_until='domcontentloaded')
    expect(page.locator('.guide-return-item')).to_be_visible()
    check(query(page.locator('.guide-return-item').get_attribute('href')).get('from') == ['/style-preview'],
          'Valid item with forged return URL falls back to local style index')
    check(not results['console_errors'], 'No JavaScript page errors during internal navigation')
    browser.close()

(OUT / 'browser-results.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(results, ensure_ascii=False, indent=2), flush=True)
