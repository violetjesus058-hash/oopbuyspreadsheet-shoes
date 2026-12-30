#!/usr/bin/env python3
"""Real-browser acceptance for parent-item QC references in the detail hero.

Run only after the parent finishes the UI and the local preview is ready:
    python3 /home/ubuntu/oopshoes/scripts/test_hero_qc_browser.py

This script reads only shoes-release-snapshot.json as its data fixture. It does
not inspect component source, fabricate image responses, visit withheld routes,
click external links, or modify project data. It writes its report/screenshots
only when explicitly executed, under /home/ubuntu/shoe-qc-audit/hero-2026-12-30.
A failed normal image load is not accepted as a successful QC image test.
"""
from __future__ import annotations

import json
import math
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / '.vitepress/theme/data/shoes-release-snapshot.json'
OUT = Path('/home/ubuntu/shoe-qc-audit/hero-2026-12-30')
BASE = 'http://127.0.0.1:3000'
WIDTHS = (320, 360, 390, 430, 768, 1024, 1440)
IMAGE_TIMEOUT = 60000
UI_TIMEOUT = 15000
MAIN_IMG = '.detail-main-image > img'
LISTING = '.detail-thumbnails button'
QC = '.detail-qc-thumbnails button'
REPORT = {
    'status': 'running',
    'base_url': BASE,
    'snapshot': str(SNAPSHOT),
    'started_at': datetime.now(timezone.utc).isoformat(),
    'checks': [],
    'parents': [],
    'screenshots': [],
    'image_observations': [],
    'errors': [],
    'failures': [],
    'unexpected_pages': [],
    'external_navigation_attempts': [],
    'failure_retry': None,
}


def check(condition, label, detail=None):
    if not condition:
        raise AssertionError(f'{label}: {detail!r}' if detail is not None else label)
    REPORT['checks'].append(label)


def same_origin(url):
    parsed = urlsplit(url)
    return (parsed.scheme, parsed.netloc) == (urlsplit(BASE).scheme, urlsplit(BASE).netloc)


def observe_page(page, label):
    page.on('pageerror', lambda error: REPORT['errors'].append({
        'page': label, 'url': page.url, 'message': str(error),
    }))
    page.on('framenavigated', lambda frame: REPORT['external_navigation_attempts'].append({
        'page': label, 'url': frame.url, 'kind': 'main-frame navigation',
    }) if frame == page.main_frame and frame.url.startswith(('http://', 'https://'))
           and not same_origin(frame.url) else None)


def guarded_context(browser, label):
    context = browser.new_context(
        viewport={'width': 390, 'height': 1000},
        ignore_https_errors=True,
        reduced_motion='reduce',
        service_workers='block',
    )
    context.set_default_timeout(UI_TIMEOUT)
    context.set_default_navigation_timeout(45000)

    def guard_document(route):
        request = route.request
        if request.resource_type == 'document' and request.is_navigation_request() \
                and not same_origin(request.url):
            REPORT['external_navigation_attempts'].append({
                'page': label, 'url': request.url, 'kind': 'blocked external document',
            })
            route.abort()
        else:
            # Assets are fetched for real. No fulfill, proxy, image stubs or mocks.
            route.fallback()

    context.route('**/*', guard_document)
    page = context.new_page()
    observe_page(page, label)

    def unexpected_page(extra):
        REPORT['unexpected_pages'].append({'context': label, 'initial_url': extra.url})
        observe_page(extra, label + ': unexpected tab')
        extra.close()

    # Install after creating our intentional page. Any subsequent page is an
    # unexpected UI-created tab; failure/retry uses a separate isolated context.
    context.on('page', unexpected_page)
    return context, page


def listing_images(card):
    return list(dict.fromkeys([card['image'], *(card.get('gallery') or [])]))


def money(value):
    return f'{value:.2f}'


