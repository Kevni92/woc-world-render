"""Local-only Copernicus GLO-30 acquisition, metric resampling and tile packaging."""
import argparse
import hashlib
import gzip
import json
import math
from pathlib import Path
import tempfile
import urllib.request
from urllib.parse import urlparse
import numpy as np
from pyproj import Transformer

ROOT=Path(__file__).resolve().parents[1]
BUCKET='https://copernicus-dem-30m.s3.amazonaws.com'
ATTRIBUTION="produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved"


def frame(region):
    w,s,e,n=region['bboxWgs84']
    p=Transformer.from_crs('EPSG:4326',region['projection'],always_xy=True)
    ox,oy=p.transform((w+e)/2,(s+n)/2)
    corners=[p.transform(x,y) for x in (w,e) for y in (s,n)]
    bounds=[min(x for x,y in corners)-ox,oy-max(y for x,y in corners),max(x for x,y in corners)-ox,oy-min(y for x,y in corners)]
    return ox,oy,bounds,f"{region['projection']}:{ox:.3f}:{oy:.3f}"


def tile_url(lat,lon):
    name=f'Copernicus_DSM_COG_10_{"N" if lat>=0 else "S"}{abs(lat):02d}_00_{"E" if lon>=0 else "W"}{abs(lon):03d}_00_DEM'
    return f'{BUCKET}/{name}/{name}.tif'


def grid(region):
    ox,oy,bounds,frame_id=frame(region)
    cfg=region['terrain'];step=cfg['stepM'];size=cfg.get('tileSizeM',region['chunkSizeM']);halo=cfg.get('haloM',2000)
    if type(step) is not int or step<25 or step>200 or size%step or not 0<=halo<=10000:
        raise ValueError('Terrain step must divide chunk size; invalid halo')
    ix0,iz0=math.floor((bounds[0]-halo)/size),math.floor((bounds[1]-halo)/size)
    ix1,iz1=math.ceil((bounds[2]+halo)/size),math.ceil((bounds[3]+halo)/size)
    n=size//step;w=(ix1-ix0)*n+1;h=(iz1-iz0)*n+1
    if w*h>2_000_000:raise ValueError('Demo terrain exceeds sample budget')
    return ox,oy,frame_id,step,n,ix0,iz0,ix1,iz1,w,h


def prepare(region,refresh=False,local_tif=None):
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import reproject,Resampling
    ox,oy,frame_id,step,n,ix0,iz0,ix1,iz1,w,h=grid(region)
    size=step*n
    left=ox+ix0*size;top=oy-iz0*size
    # Pixel centres coincide exactly with shared metric lattice nodes.
    transform=from_origin(left-step/2,top+step/2,step,step)
    inv=Transformer.from_crs(region['projection'],'EPSG:4326',always_xy=True)
    pts=[inv.transform(x,y) for x in (left-step,ox+ix1*size+step) for y in (top+step,oy-iz1*size-step)]
    west,south,east,north=min(x for x,y in pts),min(y for x,y in pts),max(x for x,y in pts),max(y for x,y in pts)
    urls=[tile_url(lat,lon) for lat in range(math.floor(south),math.floor(north)+1) for lon in range(math.floor(west),math.floor(east)+1)]
    cache=ROOT/'demo-source/terrain';cache.mkdir(parents=True,exist_ok=True)
    sources=[];dest=np.full((h,w),np.nan,dtype='float32')
    inputs=[(str(local_tif),local_tif)] if local_tif else [(url,cache/Path(urlparse(url).path).name) for url in urls]
    for url,path in inputs:
        if not local_tif and (refresh or not path.is_file()):
            print('Downloading',url,flush=True)
            with tempfile.NamedTemporaryFile(dir=cache,delete=False) as tmp:
                name=Path(tmp.name)
            try:
                with urllib.request.urlopen(url,timeout=60) as response,name.open('wb') as out:
                    import shutil
                    shutil.copyfileobj(response,out,1024*1024)
                name.replace(path)
            finally:name.unlink(missing_ok=True)
        with rasterio.open(path) as src:
            data=np.full_like(dest,np.nan)
            reproject(rasterio.band(src,1),data,src_transform=src.transform,src_crs=src.crs,src_nodata=src.nodata,dst_transform=transform,dst_crs=region['projection'],dst_nodata=np.nan,resampling=Resampling.bilinear)
            valid=np.isfinite(data);dest[valid]=data[valid]
        with path.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
        sources.append({'url':url if not local_tif else 'local Copernicus GeoTIFF','sha256':sha})
    if not np.isfinite(dest).all():raise ValueError('DEM has missing coverage; no synthetic heights generated')
    # One 3x3 binomial smoothing pass to suppress DSM canopy/building spikes.
    p=np.pad(dest,1,mode='edge');smooth=sum(p[i:i+h,j:j+w]*a*b for i,a in enumerate((1,2,1)) for j,b in enumerate((1,2,1)))/16
    values=np.rint(smooth*10).astype(np.int32)
    tiles=[]
    for iz in range(iz0,iz1):
        for ix in range(ix0,ix1):
            x=(ix-ix0)*n;z=(iz-iz0)*n
            tiles.append({'version':1,'frameId':frame_id,'id':f't_{ix}_{iz}','ix':ix,'iz':iz,'samplesDm':values[z:z+n+1,x:x+n+1].ravel().tolist()})
    result={'version':1,'frameId':frame_id,'projection':region['projection'],'bboxWgs84':region['bboxWgs84'],'stepM':step,'cellsPerTile':n,'referenceM':0,'verticalDatum':'EGM2008','source':'Copernicus GLO-30 public DSM','attribution':ATTRIBUTION,'sources':sources,'minM':float(values.min())/10,'maxM':float(values.max())/10,'tiles':tiles}
    out=ROOT/region['terrain']['snapshot'];out.parent.mkdir(parents=True,exist_ok=True)
    tmp=out.with_suffix('.tmp');payload=(json.dumps(result,separators=(',',':'))+'\n').encode('utf-8');tmp.write_bytes(gzip.compress(payload,mtime=0) if out.suffix=='.gz' else payload);tmp.replace(out)
    print(f'{out}: {len(tiles)} tiles, {values.min()/10:.1f}–{values.max()/10:.1f} m, {out.stat().st_size} bytes',flush=True)


