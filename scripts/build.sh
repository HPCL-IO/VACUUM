#!/bin/bash
# On the bench machine: build every entry, then the runner image.
set -euo pipefail
cd "$(dirname "$0")/.."
for dir in entries/*/; do
	name=$(basename "$dir")
	echo "== $name"
	docker build -q -t "vacuum-$name" "$dir"
done
docker build -t vacuum .
