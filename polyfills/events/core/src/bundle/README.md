# Bundled Events

Bundle `./index.ts` with the adapter. It imports only Node built-ins and reads no environment at import time. Checked on Node 22.23.1, macOS 15.4.1.

## Settings and election

- `parseSettings(value)` defaults missing JSON object fields to `ask: false` and `combine: true`. Arrays, non-objects and nonboolean flags give `ask: true` and `combine: false`.
- `readSettings(file)` accepts a regular UTF-8 `bundle.json` up to 16,384 bytes. Absence uses the defaults. Invalid, unreadable, linked or oversized files require a question and separate service.
- `elect(copies)` takes one entry per owner with `owner`, `version`, `combine` and `permitted`. It returns the ordered `combined` copies and their `first` claimant, or `undefined` for an empty group. Higher semantic versions win. Invalid versions sort last. Ties use ascending owner name in JavaScript string order.

Supply trusted, enabled copies. Set `permitted` when no question is required or the person agreed. A permitted separate copy can claim its own plugin. Start service only after winning a claim.

## Session claims

`createClaimStore({ directory, session, hostPid, holder })` takes a shared absolute directory, a stable session key, the live PID covering service, and the copy's name. Copies must share a filesystem and PID namespace and agree on nonempty session and plugin identifiers. Store methods return promises.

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
