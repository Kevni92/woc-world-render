"""Reuse the actual Pages verification against a static build under a subpath."""
import argparse, functools, http.server, re, subprocess, sys, threading
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('root',nargs='?',default='dist')
p.add_argument('--recovery',action='store_true')
p.add_argument('--negative',action='store_true')
args=p.parse_args()
root=Path(args.root).resolve()
revision=re.search(r'Build ([a-f0-9]{12})',(root/'index.html').read_text()).group(1)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root.parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    command=[sys.executable,str(Path(__file__).with_name('check-public-pages.py')),f'http://127.0.0.1:{server.server_port}/{root.name}/',revision]
    if args.recovery: command+=['--inject-module-failure']
    elif args.negative: command+=['--block-entry','--failure-screenshot','smoke-negative-expected.png']
    else: command+=['--interactive']
    if args.negative:
        result=subprocess.run(command,capture_output=True,text=True,timeout=120)
        print(result.stdout,result.stderr,flush=True)
        assert result.returncode!=0 and 'Renderer konnte nicht starten' in result.stderr, 'Smoke test did not detect the broken entry'
        print('Negative browser control passed',flush=True)
    else: subprocess.run(command,check=True)
finally:
    server.shutdown();server.server_close()
