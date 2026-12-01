#!/usr/bin/env python3
"""Offline OSM PBF -> renderer chunks. Source OSM tags retained; no game logic."""
import argparse, collections, hashlib, json, math
from pathlib import Path
from shapely.geometry import box, LineString, Point, mapping
from shapely.ops import transform, unary_union, polygonize
from shapely import make_valid
from shapely.strtree import STRtree
from pyproj import Transformer


def parts(geom, kinds):
    if geom.is_empty:
        return
    if geom.geom_type in kinds:
        yield geom
    elif hasattr(geom, 'geoms'):
        for g in geom.geoms:
            yield from parts(g, kinds)


def sea_from_coast(bounds, coastlines):
    """OSM coastline direction: land on left, water on right (projected x/east,y/north).
    Polygonize clipped edges against the AOI. Fail on ambiguous/unclosed coast, never guess sea.
    """
    coast = [g for line in coastlines for g in parts(line.intersection(bounds), {'LineString'}) if g.length > .01]
    if not coast:
        raise ValueError('No OSM coastline in the demo AOI')
    # Intersections of floating-point coordinates on an AOI boundary can miss by epsilon.
    # snap endpoints within 0.02m to the exact rectangular boundary when clipping.
    minx, miny, maxx, maxy = bounds.bounds
    def snap(p):
        x,y=p
        if abs(x-minx)<.02:x=minx
        if abs(x-maxx)<.02:x=maxx
        if abs(y-miny)<.02:y=miny
        if abs(y-maxy)<.02:y=maxy
        return x,y
    coast=[LineString([snap(p) for p in l.coords]) for l in coast]
    faces=list(polygonize(unary_union([bounds.boundary,*coast])))
    if len(faces)<2: raise ValueError('Coastline does not divide AOI into closed sea/land faces')
    votes=[[0.,0.] for _ in faces]  # left, right
    tree=STRtree(faces)
    for line in coast:
        for (ax,ay),(bx,by) in zip(line.coords,list(line.coords)[1:]):
            dx,dy=bx-ax,by-ay
            l=math.hypot(dx,dy)
            if l<.02:continue
            mx,my=(ax+bx)/2,(ay+by)/2
            d=min(.25,l*.10)
            for side in (0,1):
                sign=1 if side==0 else -1
                p=Point(mx-sign*dy/l*d,my+sign*dx/l*d)
                for idx in tree.query(p,predicate='within'):
                    votes[int(idx)][side]+=l
    sea=[]
    for face,(land,water) in zip(faces,votes):
        if max(land,water)<=0: raise ValueError('Unclassified coastline face')
        if min(land,water)>max(land,water)*.02: raise ValueError('Ambiguous coast direction or dangling coastline')
        if water>land:sea.append(face)
    if not sea or not any(a>b for a,b in votes):raise ValueError('Expected both sea and land')
    return unary_union(sea)


def demo_sea(bounds, coastlines, region):
    # Coastal regions must still have complete, unambiguous coastline data.
    coastal = region.get('coastal', True)
    if type(coastal) is not bool:
        raise ValueError('coastal must be a boolean')
    return sea_from_coast(bounds, coastlines) if coastal else None


def required_demo_categories(region):
    return ('building', 'road', 'forest', 'lake', 'sea') if region.get('coastal', True) else ('building', 'road', 'forest')


def transit_kind(tags):
    rail=tags.get('railway')
    pt=tags.get('public_transport')
    if rail in ('rail','light_rail','tram','narrow_gauge','station','halt','platform','level_crossing','crossing'):return rail
    if tags.get('amenity')=='bus_station':return 'bus_station'
    if tags.get('highway')=='bus_stop' or pt=='platform' and tags.get('bus')=='yes':return 'bus_platform'
    if pt=='stop_position' and tags.get('bus')=='yes':return 'bus_position'
    return None


BUSINESS_TYPES=json.loads((Path(__file__).resolve().parents[1]/'src/business-config.json').read_text(encoding='utf-8'))['types']

