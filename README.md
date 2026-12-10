<div align="center">

# VACUUM

**A web framework benchmark that measures the framework, not the box it runs on.**

[![check](https://img.shields.io/github/actions/workflow/status/HPCL-IO/VACUUM/check.yml?branch=main&style=for-the-badge&label=check&logo=githubactions&logoColor=white&labelColor=121212)](https://github.com/HPCL-IO/VACUUM/actions/workflows/check.yml)
[![results](https://img.shields.io/badge/results-hpcl.io%2Fvacuum-d1001c?style=for-the-badge&labelColor=121212)](https://hpcl.io/vacuum)
[![round](https://img.shields.io/badge/round-VAC--20261210--195553-d1001c?style=for-the-badge&labelColor=121212)](results/20261210-195553.json)
[![entries](https://img.shields.io/badge/entries-10-ebebeb?style=for-the-badge&labelColor=121212)](entries)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-00b894?style=for-the-badge&labelColor=121212)](CONTRIBUTING.md)
[![license](https://img.shields.io/badge/license-MIT%20%7C%20Apache--2.0-ebebeb?style=for-the-badge&labelColor=121212)](#license)

![Linux 6.0+](https://img.shields.io/badge/Linux-6.0%2B-121212?style=flat-square&logo=linux&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-runner-121212?style=flat-square&logo=docker&logoColor=white)
![load: wrk](https://img.shields.io/badge/load-wrk-121212?style=flat-square)
![counters: perf_event_open](https://img.shields.io/badge/counters-perf__event__open-121212?style=flat-square)
![cores projected: 256](https://img.shields.io/badge/cores%20projected-256-d1001c?style=flat-square)
![NICs harmed: 0](https://img.shields.io/badge/NICs%20harmed-0-00b894?style=flat-square)

<a href="https://hpcl.io/vacuum"><img src="docs/datasheet.webp" alt="The Vacuum datasheet at hpcl.io/vacuum: VRPS-256, the decapped chip, and the round's numbers" width="860"></a>

</div>

Most benchmark numbers depend on the NIC, the switch and how many cores the load
generator gets. Vacuum pins the server to a few cores, puts `wrk` on the rest,
and counts what the server's cores spend per answered request: busy time,
cycles, instructions, syscalls. From that comes one headline number:

**VRPS**, virtual requests per second = 256 × requests ÷ busy core-seconds on
the server's cores. What the framework would serve on 256 free cores if every
core did what one core does here.

Results live at **https://hpcl.io/vacuum**, and the raw JSON of every published
run is in [`results/`](results).

## Latest round

VAC-20261210-195553 on an 8 vCPU AMD EPYC 9354 (KVM), Linux 6.8. Each server on
one core at its best connection count, `wrk` on five others, three runs a cell.
The datasheet at [hpcl.io/vacuum](https://hpcl.io/vacuum) has the rest:
scaling, latency, the counters, and a perf profile of every entry.

| # | plaintext, 16 deep | VRPS | cycles/req | json | VRPS | cycles/req |
|--:|---|--:|--:|---|--:|--:|
| 1 | Tachyon | 472M | 2,167 | Tachyon | 35.0M | 28,002 |
| 2 | FaF | 422M | 2,325 | Valk | 32.6M | 31,156 |
| 3 | libreactor | 373M | 2,500 | Plod | 30.2M | 30,997 |
| 4 | pico.v (C port) | 369M | 2,705 | viltrum | 29.2M | 33,889 |
| 5 | Plod | 328M | 2,835 | libreactor | 28.5M | 35,137 |
| 6 | Valk | 319M | 2,934 | pico.v (C port) | 28.2M | 34,243 |
| 7 | Aegon | 301M | 3,285 | Aegon | 27.6M | 34,714 |
| 8 | viltrum | 288M | 3,088 | ntex | 26.0M | 36,683 |
| 9 | ntex | 198M | 4,834 | Sober | 21.8M | 44,259 |
| 10 | Sober | 181M | 5,340 | | | |

Tachyon 0.3.0 is new this round. It now batches its answers into one trip into
the kernel per loop and sends them grouped by the CPU each client's packets
arrive on, so a client thread wakes once for a pile of answers. On this machine
that matters more than it looks: every wake-up is an interrupt between vCPUs,
and in a KVM guest each one is an exit to the host that the guest still counts
as busy time.

The spread, so nobody has to take the order on faith: Tachyon's three plaintext
runs (456M to 484M) all clear FaF's best (429M), and its slowest json run
(34.4M) beats Valk's fastest (32.9M). On two cores Tachyon leads five of the six
cells; at 16 connections a core FaF takes plaintext, 439M to 428M, inside the
runs' spread. Two more things the counters show: Tachyon spends 276 user-space
cycles per json request where the next server spends 1,235, and makes about one
system call per 140 json requests. FaF has no `/json`.

Linux 6.8 as Ubuntu ships it refuses to register an io_uring buffer ring unless
a reserved field is non-zero. Tachyon and Valk retry with the field set;
[`entries/aegon/pbuf.patch`](entries/aegon/pbuf.patch) and
[`entries/plod/uring.patch`](entries/plod/uring.patch) give Aegon and goose-http
the same retry, without which Aegon never answers and goose-http silently falls
back to epoll. Sober would need its compiler rebuilt; on one core it uses epoll
by design, so only its two-core numbers pay for it. BT-YE isn't here because it
speaks only HTTP/2, and Vacuum measures HTTP/1.1, what a proxy speaks to the
server behind it.

## Think yours is faster?

Send it. A pull request with `entries/<name>/` is all it takes;
[CONTRIBUTING.md](CONTRIBUTING.md) says what the server has to do and how to
check it before you push. CI builds every entry a pull request touches and puts
it through the same check. Official numbers come from rounds on the reference
machine, never from CI.

## Who keeps it

The people who keep Vacuum also write Tachyon, one of the entries. So nothing
that decides a number lives outside this repo: every entry builds from its
public repo at a pinned commit, all of them go through the same harness on the
same cores, and every published run's raw JSON is committed. If you find
something that favours one entry, open an issue. We'd rather lose a round than
win a rigged one.

## Layout

```
entries/<name>/     entry.json and a Dockerfile that builds /out/server
harness/            vacuum.py runs the matrix; pmu.py, cpustat.py, verify.py are its parts
scripts/            build the images, run the matrix, check one entry
site/               the results page; build.py feeds it a results file
results/            one JSON per published run
```

## Run it

```
scripts/build.sh
scripts/run.sh --machine "8 vCPU EPYC 9354, KVM"
site/build.py results/<run>.json
```

`scripts/run.sh` takes every `vacuum.py` option. The defaults: plaintext and json,
1, 2 and 4 server cores, 16, 64 and 256 connections per server core, three 8-second
runs per point after a 3-second warm-up, and a 5-second `perf record` per entry
and test at its best point. A quick look:

```
scripts/run.sh --entries tachyon,faf --tests plaintext --cores 1 --reps 1
```

On a machine that does other work, `VACUUM_CPUS=2-7 scripts/run.sh ...` keeps the
whole run on those CPUs: the server gets the first ones, `wrk` the rest.

Outside the image (on a dev box with the binaries already built), point the
harness at them:

```
python3 harness/vacuum.py --bins bins.json --profile 0
```

with `bins.json` like `{"tachyon": "/path/to/tachyon", ...}`.

## Needs

- Linux 6.0 or newer for Tachyon (multishot recv on io_uring).
- Root, or `perf_event_paranoid` at 0 or below, for the counters; the container
  runs `--privileged` for that and for `perf record`. Without a PMU the run still
  works and the cycle columns stay empty. The counters get one untimed run per
  cell after the timed ones: in a VM they cost some servers far more than others.
- A quiet machine. Anything else on the server's cores lands in its busy time.

## License

MIT or Apache-2.0, at your option. Code that came from elsewhere keeps its own
license; [NOTICE](NOTICE) lists it.
