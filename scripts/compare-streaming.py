import json,sys,statistics
from pathlib import Path
a,b=(json.loads(Path(p).read_text()) for p in sys.argv[1:])
x,y=a['startup'],b['startup']
def total(d,k):return sum(i.get(k,0) for i in d.get('downloads',[]))
rows=[
 ('First actual map ms',round(x['firstMapMs']),round(y['firstMapMs'])),
 ('Interactive map ms',round(x['readyMs']),round(y['readyMs'])),
 ('Initial settled ms',round(x['readyMs']),round(y['initialSettledMs'])),
 ('Initial vector chunks',len({d['id'] for d in x['downloads']}),len(y['initialRequestedChunks'])),
 ('Initial vector bytes',total(x,'bytes'),y['initialVectorBytes']),
 ('Fine terrain tiles requested',64,y['initialTerrainTiles']),
 ('Compact overview/catalog/terrain metadata bytes','n/a',sum(d['bytes'] for d in y.get('assets',[]) if not d['path'].startswith('terrain/t_'))),
 ('Initial terrain downloaded bytes','n/a',sum(d['bytes'] for d in y.get('assets',[]) if d['path'].startswith('terrain/t_'))),
 ('Geometry buffer estimate bytes at first ready',x['geometryBufferBytesEstimate'],y['geometryBufferBytesEstimate']),
 ('Geometry buffer estimate bytes at initial settlement',x['geometryBufferBytesEstimate'],y['initialGeometryBufferBytesEstimate']),
]
for label,key in [('p50 compile ms','p50'),('p95 compile ms','p95'),('Max compile ms','max')]:
    rows.append((label,round(x['compileSummary'][key]),round(y['compileSummary'][key])))
for i,label in enumerate(('initial','minimap-pan','station')):
    for k in ('intervalMs','calls','triangles','geometries','textures'):
        def med(d):
            v=[f[k] for f in d['cameraRoute'][i]['frames'] if f.get(k) is not None]
            return round(statistics.median(v),2) if v else 'n/a'
        rows.append((label+' median '+k,med(a),med(b)))
print('| Metric | 2000 m full | 1000 m streaming |\n|---|---:|---:|')
for label,v,w in rows:print(f'| {label} | {v} | {w} |')
print('\nChromium SwiftShader, 900×600; not mobile hardware. Full startup collects all 36 chunks; streamed readiness is first mounted/rendered chunk, settlement separate. GPU bytes are estimates.')
