import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from demo_dataset import dataset_paths,extract_bbox,sha256,validate_snapshot,build


class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.region={'snapshotPbf':'datasets/sub/neustadt.osm.pbf',
                     'bboxWgs84':[8.045,49.31,8.19,49.4],'extractHaloDegrees':.035,
                     'source':'https://example.org/region.osm.pbf','license':'ODbL-1.0','attribution':'OSM'}

    def test_paths_and_bbox(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            p,m=dataset_paths(self.region,root)
            self.assertEqual(p,root/'datasets/sub/neustadt.osm.pbf')
            self.assertEqual(m,root/'datasets/sub/neustadt.osm.manifest.json')
            self.assertEqual(extract_bbox(self.region),[8.01,49.275,8.225,49.435])
            for bad in ('../outside.osm.pbf','datasets/../outside.osm.pbf','/datasets/out.osm.pbf','demo-source/out.osm.pbf'):
                with self.assertRaises(ValueError):dataset_paths({**self.region,'snapshotPbf':bad},root)

    def test_manifest_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            p,m=dataset_paths(self.region,Path(tmp))
            with self.assertRaisesRegex(ValueError,'Missing committed dataset'):
                validate_snapshot(self.region,p,m)
            p.parent.mkdir(parents=True)
            p.write_bytes(b'unit test bytes only')
            meta={'version':1,'bboxWgs84':self.region['bboxWgs84'],'extractBboxWgs84':extract_bbox(self.region),
                  'source':self.region['source'],'license':self.region['license'],'attribution':self.region['attribution'],
                  'sourceSha256':'a'*64,'snapshotSha256':sha256(p),'snapshotSizeBytes':p.stat().st_size}
            m.write_text(json.dumps(meta))
            self.assertEqual(validate_snapshot(self.region,p,m),meta)
            with self.assertRaisesRegex(ValueError,'does not match'):
                validate_snapshot({**self.region,'bboxWgs84':[8,49,9,50]},p,m)
            p.write_bytes(b'corrupted')
            with self.assertRaisesRegex(ValueError,'SHA-256'):
                validate_snapshot(self.region,p,m)

    def test_offline_build_refuses_missing_dataset_before_import(self):
        with tempfile.TemporaryDirectory() as tmp, patch('demo_dataset.dataset_paths',return_value=(Path(tmp)/'a.osm.pbf',Path(tmp)/'a.json')), patch('demo_dataset.generate_chunks') as generate:
            with self.assertRaisesRegex(ValueError,'Missing committed dataset'):
                build(self.region)
            generate.assert_not_called()
