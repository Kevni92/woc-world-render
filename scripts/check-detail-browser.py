"""Matched real camera navigation: legacy full-chunk vs incremental details.

Measure readiness after a fixed camera jump, not just worker compile duration.
Both modes use a fresh context, no persistent cache and the same camera route.
"""
import functools
import http.server
import json
import os
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2])
index = json.loads((root / 'demo-data/index.json').read_text())
# Select two dense, well-separated real chunks, then select an actual building
# near the cell center. Avoid synthetic or hard-coded map positions.
ranked = sorted(index['chunks'], key=lambda c: (-c['featureCount'], c['id']))
positions = []
for meta in ranked:
    x, z, X, Z = meta['cellBounds']
    source = json.loads((root / 'demo-data' / (meta['id'] + '.json')).read_text())
    points = []
    for f in source['features']:
        if not f['tags'].get('building') or f['geometry']['type'] != 'Polygon':
            continue
        ring = f['geometry']['coordinates'][0]
        if len(ring) < 4:
            continue
        q = [sum(p[i] for p in ring[:-1]) / (len(ring)-1) for i in (0,1)]
        if x <= q[0] <= X and z <= q[1] <= Z:
            points.append(q)
    if not points:
        continue
    q = min(points, key=lambda q: (q[0]-(x+X)/2)**2+(q[1]-(z+Z)/2)**2)
    if all((q[0]-p[0])**2+(q[1]-p[1])**2 > 1500**2 for p in positions):
        positions.append(q)
    if len(positions) == 2:
        break
