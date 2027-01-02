#!/usr/bin/env python3
"""Audit a built VitePress site with Python's standard library."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, parse_qs, parse_qsl, unquote
import json
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / '.vitepress' / 'dist'
ORIGIN = 'https://oopbuyspreadsheet-shoes.com'
ROUTES = ['/', '/fit-guide', '/style-guide', '/shipping-guide', '/guide', '/about', '/privacy-policy', '/style-preview', '/new-arrivals']
DATA = json.loads((ROOT / '.vitepress/theme/data/shoes-release-snapshot.json').read_text())
SOURCE = json.loads((ROOT / '.vitepress/theme/data/shoes-style-preview.json').read_text())
QC_SOURCE = json.loads((ROOT / '.vitepress/theme/data/shoes-qc-source.json').read_text())
DETAIL_ROUTES = {f"/shoes/{p['weidianId']}": p for p in DATA['products']}
CARDS = {card['cardId']: card for card in DATA['cards']}
ROUTES += list(DETAIL_ROUTES)
GUIDE_ROUTES = {'/fit-guide', '/style-guide', '/shipping-guide', '/guide'}
DRAFT_ROUTES = {'/style-preview', '/new-arrivals', *DETAIL_ROUTES} if DATA['release']['mode'] != 'active' else set()
ORDER = ['view', 'platform', 'category', 'price', 'season', 'use', 'brand', 'sort', 'page', 'limit', 'utm_source', 'utm_medium', 'utm_campaign']

class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.links, self.images, self.metas, self.ids, self.scripts = [], [], {}, [], []
        self.canonicals, self.h1, self.title = [], [], []
        self.current_h1, self.in_title, self.in_ld, self.ld = None, False, False, ''
        self.final_region_depth = 0
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'section' and (a.get('id') == 'item-destination' or self.final_region_depth):
            self.final_region_depth += 1
        if a.get('id'):
            self.ids.append(a['id'])
        if tag == 'a':
            a['_in_final_region'] = 'true' if self.final_region_depth > 0 else 'false'
            self.links.append(a)
        elif tag == 'img':
            self.images.append(a)
        elif tag == 'meta':
            self.metas[a.get('name', a.get('property', ''))] = a.get('content', '')
        elif tag == 'link' and a.get('rel') == 'canonical':
            self.canonicals.append(a.get('href'))
        elif tag == 'h1':
            self.current_h1 = []
        elif tag == 'title':
            self.in_title = True
        elif tag == 'script' and a.get('type') == 'application/ld+json':
            self.in_ld, self.ld = True, ''

    def handle_endtag(self, tag):
        if tag == 'section' and self.final_region_depth:
            self.final_region_depth -= 1
        if tag == 'h1' and self.current_h1 is not None:
            self.h1.append(' '.join(self.current_h1).strip())
            self.current_h1 = None
        elif tag == 'title':
            self.in_title = False
        elif tag == 'script' and self.in_ld:
            self.scripts.append(json.loads(self.ld))
            self.in_ld = False

    def handle_data(self, data):
        if self.current_h1 is not None:
            self.current_h1.append(data)
        if self.in_title:
            self.title.append(data)
        if self.in_ld:
            self.ld += data


def route_file(route):
    return DIST / ('index.html' if route == '/' else route.lstrip('/') + '.html')

pages = {r: Page(route_file(r).read_text()) for r in ROUTES}
product_count = 0
for route, page in pages.items():
    title = ''.join(page.title)
    assert len(page.h1) == 1, (route, 'H1 count', page.h1)
    assert page.canonicals == [ORIGIN + route], (route, page.canonicals)
    assert page.metas.get('description'), (route, 'missing description')
    assert page.metas.get('og:title') == title, (route, 'OG title mismatch')
    assert page.metas.get('og:url') == ORIGIN + route, (route, 'OG URL mismatch')
    assert len(page.ids) == len(set(page.ids)), (route, 'duplicate IDs')
    for image in page.images:
        assert image.get('alt'), (route, 'missing image alt')
        if image.get('src', '').startswith('/'):
            assert (DIST / image['src'].lstrip('/')).is_file(), (route, image['src'])
    for a in page.links:
        href = a.get('href', '')
        u = urlsplit(href)
        if u.netloc == 'productsite-8wf.pages.dev':
            product_count += 1
            q = parse_qs(u.query)
            assert q.get('view') == ['styles'] and q.get('platform') == ['oopbuy'], (route, href)
            assert q.get('category') in [['shoe'], ['sneakers']], (route, href)
            assert q.get('utm_source') == ['oopbuy_shoes'] and q.get('utm_medium') == ['referral'], (route, href)
            assert q.get('utm_campaign'), (route, 'no campaign')
            assert a.get('target') == '_blank', (route, 'target')
            assert set(a.get('rel', '').split()) >= {'nofollow', 'sponsored', 'noopener', 'noreferrer'}, (route, 'rel')
            keys = [k for k, _ in parse_qsl(u.query)]
            assert len(keys) == len(set(keys)), (route, 'duplicate params')
            assert all(k in ORDER for k in keys), (route, keys)
            assert keys == sorted(keys, key=ORDER.index), (route, 'param order')
        elif u.netloc == 'oopbuy.com':
            assert route in DETAIL_ROUTES, (route, 'premature external item navigation')
            if a.get('data-buy-now') == 'true':
                assert a['_in_final_region'] == 'false', (route, 'buy-now duplicates final agent link')
            else:
                assert a.get('data-final-agent-link') == 'true' and a['_in_final_region'] == 'true', (route, 'agent link outside final section')
            assert u.scheme == 'https' and re.fullmatch(r'/product/weidian/\d+', u.path), (route, href)
            assert parse_qs(u.query).get('inviteCode') == ['Y5DH4UF2W'], (route, 'changed affiliate')
            assert a.get('target') == '_blank', (route, 'item target')
            assert set(a.get('rel', '').split()) >= {'nofollow', 'sponsored', 'noopener', 'noreferrer'}, (route, 'item rel')
        elif u.netloc == 'discord.gg':
            assert href == 'https://discord.gg/jtc399kUQV', (route, 'invite')
            assert a.get('target') == '_blank', (route, 'discord target')
            assert set(a.get('rel', '').split()) >= {'nofollow', 'noopener', 'noreferrer'}, (route, 'discord rel')
        elif not u.scheme and not u.netloc and href:
            target = u.path or route
            if target.startswith('/') and not target.startswith('//'):
                if Path(target).suffix not in ['', '.html']:
                    assert (DIST / target.lstrip('/')).exists(), (route, href)
                else:
                    normalized = target.removesuffix('.html') or '/'
                    assert normalized in ROUTES, (route, 'broken route', href)
                    if normalized in DETAIL_ROUTES and 'style' in parse_qs(u.query):
                        selected = parse_qs(u.query)['style'][0]
                        assert selected in CARDS, (route, 'unknown style link', href)
                        assert CARDS[selected]['productId'] == DETAIL_ROUTES[normalized]['productId'], (route, 'style belongs to different parent', href)
                        assert a.get('target') is None, (route, 'internal detail should stay in same tab')
                    if u.fragment:
                        assert unquote(u.fragment) in pages[normalized].ids, (route, 'broken fragment', href)
    print(f'PASS {route}: {len(title)}-character title, one H1, canonical, OG, links, image alt')

assert 'Oopbuy Spreadsheet Shoes' in pages['/'].h1[0], pages['/'].h1
home_ld = pages['/'].scripts
assert any(s.get('@type') == 'FAQPage' and len(s['mainEntity']) == 6 for s in home_ld), 'FAQ schema'
sitemap = (DIST / 'sitemap.xml').read_text()
assert 'README' not in sitemap and 'TODO' not in sitemap and 'qc-guide' not in sitemap, sitemap
assert 'requirements' not in sitemap and '/sites/' not in sitemap, 'internal page indexed'
if DRAFT_ROUTES:
    assert 'style-preview' not in sitemap and '/shoes/' not in sitemap and 'new-arrivals' not in sitemap, 'draft catalogue indexed'
for route in DRAFT_ROUTES:
    assert pages[route].metas.get('robots') == 'noindex, nofollow', (route, 'draft noindex')
for route, product in DETAIL_ROUTES.items():
    text = route_file(route).read_text()
    assert f'data-product-id="{product["productId"]}"' in text, (route, 'missing SSR product')
    assert 'item-sizing' in pages[route].ids and 'related-shoes' in pages[route].ids, (route, 'incomplete details')
    assert 'item-destination' in pages[route].ids, (route, 'missing labelled final agent section')
    agent_links = [a for a in pages[route].links if urlsplit(a.get('href', '')).netloc == 'oopbuy.com']
    hero_buy = [a for a in agent_links if a.get('data-buy-now') == 'true' and a['_in_final_region'] == 'false']
    final_links = [a for a in agent_links if a.get('data-final-agent-link') == 'true' and a['_in_final_region'] == 'true']
    assert len(agent_links) == len(hero_buy) + len(final_links), (route, 'unmarked agent outbound')
    assert len(final_links) == 1, (route, 'expected one final outbound')
    assert 1 <= len(hero_buy) <= 2, (route, 'expected hero buy-now button(s)')
    assert product['name'] in pages[route].h1[0], (route, 'wrong product name')
    for link in pages[route].links:
        if urlsplit(link.get('href', '')).netloc == 'oopbuy.com':
            assert link['href'] == product['primaryUrl'], (route, 'wrong parent outbound')
    qc = product.get('qc')
    assert 'item-qc' in pages[route].ids and 'item-qc-title' in pages[route].ids, (route, 'QC section missing')
    source_qc = next((r for r in QC_SOURCE['records'] if r['productId'] == product['productId']), None)
    assert qc and source_qc, (route, 'missing matched QC record')
    assert source_qc['primaryUrl'] == product['primaryUrl'] and source_qc['sourceUrl'] == product['sourceUrl'], (route, 'QC product link mismatch')
    assert qc['images'] == source_qc['images'] and qc['scope'] == 'parent', (route, 'changed QC links or fabricated style mapping')
    qc_images = [i['src'] for i in pages[route].images if '/qc_image/' in i.get('src', '')]
    hero_html = text.split('id="item-qc"', 1)[0]
    hero_qc_urls = re.findall(r'data-qc-url="([^"]+)"', hero_html)
    if qc['status'] == 'supplied':
        assert set(qc_images) == set(qc['images']), (route, 'QC references absent from real SSR')
        assert hero_qc_urls == qc['images'] and 'QC REFERENCES · PARENT ITEM' in hero_html, (route, 'hero QC selector missing or incorrectly assigned')
    else:
        assert not qc_images and qc['status'] in {'withheld-mismatch', 'withheld-dead'}, (route, 'flagged QC displayed as usable')
        assert not hero_qc_urls, (route, 'withheld QC exposed in first-screen gallery')
    assert all(urlsplit(a.get('href', '')).netloc != 'pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev' for a in pages[route].links), (route, 'QC images force early external navigation')
    assert 'No sourced warehouse QC is linked' not in text, (route, 'stale missing-QC copy')
    assert not any(s.get('@type') in ['Product', 'Review'] for s in pages[route].scripts), (route, 'invented product schema')
assert len({''.join(pages[route].title) for route in DETAIL_ROUTES}) == len(DETAIL_ROUTES), 'duplicate detail titles'
assert product_count == 0, 'ProductSite discovery exits must be replaced by internal browse links'
for route in GUIDE_ROUTES:
    page = pages[route]
    assert 'guide-loop-title' in page.ids, (route, 'guide continuation missing from SSR')
    cards = [a for a in page.links if 'guide-item-card' in a.get('class', '').split()]
    assert len(cards) == min(3, len(DATA['products'])), (route, 'missing real guide recommendations')
    paths = [urlsplit(a['href']).path for a in cards]
    assert len(paths) == len(set(paths)), (route, 'guide recommendations duplicate a parent')
    assert all(path in DETAIL_ROUTES for path in paths), (route, 'guide recommendation not available')
    assert all(parse_qs(urlsplit(a['href']).query).get('from') == [route] for a in cards), (route, 'recommendation loses guide return')
    next_guides = [a for a in page.links if 'guide-next-reading' in a.get('class', '').split()]
    assert len(next_guides) == 1 and urlsplit(next_guides[0]['href']).path in GUIDE_ROUTES - {route}, (route, 'missing useful next guide')
visible_ids = {p['productId'] for p in DATA['products']}
unreleased = [p for p in SOURCE['products'] if p['productId'] not in visible_ids]
assets = '\n'.join(path.read_text() for path in (DIST / 'assets').glob('*.js'))
visible_qc_urls = {url for p in DATA['products'] for url in (p.get('qc') or {}).get('images', [])}
withheld_qc_urls = {url for r in QC_SOURCE['records'] if r['productId'] not in visible_ids for url in r['images']} - visible_qc_urls
public_html = '\n'.join(route_file(r).read_text() for r in ROUTES)
for url in withheld_qc_urls:
    assert url not in assets and url not in public_html, ('future QC URL leaked', url)
assert not (DIST / 'shoes-qc-source.json').exists(), 'full QC source must not be copied into public assets'
for product in unreleased:
    route = f"/shoes/{product['weidianId']}"
    assert not route_file(route).exists(), (route, 'unreleased detail was built')
    assert route not in sitemap and product['productId'] not in assets, (route, 'future item leaked into public build')
updates_html = route_file('/new-arrivals').read_text()
assert all(f'data-release-product="{id}"' in updates_html for id in visible_ids), 'updates omit visible parent'
if DRAFT_ROUTES:
    assert len(visible_ids) == 8 and len({p['category']['l2'] for p in DATA['products']}) == 5, 'initial category coverage'
    assert all(p.get('firstPublishedAt') is None for p in DATA['products']), 'preview claimed publication dates'
    assert '<time ' not in updates_html and 'PREPARED FOR PREVIEW' in updates_html, 'invented draft release history'
else:
    assert '<lastmod>' in sitemap, 'public release timestamps missing'
    assert all(p.get('firstPublishedAt') and p.get('updatedAt') for p in DATA['products']), 'missing real release dates'
assert pages['/'].metas.get('google-site-verification') == '0hXMylldiSULXvelRxySL4ydlZWIFjvPIwUS4SRPKIE', 'home token changed'
assert all('google-site-verification' not in page.metas for route, page in pages.items() if route != '/'), 'verification copied to inner page'
manifest = json.loads((DIST / 'manus-routes.json').read_text())
assert {item['path'] for item in manifest['routes']} == set(ROUTES), 'route manifest mismatch'
for r in ROUTES:
    if r not in DRAFT_ROUTES:
        assert ORIGIN + r in sitemap, (r, 'missing sitemap')
la_initialization = 'LA.init({id:"3SJCXa7aGEzP6NlZ",ck:"3SJCXa7aGEzP6NlZ"})'
la_sdk = '//sdk.51.la/js-sdk-pro.min.js'
la_csp = (ROOT / 'public/_headers').read_text()
la_script_src = next(d for d in la_csp.split(';') if d.strip().startswith('script-src ')).split()
la_connect_src = next(d for d in la_csp.split(';') if d.strip().startswith('connect-src ')).split()
assert 'https://sdk.51.la' in la_script_src, 'CSP script-src must allow sdk.51.la'
assert {'https://sdk.51.la', 'https://collect-v6.51.la'} <= set(la_connect_src), 'CSP connect-src must allow 51.LA collect endpoints'
for html in DIST.rglob('*.html'):
    text = html.read_text()
    head = re.search(r'<head\b[^>]*>(.*?)</head\s*>', text, re.I | re.S)
    assert head, (html.name, 'missing head')
    sdk_scripts = [match for match in re.finditer(r'<script\b([^>]*)>(.*?)</script\s*>', text, re.I | re.S) if re.search(r'\bid=["\']LA_COLLECT["\']', match.group(1))]
    assert len(sdk_scripts) == 1, (html.name, '51.LA SDK must appear once')
    sdk = sdk_scripts[0]
    assert re.search(r'\bsrc=["\']' + re.escape(la_sdk) + r'["\']', sdk.group(1)), (html.name, 'incorrect 51.LA SDK URL')
    assert re.search(r'\bcharset=["\']UTF-8["\']', sdk.group(1)), (html.name, 'incorrect 51.LA charset')
    assert not re.search(r'\b(?:async|defer)\b', sdk.group(1)), (html.name, '51.LA initialization requires ordered SDK loading')
    assert text.count(la_sdk) == 1 and text.count('LA.init(') == 1, (html.name, 'duplicate analytics script')
    assert text.count(la_initialization) == 1, (html.name, 'incorrect 51.LA id or ck')
    initialization = text.index(la_initialization)
    assert head.start(1) <= sdk.start() < sdk.end() < initialization < head.end(1), (html.name, '51.LA scripts must load in order inside head')
    assert 'oopbuyspreadsheet-withqc.com' not in text, (html.name, 'old domain')
    assert 'utm_source=oopbuy_qc' not in text, (html.name, 'old UTM')
    assert not re.search('[\u4e00-\u9fff]', text), (html.name, 'non-English text')
assert Page((DIST / '404.html').read_text()).metas.get('robots') == 'noindex, follow', '404 noindex'
print(f'COMPLETE: {len(pages)} routes; {len(visible_ids)} visible parents; {len(unreleased)} withheld; {product_count} compliant product anchors; no stale domain or UTM.')
