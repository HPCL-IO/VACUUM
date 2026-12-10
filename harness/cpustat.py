"""Per-CPU time from /proc/stat, in seconds."""

import os

TICK = os.sysconf("SC_CLK_TCK")


def parse_cpus(spec):
    """'0-2,5' -> [0, 1, 2, 5]"""
    out = []
    for part in str(spec).split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-")
            out.extend(range(int(a), int(b) + 1))
        else:
            out.append(int(part))
    return out


def snapshot(cpus):
    """{cpu: (user, kernel, idle, steal)} for the given CPUs."""
    want = set(cpus)
    out = {}
    with open("/proc/stat") as f:
        for line in f:
            if not line.startswith("cpu") or line.startswith("cpu "):
                continue
            name, *vals = line.split()
            n = int(name[3:])
            if n not in want:
                continue
            v = [int(x) for x in vals] + [0] * 10
            user, nice, system, idle, iowait, irq, softirq, steal = v[:8]
            out[n] = (user + nice, system + irq + softirq, idle + iowait, steal)
    return out


def delta(a, b):
    """Busy time between two snapshots, summed over CPUs."""
    user = kernel = idle = steal = 0
    for cpu in a:
        u0, k0, i0, s0 = a[cpu]
        u1, k1, i1, s1 = b[cpu]
        user += u1 - u0
        kernel += k1 - k0
        idle += i1 - i0
        steal += s1 - s0
    return {
        "user_s": user / TICK,
        "kernel_s": kernel / TICK,
        "busy_s": (user + kernel) / TICK,
        "idle_s": idle / TICK,
        "steal_s": steal / TICK,
    }
