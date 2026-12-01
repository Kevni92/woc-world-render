"""Exercise the actual HTTP deployment, including the entry module and both workers."""
import argparse
import json
import os
import re
from urllib.parse import urljoin, urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('url')
parser.add_argument('revision')
parser.add_argument('--inject-module-failure', action='store_true',
                    help='Abort the first entry request and verify cache-busted recovery')
args = parser.parse_args()
assert re.fullmatch(r'[a-f0-9]{12}', args.revision)
base = args.url.rsplit('/', 1)[0] + '/'
module_path = urlsplit(urljoin(base, f'src-{args.revision}/demo.js')).path
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,
                                args=['--no-sandbox', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 900, 'height': 600})
    responses, failures, errors, console, worker_urls = [], [], [], [], []
    injected = []
    page.context.on('response', lambda r: responses.append(
        {'url': r.url, 'status': r.status, 'type': r.headers.get('content-type','')}))
    page.context.on('requestfailed', lambda r: failures.append({'url': r.url, 'failure': r.failure}))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: console.append(m.text) if m.type in ('warning','error') else None)
    page.on('worker', lambda w: worker_urls.append(w.url))
    if args.inject_module_failure:
        def inject(route):
            url = urlsplit(route.request.url)
            if url.path == module_path and not url.query and not injected:
                injected.append(route.request.url)
                route.abort()
            else:
                route.continue_()
        page.route('**/*', inject)
    try:
        page.goto(args.url, wait_until='domcontentloaded', timeout=60000)
        assert f'Build {args.revision}' in page.locator('.brand').inner_text(), 'Unexpected release HTML'
        page.wait_for_function("""() => {
            const loading=document.getElementById('loading');
            return loading?.hidden || /Renderer konnte nicht starten|Kartendaten konnten nicht geladen/.test(loading?.textContent ?? '');
        }""", timeout=180000)
        assert page.locator('#loading').is_hidden(), page.locator('#loading').text_content()
        assert int(page.locator('#chunks').inner_text()) > 0
        assert page.evaluate("window.wocPerformance?.workerMode === 'module' && window.wocPerformance?.jsonMode === 'module'")
        assert page.evaluate("window.wocPerformance?.firstMapMs > 0")
        entry = [r for r in responses if urlsplit(r['url']).path == module_path and r['status'] == 200]
        assert entry and any('javascript' in r['type'] or 'ecmascript' in r['type'] for r in entry), entry
        assert any(urlsplit(u).path.endswith('/chunk-worker.bundle.js') for u in worker_urls), worker_urls
        assert any(urlsplit(u).path.endswith('/json-worker.js') for u in worker_urls), worker_urls
        if args.inject_module_failure:
            assert len(injected) == 1 and any('retry=' in r['url'] for r in entry), entry
            assert page.locator('#map canvas').count() == 1
        assert not errors, errors
        print('PAGES BROWSER VERIFIED '+json.dumps({'url':args.url,'revision':args.revision,
              'firstMapMs':page.evaluate('window.wocPerformance.firstMapMs'),
              'entry':entry,'workers':worker_urls,'injected':injected}),flush=True)
    finally:
        print('PAGES NETWORK '+json.dumps({'failures':failures,'httpErrors':[r for r in responses if r['status']>=400],
              'errors':errors,'console':console[-30:]}),flush=True)
        browser.close()
