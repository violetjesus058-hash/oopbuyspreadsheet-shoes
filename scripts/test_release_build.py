#!/usr/bin/env python3
"""Build public-mode fixtures in a temporary copy; never deploy or advance real state."""
import json
import os
from datetime import datetime
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
STATE_REL = Path('.vitepress/theme/data/shoes-release-state.json')
SNAPSHOT_REL = Path('.vitepress/theme/data/shoes-release-snapshot.json')
original_state = (ROOT / STATE_REL).read_bytes()
original_snapshot = (ROOT / SNAPSHOT_REL).read_bytes()


def run(command, cwd, env=None):
    result = subprocess.run(command, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(result.stdout, flush=True)
    if result.returncode:
        raise RuntimeError(f'Fixture command failed: {command}')
    return result.stdout


with tempfile.TemporaryDirectory(prefix='footwear-public-build-') as temporary:
    fixture = Path(temporary) / 'site'
    shutil.copytree(ROOT, fixture, ignore=shutil.ignore_patterns('.git', 'node_modules', 'sites', 'dist', 'cache', '__pycache__'))
    (fixture / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
    state_file = fixture / STATE_REL
    state = json.loads(state_file.read_text())
    assert state['mode'] == 'preview' and not state['published'], 'This regression expects the unchanged preview ledger'
    state['mode'] = 'active'
    state['approvals'] = {'publication': True, 'imageRights': True}
    state_file.write_text(json.dumps(state, indent=2) + '\n')
    candidate_file = fixture / 'release-candidate.json'
    environment = dict(os.environ, SHOES_RELEASE_CANDIDATE=str(candidate_file))
    print('ISOLATED FIXTURE: approval flags and deployment URLs below are simulated; no network deployment occurs.', flush=True)
    for day, expected_parents, prepared, deployed in [
        (1, 8, '2026-12-29T00:17:00Z', '2026-12-29T00:20:00Z'),
        (2, 10, '2026-12-30T00:17:00Z', '2026-12-30T00:20:00Z'),
    ]:
        run(['node', 'scripts/shoe-release.mjs', 'prepare', '--output', str(candidate_file), '--at', prepared], fixture)
        candidate = json.loads(candidate_file.read_text())
        assert candidate['changed'] and len(candidate['productIds']) == (8 if day == 1 else 2)
        before_finalize = state_file.read_bytes()
        run(['pnpm', 'run', 'build'], fixture, environment)
        run(['python3', 'scripts/check_site.py'], fixture)
        assert len(json.loads((fixture / SNAPSHOT_REL).read_text())['products']) == expected_parents
        assert state_file.read_bytes() == before_finalize, 'Preparing/building must not advance even the fixture ledger'
        run(['node', 'scripts/shoe-release.mjs', 'finalize', '--candidate', str(candidate_file), '--deployment-url', 'https://simulated-test-receipt.example.pages.dev', '--at', deployed], fixture)
        run(['node', 'scripts/shoe-release.mjs', 'prepare', '--output', str(candidate_file), '--at', deployed], fixture)
        repeated = json.loads(candidate_file.read_text())
        assert not repeated['changed'] and repeated['reason'] == 'already-published-today'
        print(f'PASS public-mode day {day}: {expected_parents} parents, correct sitemap/SSR, no future records, idempotent rerun.', flush=True)

    # Simulate a substantive size-note correction in the isolated fixture only.
    material_time = '2026-12-31T02:34:00.000Z'
    state = json.loads(state_file.read_text())
    revised_id = state['published'][0]['productId']
    original_first_publication = state['published'][0]['firstPublishedAt']
    event_count = len(state['events'])
    state['published'][0]['updatedAt'] = material_time
    state_file.write_text(json.dumps(state, indent=2) + '\n')
    fixture_source_file = fixture / '.vitepress/theme/data/shoes-style-preview.json'
    fixture_source = json.loads(fixture_source_file.read_text())
    revised_card = next(card for card in fixture_source['cards'] if card['productId'] == revised_id)
    revised_card['sizes'] = 'Isolated test correction: consult the revised source size chart.'
    fixture_source_file.write_text(json.dumps(fixture_source, indent=2) + '\n')
    clean_environment = dict(os.environ)
    clean_environment.pop('SHOES_RELEASE_CANDIDATE', None)
    run(['pnpm', 'run', 'build'], fixture, clean_environment)
    run(['python3', 'scripts/check_site.py'], fixture)
    sitemap = ET.fromstring((fixture / '.vitepress/dist/sitemap.xml').read_text())
    namespace = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}
    dates = {element.findtext('s:loc', namespaces=namespace): element.findtext('s:lastmod', namespaces=namespace)
             for element in sitemap.findall('s:url', namespace)}
    for route in ['/', '/style-preview', '/new-arrivals', '/shoes/' + revised_id.removeprefix('wd_')]:
        actual = dates['https://oopbuyspreadsheet-shoes.com' + route]
        assert actual and datetime.fromisoformat(actual.replace('Z', '+00:00')) == datetime.fromisoformat(material_time.replace('Z', '+00:00')), (route, actual)
    final_state = json.loads(state_file.read_text())
    assert final_state['published'][0]['firstPublishedAt'] == original_first_publication
    assert len(final_state['events']) == event_count
    active_html = (fixture / '.vitepress/dist/style-preview.html').read_text()
    assert 'public display permission is not yet confirmed' not in active_html
    print('PASS substantive size correction updates detail/overview lastmod, preserves first publication and does not invent an arrival.', flush=True)

assert (ROOT / STATE_REL).read_bytes() == original_state
assert (ROOT / SNAPSHOT_REL).read_bytes() == original_snapshot
print('PASS real preview ledger and visible snapshot remain byte-for-byte unchanged. No publication performed.', flush=True)