def publish(region,index,output):
    """No network or rasterio here; offline build only unpacks verified tile data."""
    cfg=region.get('terrain')
    if not cfg:return False
    source=ROOT/cfg['snapshot']
    if not source.is_file():raise ValueError(f'Configured terrain snapshot missing: {source}; prepare locally or remove terrain configuration')
    raw=source.read_bytes();data=json.loads(gzip.decompress(raw) if source.suffix=='.gz' else raw)
    ox,oy,frame_id,step,n,ix0,iz0,ix1,iz1,w,h=grid(region)
    if data['version']!=1 or data['frameId']!=index['frameId'] or data['frameId']!=frame_id or data['bboxWgs84']!=region['bboxWgs84'] or data['stepM']!=step or data['cellsPerTile']!=n:raise ValueError('Terrain snapshot does not match OSM frame')
    expected={(x,z) for z in range(iz0,iz1) for x in range(ix0,ix1)};seen=set();samples={}
    for t in data['tiles']:
        x,z=t['ix'],t['iz'];key=(x,z)
        if key not in expected or key in seen or t['id']!=f't_{x}_{z}' or t['frameId']!=frame_id or t['version']!=1 or len(t['samplesDm'])!=(n+1)**2:raise ValueError('Invalid terrain tile')
        seen.add(key)
        for j in range(n+1):
            for i in range(n+1):
                k=(x*n+i,z*n+j);v=t['samplesDm'][j*(n+1)+i]
                if type(v) is not int or not -12000<=v<=100000 or k in samples and samples[k]!=v:raise ValueError('Invalid elevation/seam')
                samples[k]=v
    if seen!=expected:raise ValueError('Missing terrain tiles')
    folder=output/'terrain';folder.mkdir(parents=True,exist_ok=True)
    manifest={k:v for k,v in data.items() if k!='tiles'}
    manifest['tiles']=[{k:t[k] for k in ('id','ix','iz')} for t in data['tiles']]
    manifest['attribution']=ATTRIBUTION
    (folder/'index.json').write_text(json.dumps(manifest),encoding='utf-8')
    for t in data['tiles']:(folder/(t['id']+'.json')).write_text(json.dumps(t,separators=(',',':')),encoding='utf-8')
    # Coarse overview: exact tile borders, 250 m interior samples, no generated meshes.
    stride=5 if n%5==0 else 1
    coarse={'version':1,'frameId':frame_id,'stepM':step,'cellsPerTile':n,'stride':stride,'referenceM':data['referenceM'],'tiles':[]}
    for t in data['tiles']:
        h=t['samplesDm'];row=n+1
        coarse['tiles'].append({'id':t['id'],'ix':t['ix'],'iz':t['iz'],
            'grid':[h[j*row+i] for j in range(0,n+1,stride) for i in range(0,n+1,stride)],
            'north':h[:row],'south':h[n*row:],'west':[h[j*row] for j in range(row)],'east':[h[j*row+n] for j in range(row)]})
    (folder/'coarse.json').write_text(json.dumps(coarse,separators=(',',':')),encoding='utf-8')
    # A local conservative DEM interval per 100 m feature group. Include
    # all bounding raster vertices; interpolated heights lie in this range.
    for chunk in index['chunks']:
        for cell in chunk.get('detailCells',[]):
            x,z,X,Z=cell['featureBounds']
            values=[samples.get((i,j)) for i in range(math.floor(x/step),math.ceil(X/step)+1) for j in range(math.floor(z/step),math.ceil(Z/step)+1)]
            values=[v for v in values if v is not None]
            cell['terrainRangeM']=[min(values)/10-data['referenceM'],max(values)/10-data['referenceM']] if values else [data['minM']-data['referenceM'],data['maxM']-data['referenceM']]
            for candidate in cell.get('buildingCandidates',[]):
                x,z,X,Z=candidate['bounds']
                v=[samples.get((i,j)) for i in range(math.floor((x-1)/step),math.ceil((X+1)/step)+1) for j in range(math.floor((z-1)/step),math.ceil((Z+1)/step)+1)]
                v=[a for a in v if a is not None]
                candidate['terrainRangeM']=[min(v)/10-data['referenceM'],max(v)/10-data['referenceM']] if v else cell['terrainRangeM']
    index['terrain']={'version':1,'snapshotSha256':hashlib.sha256(raw).hexdigest(),'source':data['source'],'minM':data['minM'],'maxM':data['maxM'],'stepM':step,'attribution':ATTRIBUTION}
    return True


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--refresh',action='store_true');parser.add_argument('--local-tif',type=Path);args=parser.parse_args()
    prepare(json.loads((ROOT/'demo-region.json').read_text(encoding='utf-8')),args.refresh,args.local_tif)
