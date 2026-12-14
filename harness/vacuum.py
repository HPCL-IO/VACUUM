#!/usr/bin/env python3
"""Vacuum: what a web framework costs per request, and what it would pull on
256 free cores.

The server gets the first k CPUs it may use, wrk gets the rest. While wrk runs, we count
busy time on the server CPUs only. PMU events get a run of their own: in a VM a
counting PMU slows some servers by a third and others by a tenth, so it stays
out of the runs that are timed, and comes after all of them. The timed runs go in
rounds over every entry, the order flipping each round, so a good or bad stretch
on a shared host lands on everyone. Everything is divided by the requests wrk got
answers to, so the machine's own size drops out:

    VRPS = 256 * requests / busy core-seconds on the server CPUs
"""

import argparse
import datetime
import json
import os
import platform
import re
import resource
import shutil
import signal
import socket
import statistics
import subprocess
import sys
import time

import cpustat
import pmu
import verify

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
VIRTUAL_CORES = 256

PLAIN = "Accept: text/plain,text/html;q=0.9,application/xhtml+xml;q=0.9,application/xml;q=0.8,*/*;q=0.7"
# the path wrk asks for, its Accept header, and whether it sends --depth requests
# in one write. Only "plaintext" pipelines; the other two wait for each answer.
TESTS = {
    "plaintext": ("/plaintext", PLAIN, True),
    "unpipelined": ("/plaintext", PLAIN, False),
    "json": ("/json", PLAIN.replace("text/plain", "application/json"), False),
}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- the machine

def machine_info(label):
    model = ""
    flags = ""
    with open("/proc/cpuinfo") as f:
        for line in f:
            if line.startswith("model name") and not model:
                model = line.split(":", 1)[1].strip()
            if line.startswith("flags") and not flags:
                flags = line.split(":", 1)[1]
    with open("/proc/meminfo") as f:
        mem_kb = int(f.readline().split()[1])
    return {
        "label": label,
        "cpu": model,
        "cpus": len(os.sched_getaffinity(0)),
        "cpus_total": os.cpu_count(),
        "virtualized": " hypervisor " in f" {flags} ",
        "avx512": " avx512f " in f" {flags} ",
        "kernel": platform.release(),
        "mem_gb": round(mem_kb / 1048576),
    }


# ---------------------------------------------------------------- entries

def load_entries(names, bins):
    found = {}
    edir = os.path.join(ROOT, "entries")
    for name in sorted(os.listdir(edir)):
        path = os.path.join(edir, name, "entry.json")
        if not os.path.exists(path) or (names and name not in names):
            continue
        with open(path) as f:
            e = json.load(f)
        for key in ("display", "language", "engine", "url", "tests"):
            if not e.get(key):
                sys.exit(f"{path}: no {key}")
        if set(e["tests"]) - set(TESTS):
            sys.exit(f"{path}: tests are {', '.join(TESTS)}, not {sorted(set(e['tests']) - set(TESTS))}")
        e["name"] = name
        e["bin"] = bins.get(name, f"/opt/vacuum/{name}/server")
        found[name] = e
    missing = set(names or ()) - set(found)
    if missing:
        sys.exit(f"no such entries: {', '.join(sorted(missing))}")
    return found


def cpu_list(cpus):
    return ",".join(map(str, cpus))


