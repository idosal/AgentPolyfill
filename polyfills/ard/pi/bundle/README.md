## What this is

This is ARD from AgentPolyfill. The Pi plugin containing this folder carries
its own copy. It can look up MCP servers on origins the plugin author lists,
and search up to three registries the author lists.

## What it does on this machine

ARD runs inside Pi. The first time, Pi asks whether to turn it on for this
plugin. An unattended session leaves the copy off. Before every search Pi
shows the exact words and registry endpoints. Only **Send the search** sends
the words. Registry results, card links and referrals appear as text.

A domain lookup reads public ARD manifests, AI Catalogs, page links and
Server Cards on the selected origin. The copy shows a Pi add command for
supported remotes. It starts no processes and never reads or edits your MCP
configuration. Running a displayed command is your choice.

The newest approved copy serves the participating plugins’ lists together.
A plugin can serve its lists separately. Installing the full ARD extension
from the clone makes the copies stand down.

Pi saves your answer in `~/.pi/agent/ard-discovery-pi-choices/<plugin hash>/choice`.
The hash identifies the package and its location. `PI_CODING_AGENT_DIR`
replaces `~/.pi/agent`. Pi may keep tool results in its session history.

## Turn it off

Type `ard preference <package>` in Pi and choose **Not now** to turn off ARD
for that plugin. Choose **Turn on** to enable it again. Type `ard preference`
to see which package names Pi accepts.

For all copies, start Pi with `ARD_DISCOVERY_DISABLED=1 pi`. Unset the
variable and restart Pi to use your saved answers again.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
