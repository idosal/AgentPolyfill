# Formal verification

Every polyfill family has an Everystate suite. Every shipped host adapter identifies its applicable suites, implementation entry point and host regression in [the coverage inventory](coverage.json). Several hosts share an implementation and a model.

From the repository root, use Node 22.18 or later and Python 3.

```sh
npm ci --prefix tools/formal-verification --ignore-scripts
node tools/formal-verification/run.mjs --list
node tools/formal-verification/run.mjs
```

Pass one family name, such as `tasks`, to check only that family. The inventory check runs first in either case. CI runs each family as a separate job.

| Family | What the bounded models check | Connection to the implementation |
| --- | --- | --- |
| Apps in Messages | Direct delivery: one opening tool call per reply, a sealed reply only for an enrolled and eligible recipient, one confirmation, no duplicate submission, and plain text when direct delivery isn't possible. Batched native replies: three cards, each written at most once and only after the earlier cards' receipts. | The broker tests cover single enrollment, expired confirmations, a lost acknowledgement that never sends a second invitation, a lost receipt that leaves later cards unclaimed, and a private HTTP result that stays a text reply. The iOS extension is outside this model. |
| Apps | Claude Code view lifecycle and consent. Pi receipt validity across two native clients, two resource URIs and disconnection. | The Claude Code suite includes earlier designs and reachable consent outcomes. The Pi probe obtains a real bridge receipt, refreshes the catalog, replaces the client and exercises resource access. The OpenCode terminal model checks that an approved call goes out only for the app still in the panel, in the session it came from. Its regression drives OpenCode 2.5's own terminal. |
| ARD | Two seed registries, duplicate and overlapping referrals, at most three referral requests and one referral hop. Search requests follow approval in the model. | The shared registry client runs against a local graph with duplicates, overflow and second-hop referrals. Its probe starts after consent. Each host owns its approval UI. |
| Events | Bounded delivery, wake accounting and relay mailbox isolation. Dedicated wake models cover Claude Code, Codex and Hermes. | The remaining forms share delivery behavior. Their wake mechanisms have host regression tests. The separate Events workflow also replays Quint traces in the TLA+ models with Everystate. |
| Files | A refusal makes no call. A yes permits one call, with two same-name files verified before naming, no replacement and cancellation at any point. Muse checks fresh, unrevoked, single-use approvals in one session: two digests for the question, server entry and Files settings, three representative codes that are never reissued, revocation while off, and purge at startup (15 minutes). Antigravity requires a fresh, matching, single-use ticket (one ticket, two call digests, 60 minutes). Hermes checks one to three pages, two grant tables and a nine-minute lapse. | Four loopback traces cover the combinations of good and bad bytes for the two files. Host probes exercise the Muse confirmation store, Antigravity ticket issue and claim, and Hermes chooser and grant reads. Antigravity owns its card decision. Hermes requires every page in order and the yes its last page offers; a yes typed on an earlier page cancels. It detects differences in grants, server entries and Files settings at its two reads. |
| Server Cards | With two possible endpoints, an add uses the reviewed target even if discovery refreshes during approval. The separate Cursor model checks the target selected in the same session for a native installation link. | The install probe exercises Codex’s add tool with a simulated host decision and records the actual configuration command. The Cursor probe exercises its shared target resolver. Cursor’s own Install button is outside the model. |
| Skills | For a manifested skill, the approved digest binds the loaded bytes even after a verification failure and metadata refresh. | The shared Skills client loads one version successfully and refuses a changed manifest on retry. Dynamic skills, host-specific approval UI and command permissions are outside this model. |
| Tasks | Two sessions reuse one local handle for different remote tasks. Reopening a store preserves the originating session’s lookup. | The probe creates and reopens the production on-disk stores in both start orders. T3 with Pi uses the Pi implementation. Polling and host notification delivery are outside this model. |
| Muse and Grok Bot | Their own approval, delivery, task and discovery rules, shared by the ARD, Events, Server Cards, Skills and Tasks forms. Muse Events also uses the shared delivery models. | [The host kit models](../muse-grok/model/README.md) list each property, its bounds and the packaged adapter tests that cover it. |

Each new suite has an invariant expected to hold, a deliberately altered model expected to violate a **named** invariant, and a witness showing the modeled operation is reachable. Each `.cfg` must have an expected verdict. Suites with an `observations` entry also check traces from production code with local test doubles. An exhaustive result applies within the model’s stated bounds. A host regression path records where to check the adapter separately.

When adding a family or host, register it in [coverage.json](coverage.json). Reuse a suite when the implementation shares its behavior. If an adapter changes the behavior covered by the suite, add a model or configuration that represents the difference and connect it to an executable check. The inventory covers every directory under `polyfills/`.
