#!/usr/bin/env python3
"""Put a results file where the site reads it.

    site/build.py [results/latest.json]

Writes site/data/latest.json (the file as is), site/data/latest.js (the
medians as a script, so the page also opens straight from disk) and a
round-<id>.json for every official round next to the file, which the
revision history links to."""

import json
import os
import shutil
import statistics
import sys

here = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "..", "results", "latest.json")
with open(src) as f:
    raw = f.read()
run = json.loads(raw)
# every single run stays in the raw file; the page gets the medians plus
# the spread over runs (the MIN and MAX columns of its tables)
SPREAD = ("vrps", "rps", "latency_p99_ms")
PER_REQ = ("cycles", "cycles_user", "instructions", "instructions_user", "syscalls",
           "context_switches", "cache_misses", "branch_misses")
for cell in run.get("results", []):
    reps = cell.pop("reps", None) or []
    # PMU numbers come from an untimed run of their own (older files: from the reps)
    counted = cell.pop("counted", None) or reps
    med = cell.setdefault("median", {})
    # pipelined, wrk often prints a 99th percentile of 0.00us; drop those (older files kept them)
    bad = [r for r in reps if r.get("latency_p99_ms") is not None and r.get("latency_p50_ms")
           and r["latency_p99_ms"] < r["latency_p50_ms"]]
    for r in bad:
        r["latency_p99_ms"] = None
    if bad:
        good = [r["latency_p99_ms"] for r in reps if r.get("latency_p99_ms") is not None]
        med["latency_p99_ms"] = statistics.median(good) if good else None
    for key in SPREAD:
        vals = [r[key] for r in reps if r.get(key) is not None]
        if vals:
            med[key + "_min"], med[key + "_max"] = min(vals), max(vals)
    for key in PER_REQ:
        vals = [r[key] / r["requests"] for r in counted if r.get(key) is not None and r.get("requests")]
        if vals:
            med[key + "_per_req_min"], med[key + "_per_req_max"] = min(vals), max(vals)
    med["reps"] = len(reps)
    # each run's VRPS, for the page's rank test between two rows
    med["vrps_runs"] = [round(r["vrps"]) for r in reps if r.get("vrps") is not None]
# headline rows copy their cell's medians; keep them in step with the fix above
cells = {(c["entry"], c["test"], c["k"], c["conns"]): c["median"] for c in run.get("results", [])}
for h in run.get("headline", []):
    m = cells.get((h["entry"], h["test"], h["k"], h["conns"]))
    if m is not None and "latency_p99_ms" in h:
        h["latency_p99_ms"] = m.get("latency_p99_ms")
# the revision history: every official round next to this one (results/YYYYMMDD-HHMMSS.json)
out = os.path.join(here, "data")
os.makedirs(out, exist_ok=True)


def summary(r):
    # a year of daily rounds: keep the line the page shows, not the round
    return {
        "id": r["id"], "date": r["date"], "machine": r["machine"].get("label") or r["machine"].get("cpu"),
        "entries": sorted(r["entries"]), "tests": sorted({c["test"] for c in r.get("results", [])}),
        "points": len(r.get("results", [])),
    }


history = {run["id"]: summary(run)}
folder = os.path.dirname(os.path.abspath(src))
for name in sorted(os.listdir(folder)):
    stem = name[:-5]
    if not (name.endswith(".json") and len(stem) == 15 and stem[8] == "-" and stem.replace("-", "").isdigit()):
        continue
    with open(os.path.join(folder, name)) as f:
        r = json.load(f)
    history[r["id"]] = summary(r)
    history[r["id"]]["raw"] = f"round-{r['id']}.json"
    copy = os.path.join(out, f"round-{r['id']}.json")
    if not os.path.exists(copy):
        shutil.copyfile(os.path.join(folder, name), copy)
run["history"] = [h for _, h in sorted(history.items())]
with open(os.path.join(out, "latest.json"), "w") as f:
    f.write(raw)
text = json.dumps(run, separators=(",", ":"))
with open(os.path.join(out, "latest.js"), "w") as f:
    f.write("window.VACUUM_DATA = " + text.replace("</", "<\/") + ";\n")
print(f"{src} -> {out}")
