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
ROUTES = ['/', '/fit-guide', '/style-guide', '/shipping-guide', '/guide', '/about', '/privacy-policy']
ORDER = ['view', 'platform', 'category', 'price', 'season', 'use', 'brand', 'sort', 'page', 'limit', 'utm_source', 'utm_medium', 'utm_campaign']

class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.links, self.images, self.metas, self.ids, self.scripts = [], [], {}, [], []
        self.canonicals, self.h1, self.title = [], [], []
        self.current_h1, self.in_title, self.in_ld, self.ld = None, False, False, ''
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.ids.append(a['id'])
        if tag == 'a':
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
                    if u.fragment:
                        assert unquote(u.fragment) in pages[normalized].ids, (route, 'broken fragment', href)
    print(f'PASS {route}: {len(title)}-character title, one H1, canonical, OG, links, image alt')

assert 'Oopbuy Spreadsheet Shoes' in pages['/'].h1[0], pages['/'].h1
home_ld = pages['/'].scripts
assert any(s.get('@type') == 'FAQPage' and len(s['mainEntity']) == 6 for s in home_ld), 'FAQ schema'
sitemap = (DIST / 'sitemap.xml').read_text()
assert 'README' not in sitemap and 'TODO' not in sitemap and 'qc-guide' not in sitemap, sitemap
for r in ROUTES:
    assert ORIGIN + r in sitemap, (r, 'missing sitemap')
for html in DIST.glob('*.html'):
    text = html.read_text()
    assert 'oopbuyspreadsheet-withqc.com' not in text, (html.name, 'old domain')
    assert 'utm_source=oopbuy_qc' not in text, (html.name, 'old UTM')
    assert not re.search('[\u4e00-\u9fff]', text), (html.name, 'non-English text')
assert Page((DIST / '404.html').read_text()).metas.get('robots') == 'noindex, follow', '404 noindex'
print(f'COMPLETE: {len(pages)} routes; {product_count} compliant product anchors; no stale domain or UTM.')
