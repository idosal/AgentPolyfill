# MCP Apps in Pi

Type `/mcp-app` to choose an app from a running or completed MCP tool call. Pi first asks to inspect the app on that server. Before the app
opens, a second prompt names the tool whose input and result the app will receive,
the server whose resources it can list and read, and any permitted external
destinations. Declining either prompt leaves you in the conversation.
In Pi’s fullscreen mode, click controls, drag to rotate a 3D model, or scroll
to zoom if the app supports it. Tab moves focus, Enter activates a control,
printable keys enter text and Esc returns to the conversation. Pi draws full-color
graphics when its terminal image renderer is available and colored character
cells otherwise.

Install the Apps-only release using Pi's package manager and restart Pi:

```sh
pi install git:github.com/idosal/AgentPolyfill@pi-mcp-apps-v0.1.1
```

The tagged Git package includes the browser driver and prebuilt Rust cell workers for macOS and Linux on arm64 and x64, and Windows on x64. Pi selects its worker automatically. It requires a Node build of Pi listed under Compatibility and a local Chrome or Chromium browser. If you already use the full AgentPolyfill bundle, follow the bundle setup below.

**Full bundle or source checkout.** Install the repository with `pi install git:github.com/idosal/AgentPolyfill`, or use
`pi install /absolute/path/to/AgentPolyfill` for a local clone. The root package uses its included portable renderer when the source helper has no dependencies installed. To work on the source renderer, run the following from the repository root and restart Pi.

```sh
npm ci --omit=dev --ignore-scripts --prefix polyfills/apps/claude-code/mod/helper
```

Install Chrome or set `MCP_APPS_CLI_CHROME` to a Chromium executable.
Set `MCP_APPS_OFF=1` before launching Pi to disable the adapter.

### Native rendering

