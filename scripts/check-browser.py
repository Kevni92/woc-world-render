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
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None, args=['--no-sandbox'])
        page = browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/{root.name}/browser-probe.html')
        index = root / 'demo-data/index.json'
        real_id = json.loads(index.read_text(encoding='utf-8'))['chunks'][0]['id'] if index.exists() else None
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
        browser.close()
        print(f'Chromium: native Window.fetch loaded chunks via {module_dir}; real OSM: {bool(real_id)}')
finally:
    server.shutdown()
    server.server_close()