def price_strings(card):
    price = card['price']
    low, high = price.get('amount_from'), price.get('amount_to')
    valid = lambda value: isinstance(value, (int, float)) and math.isfinite(value) and value >= 0
    cny = ''
    if valid(low):
        cny = f'¥{money(low)}–¥{money(high)}' if valid(high) and high > low else f'From ¥{money(low)}'
    usd_low = price.get('usd_approx_from')
    usd_high = price.get('usd_approx_to')
    if not valid(usd_low):
        usd_low = low / 7.25 if valid(low) else None
    if not valid(usd_high):
        usd_high = high / 7.25 if valid(high) else None
    usd = ''
    if valid(usd_low):
        assert isinstance(usd_low, (int, float))
        if isinstance(usd_high, (int, float)) and valid(usd_high) and usd_high > usd_low:
            usd = f'≈ ${money(usd_low)}–${money(usd_high)}'
        else:
            usd = f'≈ ${money(usd_low)}'
    return cny, usd


def assert_style(page, product, card, label):
    expect(page.locator('.shoe-detail')).to_have_attribute('data-product-id', product['productId'])
    expect(page.locator('.shoe-detail')).to_have_attribute('data-selected-style', card['cardId'])
    expect(page.locator('.detail-current-style b')).to_have_text(card['styleLabel'])
    cny, usd = price_strings(card)
    expect(page.locator('.detail-price > strong')).to_have_text(cny)
    expect(page.locator('.detail-price > span')).to_have_text(usd)
    expect(page.locator('.detail-outbound')).to_have_attribute('href', product['primaryUrl'])
    expect(page.locator('.detail-outbound')).to_have_attribute('target', '_blank')
    rel = set((page.locator('.detail-outbound').get_attribute('rel') or '').split())
    check({'nofollow', 'sponsored', 'noopener', 'noreferrer'} <= rel,
          label + ': selected style, reference price and unchanged parent outbound destination')
    selected = page.locator('.detail-style-option[aria-pressed="true"]')
    expect(selected).to_have_count(1)
    expect(selected).to_have_attribute('data-style-id', card['cardId'])


def photo_state(page):
    """State that photo-only controls must not change (including exact URL)."""
    return {
        'url': page.url,
        'parent': page.locator('.shoe-detail').get_attribute('data-product-id'),
        'style': page.locator('.shoe-detail').get_attribute('data-selected-style'),
        'style_label': page.locator('.detail-current-style b').inner_text(),
        'cny': page.locator('.detail-price > strong').inner_text(),
        'usd': page.locator('.detail-price > span').inner_text(),
        'outbound': page.locator('.detail-outbound').get_attribute('href'),
    }


def unchanged_photo_state(page, original, context, label):
    check(photo_state(page) == original, label + ': photo action leaves URL/style/price/outbound unchanged', photo_state(page))
    check(same_origin(page.url) and len(context.pages) == 1,
          label + ': stays on the same site and tab')


def decode_images(locator, count, label, page):
    expect(locator).to_have_count(count)
    # Eager loading only schedules the actual URLs; successful decode is still
    # mandatory. Lazy offscreen thumbs must not create false-positive results.
    locator.evaluate_all('(images) => images.forEach(image => { image.loading = "eager"; })')
    result = locator.evaluate_all('''async (images, timeout) => {
      let timerId;
      const timer = new Promise((_, reject) => { timerId = setTimeout(() => reject(new Error(
        'Timed out loading image(s): ' + images.filter(i => !i.complete || !i.naturalWidth)
          .map(i => i.getAttribute('src')).join(', '))), timeout); });
      const loaded = Promise.all(images.map(async image => {
        if (!image.complete) await new Promise((resolve, reject) => {
          image.addEventListener('load', resolve, {once: true});
          image.addEventListener('error', () => reject(new Error('Image load failed: ' +
            image.getAttribute('src'))), {once: true});
        });
        if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0)
          throw new Error('Image is not genuinely loaded: ' + image.getAttribute('src'));
        await image.decode();
        return {src: image.getAttribute('src'), currentSrc: image.currentSrc,
          complete: image.complete, naturalWidth: image.naturalWidth,
          naturalHeight: image.naturalHeight, decoded: true};
      }));
      try { return await Promise.race([loaded, timer]); }
      finally { clearTimeout(timerId); }
    }''', IMAGE_TIMEOUT)
    REPORT['image_observations'].append({'label': label, 'url': page.url, 'images': result})
    check(len(result) == count and all(image['decoded'] and image['naturalWidth'] > 0 for image in result),
          label + ': real image load and decode')


