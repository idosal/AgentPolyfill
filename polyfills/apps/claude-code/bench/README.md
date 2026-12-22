# mcp-apps-cli bench

Scripts behind the timings in [the README](../README.md): they drive a real
`claude` with the plugin in a pseudo-terminal, or the plugin's helper on its
own, and measure what reaches the terminal. Run them on your machine; they
need `claude` on PATH, Chrome, Node 22+, Python 3 with `pyte`
(`pip install pyte`), and the helper's packages (`npm install` in
`../mod/helper`).

## Gameplay frame timing

Claude Code 2.1.331 on macOS ran a local MCP App replaying 34 recorded DOOM
frames at 31.25 fps. The same 104 × 44 Kitty 0.50.0 window received arrow
input for three four-second intervals per run.

| Terminal output | Previous build | With this change | What was counted |
| --- | ---: | ---: | --- |
| Character cells | 10.0 fps | 22.5 fps | Changes to a 55-column × 9-row crop inside the game, sampled from Kitty's plain-text screen |
| Kitty graphics | 29.7 fps | 29.6 fps | Distinct consecutive PNG image payloads sent to Kitty |

Values are medians of the three intervals. The cell runs measured
9.9, 10.0 and 10.0 fps before the change and 22.5, 24.9 and 22.1 fps
after it. The cropped sample excludes the host UI and the blank cell that
wakes Claude Code's renderer. During motion the plugin updates a mounted
Raster directly. Once the picture settles, it restores full-detail rendering.

For a color-capable Kitty run, keep the launching environment consistent
with the user's terminal. Our first benchmark inherited `NO_COLOR=1` from
its runner. Claude Code then declined Kitty image placeholders with the message
“every 8-bit image id is in use.” Removing that runner override restored
graphics on both builds. The plugin respects a user's color setting and
selects cells when Claude Code's Kitty path lacks the required color depth.

In separate sessions the hosted Arcade server booted shareware DOOM. In both
cells and Kitty graphics, keyboard input moved and turned the player, opened
the automap, and returned to the level. The timed Kitty replay used file-backed
PNGs. For the live game on a temporary memory volume Kitty declined a frame
file, so the gameplay check used inline PNGs (`MCP_APPS_CLI_IMAGE_FILES=0`).
The table measures the replay only.

## The example servers

