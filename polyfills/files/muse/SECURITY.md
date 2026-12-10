# Security

## Consent

Muse Code starts the MCP server over stdio and delivers events to the plugin's two
approved hooks. The first call returns the question and a display reference. Only the display hook emits the approval phrase. The
`PostToolUse` hook checks the reference and question digest and records a successful write of the whole question and phrase. Only a `UserPromptSubmit`
event for the session can approve it. The whole prompt must equal the phrase after
trimming and collapsing whitespace. An explicit decline clears a pending question. Other text
withdraws an approved one. Repeating an approved phrase grants no additional use.

A yes covers the SHA-256 digest of the displayed question, the selected upstream entry
and the Files settings for skips, origins, byte limit, destination and connection
timeout. At dispatch the server rechecks policy, the binding and the question's age. The
15-minute deadline runs from issue and includes its endpoint. A committed handoff spends
the yes even if the upstream call subsequently fails. A crash after spending can mean
the upstream received zero calls.

Startup retires every unspent approval recorded while a registered server was alive
in this plugin data folder, including approvals from a server that subsequently
crashed. Unanswered questions and approvals recorded between live servers survive
startup, subject to the same session, binding, permit and deadline checks.
Either off switch observed by the server purges every session's questions and
approvals. A prompt delivered while off revokes its own session even if the prompt is
the phrase. A failed prompt transaction withdraws a separate session permit. An old
phrase cannot reinstate it. If storage also prevents durable withdrawal, the hook
returns a blocking decision and asks for a restart. An off/on interval alone leaves
no record if the server never observes off and Muse omits the prompt hook.
An approval recorded with no live server can survive such an interval until its
deadline. A revocation after the handoff cannot recall a dispatched call.

## Local storage

The plugin data directory has mode `0700`. The single `files-confirmation.sqlite`
database has mode `0600`. SQLite serializes updates with `BEGIN IMMEDIATE`, waits up
to one second per busy lock, and commits with `synchronous=FULL`. Process exit releases
its database locks. Each server registers a fresh instance ID and its PID in the
startup transaction and removes its own registration on clean shutdown. The hook
checks registered PIDs with signal 0 in the approval transaction. A missing PID
(`ESRCH`) is dead. A reused PID or a permission denial can conservatively classify
an approval as given under a live server. A startup database error withdraws the
profile's permits and prevents that startup from serving calls.

An open row contains the session, question digest, display reference, display status, phrase, issue time,
binding digest, approval state and, for a yes given while a server was alive, its
instance ID. Upgrading retires all earlier phrases and retains the history of issued codes. Spending, revocation and purge delete
the row. Each running server sweeps expired rows every 15 minutes. An unsuccessful
write can leave an unusable row until replacement, cleanup or restart.

A private file under `files-permits/` holds only the current seven-digit code for its
session. Its presence and contents are required to spend a yes. Withdrawal works
independently of the SQLite write lock. A purge attempts every session permit and
deletes all question rows when SQLite permits a write. If a session permit cannot
be withdrawn, dispatch also requires a matching profile permit and SQLite generation.
A pending purge or a revoked generation requires fresh consent across the profile.
If storage prevents both profile revocation and a durable purge marker, the observing
process blocks dispatch until it clears the rows. Other processes require a durable
record to observe that failure. SQLite manages its own recovery journal.
The plugin creates no temporary copies of question text. At startup it removes legacy
confirmation JSON, its crash leftovers and old pid locks. Stop older plugin processes
when upgrading. The database retains issued integers without their arguments or session
identifiers to exclude collisions across the profile, including after a sweep or restart.

Downloaded files remain in `downloads/` or the configured destination until deleted.
The plugin log includes server and tool names and download counts. Removing the plugin
with `muse plugins remove mcp-files --delete-data` deletes its data folder. Files saved
in a separate destination remain there.

## Trust boundaries

- Muse's own approval of the plugin tool still applies. For upstream tools the typed
  phrase authorizes the plugin's separate connection.
- An absent selection file permits eligible user connections and native plugin servers.
  Each plugin server requires a current Muse approval for its installed definition.
  The Files plugin excludes its own servers. The typed phrase binds the selected
  connection and Files checks its eligibility again before dispatch. Names restrict discovery
  to those entries. An empty selection permits none. Project overrides, Muse-managed sign-ins, entries requiring
  host environment substitution and connections under enterprise management are
  excluded. Local servers receive the MCP SDK's default environment and their configured
  variables. The plugin does not read Muse's stored sign-ins.
- A process running as the same OS user can change local consent data or reach the
  server directly. Muse's shell approvals are relevant to that boundary.
- File access, addressing, credential handling, result redaction and download limits
  follow the shared client. [Shared client security notes](../codex/SECURITY.md)

## Reporting a vulnerability

Use this repository's private **Security → Report a vulnerability** form on GitHub
and identify `mcp-files` for Muse Code.

## Bundled copies

The Muse bundle kit checks the approved server, prompt hook and question hook
for each declaring plugin. Its inventory excludes personal connections,
shadowed entries and other copy launchers. Files restricts each session to the
owners it claimed and checks the current inventory again before spending a yes.

Muse qualifies the call tool with the serving plugin and its `files-copy`
capability. Only that tool’s completed call can display its pending question.
The phrase includes the declaring plugin’s native server ID. Each owner has a
separate `files-confirmation.sqlite`, permit directory and downloads folder in
its own Muse data directory under `mcp-files/`. The approval binds the serving
and declaring plugins, server table, Files settings, session and complete question.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.
