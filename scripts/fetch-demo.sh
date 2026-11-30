#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p demo-source
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
url=$(python -c 'import json;print(json.load(open("demo-region.json"))["source"])')
actual_source="$url"
# Wide extraction halo ensures multipolygons can be assembled before AOI clipping.
bbox=$(python -c 'import json; a=json.load(open("demo-region.json"))["bboxWgs84"];print(",".join(map(str,[a[0]-.035,a[1]-.035,a[2]+.035,a[3]+.035])))')
if curl --fail --location --retry 2 --retry-all-errors --retry-max-time 90 --connect-timeout 15 --max-time 600 "$url" -o "$work/region.osm.pbf"; then
  sha=$(sha256sum "$work/region.osm.pbf" | cut -d' ' -f1)
  osmium extract --strategy smart --bbox "$bbox" "$work/region.osm.pbf" -o "$work/demo-region.osm.pbf"
else
  # Only inland demos may use this fallback: coastal imports still need complete coastlines.
  python scripts/overpass_snapshot.py query demo-region.json > "$work/overpass-query.ql"
  fetched=false
  for endpoint in https://overpass.private.coffee/api/interpreter https://overpass-api.de/api/interpreter; do
    echo "Geofabrik unavailable; trying OSM extract via $endpoint"
    rm -f "$work/region.osm" "$work/demo-region.osm.pbf"
    if curl --fail --location --compressed --connect-timeout 20 --max-time 300 --data-urlencode "data@$work/overpass-query.ql" "$endpoint" -o "$work/region.osm" &&
       python scripts/overpass_snapshot.py validate "$work/region.osm" &&
       osmium sort "$work/region.osm" -o "$work/demo-region.osm.pbf" &&
       osmium check-refs -r "$work/demo-region.osm.pbf"; then
      actual_source="$endpoint"
      sha=$(sha256sum "$work/region.osm" | cut -d' ' -f1)
      fetched=true
      break
    fi
  done
  if [[ "$fetched" != true ]]; then
    echo 'All configured OSM sources failed; no replacement snapshot published.' >&2
    exit 1
  fi
fi
python scripts/import_osm.py "$work/demo-region.osm.pbf" --source-sha "$sha" --actual-source "$actual_source" --output "$work/demo-data"
# Only publish after a successful import; failed runs cannot leave a partial snapshot.
rm -rf demo-data
mv "$work/demo-data" demo-data
rm -f demo-source/eckernfoerde.osm.pbf demo-source/overpass-query.ql
mv "$work/demo-region.osm.pbf" demo-source/demo-region.osm.pbf
if [[ -f "$work/overpass-query.ql" ]]; then cp "$work/overpass-query.ql" demo-source/; fi
printf '%s  %s\n' "$sha" "$actual_source" > demo-source/region-source-sha256.txt
