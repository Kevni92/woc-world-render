"""Check zoom-prepared geometry, the camera-local atlas and persisted streaming controls."""
import functools
import http.server
import json
import os
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2])
pan=json.loads(Path(sys.argv[3]).read_text())
start,owner,cell=pan['runs']['prefetch']['route']
focus=[start[0]+pan['panM'],start[1]]
index=json.loads((root/'demo-data/index.json').read_text())
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1000,'height':700},device_scale_factor=1)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type=='error' and 'THREE.WebGLProgram' in m.text else None)
        try:
            page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/?benchmark=1&cache=0&debug=1&prefetch=1',wait_until='domcontentloaded',timeout=60000)
            page.wait_for_function("window.wocPerformance?.initialSettledMs && window.wocDetailBenchmark",timeout=180000)
            def settings(radius,cap):
                page.evaluate("""([radius,cap])=>{const r=document.getElementById('prefetch-radius'),c=document.getElementById('chunk-cache-limit');r.value=radius;c.value=cap;r.dispatchEvent(new Event('input',{bubbles:true}));}""",[radius,cap])
                assert page.evaluate("p=>window.wocPerformance.streamingSettings.radius===p[0]&&window.wocPerformance.streamingSettings.maxChunks===p[1]",[radius,cap])
            def target():
                return page.evaluate("""id=>({row:window.wocDetailBenchmark.chunkRows().find(r=>r.id===id),requests:(window.wocPerformance.vectorRequests??[]).filter(r=>r.id===id).length,compiles:window.wocPerformance.compiles.filter(r=>r.id===id).length,prefetch:window.wocPerformance.prefetch})""",owner)
            settings(0,64)
            page.locator('#geometry-workers').select_option('4')
            page.locator('#background-workers').select_option('3')
            page.wait_for_function("window.wocPerformance.workers.capacity===4 && window.wocPerformance.streaming.backgroundLimit===3",timeout=60000)
            before=target()
            assert before['row']['resident'] is None, before
            page.evaluate("q=>window.wocDetailBenchmark.view(1230,q[0],q[1],0)",focus)
            plan=page.evaluate("window.wocPerformance.viewportPlan")
            assert any(r['id']==owner and r['zoomTarget'] and not r['visible'] and r['quality']=='medium' for r in plan['selected']),plan
            assert all(r['zoomTarget'] and not r['visible'] for r in plan['selected']),plan
            page.wait_for_function("""id=>{const s=window.wocDetailBenchmark.snapshot(),r=window.wocDetailBenchmark.chunkRows().find(r=>r.id===id);return s.overview&&s.streaming.visibleDesired===0&&s.coverage?.coveredChildren===0&&s.display.bodies===0&&r?.resident==='medium'&&r.zoomTarget&&!r.displayed}""",arg=owner,timeout=180000)
            page.wait_for_function("window.wocPerformance.streaming.peakBackgroundActive>=2 && window.wocPerformance.workers.peakActive>=2",timeout=60000)
            parallel=page.evaluate("({workers:window.wocPerformance.workers,streaming:window.wocPerformance.streaming,prefetch:window.wocPerformance.prefetch})")
            prepared=target()
            assert prepared['requests']==before['requests']+1,prepared
            atlas=page.evaluate("window.wocPerformance.overviewAtlas")
            bounds=index['bounds']
            old_mpp=max(bounds[2]-bounds[0],bounds[3]-bounds[1])/2048
            assert atlas['metersPerPixel']<old_mpp*.6,(atlas,old_mpp)
            page.screenshot(path='zoom-overview-prepared.png')
            page.evaluate("q=>window.wocDetailBenchmark.view(900,q[0],q[1],0)",focus)
            page.wait_for_function("""id=>{const s=window.wocDetailBenchmark.snapshot(),r=window.wocDetailBenchmark.chunkRows().find(r=>r.id===id);return !s.overview&&s.quality==='medium'&&r?.selection==='visible'&&r.resident==='medium'&&r.displayed}""",arg=owner,timeout=180000)
            promoted=target()
            assert promoted['requests']==prepared['requests'] and promoted['compiles']==prepared['compiles'],(prepared,promoted)
            assert promoted['prefetch']['bodyHits']>prepared['prefetch']['bodyHits'],(prepared,promoted)
            page.screenshot(path='zoom-medium-promoted.png')
            settings(2,64)
            plan=page.evaluate("window.wocPerformance.viewportPlan")
            assert any(not r['visible'] and not r['zoomTarget'] for r in plan['selected']),plan
            settings(2,16)
            page.wait_for_function("window.wocPerformance.streaming.maxReady===16 && window.wocPerformance.streaming.resident<=16 && window.wocPerformance.streaming.desired<=16",timeout=60000)
            page.locator('#geometry-workers').select_option('1')
            page.wait_for_function("window.wocPerformance.workers.capacity===1 && window.wocPerformance.workers.workers<=1 && window.wocPerformance.streaming.backgroundLimit===1",timeout=180000)
            assert page.evaluate("JSON.parse(localStorage.getItem('woc-world-render.streaming.v1'))")=={'radius':2,'maxChunks':16,'workers':1,'backgroundWorkers':3}
            print('PARALLEL PREFETCH '+json.dumps({'peakBackground':parallel['streaming']['peakBackgroundActive'],'peakWorkers':parallel['workers']['peakActive'],'workers':parallel['workers']['capacity'],'backgroundLimit':parallel['streaming']['backgroundLimit'],'shrunkWorkers':page.evaluate('window.wocPerformance.workers.workers')}),flush=True)
            assert not errors,errors
            report={'owner':owner,'focus':focus,'before':before,'prepared':prepared,'promoted':promoted,'atlas':atlas,'previousGlobalMetersPerPixel':old_mpp,'parallel':parallel,'cache':page.evaluate("window.wocPerformance.streaming")}
            out.write_text(json.dumps(report,indent=2))
            print('OVERVIEW PREFETCH '+json.dumps({'owner':owner,'newRequestsAfterZoom':promoted['requests']-prepared['requests'],'newCompilesAfterZoom':promoted['compiles']-prepared['compiles'],'metersPerPixel':atlas['metersPerPixel'],'previousGlobalMetersPerPixel':old_mpp,'residentAfterLimit':report['cache']['resident']}),flush=True)
        except Exception:
            print('OVERVIEW FAILURE '+json.dumps({'errors':errors}),flush=True)
            try:page.screenshot(path='zoom-overview-failure.png',timeout=10000)
            except Exception:pass
            raise
        finally:
            browser.close()
finally:
    server.shutdown()
    server.server_close()
