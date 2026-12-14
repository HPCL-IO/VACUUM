#!/bin/bash
# On the bench machine: run the harness in the image. Arguments go to vacuum.py.
#   scripts/run.sh --machine "8 vCPU EPYC 9354"           full matrix
#   scripts/run.sh --entries tachyon,faf --cores 1 --reps 1
# --network none: the container gets only its own loopback, nothing else
# talks to the server. --privileged: CPU-wide perf counters and perf record.
# VACUUM_CPUS=4-7 keeps the whole run on those CPUs (server first, wrk the rest),
# so a box that serves other things keeps its other cores.
# VACUUM_STATUS=<dir> keeps status.json there while the round runs: how far it is
# and how long it has left, for the bar on the results page. VACUUM_NAME names the
# container.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p results
status=()
if [ -n "${VACUUM_STATUS:-}" ]; then
	status=(-v "$VACUUM_STATUS:/vacuum/status")
	set -- --status /vacuum/status/status.json "$@"
fi
exec docker run --rm ${VACUUM_NAME:+--name=$VACUUM_NAME} --privileged --network none ${VACUUM_CPUS:+--cpuset-cpus=$VACUUM_CPUS} \
	-v "$PWD/results:/vacuum/results" "${status[@]}" vacuum "$@"
