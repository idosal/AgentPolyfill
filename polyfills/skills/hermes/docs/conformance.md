# Skills client conformance for Hermes

mcp-skills 0.2.1 implements the [Final text of SEP-2640](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/2eb3a8e345aaee53461a3c5c5f6900659d3ecb27/seps/2640-skills-extension.md).
Of 60 client rules, 53 are met, six have a stated exception (D2, V8, W1, X5,
X9 and X13b) and F1 is inapplicable. The [shared rule list](../../core/docs/sep-2640-client-rules.md)
gives the full text. The [shared client](../../codex/docs/conformance.md)
supplies the protocol behavior unless the table specifies a Hermes requirement.

## Capability negotiation and the wire

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| C1 | `skills/list` and `skills/get` only after seeing the server's declaration. | met | Shared client. |
| C2 | No `resources/directory/read` without `directoryRead: true`. | met | Shared client. |
| G1 | `skills/get` takes the URI of a skill's `SKILL.md`. | met | Shared client. |
| S2 | Pagination with `nextCursor`. | met | Shared client. |
| S4 | `ttlMs` and `cacheScope` are freshness hints. | met | The listing is read again after `ttlMs`, at most every ten seconds; the stubs follow from the next session. A server whose listing fails keeps the stubs it had. |

## What a skill is

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| F1 | Honour the Agent Skills specification's compatibility mechanisms. | n/a | It defines none yet |
| R1 | Never resolve the authority of a skill URI. | met | Shared client. A stub's folder is named from the server label and skill name, never from the URI's authority. |
| R2 | A `skill://` URI alone does not make a skill. | met | Shared client. |
| S1 | A partial listing is no proof; load by URI alone. | met | `load_skill` takes any server and URI. |
| E1 | An entry without a valid `resources` is never loaded. | met | Nor listed in Hermes. |
| E2 | A size mismatch is a verification failure. | met | Shared client. |
| E3 | MAY decline `"dynamic"` skills. | met | Loaded, said to be unverifiable, and asked about at every load (its approval key holds a fresh nonce). |
| L1 | Support 512 resources and 16 MiB. | met | Shared client. |
| L2 | Tell the user why a skill past a limit is declined. | met | From the entry alone, in `list_skills` and before Hermes's question; no stub is written for it. |
| L3 | The size limit applies to what a `"dynamic"` skill retrieves. | met | Shared client. |
| M1 | Ignore unknown `io.modelcontextprotocol/` metadata keys. | met | Shared client. |
| M2 | `_meta` keys for skill resources use the extension's prefix. | met | The plugin sets none |

## Identity and names

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| U1, U2 | Keep both halves of a skill's identity (server, `uri`) everywhere; never key on the `uri` alone. | met | The registry, each session's held entries, the approval keys (a digest of where the server is, the URI and the manifest), what the Python half records for X8, and every tool take the pair. |
| U3 | A path where skill content is materialised encodes the server identity. | met | No skill content is written. A stub (the plugin's own words and the listing's name and description) is at `$HERMES_HOME/mcp-skills/stubs/<server>-<name>[-<hash>]/SKILL.md`. |
| N1, N2 | Do not assume unique names; disambiguate a collision within a listing. | met | Both are listed, each with part of its URI's hash in its name. |
| N3 | Resolve names in a per-origin namespace, by a host-assigned label. | met | Hermes lists a served skill as `mcp-skills:<server>-<name>`, with the server label Hermes registers. |
| N4 | A served skill never shadows a same-named skill from another origin. | met | Its name always carries the plugin's namespace and the server, so it never equals a local skill's name, and no stub can take another's name. |
| X7 | Identify servers by the host's label, not `serverInfo.name`. | met | Shared client. |
| X9 | SHOULD surface collisions to the user. | exception | As in Codex: `list_skills` marks two skills of one server with the same name; a served skill whose name a local skill also has is not flagged, and the two names differ in Hermes's list |

## Reading and verification

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| D1 | A read of a `SKILL.md` by another route is not a load. | met | Only `load_skill` loads. Hermes's own `skill_view` of a stub reads the plugin's stub, not the skill. |
| D2 | Return such content as an ordinary resource read. | exception | Hermes's generic resource tool (`mcp__<server>__read_resource`) is refused for a served skill's files rather than returning them: it would neither ask nor check digests (V4). Other resources read as usual. |
| D3 | Relative references resolve against the skill's root. | met | Shared client. |
| V1, V2 | Verify each file against its digest; never use unverified content. | met | Shared client. |
| V3 | Recover from staleness with `skills/get`. | met | Shared client. |
| V4 | While acting on a skill, resolve its files only to the held entry's URIs. | met | `read_skill_file` resolves against the entry the session loaded. Hermes's generic resource tool is refused for any file of a listed skill, any `skill://` URI, and any file under a skill the session loaded by its URI alone. |
| V5 | A read of an unlisted file is a verification failure. | met | Not requested at all. |
| V6 | Compare `SKILL.md`'s frontmatter with the entry, field by field. | met | Shared client. |
| V7 | Never retrieve files ahead of need: not on connection, listing, or approval. | met | Stubs come from the listing alone; Hermes's question needs no file. `/mcp-skills show` fetches the `SKILL.md` because you asked to read it. |
| V8 | SHOULD cache what is retrieved; serve a cached file only for the same digest. | exception | As in Codex: in memory, per helper, keyed by server, URI and digest. Nothing on disk, by choice |
| V9 | A digest match is not a security boundary. | met | Shared client. |
| W1 | Hold the entry from the load until, at the earliest, `SKILL.md` leaves context. | exception | Held per Hermes session while the helper runs. **Limit:** when the helper starts again (a gateway restart, or a change in the servers it may use), `read_skill_file` asks the model to load the skill again, and Hermes asks you unless you approved that version for the session or always. What the session loaded is kept across that (`ctx.state`), so X8 and V4 still hold |
| Y1, Y2, Y3 | A directory read never extends the manifest; a new child is a changed skill. | met | Shared client. |
| Y4 | Surface `directoryRead` to the model. | met | `list_skill_directory`. |

