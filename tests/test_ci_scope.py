import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location('ci_scope',pathlib.Path(__file__).resolve().parents[1]/'scripts/ci-scope.py')
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
class CIScope(unittest.TestCase):
    def test_scope(self):
        for p in ['src/chunk-streaming.js','src/geometry-compiler.js','src/geometry-lod.js','src/compiled-cache.js','src/demo.js','scripts/import_osm.py','.github/workflows/pages.yml','datasets/neustadt.osm.pbf','index.html','render-config.json']:
            self.assertEqual(scope.select_scope(['README.md',p]),'full',p)
        self.assertEqual(scope.select_scope(['README.md','src/style-editor.js','tests/example.test.js']),'fast')
