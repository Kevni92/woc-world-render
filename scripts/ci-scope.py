"""Select only the relevant expensive regressions, conservatively.
The normal fast smoke, metadata, sample and unit tests always run.
"""
import re
def select_scope(paths):
    suites=set()
    for p in paths:
        if p.startswith(('.github/workflows/','.github/actions/','datasets/')) or p in ('demo-region.json','package.json','package-lock.json') or re.match(r'^scripts/(?:import_osm|prepare_terrain|demo_dataset|build|check|ci-|requirements)',p):
            return 'full'
        if p=='render-config.json':
            suites.update(('geometry','browser','lod'))
        elif p=='index.html':
            suites.update(('browser','recovery'))
        elif re.match(r'^src/(?:compiled-chunk|geometry-compiler|building-detail-compiler|geometry\.js|classifier|terrain|coarse-|chunk-index|parent-coverage|world-renderer|chunk-mount|roof-|building-layout|road-|bridge-|transit-|business-|yard-|forest-)',p):
            suites.update(('geometry','browser','lod'))
            if p.startswith(('src/geometry-compiler','src/building-detail-compiler','src/compiled-chunk','src/chunk-mount','src/world-renderer')):
                suites.update(('workers','detail'))
        elif re.match(r'^src/(?:chunk-worker|json-worker|compiled-cache|chunk-source)',p):
            suites.update(('browser','workers','cache','recovery'))
        elif re.match(r'^src/(?:chunk-streaming|viewport-priority|geometry-lod|demo)',p):
            suites.update(('browser','lod','residency','detail'))
        elif p.startswith('src/visual-settings'):
            suites.add('browser')
    return ','.join(sorted(suites)) if suites else 'fast'
if __name__=='__main__':
    import sys
    print(select_scope([p for p in sys.stdin.read().splitlines() if p]))
