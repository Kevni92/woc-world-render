"""Bounded OSM extract fallback for an inland render-lab snapshot."""
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def build_query(region):
    if region.get('coastal', True) is not False:
        raise ValueError('Overpass fallback is only enabled for inland demos')
    west, south, east, north = region['bboxWgs84']
    bbox = ','.join(f'{v:.6f}' for v in (south-.035, west-.035, north+.035, east+.035))
    # Keep tagged standalone nodes, all local ways, and complete multipolygon members.
    # Recursive closure supplies nodes outside the bounding box as well.
    return f'[out:xml][timeout:180][maxsize:536870912];(node[~"."~"."]({bbox});way({bbox});rel["type"="multipolygon"]({bbox}););(._;>>;);out meta;'


def validate_xml(path):
    stack = []
    counts = dict(node=0, way=0, relation=0)
    for event, elem in ET.iterparse(path, events=('start', 'end')):
        if event == 'start':
            if not stack and elem.tag != 'osm':
                raise ValueError('Expected OSM XML root')
            stack.append(elem)
            continue
        if elem.tag in ('remark', 'error'):
            raise ValueError('Overpass returned an error: ' + ''.join(elem.itertext()))
        if len(stack) == 2:
            if elem.tag in counts:
                counts[elem.tag] += 1
            stack[0].remove(elem)
        stack.pop()
    if not counts['node'] or not counts['way']:
        raise ValueError('Empty or incomplete OSM response')
    return counts


if __name__ == '__main__':
    command, path = sys.argv[1:]
    if command == 'query':
        print(build_query(json.loads(Path(path).read_text(encoding='utf-8'))))
    elif command == 'validate':
        print(validate_xml(path))
    else:
        raise ValueError('Expected query or validate')