def main_ready(page, url, label):
    expect(page.locator(MAIN_IMG)).to_have_attribute('src', url)
    decode_images(page.locator(MAIN_IMG), 1, label, page)
    expect(page.locator('.detail-main-image .detail-image-error')).not_to_be_visible()


def assert_qc_row(page, images, label):
    expect(page.locator(QC)).to_have_count(3)
    actual = page.locator(QC).evaluate_all('(buttons) => buttons.map(button => button.getAttribute("data-qc-url"))')
    check(actual == images, label + ': exactly three original parent QC URLs in hero order', actual)
    expect(page.locator('.detail-hero-qc-label')).to_have_text('QC REFERENCES · PARENT ITEM')
    expect(page.locator('.detail-hero-qc-label')).to_be_visible()
    for index, image in enumerate(images, 1):
        button = page.locator('.detail-qc-thumbnails').get_by_role('button', name=f'Show QC reference {index}', exact=True)
        expect(button).to_have_attribute('data-qc-url', image)
        expect(button.locator('img')).to_have_attribute('src', image)
    check(True, label + ': accessible hero QC names and exact thumbnail image sources')


def assert_listing_row(page, card, label):
    urls = listing_images(card)
    expect(page.locator(LISTING)).to_have_count(len(urls))
    expect(page.locator('.detail-thumbnails').get_by_role('button', name='Show style image', exact=True)).to_have_count(1)
    for index in range(1, len(urls)):
        expect(page.locator('.detail-thumbnails').get_by_role('button', name=f'Show additional source image {index}', exact=True)).to_have_count(1)
    actual = page.locator('.detail-thumbnails button img').evaluate_all('(images) => images.map(image => image.getAttribute("src"))')
    check(actual == urls, label + ': existing listing names and selected-style gallery remain intact', actual)
    return urls


def assert_pressed(page, mode, index, label):
    listing_pressed = page.locator(LISTING).evaluate_all('(buttons) => buttons.map(button => button.getAttribute("aria-pressed"))')
    qc_pressed = page.locator(QC).evaluate_all('(buttons) => buttons.map(button => button.getAttribute("aria-pressed"))')
    expected_listing = ['true' if mode == 'listing' and i == index else 'false' for i in range(len(listing_pressed))]
    expected_qc = ['true' if mode == 'qc' and i == index else 'false' for i in range(3)]
    check(listing_pressed == expected_listing and qc_pressed == expected_qc,
          label + ': mutually exclusive aria-pressed across both photo groups',
          {'listing': listing_pressed, 'qc': qc_pressed})


def select_qc(page, images, index, context, label):
    original = photo_state(page)
    page.locator('.detail-qc-thumbnails').get_by_role('button', name=f'Show QC reference {index + 1}', exact=True).click()
    main_ready(page, images[index], label + f': QC {index + 1}')
    expect(page.locator('.detail-image-tag')).to_have_text(f'QC REFERENCE {index + 1} · PARENT ITEM')
    expect(page.locator('.detail-gallery-note')).to_be_visible()
    expect(page.locator('.detail-gallery-note')).to_contain_text('Style, size and batch are not confirmed.')
    expect(page.locator('.detail-gallery-note')).to_contain_text('Not QC for your own order.')
    assert_pressed(page, 'qc', index, label)
    unchanged_photo_state(page, original, context, label)


