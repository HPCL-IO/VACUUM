"""CPU-wide counters through perf_event_open, no perf binary needed.

Counts everything that runs on the given CPUs: the server's own code, the
syscalls it makes and the softirq work the kernel does on its behalf. Needs
root (or perf_event_paranoid <= 0). Counters the machine refuses are left out
and reported as None, so a VM without a PMU still gives the software ones.
"""

import ctypes
import os
import struct

libc = ctypes.CDLL(None, use_errno=True)

SYS_PERF_EVENT_OPEN = 298  # x86_64
IOC_ENABLE, IOC_DISABLE, IOC_RESET = 0x2400, 0x2401, 0x2403
FD_CLOEXEC = 8

HW, SW, TRACEPOINT = 0, 1, 2
FMT_ENABLED_RUNNING = 1 | 2

DISABLED = 1 << 0
EXCLUDE_KERNEL = 1 << 5
EXCLUDE_HV = 1 << 6

# name: (type, config, flags)
EVENTS = {
    "cycles": (HW, 0, 0),
    "instructions": (HW, 1, 0),
    "cycles_user": (HW, 0, EXCLUDE_KERNEL),
    "instructions_user": (HW, 1, EXCLUDE_KERNEL),
    "cache_misses": (HW, 3, 0),
    "branch_misses": (HW, 5, 0),
    "context_switches": (SW, 3, 0),
}


def tracepoint_id(name):
    for attempt in range(2):
        for root in ("/sys/kernel/tracing", "/sys/kernel/debug/tracing"):
            try:
                with open(f"{root}/events/{name}/id") as f:
                    return int(f.read())
            except OSError:
                pass
        # a fresh container has the directory but not the filesystem
        if attempt == 0 and os.geteuid() == 0 and os.path.isdir("/sys/kernel/tracing"):
            os.system("mount -t tracefs nodev /sys/kernel/tracing 2>/dev/null")
    return None


def open_event(etype, config, flags, pid, cpu):
    attr = struct.pack(
        "IIQQQQQIIQ",
        etype, 64, config,
        0, 0, FMT_ENABLED_RUNNING,
        flags | DISABLED | EXCLUDE_HV,
        0, 0, 0,
    )
    buf = ctypes.create_string_buffer(attr, 64)
    fd = libc.syscall(SYS_PERF_EVENT_OPEN, buf, pid, cpu, -1, FD_CLOEXEC)
    if fd < 0:
        return None, os.strerror(ctypes.get_errno())
    return fd, None


class Counters:
    """Open once per run, then start() / stop() around the measured window.

    Counts CPU-wide on the server's CPUs. Where the machine does not allow
    that (no root, a locked-down VM), it falls back to the server's own
    threads, and to user space only if the kernel is off limits too. The
    mode says which one it got."""

    def __init__(self, cpus, tids=()):
        self.fds = {}  # name -> [fd per cpu or thread]
        self.missing = {}
        self.mode = "cpu"
        self.user_only = False
        events = dict(EVENTS)
        tp = tracepoint_id("raw_syscalls/sys_enter")
        if tp is not None:
            events["syscalls"] = (TRACEPOINT, tp, 0)
        else:
            self.missing["syscalls"] = "no tracefs"
        self._open(events, [(-1, cpu) for cpu in cpus], user_fallback=False)
        if "cycles" not in self.fds and tids:
            self.close()
            self.missing = {k: v for k, v in self.missing.items() if k == "syscalls"}
            self.mode = "threads"
            self._open(events, [(tid, -1) for tid in tids], user_fallback=True)

    def _open_on(self, etype, config, flags, targets):
        fds = []
        for pid, cpu in targets:
            fd, err = open_event(etype, config, flags, pid, cpu)
            if fd is None:
                for x in fds:
                    os.close(x)
                return None, err
            fds.append(fd)
        return fds, None

    def _open(self, events, targets, user_fallback):
        for name, (etype, config, flags) in events.items():
            if name in self.fds:
                continue
            fds, err = self._open_on(etype, config, flags, targets)
            if fds is None and user_fallback and etype == HW and not flags & EXCLUDE_KERNEL:
                # the kernel is off limits: count user space, under the user name
                fds, err2 = self._open_on(etype, config, flags | EXCLUDE_KERNEL, targets)
                if fds is not None:
                    self.user_only = True
                    if f"{name}_user" in events:
                        if f"{name}_user" in self.fds:
                            for x in fds:
                                os.close(x)
                        else:
                            self.fds[f"{name}_user"] = fds
                        self.missing[name] = err
                        continue
            if fds is None:
                self.missing[name] = err
            else:
                self.fds[name] = fds

    def _all(self, req):
        for fds in self.fds.values():
            for fd in fds:
                libc.ioctl(fd, req, 0)

    def start(self):
        self._all(IOC_RESET)
        self._all(IOC_ENABLE)

    def stop(self):
        self._all(IOC_DISABLE)

    def read(self):
        """{name: total, scaled up if the PMU multiplexed it}"""
        out = {}
        for name, fds in self.fds.items():
            total = 0.0
            for fd in fds:
                value, enabled, running = struct.unpack("QQQ", os.read(fd, 24))
                if running:
                    total += value * enabled / running
            out[name] = total
        for name in self.missing:
            out.setdefault(name, None)
        return out

    def describe(self):
        return {"mode": self.mode, "user_only": self.user_only,
                "missing": {k: v for k, v in self.missing.items() if k not in self.fds}}

    def close(self):
        for fds in self.fds.values():
            for fd in fds:
                os.close(fd)
        self.fds = {}
