# MCP Tasks for Muse Code

Version 0.1.5 discovers user connections and servers shipped by enabled native plugins in Muse Code 1.4.25. A plugin publisher appears as `plugin:<plugin-id>:<server-id>`. Discovery grants no permission to run a job. To enable specific tools, use their exact names in `sources.json` in the Tasks plugin data directory.

```json
{
  "sources": {},
  "tools": { "plugin:garden:jobs": ["export_report"] }
}
```

Start a new session after changing the allowlist or adding a publisher. The adapter checks the current Muse connection before starting a job and before using its handle. Disabling or removing a publisher retires the handle on its next use. Explicit URL sources and the standalone connector use their existing allowlists.

A plugin server must have a current `trusted_enabled` decision and offer the Tasks extension. Project overrides and enterprise policy apply to discovered connections. An explicit Tasks URL takes precedence over a discovered connection to that endpoint. Between Muse settings and a plugin, the user connection takes precedence for the same endpoint. Conflicting declarations under one name are skipped.

Plugin HTTP servers require HTTPS or loopback HTTP without credentials, a query or a fragment. Stdio supports a bare executable on `PATH` or one file resolved inside the installed package. Imported manifests, unresolved variables, other path arguments, names longer than 64 characters and the Tasks plugin itself are skipped.

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Task lifecycle and settings](../../../docs/muse-grok.md#run-a-task) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

For a question with one required text field, Muse shows the question and a reply
prefix. Type that prefix followed by your answer in the same chat. The plugin
uses the text Muse received when you submitted that message. It checks the
task, publisher and pending question again before sending the answer.
Typed answers need Node 22.13 or later with SQLite and the plugin’s enabled
prompt hook. If Muse asks you to approve the updated plugin, review its
`UserPromptSubmit` hook so it can receive the answer you type.

## Bundle Tasks in another plugin

From the AgentPolyfill checkout, run the setup command with your native Muse plugin's path.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from "$PWD" --plugin /path/to/plugin --host muse tasks
```

The manifest installs six files in `lib/tasks` and adds the `tasks-copy` stdio server and
`tasks-copy-prompt` prompt hook. Keep both licences and the release marker with the launcher.
Use Node 22.13 or later with SQLite on Muse's PATH. Approve the plugin in Muse after
installation or an update that changes its capability definitions.

The copy starts automatically and serves the publisher tools listed by its owner's approved servers.
The copy needs no entries in `sources.json`. Muse applies its usual tool approval to
`run_task`. Call it once for a job, then use the session handle to check or cancel it.

For a text question, type the displayed reply prefix and your answer. If the
field asks for an email address, a URI, a date or a date and time, the question
says so.
When a job asks you to choose from a list, Muse can show the publisher’s question
and options in chat. Choose an option to send its original value to that job.
The copy checks the question again before sending your answer. If delivery is
uncertain, check the same handle to see whether the job continued.

Set `"ask": true` in `lib/tasks/bundle.json` to ask before serving, or
`"combine": false` for a separate tool set and handle store. Combining copies elect the
newest version, then the first plugin ID for a tie. A unique server uses its declared name.
A repeated name appears as `<plugin>/<server>`. An enabled `mcp-task-monitor` takes precedence.

When the copy cannot confirm its plugin or read the workspace server settings, the prompt hook explains why it is inactive. Type `tasks help` to see the reason.

[Bundle manifest](bundle-manifest.json) · [State and off switches](bundle/README.md)
