import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "mods/workspace-resource-status/sample.py"
SPEC = importlib.util.spec_from_file_location("herdr_resource_sample", SCRIPT)
sampler = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sampler)


class ResourceSampleTest(unittest.TestCase):
    def test_groups_only_terminal_descendants_and_deduplicates_nested_roots(self):
        rows = [
            (1, 0, 1, 1, 1), (10, 1, 2, 20, 200), (11, 10, 3, 30, 300),
            (12, 11, 4, 40, 400), (13, 12, 5, 50, 500),
            (40, 1, 6, 60, 600),
        ]
        groups = sampler.group_processes({10: "a", 12: "b"}, iter(rows))
        self.assertEqual([row[0] for row in groups["a"]], [10, 11])
        self.assertEqual([row[0] for row in groups["b"]], [12, 13])

    def test_reads_linux_counters_with_parentheses_in_process_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            proc = Path(tmp)
            (proc / "42").mkdir()
            fields = ["0"] * 22
            fields[0], fields[1] = "S", "10"
            fields[11], fields[12], fields[19], fields[21] = "9", "4", "120", "7"
            (proc / "42/stat").write_text(f"42 (a tricky ) name) {' '.join(fields)}\n")
            (proc / "43").mkdir()  # Process exits during the scan.
            self.assertEqual(list(sampler.read_processes(proc, 4096)), [(42, 10, 120, 13, 28672)])

    def test_parses_darwin_process_snapshot(self):
        snapshot = """  10     1   0:00.01    512 Fri Nov 20 09:20:00 2026
  11    10 135:01.23   2048 Fri Nov 20 09:20:01 2026
  12     1     -         0 -
"""
        self.assertEqual(list(sampler.mac_processes(snapshot)), [
            (10, 1, "Fri Nov 20 09:20:00 2026", 1, 512 * 1024),
            (11, 10, "Fri Nov 20 09:20:01 2026", 810123, 2048 * 1024),
        ])

    def test_darwin_sample_uses_one_process_scan_and_native_page_size(self):
        stat = """Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages wired down:            150.
Pages purgeable:              20.
File-backed pages:          2000.
Anonymous pages:             500.
Pages occupied by compressor: 30.
"""
        ps = "10 1 0:08.22 1024 Fri Nov 20 09:20:00 2026\n"
        total = 16 * 1024**3
        with patch.object(sampler.sys, "platform", "darwin"), \
             patch.object(sampler, "terminal_roots", return_value={10: "tab"}), \
             patch.object(sampler, "mac_cpu_ticks", return_value=[223, 100]), \
             patch.object(sampler, "mac_command", side_effect=[stat, str(total), ps]) as command:
            result = sampler.sample("space")

        self.assertEqual(result["cpu"], [223, 100])
        self.assertEqual(result["ram"], [660 * 16384, total])
        self.assertEqual(result["hz"], 100)
        self.assertTrue(result["spaceSample"])
        self.assertEqual(result["groups"]["tab"][0][2:], [822, 1024 * 1024])
        self.assertEqual([call.args[0] for call in command.call_args_list],
                         ["/usr/bin/vm_stat", "/usr/sbin/sysctl", "/bin/ps"])
