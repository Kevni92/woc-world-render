"""Cold, RAM and persistent compiled geometry parity using real Chromium workers."""
import functools
import http.server
import json
import os
import re
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
module = re.search(r"import\('\./(src-[a-f0-9]{12})/demo\.js'\)", (root / 'index.html').read_text()).group(1)
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == f'/{root.name}/cache-probe.html':
            data = b'''<!doctype html><script type="importmap">{"imports":{"three":"./vendor/three/build/three.module.js","three/addons/":"./vendor/three/examples/jsm/","clipper-lib":"./vendor/clipper-lib/index.js"}}</script><title>Cache regression</title>'''
            self.send_response(200)
            self.send_header('Content-Type','text/html')
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
        page=browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/cache-probe.html')
        report=page.evaluate("""async module=>{
          const [{workerInput,workerTerrain},{ChunkWorkerPool},{transferList}]=await Promise.all(['chunk-worker-input.js','chunk-worker-pool.js','geometry-compiler.js'].map(x=>import('./'+module+'/'+x)));
          const json=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path);return r.json();};
          const index=await json('demo-data/index.json'),config=await json('render-config.json'),manifest=await json('demo-data/terrain/index.json'),coarseData=await json('demo-data/terrain/coarse.json');
          const tiles=await Promise.all(manifest.tiles.map(t=>json('demo-data/terrain/'+t.id+'.json'))),terrain=workerTerrain(manifest,coarseData,{scale:config.terrainScale,tiles});
          const sorted=index.chunks.filter(c=>c.featureCount>0).sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id)),id=sorted[Math.floor(sorted.length*.25)].id;
          const input=workerInput(await json('demo-data/'+id+'.json'),config,terrain,1,'coarse');
          const init={manifest,coarseData,cache:{namespace:'ci-cache-'+module,ramBytes:32*1024**2,diskBytes:64*1024**2}};
          const pool=()=>new ChunkWorkerPool({size:1,init});
          const digest=async payload=>{const bytes=transferList(payload),hashes=[];for(const b of bytes)hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).map(n=>n.toString(16).padStart(2,'0')).join(''));return JSON.stringify(hashes);};
          let a=pool();try{const cold=await a.submit(input),ram=await a.submit({...input,generation:2});a.dispose();a=pool();const disk=await a.submit({...input,generation:3});const next=await a.submit({...input,quality:'medium',generation:4});const hashes=await Promise.all([cold,ram,disk].map(r=>digest(r.payload)));return {id,status:[cold.cacheStatus,ram.cacheStatus,disk.cacheStatus,next.cacheStatus],compileMs:[cold.compileMs,ram.compileMs,disk.compileMs,next.compileMs],lookupMs:[cold.lookupMs,ram.lookupMs,disk.lookupMs,next.lookupMs],writeMs:cold.writeMs,parity:hashes.every(h=>h===hashes[0])};}finally{a.dispose();}
        }""",module)
        assert report['status']==['miss','ram','indexeddb','miss'],report
        assert report['compileMs'][1:3]==[0,0] and report['parity'],report
        print('PERF-011 CACHE '+json.dumps(report),flush=True)
        Path(sys.argv[2]).write_text(json.dumps(report,indent=2))
        browser.close()
finally:
    server.shutdown()
    server.server_close()
