#!/bin/bash
# Build one entry and put it through a short run: what CI does for every pull request.
#   scripts/check.sh <entry> [more vacuum.py options]
# Needs Linux and Docker. The numbers it prints mean nothing; passing is the point.
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?entry name}
shift
[[ $name =~ ^[a-z0-9][a-z0-9_.-]*$ ]] || { echo "entry names are lower case letters, digits, '.', '_' and '-'"; exit 1; }
[ -f "entries/$name/entry.json" ] || { echo "no entries/$name/entry.json"; exit 1; }
# VACUUM_CPUS=4-7 keeps the builds and the run on those CPUs, for a box that serves
# other things (with the classic builder: BuildKit ignores --cpuset-cpus)
slice=()
if [ -n "${VACUUM_CPUS:-}" ]; then
	export DOCKER_BUILDKIT=0
	slice=(--cpuset-cpus="$VACUUM_CPUS")
fi
docker build "${slice[@]}" -t "vacuum-$name" "entries/$name"
docker build "${slice[@]}" -t "vacuum-check-$name" --build-arg ENTRY="$name" -f scripts/check.Dockerfile .
# a short run on one server core: the harness checks the answers first, then puts wrk on it
exec docker run --rm --privileged --network none "${slice[@]}" "vacuum-check-$name" \
	--entries "$name" --cores 1 --conns 16,64 --reps 1 --duration 3 --warmup 1 --profile 0 --strict "$@"
