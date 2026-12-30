#!/usr/bin/env python3
"""Read-only browser acceptance for the unpublished footwear list and details."""
from pathlib import Path
from collections import Counter
import json
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

OUT = Path('/home/ubuntu/shoe-style-preview-checks/mobile-details')
OUT.mkdir(parents=True, exist_ok=True)
BASE = 'http://127.0.0.1:3000'
DATA = json.loads((Path(__file__).resolve().parents[1] / '.vitepress/theme/data/shoes-release-snapshot.json').read_text())
BRAND_COUNTS = Counter(card['brand'] for card in DATA['cards'])
FILTER_BRAND = 'Nike' if BRAND_COUNTS.get('Nike', 0) > 24 else max(BRAND_COUNTS, key=lambda name: BRAND_COUNTS[name])
SECOND_PAGE_COUNT = min(24, BRAND_COUNTS[FILTER_BRAND] - 24)
assert SECOND_PAGE_COUNT > 0, 'Fixture requires one visible brand with two pages'
results = {'checks': [], 'screenshots': [], 'console_errors': [], 'image_observations': []}


def no_overflow(page, label):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), label
    results['checks'].append(label + ': no horizontal overflow')


def tap_height(locator, label):
    height = locator.bounding_box()['height']
    assert height >= 44, (label, height)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
                               args=['--no-sandbox', '--disable-http2'])
    context = browser.new_context(viewport={'width': 390, 'height': 844},
                                  ignore_https_errors=True, reduced_motion='reduce')
    page = context.new_page()
    page.on('pageerror', lambda error: results['console_errors'].append(str(error)))
    page.goto(BASE + '/style-preview', wait_until='domcontentloaded')
    expect(page.locator('.pilot-card')).to_have_count(24)
    expect(page.locator('.pilot-selects')).not_to_be_visible()
    expect(page.locator('.pilot-filter-toggle')).to_have_attribute('aria-expanded', 'false')
    for selector in ['.pilot-filter-toggle', '.pilot-detail-link', '.pilot-siblings', '.menu-toggle']:
        tap_height(page.locator(selector).first, selector)
    assert page.locator('#full-pilot-search').evaluate('(el)=>parseFloat(getComputedStyle(el).fontSize)') >= 16
    page.locator('.menu-toggle').click()
    expect(page.locator('#primary-nav')).to_be_visible()
    page.locator('#primary-nav a[href="/style-preview"]').click()
    expect(page.locator('.menu-toggle')).to_have_attribute('aria-expanded', 'false')
    for width in [320, 360, 390, 430, 768, 1024, 1440]:
        page.set_viewport_size({'width': width, 'height': 900})
        no_overflow(page, f'List {width}px')
        if width == 390:
            path = OUT / 'mobile-style-list.png'
            page.locator('.pilot-result-bar').scroll_into_view_if_needed()
            page.screenshot(path=str(path))
            results['screenshots'].append(str(path))
    results['checks'].append('Mobile filter/menu touch targets >=44px and input font >=16px')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('.pilot-filter-toggle').click()
    page.locator('#full-pilot-brand').select_option(FILTER_BRAND)
    expect(page.locator('.pilot-card')).to_have_count(24)
    page.get_by_role('button', name='Next →', exact=True).click()
    expect(page.locator('.pilot-card')).to_have_count(SECOND_PAGE_COUNT)
    assert parse_qs(urlsplit(page.url).query).get('page') == ['2']
    card_id = page.locator('.pilot-card').first.get_attribute('data-card-id')
    href = page.locator('.pilot-detail-link').first.get_attribute('href')
    assert card_id is not None and href is not None
    assert href.startswith('/shoes/') and parse_qs(urlsplit(href).query)['style'] == [card_id]
    assert page.locator('.pilot-detail-link').first.get_attribute('target') is None
    page.locator('.pilot-detail-link').first.click()
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', card_id)
    expect(page.locator('h1')).to_contain_text(FILTER_BRAND)
    outbound_before = page.locator('.detail-outbound').get_attribute('href')
    alternatives = page.locator('.detail-style-option[aria-pressed="false"]')
    next_id = alternatives.first.get_attribute('data-style-id')
    assert next_id is not None
    alternatives.first.click()
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', next_id)
    assert not urlsplit(page.url).query and urlsplit(page.url).path.startswith('/shoes/')
    assert page.locator('.detail-outbound').get_attribute('href') == outbound_before
    first_id = page.locator('.detail-style-option').first.get_attribute('data-style-id')
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', first_id)
    assert page.locator('.detail-outbound').get_attribute('target') == '_blank'
    assert set((page.locator('.detail-outbound').get_attribute('rel') or '').split()) >= {'nofollow', 'sponsored', 'noopener', 'noreferrer'}
    results['checks'].append('Card opens own internal parent detail and clicked style; address bar stays short; shared outbound retained')
    page.locator('.detail-back').click()
    expect(page.locator('.pilot-card')).to_have_count(24)
    assert not urlsplit(page.url).query, 'Reloaded short link falls back to the unfiltered Style index'
    page.locator('.pilot-filter-toggle').click()
    page.locator('#full-pilot-brand').select_option(FILTER_BRAND)
    page.get_by_role('button', name='Next →', exact=True).click()
    expect(page.locator('.pilot-card')).to_have_count(SECOND_PAGE_COUNT)
    expect(page.locator('#full-pilot-brand')).to_have_value(FILTER_BRAND)
    assert parse_qs(urlsplit(page.url).query).get('page') == ['2']
    page.locator('.menu-toggle').click()
    page.locator('#primary-nav a[href="/style-preview"]').click()
    expect(page.locator('.pilot-card')).to_have_count(24)
    expect(page.locator('#full-pilot-brand')).to_have_value('')
    assert not urlsplit(page.url).query
    page.go_back(wait_until='domcontentloaded')
    expect(page.locator('.pilot-card')).to_have_count(SECOND_PAGE_COUNT)
    expect(page.locator('#full-pilot-brand')).to_have_value(FILTER_BRAND)
    assert parse_qs(urlsplit(page.url).query).get('page') == ['2']
    results['checks'].append('Same-path Style index navigation clears old filters, and browser Back restores them')
    page.get_by_role('button', name='Clear filters').click()
    page.locator('#full-pilot-search').fill('no-real-match-zzzz')
    expect(page.locator('.pilot-empty')).to_be_visible()
    page.get_by_role('button', name='Reset all filters').click()
    expect(page.locator('.pilot-card')).to_have_count(24)
    results['checks'].append('Back to results restores brand/page; search empty/reset states still work')
    # Direct deep-link: invalid cross-parent style safely falls back to the first own style.
    af1 = [c for c in DATA['cards'] if c['productId'] == 'wd_7874051689']
    page.goto(BASE + '/shoes/7874051689?style=' + af1[1]['cardId'], wait_until='domcontentloaded')
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', af1[1]['cardId'])
    expect(page.locator('.detail-style-option')).to_have_count(2)
    for width in [320, 360, 390, 430, 768, 1024, 1440]:
        page.set_viewport_size({'width': width, 'height': 900})
        no_overflow(page, f'Detail {width}px')
        if width <= 430:
            expect(page.locator('.detail-mobile-action')).to_be_visible()
            tap_height(page.locator('.detail-mobile-action > a').first, 'Mobile internal style comparison')
            tap_height(page.locator('.detail-mobile-action > a.detail-buy-now-mobile'), 'Mobile hero Buy Now')
            page.evaluate('scrollTo(0,document.documentElement.scrollHeight)')
            footer = page.locator('.footer-bottom').bounding_box()
            action = page.locator('.detail-mobile-action').bounding_box()
            assert footer is not None and action is not None
            assert footer['y'] + footer['height'] <= action['y'], (width, 'footer hidden by action bar')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate('scrollTo(0,0)')
    try:
        page.wait_for_function("(()=>{const i=document.querySelector('.detail-main-image > img');return i?.complete && i.naturalWidth>0})()", timeout=30000)
    except Exception:
        pass
    results['image_observations'] = page.locator('.detail-main-image').evaluate('(el)=>{const i=el.querySelector("img");return {loaded:!!(i?.complete && i.naturalWidth),fallback:!!el.querySelector(".detail-image-error")}}')
    assert results['image_observations']['loaded'] or results['image_observations']['fallback'], 'Image must load or show an honest fallback'
    if results['image_observations']['loaded']:
        page.locator('.detail-main-image > img').evaluate('(image)=>image.decode()')
        page.locator('.detail-enlarge').click()
        expect(page.locator('dialog.detail-lightbox')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('dialog.detail-lightbox')).not_to_be_visible()
    page.get_by_role('button', name='Show additional source image 1', exact=True).click()
    expect(page.locator('.detail-image-tag')).to_have_text('SOURCE IMAGE')
    page.get_by_role('button', name='Show style image', exact=True).click()
    path = OUT / 'mobile-product-detail.png'
    page.screenshot(path=str(path), full_page=True)
    results['screenshots'].append(str(path))
    page.set_viewport_size({'width': 1440, 'height': 1000})
    path = OUT / 'desktop-product-detail.png'
    page.screenshot(path=str(path), full_page=True)
    results['screenshots'].append(str(path))
    related_ids = page.locator('.detail-related-card').evaluate_all('(els)=>els.map(a=>new URL(a.href).pathname)')
    assert len(related_ids) == len(set(related_ids)) == 4
    assert '/shoes/7874051689' not in related_ids
    page.locator('.detail-related-card').first.click()
    expect(page.locator('.shoe-detail')).not_to_have_attribute('data-product-id', 'wd_7874051689')
    results['checks'].append('Gallery thumbnails/lightbox work; related products are unique parents and navigate internally')
    # Deterministic fallback check: fail only source image requests on an isolated page, never change site data.
    fallback_context = browser.new_context(viewport={'width': 390, 'height': 844},
                                           ignore_https_errors=True, reduced_motion='reduce')
    fallback_page = fallback_context.new_page()
    fallback_page.route('https://si.geilicdn.com/**', lambda route: route.abort())
    fallback_page.goto(BASE + '/shoes/7874051689', wait_until='domcontentloaded')
    expect(fallback_page.locator('.detail-image-error')).to_be_visible()
    expect(fallback_page.get_by_role('button', name='Retry image ↻', exact=True)).to_be_visible()
    fallback_page.close()
    fallback_context.close()
    page.goto(BASE + '/shoes/7874051689?style=' + next_id + '&from=https://example.com', wait_until='domcontentloaded')
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', af1[0]['cardId'])
    expect(page.locator('.detail-back')).to_have_attribute('href', '/style-preview')
    results['checks'].append('Invalid style cannot select another parent; external return URL is rejected; image errors have retry')
    page.goto(BASE + '/', wait_until='domcontentloaded')
    expect(page.locator('#style-sample .pilot-card')).to_have_count(6)
    assert page.locator('#style-sample .pilot-detail-link').count() == 6
    expect(page.locator('.pilot-category-links a')).to_have_count(5)
    expect(page.locator('#home-updates .update-row')).to_have_count(3)
    for width in [320, 390, 768, 1024, 1440]:
        page.set_viewport_size({'width': width, 'height': 900})
        no_overflow(page, f'Homepage with updates {width}px')
    page.goto(BASE + '/new-arrivals', wait_until='domcontentloaded')
    expect(page.locator('.update-row')).to_have_count(len(DATA['products']))
    expect(page.locator('.updates-status')).to_contain_text('PREPARED FOR PREVIEW')
    expect(page.locator('time')).to_have_count(0)
    for width in [320, 360, 390, 430, 768, 1024, 1440]:
        page.set_viewport_size({'width': width, 'height': 900})
        no_overflow(page, f'Updates {width}px')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.screenshot(path=str(OUT / 'mobile-new-arrivals.png'), full_page=True)
    page.locator('.update-action').first.click()
    expect(page.locator('.detail-back')).to_have_attribute('href', '/new-arrivals#catalogue-updates')
    expect(page.locator('#item-qc .shoe-qc-thumbnails button')).to_have_count(3)
    expect(page.locator('#item-qc')).to_contain_text('PARENT ITEM, NOT STYLE-SPECIFIC')
    page.locator('.detail-back').click()
    expect(page.locator('.update-row')).to_have_count(len(DATA['products']))
    source = json.loads((Path(__file__).resolve().parents[1] / '.vitepress/theme/data/shoes-style-preview.json').read_text())
    visible_ids = {p['productId'] for p in DATA['products']}
    withheld = next(p for p in source['products'] if p['productId'] not in visible_ids)
    assert page.request.get(BASE + '/shoes/' + withheld['weidianId']).status == 404
    results['checks'].append('Updates show eight prepared parents without fake dates; all categories linked; unreleased detail returns HTTP404')
    results['checks'].append('Original homepage retained; six sample cards now lead to internal details')
    assert not results['console_errors'], results['console_errors']
    browser.close()

(OUT / 'browser-results.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(results, ensure_ascii=False, indent=2), flush=True)