## Security considerations

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| X1 | Treat served skill content as untrusted input. | met | As in Codex: fenced with a per-answer marker, unprintable URIs refused, descriptions cleaned. A stub's description has no angle brackets, so it can't open or close a tag of Hermes's system prompt. |
| X2 | Treat served skills as a higher-risk surface than tools. | met | A skill needs your own yes through Hermes's approval before anything of it is fetched; none is loaded where Hermes approves without asking, or where the plugin can't tell. |
| X3, X4 | Tag content with its server; never present it as a local skill. | met | The stub, the question, the loaded text and every file say which server; the name carries `mcp-skills:` and the server. |
| X5 | No host-side code execution from a served skill without explicit per-skill approval: (a) declarative fields ignored; (b) the gate applies to code execution while acting on the skill. | exception | (a) No frontmatter field has any effect, and none reaches a stub. (b) A skill is loaded only after you answer Hermes's approval for it (or approved that version before); with nobody to ask, Hermes fails closed; with `--yolo`, a session's `/yolo`, `hermes -z` or `approvals.mode: off`, the plugin refuses the load before Hermes is asked. After the yes, commands go through Hermes's approvals as for any skill. **Limits:** a skill loaded with your yes is held to no more than your Hermes approvals; unattended approve modes (`approvals.cron_mode: approve` and the like) approve loads as you set them to; telling `/yolo` uses a check that isn't on Hermes's published plugin API (README, "Hermes calls it uses"). |
| X6 | A skill of server A never causes a read against B. | met | `read_skill_file` reads only from the skill's server. |
| X8 | Gate any cross-origin read behind per-call approval naming both servers. | met | The `pre_tool_call` hook puts every `mcp__<server>__read_resource` call against another server, while the session holds a skill, to Hermes's approval, naming both servers, with a fresh key per call so no kept answer covers another. Through Tool Search's `tool_call` too (Hermes runs the hook per entry). Fails closed: if what the session loaded can't be read or saved, or the call names no session, every resource read is asked about; where Hermes approves without asking, such reads are refused. The tool's name is matched to its server as Hermes names it (shortened past 64 characters); where it can't be placed surely, the read is asked about. Hermes reads resources only through that tool (it doesn't follow resource links on its own). |
| X10 | Never honour frontmatter that widens permissions (`allowed-tools`). | met | Shared client. |
| X11 | Served resources are not higher-authority; user policy decides whether a skill loads. | met | Content arrives as a tool result. Hermes's per-skill switch (`skills.disabled`, by the `mcp-skills:` name) is honoured: such a skill is refused and none of its files read. |
| R3 | A nested `SKILL.md` read as a file is plain text. | met | Shared client. |
| R4, X12 | A nested skill needs its own consent. | met | Asked about on its own, and the question says it is nested. |
| X13a | Show the origin server. | met | Everywhere: the stub's description starts with its server, and Hermes's question names it. |
| X13b | Let users inspect a skill before it is loaded. | exception | Hermes's question ends with `/mcp-skills show <server> <uri>`. That command shows you the `SKILL.md`, checked against its digest; a slash command's answer goes to you and not into the conversation, so the model doesn't see it. **Limit:** it's a step of your own (deny, type it, ask again), because Hermes's approval offers fixed answers; and for a generated (`"dynamic"`) skill, the load generates it again, so what loads may differ from what you read. The preview is private in the terminal gateway. |
| X13c | MAY gate loading per skill. | met | Always: each load is put to Hermes's approval with a key of its own. |
| X14 | A kept approval is bound to every `uri` and `digest`, revoked when they change; a `"dynamic"` skill cannot be covered. | met | The approval's key is a digest of where the server is, the URI and the manifest hash; the load refuses any other version. |
| X15 | A disk cache: integrity, outside every skill-discovery path, origin kept. | met | No skill content is cached on disk. The stubs, registered with `ctx.register_skill` from the plugin's own folder (not a folder Hermes scans for skills), hold the listing's name and description and the plugin's words, and are rewritten from the listing at each start. |

## Host integration

On Hermes 0.23.6, enabled portable plugin servers use the same skill load and resource read approvals as profile servers.

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| H1 | (*guideline*) Surface enabled entries in context; let the user inspect and enable or disable each, with provenance. | met | Hermes lists them with its skills, each marked with its server; `skills.disabled` turns one off; `/mcp-skills show` lets you read one. |

## Rules of the Beta page that SEP-2640 does not state

| Id | Rule | Status | Hermes behavior |
|---|---|---|---|
| C3 | Every request carries the request metadata in `params._meta`. | met | On a 2026-07-28 connection, as in Codex. |

The plugin reads eligible profile and registered portable servers at each turn
and tool call. The same `settings.servers` and `settings.skip` apply to both.
The approval gate refuses loads if it cannot establish that Hermes will ask.
