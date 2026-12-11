"""Read one local resource sample without waiting between CPU readings."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time


def terminal_roots(space):
    if not space:
        return {}
    hc = shutil.which("hc") or str(Path.home() / ".local/bin/hc")
    request = {
        "jsonrpc": "2.0", "id": 1, "method": "terminal.list",
        "params": {"labels": {"herdr.space": space}},
    }
    result = subprocess.run(
        [hc, "connect"], input=json.dumps(request) + "\n", text=True,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=2, check=True,
    )
    for line in result.stdout.splitlines():
        reply = json.loads(line)
        if reply.get("id") == 1:
            roots = {}
            for terminal in reply["result"]["terminals"]:
                pid = terminal.get("pid")
                labels = terminal.get("labels") or {}
                if (type(pid) is int and pid > 0 and terminal.get("state") == "live"
                        and "/" not in terminal["address"] and labels.get("herdr.space") == space):
                    roots[pid] = labels.get("herdr.tab") or ""
            return roots
    raise ValueError("herdr-core did not return terminal metadata")


def read_processes(proc, page_size):
    for entry in proc.iterdir():
        if not entry.name.isascii() or not entry.name.isdecimal():
            continue
        try:
            # comm is in parentheses and can contain spaces or closing parentheses.
            fields = (entry / "stat").read_bytes().rsplit(b")", 1)[1].split()
            yield (int(entry.name), int(fields[1]), int(fields[19]),
                   int(fields[11]) + int(fields[12]), max(0, int(fields[21])) * page_size)
        except (OSError, ValueError, IndexError):
            # A process may have exited or be hidden from this user.
            continue


def mac_processes(snapshot):
    for line in snapshot.splitlines():
        try:
            pid, parent, elapsed, rss, start = line.split(maxsplit=4)
            # Darwin ps prints cumulative CPU time as minutes:seconds.hundredths.
            minutes, seconds = elapsed.split(":")
            whole, fraction = seconds.split(".")
            ticks = (int(minutes) * 60 + int(whole)) * 100 + int(fraction.ljust(2, "0"))
            yield int(pid), int(parent), start, ticks, int(rss) * 1024
        except ValueError:
            continue


def mac_command(*args):
    return subprocess.check_output(
        args, text=True, stderr=subprocess.DEVNULL,
        env={**os.environ, "LC_ALL": "C"}, timeout=0.6,
    )


def mac_cpu_ticks():
    # Mach host_statistics(HOST_CPU_LOAD_INFO): user, system, idle, nice.
    import ctypes as c

    lib = c.CDLL("/usr/lib/libSystem.B.dylib")
    lib.mach_host_self.argtypes = []
    lib.mach_host_self.restype = c.c_uint32
    lib.host_statistics.argtypes = [c.c_uint32, c.c_int, c.POINTER(c.c_uint32), c.POINTER(c.c_uint32)]
    lib.host_statistics.restype = c.c_int
    counters = (c.c_uint32 * 4)()
    count = c.c_uint32(len(counters))
    if lib.host_statistics(lib.mach_host_self(), 3, counters, c.byref(count)) != 0 or count.value != 4:
        raise OSError("Unable to read Mach CPU counters")
    return [sum(counters), counters[2]]


def mac_memory(vm_stat, total):
    page = re.search(r"page size of (\d+) bytes", vm_stat)
    if not page or total <= 0:
        raise ValueError("Invalid macOS memory sample")
    pages = {name: int(count) for name, count in re.findall(r"^([^:\n]+):\s+(\d+)\.", vm_stat, re.M)}
    used = (pages["Anonymous pages"] + pages["Pages wired down"]
            + pages["Pages occupied by compressor"] - pages["Pages purgeable"])
    return [max(0, min(total, used * int(page[1]))), total]


def group_processes(roots, processes):
    children = {}
    for pid, parent, start, ticks, rss in processes:
        children.setdefault(parent, []).append((pid, start, ticks, rss))
    groups = {tab: [] for tab in roots.values()}
    seen = set()
    for processes in children.values():
        for pid, start, ticks, rss in processes:
            if pid not in roots:
                continue
            tab = roots[pid]
            pending = [(pid, start, ticks, rss)]
            while pending:
                child, started, cpu, memory = pending.pop()
                if child in seen:
                    continue
                seen.add(child)
                groups[tab].append([child, started, cpu, memory])
                pending.extend(row for row in children.get(child, ()) if row[0] not in roots)
    return groups


def sample(space):
    proc = Path("/proc")
    roots_error = False
    try:
        roots = terminal_roots(space)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError):
        roots, roots_error = {}, True
    if sys.platform == "darwin":
        cpu = mac_cpu_ticks()
        ram = mac_memory(mac_command("/usr/bin/vm_stat"), int(mac_command("/usr/sbin/sysctl", "-n", "hw.memsize")))
        started = time.monotonic()
        try:
            groups = group_processes(roots, mac_processes(
                mac_command("/bin/ps", "-ax", "-o", "pid=,ppid=,time=,rss=,lstart="))) if roots else {}
        except (OSError, subprocess.SubprocessError):
            groups, roots_error = {}, True
        return {"time": started, "hz": 100, "cpu": cpu, "ram": ram,
                "groups": groups, "spaceSample": bool(space) and not roots_error}
    cpu = [int(value) for value in (proc / "stat").read_text().splitlines()[0].split()[1:9]]
    memory = {}
    for line in (proc / "meminfo").read_text().splitlines():
        name, _, value = line.partition(":")
        if name in {"MemTotal", "MemAvailable"}:
            memory[name] = int(value.split()[0]) * 1024
    started = time.monotonic()
    groups = group_processes(roots, read_processes(proc, os.sysconf("SC_PAGE_SIZE"))) if roots else {}
    return {
        "time": started, "hz": os.sysconf("SC_CLK_TCK"),
        "cpu": [sum(cpu), cpu[3] + cpu[4]],
        "ram": [memory["MemTotal"] - memory["MemAvailable"], memory["MemTotal"]],
        "groups": groups, "spaceSample": bool(space) and not roots_error,
    }


if __name__ == "__main__":
    print(json.dumps(sample(sys.argv[1] if len(sys.argv) > 1 else ""), separators=(",", ":")))