def business_kind(tags):
    if any(tags.get(k) in ('yes','true') for k in ('disused','abandoned','vacant','demolished','construction')):return None
    if any(tags.get(k) in ('disused','abandoned','vacant','demolished','construction') for k in ('amenity','healthcare','shop','leisure','building')):return None
    if any(k in tags for k in (prefix+':'+key for prefix in ('disused','abandoned','demolished') for key in ('amenity','healthcare','shop','leisure','building'))):return None
    def matches(rule):
        return all(tags.get(k) in values for k,values in rule.items())
    functional=next((t['id'] for t in BUSINESS_TYPES if any(matches(r) for r in t.get('matchAny',[t.get('match',{})]))),None)
    if functional:return functional
    if tags.get('amenity')=='place_of_worship' and tags.get('religion') not in (None,'christian'):return None
    return next((t['id'] for t in BUSINESS_TYPES if t.get('architectureMatch') and matches(t['architectureMatch'])),None)

def wanted(tags, kind):
    if kind=='area' and tags.get('leisure')=='track' and tags.get('area')!='yes':return False
    if kind=='area' and (tags.get('historic') in ('castle','ruins','monument','memorial') or tags.get('amenity') in ('fountain','grave_yard','school','university','college','marketplace') or tags.get('tourism') in ('camp_site','caravan_site','artwork')):return True
    if kind=='point' and (tags.get('amenity')=='fountain' or tags.get('historic')=='monument' or tags.get('historic')=='memorial' and tags.get('memorial')=='statue' or tags.get('tourism')=='artwork' and tags.get('artwork_type')=='statue'):return True
    if kind=='line' and (tags.get('leisure')=='track' and tags.get('area')!='yes' or tags.get('historic')=='citywalls' or tags.get('barrier')=='wall' and (tags.get('historic')=='yes' or tags.get('wall') in ('castle','city_wall'))):return True
    if kind in ('point','area') and (business_kind(tags) or tags.get('aeroway')=='helipad'):return True
    transit=transit_kind(tags)
    if kind=='point' and transit in ('station','halt','level_crossing','crossing','bus_station','bus_platform','bus_position','platform'):return True
    if kind=='line' and transit in ('rail','light_rail','tram','narrow_gauge','platform','bus_platform') and tags.get('area')!='yes':return True
    if kind=='area' and transit in ('station','halt','platform','bus_station','bus_platform'):return True
    if kind=='area': return (any(k in tags for k in ('building','landuse','natural','leisure','water','waterway','man_made','area:highway')) or tags.get('amenity') in ('parking','parking_space') or (tags.get('highway') in ('pedestrian','footway') and tags.get('area')=='yes')) and tags.get('natural')!='coastline'
    if kind=='line': return ('highway' in tags and tags.get('area')!='yes') or 'waterway' in tags or tags.get('natural') in ('coastline','tree_row') or tags.get('man_made')=='pier'
    if kind=='point': return tags.get('man_made') in ('tower','water_tower','lighthouse') or tags.get('building')=='tower' or tags.get('natural')=='tree' or tags.get('highway') in ('street_lamp','traffic_signals','crossing')
    return False


def local_geometry(geom, origin):
    x0,y0=origin
    local=transform(lambda x,y,z=None:(x-x0,y0-y),geom)
    def clean(v):
        return [clean(x) for x in v] if isinstance(v,(list,tuple)) else round(v,3)
    geo=mapping(local)
    return {'type':geo['type'],'coordinates':clean(geo['coordinates'])}