def select_listing(page, card, index, context, label):
    original = photo_state(page)
    name = 'Show style image' if index == 0 else f'Show additional source image {index}'
    page.locator('.detail-thumbnails').get_by_role('button', name=name, exact=True).click()
    main_ready(page, listing_images(card)[index], label)
    expect(page.locator('.detail-image-tag')).to_have_text(card['styleLabel'] if index == 0 else 'SOURCE IMAGE')
    assert_pressed(page, 'listing', index, label)
    unchanged_photo_state(page, original, context, label)


def enlarge_qc(page, images, index, context, label):
    original = photo_state(page)
    page.locator('.detail-enlarge').click()
    dialog = page.locator('dialog.detail-lightbox')
    expect(dialog).to_be_visible()
    expect(dialog).to_have_attribute('aria-label', 'Enlarged parent-item QC reference')
    expect(dialog.locator('img')).to_have_attribute('src', images[index])
    decode_images(dialog.locator('img'), 1, label + ': enlarged QC', page)
    # Caption casing is not a contract; its reference number and parent scope are.
    caption = dialog.locator('p').all_inner_texts()
    caption_text = ' '.join(caption).upper()
    check(f'QC REFERENCE {index + 1}' in caption_text and 'PARENT ITEM' in caption_text,
          label + ': enlarged caption identifies selected QC reference and parent scope', caption)
    unchanged_photo_state(page, original, context, label + ': enlargement')
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),
          label + ': open lightbox introduces no horizontal overflow')
    page.keyboard.press('Escape')
    expect(dialog).not_to_be_visible()
    check(not dialog.evaluate('(element) => element.open'), label + ': Escape actually closes native lightbox')
    expect(page.locator(MAIN_IMG)).to_have_attribute('src', images[index])
    unchanged_photo_state(page, original, context, label + ': Escape')


def align_hero(page):
    page.locator('.detail-gallery').evaluate('(element) => element.scrollIntoView({block: "start", inline: "nearest", behavior: "instant"})')
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')


def responsive_check(page, width, label):
    measurements = page.evaluate('''() => ({width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth})''')
    check(measurements['documentWidth'] <= measurements['width'] and measurements['bodyWidth'] <= measurements['width'],
          label + f': {width}px no document/body horizontal overflow', measurements)
    controls = page.locator(LISTING + ', ' + QC).evaluate_all('''buttons => buttons.map(button => {
      const box = button.getBoundingClientRect();
      return {name: button.getAttribute('aria-label'), x: box.x, right: box.right,
        width: box.width, height: box.height};
    })''')
    check(all(button['width'] >= 44 and button['height'] >= 44 for button in controls),
          label + f': {width}px every listing/QC thumbnail target >=44px in both dimensions', controls)
    check(all(button['x'] >= -0.5 and button['right'] <= width + 0.5 for button in controls),
          label + f': {width}px thumbnail groups wrap without clipping outside viewport', controls)


