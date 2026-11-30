"""Offline comparison of feature identity, provenance, bytes and Node compile reports."""
import argparse, hashlib, json
from pathlib import Path

def read(path):
    return json.loads(path.read_text(encoding='utf-8'))

def inspect(root):
    index=read(root/'index.json')
    owned={}
    contexts=[]
    for meta in index['chunks']:
        path=root/(meta['id']+'.json')
        raw=path.read_bytes()
        chunk=json.loads(raw)
        assert len(raw)==meta['sizeBytes'] and chunk['frameId']==index['frameId']
        assert len(chunk['features'])==meta['featureCount'] and len(chunk['context'])==meta['contextCount']
        def digest(f):
            return hashlib.sha256(json.dumps(f,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
        local=set()
        for f in chunk['features']:
            assert f['id'] not in owned, f['id']
            owned[f['id']]=digest(f)
            local.add(f['id'])
        seen=set()
        for f in chunk['context']:
            assert f['id'] not in local and f['id'] not in seen
            seen.add(f['id'])
            contexts.append((f['id'],digest(f)))
    for fid,d in contexts:
        assert owned[fid]==d, fid
    assert {p.stem for p in root.glob('c_*.json')}=={m['id'] for m in index['chunks']}
    provenance={k:index[k] for k in ('frameId','projection','originEastingNorthing','bboxWgs84','snapshotSha256','sourceSha256','source','license','attribution','terrain','counts','geometryWarnings')}
    return owned,provenance

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('perf-data'))
    args=parser.parse_args()
    baseline=None
    rows=[]
    for size in (2000,1000,500):
        root=args.root/str(size)
        identity=inspect(root)
        if baseline is None:baseline=identity
        assert identity==baseline, f'Feature/provenance mismatch for {size}'
        r=read(args.root/f'{size}.json')
        assert r['chunkSizeM']==size and r['features']==len(identity[0])
        rows.append(f"| {size} | {r['chunks']} | {r['features']} | {r['contextFeatures']} | {r['contextDuplicationFactor']:.2f} | {r['maxContext']} | {r['bytes']} | {r['compile']['sum']:.0f} | {r['compile']['p50']:.0f} | {r['compile']['p95']:.0f} | {r['maxChunk']['id']} / {r['compile']['max']:.0f} | {r['nodePeakSampledRssBytes']/1048576:.0f} |")
    table='| Grid m | Chunks | Owned | Context copies | Duplication | Max context | Vector bytes | Compile sum ms | p50 ms | p95 ms | Max chunk / ms | Sampled Node RSS MiB |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n'+'\n'.join(rows)+'\n'
    (args.root/'comparison.md').write_text(table,encoding='utf-8')
    print(table)

if __name__=='__main__':main()
