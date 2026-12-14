# Adding a framework

Everything about an entry lives in `entries/<name>/`. Pick a short lower-case
name: letters, digits, `.`, `_` and `-`. Then add one line to the top
`Dockerfile`, next to the others:

```
COPY --from=vacuum-<name> /out/ /opt/vacuum/<name>/
```

## The files

**`Dockerfile`.** Its last stage holds the server binary at `/out/server`,
usually `FROM scratch` and one `COPY`. The binary runs in a Debian trixie
image, so build it there, on anything with an older glibc, or statically.

Fetch the framework from its public repo at a fixed commit or release tag,
never a branch: a run next month has to measure the same code. Changes to
upstream go in the Dockerfile or in a patch file next to it, where anyone can
read them. Build flags are yours to pick; `-march=native` is fine, since every
entry is built on the machine it runs on.

**`entry.json`:**

| key | what |
|---|---|
| `display` | the name on the page |
| `language`, `engine` | say `"Rust"` and `"io_uring"` |
| `url` | the framework's home |
| `tests` | `["plaintext", "unpipelined", "json"]`, or just the ones it implements |
| `env` | environment for the server: `{k}` becomes the number of cores it gets, `{cpus}` their list. `{"WORKERS": "{k}"}` |
| `per_core` | `true` starts one process per core instead of one process |
| `notes` | what a reader should know: patches, build choices |
| `limits` | optional `[[parameter, value, note]]` rows for the datasheet |

The server always runs under `taskset` on its cores. Tell it how many it has
through `env` or `per_core`: threads beyond that only fight over the same cores.

## What the server must do

- Listen on port 8080 and speak HTTP/1.1 with keep-alive.
- For the `plaintext` test, take at least 16 pipelined requests in one write and
  answer them in order. `unpipelined` is the same `/plaintext` with one request
  at a time, so a server that doesn't pipeline enters that one and skips the
  first.
- `GET /plaintext`: 200, `Content-Type: text/plain`, body `Hello, World!`.
- `GET /json`: 200, `Content-Type: application/json`, body
  `{"message":"Hello, World!"}`, from an object made and serialized for that
  request. Bytes kept from the last request don't count.
- Every response carries `Content-Length`, `Server`, and a `Date` that is right
  to the second.
- Leave the machine alone. The run is privileged because perf needs it, not so
  an entry can change sysctls, IRQ affinity, CPU frequency or anything else
  outside its own process.

Busy polling is allowed and costs what it costs: a spinning core is a busy core,
and VRPS divides by busy time. The harness checks the answers before every run
(`harness/verify.py`).

## Check it

On Linux with Docker:

```
scripts/check.sh <name>
```

It builds the entry, puts it in the runner image and gives it a short run on one
core. CI runs the same thing on every pull request that touches an entry. The
numbers it prints are noise; passing is the point.

## Official runs

A round runs every day at 00:00 UTC on the reference machine, the one the
latest datasheet names, with the full matrix: several server core counts, 16,
64 and 256 connections per core, five timed runs per point, taken in rounds
across every entry, and one more for the counters after all of them. It goes
onto https://hpcl.io/vacuum, raw JSON included, if every run of every entry
came through. A merged entry joins once its image is built on that machine,
usually for the next round. If your framework has a setting that matters for
the run, say so in the pull request.
