import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location('ci_scope',pathlib.Path(__file__).resolve().parents[1]/'scripts/ci-scope.py')
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
class CIScope(unittest.TestCase):
    def test_scope(self):
        for p in ['scripts/import_osm.py','.github/workflows/pages.yml','datasets/neustadt.osm.pbf','package.json']:
            self.assertEqual(scope.select_scope(['README.md',p]),'full',p)
        self.assertEqual(scope.select_scope(['README.md','src/style-editor.js','tests/example.test.js']),'fast')
        self.assertEqual(set(scope.select_scope(['src/chunk-streaming.js']).split(',')),{'browser','lod','residency','detail'})
        self.assertEqual(set(scope.select_scope(['src/compiled-cache.js']).split(',')),{'browser','workers','cache','recovery'})
        self.assertIn('geometry',scope.select_scope(['src/geometry-compiler.js']).split(','))
        self.assertNotIn('cache',scope.select_scope(['src/geometry-compiler.js']).split(','))
        self.assertEqual(set(scope.select_scope(['index.html','src/visual-settings.js']).split(',')),{'browser','recovery'})
        self.assertEqual(set(scope.select_scope(['render-config.json']).split(',')),{'geometry','browser','lod'})
