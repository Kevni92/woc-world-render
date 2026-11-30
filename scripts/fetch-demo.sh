#!/usr/bin/env bash
# Compatibility entrypoint for local developers only. CI never calls this script.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python scripts/demo_dataset.py prepare "$@"
