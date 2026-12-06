# Files client conformance in Muse Code

The plugin implements downloads under the experimental Files extension at draft
commit `8a859b8`. The shared client covers the protocol and download rules.
[Client rules](../../core/docs/client-rules.md) · [Shared conformance tests](../../codex/docs/conformance.md)

The following claims apply to the packaged stdio server, hook commands and local store.
[Plugin regression tests](../test/plugin-test.ts) · [Bounded consent model](../model/README.md)

| Claim | Regression test |
|---|---|
| The first call and display hook show the question and phrase. Only a normalized whole user prompt approves. One yes authorizes one call, with a private saved file and scrubbed result. Hook stdout is JSON or empty and stderr is empty. | “a failed call cannot display…”, “the first call asks for a typed phrase…”, “two concurrent packaged calls…” |
| Session, displayed arguments and server entry bind the yes. An absent selection file permits eligible user and plugin connections. A plugin download requires the same phrase. Disabling its publisher before dispatch prevents the call. Names restrict discovery and an empty selection permits none. Project overrides and enterprise policy exclude connections. | “a yes is for the exact call…”, “a connection changed…”, “with no connection named…”, “only servers selected…”, “Files discovery respects project…” |
| The database is private. A live writer retains its lock and process death releases it. Competing consumers receive at most one handoff. | “a live SQLite writer…” |
| A pending question survives startup. A phrase approved between server processes permits exactly one matching call after startup. | “a headless approval between server processes…”, “overlapping servers…” |
| Startup retires approvals given under an earlier live instance across sessions, including after clean shutdown or process death. An overlapping server stays registered when another exits. | “startup after clean stop…”, “startup after SIGKILL…”, “overlapping servers…” |
| A different prompt withdraws approval. Either off switch observed by the server purges every session. A prompt delivered while off cannot approve. | “a yes lapses…”, “a prompt while disabled…”, “startup retires other sessions’ live-server approvals…”, “purge tries every permit…” |
| A timed-out prompt invalidates the old approval independently of the database writer. Replaying the old phrase cannot restore it. | “a prompt that times out…”, “a locked database and read-only permit directory…” |
| A fresh question gets seven random digits. Issued codes are reserved across sessions for the lifetime of the database. | “issued digits survive collisions…” |
| The age check runs inside the consuming transaction after the final policy lookup. The 15-minute endpoint is inclusive. | “the consuming transaction checks expiry…” |
| The client uses the current destination, size limit, origin policy, skip list and connection timeout. Each binds consent. A change during policy lookup can deny a prepared call. | “each call binds the current download settings…”, “a change during the final enterprise policy lookup…” |
| A transactional sweep preserves a concurrent fresh question. Upgrade removes legacy question files and crash leftovers. The SQLite upgrade discards approvals of unknown origin and retains pending questions and reserved codes. | “a sweep queued behind a replacement…”, “upgrade removes only legacy…”, “upgrade of the consent database…” |
| A resend-inducing HTTP response does not cause a second upstream tool call. Distributed bundles match source. | “a call answered with an HTTP status…”, “the bundles are what the sources build to…” |

**Checked in Muse Code 1.4.25**, headless (`muse exec` with one session ID) and a local
scripted model: the question calls nothing, a wrong reply approves nothing, the typed phrase
makes one call and saves the file, and a repeat needs a new phrase. The packaged checks use
local fixture servers and a stand-in enterprise policy command. Interactive use of
this revision, hosted-model behavior and Windows are unverified. The upstream conformance suite
contains no Files scenario. The model's bounds and the dispatch boundary are
described in its [README](../model/README.md).
