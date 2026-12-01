"""Compare two actual production profiles in Chromium; no alternate renderer."""
import functools
import http.server
import json
import os
import statistics
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2])
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'renderer':'Chromium SwiftShader','viewport':[900,600],'deviceScaleFactor':2,'profiles':{}}
def p95(values):
    return sorted(values)[max(0,(95*len(values)+99)//100-1)]
def settled(page):
    page.wait_for_function("""()=>{const p=window.wocPerformance;return p?.initialSettledMs&&p.streaming.settled&&p.streaming.active===0&&p.buildingDetail.active===0}""",timeout=180000)
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for profile in ('high','mobile'):
            ctx=browser.new_context(viewport={'width':900,'height':600},device_scale_factor=2,has_touch=profile=='mobile')
            ctx.add_init_script(f"if(!localStorage.getItem('woc-world-render.quality.v1'))localStorage.setItem('woc-world-render.quality.v1','{profile}')")
            page=ctx.new_page()
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' and 'THREE.WebGLProgram' in m.text else None)
            try:
                url=f'http://127.0.0.1:{server.server_port}/{root.name}/?benchmark=1&cache=0'
                page.goto(url,wait_until='domcontentloaded',timeout=60000)
                settled(page)
                assert page.locator('#quality-profile').input_value()==profile
                page.locator('#clouds').uncheck()
                page.mouse.move(0,0)
                page.wait_for_function('window.wocPerformance.renderLoop.idleStops>0',timeout=60000)
                page.wait_for_timeout(500)
                before=page.evaluate('({...window.wocPerformance.renderLoop})')
                page.wait_for_timeout(1000)
                after=page.evaluate('({...window.wocPerformance.renderLoop})')
                assert before['rendered']==after['rendered'] and before['frames']==after['frames'],(before,after)
                focus=page.evaluate('window.wocDetailBenchmark.snapshot().focus')
                page.evaluate("q=>window.wocDetailBenchmark.view(250,q[0],q[1],40)",focus)
                settled(page)
                page.wait_for_function('window.wocPerformance.buildingDetail.ready===window.wocPerformance.buildingDetail.desired',timeout=180000)
                page.wait_for_timeout(300)
                # Do not overwrite camera poses that have not actually rendered.
                # SwiftShader can take much longer than a fixed 100 ms input tick.
                # Both profiles must render all 16 identical positions; retain
                # elapsed time and measured intervals, including slow frames.
                route=page.evaluate("""async q=>{
                    const p=window.wocPerformance, frames=[], start=performance.now();
                    for(let i=0;i<16;i++){
                        const x=q[0]+Math.sin(i/15*Math.PI*2)*30,z=q[1],before=p.renderLoop.rendered;
                        window.wocDetailBenchmark.view(250,x,z,40);
                        const deadline=performance.now()+30000;
                        const sample=await new Promise((resolve,reject)=>{
                            function check(){
                                const f=p.frames.at(-1);
                                if(p.renderLoop.rendered>before&&f?.spanM===250&&Math.abs(f.focus[0]-x)<.001&&Math.abs(f.focus[1]-z)<.001){
                                    resolve({...f,observedMs:performance.now()});return;
                                }
                                if(performance.now()>deadline){reject(Error('Camera pose not rendered: '+i));return;}
                                requestAnimationFrame(check);
                            }
                            requestAnimationFrame(check);
                        });
                        frames.push(sample);
                    }
                    return {frames,elapsedMs:performance.now()-start};
                }""",focus)
                frames=route['frames']
                assert len(frames)==16,frames
                interval=[f['intervalMs'] for f in frames[1:] if f['intervalMs'] is not None]
                pose_intervals=[b['observedMs']-a['observedMs'] for a,b in zip(frames,frames[1:])]
                submit=[f['submitMs'] for f in frames]
                effects=page.evaluate('window.wocPerformance.graphicsEffects')
                assert effects['bloom']==(profile=='high') and effects['shadows']==(profile=='high'),effects
                row={'idleFrames':after['frames']-before['frames'],'idleRenders':after['rendered']-before['rendered'],'samples':len(frames),'routeElapsedMs':route['elapsedMs'],'poseIntervalP50Ms':statistics.median(pose_intervals),'poseIntervalP95Ms':p95(pose_intervals),'frameIntervalP50Ms':statistics.median(interval),'frameIntervalP95Ms':p95(interval),'submitP50Ms':statistics.median(submit),'submitP95Ms':p95(submit),'drawCallsP50':statistics.median(f['calls'] for f in frames),'drawCallsP95':p95([f['calls'] for f in frames]),'maxShadowCalls':max(f['shadowCalls'] for f in frames),'effects':effects,'pixels':effects['pixelWidth']*effects['pixelHeight']}
                # Synthetic visibility event exercises the same production handler
                # independently of headless browser tab-throttling heuristics.
                page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
                hidden=page.evaluate('window.wocPerformance.renderLoop.frames')
                page.wait_for_timeout(500)
                assert page.evaluate('window.wocPerformance.renderLoop.frames')==hidden
                page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
                page.wait_for_function(f'window.wocPerformance.renderLoop.frames>{hidden}')
                page.locator('#day').click()
                page.wait_for_function('!window.wocPerformance.graphicsEffects.bloom')
                page.locator('#night').click()
                page.wait_for_function(f"window.wocPerformance.graphicsEffects.bloom==={'true' if profile=='high' else 'false'}")
                page.set_viewport_size({'width':800,'height':650})
                page.wait_for_function(f"window.wocPerformance.graphicsEffects.pixelWidth==={1200 if profile=='high' else 800}")
                if profile=='mobile':
                    page.touchscreen.tap(420,310)
                page.screenshot(path=f'quality-{profile}.png')
                page.locator('#quality-profile').select_option('balanced')
                page.wait_for_function("window.wocPerformance.quality.mode==='balanced'")
                assert page.evaluate("localStorage.getItem('woc-world-render.quality.v1')")=='balanced'
                page.reload(wait_until='domcontentloaded')
                settled(page)
                assert page.locator('#quality-profile').input_value()=='balanced'
                assert not errors,errors
                report['profiles'][profile]=row
                print('PERF-007 PROFILE '+json.dumps({'profile':profile,**row}),flush=True)
            except Exception:
                print('PERF-007 FAILURE '+json.dumps({'profile':profile,'errors':errors}),flush=True)
                try:page.screenshot(path=f'quality-{profile}-failure.png',timeout=10000)
                except Exception:pass
                raise
            finally:
                ctx.close()
        browser.close()
        high,mobile=report['profiles']['high'],report['profiles']['mobile']
        assert mobile['pixels']<high['pixels'] and mobile['maxShadowCalls']==0
        report['comparison']={'pixelReductionPct':100*(1-mobile['pixels']/high['pixels']),'drawCallChangePct':100*(mobile['drawCallsP50']/high['drawCallsP50']-1),'submitChangePct':100*(mobile['submitP50Ms']/high['submitP50Ms']-1),'routeElapsedChangePct':100*(mobile['routeElapsedMs']/high['routeElapsedMs']-1)}
        out.write_text(json.dumps(report,indent=2))
        print('PERF-007 COMPARISON '+json.dumps(report['comparison']),flush=True)
finally:
    server.shutdown()
    server.server_close()
