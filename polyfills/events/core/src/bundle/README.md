# Shared bundle primitives

Bundle `./index.ts` with the adapter. It imports only Node built-ins and reads no environment at import time. Checked on Node 22.23.1, macOS 15.4.1.

The Tasks, Skills, Files and Events clients import [local-opening.ts](local-opening.ts) directly. It owns the stdio pipe during SDK negotiation and closes it on timeout or shutdown. A peer that closes during discovery can receive a fresh legacy handshake within the original deadline.

## Family and copy declarations

`defineFamily(value)` returns a frozen `Family` with a frozen copy of its state folder names. Invalid values throw an error naming the field.

| Field | Accepted value |
| --- | --- |
| `id`, `key` | Family ID and token for server keys, flags and folders. Each starts with a lowercase letter and contains up to 32 lowercase letters, digits or hyphens. |
| `label` | Display name of 1 to 32 printable ASCII characters. |
| `full`, `marker` | Host plugin name and version-file name. Each starts with a lowercase letter or digit and contains up to 64 lowercase letters, digits, dots, underscores or hyphens. |
| `off` | Global off switch. Starts with an uppercase letter and contains up to 64 uppercase letters, digits or underscores. |
| `offAliases` | Optional. Up to four more names of the same switch, for a family whose adapters already read more than one. `familyOff(family, env)` is true when any of the names is `1`. |
| `askDefault` | Boolean default for the permission question. Pass it to `readSettings` as `{ ask: family.askDefault }`. |
| `names` | Object mapping state folder roles to a folder name, or a relative path of folders separated by `/`. No backslash, `..`, control character, empty segment, or leading or trailing `/`. |

The recognisers inspect declared server data without reading installed files. An unrecognised declaration returns `undefined`.

| Recogniser | Declaration | Result |
| --- | --- | --- |
| `codexCopy(server)` | Command `node`, cwd `.`, exactly a script with basename `helper.js` followed by `--bundled`. | `{}` |
| `antigravityCopy(server)` | Any argument `--agentpolyfill-<key>-bundle` with an optional `=value`. | `{ key }` |
| `museCopy(capability)` | ID ends in `-copy`. The command ends with a script ending in `-bundle.mjs` and a `--<key>=<version>` argument. | `{ key }` |
| `copilotCopy(server)` | The first non-option argument names a script under `${PLUGIN_ROOT}/lib/` and the last is `--bundled`. The Copilot Events manifest declares extensions instead. | `{}` |

## Settings and election

- `parseSettings(value, defaults?)` reads boolean flags from a plain object. An omitted `ask` or `combine` uses its family default, falling back to `false` and `true` respectively. Invalid objects or flags give `ask: true` and `combine: false`.
- `readSettings(file, defaults?)` accepts a regular UTF-8 `bundle.json` up to 16,384 bytes. Absence uses the defaults. Invalid, unreadable, linked or oversized files require a question and separate service.
- `readList(file, key, limit)` uses the same file rules. It returns the named array in declaration order, up to `limit` entries. Every entry must be a unique, nonempty string of at most 2,048 Unicode code points without control characters. A missing file, missing key or invalid list returns `[]`.
- `elect(copies)` takes one entry per owner with `owner`, `version`, `combine` and `permitted`. It returns the ordered `combined` copies and their `first` claimant, or `undefined` for an empty group. Higher semantic versions win. Invalid versions sort last. Ties use ascending owner name in JavaScript string order.

Supply trusted, enabled copies. Set `permitted` when no question is required or the person agreed. A permitted separate copy can claim its own plugin. Start service only after winning a claim.

## Session claims

`createClaimStore({ directory, session, hostPid, holder, label? })` takes a shared absolute directory, a stable session key, the live PID covering service, and the copy's name. Identifier and directory errors use the family label, defaulting to `Events`. Copies must share a filesystem and PID namespace and agree on nonempty session and plugin identifiers. Store methods return promises.

| Store method | Result |
| --- | --- |
| `take(owner)` | True for a new claim. An existing live claim returns false, including the store's own. |
| `takeMany(owners)` | Publishes all available claims in one atomic update. Returns newly claimed owners in input order, once each. |
| `read(owner)` | Returns the observed live `{ holder, pid }`, or `undefined`. |
| `release(owner)` | Removes this store instance's claim and returns true, or returns false. Stop serving before release. |
| `sweep()` | Removes stale claims and abandoned staging files in this session. Returns the number of claims removed. |
| `wait(owner, timeoutMs)` | Waits up to the given number of milliseconds for a live holder. Returns the same shape as `read`. |

Each session publishes claims by atomic rename. A writer crash leaves the previous or new batch visible. A busy writer can cause a timeout after three seconds. Keep the store for explicit release. Claims otherwise follow the supplied host PID.

Use a private local POSIX directory under trusted parents. The store checks ownership and mode and rejects macOS extended ACLs using `/bin/ls`. Windows lacks the required ownership check. PID reuse detection uses Linux boot ID and start ticks or `/bin/ps` start time where available. macOS has one-second resolution. A live PID retains its claim when start times are unavailable or indistinguishable.
