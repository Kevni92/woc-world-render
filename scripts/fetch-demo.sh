#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p demo-source
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
url=$(python -c 'import json;print(json.load(open("demo-region.json"))["source"])')
# Retry transient network failures, including DNS and connection refusal (curl exit 7).
# Bound the retry window; retain the normal transfer timeout for a large regional PBF.
curl --fail --location --retry 5 --retry-all-errors --retry-max-time 240 --connect-timeout 20 --max-time 600 "$url" -o "$work/region.osm.pbf"
sha=$(sha256sum "$work/region.osm.pbf" | cut -d' ' -f1)
# Wide extraction halo ensures multipolygons and coastline ways can be assembled before AOI clipping.
bbox=$(python -c 'import json; a=json.load(open("demo-region.json"))["bboxWgs84"];print(",".join(map(str,[a[0]-.035,a[1]-.035,a[2]+.035,a[3]+.035])))')
osmium extract --strategy smart --bbox "$bbox" "$work/region.osm.pbf" -o "$work/demo-region.osm.pbf"
python scripts/import_osm.py "$work/demo-region.osm.pbf" --source-sha "$sha" --output "$work/demo-data"
# Only publish after a successful import; failed runs cannot leave a partial snapshot.
rm -rf demo-data
mv "$work/demo-data" demo-data
rm -f demo-source/eckernfoerde.osm.pbf
mv "$work/demo-region.osm.pbf" demo-source/demo-region.osm.pbf
printf '%s  %s\n' "$sha" "$url" > demo-source/region-source-sha256.txt
