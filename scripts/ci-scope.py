"""Conservative, explicit scope selection for CI; no historic branch-name rules."""
import re
def select_scope(paths):
    critical=any(p.startswith(('datasets/','.github/workflows/','.github/actions/')) or p in ('demo-region.json','render-config.json','package.json','package-lock.json','index.html') or re.match(r'^scripts/(?:import_osm|prepare_terrain|demo_dataset|build|check|ci-|requirements)',p) or re.match(r'^src/(?:geometry|compiled-|chunk-|world-renderer|classifier|terrain|coarse-|parent-coverage|viewport-priority|demo|json-worker|building-detail-compiler|roof-|building-layout|road-|bridge-|transit-|business-|visual-settings)',p) for p in paths)
    return 'full' if critical else 'fast'
if __name__=='__main__':
    import sys
    print(select_scope([p for p in sys.stdin.read().splitlines() if p]))