assert len(positions) == 2, positions
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
report = {'route':positions,'viewport':[900,600],'renderer':'Chromium SwiftShader','runs':{}}
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for mode in ('legacy','mesh','progressive'):
            ctx = browser.new_context(viewport={'width':900,'height':600},device_scale_factor=1)
            page = ctx.new_page()
            errors = []
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('console',lambda m: errors.append(m.text) if m.type=='error' and ('Shader Error' in m.text or 'VALIDATE_STATUS' in m.text or 'THREE.WebGLProgram' in m.text) else None)
            try:
                page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/?benchmark=1&cache=0&details={'legacy' if mode=='legacy' else 'progressive'}&windows={'shader' if mode=='progressive' else 'mesh'}',wait_until='domcontentloaded',timeout=60000)
                page.wait_for_function("window.wocPerformance?.initialSettledMs && window.wocDetailBenchmark",timeout=180000)
                rows = []
                for i,q in enumerate([positions[0],positions[1],positions[0]]):
                    start = page.evaluate("q=>window.wocDetailBenchmark.view(65,q[0],q[1],45)",q)
                    page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.span===65&&s.desired>0&&s.bodies>0}",timeout=180000)
                    first = page.evaluate("window.wocDetailBenchmark.snapshot()")
                    page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.desired>0&&s.ready>0}",timeout=180000)
                    first_detail = page.evaluate('window.wocDetailBenchmark.snapshot()')
                    page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.desired>0&&s.ready===s.desired&&s.bodies===s.desired}",timeout=180000)
                    done = page.evaluate("window.wocDetailBenchmark.snapshot()")
                    # Preserve foreground latency before waiting for background full
                    # upgrades and idle draw-call compaction; compare settled frames separately.
                    page.wait_for_function("window.wocPerformance.streaming.settled && window.wocPerformance.streaming.active===0",timeout=180000)
                    if mode=='progressive':
                        page.wait_for_function("window.wocDetailBenchmark.snapshot().visibleShaderFacades>0 && window.wocDetailBenchmark.snapshot().shaderEnabled===1",timeout=60000)
                        assert page.evaluate('window.wocDetailBenchmark.snapshot().windowMode')=='shader'
                    elif mode=='mesh':
                        page.wait_for_function("window.wocDetailBenchmark.snapshot().residentBatches.length>0",timeout=60000)
                    page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))")
                    settled=page.evaluate('window.wocDetailBenchmark.snapshot()')
                    # Wait for the next rendered frame before screenshot.
                    page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                    path = f'detail-{mode}-{i}.png'
                    page.screenshot(path=path)
                    row = {'leg':i,'position':q,'firstBodyMs':first['now']-start,'firstDetailMs':first_detail['now']-start,'allDetailMs':done['now']-start,'cells':done['cells'],'detail':done['detail'],'streaming':done['streaming'],'frames':done['frames'],'screenshot':path,'workers':done['workers'],'mountQueue':done['mountQueue'],'preparationQueue':done['preparationQueue'],'streamingJobs':done['streamingJobs'],'compiles':done['compiles'],'parentUpdates':done['parentUpdates'],'residentBatches':settled['residentBatches'],'detailBatches':settled['detailBatches'],'settledFrames':settled['frames'][-3:],'shaderFacades':settled['shaderFacades'],'windowMode':settled['windowMode'],'settledCpuBytes':settled['streaming']['estimatedCpuBytes'],'settledGpuBytes':settled['streaming']['estimatedGpuBytes']}
                    rows.append(row)
                    print('PERF-011 CAMERA '+json.dumps({'mode':mode,'leg':i,'firstBodyMs':row['firstBodyMs'],'firstDetailMs':row['firstDetailMs'],'allDetailMs':row['allDetailMs'],'cells':len(row['cells']),'workers':row['workers'],'residentBatches':row['residentBatches'],'settledCalls':[f['mainCalls'] for f in row['settledFrames']],'shaderFacades':row['shaderFacades'],'settledGpuBytes':row['settledGpuBytes']}),flush=True)
                # Verify the exact zoom from the reported screenshot after warming full LOD.
                q=positions[0]
                page.evaluate("q=>window.wocDetailBenchmark.view(1215,q[0],q[1],0)",q)
                page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.span===1215&&s.overview&&s.streaming.desired===0&&s.coverage?.coveredChildren===0}",timeout=60000)
                far=page.evaluate("window.wocDetailBenchmark.snapshot()")
                assert far['quality']=='coarse' and far['streaming']['resident']>0 and not any(far['display'].values()),far
                page.screenshot(path=f'detail-{mode}-1215m.png')
                page.evaluate("q=>window.wocDetailBenchmark.view(900,q[0],q[1],0)",q)
                page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.span===900&&!s.overview&&s.quality==='medium'&&s.coverage?.coveredChildren>0&&s.display.bodies>0}",timeout=180000)
                middle=page.evaluate("window.wocDetailBenchmark.snapshot()")
                assert not any(v for k,v in middle['display'].items() if k!='bodies'),middle
                page.screenshot(path=f'detail-{mode}-900m.png')
                if mode=='progressive':
                    assert middle['shaderEnabled']==0 and far['shaderEnabled']==0
                    page.evaluate("q=>window.wocDetailBenchmark.view(65,q[0],q[1],45)",q)
                    page.wait_for_function("window.wocDetailBenchmark.snapshot().shaderEnabled===1 && window.wocDetailBenchmark.snapshot().display.windows>0",timeout=60000)
                    page.locator('#day').click()
                    assert page.evaluate('window.wocDetailBenchmark.snapshot().shaderEmission')==0
                    page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                    page.screenshot(path='detail-shader-day.png')
                    page.locator('#night').click()
                    assert page.evaluate('window.wocDetailBenchmark.snapshot().shaderEmission')>0
                    page.evaluate("q=>window.wocDetailBenchmark.view(900,q[0],q[1],0)",q)
                    page.wait_for_function("window.wocDetailBenchmark.snapshot().shaderEnabled===0 && window.wocDetailBenchmark.snapshot().display.bodies>0",timeout=60000)
                # Change the body limit at a fixed camera position; cached bodies must
                # disappear immediately and reappear without requiring a new page.
                page.locator('#open-style').click()
                page.locator('[data-group="lod"]').click()
                body=page.locator('[data-value="theme.lodBodySpanM"]')
                detail=page.locator('[data-value="theme.lodDetailSpanM"]')
                assert body.input_value()=='1000' and detail.input_value()=='300'
                body.fill('800');body.press('Enter')
                page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.overview&&s.streaming.desired===0&&s.coverage?.coveredChildren===0}",timeout=60000)
                hidden=page.evaluate('window.wocDetailBenchmark.snapshot()')
                assert not any(hidden['display'].values()) and hidden['streaming']['resident']>0,hidden
                body.fill('1000');body.press('Enter')
                page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return !s.overview&&s.display.bodies>0}",timeout=60000)
                detail.fill('950');detail.press('Enter')
                assert page.evaluate("JSON.parse(localStorage.getItem('woc-world-render.visual.v1')).theme.lodDetailSpanM")==950
                page.wait_for_function("window.wocDetailBenchmark.snapshot().quality==='full'",timeout=60000)
                detail.fill('300');detail.press('Enter')
                page.wait_for_function("window.wocDetailBenchmark.snapshot().quality==='medium'",timeout=60000)
                page.locator('#close-style').click()
                print('PERF-011 ZOOM POLICY '+json.dumps({'mode':mode,'far':far['display'],'medium':middle['display'],'editable':True}),flush=True)
                assert not errors,errors
                report['runs'][mode]=rows
            finally:
                ctx.close()
        browser.close()
        for mode in ('mesh','progressive'):
            for a,b in zip(report['runs']['legacy'],report['runs'][mode]):
                assert a['cells']==b['cells'],(mode,a['leg'],a['cells'],b['cells'])
        legacy=sum(r['allDetailMs'] for r in report['runs']['legacy'])/3
        progressive=sum(r['allDetailMs'] for r in report['runs']['progressive'])/3
        prior=sum(r['allDetailMs'] for r in report['runs']['mesh'])/3
        report['comparison']={'legacyMeanMs':legacy,'meshMeanMs':prior,'progressiveMeanMs':progressive,'relativeToMeshPct':(progressive/prior-1)*100,'coldMeanMs':sum(r['allDetailMs'] for r in report['runs']['progressive'][:2])/2,'returnMs':report['runs']['progressive'][2]['allDetailMs'],'relativeChangePct':(progressive/legacy-1)*100,'meetsLatencyTarget':all(r['allDetailMs']<=1000 for r in report['runs']['progressive'][:2]),'settledCalls':{mode:[sum(f['mainCalls'] for f in r['settledFrames'])/len(r['settledFrames']) for r in rows] for mode,rows in report['runs'].items()},'improvesLegacy':progressive<legacy}
        out.write_text(json.dumps(report,indent=2))
        print('PERF-011 COMPARISON '+json.dumps(report['comparison']),flush=True)
finally:
    server.shutdown()
    server.server_close()
