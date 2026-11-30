import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from prepare_terrain import grid,tile_url
class TerrainTests(unittest.TestCase):
    def test_neustadt_grid(self):
        region=json.loads((Path(__file__).resolve().parents[1]/'demo-region.json').read_text(encoding='utf-8'))
        ox,oy,f,step,n,x,z,X,Z,w,h=grid(region)
        self.assertEqual(step*n,region['terrain'].get('tileSizeM',region['chunkSizeM']))
        self.assertEqual(step*n,2000)
        self.assertEqual(grid({**region,'chunkSizeM':500}),grid(region))
        self.assertEqual((w,h),((X-x)*n+1,(Z-z)*n+1))
        self.assertIn('N49_00_E008_00_DEM',tile_url(49,8))