def assign_chunks(features, geometries, region, origin, frame_id, out, bounds):
    # Whole-feature ownership (not clipping on individual tile borders): no duplicate roads/buildings or artificial roof cuts.
    # Context is non-rendered halo data used for placement checks across ownership boundaries.
    cell=region['chunkSizeM']; owners=collections.defaultdict(list)
    if type(cell) is not int or cell <= 0:raise ValueError('chunkSizeM must be a positive integer')
    if (out/'index.json').exists() or any(out.glob('c_*.json')):raise ValueError('Chunk output is not empty; use a fresh directory')
    for i,g in enumerate(geometries):
        p=g.representative_point(); ix=math.floor((p.x-origin[0])/cell); iz=math.floor((origin[1]-p.y)/cell);owners[ix,iz].append(i)
    index=STRtree(geometries);manifest=[];out.mkdir(parents=True,exist_ok=True)
    for (ix,iz),items in sorted(owners.items()):
        cid=f'c_{ix}_{iz}'
        base=[origin[0]+ix*cell,origin[1]-(iz+1)*cell,origin[0]+(ix+1)*cell,origin[1]-iz*cell]
        # Include the bounds of owned roads/forest/park even if they extend across the tile edge.
        useful=[i for i in items if 'building' in features[i]['tags'] or features[i]['tags'].get('man_made') in ('tower','water_tower','lighthouse') or features[i]['tags'].get('historic')=='castle' or features[i]['tags'].get('amenity') in ('school','university','college') or business_kind(features[i]['tags']) or wanted(features[i]['tags'],'line') or features[i]['tags'].get('landuse') in ('forest','orchard') or features[i]['tags'].get('natural')=='wood' or features[i]['tags'].get('landuse')=='residential' or features[i]['tags'].get('leisure') in ('park','garden','recreation_ground','playground') or features[i]['tags'].get('amenity') in ('parking','parking_space')]
        # Base halo plus the true geometry of features extending beyond it.
        # Avoid pulling in whole towns inside the bounding box of a winding road/forest.
        extent=box(base[0]-220,base[1]-220,base[2]+220,base[3]+220)
        candidates=set(map(int,index.query(extent,predicate='intersects')))
        core=box(*base)
        extensions=[geometries[i] for i in useful if not core.covers(geometries[i])]
        if extensions:
            candidates.update(map(int,index.query(extensions,predicate='dwithin',distance=220)[1]))
        own=set(items); ctx=[]
        for i in sorted(candidates):
            if i in own:continue
            tags=features[i]['tags']
            if wanted(tags,'area') or wanted(tags,'line') or wanted(tags,'point') or tags.get('woc:surface')=='sea':ctx.append(features[i])
        data={'version':1,'id':cid,'frameId':frame_id,'features':[features[i] for i in items],'context':ctx}
        detail_cells=[]
        if cell==500:
            sub=collections.defaultdict(list)
            for i in items:
                p=geometries[i].representative_point()
                sub[math.floor((p.x-origin[0])/100),math.floor((origin[1]-p.y)/100)].append(i)
            for (dx,dz),members in sorted(sub.items()):
                b=[geometries[i].bounds for i in members]
                bounds_m=[min(a[0] for a in b)-origin[0],origin[1]-max(a[3] for a in b),max(a[2] for a in b)-origin[0],origin[1]-min(a[1] for a in b)]
                bounds_m=[math.floor(v*1000)/1000 if j<2 else math.ceil(v*1000)/1000 for j,v in enumerate(bounds_m)]
                # Conservative per-feature height allowance; only tagged structures can be taller than this default.
                height=45
                for i in members:
                    tags=features[i]['tags']
                    for key,factor in [('height',1),('building:levels',6),('roof:height',1),('roof:levels',4)]:
                        try: height=max(height,float(tags.get(key,'0').replace(' m','').replace(',','.'))*factor+15)
                        except (TypeError,ValueError):pass
                building_candidates=[]
                for i in members:
                    f=features[i];tags=f['tags'];kind=f['geometry']['type']
                    tower=tags.get('man_made') in ('tower','water_tower','lighthouse') or tags.get('building')=='tower'
                    if tags.get('building')=='roof' or not (tower and kind in ('Point','MultiPoint','Polygon','MultiPolygon') or kind in ('Polygon','MultiPolygon') and tags.get('building') not in (None,'','no')):continue
                    a,b,c,d=geometries[i].bounds;pad=12 if kind in ('Point','MultiPoint') else 2
                    box_m=[a-origin[0]-pad,origin[1]-d-pad,c-origin[0]+pad,origin[1]-b+pad]
                    box_m=[math.floor(v*1000)/1000 if j<2 else math.ceil(v*1000)/1000 for j,v in enumerate(box_m)]
                    def number(key):
                        try:return max(0,float(tags.get(key,'0').replace(' m','').replace(',','.')))
                        except (TypeError,ValueError):return 0
                    height=max(32,number('height')+8,number('building:levels')*13+max(8,number('roof:height'),number('roof:levels')*2.35)+8)
                    building_candidates.append({'id':f['id'],'bounds':box_m,'heightAllowanceM':height})
                detail_cells.append({'buildingCandidates':building_candidates,'id':f'd_{dx}_{dz}','featureBounds':bounds_m,'featureCount':len(members),'heightAllowanceM':height,'featureIds':[features[i]['id'] for i in members]})
            data['detailCells']=detail_cells
        payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8')
        (out/(cid+'.json')).write_bytes(payload)
        # Actual bounds include owned geometries, enabling future viewport-based selection without missing long features.
        b=[geometries[i].bounds for i in items];local_bounds=[min(a[0] for a in b)-origin[0],origin[1]-max(a[3] for a in b),max(a[2] for a in b)-origin[0],origin[1]-min(a[1] for a in b)]
        local_bounds=[math.floor(v*1000)/1000 if j<2 else math.ceil(v*1000)/1000 for j,v in enumerate(local_bounds)]
        manifest.append({'id':cid,'bounds':local_bounds,'featureBounds':local_bounds,'cellBounds':[ix*cell,iz*cell,(ix+1)*cell,(iz+1)*cell],'featureCount':len(items),'contextCount':len(ctx),'sizeBytes':len(payload)})
        if detail_cells:manifest[-1]['detailCells']=[{k:v for k,v in d.items() if k!='featureIds'} for d in detail_cells]
    return manifest


