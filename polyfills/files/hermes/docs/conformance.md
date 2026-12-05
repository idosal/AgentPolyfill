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
| Grants intersect across the file and loaded settings. An absent list imposes no limit, an empty list grants none, and either skip list excludes a server | `test_file_and_loaded_server_limits` |
| Servers with tool filters or cost settings are left to Hermes with a reason. Malformed commands and arguments are refused | gateway `servers`, `call shop`, `[1]`, `test_cost_settings_leave_server_to_hermes` |
| A server taken off the list isn't called, even after a yes | gateway "Taken off the plugin's list…" |
| The plugin's settings come from its entry (`dir`) | gateway "The plugin's settings come from its entry…" |
| The bundle and the shared Python modules are what the sources build to | `npm run check` |
| Typed final yes on an earlier page makes zero upstream calls | gateway long question, `test_early_typed_yes` |
| Each call reaches the endpoint from its own snapshot when two entries share a name | `test_delayed_call_keeps_its_server` |
| Numeric off flags and Hermes pre-spawn rejections appear with a reason | gateway `servers`, `test_numeric_flags`, `test_unavailable_stdio_validator` |
| A new session ID on the same route retires the previous helper. A missing ID refuses the command | `test_reset_retires_child`, `test_missing_session_id` |
| Edits to any Files setting or a raw server entry cancel a pending yes | `test_edits_during_chooser` |
| Unexpected stdout EOF and unloading with a blocked writer reap the child and stop the writer | `test_stdout_eof_reaps_child_and_stops_idle_writer`, `test_unload_while_writer_is_blocked` |
| A replacement helper redacts retained targets. The newest targets fit within 1,200 strings and 1 MiB of serialized history | `test_idle_restart_remembers_targets`, `test_target_history_fits_restart_after_new_result` |
| Non-finite numbers and outgoing frames over 4 MiB fail locally. An incoming frame at the limit is accepted. The first excess byte stops the helper, even without a newline | `test_finite`, `test_oversized_frame_is_rejected_before_queueing`, `test_stdout_at_frame_limit_accepts_newline`, `test_oversized_stdout_without_newline_refuses_pending_request` |
| A late yes after the nine-minute lapse makes zero upstream calls | `test_late_final_yes` with a shortened host deadline, [chooser model](../model/README.md) with a lapse event |

Manual coverage in Hermes 0.23.6's classic CLI on macOS includes server listing,
decline by default, one saved file on approval, and a four-part chooser at 80 by 24.
CI runs the gateway test against Hermes 0.23.4.

**Upstream suite:** it has no Files scenarios.
