#!/usr/bin/env python3
"""Finite isolated release/UI simulation. Never deploy, activate or mutate real state."""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path('/home/ubuntu/shoe-qc-audit/linkage-2026-12-30')
OUT.mkdir(parents=True, exist_ok=True)
STATE = Path('.vitepress/theme/data/shoes-release-state.json')
SNAPSHOT = Path('.vitepress/theme/data/shoes-release-snapshot.json')
PROTECTED = [STATE, SNAPSHOT, Path('.vitepress/theme/data/shoes-style-preview.json'), Path('.vitepress/theme/data/shoes-qc-source.json'), Path('public/manus-routes.json')]
ORIGINAL = {path: (ROOT / path).read_bytes() for path in PROTECTED}
REPORT = {'mode': 'isolated simulation; not a deployment', 'checks': [], 'days': [], 'screenshots': [], 'errors': []}


def check(ok, text):
    assert ok, text
    REPORT['checks'].append(text)


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + '\n')


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def translate_path(self, path):
        translated = super().translate_path(path)
        if not Path(translated).exists() and Path(translated + '.html').is_file():
            return translated + '.html'
        return translated


def run(args, cwd, env=None, fail=False):
    result = subprocess.run(args, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    with (OUT / 'commands.log').open('a') as log:
        log.write('\n$ ' + ' '.join(args) + '\n' + result.stdout)
    if fail:
        check(result.returncode != 0, 'Invalid deployment receipt rejects finalization')
    else:
        assert result.returncode == 0, result.stdout
    return result


def inspect_ui(browser, fixture, snapshot, batch, day):
    dist = fixture / '.vitepress/dist'
    # Serve only this finite test's built static output, on an OS-assigned port.
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(dist)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    context = browser.new_context(viewport={'width': 390, 'height': 1000}, ignore_https_errors=True, reduced_motion='reduce')
    page = context.new_page()
    page.on('pageerror', lambda error: REPORT['errors'].append(str(error)))
    base = f'http://127.0.0.1:{server.server_port}'
    expected = sorted(snapshot['products'], key=lambda item: item['updatedAt'] or item['firstPublishedAt'], reverse=True)
    lookup = {item['productId']: item for item in snapshot['products']}
    try:
        page.goto(base + '/index.html', wait_until='domcontentloaded')
        expect(page.locator('#home-updates .update-row')).to_have_count(3)
        actual = page.locator('#home-updates .update-row').evaluate_all('(els)=>els.map(el=>el.dataset.releaseProduct)')
        check(actual == [item['productId'] for item in expected[:3]], f'{day}: homepage latest three sorted by real release fields')
        if day != 'seed':
            check(set(actual[:2]) == set(batch), f'{day}: both new parents occupy homepage first two slots')
        for row in page.locator('#home-updates .update-row').all():
            item = lookup[row.get_attribute('data-release-product')]
            expect(row.locator('time').first).to_have_attribute('datetime', item['firstPublishedAt'])
            assert 'QC reference not supplied' not in row.inner_text()
        for width in [320, 390, 768, 1440]:
            page.set_viewport_size({'width': width, 'height': 1000})
            check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{day}: home updates {width}px no overflow')
        for width in [390, 1440]:
            page.set_viewport_size({'width': width, 'height': 1000})
            page.locator('#home-updates').evaluate('(el)=>el.scrollIntoView({block:"start",behavior:"instant"})')
            page.locator('#home-updates img').evaluate_all('(els)=>els.forEach(i=>i.loading="eager")')
            page.wait_for_function('''() => [...document.querySelectorAll('#home-updates img')].every(i=>i.complete && i.naturalWidth>0)''', timeout=45000)
            page.locator('#home-updates img').evaluate_all('(els)=>Promise.all(els.map(i=>i.decode()))')
            shot = OUT / f'simulated-{day}-home-{width}.png'
            page.screenshot(path=str(shot))
            REPORT['screenshots'].append(str(shot))
        page.goto(base + '/new-arrivals.html', wait_until='domcontentloaded')
        expect(page.locator('.update-row')).to_have_count(len(snapshot['products']))
        full = page.locator('.update-row').evaluate_all('(els)=>els.map(el=>el.dataset.releaseProduct)')
        check(full == [item['productId'] for item in expected] and len(set(full)) == len(full), f'{day}: full updates sorted, every parent exactly once')
        expect(page.locator('.updates-status')).to_have_count(0)
        check('QC reference not supplied' not in page.locator('.release-updates').inner_text(), f'{day}: no stale missing-QC claim')
        for product_id in batch:
            item = lookup[product_id]
            row = page.locator(f'.update-row[data-release-product="{product_id}"]')
            expect(row.locator('time').first).to_have_attribute('datetime', item['firstPublishedAt'])
            if item['qc']['status'] == 'withheld-dead':
                expect(row).to_contain_text('QC links flagged unavailable')
            else:
                expect(row).to_contain_text('3 QC references')
            # Exercise actual update -> detail -> original update-list roundtrip.
            row.locator('.update-action').click()
            expect(page.locator('.shoe-detail')).to_have_attribute('data-product-id', product_id)
            expect(page.locator('.detail-back')).to_have_attribute('href', '/new-arrivals#catalogue-updates')
            expect(page.locator('.detail-style-option')).to_have_count(item['styleCount'])
            count = 0 if item['qc']['status'].startswith('withheld-') else len(item['qc']['images'])
            expect(page.locator('.detail-qc-thumbnails button')).to_have_count(count)
            check(True, f'{day}: {product_id} update opens correct complete styles/QC/detail and preserves list return')
            page.locator('.detail-back').click()
            expect(page.locator('.update-row')).to_have_count(len(snapshot['products']))
        page.set_viewport_size({'width': 390, 'height': 1000})
        page.locator('#catalogue-updates').evaluate('(el)=>el.scrollIntoView({block:"start",behavior:"instant"})')
        shot = OUT / f'simulated-{day}-full-updates.png'
        page.screenshot(path=str(shot))
        REPORT['screenshots'].append(str(shot))
        for product_id in batch:
            item = lookup[product_id]
            page.goto(base + '/style-preview.html?product=' + product_id, wait_until='domcontentloaded')
            expect(page.locator('#full-pilot-parent')).to_have_value(product_id)
            expect(page.locator('.pilot-result-bar')).to_contain_text(f'OF {item["styleCount"]} STYLES')
            actual_parents = page.locator('.pilot-card').evaluate_all('(els)=>els.map(el=>el.dataset.parentId)')
            check(bool(actual_parents) and set(actual_parents) == {product_id}, f'{day}: catalogue filter includes new parent styles without cross-parent contamination')
    finally:
        context.close()
        server.shutdown()
        server.server_close()
        thread.join()


try:
    with tempfile.TemporaryDirectory(prefix='shoes-release-linkage-') as temp, sync_playwright() as playwright:
        fixture = Path(temp) / 'site'
        shutil.copytree(ROOT, fixture, ignore=shutil.ignore_patterns('.git', 'node_modules', 'sites', 'dist', 'cache', '__pycache__'))
        (fixture / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        state_file = fixture / STATE
        state = json.loads(state_file.read_text())
        assert state['mode'] == 'preview' and not state['published']
        state.update(mode='active', approvals={'publication': True, 'imageRights': True})
        save(state_file, state)
        candidate_file = fixture / 'candidate.json'
        env = dict(os.environ, SHOES_RELEASE_CANDIDATE=str(candidate_file))
        clean = dict(os.environ)
        clean.pop('SHOES_RELEASE_CANDIDATE', None)
        source = json.loads((fixture / '.vitepress/theme/data/shoes-style-preview.json').read_text())
        browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox', '--disable-http2'])
        for day, prepared, expected_count in [('seed','2026-12-28T00:17:00Z',8), ('day1','2026-12-29T00:17:00Z',10), ('day2','2026-12-30T00:17:00Z',12)]:
            before = state_file.read_bytes()
            run(['node','scripts/shoe-release.mjs','prepare','--output',str(candidate_file),'--at',prepared], fixture)
            candidate = json.loads(candidate_file.read_text())
            check(candidate['changed'] and len(candidate['productIds']) == (8 if day == 'seed' else 2), f'{day}: exact initial/daily parent cap')
            if day == 'day2':
                # Aborted deploy is represented faithfully by NO finalize call.
                run(['pnpm','run','build'], fixture, env)
                check(state_file.read_bytes() == before, 'Failed/aborted deployment does not advance canonical test ledger')
                run(['node','scripts/shoe-release.mjs','finalize','--candidate',str(candidate_file),'--deployment-url','https://invalid.example/','--at',prepared], fixture, fail=True)
                check(state_file.read_bytes() == before, 'Rejected receipt leaves test ledger unchanged')
                run(['pnpm','run','build'], fixture, clean)
                unchanged = json.loads((fixture / SNAPSHOT).read_text())
                check(len(unchanged['products']) == 10, 'Clean rebuild after aborted deployment still has ten committed parents')
                run(['node','scripts/shoe-release.mjs','prepare','--output',str(candidate_file),'--at',prepared], fixture)
                retry = json.loads(candidate_file.read_text())
                check(retry == candidate, 'Same-day retry after aborted deployment yields exactly same batch and dates')
            run(['pnpm','test'], fixture, env)
            check(True, f'{day}: complete daily-workflow Node test entry passes at this ledger progress')
            run(['pnpm','run','build'], fixture, env)
            run(['python3','scripts/check_site.py'], fixture)
            snapshot = json.loads((fixture / SNAPSHOT).read_text())
            check(len(snapshot['products']) == expected_count, f'{day}: snapshot parent count {expected_count}')
            for product_id in candidate['productIds']:
                actual = [c for c in snapshot['cards'] if c['productId'] == product_id]
                original = [c for c in source['cards'] if c['productId'] == product_id]
                check(actual == original, f'{day}: all sibling styles released atomically for {product_id}')
            check(state_file.read_bytes() == before, f'{day}: prepare/build does not finalize ledger')
            inspect_ui(browser, fixture, snapshot, candidate['productIds'], day)
            run(['node','scripts/shoe-release.mjs','finalize','--candidate',str(candidate_file),'--deployment-url','https://simulated-linkage-test.example.pages.dev','--at',prepared.replace('00:17','00:20')], fixture)
            committed = state_file.read_bytes()
            run(['node','scripts/shoe-release.mjs','prepare','--output',str(candidate_file),'--at',prepared.replace('00:17','01:17')], fixture)
            repeated = json.loads(candidate_file.read_text())
            check(not repeated['changed'] and repeated['reason'] == 'already-published-today' and state_file.read_bytes() == committed, f'{day}: repeat run is no-op with no duplicate arrivals')
            REPORT['days'].append({'scenario':day,'parentCount':len(snapshot['products']),'styleCount':len(snapshot['cards']),'pendingCount':snapshot['release']['pendingCount'],'newParents':[{'productId':p['productId'],'name':p['name'],'styles':p['styleCount'],'qcStatus':p['qc']['status']} for p in snapshot['products'] if p['productId'] in candidate['productIds']]})
            print(f'PASS {day}: {len(snapshot["products"])} parents / {len(snapshot["cards"])} styles; homepage, full updates, dates and detail roundtrips.', flush=True)
        paused = json.loads(state_file.read_text())
        paused['paused'] = True
        save(state_file, paused)
        before = state_file.read_bytes()
        run(['node','scripts/shoe-release.mjs','prepare','--output',str(candidate_file),'--at','2026-12-31T00:17:00Z'],fixture)
        candidate = json.loads(candidate_file.read_text())
        check(not candidate['changed'] and candidate['reason'] == 'paused' and state_file.read_bytes() == before, 'Paused day yields no new product or release record')
        check(not REPORT['errors'], 'No JavaScript errors during isolated daily-release UI flows')
        browser.close()
    REPORT['status'] = 'passed'
finally:
    for path, data in ORIGINAL.items():
        check((ROOT/path).read_bytes() == data, f'Real project file unchanged: {path}')
    save(OUT/'results.json', REPORT)
print(json.dumps({'status':REPORT.get('status'), 'checks':len(REPORT['checks']), 'days':REPORT['days'], 'screenshots':len(REPORT['screenshots']), 'liveDeployment':False}, indent=2),flush=True)