def test_parent(page, context, product, own, expected_qc, products_by_path, cards_by_parent):
    label = product['weidianId'] + ' ' + product['name']
    card = own[0]
    images = expected_qc[product['productId']]
    page.set_viewport_size({'width': 390, 'height': 1000})
    path = '/shoes/' + product['weidianId'] + '?' + urlencode({'style': card['cardId'], 'from': '/style-preview?brand=' + product['brand']})
    page.goto(BASE + path, wait_until='domcontentloaded')
    assert_style(page, product, card, label + ': initial')
    assert_qc_row(page, images, label)
    urls = assert_listing_row(page, card, label)
    main_ready(page, urls[0], label + ': initial listing')
    expect(page.locator('.detail-image-tag')).to_have_text(card['styleLabel'])
    assert_pressed(page, 'listing', 0, label + ': initial default')
    decode_images(page.locator('.detail-thumbnails button img'), len(urls), label + ': listing hero thumbnails', page)
    decode_images(page.locator('.detail-qc-thumbnails button img'), 3, label + ': QC hero thumbnails', page)

    # Identical operations for every parent: each exact QC URL, every listing
    # source button, then QC -> sibling -> listing -> QC -> enlarge -> Escape.
    for index in range(3):
        select_qc(page, images, index, context, label + f': select reference {index + 1}')
    for index in range(len(urls)):
        select_listing(page, card, index, context, label + f': listing image {index}')
    select_qc(page, images, 2, context, label + ': QC before sibling change')

    # Prefer a genuine different-price sibling where the supplied fixture has
    # one (Yeezy), otherwise verify the correct shared-price sibling explicitly.
    alternative = next((candidate for candidate in own[1:] if price_strings(candidate) != price_strings(card)), own[1])
    before_style = photo_state(page)
    previous_url = urlsplit(before_style['url'])
    check(not previous_url.query and previous_url.path == '/shoes/' + product['weidianId'],
          label + ': address bar shows the short parent route', before_style['url'])
    page.locator(f'.detail-style-option[data-style-id="{alternative["cardId"]}"]').click()
    assert_style(page, product, alternative, label + ': sibling selected')
    current_url = urlsplit(page.url)
    check(current_url.path == previous_url.path and current_url.fragment == previous_url.fragment
          and not current_url.query,
          label + ': sibling click keeps the short shareable URL')
    main_ready(page, images[2], label + ': QC remains selected across sibling change')
    expect(page.locator('.detail-image-tag')).to_have_text('QC REFERENCE 3 · PARENT ITEM')
    assert_pressed(page, 'qc', 2, label + ': retained QC selection')
    assert_qc_row(page, images, label + ': no invented/remapped sibling QC')
    urls = assert_listing_row(page, alternative, label + ': sibling listing group')
    decode_images(page.locator('.detail-thumbnails button img'), len(urls), label + ': sibling listing hero thumbnails', page)
    select_listing(page, alternative, 0, context, label + ': return to sibling listing')
    select_qc(page, images, 1, context, label + ': return to QC')
    enlarge_qc(page, images, 1, context, label + ': QC lightbox')

    for width in WIDTHS:
        page.set_viewport_size({'width': width, 'height': 1000})
        select_listing(page, alternative, 0, context, label + f': {width}px listing')
        align_hero(page)
        responsive_check(page, width, label + ': listing mode')
        select_qc(page, images, 2, context, label + f': {width}px QC')
        align_hero(page)
        responsive_check(page, width, label + ': QC mode')
        enlarge_qc(page, images, 2, context, label + f': {width}px lightbox')
        # The lightbox is now closed; capture the loaded hero at its top, not
        # the separate lower-page #item-qc gallery.
        align_hero(page)
        if width in (390, 1440):
            main_ready(page, images[2], label + f': screenshot {width}px loaded QC')
            box = page.locator('.detail-main-image').bounding_box()
            check(box is not None and -1 <= box['y'] <= 100,
                  label + f': {width}px screenshot aligned to hero, not lower #item-qc', box)
            target = OUT / f'{product["weidianId"]}-hero-qc-{width}.png'
            page.screenshot(path=str(target), full_page=False)
            REPORT['screenshots'].append({'path': str(target), 'productId': product['productId'],
                                          'width': width, 'selected_qc_url': images[2]})

    # This is a real first related-card click, not a goto pretending to test
    # navigation. The destination is resolved solely against the eight parents.
    related = page.locator('.detail-related-card').first
    href = related.get_attribute('href')
    check(bool(href), label + ': first related card has a real href')
    target_url = urljoin(page.url, href)
    check(same_origin(target_url), label + ': related destination remains internal', target_url)
    destination = products_by_path.get(urlsplit(target_url).path)
    check(destination is not None and destination['productId'] != product['productId'],
          label + ': first related card leads to a different snapshot parent', target_url)
    assert destination is not None  # The checked browser href has a fixture match.
    related_style = parse_qs(urlsplit(target_url).query).get('style', [''])[0]
    destination_cards = cards_by_parent[destination['productId']]
    destination_card = next((candidate for candidate in destination_cards if candidate['cardId'] == related_style), destination_cards[0])
    before_navigation = page.url
    related.click()
    expect(page.locator('.shoe-detail')).to_have_attribute('data-product-id', destination['productId'])
    check(page.url != before_navigation and urlsplit(page.url).path == urlsplit(target_url).path,
          label + ': actual related-card click performs real parent navigation')
    assert_style(page, destination, destination_card, label + ': related parent')
    assert_qc_row(page, expected_qc[destination['productId']], label + ': other parent references were not mutated')
    assert_listing_row(page, destination_card, label + ': related listing')
    main_ready(page, listing_images(destination_card)[0], label + ': new parent defaults to first listing image')
    expect(page.locator('.detail-image-tag')).to_have_text(destination_card['styleLabel'])
    assert_pressed(page, 'listing', 0, label + ': related parent resets all QC pressed states')
    check(len(context.pages) == 1 and same_origin(page.url), label + ': related navigation does not create tabs')
    return {'productId': product['productId'], 'name': product['name'], 'status': 'passed',
            'initial_style': card['cardId'], 'sibling_style': alternative['cardId'],
            'sibling_price_changed': price_strings(card) != price_strings(alternative),
            'qc_urls': images, 'related_productId': destination['productId'], 'widths': list(WIDTHS)}


