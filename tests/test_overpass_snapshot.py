import sys
import tempfile
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from overpass_snapshot import build_query,validate_xml


class OverpassTests(unittest.TestCase):
    def test_inland_bbox_and_complete_members(self):
        region={'coastal':False,'bboxWgs84':[8.045,49.31,8.19,49.40]}
        q=build_query(region)
        self.assertIn('(49.275000,8.010000,49.435000,8.225000)',q)
        self.assertIn('rel["type"="multipolygon"]',q)
        self.assertIn('(._;>>;);out meta;',q)
        with self.assertRaises(ValueError):build_query({**region,'coastal':True})

    def test_reject_partial_or_non_osm_response(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'data.osm'
            p.write_text('<osm><node id="1"/><way id="2"/></osm>')
            self.assertEqual(validate_xml(p)['way'],1)
            for data in ('<html/>','<osm/>','<osm><node id="1"/><way id="2"/><remark>timeout</remark></osm>'):
                p.write_text(data)
                with self.assertRaises(ValueError):validate_xml(p)
            p.write_text('<osm><node id="1"/>')
            with self.assertRaises(Exception):validate_xml(p)