The example servers are the ones in the MCP Apps SDK repository. In a
checkout of [modelcontextprotocol/ext-apps](https://github.com/modelcontextprotocol/ext-apps),
after `npm install` and `npm run build:all`, each in its own terminal:

```bash
PORT=3212 node examples/cohort-heatmap-server/dist/index.js
```

```bash
PORT=3202 node examples/threejs-server/dist/index.js
```

```bash
PORT=3203 node examples/system-monitor-server/dist/index.js
```

```bash
PORT=3205 node examples/basic-server-vanillajs/dist/index.js
```

`mcp-examples.json` points at these ports.

## Checks

Each prints what it found and exits 1 on a failure; the example servers above
must be up for the last two.

- `node store-check.mjs`: view stores. The same view keeps its localStorage
  and IndexedDB when opened again and after the helper restarts (even one
  ended outright); another view of the same app has its own; one file per
  view, readable by the person only; a request without the helper's token
  is refused. `MCP_APPS_CLI_TRANSPORT=tcp` runs it over the Windows
  connection.
- `node host-check.mjs`: what the host page tells an app (arguments while
  Claude writes them, then whole; a theme change; a picture's alt text from
  the app's accessibility tree) and what a view may reach (no WebRTC; not
  another server on this machine its CSP names, but its own; nothing sent
  away by a form or by navigating; double clicks, emoji and text, unknown
  key sequences dropped; clicks in a tall view scrolled down, and in a
  frame from another site inside it, also while the page keeps changing and
  is captured all the time; its own Claude domain, not another
  server's; out of sight, its page paused, a frame from another site in it
  too, while it still answers a request, and running again when back), and
  what happens when an app's page crashes, Chrome stops, or
  no view is open for a while (`MCP_APPS_CLI_CHROME_IDLE_S`). Then the first
  view's time, Chrome cold
  and started ahead (`RUNS`, 3; needs the cohort example). On the reference
  machine: 0.9 s cold, Chrome starts in 0.25–0.3 s, 0.65 s after that.
- `node contract-check.mjs`: the helper's contract with no view: the ready
  line, the token (socket and TCP), `/ping`, `/discover` against a small MCP
  server (UI, app-only and structured tools) over streamable HTTP, the older
  SSE transport and stdio, Chrome started, closed when idle and started
  again after it was killed, and the helper leaving on SIGTERM with its
  socket and folder gone; then the helper's own memory.
- `MCP_SDK_V2=<folder> node revision-check.mjs`: the MCP revision the
  helper speaks (issue #5), against servers built on the TypeScript SDK:
  2.4.0 serving 2026-07-28 only (`legacy: "reject"`), 2.4.0 serving both
  revisions, and 1.x serving the 2025 ones. Each gets `/discover`, a view
  opened and drawn, and an app-only call from the view, and the check reads
  what each server received: no `initialize` and 2026-07-28 on every request
  for the first two, `initialize` at 2025-11-25 for the third. It also
  checks the "Structured results from text" setting (issue #6): on for one
  server, off for another. `<folder>`
  holds the 2.4.0 SDK (`npm install --prefix <folder>
  @modelcontextprotocol/server@2.4.0 zod@4.6.7`). It needs the Rust helper
  (`MCP_APPS_CLI_HELPER`): the Node one speaks only the 2025 revisions.

Every check here runs the Node helper by default, and the binary
`MCP_APPS_CLI_HELPER` names instead: the Rust helper
(`../mod/helper/bin/<os>-<arch>/mcp-apps-cli-helper`).
- `node leak-check.mjs`: a helper ended outright, with views open, leaves no
  Chrome running, and the next helper removes its profile.
- `host-check.mjs` also checks that a view of a server elsewhere doesn't reach
  this machine. It serves its test server as `localtest.me`, a public name
  that resolves here, and skips this case without DNS. It also checks that
  frames an app makes get no WebRTC, and that a hung app is closed.
- `node smoke-check.mjs`: a helper's essentials with nothing but Node and
  Chrome (no `ps` or `pgrep`), so CI runs it on Windows too: ready line and
  token, `/discover`, Chrome, a view's first frame, a view's calls of a tool
  Claude Code runs and of an app-only one, text cut through an emoji, a UI
  resource with no content, an editing key on macOS, and no Chrome left once
  the helper is ended outright.
- `node change-check.mjs`: an app redrawing a canvas from a timer once a
  second (no DOM change, no animation frame), each time in a colour of its
  own; each redraw must become a picture of its own, in its colour. With the
  3 s full capture alone, most redraws would never be shown. It prints each
  redraw's delay to its picture.
- `SOAK_MIN=60 node soak-check.mjs`: three views that never stop (the 3D
  scene, live stats, a hover sweep) for an hour, memory sampled every 30 s;
  it passes when memory levels off and every view keeps drawing.
- `MAXROWS=36 node resize-check.mjs 12`: the cohort view opened at 100
  columns and resized to 137, as the mod does; each picture whole (header's
  right end drawn, bottom not left grey).
- `OPEN_COLS=100 COLORTERM=truecolor node cells-update-check.mjs 8`: the
  same in cells, then Period switched to Weekly; the "Dec 2025" row stays
  whole.

## The helper alone: `helper-driver.mjs`

```bash
node helper-driver.mjs <seconds> <port> <server> <tool> [input.json] [image|cells]
```

It calls the tool itself, opens its view in the helper (no Claude Code),
answers the helper's requests, and prints each picture's time and size,
pictures a second, and CPU of the helper and its Chrome. Environment:

- `DRIVER_TERM=iTerm.app|ghostty|kitty`: which terminal the helper draws for
  (iTerm2 gets inline 256-colour strips; kitty and Ghostty files).
- `HOVER=1 HOPS=1`: six hops of the pointer between heatmap cells, with the
  time from each move to its picture.
- `HOVER=1 SWEEP=1`: a long pointer sweep.
- `DRAG=1`: a 4 s drag (OrbitControls in a 3D scene); `DRAG_HZ` moves a
  second (20), `DRAG_FINE=0` whole cells only (a terminal without pixel
  mouse reports).
- `PAUSE=1`: in sight, out of sight, and back, with CPU for each.
- `MCP_APPS_CLI_PALETTE=0`, `MCP_APPS_CLI_STRIPS=0` and the other settings
  in the README pass through to the helper.

| Run | On the reference machine |
| --- | --- |
| `DRIVER_TERM=iTerm.app HOVER=1 HOPS=1 node helper-driver.mjs 20` (cohort) | hops 145–166 ms, 41 KB a picture |
| `DRAG=1 DRIVER_TERM=iTerm.app node helper-driver.mjs 5 3202 studio3d show_threejs_scene scenarios/bloom-scene.json` | 11–12 pictures a second, the drag on time (4.3 s) |
| the same with `DRIVER_TERM=ghostty` | about 16 pictures a second |
| `PAUSE=1 DRIVER_TERM=ghostty node helper-driver.mjs 6 3202 studio3d show_threejs_scene scenarios/bloom-scene.json` | 38% CPU in sight, 0% paused, about 90 pictures in 6 s on return |

The numbers are for comparing before and after a change on one machine, not
across machines.

### Styled rows

From the repository root, run `node polyfills/apps/pi/test/bench-rows.mjs` after installing Pi’s dependencies. It replays the same eight fitted frames for a clock, a heatmap selection and a moving scene. The reported bytes include the initial full grid. The timings include row comparison, serialization, parsing and Pi’s ANSI row rendering. The live helper driver reports its actual stdout bytes per frame and supports `HOVER=1 HOPS=1` for input-to-frame timing.

### Cell fitting and fidelity

![Source pixels and the previous and current fitted cells for a gray ramp, a turning edge and a chart trace](cell-fidelity.png)

The panels reconstruct the colors and block masks returned by the renderer. The ramp contains 64 adjacent gray values (48–111). The old truecolor UI path produced five shades. The current path reproduces all 64. The middle row changes direction between consecutive frames. The last row exercises 2×3 block glyphs on a terminal that supports them.

The following timings use a 90×30 grid and eight precomputed RGBA frames per workload. The heatmap moves the selected tile and updates its label. The animation changes every frame. Each process ran 24 warm-up frames and 80 timed frames. Values are the medians of three runs on one Apple Silicon machine with Node 22.23.1 and release-mode Rust 1.100.0.

| Workload | JavaScript before, median / p95 | JavaScript after, median / p95 | Rust before, median / p95 | Rust after, median / p95 |
| --- | ---: | ---: | ---: | ---: |
| Heatmap selection | 2.02 / 2.22 ms | 0.45 / 0.64 ms | 1.06 / 1.14 ms | 0.28 / 0.31 ms |
| Dense animation, basic blocks | 5.94 / 6.65 ms | 4.39 / 4.63 ms | 2.47 / 2.62 ms | 1.95 / 2.04 ms |
| Dense animation, 2×3 blocks enabled | 5.87 / 6.13 ms¹ | 5.74 / 5.98 ms | 2.47 / 2.60 ms¹ | 2.23 / 2.33 ms |
| Dense animation, compact Raster during motion | 7.82 / 13.82 ms | 7.37 / 13.35 ms | 2.98 / 5.53 ms | 2.54 / 5.10 ms |

¹ The previous truecolor fitter ignored the 2×3 setting.

This measures fitting decoded pixels and composing the frame. In truecolor mode, JavaScript emits styled rows as used by Pi and the OpenCode terminal form, while Rust emits styled rows and the packed Raster. The last measurement exercises the palette and packed Raster that Claude Code uses during sustained motion. Capture, PNG decoding, helper transport, host layout and terminal presentation are outside the timed region. The unchanged-row optimization costs one additional byte per source pixel in a view's UI reference (about 338 KiB at this size).

The benchmark also serializes each styled-row update outside the timed section. Including the opening frame, exact colors increased the heatmap's average helper payload from 2,771 to 3,254 bytes per frame. The dense 2×3 replay went from 80,329 to 80,133 bytes per frame.

Run both implementations on identical input from the repository root.

```sh
frames=$(mktemp -d)
FRAME_DIR="$frames" node polyfills/apps/claude-code/bench/cell-fidelity.mjs
cargo run --locked --release --manifest-path polyfills/apps/claude-code/helper-rs/Cargo.toml \
  -p mcp-apps-render --example cell_fidelity -- "$frames"
```

The Hangar demo also provides a real image for a color-error measurement. On an 808×480 crop of the recorded Kitty frame, basic blocks produced RGB RMSE **10.97** (27.33 dB PSNR). With 2×3 blocks, RMSE was **10.65** (27.58 dB). This compares emitted glyph geometry and RGB against the source at 8×16 pixels per cell. Terminal font rasterization is outside this measurement.

```sh
magick docs/media/demos/apps-pi-arcade-kitty.jpg -crop 808x480+232+104 +repage -depth 8 PNG32:"$frames/hangar.png"
node polyfills/apps/claude-code/bench/photo-error.mjs "$frames/hangar.png"
```


### Pi and OpenCode cell workers

The worker benchmark starts with a compressed PNG and DOM geometry. It times decoding, fitting, worker messaging, the helper frame’s JSON serialization and parsing, and Pi’s ANSI row generation. It checks the final ANSI rows against JavaScript for all eight distinct frames in each sequence. Browser capture, terminal presentation and OpenCode’s panel layout are outside these timings.

| Workload | Previous JS, median / p95 | JS with row patches, median / p95 | Rust with row patches, median / p95 |
| --- | ---: | ---: | ---: |
| Small counter, 36×8 | 0.54 / 0.59 ms | 0.56 / 0.62 ms | 0.09 / 0.13 ms |
| Heatmap selection, 90×30 | 1.44 / 1.64 ms | 1.33 / 1.55 ms | 0.48 / 0.59 ms |
| Dense animation with 2×3 blocks, 90×30 | 9.80 / 10.27 ms | 10.02 / 10.92 ms | 5.21 / 8.45 ms |

Values are the medians of three runs on one Apple Silicon machine, alternating worker order, with 24 warm-up frames and 80 measured frames per run. The counter has a synthetic static button and a changing label. In the dense replay the Rust worker round trip took 3.92 ms at the median. Median first frames for repeated launches ranged from 4–9 ms with Rust and 60–77 ms with JavaScript. The first launch observed immediately after installing the native binary took 382 ms.

From the repository root, with Pi’s dependencies and ImageMagick installed, export the frames using the cell-fitting command above and run:

```sh
node polyfills/apps/pi/build-cell-worker.mjs
node polyfills/apps/pi/test/bench-cell-workers.mjs "$frames"
REVERSE=1 node polyfills/apps/pi/test/bench-cell-workers.mjs "$frames"
```

### Large grids and dropped captures

At 240×80 cells, the dense animation exercises the worker’s maximum grid. Pi now counts single-column block glyphs directly. A row containing other text, including CJK, emoji or combining marks, still goes through Pi’s grapheme-width routine.

| Dense animation, Rust worker | Previous Pi row rendering | With the single-column width check |
| --- | ---: | ---: |
| PNG to ANSI rows, median | 109.04 ms | 39.39 ms |
| PNG to ANSI rows, p95 | 114.38 ms | 44.31 ms |
| Worker round trip, median | 21.60 ms | 21.51 ms |

Each value is the median of three runs on the same Apple Silicon machine with 24 warm-up and 80 measured frames per run. The input is a 1920×1280 PNG from the dense replay. Timing ends when Pi has built its ANSI rows, before the terminal paints them.

The separate parity replay opens eight successive views with changing content, dimensions and scroll offsets. Across 3,072 frames the Rust and JavaScript workers produced identical decoded styled rows, including after 104 deliberately discarded captures. The macOS CI job runs both replays and checks frame equality on each relevant change. Timings are printed for comparison.

```sh
node polyfills/apps/pi/test/bench-cell-workers.mjs "$frames" --max-grid
node polyfills/apps/pi/test/bench-cell-workers.mjs "$frames" --soak
```
