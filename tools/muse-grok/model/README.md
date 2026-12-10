# Host kit safety models

Pinned Everystate explores finite TLA+ specifications. Each specification has a normal configuration and separate negative controls. A control passes only if Everystate reports the expected invariant violation. The model checker and the packaged adapter tests run in the host kit workflow.

| Model | Property | Bounds and corresponding implementation checks |
| --- | --- | --- |
| RoutineDelivery | A crash or restart cannot authorize a second POST. Only a refusal (HTTP 408 or 429), which started no run, is sent again automatically; the refusal is cleared before each resend, so a stop during it leaves the batch held, and a refused batch is never taken as delivered. A deliberate retry preserves the original body. A local read requires an exact accepted batch. Expiry retains unsent events. | Two events, one explicit retry and one refusal per batch, two title settings, one routine. The Grok bridge, SQLite inbox and packaged CLI tests cover persistence, retention pressure, migration, redirects, timeout, refusals with `Retry-After`, concurrent ownership and operator confirmation. A replay follows a refusal, a restart and the resend to acceptance. An operator-authorized retry after an ambiguous response can create a second hosted run. That Grok's routine webhook answers 408 or 429 only for requests it didn't process is an assumption. |
| WorkerWakeDelivery | In the hosted Grok Bot Worker, a batch reaches at most one run unless the operator retries it, and counts as delivered only after a run read it, Grok accepted the request, or the operator confirmed it. Only a refusal (HTTP 408 or 429) goes out again on the backoff. After a timeout, a network error, a 5xx or a restart during the request, the Worker waits for a read and sends the batch again only if none arrives in time; a read settles the batch at once. | One batch, up to three requests and one operator retry, with runs that start or read late. The model relies on a run Grok started reading its batch within `UNCERTAIN_WAKE_WAIT_MS` (default five minutes) of the request; a control that drops this finds a second run, as do controls that resend an unclear outcome on the backoff, ignore a read, or resend at once after a restart. A witness shows an unclear batch reaching one run after the wait without the operator. The Worker tests run each path against `wrangler dev`: a read before a failed reply, a read during the wait, a 502 resent only after the wait and a 429 on the backoff, and a request cut off by a restart. |
| GrokPublicSkillRead | A prepared public read can release one current selection while its route remains eligible. | Assumes Grok enforces Needs approval on the read tool. Negative controls forward a denied call, accept a stale manifest or revoked route, or reuse a spent request. The model covers one selection. The packaged reader tests bind the publisher, main file and optional reference. |
| NativeSkillRead | Redeeming a native selection asks for consent once. Returned file identity and version match the approved request. The caller must still be connected and the publisher connection must have the same generation. | One short-lived selection, two possible files and two versions. The packaged tests race two consumers, decline the first request and verify that remote reads request separate approvals. A follow-up that requests existing material closes the native reader for that turn in the packaged tests. |
| SkillApproval | A supporting file can be returned only for its own session, publisher and manifest, after exact membership and content verification. A new read request clears the old grant. | Two sessions, two source identities, two manifest digests, listed and unlisted files, matching and mismatched bytes. The packaged Skills tests exercise publisher replacement, changed content and cross-session refusal. The default local approval prompt and the optional remote owner dialog are macOS features. |
| CloudRoutineCheck | A publisher never makes the Events Cloud fail a check while it is up. No event is reported twice, and every event Grok's trigger counts as seen was reported, through skipped checks, a pause and a re-save. The user's Mac speaks up only after a pause, never for a skipped check alone. | Three events, outages and a slow publisher. After two failed checks the trigger skips one, as observed; Grok can also pause a routine, under conditions not known, so here a third failed check pauses it until re-saved. It keeps the event ids it reported throughout. Negative controls make a check wait for the publisher, have the bot repeat the waiting events, notify the Mac at the shorter limit, or have a re-saved trigger count waiting events as seen (the host behavior the design relies on not happening). A witness confirms an event that arrived during a pause is reported after a restart. The hub's resilience test runs a slow publisher and both limits against `wrangler dev`; a live run in Grok Bot showed the skip and the resumption. |
| WatchConfirmation | The same request can consume a typed confirmation once, in its session and for its endpoint. | Two sessions, two requests per session, two endpoints, two phrase codes, and expiry. A generation distinguishes consecutive requests even if a phrase code is reused. The recurring Events tests cover the prompt hook, replacement, expiry, and endpoint changes. |
| TaskHandles | Each job starts through its source-specific allowlist. Poll and cancel resolve a live handle through the issuing publisher connection. | Two sources, two tools and two handles, including expiry. Stdio and HTTP tests exercise the real packaged adapter with a separate FastMCP publisher. Grok's HTTP bearer represents one operator. Anyone holding the bearer and a valid handle shares its authority. |
| DiscoveryHandoff | Directory and Server Card discovery can prepare a connection to a shown endpoint. Preparing a plan leaves the host configuration untouched. | Two cards and two endpoint identities. Muse caches discoveries per session. The Grok helper fetches its card during the command. The host-specific discovery suites check actual URLs, plan quoting, existing connector names and recorded host interactions. |

