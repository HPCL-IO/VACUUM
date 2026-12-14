<div align="center">

# VACUUM

**A web framework benchmark that measures the framework, not the box it runs on.**

[![check](https://img.shields.io/github/actions/workflow/status/HPCL-IO/VACUUM/check.yml?branch=main&style=for-the-badge&label=check&logo=githubactions&logoColor=white&labelColor=121212)](https://github.com/HPCL-IO/VACUUM/actions/workflows/check.yml)
[![results](https://img.shields.io/badge/results-hpcl.io%2Fvacuum-d1001c?style=for-the-badge&labelColor=121212)](https://hpcl.io/vacuum)
[![round](https://img.shields.io/badge/round-VAC--20261211--021418-d1001c?style=for-the-badge&labelColor=121212)](results/20261211-021418.json)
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

There are three tests, and an entry runs the ones it implements:

| test | what wrk sends | what it shows |
|---|---|---|
| `plaintext` | `/plaintext`, 16 requests in one write | the server's own cost: one trip through the kernel serves 16 requests |
| `unpipelined` | `/plaintext`, one request at a time | what browsers and most proxies do; nearly all of the bill is the kernel's |
| `json` | `/json`, one request at a time | the same, plus an object built and serialized per request |

Results live at **https://hpcl.io/vacuum**, and the raw JSON of every published
run is in [`results/`](results).

## Latest round

VAC-20261211-021418 on an 8 vCPU AMD EPYC 9354 (KVM), Linux 6.8. Each server on
one core at its best connection count, `wrk` on five others, five runs a cell.
The datasheet at [hpcl.io/vacuum](https://hpcl.io/vacuum) has the rest:
scaling, latency, the counters, and a perf profile of every entry.

| # | plaintext, 16 deep | VRPS | cycles/req | json | VRPS | cycles/req |
|--:|---|--:|--:|---|--:|--:|
| 1 | Tachyon | 454M | 2,124 | Tachyon | 34.2M | 27,473 |
| 2 | FaF | 427M | 2,311 | Valk | 30.7M | 31,836 |
| 3 | libreactor | 359M | 2,757 | viltrum | 29.9M | 32,108 |
| 4 | pico.v (C port) | 357M | 2,869 | Plod | 29.4M | 32,480 |
| 5 | Plod | 328M | 2,591 | Aegon | 28.3M | 34,612 |
| 6 | Valk | 310M | 2,886 | pico.v (C port) | 28.1M | 34,585 |
| 7 | Aegon | 299M | 3,118 | libreactor | 27.3M | 35,614 |
| 8 | viltrum | 294M | 3,293 | ntex | 26.3M | 37,541 |
| 9 | ntex | 199M | 4,828 | Sober | 21.4M | 45,459 |
| 10 | Sober | 181M | 5,444 | | | |

Five runs a cell now, up from three, for every entry. The round before this
one, [20261211-002912](results/20261211-002912.json), ended its closest cell
inside FaF's own spread: FaF's three runs there went from 414M to 479M, and a
median of three can't call a 2% gap on a host that moves its vCPUs around.
The datasheet's tie rule changed with it, to a rank test on the runs (see
[Needs](#needs)): that headline scores p = 0.5 on it, a tie by any rule.

The timed runs still go in rounds: everyone's first run of each cell before
anyone's second, the order flipping every round. The counters and the profiles
get a pass of their own after the last timed run. Two reasons, both found on
this machine:

- The host moves this VM's vCPUs between core complexes every few seconds. A
  cache line between two vCPUs takes 55 ns one moment and 650 ns the next, and
  runs back to back gave an entry whatever stretch it landed in.
- The timed run right after a counted one came out slow. In round
  [20261210-231732](results/20261210-231732.json) it was the slowest of its
  cell for Tachyon in six cells out of eight, where chance gives about three.

Tachyon 0.3.1, the same commit as last round, takes all twelve cells. On one
core in plaintext it does 454M to FaF's 427M, both at 256 connections, 6%
ahead; its own five runs there went from 430M to 512M, FaF's from 393M to
450M. Cell for cell, Tachyon leads plaintext by 6 to 11% on one core and 4 to
12% on two, and json by 9 to 21%. In three of the six plaintext cells its
slowest run beats FaF's fastest, and on the rank test every one of its twelve
leads holds at p = 0.016 or better. Per request it spends 2,124 cycles where FaF
spends 2,311, and in json 274 user-space cycles where the next lowest spends
1,205, with one system call per 185 requests. FaF has no `/json`.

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

`scripts/run.sh` takes every `vacuum.py` option. The defaults: all three tests,
1, 2 and 4 server cores, 16, 64 and 256 connections per server core, five 8-second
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
  cell, in a pass of their own after every timed run of every entry: in a VM
  they cost some servers far more than others, and the run right after a
  counted one came out slow.
- Timed runs go in rounds: every entry gets its first run of each cell before
  anyone gets a second, and the order flips every round. A shared host changes
  under the guest by the minute, and rounds hand that to everyone alike.
- One entry is ahead of another only when an exact one-sided rank test
  (Mann-Whitney) on their runs says so at 5%; short of that the datasheet
  calls them level. It used to call them level whenever their slowest and
  fastest runs overlapped, but more runs widen both ranges, so more data meant
  more ties.
- A quiet machine. Anything else on the server's cores lands in its busy time.

## License

MIT or Apache-2.0, at your option. Code that came from elsewhere keeps its own
license; [NOTICE](NOTICE) lists it.
