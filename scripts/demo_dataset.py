#!/usr/bin/env python3
"""Prepare a commit-ready OSM snapshot locally; build chunks offline from it."""
import argparse
import datetime
import hashlib
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
GIT_LIMIT = 100 * 1024 * 1024


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def sha256(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def dataset_paths(region, root=ROOT):
    raw = region['snapshotPbf']
    if not isinstance(raw, str) or '\\' in raw:
        raise ValueError('snapshotPbf must be a POSIX-style repository-relative path')
    rel = PurePosixPath(raw)
    if rel.is_absolute() or '..' in rel.parts or rel.parts[:1] != ('datasets',) or not raw.endswith('.osm.pbf'):
        raise ValueError('snapshotPbf must be an .osm.pbf file below datasets/')
    pbf = (root / rel).resolve()
    if not pbf.is_relative_to((root / 'datasets').resolve()):
        raise ValueError('Snapshot path escapes datasets/')
    return pbf, pbf.with_suffix('.manifest.json')


def extract_bbox(region):
    coords = region['bboxWgs84']
    if not isinstance(coords, list) or len(coords) != 4 or any(type(v) not in (int,float) or not math.isfinite(v) for v in coords):
        raise ValueError('bboxWgs84 must contain four finite coordinates')
    west,south,east,north = coords
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise ValueError('Invalid bboxWgs84 order or range')
    halo = region.get('extractHaloDegrees', .035)
    if type(halo) not in (int,float) or not math.isfinite(halo) or not 0 <= halo <= .25:
        raise ValueError('extractHaloDegrees must be between 0 and 0.25')
    return [round(max(-180,west-halo),8),round(max(-90,south-halo),8),
            round(min(180,east+halo),8),round(min(90,north+halo),8)]


def validate_snapshot(region, pbf, manifest):
    if not pbf.is_file() or not manifest.is_file():
        raise ValueError(f'Missing committed dataset: {pbf.name} and {manifest.name}. Run python scripts/demo_dataset.py prepare locally, then commit both files.')
    meta = read_json(manifest)
    if (meta.get('version') != 1 or meta.get('bboxWgs84') != region['bboxWgs84']
            or meta.get('extractBboxWgs84') != extract_bbox(region)
            or meta.get('source') != region['source'] or meta.get('license') != region['license']
            or meta.get('attribution') != region['attribution']):
        raise ValueError('Snapshot manifest does not match demo-region.json; regenerate locally')
    if not re.fullmatch(r'[0-9a-f]{64}', str(meta.get('sourceSha256',''))):
        raise ValueError('Missing source SHA-256')
    size = pbf.stat().st_size
    if not 0 < size < GIT_LIMIT or size != meta.get('snapshotSizeBytes') or sha256(pbf) != meta.get('snapshotSha256'):
        raise ValueError('Snapshot size or SHA-256 mismatch (or Git file size limit exceeded)')
    return meta


def download_source(region, refresh):
    url = region['source']
    if not isinstance(url,str) or not url.startswith('https://'):
        raise ValueError('source must be an HTTPS URL')
    cache = ROOT / 'demo-source'
    cache.mkdir(exist_ok=True)
    target = cache / ('region-' + hashlib.sha256(url.encode()).hexdigest()[:16] + '.osm.pbf')
    if target.is_file() and not refresh:
        print(f'Reusing cached regional PBF: {target}', flush=True)
        return target
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        temp = Path(tmp) / 'download.osm.pbf'
        print(f'Downloading {url}', flush=True)
        request = urllib.request.Request(url, headers={'User-Agent':'WOC-RenderLab local snapshot generator/1.0'})
        with urllib.request.urlopen(request, timeout=60) as response, temp.open('wb') as out:
            shutil.copyfileobj(response, out, length=1024*1024)
        if not temp.stat().st_size:
            raise ValueError('Downloaded an empty PBF')
        os.replace(temp, target)
    return target


def generate_chunks(pbf, meta, output, chunk_size=None):
    subprocess.run([sys.executable, str(ROOT/'scripts/import_osm.py'), str(pbf),
                    '--region', str(ROOT/'demo-region.json'), '--output', str(output),
                    '--source-sha', meta['sourceSha256'], '--actual-source', meta['source']]
                    + (['--chunk-size',str(chunk_size)] if chunk_size is not None else []), check=True, cwd=ROOT)
    index = read_json(output/'index.json')
    from prepare_terrain import publish
    publish(read_json(ROOT/'demo-region.json'),index,output)
    index['snapshotSha256'] = meta['snapshotSha256']
    index['snapshotSizeBytes'] = meta['snapshotSizeBytes']
    write_json(output/'index.json', index)


def publish_chunks(output, dest=None):
    dest = dest or ROOT/'demo-data'
    dest.parent.mkdir(parents=True,exist_ok=True)
    if dest.exists():
        shutil.rmtree(dest)
    shutil.move(str(output),str(dest))


def prepare(region, source_pbf, refresh, osmium):
    pbf, manifest = dataset_paths(region)
    bbox = extract_bbox(region)
    if not shutil.which(osmium):
        raise ValueError('Osmium CLI not found. Install osmium-tool (Linux/WSL) or provide --osmium PATH.')
    source = source_pbf.resolve() if source_pbf else download_source(region,refresh)
    if not source.is_file() or source == pbf:
        raise ValueError('Provide the original regional PBF, not the output snapshot')
    pbf.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.prepare-',dir=ROOT/'datasets') as tmp:
        tmp = Path(tmp)
        excerpt = tmp/'excerpt.osm.pbf'
        print(f'Extracting {bbox}',flush=True)
        subprocess.run([osmium,'extract','--strategy','smart','--bbox',','.join(map(str,bbox)),str(source),'-o',str(excerpt)],check=True)
        subprocess.run([osmium,'check-refs',str(excerpt)],check=True)
        size = excerpt.stat().st_size
        if not 0 < size < GIT_LIMIT:
            raise ValueError(f'Excerpt is {size} bytes; reduce the region/halo below 100 MiB for normal Git')
        meta = {'version':1,'source':region['source'],'sourceSha256':sha256(source),
                'sourceAcquisition':'local-file' if source_pbf else 'configured-download-or-cache',
                'bboxWgs84':region['bboxWgs84'],'extractBboxWgs84':bbox,
                'snapshotSha256':sha256(excerpt),'snapshotSizeBytes':size,
                'license':region['license'],'attribution':region['attribution'],
                'preparedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
        temp_manifest = tmp/'snapshot.manifest.json'
        write_json(temp_manifest,meta)
        validate_snapshot(region,excerpt,temp_manifest)
        # Verify the actual importer before replacing the previous commit-ready dataset.
        generate_chunks(excerpt,meta,tmp/'chunks')
        os.replace(excerpt,pbf)
        os.replace(temp_manifest,manifest)
        publish_chunks(tmp/'chunks')
    print(f'Ready: {pbf.relative_to(ROOT)} ({size/1024/1024:.2f} MiB)',flush=True)
    print(f'Manifest: {manifest.relative_to(ROOT)}',flush=True)
    print(f'Commit: demo-region.json, {pbf.relative_to(ROOT)}, {manifest.relative_to(ROOT)}',flush=True)
    if size >= 50*1024*1024:
        print('Warning: GitHub recommends files smaller than 50 MiB.',file=sys.stderr)


def build(region, chunk_size=None):
    pbf,manifest = dataset_paths(region)
    meta = validate_snapshot(region,pbf,manifest)
    with tempfile.TemporaryDirectory(prefix='.demo-build-',dir=ROOT) as tmp:
        output = Path(tmp)/'chunks'
        generate_chunks(pbf,meta,output,chunk_size)
        publish_chunks(output, ROOT/'perf-data'/str(chunk_size) if chunk_size is not None else None)
    print(f'Offline import complete: {pbf.relative_to(ROOT)}',flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command',required=True)
    prep = sub.add_parser('prepare',help='Download/reuse regional PBF, extract and validate a commit-ready snapshot')
    source = prep.add_mutually_exclusive_group()
    source.add_argument('--source-pbf',type=Path,help='Reuse an existing regional PBF matching the configured source')
    source.add_argument('--refresh',action='store_true',help='Download a fresh regional PBF instead of reusing cache')
    prep.add_argument('--osmium',default='osmium',help='Osmium CLI executable')
    build_parser=sub.add_parser('build',help='Generate renderer chunks from the committed snapshot without OSM network access')
    build_parser.add_argument('--chunk-size',type=int,choices=(2000,1000,500,250),help='Experimental vector grid; publishes to perf-data/SIZE, not demo-data')
    args = parser.parse_args()
    try:
        region = read_json(ROOT/'demo-region.json')
        if args.command == 'prepare':
            prepare(region,args.source_pbf,args.refresh,args.osmium)
        else:
            build(region,args.chunk_size)
    except (OSError,ValueError,KeyError,subprocess.CalledProcessError) as exc:
        parser.exit(1,f'Dataset error: {exc}\n')


if __name__ == '__main__':
    main()