def test_failure_retry(browser, product, card, images):
    context, page = guarded_context(browser, 'isolated QC failure/retry')
    aborted = []
    host = urlsplit(images[0]).netloc
    pattern = 'https://' + host + '/**'

    def abort_r2(route):
        aborted.append(route.request.url)
        route.abort()

    try:
        context.route(pattern, abort_r2)
        path = '/shoes/' + product['weidianId'] + '?' + urlencode({'style': card['cardId']})
        page.goto(BASE + path, wait_until='domcontentloaded')
        assert_style(page, product, card, 'isolated failure: initial style')
        original = photo_state(page)
        page.locator('.detail-qc-thumbnails').get_by_role('button', name='Show QC reference 2', exact=True).click()
        # Scope to the hero: lower QC gallery/dialog uses error classes too.
        error = page.locator('.detail-main-image .detail-image-error')
        expect(error).to_be_visible(timeout=IMAGE_TIMEOUT)
        expect(error).to_contain_text('QC reference image unavailable')
        retry = error.get_by_role('button', name='Retry image ↻', exact=True)
        expect(retry).to_be_visible()
        expect(page.locator('.detail-image-tag')).to_have_text('QC REFERENCE 2 · PARENT ITEM')
        assert_pressed(page, 'qc', 1, 'isolated failure: selected QC kept')
        check(images[1] in aborted, 'isolated failure: selected R2 image request was actually aborted', aborted)
        unchanged_photo_state(page, original, context, 'isolated failure fallback')
        # A fresh context plus active routing prevents cache from bypassing the
        # intended failure. Unrouting and clicking retry must load the real URL.
        context.unroute(pattern, abort_r2)
        retry.click()
        main_ready(page, images[1], 'isolated retry: actual QC image restored')
        expect(error).not_to_be_visible()
        expect(page.locator('.detail-enlarge')).to_be_visible()
        assert_pressed(page, 'qc', 1, 'isolated retry: same reference remains selected')
        unchanged_photo_state(page, original, context, 'isolated retry')
        REPORT['failure_retry'] = {'status': 'passed', 'productId': product['productId'],
                                   'selected_qc_url': images[1], 'aborted_requests': aborted}
    finally:
        context.close()


def record_failure(label, error):
    REPORT['failures'].append({'test': label, 'type': type(error).__name__,
                               'message': str(error), 'traceback': traceback.format_exc()})


