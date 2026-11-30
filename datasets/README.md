# Versioned OSM demo snapshots

The configured snapshot PBF and its adjacent .manifest.json are generated locally
by `python scripts/demo_dataset.py prepare`. Commit both, together with
`demo-region.json` if it changed. Do not commit the full regional download
or generated demo-data chunks. CI uses the checked-in extract only.

OpenStreetMap data © OpenStreetMap contributors, ODbL 1.0:
https://www.openstreetmap.org/copyright

No sample or placeholder PBF is provided; a real snapshot must be generated.