class Server:
    """An entry pinned to some CPUs. Each process gets its own session so the
    whole tree, forked workers included, goes down with one killpg."""

    def __init__(self, entry, cpus, logpath):
        self.entry = entry
        self.cpus = cpus
        self.logpath = logpath
        self.procs = []

    def start(self):
        e = self.entry
        env = dict(os.environ)
        subst = {"{k}": str(len(self.cpus)), "{cpus}": cpu_list(self.cpus)}
        for key, val in e.get("env", {}).items():
            for a, b in subst.items():
                val = val.replace(a, b)
            env[key] = val
        logf = open(self.logpath, "ab")
        # one process per core for servers that scale by running copies
        groups = [[c] for c in self.cpus] if e.get("per_core") else [self.cpus]
        for cpus in groups:
            cmd = ["taskset", "-c", cpu_list(cpus), e["bin"]] + e.get("args", [])
            self.procs.append(subprocess.Popen(
                cmd, env=env, stdout=logf, stderr=logf, stdin=subprocess.DEVNULL,
                start_new_session=True, preexec_fn=_server_limits,
            ))
        logf.close()
        deadline = time.time() + 15
        while time.time() < deadline:
            if any(p.poll() is not None for p in self.procs):
                raise RuntimeError(f"{e['name']} exited, see {self.logpath}")
            if _answers():
                time.sleep(0.3)  # let every worker get to its accept loop
                return
            time.sleep(0.1)
        raise RuntimeError(f"{e['name']} did not answer on :8080 in 15 s")

    def pids(self):
        """Every process of the entry, forked workers included."""
        sids = {p.pid for p in self.procs}
        out = []
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            try:
                with open(f"/proc/{pid}/stat") as f:
                    fields = f.read().rsplit(")", 1)[1].split()
                if int(fields[3]) in sids:  # session id
                    out.append(int(pid))
            except (OSError, IndexError, ValueError):
                pass
        return out

    def tids(self):
        out = []
        for pid in self.pids():
            try:
                out += [int(t) for t in os.listdir(f"/proc/{pid}/task")]
            except OSError:
                pass
        return out

    def shape(self):
        """How many processes and threads the entry runs."""
        return {"processes": len(self.pids()), "threads": len(self.tids())}

    def stop(self):
        for p in self.procs:
            try:
                os.killpg(p.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        deadline = time.time() + 3
        for p in self.procs:
            try:
                p.wait(max(0.1, deadline - time.time()))
            except subprocess.TimeoutExpired:
                pass
        for p in self.procs:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            p.wait()
        self.procs = []
        deadline = time.time() + 10
        while _answers() and time.time() < deadline:
            time.sleep(0.1)


def _server_limits():
    resource.setrlimit(resource.RLIMIT_NOFILE, (1 << 20, 1 << 20))
    resource.setrlimit(resource.RLIMIT_STACK, (resource.RLIM_INFINITY, resource.RLIM_INFINITY))


def _answers():
    try:
        with socket.create_connection(verify.HOST, timeout=0.5) as s:
            s.sendall(verify.PLAINTEXT)
            return s.recv(16).startswith(b"HTTP/1.1")
    except OSError:
        return False


# ---------------------------------------------------------------- load

def wrk_cmd(args, test, conns, load_cpus, seconds):
    threads = max(1, min(len(load_cpus), conns))
    path, accept, piped = TESTS[test]
    cmd = [
        "taskset", "-c", cpu_list(load_cpus), args.wrk,
        "-H", "Host: tfb-server", "-H", accept, "-H", "Connection: keep-alive",
        "--latency", "-d", f"{seconds}s", "-c", str(conns), "-t", str(threads), "--timeout", "8",
        f"http://127.0.0.1:8080{path}",
    ]
    if piped and args.depth > 1:
        cmd += ["-s", os.path.join(HERE, "pipeline.lua"), "--", str(args.depth)]
    return cmd


UNITS = {"us": 1e-3, "ms": 1.0, "s": 1e3, "m": 6e4}


def parse_wrk(out):
    r = {}
    m = re.search(r"(\d+) requests in ([\d.]+)(\w+),", out)
    if not m:
        raise RuntimeError("wrk printed no totals:\n" + out[-500:])
    r["requests"] = int(m.group(1))
    r["seconds"] = float(m.group(2)) * {"us": 1e-6, "ms": 1e-3, "s": 1.0, "m": 60.0}[m.group(3)]
    m = re.search(r"Socket errors: connect (\d+), read (\d+), write (\d+), timeout (\d+)", out)
    r["socket_errors"] = sum(map(int, m.groups())) if m else 0
    m = re.search(r"Non-2xx or 3xx responses: (\d+)", out)
    r["non_2xx"] = int(m.group(1)) if m else 0
    for pct in ("50", "99"):
        m = re.search(rf"^\s+{pct}%\s+([\d.]+)(us|ms|s|m)\s*$", out, re.M)
        r[f"latency_p{pct}_ms"] = float(m.group(1)) * UNITS[m.group(2)] if m else None
    # pipelined, wrk often prints a 99th percentile of 0.00us; that's not a measurement
    if r["latency_p99_ms"] is not None and r["latency_p50_ms"] and r["latency_p99_ms"] < r["latency_p50_ms"]:
        r["latency_p99_ms"] = None
    return r


def measure(args, test, conns, server_cpus, load_cpus, counters=None, seconds=None):
    cmd = wrk_cmd(args, test, conns, load_cpus, seconds or args.duration)
    s0, l0 = cpustat.snapshot(server_cpus), cpustat.snapshot(load_cpus)
    t0 = time.monotonic()
    if counters:
        counters.start()
    out = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    if counters:
        counters.stop()
    wall = time.monotonic() - t0
    s1, l1 = cpustat.snapshot(server_cpus), cpustat.snapshot(load_cpus)
    r = parse_wrk(out)
    srv = cpustat.delta(s0, s1)
    load = cpustat.delta(l0, l1)
    r.update(srv)
    r["load_busy_s"] = load["busy_s"]
    r["wall_s"] = wall
    r["util"] = srv["busy_s"] / (wall * len(server_cpus))
    r["load_util"] = load["busy_s"] / (wall * len(load_cpus))
    if counters:
        r.update(counters.read())
    r["rps"] = r["requests"] / r["seconds"]
    r["vrps"] = VIRTUAL_CORES * r["requests"] / r["busy_s"] if r["busy_s"] else None
    return r


# ---------------------------------------------------------------- profile

PERF_LINE = re.compile(r"^\s*([\d.]+)%\s+(\S+)\s+\[([.kujgH])\]\s+(.+?)\s*$")


def demangle(sym):
    """Readable enough Rust v0 names: the identifiers of the path, in order.
    perf leaves _R symbols alone, and a real demangler is not worth a
    dependency here."""
    sym = re.sub(r"::h[0-9a-f]{16}$", "", sym)
    if not sym.startswith("_R"):
        return sym
    s, i, out = sym[2:], 0, []
    while i < len(s):
        c = s[i]
        if c in "CB" or (c == "s" and i + 1 < len(s) and (s[i + 1].isalnum() or s[i + 1] == "_")
                         and i > 0 and s[i - 1] in "CNvtMXY"):
            # crate disambiguator, backref or identifier disambiguator: skip to "_"
            j = s.find("_", i + 1)
            if c == "C":
                if i + 1 < len(s) and s[i + 1] == "s":
                    i = s.find("_", i + 2) + 1
                else:
                    i += 1
                continue
            i = (j + 1) if j >= 0 else len(s)
            continue
        if c.isdigit():
            j = i
            while j < len(s) and s[j].isdigit():
                j += 1
            n = int(s[i:j])
            if j < len(s) and s[j] == "_":
                j += 1
            ident = s[j:j + n]
            if ident and (not out or out[-1] != ident):
                out.append(ident)
            i = j + n
            continue
        i += 1
    return "::".join(out) or sym


def profile(args, test, conns, server_cpus, load_cpus, tmpdir, pids):
    """Where the server CPUs spend their cycles, flat, top symbols. CPU-wide
    if the machine lets us, else the server's processes in user space."""
    data = os.path.join(tmpdir, "perf.data")
    wrk = subprocess.Popen(wrk_cmd(args, test, conns, load_cpus, args.profile + 3),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    scope = "cpu"
    rec = [args.perf, "record", "-q", "-F", "999", "-o", data]
    tries = [rec + ["-C", cpu_list(server_cpus), "--", "sleep", str(args.profile)],
             rec + ["-e", "cycles:u", "-p", ",".join(map(str, pids)), "--", "sleep", str(args.profile)]]
    for n, cmd in enumerate(tries):
        r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if r.returncode == 0:
            scope = "cpu" if n == 0 else "process, user space"
            break
    else:
        wrk.wait()
        raise subprocess.CalledProcessError(r.returncode, cmd)
    wrk.wait()
    rep = subprocess.run([args.perf, "report", "-i", data, "--stdio", "--no-children",
                          "--sort", "dso,sym", "--percent-limit", "0.2", "-q"],
                         capture_output=True, text=True).stdout
    os.unlink(data)
    rows = []
    for line in rep.splitlines():
        m = PERF_LINE.match(line)
        if m:
            rows.append({"pct": float(m.group(1)), "dso": m.group(2),
                         "kernel": m.group(3) == "k", "sym": demangle(m.group(4))})
    return scope, rows[:args.profile_top]


# ---------------------------------------------------------------- summary

KEYS = ("rps", "vrps", "util", "load_util", "busy_s", "user_s", "kernel_s", "steal_s",
        "latency_p50_ms", "latency_p99_ms")
PER_REQ = ("cycles", "instructions", "cycles_user", "instructions_user", "cache_misses",
           "branch_misses", "context_switches", "syscalls")


def summarize(cell):
    reps = cell["reps"]
    med = {}
    for key in KEYS:
        vals = [r[key] for r in reps if r.get(key) is not None]
        med[key] = statistics.median(vals) if vals else None
    counted = cell.get("counted") or reps
    for key in PER_REQ:
        vals = [r[key] / r["requests"] for r in counted if r.get(key) is not None and r["requests"]]
        med[key + "_per_req"] = statistics.median(vals) if vals else None
    if med["instructions_per_req"] and med["cycles_per_req"]:
        med["ipc"] = med["instructions_per_req"] / med["cycles_per_req"]
    elif med["instructions_user_per_req"] and med["cycles_user_per_req"]:
        med["ipc"] = med["instructions_user_per_req"] / med["cycles_user_per_req"]
    if med["cycles_user_per_req"] is not None and med["cycles_per_req"]:
        med["kernel_share"] = 1 - med["cycles_user_per_req"] / med["cycles_per_req"]
    vrps = [r["vrps"] for r in reps if r.get("vrps")]
    if len(vrps) > 1:
        med["vrps_spread"] = (max(vrps) - min(vrps)) / statistics.median(vrps)
    med["errors"] = sum(r["socket_errors"] + r["non_2xx"] for r in reps)
    med["error_rate"] = med["errors"] / max(1, sum(r["requests"] for r in reps))
    cell["median"] = med


def headline(results, cores):
    """Per entry and test: the best VRPS on one core, and how throughput
    holds up as cores are added."""
    best = {}
    for cell in results:
        key = (cell["entry"], cell["test"], cell["k"])
        m = cell["median"]
        # a few sockets dropping at teardown is fine, a server answering garbage is not
        if m["vrps"] and m["error_rate"] < 0.001 and (key not in best or m["vrps"] > best[key]["median"]["vrps"]):
            best[key] = cell
    out = []
    for (entry, test, k), cell in sorted(best.items()):
        if k != min(cores):
            continue
        row = {"entry": entry, "test": test, "k": k, "conns": cell["conns"], **cell["median"]}
        base = cell["median"]["rps"] / k
        row["scaling"] = {}
        for k2 in cores:
            other = best.get((entry, test, k2))
            if other:
                row["scaling"][str(k2)] = {
                    "rps": other["median"]["rps"],
                    "vrps": other["median"]["vrps"],
                    "efficiency": other["median"]["rps"] / (base * k2),
                    "util": other["median"]["util"],
                }
        out.append(row)
    return out


# ---------------------------------------------------------------- progress

class Progress:
    """How far the round has got, in a small JSON file the results page polls.
    Steps are weighed by the seconds they should take, so the percentage is
    time, not a count of cells."""

    def __init__(self, path, stamp, args, conns, steps, first_k):
        self.path, self.stamp = path, stamp
        self.reps = args.reps
        self.timed = args.warmup + 2 + conns * (args.duration + 0.2)
        self.counted = args.warmup + 2 + conns * (max(3, args.duration // 2) + 0.2)
        self.profiled = args.profile + 5 if args.profile else 0
        self.first_k = first_k
        self.total = sum(args.reps * self.timed + self.pass_of(k) for _, _, k in steps)
        self.done = 0.0
        self.t0 = time.time()

    def pass_of(self, k):
        return self.counted + (self.profiled if k == self.first_k else 0)

    def step(self, entry, test, k, run):
        """Called as a step starts. `run` is None in the counters' pass."""
        self.write(state="running", entry=entry, test=test, k=k, run=run, runs=self.reps)

    def finished(self, k, run):
        self.done += self.pass_of(k) if run is None else self.timed

    def write(self, **what):
        if not self.path:
            return
        now = time.time()
        what.update(id=self.stamp, started=int(self.t0), updated=int(now), done=round(self.done / self.total, 4))
        if self.done:
            what["left_s"] = round((now - self.t0) / self.done * (self.total - self.done))
        try:
            with open(self.path + ".tmp", "w") as f:
                json.dump(what, f)
            os.replace(self.path + ".tmp", self.path)
        except OSError as err:
            # the page goes without its bar; the round matters more
            log(f"no progress file: {err}")
            self.path = None


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--entries", help="comma list, default: all")
    ap.add_argument("--tests", default=",".join(TESTS), help="plaintext is pipelined, unpipelined is the same path one request at a time")
    ap.add_argument("--cores", default="1,2,4", help="server core counts")
    ap.add_argument("--conns", default="16,64,256", help="connections per server core")
    ap.add_argument("--depth", type=int, default=16, help="plaintext pipeline depth")
    ap.add_argument("--duration", type=int, default=8)
    ap.add_argument("--warmup", type=int, default=3)
    ap.add_argument("--reps", type=int, default=5)
    ap.add_argument("--profile", type=int, default=5, help="seconds of perf record per entry and test, 0 = off")
    ap.add_argument("--profile-top", type=int, default=40)
    ap.add_argument("--bins", help="JSON {entry: binary path}, for runs outside the image")
    ap.add_argument("--wrk", default="wrk")
    ap.add_argument("--perf", default="perf")
    ap.add_argument("--machine", default="", help="what to call the machine in the results")
    ap.add_argument("--out", default=os.path.join(ROOT, "results"))
    ap.add_argument("--status", help="keep the round's progress in this JSON file, for the results page")
    ap.add_argument("--strict", action="store_true", help="exit 1 if anything failed, for CI")
    args = ap.parse_args()

    bins = {}
    if args.bins:
        with open(args.bins) as f:
            bins = json.load(f)
    entries = load_entries(args.entries.split(",") if args.entries else None, bins)
    tests = args.tests.split(",")
    if set(tests) - set(TESTS):
        sys.exit(f"tests are {', '.join(TESTS)}")
    cores = sorted(int(x) for x in args.cores.split(","))
    per_core = [int(x) for x in args.conns.split(",")]
    # the CPUs this process may use: all of them, or the slice a cpuset gave us
    cpus = sorted(os.sched_getaffinity(0))
    if max(cores) >= len(cpus):
        sys.exit(f"{max(cores)} server cores leave nothing for wrk on {len(cpus)} CPUs")
    if _answers():
        sys.exit("something already answers on :8080")
    if args.profile and not shutil.which(args.perf):
        log(f"no {args.perf}, profiles off")
        args.profile = 0

    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
    os.makedirs(args.out, exist_ok=True)
    logdir = os.path.join(args.out, f"{stamp}-logs")
    os.makedirs(logdir, exist_ok=True)
    resource.setrlimit(resource.RLIMIT_NOFILE, (1 << 20, 1 << 20))

    probe = pmu.Counters([cpus[0]])
    missing = dict(probe.missing)
    probe.close()
    if missing:
        log("CPU-wide counters not available: " + ", ".join(f"{k} ({v})" for k, v in missing.items())
            + "; falling back to the server's threads where possible")

    run = {
        "id": stamp,
        "date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "machine": machine_info(args.machine),
        "settings": {
            "virtual_cores": VIRTUAL_CORES, "cores": cores, "conns_per_core": per_core,
            "depth": args.depth, "duration_s": args.duration, "warmup_s": args.warmup,
            "reps": args.reps, "profile_s": args.profile,
        },
        "counters": None,
        "entries": {},
        "results": [],
        "profiles": [],
        "failures": [],
    }

    for name, e in entries.items():
        run["entries"][name] = {k: e.get(k) for k in ("display", "language", "version", "url", "notes", "engine", "limits")}

    # Timed runs go in rounds: every entry gets its first run of a cell before
    # any gets its second, and the order flips each round. On a shared host the
    # machine under the entries changes by the minute (which host cores the
    # vCPUs land on, what the neighbours do), and rounds spread that over
    # everyone instead of handing one entry a good stretch and the next a bad
    # one. The counters and the profile come last, in a pass of their own:
    # the run right after a counted one came out slow, for some entries more
    # than others.
    order = [(name, test, k) for test in tests for name, e in entries.items()
             if test in e.get("tests", []) for k in cores]
    cells, failed = {}, set()
    progress = Progress(args.status, stamp, args, len(per_core), order, min(cores))

    def serve(name, test, k, body):
        server_cpus, load_cpus = cpus[:k], cpus[k:]
        srv = Server(entries[name], server_cpus, os.path.join(logdir, f"{name}.log"))
        tag = f"{name} {test} k={k}"
        try:
            srv.start()
            problems = verify.check(test, max(args.depth, 2) if TESTS[test][2] else 1)
            if problems:
                raise RuntimeError("verification: " + "; ".join(problems))
            subprocess.run(wrk_cmd(args, test, max(per_core) * k, load_cpus, args.warmup),
                           capture_output=True, check=True)
            body(srv, tag, server_cpus, load_cpus)
        except (RuntimeError, subprocess.CalledProcessError) as err:
            log(f"{tag}: {err}")
            failed.add((name, test, k))
            run["failures"].append({"entry": name, "test": test, "k": k, "error": str(err)[:500]})
        finally:
            srv.stop()

    for rnd in range(args.reps):
        for name, test, k in (order if rnd % 2 == 0 else order[::-1]):
            if (name, test, k) in failed:
                progress.finished(k, rnd)
                continue
            progress.step(entries[name]["display"], test, k, rnd + 1)

            def timed(srv, tag, server_cpus, load_cpus):
                shape = srv.shape()
                for c in per_core:
                    conns = c * k
                    cell = cells.setdefault((name, test, k, conns), {
                        "entry": name, "test": test, "k": k, "conns": conns, "shape": shape,
                        "reps": [], "counted": []})
                    r = measure(args, test, conns, server_cpus, load_cpus)
                    cell["reps"].append(r)
                    log(f"{tag} c={conns} #{rnd + 1}: {r['rps'] / 1e6:.2f}M rps, util {r['util']:.0%}, "
                        f"VRPS {(r['vrps'] or 0) / 1e6:.0f}M"
                        + (f", {r['socket_errors']} socket errors" if r["socket_errors"] else "")
                        + (f", {r['non_2xx']} non-2xx" if r["non_2xx"] else ""))

            serve(name, test, k, timed)
            progress.finished(k, rnd)

    for name, test, k in order:
        if (name, test, k) in failed:
            progress.finished(k, None)
            continue
        progress.step(entries[name]["display"], test, k, None)

        def counted(srv, tag, server_cpus, load_cpus):
            # the PMU's turn, in runs that aren't timed
            counters = pmu.Counters(server_cpus, srv.tids())
            if run["counters"] is None:
                run["counters"] = counters.describe()
            try:
                for c in per_core:
                    cells[(name, test, k, c * k)]["counted"].append(
                        measure(args, test, c * k, server_cpus, load_cpus, counters, max(3, args.duration // 2)))
            finally:
                counters.close()
            if args.profile and k == min(cores):
                mine = [x for key, x in cells.items() if key[:3] == (name, test, k)]
                best = max(mine, key=lambda x: statistics.median(r["vrps"] or 0 for r in x["reps"]))
                prof = {"entry": name, "test": test, "k": k, "conns": best["conns"]}
                try:
                    prof["scope"], prof["top"] = profile(args, test, best["conns"], server_cpus,
                                                          load_cpus, logdir, srv.pids())
                except subprocess.CalledProcessError as err:
                    prof["error"] = f"perf record exited with {err.returncode}"
                    log(f"{tag}: no profile, {prof['error']}")
                run["profiles"].append(prof)

        serve(name, test, k, counted)
        progress.finished(k, None)

    # a cell that failed its last pass keeps the timed runs it had
    for cell in cells.values():
        if cell["reps"]:
            summarize(cell)
            run["results"].append(cell)

    run["headline"] = headline(run["results"], cores)
    path = os.path.join(args.out, f"{stamp}.json")
    with open(path, "w") as f:
        json.dump(run, f, indent=1)
    with open(os.path.join(args.out, "latest.json"), "w") as f:
        json.dump(run, f, indent=1)
    progress.write(state="measured")
    log(f"wrote {path}")
    for row in sorted(run["headline"], key=lambda r: (r["test"], -(r["vrps"] or 0))):
        cyc = row.get("cycles_per_req")
        log(f"{row['test']:11} {row['entry']:12} VRPS {row['vrps'] / 1e6:7.0f}M   "
            + (f"{cyc:6.0f} cycles/req   " if cyc else "")
            + "scaling " + " ".join(f"k={k2}:{s['efficiency']:.0%}" for k2, s in row["scaling"].items()))
    if args.strict and (run["failures"] or not run["results"]):
        sys.exit(f"{len(run['failures'])} failures, {len(run['results'])} results")


if __name__ == "__main__":
    main()
