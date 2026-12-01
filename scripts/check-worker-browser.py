"""Real Chromium worker transfer parity and matched 0/1/2/4-worker runs."""
import functools
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
report = Path(sys.argv[2])
module = re.search(r"import\('\./(src-[a-f0-9]{12})/demo\.js'\)", (root / 'index.html').read_text()).group(1)
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == f'/{root.name}/worker-benchmark.html':
            data = b'''<!doctype html><script type="importmap">{"imports":{"three":"./vendor/three/build/three.module.js","three/addons/":"./vendor/three/examples/jsm/","clipper-lib":"./vendor/clipper-lib/index.js"}}</script><title>Worker benchmark</title>'''
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=str(root.parent)))
threading.Thread(target=server.serve_forever, daemon=True).start()

def rss():
    # Aggregate descendant RSS (shared mappings counted per process, not PSS).
    rows = subprocess.check_output(['ps','-eo','pid=,ppid=,rss='], text=True).splitlines()
    children = {}
    for row in rows:
        pid, parent, kb = map(int, row.split())
        children.setdefault(parent, []).append((pid,kb))
    def total(pid):
        return sum(kb + total(child) for child,kb in children.get(pid,[]))
    return total(os.getpid()) * 1024

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None, args=['--no-sandbox','--enable-precise-memory-info'])
        results = []
        trace = []
        for count in (0,1,2,4):
            page = browser.new_page()
            worker_urls = []
            page.on('worker', lambda worker: worker_urls.append(worker.url))
            page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/worker-benchmark.html')
            page.evaluate("""async module => {
              const [{compileChunk,transferList},{workerInput,workerTerrain},{ChunkWorkerPool}] = await Promise.all(['geometry-compiler.js','chunk-worker-input.js','chunk-worker-pool.js'].map(x=>import('./'+module+'/'+x)));
              const json=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path);return r.json();};
              const index=await json('demo-data/index.json'),config=await json('render-config.json');
              const manifest=index.terrain?await json('demo-data/terrain/index.json'):null,coarseData=manifest?await json('demo-data/terrain/coarse.json'):null;
              const tiles=manifest?await Promise.all(manifest.tiles.map(t=>json('demo-data/terrain/'+t.id+'.json'))):[];
              const terrain=workerTerrain(manifest,coarseData,{scale:config.theme.terrainScale??config.terrainScale??.5,tiles});
              const sorted=index.chunks.filter(c=>c.featureCount>0).sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id));
              const selected=[...new Set([.45,.55,.65,.75,.85,.95,1].map(q=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))].id))];
              const inputs=await Promise.all(selected.map(async(id,i)=>workerInput(await json('demo-data/'+id+'.json'),config,terrain,i+1)));
              window.bench={compileChunk,transferList,workerTerrain,ChunkWorkerPool,inputs,manifest,coarseData};
            }""", module)
            stop = threading.Event()
            peaks = [rss()]
            def sample():
                while not stop.wait(.15):
                    peaks.append(rss())
            sampler = threading.Thread(target=sample, daemon=True)
            sampler.start()
            try:
                result = page.evaluate("""async count=>{
                  const {compileChunk,transferList,workerTerrain,ChunkWorkerPool,inputs,manifest,coarseData}=window.bench;
                  const pool=count?new ChunkWorkerPool({size:count,maxQueue:inputs.length,init:{manifest,coarseData}}):null;
                  const runSync=input=>compileChunk(input.chunk,input.config,{terrain:workerTerrain(manifest,coarseData,input)});
                  // Deterministic complete payload digest (typed array bytes included).
                  function digest(p){let h=2166136261;const add=x=>{h=Math.imul(h^x,16777619);};const visit=v=>{if(ArrayBuffer.isView(v)){for(const b of new Uint8Array(v.buffer,v.byteOffset,v.byteLength))add(b);}else if(v&&typeof v==='object'){for(const k of Object.keys(v)){visit(k);visit(v[k]);}}else for(const c of String(v))add(c.charCodeAt(0));};visit(p);return h>>>0;}
                  const longTasks=[],lags=[],events=[],start=performance.now();let firstInteractiveMs=null,frames=0,raf=0,peakHeap=0,active=true,last=start;
                  const observer=new PerformanceObserver(list=>{for(const t of list.getEntries())longTasks.push(t.duration);});observer.observe({type:'longtask',buffered:false});
                  function frame(now){if(!active)return;frames++;if(firstInteractiveMs===null)firstInteractiveMs=performance.now()-start;raf=requestAnimationFrame(frame);}raf=requestAnimationFrame(frame);
                  const timer=setInterval(()=>{const now=performance.now();lags.push(Math.max(0,now-last-10));last=now;peakHeap=Math.max(peakHeap,performance.memory?.usedJSHeapSize??0);},10);
                  const output=[];
                  try{
                    if(pool)await Promise.all(inputs.map(async input=>{const t=performance.now();const r=await pool.submit(input);events.push({id:input.chunkId,startMs:t-start,endMs:performance.now()-start,compileMs:r.compileMs,worker:r.worker});output.push(r.payload);}));
                    else for(const input of inputs){await new Promise(r=>requestAnimationFrame(r));const t=performance.now();const payload=runSync(input);events.push({id:input.chunkId,startMs:t-start,endMs:performance.now()-start,compileMs:performance.now()-t,worker:false});output.push(payload);}
                    const makespanMs=performance.now()-start,framesDuringCompile=frames;
                    await new Promise(r=>setTimeout(r,30));
                    for(const t of observer.takeRecords())longTasks.push(t.duration);
                    active=false;cancelAnimationFrame(raf);clearInterval(timer);observer.disconnect();
                    const p95=a=>a.length?[...a].sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1]:0;
                    const payloads=output.map(p=>({id:p.chunkId,digest:digest(p),bytes:transferList(p).reduce((n,b)=>n+b.byteLength,0)})).sort((a,b)=>a.id.localeCompare(b.id));
                    return {count,makespanMs,firstInteractiveMs,framesDuringCompile,p95LongTaskMs:p95(longTasks),longTaskTotalMs:longTasks.reduce((a,b)=>a+b,0),p95TimerLagMs:p95(lags),peakMainHeapBytes:peakHeap,payloads,events,pool:pool?.stats()??null,crossOriginIsolated};
                  }finally{active=false;cancelAnimationFrame(raf);clearInterval(timer);observer.disconnect();pool?.dispose();}
                }""", count)
            finally:
                stop.set()
                sampler.join()
            result['peakProcessTreeRssBytes'] = max(peaks)
            result['workerUrls'] = worker_urls
            if count:
                assert worker_urls and result['pool']['completed'] == len(result['payloads'])
                assert result['framesDuringCompile'] > 0, result
                assert result['pool']['peakActive'] <= count
                assert result['payloads'] == results[0]['payloads'], 'Worker/sync geometry differs'
            assert result['firstInteractiveMs'] is not None and result['firstInteractiveMs'] >= 0
            assert not result['crossOriginIsolated']
            results.append(result)
            trace.extend(dict(event, workers=count) for event in result['events'])
            print('PERF-005 '+json.dumps({k:v for k,v in result.items() if k not in ('payloads','events')}),flush=True)
            page.close()
        browser.close()
        report.write_text(json.dumps(results,indent=2))
        report.with_name('worker-trace.json').write_text(json.dumps(trace,indent=2))
finally:
    server.shutdown()
    server.server_close()