The Git install above selects the matching Rust worker. To install from a platform archive, download the file for your OS and CPU from the [release](https://github.com/idosal/AgentPolyfill/releases/tag/pi-mcp-apps-v0.1.1), extract it, run `pi install /absolute/path/to/package`, then restart Pi. The package contains the browser driver and uses your local Chrome or Chromium. Pi keeps its original MCP connection and handles approvals. The worker receives screenshot pixels, text and layout for one view.

For a source checkout, install the worker from the repository root with Rust and Cargo on your path.

```sh
node polyfills/apps/pi/build-cell-worker.mjs
```

This installs the worker for both Pi and the OpenCode terminal form. The viewer selects the local binary automatically and uses JavaScript if it is missing. If the worker exits, returns an invalid frame or takes over five seconds to reply, JavaScript renders that same frame and handles the rest of the view. Set `MCP_APPS_CLI_DEBUG=1` to log the first native frame and any fallback, or `MCP_APPS_CLI_CELL_ENGINE=js` to select JavaScript explicitly. The experimental `MCP_APPS_CLI_SNAP=1` setting also uses JavaScript. Pi uses its own color capability for cell output and passes fresh full-image PNGs from Chromium directly to Kitty or iTerm2.

To build a portable archive locally, install the locked build dependencies in `polyfills/events/pi` and `polyfills/apps/claude-code/mod/helper`, then run the following from the repository root.

```sh
node polyfills/apps/pi/build-cell-worker.mjs
node polyfills/apps/pi/package/pack-native.mjs polyfills/apps/pi/dist
node polyfills/apps/pi/test/verify-native-package.mjs polyfills/apps/pi/dist/*.tgz
```

On macOS and Linux, the live archive check drives an OpenCode 2.5 terminal and a Pi terminal session with the extracted plugins. It requires Python 3, local loopback access and Chrome or Chromium.

```sh
npm ci --prefix tools/opencode
node polyfills/apps/pi/test/verify-native-package.mjs polyfills/apps/pi/dist/*.tgz --live
```

### Walkthroughs

Follow a fullscreen Pi session in Kitty from the first tool call through both
approvals. Once the satellite appears, dragging rotates it and scrolling zooms in.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/apps-pi-3d.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/apps-pi-3d.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/apps-pi-3d.gif" alt="Pi shows the inspection and access prompts, opens the satellite, then rotates and zooms it in response to mouse input.">
  </picture>
</a>

[Play the 22-second 3D walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/apps-pi-3d.mp4).

The clock walkthrough shows both opening prompts and keyboard navigation.
Refreshing the clock asks for a separate tool approval and displays a new server timestamp.

<a href="https://github.com/idosal/AgentPolyfill/blob/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/apps-pi.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi.gif" alt="Watch the clock open with its original timestamp, request permission to refresh and display the new time">
  </picture>
</a>

[Watch the 18-second clock walkthrough](https://github.com/idosal/AgentPolyfill/blob/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi.mp4).

### Play Arcade

Add the hosted Arcade server, then launch Pi in fullscreen mode.

```sh
pi mcp add arcade --url https://mcp-apps-arcade.idosalomon.workers.dev/mcp
pi
```

Ask Pi to load the shareware game `msdos_DOOM_1993` and open its view.
Pi displays `/mcp-app <id>` for a specific result. Type `/mcp-app` for the
picker or `/mcp-app last` to revisit the last view you opened. The viewer
keeps up to 12 results in memory for the current session. Reopening uses the
original result without running its tool again. The server, connection and
app must still match. Pi asks before sharing the result again. Closing the
session clears the history and the viewer does not save browser state.
Review the server, its embedded page and the listed external destinations.
Click the power button on the cover, choose a sound option, and start a new
game. Use the arrow keys to move and turn, click to fire and press Tab for
the automap. In Kitty, Pi uses graphics by default. To try the same game in
character cells, launch `PI_IMAGE_PROTOCOL=none pi`.

| Kitty graphics | Character cells |
| --- | --- |
| <a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/apps-pi-arcade-kitty.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/apps-pi-arcade-kitty.jpg"><img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/apps-pi-arcade-kitty.gif" alt="Pi in Kitty playing the Hangar level in full color"></picture></a> | <a href="https://github.com/idosal/AgentPolyfill/blob/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi-arcade-cells.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/apps-pi-arcade-cells.jpg"><img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi-arcade-cells.gif" alt="Pi playing the same level using colored terminal characters"></picture></a> |
| [Play the 18-second Kitty recording](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/apps-pi-arcade-kitty.mp4) | [Play the 18-second cell recording](https://github.com/idosal/AgentPolyfill/blob/b76a5b0e5aec5d25dfa7f8f1a5ae088f23579324/docs/media/demos/apps-pi-arcade-cells.mp4) |

## Compatibility

The interactive Node builds of Pi 1.6.0, 1.6.1 and 1.7.0 support the stable 2026-01-26 MCP Apps revision through this adapter. Pi negotiates Apps on the same MCP connection that runs the tool. Its view can read session-specific resources and receive private result metadata without repeating the call or sharing that metadata with the model. [Feature coverage, spec obligations and remaining limits](COMPLIANCE.md)

**Tool visibility.** The adapter filters the native MCP catalog before Pi
registers tools, including after a server announces a list change. Tools whose
visibility omits `model` stay out of the model's catalog in direct, code-mode
and deferred exposure. Pi currently has no public hook at that point. On
startup the adapter checks the installed build's hash, then applies the
filter in memory. On an unrecognized build or when explicitly disabled, Pi
uses its own MCP behavior and the Apps viewer is unavailable. Restart Pi
after installing the adapter.

**Browser access.** If the app omits its policy, Pi sends the specification's
restrictive default to Chromium. The app can run inline code and display
embedded images. External connections and runtime JavaScript evaluation are
blocked. The opening prompt lists the external destinations that the policy
actually permits. A resource that explicitly includes `blob:` in
`_meta.ui.csp.frameDomains` may embed a page built from its own data. Pi
discloses this separately at review. That permission applies only to frames.
The specification makes the restrictive default mandatory
and recommends warning users about external access. [MCP Apps host behavior](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx#host-behavior)
and [security requirements](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx#4-content-security-policy-enforcement).

Use `/mcp-app` while an authorized MCP tool is running or after it completes. Pi asks before reading its app and again before sharing the input and result. The reviewed app can request chat messages, model context, external links, downloads, clipboard text and same-server tool calls. Each action has a separate approval. Use Ctrl+O to find a control by its accessible name. Selecting it moves focus. Enter or Space activates it. Paste into a focused text field to insert multiline text. Use Ctrl+G to list and call tools the app offers. Ctrl+L shows its recent log messages inside the view.

Model-visible tool calls require the agent to open the viewer with `open_mcp_app` so Pi can apply its normal tool permissions. App-only tools use explicit approval on the original connection. Print, JSON and RPC modes have no interactive viewer. Camera, microphone and geolocation are unavailable. The [coverage report](COMPLIANCE.md#limits-and-exceptions) describes these limits and the difference between the stable spec and optional SDK features.

For an optional resource hash policy, set `PI_MCP_APPS_ALLOW_HASHES` or `PI_MCP_APPS_DENY_HASHES` to comma-separated SHA-256 digests. Denials take precedence. Find reviewed digests in the session's `mcp-app-policy` entries.

## Verification

The first recording shows Pi 1.6.0 in Kitty on macOS rendering a Three.js
fixture with the satellite scene bundled into the app. The upstream Three.js
example builds the scene from JavaScript at runtime and requires evaluation
that the default policy blocks. The recorded fixture omits CSP metadata and
exercises the restrictive default, drag-to-orbit, wheel zoom and Esc.

The clock recording uses Pi 1.6.1 and the unmodified upstream vanilla clock
example. Pi displayed the original server timestamp, asked for approval when
the app requested a refresh, then displayed the updated time. Both recordings
used a scripted local model to select tools. The clock video replays the two
recorded tool results through the upstream app and Pi’s current cell renderer.

The Arcade footage comes from a fullscreen Pi 1.6.1 session in Kitty 0.50.0
on macOS using the hosted Arcade Server 1.0.0. A scripted local model selected
the tools. Terminal input started E1M1, moved the player, fired the pistol and
toggled the Hangar automap. For the character-cell recording, we replayed the
game area from the Kitty capture through Pi’s native worker and recorded the
ANSI output. Both clips show the same sequence of inputs.

For a repeatable frame-rate comparison, we replayed the same 34 DOOM frames
at 31.25 frames per second in a 104 × 38 Kitty window. We held an arrow key
for three five-second intervals per mode and counted changed pictures or
game-area writes from Pi 1.6.1. The median rates were:

| Pi display mode | Before | After |
| --- | ---: | ---: |
| Kitty graphics | 17.4 fps | 29.4 fps |
| Character cells | 19.9 fps | 30.0 fps |

Kitty uses one image pixel per CSS pixel during sustained arrow input and
restores full detail when the view settles. In cell mode, Chromium can
capture the next picture while a worker fits glyphs and colors to the
previous one. A separate read of Kitty's visible character grid observed
29.4 changed frames per second at the median with the new renderer. In live
Arcade play, three measured intervals ranged from 7.5 to 16.4 fps in Kitty
graphics and 21.2 to 24.2 fps in cells. The live sessions had different game
states.

Run `npm ci` at the repository root and `npm ci && npm run typecheck && npm test`
in this directory. The regressions cover Pi's model-facing catalog and its live
updates, Chromium's applied policy, accepting and declining access, using the
exact reviewed resource, nested tool approval, and graphical and keyboard input.

## Bundle Apps in another plugin

Run `node examples/plugin-with-polyfill/add-polyfill.cjs --from /path/to/AgentPolyfill --plugin /path/to/package --host pi apps`
from the AgentPolyfill checkout. The package keeps its extension that calls
`pi.registerMcpServer()`. Its second entry, `./vendor/apps/bundled.js`, serves
only its declared servers. Pi negotiates Apps on their own connections. The
package includes the renderer libraries and uses the person's Chrome or Chromium.

For a package called alpha, the viewer tool is `apps_alpha_open_mcp_app`. A
person can type that name in Pi to choose a result or append its ID or `last`. The newest participating
copy serves the group, with ties decided by package name. Set `"combine": false`
in `vendor/apps/bundle.json` to serve this package separately. Set `"ask": true`
to have Pi ask before enabling Apps. A saved **Not now** excludes that package
with either setting. Type `apps preference alpha` to change the answer. The
full Apps extension takes over for all servers.

The [copy’s README](bundle/README.md) describes the local processes, controls
and storage. The [manifest](bundle-manifest.json) lists the files and Pi entry.
To rebuild, install the locked helper dependencies including its development
dependencies and use `npm run build` here. `node build.mjs --check` compares
every file with a fresh build. `PI_APPS_BUILD_MODULES` can point to another
installation of the same locked helper dependencies. With this setting,
`npm test` runs the same suite in a temporary copy so the shared helper
can stay read-only.
