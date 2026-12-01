"""Real pan regression, cache disabled; compare the exact same mouse drag."""
import functools
import http.server
import json
import os
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2])
index = json.loads((root / 'demo-data/index.json').read_text())
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
width,height,span=1000,700,202
dx=220
half_x=span*width/height/2
half_z=span/2
def overlaps(b,x,z):
    return b[0]-8<=x+half_x and b[2]+8>=x-half_x and b[1]-8<=z+half_z and b[3]+8>=z-half_z
def routes(initial):
    candidates=[]
    for meta in index['chunks']:
        for cell in meta['detailCells']:
            for candidate in cell['buildingCandidates']:
                a,b,c,d=candidate['bounds']
                x,z=(a+c)/2,(b+d)/2
                start=[x-dx,z]
                if (start[0]-initial[0])**2+(z-initial[1])**2<1800**2:
                    continue
                if any(overlaps(c['featureBounds'],*start) or any(overlaps(q['bounds'],*start) for q in c['buildingCandidates']) for c in meta['detailCells']):
                    continue
                if not any(other['id']!=meta['id'] and any(overlaps(q['bounds'],*start) for c in other['detailCells'] for q in c['buildingCandidates']) for other in index['chunks'] if overlaps(other['featureBounds'],*start)):
                    continue
                candidates.append((start,meta['id'],cell['id']))
                break
    return candidates

report={'viewport':[width,height],'spanM':span,'panM':dx,'runs':{}}
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        route=None
        for enabled in (True,False):
            mode='prefetch' if enabled else 'cold'
            ctx=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1)
            page=ctx.new_page()
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            try:
                page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/?benchmark=1&cache=0&debug=1&prefetch={int(enabled)}',wait_until='domcontentloaded',timeout=60000)
                page.wait_for_function("window.wocPerformance?.initialSettledMs && window.wocDetailBenchmark && window.wocPerformance.chunkDebug",timeout=180000)
                if enabled:
                    initial=page.evaluate("window.wocDetailBenchmark.snapshot().focus")
                    choices=routes(initial)
                    assert choices,'No real neighbouring building owner found'
                    preview=page.evaluate("q=>window.wocDetailBenchmark.previewPanRoutes(q,220,202)",choices)
                    print('PAN ROUTE '+json.dumps({'candidates':len(choices),'preview':preview}),flush=True)
                    assert preview['route'],'No eligible right-hand speculative chunk in the actual streaming plan: '+str(preview['counts'])
                    route=preview['route']
                start,owner,cell=route
                page.evaluate("q=>window.wocDetailBenchmark.view(202,q[0],q[1],0)",start)
                plan=page.evaluate("window.wocPerformance.viewportPlan")
                assert (any(x['id']==owner and not x['visible'] for x in plan['selected']) if enabled else all(x['id']!=owner for x in plan['selected'])),plan
                page.wait_for_function("""()=>{const p=window.wocPerformance,s=window.wocDetailBenchmark.snapshot();
                  const rows=window.wocDetailBenchmark.chunkRows();return rows.some(r=>r.selection==='visible') && rows.filter(r=>r.selection==='visible').every(r=>r.resident==='full'&&r.state==='ready') && s.desired===s.ready && s.desired>0}""",timeout=180000)
                if enabled:
                    page.wait_for_function("([id,cell])=>{const r=window.wocDetailBenchmark.chunkRows().find(r=>r.id===id);return r?.resident==='full'&&r.readyCellIds.includes(cell)}",arg=[owner,cell],timeout=180000)
                else:
                    assert page.evaluate("id=>!window.wocDetailBenchmark.chunkRows().find(r=>r.id===id)?.resident",owner), 'Cold target already resident'
                before=page.evaluate("id=>({target:window.wocDetailBenchmark.chunkRows().find(r=>r.id===id),prefetch:window.wocPerformance.prefetch,requests:(window.wocPerformance.vectorRequests??[]).filter(r=>r.id===id).length,compiles:window.wocPerformance.compiles.filter(r=>r.id===id).length})",owner)
                page.screenshot(path=f'pan-{mode}-before.png')
                x0=width-80;x1=x0-dx*height/span
                assert 0<x1<x0<width,(x0,x1)
                y0=next((y for y in [height//2,height//3,2*height//3] if page.evaluate('q=>document.elementFromPoint(q[0],q[1])===document.querySelector("#map canvas")',[x0,y])),None)
                assert y0 is not None, 'Drag starts over UI instead of map'
                t=time.perf_counter()
                page.mouse.move(x0,y0)
                page.mouse.down()
                page.mouse.move(x1,y0,steps=12)
                page.mouse.up()
                page.wait_for_function("id=>window.wocDetailBenchmark.chunkRows().find(r=>r.id===id)?.selection==='visible'",arg=owner,timeout=30000)
                entered=page.evaluate("id=>window.wocDetailBenchmark.chunkRows().find(r=>r.id===id)",owner)
                page.wait_for_function("id=>window.wocDetailBenchmark.chunkRows().find(r=>r.id===id)?.resident==='full'",arg=owner,timeout=180000)
                body_ms=(time.perf_counter()-t)*1000
                page.wait_for_function("()=>{const s=window.wocDetailBenchmark.snapshot();return s.desired>0&&s.ready===s.desired}",timeout=180000)
                detail_ms=(time.perf_counter()-t)*1000
                after=page.evaluate("id=>({target:window.wocDetailBenchmark.chunkRows().find(r=>r.id===id),prefetch:window.wocPerformance.prefetch,requests:(window.wocPerformance.vectorRequests??[]).filter(r=>r.id===id).length,compiles:window.wocPerformance.compiles.filter(r=>r.id===id).length,focus:window.wocDetailBenchmark.snapshot().focus})",owner)
                assert abs(after['focus'][0]-start[0]-dx)<15,after
                if enabled:
                    assert before['target']['selection']=='prefetch' and entered['resident']=='full' and cell in entered['readyCellIds'], (before,entered)
                    assert before['requests']==after['requests'] and before['compiles']==after['compiles'],(before,after)
                    assert after['prefetch']['bodyHits']>before['prefetch']['bodyHits'],(before,after)
                assert not errors,errors
                assert page.locator('#minimap').get_attribute('data-debug-chunks')==str(len(index['chunks']))
                page.screenshot(path=f'pan-{mode}-after.png')
                report['runs'][mode]={'route':route,'before':before,'entered':entered,'after':after,'fullOwnerMs':body_ms,'visibleDetailsMs':detail_ms}
                print('PAN PREFETCH '+json.dumps({'mode':mode,'owner':owner,'fullOwnerMs':body_ms,'visibleDetailsMs':detail_ms,'newRequests':after['requests']-before['requests'],'newCompiles':after['compiles']-before['compiles']}),flush=True)
                out.write_text(json.dumps(report,indent=2))
            except Exception:
                print('PAN FAILURE '+json.dumps({'mode':mode,'errors':errors}),flush=True)
                try:page.screenshot(path=f'pan-{mode}-failure.png',timeout=10000)
                except Exception:pass
                raise
            finally:
                ctx.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
