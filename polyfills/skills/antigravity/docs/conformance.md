# SEP-2640 client rules in Antigravity

Revision: **Final, commit `2eb3a8e`**, [published specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/2eb3a8e345aaee53461a3c5c5f6900659d3ecb27/seps/2640-skills-extension.md).
Rule IDs follow the [Codex table](../../codex/docs/conformance.md). This table
describes Antigravity adapter 0.1.2.

On CLI 1.5.25 a plugin skill uses the host’s qualified server name for its origin, placeholder, approval and supporting reads. The same manifest, content and ticket checks apply to personal and plugin servers. The adapter refreshes plugin eligibility before using a cached listing.

## Capability negotiation and representation

| ID | Client rule | Antigravity behavior |
|---|---|---|
| C1 | Send Skills requests only after a declaration, with resources. | Met. The approval hook also checks the declaration on its own connection. |
| C2 | Require `directoryRead: true` before directory requests. | Met. |
| G1 | `skills/get` takes a SKILL.md URI. | Met. |
| S2 | Read pagination cursors. | Met. Listings stop after 64 pages or 2,000 entries per server. Additional skills can be loaded by URI. |
| S4 | Treat TTL and cache scope as freshness hints. | Met. Listings have a ten-second refresh floor. Loads always fetch current metadata. |
| F1 | Follow Agent Skills compatibility mechanisms. | Not applicable. No compatibility mechanism is defined at this revision. The adapter compares all frontmatter fields. |
| R1 | Never resolve a skill URI authority. | Met. |
| R2 | A `skill://` URI alone is not a skill. | Met. |
| S1 | Support skills absent from a partial listing by URI. | Met. |
| E1 | Refuse invalid/missing `resources`. | Met. |
| E2 | Treat size mismatch as verification failure. | Met. |
| E3 | MAY decline dynamic content. | Met. |
| L1 | Support 512 resources and 16 MiB per skill. | Met. |
| L2 | Explain a limit refusal. | Met. The adapter checks declared sizes before fetching any file. |
| L3 | Bound dynamic retrieval by total size. | Met. |
| M1 | Ignore unknown reserved metadata keys. | Met. |
| M2 | Use the extension prefix for resource metadata. | Met. Only protocol metadata is added. |

## Identity and names

| ID | Client rule | Antigravity behavior |
|---|---|---|
| U1, U2 | Key identity by server and URI. | Met. Approvals, held entries and file requests retain the server and URI. |
| U3 | Materialized paths encode origin and URI. | Met. Placeholder paths encode the server and URI. They contain metadata only. |
| N1, N2 | Do not assume unique names; disambiguate. | Met. URI hashes distinguish same-name entries. |
| N3 | Use host-assigned per-origin namespaces. | Met. The host server name determines identity. The folder hash preserves distinctions between shortened labels. |
| N4 | Never shadow another origin's skill. | Limited. Generated names contain the plugin prefix and origin and URI hashes. Local folders using the reserved naming pattern can collide. |
| X7 | Use the host label, not `serverInfo.name`. | Met. |
| X9 | SHOULD surface name collisions. | Limited. The listing identifies same-server collisions. The host does not expose all local skill names. |

## Reading, caching and verification

| ID | Client rule | Antigravity behavior |
|---|---|---|
| D1 | Reading SKILL.md through another route does not load it. | Met. |
| D2 | Such reads are ordinary resource reads. | Met. |
| D3 | Resolve relative references against the skill root. | Met. |
| V1, V2 | Verify digests before using files; discard mismatches. | Met. |
| V3 | Recover from stale listings with `skills/get`. | Met. Both the question and the load use current metadata. Retries remain bound to the expected manifest. |
| V4 | Read only the held manifest's URIs. | Limited. Plugin reads are bound to the conversation’s manifest. Other host resource tools operate outside this boundary. |
| V5 | An unlisted file is a verification failure. | Met. |
| V6 | Compare all frontmatter fields with the entry. | Met. |
| V7 | Fetch files lazily, never at connection/listing/approval. | Met. |
| V8 | SHOULD cache retrieved files only for the same digest. | Limited. The content cache lives in memory and is scoped to the conversation. |
| V9 | Digest match means consistency, not trust. | Met. |
| W1 | Hold the loaded entry while SKILL.md remains in context. | Limited. A restart discards held entries. Supporting reads then require a new gated load. |
| Y1, Y2, Y3 | Directory reads cannot extend a held manifest. | Met. Static directory entries come from the held manifest. |
| Y4 | Surface directory support to the model. | Met. |

## Security and consent

| ID | Client rule | Antigravity behavior |
|---|---|---|
| X1 | Treat server content as untrusted. | Met. Returned content carries its origin, uses random delimiters and identifies hidden characters. |
| X2 | Treat skills as higher risk than ordinary tools. | Met. |
| X3, X4 | Tag origin and distinguish from local skills. | Met. |
| X5 | Ignore permission-widening fields; require explicit per-skill consent before execution on its behalf. | Limited. The load requires consent. Subsequent actions use the host’s permissions. |
| X6 | A's skill does not read from B. | Met. |
| X8 | Gate cross-origin reads with per-call consent naming both origins. | Unmet. CLI 1.5.17 and App 2.35.1 allow a built-in resource read to proceed even when the hook requests cross-origin approval. |
| X10 | Never honor `allowed-tools` or equivalent permission grants. | Met. |
| X11 | Served resources gain no authority; user policy decides loading. | Limited. Server selection follows plugin settings. The host provides no per-skill execution policy. |
| R3 | Reading nested SKILL.md as a file is not activation. | Met. |
| R4, X12 | Nested skills need separate approval. | Met. The card identifies nesting when the outer skill is in the catalog. |
| X13a | Show the origin server. | Met. |
| X13b | SHOULD allow inspection before loading. | Unmet. The card shows origin, URI, description and counts. There is no private content preview. |
| X13c | MAY gate loading per skill. | Met. |
| X14 | Persist approval only for the complete set of addresses/digests; revoke on change; exclude dynamic skills. | Met. The approved version is bound to the server location. Dynamic loads always ask. Approval is saved only after successful verification. |
| X15 | Keep disk content caches outside discovery, preserving origin and integrity. | Met. Only catalog metadata and adapter-authored placeholders are persisted. |

## Host integration and protocol metadata

| ID | Client rule | Antigravity behavior |
|---|---|---|
| H1 | Guideline: surface enabled skills, provenance, inspection and enable/disable. | Limited. Placeholders expose served skills. Server filters are available. Per-skill host policy and private inspection are unavailable. |
| C3 | Beta-page rule: request metadata on 2026-07-28. | Met. |

## Antigravity limits

The App and CLI supply conversation-bound tickets for eager plugin tools. A missing, expired, replayed or mismatched ticket prevents the read. Antigravity IDE lacks these hooks. CLI 1.5.17 and App 2.35.1 do not present the requested cross-origin read approval for the built-in resource tool.
