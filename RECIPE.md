# Workspace Resources

A compact Herdr desktop footer showing CPU and RAM for the active local space and the whole computer. Hover over the readings for the tabs using the most RAM and the sample time. It keeps sampling while the window stays open and recovers automatically from failed or stalled collection.

![Workspace Resources](preview.png)

## What you see

A full-width 28 px footer, intended for the bottom of the work area's column. It uses the layout theme: `chrome` background, `border` top rule, `muted` text, 11.8 px text, 14 px horizontal padding and 16 px spacing between groups. Icons are 13 px and ship in this mod.

From left to right:

1. A monitor icon and `This computer`, or a server icon and the selected machine's name.
2. A branch icon and branch name, when available.
3. A dim 6 px dot, the number of agents, and a blocked-colored `needs you` count when any agent is blocked.
4. Flexible empty space.
5. On macOS/Linux, the resource label: `Espaço: CPU … · RAM … | Local: CPU … · RAM …/…`. CPU is rounded to whole percentages. RAM uses MB, or GB with one decimal place at 1 GiB and above.
6. The command-palette shortcut and `commands`. Without a binding, show only `commands`.

Hovering the resource label shows the six tabs with the largest RSS totals, their CPU/RAM readings, the last successful update time, and notes explaining core-relative workspace CPU and shared-memory accounting. The current UI strings are in Portuguese.

The preview is a real native rendering of this label using explicitly identified demonstration readings, not a live measurement. The optional generated cover is presentation artwork.

## How it behaves

- Start a sample immediately and schedule attempts every 3 seconds. If the platform/window is not ready at startup, keep the timer and try again later.
- Sample only the active local space. On remote spaces, leave workspace readings unavailable; the machine totals still describe the local computer.
- Match each live local core terminal's `herdr.space`/`herdr.tab` labels, then include its process descendants. Do not count a process twice when one terminal is below another terminal's process tree.
- Workspace CPU is measured between samples with the same space. Pair processes by PID and start identity so a reused PID is not mistaken for the same process. A space switch resets the workspace CPU comparison. The first CPU reading is a dash.
- Machine CPU uses deltas of total and idle counters and is clamped to 0–100%. Workspace CPU uses 100% per core and may exceed 100%.
- RAM is summed RSS, including shared pages; this can overcount shared memory. On macOS, machine used memory excludes file-cache pages; on Linux, it is total minus available memory.
- Do not launch another request while one younger than 12 seconds is pending. Once it expires, cancel it, clear its readings and start another. Ignore late success or failure from an older request.
- On failure, clear the values, show `CPU / RAM — · reconectando`, put the reason in the tooltip, and retry automatically. Hide values older than 12 seconds even while waiting for recovery.
- Clicking `commands` opens Herdr's command palette. Existing palette keybindings remain unchanged. Agent dots/counts are informational; this mod does not start, stop, or message agents.

## Built from

The package contains `mods/workspace-resource-status/`, the recipe, preview, README, Apache license and attribution. No `layouts/` folder and no keys snippet are needed.

- `main.js`: a `gpui-kit` View using `h_flex`, Herdr's live `spaces`, `agents`, `theme`, `window`, `keys`, `run`, `exec`, `appHome` and `checking`. Register a 3-second timer from `init`; skip timers/processes during `herdr-app check`. Hold request identity, start time, task handle, previous sample, readings, last update and last error on the view.
- `usage.js`: calculate CPU deltas and per-tab RSS totals. Return machine CPU, workspace CPU, workspace RAM and a list of tab readings.
- `sample.py`: Python standard library only. Ask local `hc connect` for JSON-RPC `terminal.list` with the selected space label, allowing 2 seconds. Keep only live local terminal PIDs with the matching label. On Linux, read `/proc/stat`, `/proc/meminfo` and per-process `/proc/<pid>/stat`. On macOS, use `ctypes` with Mach `HOST_CPU_LOAD_INFO`, plus `vm_stat`, `sysctl -n hw.memsize`, and one `ps -ax -o pid=,ppid=,time=,rss=,lstart=` snapshot; allow 0.6 seconds per external command.
- Each app-side Python execution has a 4.5-second deadline. Try `python3`; if launching it rejects on macOS, try `/opt/homebrew/bin/python3`.
- `icons/monitor.svg`, `icons/branch.svg`, `icons/server.svg`: local footer icons, originally distributed with Herdr.
- `mod.json`: title `Workspace Resources`, version `0.1.0`, `place: none`, and provenance from `workspace-status` v0.1.16.

Integration: duplicate a shipped layout before editing it. Replace a personal layout's existing footer mod with `workspace-resource-status`, or append a 28 px block to the bottom of its work-area column. Preserve the person's other blocks and layout choices. Because `place` is `none`, installation without layout integration is not visible.

## Watch out

- Never package generated `.d.ts`, `jsconfig.json`, Python caches, app state, user layouts, terminal/session records or credentials.
- This is a desktop mod, not a Herdr TUI plugin. CPU/RAM collection supports macOS and Linux; Windows does not launch the sampler.
- It needs Python 3 and the local app's core. There are no pip packages and no other community-mod dependencies.
- Linux process names can contain spaces and `)`; split `stat` after its last closing parenthesis, not on the first space.
- Use the native page size. Darwin CPU time is minutes:seconds.hundredths; RSS from `ps` is KiB. Linux CPU includes idle plus iowait as idle.
- Core metadata can fail while machine counters still succeed; preserve machine readings and show unavailable workspace readings.
- There is no HTTP fetching, no telemetry upload, no sample persistence and no scanning of repository contents. The mod runs programs and reads process metadata outside its own folder; tell people that before installing.
- The small tooltip is capped at six tabs. CPU is a sample interval average, not instantaneous measurement. This footer has no charts, history view, alert thresholds or process-kill controls.
- Keep the Apache license and attribution when redistributing the derivative footer and icons.

## Done when

1. `herdr-app check mods/workspace-resource-status` passes without sampling during the check.
2. The packaged JavaScript tests pass for polling, delayed startup, failed requests, timeout recovery, late responses, stale values, Python fallback, space changes and unsupported/check-mode behavior.
3. The packaged Python tests pass for process-tree grouping, tricky Linux process names, Darwin CPU/RSS parsing and native page-size accounting.
4. A clean copy in an isolated app home validates and renders with its bundled icons, without the user's nvim configuration or other community mods.
5. In a live supported window, machine RAM appears immediately, CPU fills in after another sample, and readings keep refreshing without restarting Herdr.
6. Changing the active local space changes its readings; choosing a remote space leaves its workspace CPU/RAM unavailable.
7. Hover shows tab details and sample time; the commands button opens the palette.
8. Failed collection shows recovery text and retries automatically; a late old response does not overwrite a newer sample.
