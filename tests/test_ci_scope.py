import importlib.util
import pathlib
import unittest
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('ci_scope',root/'scripts/ci-scope.py')
scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
class CIScope(unittest.TestCase):
    def test_event_policy(self):
        for manual in ('','fast','full'):
            self.assertEqual(scope.select_scope('pull_request',manual),'fast')
            self.assertEqual(scope.select_scope('push',manual),'deploy')
            self.assertEqual(scope.select_scope('schedule',manual),'full')
        for manual in ('fast','full'):
            self.assertEqual(scope.select_scope('workflow_dispatch',manual),manual)
        for event,manual in [('workflow_dispatch','deploy'),('workflow_dispatch',''),('unknown','full')]:
            with self.assertRaises(ValueError):
                scope.select_scope(event,manual)
    def test_expensive_steps_are_full_only(self):
        workflow=(root/'.github/workflows/pages.yml').read_text(encoding='utf-8')
        for name in ('Full real chunk geometry and ownership regression','Full LOD geometry benchmark','Full browser regression','Worker correctness and matched benchmark','RAM and IndexedDB parity','Entry recovery and negative control','Full residency route','Additional detail-layer regressions when present'):
            self.assertIn(f"- name: {name}\n        if: steps.scope.outputs.suite == 'full'\n",workflow)
        self.assertNotIn('git diff --name-only',workflow)
        self.assertNotIn('contains(steps.scope.outputs.suite',workflow)
