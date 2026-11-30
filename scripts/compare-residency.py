import json,sys,statistics
from pathlib import Path
a,b=(json.loads(Path(p).read_text()) for p in sys.argv[1:])
assert [s['label'] for s in a]==[s['label'] for s in b]
def med(s,k):
    values=[f[k] for f in s['frames'] if f.get(k) is not None]
    return round(statistics.median(values),2) if values else 'n/a'
print('| View | Resident 002 / 003 | Visible 003 | Shadow-only 003 | GPU estimate MiB 003 | Calls 002 / 003 | Main / shadow calls 003 | Triangles 002 / 003 | Frame interval ms 002 / 003 |')
print('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
for x,y in zip(a,b):
    s=y['residency']['renderer'];t=y['residency']['streaming']
    print(f"| {x['label']} | {x['streaming']['ready']} / {y['streaming']['ready']} | {s['visible']} | {s['shadowOnly']} | {t['estimatedGpuBytes']/1048576:.1f} | {med(x,'calls')} / {med(y,'calls')} | {med(y,'mainCalls')} / {med(y,'shadowCalls')} | {med(x,'triangles')} / {med(y,'triangles')} | {med(x,'intervalMs')} / {med(y,'intervalMs')} |")
print('\nChromium SwiftShader 900×600, same PBF and route; all-pass renderer counters, not actual GPU memory or mobile measurements.')