def run(args):
    import osmium
    from shapely import wkb
    region=json.loads(Path(args.region).read_text(encoding='utf-8'))
    if getattr(args,'chunk_size',None) is not None:region['chunkSizeM']=args.chunk_size
    west,south,east,north=region['bboxWgs84']
    project=Transformer.from_crs('EPSG:4326',region['projection'],always_xy=True)
    corners=[project.transform(x,y) for x in (west,east) for y in (south,north)]
    bounds=box(min(x for x,y in corners),min(y for x,y in corners),max(x for x,y in corners),max(y for x,y in corners))
    origin=project.transform((west+east)/2,(south+north)/2)
    frame_id=f"{region['projection']}:{origin[0]:.3f}:{origin[1]:.3f}"
    factory=osmium.geom.WKBFactory(); features=[]; geometries=[]; coast=[]; errors=collections.Counter(); ids=set()
    def add(fid,tags,geom,types):
        if geom.is_empty:return
        if not geom.is_valid:geom=make_valid(geom)
        clipped=geom.intersection(bounds)
        selected=list(parts(clipped,types))
        if not selected:return
        if fid in ids:raise ValueError('Duplicate source feature '+fid)
        # Store each part individually for robust stable part identifiers and multipolygon holes.
        ids.add(fid)
        for i,g in enumerate(selected):
            if g.geom_type=='Polygon' and g.area<.08:continue
            if g.geom_type=='LineString' and g.length<.15:continue
            feature={'id':f'{fid}:{i}','tags':tags,'geometry':local_geometry(g,origin)}
            # Drop a geometry only if rounding degenerates it; otherwise retain all OSM vertices.
            if g.geom_type=='Polygon' and any(len({tuple(p) for p in r})<3 for r in feature['geometry']['coordinates']):errors['degenerate_polygon']+=1;continue
            features.append(feature);geometries.append(g)
    class Handler(osmium.SimpleHandler):
        def node(self,n):
            t=dict(n.tags)
            if not wanted(t,'point') or not n.location.valid():return
            add(f'node:{n.id}',t,Point(project.transform(n.location.lon,n.location.lat)),{'Point'})
        def way(self,w):
            t=dict(w.tags)
            if not wanted(t,'line'):return
            try:g=transform(project.transform,wkb.loads(factory.create_linestring(w),hex=True))
            except (RuntimeError,ValueError):errors['invalid_way']+=1;return
            if t.get('natural')=='coastline':coast.append(g)
            add(f'way:{w.id}:line',t,g,{'LineString'})
        def area(self,a):
            t=dict(a.tags)
            if not wanted(t,'area'):return
            try:g=transform(project.transform,wkb.loads(factory.create_multipolygon(a),hex=True))
            except (RuntimeError,ValueError):errors['invalid_area']+=1;return
            source='way' if a.from_way() else 'relation';add(f'{source}:{a.orig_id()}:area',t,g,{'Polygon'})
    Handler().apply_file(str(args.pbf),locations=True,idx='flex_mem')
    sea=demo_sea(bounds,coast,region)
    if sea is not None:add('derived:sea',{'woc:surface':'sea'},sea,{'Polygon'})
    counts={'building':sum('building' in f['tags'] for f in features),'road':sum(f['geometry']['type']=='LineString' and 'highway' in f['tags'] for f in features),'forest':sum(f['tags'].get('landuse')=='forest' or f['tags'].get('natural')=='wood' for f in features),'lake':sum(f['geometry']['type']=='Polygon' and f['tags'].get('natural')=='water' for f in features),'sea':sum(f['tags'].get('woc:surface')=='sea' for f in features)}
    if not all(counts[k] for k in required_demo_categories(region)):raise ValueError(f'Missing required demo categories: {counts}')
    out=Path(args.output);chunks=assign_chunks(features,geometries,region,origin,frame_id,out,bounds)
    # Whole-feature ownership is shared with the compact overview. A long
    # feature remains under its original owner even outside the parent cell.
    overview=[]
    cell=region['chunkSizeM']
    for f,g in zip(features,geometries):
        tags=f['tags']
        if g.geom_type=='Point':continue
        if 'building' in tags and g.area<500:continue
        if tags.get('highway') in ('footway','path','steps','cycleway','bridleway','corridor') or tags.get('service') in ('driveway','parking_aisle'):continue
        if g.geom_type=='Polygon' and g.area<80:continue
        simplified=g.simplify(3,preserve_topology=True)
        for part in parts(simplified,{g.geom_type}):
            owner=g.representative_point()
            owner_id=f'c_{math.floor((owner.x-origin[0])/cell)}_{math.floor((origin[1]-owner.y)/cell)}'
            overview.append({'id':f['id'],'ownerChunkId':owner_id,'tags':tags,'geometry':local_geometry(part,origin)})
    overview_path=out/'overview.json'
    overview_path.write_text(json.dumps({'version':1,'frameId':frame_id,'features':overview},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    sha=args.source_sha or hashlib.file_digest(open(args.pbf,'rb'),'sha256').hexdigest()
    bb=bounds.bounds;local_bounds=[bb[0]-origin[0],origin[1]-bb[3],bb[2]-origin[0],origin[1]-bb[1]]
    index={'version':1,'manifestVersion':2,'chunkSizeM':region['chunkSizeM'],'contextHaloM':220,'overview':{'version':1,'sizeBytes':overview_path.stat().st_size},'name':region['name'],'title':region.get('title',region['name']),'coastal':region.get('coastal',True),'frameId':frame_id,'projection':region['projection'],'originEastingNorthing':list(origin),'bounds':local_bounds,'bboxWgs84':region['bboxWgs84'],'chunks':chunks,'source':region['source'],'actualSource':args.actual_source or region['source'],'sourceSha256':sha,'license':region['license'],'attribution':region['attribution'],'counts':counts,'geometryWarnings':dict(errors)}
    if cell==500:
        levels=[]
        for size in (1000,2000):
            parents=collections.defaultdict(list)
            for chunk in chunks:
                x,z=chunk['cellBounds'][:2]
                parents[math.floor(x/size),math.floor(z/size)].append(chunk['id'])
            levels.append({'sizeM':size,'parents':[{'id':f'p_{size}_{x}_{z}','cellBounds':[x*size,z*size,(x+1)*size,(z+1)*size],'children':sorted(ids)} for (x,z),ids in sorted(parents.items())]})
        index['lodHierarchy']={'version':1,'baseSizeM':cell,'levels':levels}
    (out/'index.json').write_text(json.dumps(index,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'features':len(features),'chunks':len(chunks),'counts':counts,'geometryWarnings':dict(errors)},ensure_ascii=False))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('pbf',type=Path);parser.add_argument('--region',default='demo-region.json');parser.add_argument('--output',default='demo-data');parser.add_argument('--source-sha');parser.add_argument('--actual-source');parser.add_argument('--chunk-size',type=int,choices=(2000,1000,500,250));run(parser.parse_args())
