import unittest,sys,tempfile,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from import_osm import sea_from_coast,demo_sea,required_demo_categories,local_geometry,assign_chunks,wanted
from shapely.geometry import box,LineString,Point,Polygon
class ImportTests(unittest.TestCase):
    def test_directed_coast(self):
        b=box(0,0,100,100); sea=sea_from_coast(b,[LineString([(60,-10),(60,110)])]);self.assertAlmostEqual(sea.area,4000);self.assertTrue(sea.contains(Point(90,40)));self.assertFalse(sea.contains(Point(10,40)))
    def test_coastal_island(self):
        b=box(0,0,100,100); sea=sea_from_coast(b,[LineString([(40,-5),(40,105)]),LineString([(65,40),(75,40),(75,50),(65,50),(65,40)])]);self.assertAlmostEqual(sea.area,5900);self.assertFalse(sea.contains(Point(70,45)))
    def test_incomplete_coast_fails(self):
        with self.assertRaises(ValueError):sea_from_coast(box(0,0,100,100),[LineString([(60,5),(60,90)])])
    def test_inland_region_needs_no_coast(self):
        b=box(0,0,100,100)
        self.assertIsNone(demo_sea(b,[],{'coastal':False}))
        self.assertNotIn('sea',required_demo_categories({'coastal':False}))
        self.assertIn('building',required_demo_categories({'coastal':False}))
        with self.assertRaises(ValueError):demo_sea(b,[],{'coastal':True})
        with self.assertRaises(ValueError):demo_sea(b,[],{})
        with self.assertRaises(ValueError):demo_sea(b,[],{'coastal':'false'})
        self.assertAlmostEqual(demo_sea(b,[LineString([(60,-10),(60,110)])],{'coastal':True}).area,4000)
    def test_hole_and_axis(self):
        g=Polygon([(100,100),(120,100),(120,120),(100,120)],holes=[[(105,105),(110,105),(110,110),(105,110)]]);local=local_geometry(g,(100,100));self.assertEqual(local['type'],'Polygon');self.assertEqual(len(local['coordinates']),2);self.assertIn([20.0,-20.0],local['coordinates'][0])
    def test_yard_import_and_halo(self):
        for tags in ({'amenity':'parking'},{'amenity':'parking_space'},{'leisure':'playground'},{'highway':'pedestrian','area':'yes'}):
            self.assertTrue(wanted(tags,'area'))
        self.assertFalse(wanted({'amenity':'library'},'area'))
        self.assertFalse(wanted({'amenity':'parking'},'point'))
        geo=[box(0,0,140,30),box(125,5,130,10),box(115,15,125,25)]
        f=[{'id':i,'tags':tags,'geometry':local_geometry(g,(0,0))} for i,tags,g in zip(['r','s','p'],[{'landuse':'residential'},{'amenity':'parking_space'},{'leisure':'playground'}],geo)]
        with tempfile.TemporaryDirectory() as d:
            manifest=assign_chunks(f,geo,{'chunkSizeM':100},(0,0),'frame',Path(d),box(0,-100,200,100))
            chunks=[json.loads((Path(d)/(m['id']+'.json')).read_text()) for m in manifest]
            owner=next(c for c in chunks if any(x['id']=='r' for x in c['features']))
            self.assertTrue({'s','p'}.issubset({x['id'] for x in owner['context']}))
    def test_large_diagonal_feature_does_not_pull_unrelated_context(self):
        road=LineString([(0,0),(4000,4000)])
        geo=[road,box(3900,3900,3910,3910),box(3800,100,3810,110)]
        f=[{'id':i,'tags':tags,'geometry':local_geometry(g,(0,0))} for i,tags,g in zip(['r','near','far'],[{'highway':'primary'},{'building':'house'},{'building':'house'}],geo)]
        with tempfile.TemporaryDirectory() as d:
            manifest=assign_chunks(f,geo,{'chunkSizeM':1000},(0,0),'frame',Path(d),box(0,0,5000,5000))
            chunks=[json.loads((Path(d)/(m['id']+'.json')).read_text()) for m in manifest]
            owner=next(c for c in chunks if any(x['id']=='r' for x in c['features']))
            ids={x['id'] for x in owner['context']}
            self.assertIn('near',ids);self.assertNotIn('far',ids)
    def test_business_import(self):
        for tags in ({'shop':'supermarket'},{'shop':'clothes'},{'shop':'car'},{'shop':'car_repair'},{'amenity':'fuel'},{'shop':'doityourself'},{'shop':'hairdresser'},{'amenity':'pub'},{'amenity':'restaurant'}):
            self.assertTrue(wanted(tags,'point'))
            self.assertTrue(wanted(tags,'area'))
        self.assertFalse(wanted({'shop':'vacant'},'point'))
        self.assertFalse(wanted({'shop':'supermarket','disused':'yes'},'point'))
    def test_facilities_import(self):
        for tags in ({'amenity':'fire_station'},{'amenity':'police'},{'healthcare':'doctor'},{'amenity':'hospital'},{'amenity':'bank'},{'building':'warehouse'},{'building':'industrial'},{'building':'church'},{'leisure':'fitness_centre'},{'aeroway':'helipad'}):
            self.assertTrue(wanted(tags,'point'),tags)
            self.assertTrue(wanted(tags,'area'),tags)
        self.assertFalse(wanted({'amenity':'pharmacy'},'point'))
        self.assertFalse(wanted({'amenity':'police','disused':'yes'},'point'))
        self.assertFalse(wanted({'amenity':'place_of_worship','religion':'muslim'},'point'))
    def test_chunk_ownership(self):
        geo=[LineString([(0,0),(140,0)]),Polygon([(95,-5),(105,-5),(105,5),(95,5)])];f=[{'id':'r','tags':{'highway':'primary'},'geometry':local_geometry(geo[0],(0,0))},{'id':'b','tags':{'building':'house'},'geometry':local_geometry(geo[1],(0,0))}];
        with tempfile.TemporaryDirectory() as d:
            manifest=assign_chunks(f,geo,{'chunkSizeM':100},(0,0),'frame',Path(d),box(0,-100,200,100));chunks=[json.loads((Path(d)/(m['id']+'.json')).read_text()) for m in manifest];self.assertEqual(sorted(x['id'] for c in chunks for x in c['features']),['b','r']);self.assertTrue(any(c['context'] for c in chunks));self.assertTrue(all(c['frameId']=='frame' for c in chunks))
    def test_grid_variants_preserve_whole_features(self):
        origin=(0,0)
        geo=[Point(-500,500),Point(0,0),LineString([(-1400,0),(1800,0)]),box(-501,-501,501,501)]
        tags=[{'highway':'traffic_signals'},{'highway':'traffic_signals'},{'highway':'primary'},{'building':'house'}]
        features=[{'id':str(i),'tags':t,'geometry':local_geometry(g,origin)} for i,(g,t) in enumerate(zip(geo,tags))]
        for size in (2000,1000,500):
            with tempfile.TemporaryDirectory() as a,tempfile.TemporaryDirectory() as b:
                def run(d):
                    d=Path(d)
                    manifest=assign_chunks(features,geo,{'chunkSizeM':size},origin,'frame',d,box(-2000,-2000,2000,2000))
                    owned=[]
                    for m in manifest:
                        payload=(d/(m['id']+'.json')).read_bytes()
                        c=json.loads(payload)
                        self.assertEqual(len(payload),m['sizeBytes'])
                        self.assertEqual(m['bounds'],m['featureBounds'])
                        self.assertEqual(len(c['context']),m['contextCount'])
                        self.assertFalse(set(f['id'] for f in c['features']) & set(f['id'] for f in c['context']))
                        for f in c['features']:
                            owned.append(f)
                            i=int(f['id']);point=geo[i].representative_point()
                            x,z=point.x,-point.y
                            cell=m['cellBounds']
                            self.assertTrue(cell[0]<=x<cell[2] and cell[1]<=z<cell[3])
                    self.assertEqual(sorted(owned,key=lambda f:f['id']),features)
                    return manifest,[(p.name,p.read_bytes()) for p in sorted(d.glob('*.json'))]
                self.assertEqual(run(a),run(b))
if __name__=='__main__':unittest.main()