The models cover these protocol decisions under the stated bounds. They assume working cryptographic primitives, a private operating-system account, correctly identified sessions and atomic database commits. Model checking does not establish filesystem durability on every platform, remote service availability, parser correctness or model behavior on a natural-language question. The real-host evidence and remaining limitations are in the [setup guide](../../../docs/muse-grok.md).

From the repository root, install the version in the lockfile and run both the bounded models and the recorded Skills action sequence.

```sh
npm ci --prefix tools/formal-verification --ignore-scripts
node tools/muse-grok/model/check.mjs
node tools/muse-grok/skill-trace.mjs
```

The runner exits unsuccessfully on a parsing error, timeout, unexpected violation, missing counterexample or incorrect tool version.

`TaskChoice` models one pending preference on one task. The publisher can change its question or lose the acknowledgement after receiving an answer. A cancellation request closes the reader's answer path even while the publisher still shows the old question. Everystate checks freshness and single delivery, detects four intentionally broken variants, and confirms that a valid answer can reach the publisher. The packaged integration tests exercise the corresponding connector calls.

The lost-acknowledgment trace in `lost-ack.json` is shared with the packaged watcher test. Everystate checks that this sequence can reach an accepted second batch with the first batch readable. The CLI test runs the real watcher process, accepts a request on a loopback receiver, withholds its response, kills the sender, and compares the observable ownership, held batch, queue, reads and POSTs through restart and operator confirmation. It covers that concrete schedule.

`RememberPublisher.tla` checks the URL handoff over two public origins. A cache entry requires matching entered and installed origins. A route requires a current inspection after restart. The three injected faults retain canceled input, skip the origin check, or activate from disk at startup. The model starts from observed form and inventory transitions. Accessibility timing, exact field selection, and filesystem permissions are covered separately by the Swift tests and require real-host verification.

`SavedPublisherRecovery` models two installed publishers with independent saved addresses. Restart clears live routes. Recovery verifies the current address before restoring a route. The finite check also tries cache-only activation, retention after observed removal, and reuse of an old address. The model assumes a complete observed inventory. It cannot establish whether or when Grok displays a changed inventory to the observer.


### Private Events delivery

`EventsGrant.tla` models two successive logins under one name, one destination whose address can change, and one queued event. The invariant checks the grant and destination at send time. An explicit owner disable or a new login invalidates the old authorization. Each host has a separate binding. Actual tests exercise both hosts, including one remaining enabled after the other is disabled. The model covers local authorization at handoff. An HTTP request already in flight and the publisher’s own revocation latency are outside its bounds.

From the repository root run:

```sh
npm ci --prefix tools/formal-verification --ignore-scripts
node tools/formal-verification/node_modules/everystate/bin/everystate.mjs -json -workers 1 -deadlock -config tools/muse-grok/model/EventsGrant.cfg tools/muse-grok/model/EventsGrant.tla
```

Everystate 0.4.2 explored 98 distinct states through depth 13. Setting `CheckAuthorization = FALSE` violates `NoUnauthorizedDelivery`. Replacing the invariant with `NeverDelivers` produces a successful-delivery trace.

### Muse one-shot monitor

`AttachedMonitor.tla` checks one listener, one protected publisher grant, one owner confirmation and one ticket. Polling requires approval, the feed stays open while the notice awaits a read, and the notice can be read once while the grant is valid. The model allows cancellation and revocation. It cannot predict whether a model will tell the user that the ticket arrived.

After installing the pinned Everystate dependency as above, run:

```sh
node tools/formal-verification/node_modules/everystate/bin/everystate.mjs -json -workers 1 -deadlock -config tools/muse-grok/model/AttachedMonitor.cfg tools/muse-grok/model/AttachedMonitor.tla
```

The default configuration reaches 24 distinct states. Changing `Fault` in a disposable copy of the configuration to `"early-poll"`, `"close-on-send"` or `"ignore-revocation"` violates `ApprovedPolling`, `UnreadFeedHeld` or `ScopedSingleRead`, respectively.
