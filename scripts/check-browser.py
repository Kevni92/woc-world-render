"""Browser regression for the actual static build under a Pages-style subpath."""
import argparse
import functools
import http.server
import json
import os
import re
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('root', nargs='?', default='dist')
parser.add_argument('--metrics', type=Path, help='Save startup and identical camera-route samples as JSON')
args = parser.parse_args()
root = Path(args.root).resolve()
html = (root / 'index.html').read_text(encoding='utf-8')
match = re.search(r"import\('\./(src-[a-f0-9]{12})/demo\.js'\)", html)
assert match, 'Versioned demo module path missing'
module_dir = match.group(1)
assert 'Build ' + module_dir[4:] in html, 'Visible build ID missing'

class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == f'/{root.name}/browser-probe.html':
            body = b'<!doctype html><title>Browser fetch regression</title>'
            content_type = 'text/html'
        elif self.path == f'/{root.name}/probe/c_test.json':
            body = b'{"id":"c_test"}'
            content_type = 'application/json'
        else:
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.end_headers()
        self.wfile.write(body)

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=str(root.parent)))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None, args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 900, 'height': 600}, device_scale_factor=1)
        page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/browser-probe.html')
        index = root / 'demo-data/index.json'
        assert index.is_file(), 'Configured OSM snapshot missing'
        manifest = json.loads(index.read_text(encoding='utf-8'))
        region = json.loads((root / 'demo-region.json').read_text(encoding='utf-8'))
        assert manifest['bboxWgs84'] == region['bboxWgs84'] and manifest['source'] == region['source']
        real_id = manifest['chunks'][0]['id']
        result = page.evaluate("""async ({moduleDir, realId}) => {
            const {HttpChunkSource} = await import('./' + moduleDir + '/chunk-source.js');
            const source = new HttpChunkSource('./probe/');
            const chunk = await source.load('c_test');
            if (realId) {
                const real = await new HttpChunkSource('./demo-data/').load(realId);
                if (real.id !== realId) throw Error('Real chunk ID mismatch');
            }
            return chunk.id;
        }""", {'moduleDir': module_dir, 'realId': real_id})
        assert result == 'c_test'
        print(f'Chromium: native Window.fetch loaded chunks via {module_dir}; real OSM: {bool(real_id)}', flush=True)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' and ('Shader Error' in msg.text or 'VALIDATE_STATUS' in msg.text) else None)
        preview = f'preview-{module_dir[4:]}.html'
        assert (root / preview).is_file(), 'Unique preview entrypoint missing'
        network = []
        worker_urls = []
        page.on('worker', lambda worker: worker_urls.append(worker.url))
        page.context.on('request', lambda request: network.append(request.url))
        page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/{preview}', wait_until='domcontentloaded', timeout=60000)
        def wait_for_map():
            page.wait_for_function("""() => {
                const loading = document.getElementById('loading');
                return loading.hidden || /Kartendaten konnten nicht geladen werden|Renderer konnte nicht starten/.test(loading.textContent);
            }""", timeout=180000)
            loading = page.locator('#loading')
            assert loading.is_hidden(), loading.text_content()
            assert page.locator('#title').inner_text() == region.get('title', region['name'])
            assert page.locator('#dataset').count() == 0
            assert int(page.locator('#chunks').inner_text()) > 0
            assert page.locator('canvas').count() > 0
            print('Partial browser map startup: '+manifest['name']+', chunks='+page.locator('#chunks').inner_text(), flush=True)
        wait_for_map()
        try:
            page.wait_for_function("window.wocPerformance?.initialSettledMs || (window.wocPerformance?.streaming?.settled && window.wocPerformance.streaming.active === 0 && window.wocPerformance.streaming.failed > 0)", timeout=180000)
            assert page.evaluate("Boolean(window.wocPerformance?.initialSettledMs)"), page.evaluate("window.wocPerformance.streaming.errors")
        except Exception:
            print('PERF-005 STARTUP FAILURE '+json.dumps(page.evaluate("({streaming:window.wocPerformance?.streaming,workers:window.wocPerformance?.workers,mount:window.wocPerformance?.mountQueue,preparation:window.wocPerformance?.preparationQueue,firstMapMs:window.wocPerformance?.firstMapMs})")),flush=True)
            raise
        startup = page.evaluate("window.wocPerformance")
        if (root / module_dir / 'chunk-worker.bundle.js').is_file():
            assert startup['workerMode'] == 'module' and startup['workers']['completed'] > 0, startup.get('workers')
            assert all(c['worker'] for c in startup['compiles']), 'Unexpected synchronous compilation'
            assert startup['workers']['peakActive'] <= 4
            if (root / module_dir / 'json-worker.js').is_file():
                assert startup['jsonMode'] == 'module' and startup['jsonWorkers']['completed'] > 0
                assert startup['jsonWorkers']['peakActive'] == 1
                assert any(url.endswith('/json-worker.js') for url in worker_urls), worker_urls
                assert all(d['worker'] and d['mainParseMs'] == 0 for d in startup['downloads'] + startup.get('assets',[]))
        assert startup['firstMapMs'] <= startup['readyMs']
        assert 0 < startup['ownedFeatures'] < sum(c['featureCount'] for c in manifest['chunks'])
        assert startup['initialVectorBytes'] < sum(c['sizeBytes'] for c in manifest['chunks'])
        assert 0 < len(startup['initialRequestedChunks']) < len(manifest['chunks'])
        assert startup['streaming']['active'] <= 4
        requested={url.rsplit('/',1)[-1] for url in network if re.search(r'/demo-data/c_-?\d+_-?\d+\.json$',url)}
        assert 0 < len(requested) < len(manifest['chunks']), requested
        selected={id+'.json' for s in startup['initialSelectionHistory'] for id in s['ids']}
        assert requested <= selected, requested-selected
        if manifest.get('terrain'):
            total_tiles=len(json.loads((root/'demo-data/terrain/index.json').read_text())['tiles'])
            assert startup['initialTerrainTiles'] < total_tiles, startup['initialTerrainTiles']
        if 'mountQueue' in startup:
            print('PERF-005 MOUNT '+json.dumps(startup['mountQueue']),flush=True)
            print('PERF-005 PREPARATION '+json.dumps(startup['preparationQueue']),flush=True)
            vectors=startup['downloads']; assets=startup.get('assets',[])
            print('PERF-005 JSON '+json.dumps({'mainParseMs':sum(d.get('mainParseMs',d['parseMs']) for d in vectors+assets),'vectorParseMs':sum(d['parseMs'] for d in vectors),'maxVectorParseMs':max(d['parseMs'] for d in vectors),'assetParseMs':sum(d['parseMs'] for d in assets),'vectorDownloadMs':sum(d['downloadMs'] for d in vectors),'assetDownloadMs':sum(d['downloadMs'] for d in assets),'workers':startup.get('jsonWorkers')}),flush=True)
        startup['networkTrace'] = network[:]
        print('PERF-002 STARTUP '+json.dumps({k:startup[k] for k in ('firstMapMs','readyMs','inputReadyMs','initialSettledMs','initialRequestedChunks','initialTerrainTiles','initialVectorBytes','ownedFeatures','geometryBufferBytesEstimate')},separators=(',',':')),flush=True)
        camera_samples = []
        def sample(label):
            page.wait_for_timeout(500)
            page.wait_for_function("window.wocPerformance.streaming.settled && window.wocPerformance.streaming.active === 0",timeout=180000)
            page.wait_for_timeout(500)
            camera_samples.append({'label':label,'frames':page.evaluate("window.wocPerformance.frames.slice(-15)"),'streaming':page.evaluate("window.wocPerformance.streaming")})
        sample('initial')
        if manifest.get('lodHierarchy'):
            assert manifest['chunkSizeM'] == 500
            coverage=page.evaluate('window.wocPerformance.parentCoverage')
            assert coverage['parentSizeM']==1000 and coverage['coveredChildren']>0,coverage
            for parent in manifest['lodHierarchy']['levels'][0]['parents']:
                children=set(parent['children']); visible=set(coverage['visibleChildren'])
                assert (parent['id'] in coverage['parentIds']) == (not children <= visible), (parent,coverage)
            page.screenshot(path='lod-initial.png')
            print('PERF-006 PARENT COVERAGE '+json.dumps(coverage),flush=True)
        mini = page.locator('#minimap')
        assert mini.is_visible()
        page.wait_for_function("document.getElementById('minimap').dataset.focus")
        before = mini.get_attribute('data-focus')
        rect = mini.bounding_box()
        assert rect['x'] > 450 and rect['y'] > 300
        mini.click(position={'x': rect['width'] * .72, 'y': rect['height'] * .35})
        page.wait_for_function("(previous) => document.getElementById('minimap').dataset.focus !== previous", arg=before)
        sample('minimap-pan')
        before_key = mini.get_attribute('data-focus')
        mini.press('ArrowLeft')
        page.wait_for_function("(previous) => document.getElementById('minimap').dataset.focus !== previous", arg=before_key)
        page.locator('#day').click()
        assert page.locator('#day').evaluate("(el) => el.classList.contains('active')")
        print('Minimap: lower right, pointer navigation, keyboard navigation and day switch verified', flush=True)
        station_button = page.locator('#station-focus')
        assert station_button.is_enabled(), 'Real station is missing'
        # Graphics controls may extend the sidebar on short screens, but it
        # must remain scrollable and must not overlap the attribution panel.
        assert page.evaluate("""()=>{const side=document.querySelector('.side').getBoundingClientRect(),bottom=document.querySelector('.panel.bottom').getBoundingClientRect();return side.bottom<=bottom.top+1;}""")
        station_button.scroll_into_view_if_needed()
        assert station_button.evaluate("""el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}""")
        station_button.click()
        page.wait_for_function("parseInt(document.getElementById('zoom').textContent) < 300", timeout=30000)
        sample('station')
        if args.metrics:
            args.metrics.parent.mkdir(parents=True, exist_ok=True)
            args.metrics.write_text(json.dumps({'startup':startup,'cameraRoute':camera_samples,'networkTrace':network[:],'viewport':[900,600],'renderer':'Chromium SwiftShader (not mobile hardware)'},indent=2),encoding='utf-8')
        page.screenshot(path=str(root / 'transit-station-preview.png'), timeout=60000)
        print('Transit: station navigation and actual map screenshot verified', flush=True)
        selector = page.locator('#business-select')
        assert selector.locator('option').count() > 9
        selector.select_option(index=1)
        assert page.locator('#business-info').is_visible()
        assert page.locator('#business-name').inner_text()
        assert page.locator('#business-osm').get_attribute('href').startswith('https://www.openstreetmap.org/')
        page.locator('#business-close').click()
        assert page.locator('#business-info').is_hidden()
        page.locator('#business-category').click()
        assert page.locator('#business-categories').is_visible()
        for kind in ('fire_station','police','doctor','hospital','bank','warehouse','industrial','church','gym'):
            assert page.locator('[data-business-filter="'+kind+'"]').count() == 1
        page.locator('[data-business-filter="gym"]').click()
        assert page.locator('[data-business-filter="gym"]').get_attribute('aria-pressed') == 'true'
        page.locator('[data-business-filter="clothing_store"]').click()
        assert page.locator('[data-business-filter="clothing_store"]').get_attribute('aria-pressed') == 'true'
        page.locator('[data-business-filter=""]').click()
        page.locator('#business-category').click()
        assert page.locator('#business-categories').is_hidden()
        page.locator('#transit-category').click()
        assert page.locator('#transit-categories').is_visible()
        page.locator('[data-transit-filter="bus"]').click()
        assert page.locator('[data-transit-filter="bus"]').get_attribute('aria-pressed') == 'true'
        page.locator('[data-transit-filter=""]').click()
        page.locator('#transit-category').click()
        assert page.locator('#transit-categories').is_hidden()
        page.locator('#open-style').click()
        assert page.locator('#style-editor').is_visible()
        farm = page.locator('[data-value="profiles.area.farm.day"]')
        original = farm.input_value()
        before_style = mini.evaluate("(c) => c.toDataURL()")
        farm.fill('#81966a')
        farm.press('Enter')
        assert farm.input_value() == '#81966a'
        assert mini.evaluate("(c) => c.toDataURL()") != before_style, 'Minimap did not update'
        with page.expect_download() as info:
            page.locator('#style-export').click()
        exported = json.loads(Path(info.value.path()).read_text(encoding='utf-8'))
        assert exported['version'] == 1 and exported['profiles']['area.farm']['day'] == '#81966a'
        exported['profiles']['area.farm']['day'] = '#a1b280'
        page.locator('#style-file').set_input_files({'name':'style.json','mimeType':'application/json','buffer':json.dumps(exported).encode()})
        page.wait_for_function("document.querySelector('[data-value=\\\"profiles.area.farm.day\\\"]').value === '#a1b280'")
        saved = page.evaluate("JSON.parse(localStorage.getItem('woc-world-render.visual.v1'))")
        assert saved['profiles']['area.farm']['day'] == '#a1b280'
        page.locator('#style-file').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{"version":2}'})
        page.wait_for_function("document.getElementById('style-status').textContent.includes('abgelehnt')")
        assert farm.input_value() == '#a1b280'
        page.locator('[data-group="business"]').click()
        assert page.locator('[data-value="profiles.business.bar.night"]').is_visible()
        if manifest.get('terrain'):
            page.locator('[data-group="terrain"]').click()
            relief = page.locator('[data-value="theme.terrainScale"]')
            assert float(relief.input_value()) == .5
            relief.fill('1.5')
            relief.press('Enter', timeout=60000)
            assert float(relief.input_value()) == 1.5
            assert page.evaluate("JSON.parse(localStorage.getItem('woc-world-render.visual.v1')).theme.terrainScale") == 1.5
            print('Terrain: relief setting and persistence verified', flush=True)
        page.locator('[data-group="markierungen"]').click()
        dash = page.locator('[data-value="theme.markDashM"]')
        dash.fill('4')
        dash.press('Enter')
        assert dash.input_value() == '4'
        assert page.evaluate("JSON.parse(localStorage.getItem('woc-world-render.visual.v1')).theme.markDashM") == 4
        if (root / module_dir / 'chunk-worker.bundle.js').is_file():
            page.wait_for_function("window.wocPerformance.markingUpdates.pending === 0 && window.wocPerformance.markingUpdates.completed > 0", timeout=180000)
            assert page.evaluate('window.wocPerformance.markingUpdates.failed') == 0
            print('Worker markings: '+json.dumps(page.evaluate('window.wocPerformance.markingUpdates')),flush=True)
        page.locator('#style-reset').click()
        assert dash.input_value() == '3'
        if (root / module_dir / 'chunk-worker.bundle.js').is_file():
            page.wait_for_function("window.wocPerformance.markingUpdates.pending === 0 && window.wocPerformance.markingUpdates.completed > 0", timeout=180000)
            assert page.evaluate('window.wocPerformance.markingUpdates.failed') == 0
        page.locator('[data-group="area"]').click()
        assert farm.input_value() == original
        page.locator('#close-style').click()
        assert page.locator('#style-editor').is_hidden()
        print('Style editor: live minimap, JSON export/import, validation and reset verified', flush=True)
        assert not (root / 'legacy').exists()
        assert not (root / 'src/breakwater.js').exists()
        # Camera controls and the category rail must not intercept each other.
        for button in ('left','right','tilt','north','plus','minus'):
            control = page.locator('#'+button)
            assert control.evaluate("""el => {
                const r=el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }"""), 'Camera button obstructed: '+button
        # Rotate and reverse immediately without waiting for vector loads.
        page.locator('#left').click()
        page.locator('#right').click()
        page.locator('#angle').evaluate("el => {el.value=55;el.dispatchEvent(new Event('input',{bubbles:true}));}")
        page.wait_for_function("parseInt(document.getElementById('degrees').textContent) >= 50",timeout=30000)
        page.locator('#overview').click()
        page.wait_for_function("parseInt(document.getElementById('zoom').textContent) > 4000 && window.wocPerformance.streaming.visibleDesired === 0",timeout=60000)
        state=page.evaluate('window.wocResidency.snapshot()')
        if 'qualities' in state['renderer']:
            assert 0 < state['renderer']['resident'] <= 128, state
            assert state['owners'] > 0, state
            if manifest.get('lodHierarchy'):
                coverage=page.evaluate('window.wocPerformance.parentCoverage')
                assert coverage['parentSizeM']==2000 and coverage['coveredChildren']==0 and coverage['parents']>0,coverage
                page.screenshot(path='lod-overview.png')
                sample('parent-overview')
            page.locator('#detail').click()
            page.wait_for_function("window.wocPerformance.streaming.desired > 0 && window.wocPerformance.streaming.settled && window.wocPerformance.streaming.active === 0",timeout=180000)
            assert page.evaluate('window.wocResidency.snapshot().owners > 0')
            if manifest.get('lodHierarchy'):
                page.wait_for_function("window.wocPerformance.parentCoverage?.parentSizeM === 1000 && window.wocPerformance.parentCoverage.coveredChildren > 0",timeout=180000)
                coverage=page.evaluate('window.wocPerformance.parentCoverage')
                assert coverage['parentSizeM']==1000 and coverage['coveredChildren']>0,coverage
                for parent in manifest['lodHierarchy']['levels'][0]['parents']:
                    children=set(parent['children']); visible=set(coverage['visibleChildren'])
                    assert (parent['id'] in coverage['parentIds']) == (not children <= visible), (parent,coverage)
                sample('parent-detail-return')
                page.screenshot(path='lod-detail.png')
                if args.metrics:
                    args.metrics.write_text(json.dumps({'startup':startup,'cameraRoute':camera_samples,'networkTrace':network[:],'viewport':[900,600],'renderer':'Chromium SwiftShader (not mobile hardware)'},indent=2),encoding='utf-8')
            page.evaluate('window.wocResidency.dispose()')
            state=page.evaluate('window.wocResidency.snapshot()')
        assert state['renderer']['resident']==0 and state['owners']==0
        assert not errors, errors
        browser.close()
finally:
    server.shutdown()
    server.server_close()
