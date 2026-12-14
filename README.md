<div align="center">

# VACUUM

**A web framework benchmark that measures the framework, not the box it runs on.**

[![check](https://img.shields.io/github/actions/workflow/status/HPCL-IO/VACUUM/check.yml?branch=main&style=for-the-badge&label=check&logo=githubactions&logoColor=white&labelColor=121212)](https://github.com/HPCL-IO/VACUUM/actions/workflows/check.yml)
[![results](https://img.shields.io/badge/results-hpcl.io%2Fvacuum-d1001c?style=for-the-badge&labelColor=121212)](https://hpcl.io/vacuum)
[![round](https://img.shields.io/badge/round-VAC--20261214--050029-d1001c?style=for-the-badge&labelColor=121212)](results/20261214-050029.json)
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

Results live at **https://hpcl.io/vacuum**. A new round runs there every day at
00:00 UTC, with a progress bar while it's at it, and goes on the page when it's
whole: a round with a failed or missing run stays off. The page's revision
history links the raw JSON of every round; the ones this README talks about are
also in [`results/`](results).

## A round up close

The site has today's round. This one is
[20261214-050029](results/20261214-050029.json), the first with the unpipelined
test: an 8 vCPU AMD EPYC 9354 (KVM), Linux 6.8, each server on one core at its
best connection count, `wrk` on five others, five runs a cell. The datasheet at
[hpcl.io/vacuum](https://hpcl.io/vacuum) adds scaling, latency, the counters and
a perf profile of every entry.

| # | plaintext, 16 deep | VRPS | cycles/req | plaintext, one at a time | VRPS | cycles/req | json | VRPS | cycles/req |
|--:|---|--:|--:|---|--:|--:|---|--:|--:|
| 1 | Tachyon | 428M | 1,932 | Tachyon | 31.8M | 28,432 | Tachyon | 32.7M | 26,047 |
| 2 | FaF | 389M | 2,355 | FaF | 29.4M | 32,377 | Valk | 28.6M | 30,677 |
| 3 | pico.v (C port) | 342M | 2,718 | Valk | 28.9M | 32,461 | Plod | 27.8M | 31,923 |
| 4 | libreactor | 333M | 2,538 | viltrum | 28.6M | 31,700 | pico.v (C port) | 27.5M | 32,881 |
| 5 | Plod | 321M | 2,821 | Plod | 27.6M | 32,029 | viltrum | 27.3M | 32,547 |
| 6 | Valk | 298M | 3,174 | libreactor | 26.6M | 33,669 | Aegon | 27.1M | 33,574 |
| 7 | Aegon | 281M | 3,151 | pico.v (C port) | 26.6M | 37,234 | libreactor | 25.8M | 34,685 |
| 8 | viltrum | 276M | 3,345 | ntex | 24.8M | 35,626 | ntex | 25.2M | 36,669 |
| 9 | ntex | 191M | 4,993 | Aegon | 24.8M | 34,703 | Sober | 20.2M | 44,106 |
| 10 | Sober | 179M | 5,335 | Sober | 20.0M | 44,355 |  |  |  |

Tachyon 0.3.1 has the best median in all eighteen cells: 6 to 13% ahead of the
next one in pipelined plaintext, 6 to 18% one request at a time, 11 to 20% in
json. The rank test (see [Needs](#needs)) signs off on seventeen of them. The
eighteenth, pipelined plaintext on two cores at 16 connections each, is +6% at
p = 0.16, so the datasheet calls Tachyon and FaF level there.

One request at a time, the kernel takes 99% of the cycles of both. FaF's own
code is the leaner of the two, 258 user-space cycles a request to Tachyon's 286,
but it makes two system calls for each request where Tachyon makes one for every
57, and the bill comes to 32,377 cycles against 28,432. FaF has no `/json`.

The box had a slower day than on the 11th: every entry came out 4 to 7% below
[that round](results/20261211-021418.json), the same builds on the same
machine. Compare entries inside a round, not across rounds. Two things about
this machine shaped how a round runs:

- The host moves this VM's vCPUs between core complexes every few seconds. A
  cache line between two vCPUs takes 55 ns one moment and 650 ns the next, and
  runs back to back gave an entry whatever stretch it landed in. So everyone
  gets a first run of each cell before anyone gets a second.
- The timed run right after a counted one came out slow. In round
  [20261210-231732](results/20261210-231732.json) it was the slowest of its
  cell for Tachyon in six cells out of eight, where chance gives about three.
  So the counters wait until every timed run is done.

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
same cores, and every published round's raw JSON is there to download, the good
days and the bad ones. If you find something that favours one entry, open an
issue. We'd rather lose a round than win a rigged one.

## Layout

```
entries/<name>/     entry.json and a Dockerfile that builds /out/server
harness/            vacuum.py runs the matrix; pmu.py, cpustat.py, verify.py are its parts
scripts/            build the images, run the matrix, check one entry
site/               the results page; build.py feeds it a results file
results/            the JSON of every round this README talks about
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