def main():
    # No output directory or browser is created on import; the parent decides
    # when to execute. All fixture validation is reported as fixture validation,
    # never presented as a browser/UI assertion.
    OUT.mkdir(parents=True, exist_ok=True)
    browser = None
    try:
        data = json.loads(SNAPSHOT.read_text())
        products = data['products']
        assert len(products) == 8, f'Expected currently eight visible parents, got {len(products)}'
        cards_by_parent = {product['productId']: [card for card in data['cards'] if card['productId'] == product['productId']]
                           for product in products}
        expected_qc = {}
        for product in products:
            qc = product.get('qc') or {}
            assert qc.get('scope') == 'parent' and qc.get('status') == 'supplied', 'Fixture must contain supplied parent QC only'
            images = list(qc.get('images') or [])
            assert len(images) == len(set(images)) == 3, f'{product["productId"]}: fixture must have three exact unique QC URLs'
            assert all(urlsplit(url).scheme == 'https' and urlsplit(url).netloc.endswith('.r2.dev') for url in images)
            assert len(cards_by_parent[product['productId']]) >= 2, 'Each visible parent needs a sibling for this operation loop'
            expected_qc[product['productId']] = images
        products_by_path = {'/shoes/' + product['weidianId']: product for product in products}
        REPORT['fixture'] = {'visible_parent_count': len(products), 'source': 'release snapshot only',
                             'scope': 'eight supplied parents; withheld/missing real routes intentionally skipped'}
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
                                                  args=['--no-sandbox', '--disable-http2'])
            context, page = guarded_context(browser, 'eight-parent hero QC loop')
            try:
                for product in products:
                    start = len(REPORT['checks'])
                    try:
                        result = test_parent(page, context, product, cards_by_parent[product['productId']],
                                             expected_qc, products_by_path, cards_by_parent)
                    except Exception as error:
                        record_failure(product['productId'], error)
                        result = {'productId': product['productId'], 'name': product['name'], 'status': 'failed'}
                    result['completed_checks'] = len(REPORT['checks']) - start
                    REPORT['parents'].append(result)
                    print(f'[{len(REPORT["parents"])}/8] {product["productId"]}: {result["status"]} '
                          f'({result["completed_checks"]} checks)', flush=True)
            finally:
                context.close()
            try:
                first = products[0]
                test_failure_retry(browser, first, cards_by_parent[first['productId']][0], expected_qc[first['productId']])
                print('Isolated QC failure/retry: passed', flush=True)
            except Exception as error:
                record_failure('isolated QC failure/retry', error)
                REPORT['failure_retry'] = {'status': 'failed', 'message': str(error)}
            try:
                check(not REPORT['errors'], 'No JavaScript pageerrors on any test page', REPORT['errors'])
                check(not REPORT['unexpected_pages'], 'No UI-triggered new tabs or windows', REPORT['unexpected_pages'])
                check(not REPORT['external_navigation_attempts'], 'No external document navigation triggered', REPORT['external_navigation_attempts'])
            except Exception as error:
                record_failure('global browser safety/error checks', error)
            browser.close()
            browser = None
    except Exception as error:
        record_failure('setup or browser execution', error)
    finally:
        if browser is not None:
            try:
                browser.close()
            except Exception:
                pass
        REPORT['status'] = 'passed' if not REPORT['failures'] else 'failed'
        REPORT['finished_at'] = datetime.now(timezone.utc).isoformat()
        (OUT / 'results.json').write_text(json.dumps(REPORT, ensure_ascii=False, indent=2) + '\n')
        print(json.dumps({'status': REPORT['status'], 'checks': len(REPORT['checks']),
                          'parents_tested': len(REPORT['parents']), 'failures': len(REPORT['failures']),
                          'pageerrors': len(REPORT['errors']), 'screenshots': len(REPORT['screenshots']),
                          'report': str(OUT / 'results.json')}, indent=2), flush=True)
    return 0 if REPORT['status'] == 'passed' else 1


if __name__ == '__main__':
    sys.exit(main())
