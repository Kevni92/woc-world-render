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
parser.add_argument('--interactive', action='store_true', help='Exercise overview/detail zoom and input')
parser.add_argument('--failure-screenshot', default='smoke-failure.png')
parser.add_argument('--block-entry', action='store_true', help='Negative control: make both module requests fail')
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
    page.on('console', lambda m: errors.append(m.text) if m.type=='error' and ('Shader Error' in m.text or 'VALIDATE_STATUS' in m.text or 'THREE.WebGLProgram' in m.text) else None)
    page.on('worker', lambda w: worker_urls.append(w.url))
    if args.inject_module_failure or args.block_entry:
        def inject(route):
            url = urlsplit(route.request.url)
            if url.path == module_path and (args.block_entry or (not url.query and not injected)):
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
        if args.interactive:
            page.locator('#day').click()
            assert page.locator('#day').evaluate("el=>el.classList.contains('active')")
            page.locator('#overview').click()
            page.wait_for_function("window.wocPerformance.streaming.visibleDesired === 0 && parseInt(document.getElementById('zoom').textContent)>4000",timeout=60000)
            if page.evaluate('Boolean(window.wocPerformance.parentCoverage)'):
                page.wait_for_function("window.wocPerformance.parentCoverage.coveredChildren===0",timeout=60000)
            page.locator('#detail').click()
            page.wait_for_function("window.wocPerformance.streaming.desired > 0 && parseInt(document.getElementById('zoom').textContent)<350",timeout=60000)
            page.wait_for_function("window.wocPerformance.streaming.resident > 0 && window.wocPerformance.streaming.failed===0",timeout=60000)
            assert page.locator('#map canvas').count()==1
            page.locator('#chunk-debug').check()
            page.wait_for_function("Number(document.getElementById('chunk-debug-overlay').dataset.chunkCount)>0 && Number(document.getElementById('minimap').dataset.debugChunks)>0")
            assert page.locator('#chunk-debug-overlay').is_visible()
            assert page.evaluate("document.getElementById('chunk-debug-overlay').getContext('2d').getImageData(0,0,document.getElementById('chunk-debug-overlay').width,document.getElementById('chunk-debug-overlay').height).data.some((v,i)=>i%4===3&&v>0)")
            page.locator('#chunk-debug').uncheck()
            assert page.locator('#chunk-debug-overlay').is_hidden()
            assert page.locator('#minimap').get_attribute('data-debug-chunks')=='0'
        assert not errors, errors
        print('PAGES BROWSER VERIFIED '+json.dumps({'url':args.url,'revision':args.revision,
              'firstMapMs':page.evaluate('window.wocPerformance.firstMapMs'),
              'entry':entry,'workers':worker_urls,'injected':injected}),flush=True)
    except Exception:
        try: page.screenshot(path=args.failure_screenshot, timeout=10000)
        except Exception: pass
        raise
    finally:
        print('PAGES NETWORK '+json.dumps({'failures':failures,'httpErrors':[r for r in responses if r['status']>=400],
              'errors':errors,'console':console[-30:]}),flush=True)
        browser.close()
