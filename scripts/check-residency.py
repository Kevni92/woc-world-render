"""Matched cold-start/pan/zoom/reload route; baseline works with PERF-002."""
import argparse,functools,http.server,json,os,threading,statistics
from pathlib import Path
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('root');parser.add_argument('--baseline',action='store_true');parser.add_argument('--output',required=True,type=Path)
args=parser.parse_args();root=Path(args.root).resolve()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':900,'height':600},device_scale_factor=1)
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/',wait_until='domcontentloaded',timeout=60000)
        page.wait_for_function('window.wocPerformance?.initialSettledMs',timeout=240000)
        samples=[]
        def sample(label):
            page.wait_for_timeout(600)
            page.wait_for_function("window.wocPerformance.streaming.settled && window.wocPerformance.streaming.active === 0",timeout=240000)
            page.wait_for_timeout(500)
            v=page.evaluate("""() => ({streaming:wocPerformance.streaming,residency:window.wocResidency?.snapshot(),frames:wocPerformance.frames.slice(-8)})""")
            assert v['streaming']['failed']==0,v
            if not args.baseline:
                s=v['residency'];r=s['renderer'];st=s['streaming']
                assert not st['overBudget'],st
                assert r['resident']==st['ready'] and r['owners']==s['owners'] and r['resident']==s['sceneChunks'],s
                assert r['visible']<=r['resident'],s
            samples.append({'label':label,**v})
        sample('initial')
        mini=page.locator('#minimap');rect=mini.bounding_box()
        for i in range(2):
            for x,y in ((.22,.30),(.78,.70)):
                mini.click(position={'x':rect['width']*x,'y':rect['height']*y})
                sample(f'pan-{i}-{x}')
            page.locator('#station-focus').click()
            page.wait_for_function("parseInt(document.getElementById('zoom').textContent)<300",timeout=60000)
            sample(f'station-{i}')
            page.locator('#overview').click()
            page.wait_for_function("(window.wocPerformance.streaming.visibleDesired ?? window.wocPerformance.streaming.desired) === 0 && parseInt(document.getElementById('zoom').textContent)>4000",timeout=90000)
            sample(f'overview-{i}')
            if args.baseline:
                assert samples[-1]['streaming']['ready']==0
            else:
                coverage=page.evaluate('window.wocPerformance.parentCoverage')
                if coverage:
                    assert coverage['coveredChildren']==0 and coverage['parents']>0,coverage
                    assert samples[-1]['residency']['renderer']['resident']<=128
                else:
                    assert samples[-1]['streaming']['ready']==0
            page.locator('#detail').click()
            page.wait_for_function("parseInt(document.getElementById('zoom').textContent)<350",timeout=90000)
            sample(f'reload-{i}')
        if not args.baseline:
            assert any(s['residency']['renderer']['culled']>0 for s in samples)
            assert samples[-1]['residency']['streaming']['resident']<=128
            before=page.evaluate('window.wocResidency.snapshot()')
            assert before['owners']>0
            assert any(f.get('shadowCalls',0)>0 for s in samples for f in s['frames']) or all('shadowCalls' in f for s in samples for f in s['frames'])
            await_result=page.evaluate("async () => {await window.wocResidency.dispose();return window.wocResidency.snapshot();}")
            assert await_result['disposed'] and await_result['streaming']['active']==0 and await_result['tileJobs']==0
            assert await_result['streaming']['estimatedCpuBytes']==0 and await_result['streaming']['estimatedGpuBytes']==0
            assert await_result['renderer']['resident']==0 and await_result['renderer']['markerCache']==0 and await_result['owners']==0 and await_result['terrainTiles']==0 and await_result['sceneChunks']==0,await_result
        assert not errors,errors
        args.output.write_text(json.dumps(samples,indent=2))
        browser.close()
finally:
    server.shutdown();server.server_close()
