# Workspace Resources for Herdr

CPU and RAM usage for your active local workspace and your computer, in Herdr's status bar.

![Workspace Resources](preview.png)

- Updates every **3 seconds**.
- Shows CPU and RAM for the active **local space** and the **whole machine**.
- Hover to see the six tabs using the most RAM, including their CPU readings.
- Automatically retries failed or stalled samples and hides expired readings.
- Uses **Python's standard library**. No pip packages, service, or daemon of its own.
- Works on **macOS and Linux**. Remote spaces show machine totals, with workspace readings unavailable.

The UI labels are currently in Portuguese. The preview uses explicitly labeled demonstration readings.

## Install with your agent

With the Herdr desktop app open, give its agent this instruction:

> Add the mod at https://github.com/emergoncalves/herdr-resource-status. Read its RECIPE.md and my Herdr AGENTS.md first. Install mods/workspace-resource-status and show it as a 28 px footer. Preserve my existing layout and duplicate a shipped layout before modifying its structure.

The mod's `place` is `none`: it appears only when your layout places it. Copying the folder without integrating it into a layout does not make it visible.

### Manual integration

1. Copy `mods/workspace-resource-status/` into `${HERDR_APP_HOME:-~/.config/herdr-app}/mods/` without replacing a different local version.
2. Validate it:

   ```sh
   herdr-app check ~/.config/herdr-app/mods/workspace-resource-status
   ```

   For a custom app home, use that folder instead.

3. If your current layout is shipped with Herdr, duplicate it first. For example:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"resources"}'
   ```

   Use a free destination name. If you already use a personal layout, edit that layout directly.

4. In the personal layout, point an existing status/footer block at `workspace-resource-status`. If there is no footer, append this block to the bottom of the work-area **column**, below its content:

   ```json
   {
     "id": "workspace-resources",
     "type": "block",
     "content": { "mod": "workspace-resource-status" },
     "size": { "px": 28 }
   }
   ```

   Block IDs must be unique. This repository intentionally contains no `layouts/` folder: adapt the block to your own window.

No new keybindings are needed. The right-hand commands hint follows the key already bound to Herdr's command palette, and clicking it opens the palette.

## Requirements

- Herdr **desktop app**, with its bundled herdr-core (`hc`). This is not a Herdr TUI plugin.
- `python3` on the app's PATH. On macOS, the mod also tries `/opt/homebrew/bin/python3` if launching `python3` fails.
- Linux: readable `/proc` counters.
- macOS: the built-in Mach CPU counters, `vm_stat`, `sysctl`, and `ps`.

The three icons used by the footer ship inside the mod. No other community mod is required.

## What the numbers mean

| Reading | Meaning |
| --- | --- |
| Workspace CPU | Sum of CPU use by the space's terminal processes and their descendants. **100% means one CPU core**, so it can exceed 100%. |
| Workspace RAM | Sum of resident memory (RSS) for those processes. Shared pages can be counted more than once. |
| Machine CPU | System-wide use, normalized to 0–100%. |
| Machine RAM | Used / total memory. Linux excludes available memory; macOS estimates use without counting file cache as used RAM. |

CPU needs two samples. A dash on the first reading is expected. A tooltip lists up to six tabs, sorted by RAM, plus the last successful update time.

Only local processes are measured. The first part of the footer still identifies the selected machine, branch, and agent attention count; in a remote space, its workspace CPU/RAM are dashes and machine totals still describe the computer running this app.

## Recovery and privacy

Every sample runs a short-lived Python process. The helper has bounded waits for core metadata and macOS commands. If an asynchronous request stops completing, the view cancels it after 12 seconds and starts another; late replies cannot replace a newer sample.

A failed or expired sample displays `CPU / RAM — · reconectando`. Hover for the error. Retries continue automatically every three seconds; a new request starts only after the prior request finishes or expires.

The helper reads local process metadata and operating-system counters and asks the local herdr-core for terminal PIDs and space/tab labels. It does not read your repository files, send HTTP requests, upload telemetry, or persist samples. Sampling itself does not change processes or repository files. The footer's commands button opens Herdr's command palette.

## Development and validation

From this repository's root:

```sh
python3 -m unittest discover -s tests -v
node --test tests/resource-status.test.cjs
herdr-app check mods/workspace-resource-status
python3 mods/workspace-resource-status/sample.py
```

Node.js is only needed for the JavaScript tests, not for the installed mod. The Python tests simulate Linux and macOS counters; the native UI and live sampling have been checked on macOS. A live Linux desktop check remains welcome.

## Artwork

`preview.png` is a native rendering of the real resource-label component with demonstration data, clearly labeled as such. `cover.png` is an AI-generated presentation image; its illustrative readings are not a live system capture.

![Presentation artwork](cover.png)

## License and origin

Apache-2.0. This mod derives from the `workspace-status` mod distributed with Herdr, version `0.1.16`, and adds local process sampling, workspace CPU/RAM calculations, recovery, and bundled icons. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
