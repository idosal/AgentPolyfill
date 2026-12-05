# Files client conformance, in Hermes Agent

mcp-files for Hermes 0.1.0 uses the shared client in [`../../core`](../../core). The rules of the
File Uploads and Downloads extension, **Experimental**, at commit `8a859b8`, are in
[`client-rules.md`](../../core/docs/client-rules.md), and how the client meets each, with its test,
is in [the Codex plugin's table](../../codex/docs/conformance.md). The gateway tests install the plugin in an isolated Hermes profile and exercise its slash command.
The session tests use the installed Node bundle, local upstream fixtures and a scripted chooser
to control the order of answers, configuration changes and helper restarts.
[Gateway tests](../test/gateway.py) · [Session tests](../test/test_session.py) · [Shared transport tests](../../../../tools/hermes/shared/test_transport.py)

| What | Test |
|---|---|
| K1, C1, D10, K5: the tool is called once, the file is saved privately, and neither its address nor your credential reaches the answer | gateway "Yes: one call…" |
| The question shows the server, the tool, its arguments and the folder, without a secret from the configuration | gateway "No: nothing is called…" |
| "Do not call it", or no answer from the chooser, calls nothing | gateway "No: nothing is called…", "No answer at all…" |
| A long question comes in parts, only the last offers to call, and "Do not call it" on an earlier part calls nothing | gateway "A long question comes in parts…" |
| Each session has a connection of its own | gateway "Another session has a connection of its own…" |
| Every server is used without a `servers` list, only the named ones with it, never one in `skip`; one with a tool filter is left alone, with the reason; malformed commands and arguments are refused | gateway `servers`, `call shop`, `[1]`, the settings checks; `test_servers.py` |
| A server taken off the list isn't called, even after a yes | gateway "Taken off the plugin's list…" |
| The plugin's settings come from its entry (`dir`) | gateway "The plugin's settings come from its entry…" |
| The bundle and the shared Python modules are what the sources build to | `npm run check` |
| Typed final yes on an earlier page makes zero upstream calls | gateway long question, `test_early_typed_yes` |
| Each call reaches the endpoint from its own snapshot when two entries share a name | `test_delayed_call_keeps_its_server` |
| Numeric off flags and Hermes pre-spawn rejections appear with a reason | gateway `servers`, `test_numeric_flags`, `test_unavailable_stdio_validator` |
| A new session ID on the same route retires the previous helper. A missing ID refuses the command | `test_reset_retires_child`, `test_missing_session_id` |
| Edits to any Files setting or a raw server entry cancel a pending yes | `test_edits_during_chooser` |
| Unexpected stdout EOF and unloading with a blocked writer reap the child and stop the writer | `test_stdout_eof_reaps_child_and_stops_idle_writer`, `test_unload_while_writer_is_blocked` |
| A replacement helper redacts the same session's remembered targets | `test_idle_restart_remembers_targets` |
| Non-finite numbers and oversized outgoing frames fail locally | `test_finite`, `test_oversized_frame_is_rejected_before_queueing` |
| A late yes after the nine-minute lapse makes zero upstream calls | `test_late_final_yes` with a shortened host deadline, [chooser model](../model/README.md) with a lapse event |

**Checked by hand** in Hermes 0.23.6's classic CLI on macOS, in a throwaway Hermes home: the plugin
loaded, `/mcp-files servers` listed the server, the chooser showed the question with "Do not call it"
selected, choosing "Call it and save its files" saved the file once, and the default answer called
nothing. At 80 by 24, a long question came in four parts, each whole with its choices, and the call
ran once after the last. CI runs the gateway test against Hermes 0.23.4.

**Upstream suite:** it has no Files scenarios.
